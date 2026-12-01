import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isMain, runCommand } from './command.js';
import { createUsageTracker } from './usage.js';
import { accents, doubaoModel, prepareCourseSynthesis, qwenNext } from './models/index.js';

const cache = fileURLToPath(new URL('../.cache/', import.meta.url));
const defaultProject = fileURLToPath(new URL('../../LearnThenWatch', import.meta.url));
// Give ambiguous headwords and initialisms an explicit American pronunciation.
const americanWordOverrides = new Map(Object.entries({
  'a.m': '/ˌeɪ ˈɛm/', 'p.m': '/ˌpi ˈɛm/', ID: '/ˌaɪ ˈdi/', live: '/lɪv/',
  decrease: '/dɪˈkɹis/', permit: '/pɚˈmɪt/', record: '/ɹɪˈkɔɹd/', 'used to': '/ˈjust tə/',
}));
const curriculumFields = 'id\tstage\ttopic\tword\tmeaning\texample\ttranslation\taudio\tillustration\tipa';
const legacyWord = /^audio\/[a-f0-9]{16}(?:-[a-z0-9_]+)?\.mp3$/;
const britishWordPath = /^audio\/en-gb\/words\/[a-f0-9]{16}(?:-[a-z0-9_]+)?\.mp3$/;
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const batches = ['ket-words', 'ket-sentences', 'pet-words', 'pet-sentences'];
// Preserve the cache namespace. Update this version when course MP3 synthesis changes.
const courseCacheVersion = '83a4d6d0debd70ccd77681239bcc3ea11d6e37e3a06c4ba4a002ced0b62fd58c'
  + '637f7ab7d16c9ce711cad7184bf16667afc9c1ea40398a28cc48ec5d08ed8b7b';

function readCourse(tsv) {
  const [header, ...lines] = tsv.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/);
  if (header !== curriculumFields || !lines.length) throw new Error('课程表表头不匹配或没有课程记录。');
  const jobs = new Map();
  const items = Object.create(null);
  const oldPaths = new Set();
  const rows = [];

  function clip(level, accent, category, name, text, ipa = '') {
    const path = `audio/${accent}/${category}/${name}.mp3`;
    const prior = jobs.get(path);
    if (prior && (prior.text.toLowerCase() !== text.toLowerCase() || prior.ipa !== ipa
        || (category === 'sentences' && prior.text !== text))) {
      throw new Error(`同一个音频路径对应多种读法或文本：${path}`);
    }
    const batch = `${level.toLowerCase()}-${category}`;
    if (prior) {
      if (!prior.batches.includes(batch)) prior.batches.push(batch);
    } else {
      jobs.set(path, { path, accent, category, text, ipa, batches: [batch] });
    }
    return path;
  }

  for (const [index, line] of lines.entries()) {
    const row = line.split('\t');
    const [id, level, , word, , sentence, , audio, , ipa] = row;
    if (row.length !== 10 || (level !== 'KET' && level !== 'PET')
        || !/^[a-z0-9_]+$/.test(id) || id in items || !word.trim() || !sentence.trim()
        || !/^\/[^/]+\/$/.test(ipa) || !(legacyWord.test(audio) || britishWordPath.test(audio))) {
      throw new Error(`课程表第 ${index + 2} 行有无效字段或重复 ID。`);
    }
    const name = basename(audio, '.mp3');
    const sentenceName = sentence.startsWith('Meaning: ') ? null : sha256(sentence).slice(0, 16);
    const clips = {};
    for (const accent of Object.keys(accents)) {
      const pronunciation = accent === 'en-gb' ? ipa : (americanWordOverrides.get(word) ?? '');
      clips[accent] = {
        word: clip(level, accent, 'words', name, word, pronunciation),
        sentence: sentenceName === null ? null : clip(level, accent, 'sentences', sentenceName, sentence),
      };
    }
    items[id] = clips;
    oldPaths.add(`audio/${name}.mp3`);
    row[7] = clips['en-gb'].word;
    rows.push(row.join('\t'));
  }
  return { jobs: Array.from(jobs.values()), items, oldPaths, source: tsv, tsv: [header, ...rows, ''].join('\n') };
}

