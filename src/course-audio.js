import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { britishWord, loadBritishSentences } from './british-phonemes.js';

const cache = fileURLToPath(new URL('../.cache/', import.meta.url));
const defaultProject = fileURLToPath(new URL('../../LearnThenWatch', import.meta.url));
const modelName = 'klein-ml/Klein-TTS-X1.5-Pro';
const voices = { 'en-gb': 'Isabella', 'en-us': 'Sarah' };
// The US dictionary has different default senses for these headwords or treats an initialism as a word.
const americanWordOverrides = new Map(Object.entries({
  'a.m': 'ˌA ˈɛm', 'p.m': 'pˌi ˈɛm', ID: 'ˌI dˈi', live: 'lˈɪv',
  decrease: 'dɪkɹˈis', permit: 'pəɹmˈɪt', record: 'ɹɪkˈɔɹd', 'used to': 'jˈust tə',
}));
const curriculumFields = 'id\tstage\ttopic\tword\tmeaning\texample\ttranslation\taudio\tillustration\tipa';
const legacyWord = /^audio\/[a-f0-9]{16}(?:-[a-z0-9_]+)?\.mp3$/;
const britishWordPath = /^audio\/en-gb\/words\/[a-f0-9]{16}(?:-[a-z0-9_]+)?\.mp3$/;
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function readCourse(tsv) {
  const [header, ...lines] = tsv.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/);
  if (header !== curriculumFields || !lines.length) throw new Error('课程表表头不匹配或没有课程记录。');
  const jobs = new Map();
  const items = Object.create(null);
  const oldPaths = new Set();
  const rows = [];

  function clip(accent, category, name, text, ipa = '') {
    const path = `audio/${accent}/${category}/${name}.mp3`;
    const prior = jobs.get(path);
    if (prior && (prior.text.toLowerCase() !== text.toLowerCase() || prior.ipa !== ipa
        || (category === 'sentences' && prior.text !== text))) {
      throw new Error(`同一个音频路径对应多种读法或文本：${path}`);
    }
    if (!prior) jobs.set(path, { path, accent, category, text, ipa });
    return path;
  }

  for (const [index, line] of lines.entries()) {
    const row = line.split('\t');
    const [id, , , word, , sentence, , audio, , ipa] = row;
    if (row.length !== 10 || !/^[a-z0-9_]+$/.test(id) || id in items || !word.trim() || !sentence.trim()
        || !/^\/[^/]+\/$/.test(ipa) || !(legacyWord.test(audio) || britishWordPath.test(audio))) {
      throw new Error(`课程表第 ${index + 2} 行有无效字段或重复 ID。`);
    }
    const name = basename(audio, '.mp3');
    const sentenceName = sentence.startsWith('Meaning: ') ? null : sha256(sentence).slice(0, 16);
    const accents = {};
    for (const accent of Object.keys(voices)) {
      accents[accent] = {
        word: clip(accent, 'words', name, word, accent === 'en-gb' ? ipa : ''),
        sentence: sentenceName === null ? null : clip(accent, 'sentences', sentenceName, sentence),
      };
    }
    items[id] = accents;
    oldPaths.add(`audio/${name}.mp3`);
    row[7] = accents['en-gb'].word;
    rows.push(row.join('\t'));
  }
  return { jobs: Array.from(jobs.values()), items, oldPaths, source: tsv, tsv: [header, ...rows, ''].join('\n') };
}