async function atomicWrite(path, data) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, data, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function stageAudio({ jobs, stage, tts, usage }) {
  for (const accent of Object.keys(accents)) {
    for (const category of ['words', 'sentences']) await mkdir(join(stage, 'audio', accent, category), { recursive: true });
  }
  let next = 0;
  let completed = 0;
  let lastPercent = -1;
  let failure;
  function reportProgress() {
    const percent = jobs.length ? Math.floor(completed * 100 / jobs.length) : 100;
    if (percent === lastPercent) return;
    lastPercent = percent;
    console.log(`生成进度 ${percent}%（${completed} / ${jobs.length} 个 MP3 已缓存）${usage.suffix()}`);
  }
  async function worker() {
    while (!failure && next < jobs.length) {
      const job = jobs[next++];
      const path = join(stage, job.path);
      try {
        if (!(await exists(path))) {
          const mp3 = await tts(job.text, job);
          await atomicWrite(path, mp3);
        }
        completed++;
        reportProgress();
      } catch (error) {
        failure ??= new Error(`${job.path} (${job.text})：${error.message}`);
      }
    }
  }
  reportProgress();
  await Promise.all(Array.from({ length: 4 }, worker));
  if (failure) {
    const summary = usage.summary();
    if (summary) console.log(summary);
    throw failure;
  }
}

async function verifyCourseAudio(course, stage) {
  for (const job of course.jobs) {
    if (!(await exists(join(stage, job.path)))) throw new Error(`缺少 ${job.path}，请先完成 ${job.batches.join(' 或 ')} 批次。`);
  }
}

async function writeCourseMetadata(destination, course, synthesis, coverage) {
  const { model, voices } = synthesis;
  const counts = { words: 0, sentences: 0 };
  for (const job of course.jobs) {
    if (job.accent === 'en-gb') counts[job.category]++;
  }
  const index = { voices, items: course.items };
  const pronunciation = { ...coverage.pronunciation };
  delete pronunciation.piper;
  delete pronunciation.model_revision;
  delete pronunciation.model_sha256;
  coverage.pronunciation = { ...pronunciation, model, voices };
  coverage.audio_files_expected = counts.words;
  coverage.sentence_audio_files_expected = counts.sentences;
  await mkdir(join(destination, 'licenses'), { recursive: true });
  await atomicWrite(join(destination, 'audio/pronunciations.json'), JSON.stringify(index, null, 2) + '\n');
  await atomicWrite(join(destination, 'licenses/coverage.json'), JSON.stringify(coverage, null, 2) + '\n');
  await atomicWrite(join(destination, 'curriculum.tsv'), course.tsv);
}

async function publish(assets, course, stage, synthesis, coverage) {
  await verifyCourseAudio(course, stage);
  if (await readFile(join(assets, 'curriculum.tsv'), 'utf8') !== course.source) {
    throw new Error('生成期间课程表已修改，请重新读取课程。');
  }
  for (const accent of Object.keys(accents)) {
    for (const category of ['words', 'sentences']) {
      await mkdir(join(assets, 'audio', accent, category), { recursive: true });
    }
  }
  for (const job of course.jobs) {
    await atomicWrite(join(assets, job.path), await readFile(join(stage, job.path)));
  }
  await writeCourseMetadata(assets, course, synthesis, coverage);
  for (const path of course.oldPaths) await rm(join(assets, path), { force: true });
  console.log(`已更新 ${assets}`);
}