function ffmpegRun(executable, args, input) {
  return new Promise((done, fail) => {
    const child = spawn(executable, args, { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
    let errors = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { errors += chunk; });
    child.on('error', fail);
    child.on('close', (code, signal) => {
      if (code === 0) done();
      else fail(new Error(errors.trim() || `FFmpeg 退出状态 ${code ?? signal}`));
    });
    if (input) {
      child.stdin.on('error', (error) => { if (error.code !== 'EPIPE') fail(error); });
      child.stdin.end(input);
    }
  });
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

async function stageAudio({ course, stage, tts, ffmpeg, vocab }) {
  const britishSentence = await loadBritishSentences();
  const { phonemize, toWav } = await import('@kleinml/kleintts');
  await phonemize('42'); // Initialize the SDK's US eSpeak fallback before the workers share it.
  for (const accent of Object.keys(voices)) {
    for (const category of ['words', 'sentences']) await mkdir(join(stage, 'audio', accent, category), { recursive: true });
  }
  let next = 0;
  let completed = 0;
  let failure;
  async function worker() {
    while (!failure && next < course.jobs.length) {
      const job = course.jobs[next++];
      const path = join(stage, job.path);
      try {
        if (!(await exists(path))) {
          const british = job.accent === 'en-gb';
          const override = job.category === 'words' ? americanWordOverrides.get(job.text) : undefined;
          const phonemes = british || override !== undefined;
          const input = british ? (job.ipa ? britishWord(job.ipa) : await britishSentence(job.text)) : (override ?? job.text);
          if (phonemes && (!/\p{L}/u.test(input) || Array.from(input).some((phone) => !Object.hasOwn(vocab, phone)))) {
            throw new Error(`不受支持的音素 ${JSON.stringify(input)}`);
          }
          const { audio, sampleRate } = await tts.generate(input, { voice: voices[job.accent], phonemes, seed: 0 });
          if (!audio.some((sample) => Math.abs(sample) > 0.001)) throw new Error('合成结果没有可播放的信号。');
          const temporary = `${path}.${randomUUID()}.tmp`;
          try {
            await ffmpegRun(ffmpeg, ['-v', 'error', '-f', 'wav', '-i', 'pipe:0', '-ar', '24000', '-ac', '1',
              '-c:a', 'libmp3lame', '-b:a', job.category === 'words' ? '48k' : '64k', '-map_metadata', '-1',
              '-f', 'mp3', temporary], toWav(audio, sampleRate));
            await ffmpegRun(ffmpeg, ['-v', 'error', '-xerror', '-i', temporary, '-f', 'null', '-']);
            await rename(temporary, path);
          } finally {
            await rm(temporary, { force: true });
          }
        }
        completed++;
        if (completed % 500 === 0 || completed === course.jobs.length) {
          console.log(`已验证 ${completed} / ${course.jobs.length} 个 MP3`);
        }
      } catch (error) {
        failure ??= new Error(`${job.path} (${job.text})：${error.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  if (failure) throw failure;
}

async function publish(assets, course, stage, modelHash) {
  const paths = join(assets, 'audio');
  const coveragePath = join(assets, 'licenses/coverage.json');
  const coverage = JSON.parse(await readFile(coveragePath, 'utf8'));
  const counts = { words: 0, sentences: 0 };
  // Verify the complete set exists before changing any course assets.
  for (const job of course.jobs) {
    await access(join(stage, job.path), constants.R_OK);
    if (job.accent === 'en-gb') counts[job.category]++;
  }
  const curriculumPath = join(assets, 'curriculum.tsv');
  if (await readFile(curriculumPath, 'utf8') !== course.source) throw new Error('生成期间课程表已修改，请重新读取课程。');
  for (const accent of Object.keys(voices)) {
    for (const category of Object.keys(counts)) await mkdir(join(paths, accent, category), { recursive: true });
  }
  for (const job of course.jobs) {
    const source = await readFile(join(stage, job.path));
    await atomicWrite(join(assets, job.path), source);
  }
  const index = { voices, items: course.items };
  const pronunciation = { ...coverage.pronunciation };
  delete pronunciation.piper;
  delete pronunciation.model_revision;
  coverage.pronunciation = { ...pronunciation, model: modelName, model_sha256: modelHash, voices };
  coverage.audio_files_expected = counts.words;
  coverage.sentence_audio_files_expected = counts.sentences;
  await atomicWrite(join(paths, 'pronunciations.json'), JSON.stringify(index, null, 2) + '\n');
  await atomicWrite(coveragePath, JSON.stringify(coverage, null, 2) + '\n');
  await atomicWrite(curriculumPath, course.tsv);
  for (const path of course.oldPaths) await rm(join(assets, path), { force: true });
  console.log(`已更新 ${assets}`);
}

async function modelFingerprint(modelDir) {
  const hash = createHash('sha256');
  for (const name of ['model.json', 'encoder.onnx', 'decoder.onnx']) {
    for await (const bytes of createReadStream(join(modelDir, name))) hash.update(bytes);
  }
  return hash.digest('hex');
}

async function main() {
  const { values } = parseArgs({ options: {
    project: { type: 'string', default: defaultProject },
    'model-dir': { type: 'string' },
    ffmpeg: { type: 'string', default: process.env.FFMPEG_BINARY || 'ffmpeg' },
    'dry-run': { type: 'boolean' },
    'stage-only': { type: 'boolean' },
    'publish-only': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log('pnpm course:audio [--project <LearnThenWatch>] [--ffmpeg <路径>] [--model-dir <目录>]\n'
      + '                  [--dry-run | --stage-only | --publish-only]');
    return;
  }
  if (['dry-run', 'stage-only', 'publish-only'].filter((mode) => values[mode]).length > 1) {
    throw new Error('--dry-run、--stage-only、--publish-only 只能选一个。');
  }
  const assets = resolve(values.project, 'app/src/main/assets');
  const course = readCourse(await readFile(join(assets, 'curriculum.tsv'), 'utf8'));
  console.log(`${Object.keys(course.items).length} 条课程记录，${course.jobs.length} 个 MP3，项目音频目录 ${join(assets, 'audio')}`);
  if (values['dry-run']) return;
  if (!values['stage-only']) {
    for (const dir of [assets, join(assets, 'audio'), join(assets, 'licenses')]) await access(dir, constants.W_OK);
  }
  const cacheDir = join(cache, 'klein-tts');
  const modelDir = values['model-dir'] ? resolve(values['model-dir']) : join(cacheDir, modelName, 'onnx');
  let tts;
  if (!values['publish-only']) {
    await ffmpegRun(values.ffmpeg, ['-version']);
    const { KleinTTS } = await import('@kleinml/kleintts');
    tts = await KleinTTS.load(values['model-dir'] ? modelDir : 'pro', { cacheDir, threads: 2 });
  }
  const modelHash = await modelFingerprint(modelDir);
  const codeHash = sha256(await readFile(fileURLToPath(import.meta.url)))
    + sha256(await readFile(new URL('./british-phonemes.js', import.meta.url)));
  const stage = join(cache, 'course-audio', sha256(JSON.stringify({ codeHash, modelHash, voices, jobs: course.jobs })));
  console.log(`临时目录 ${stage}`);
  if (tts) {
    const { vocab } = JSON.parse(await readFile(join(modelDir, 'model.json'), 'utf8'));
    await stageAudio({ course, stage, tts, ffmpeg: values.ffmpeg, vocab });
  }
  if (!values['stage-only']) await publish(assets, course, stage, modelHash);
}

main().catch((error) => {
  console.error(`课程音频失败：${error.message}`);
  process.exitCode = 1;
});