export async function run(args) {
  const { values } = parseArgs({ args, options: {
    project: { type: 'string', default: defaultProject },
    model: { type: 'string' },
    all: { type: 'boolean' },
    batch: { type: 'string' },
    limit: { type: 'string' },
    'dry-run': { type: 'boolean' },
    'stage-only': { type: 'boolean' },
    'publish-only': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log('pnpm tts course [--project <LearnThenWatch>]\n'
      + `                  [--model ${qwenNext}|${doubaoModel}]\n`
      + '                  [--dry-run | --stage-only | --publish-only]\n'
      + '                  [--all | --batch ket-words|ket-sentences|pet-words|pet-sentences] [--limit <音频数>]');
    return;
  }
  if (['dry-run', 'stage-only', 'publish-only'].filter((mode) => values[mode]).length > 1) {
    throw new Error('--dry-run、--stage-only、--publish-only 只能选一个。');
  }
  if (values.batch !== undefined && !batches.includes(values.batch)) {
    throw new Error(`--batch 必须是 ${batches.join('、')} 之一。`);
  }
  if (values.model !== undefined && ![qwenNext, doubaoModel].includes(values.model)) {
    throw new Error(`课程 --model 必须是 ${qwenNext} 或 ${doubaoModel}。`);
  }
  if (values.all && values.batch) throw new Error('--all 和 --batch 只能选一个。');
  if (values['publish-only'] && (values.all || values.batch !== undefined || values.limit !== undefined)) {
    throw new Error('--publish-only 发布完整课程，不接受 --all、--batch 或 --limit。');
  }
  if (!values['dry-run'] && !values['publish-only'] && !values.batch && !values.all) {
    throw new Error('生成时请用 --all 处理整套课程，或用 --batch 选择一个批次。');
  }
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && (!values.batch || !Number.isSafeInteger(limit) || limit < 1)) {
    throw new Error('--limit 需要配合 --batch 使用，并指定正整数。');
  }

  const assets = resolve(values.project, 'app/src/main/assets');
  const course = readCourse(await readFile(join(assets, 'curriculum.tsv'), 'utf8'));
  const batchJobs = values.batch ? course.jobs.filter((job) => job.batches.includes(values.batch)) : course.jobs;
  const jobs = limit === undefined ? batchJobs : batchJobs.slice(0, limit);
  console.log(`${Object.keys(course.items).length} 条课程记录，${course.jobs.length} 个去重 MP3，项目音频目录 ${join(assets, 'audio')}`);
  if (values.batch) console.log(`${values.batch} 本次处理 ${jobs.length} / ${batchJobs.length} 个 MP3`);
  if (values['dry-run']) {
    if (!values.batch) {
      for (const batch of batches) console.log(`${batch} ${course.jobs.filter((job) => job.batches.includes(batch)).length} 个 MP3`);
    }
    return;
  }
  if (values['publish-only']) {
    for (const dir of [assets, join(assets, 'audio'), join(assets, 'licenses')]) await access(dir, constants.W_OK);
  }
  const synthesis = await prepareCourseSynthesis(values.model);
  const cacheKey = sha256(JSON.stringify({
    codeHash: courseCacheVersion, settings: synthesis.settings, jobs: course.jobs,
  }));
  const cacheRoot = join(cache, 'course-audio');
  const stage = values.model === doubaoModel ? join(cacheRoot, doubaoModel, cacheKey) : join(cacheRoot, cacheKey);
  console.log(`临时目录 ${stage}`);
  const coverage = values.all || values['publish-only']
    ? JSON.parse(await readFile(join(assets, 'licenses/coverage.json'), 'utf8')) : null;
  if (values['publish-only']) {
    await publish(assets, course, stage, synthesis, coverage);
  } else {
    const usage = createUsageTracker();
    await stageAudio({ jobs, stage, tts: await synthesis.createSynthesis(usage), usage });
    if (values.all) {
      await writeCourseMetadata(stage, course, synthesis, coverage);
      console.log(`课程发音库已导出至 ${stage}`);
    }
  }
}

if (isMain(import.meta.url)) await runCommand('course', () => run(process.argv.slice(2)));
