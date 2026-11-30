import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { accents, createQwenSpeechTts, createQwenTts, loadQwenSettings } from './qwen-tts.js';

const nextModel = 'qwen-audio-3.1-tts-next';
const flashModel = 'qwen-audio-3.1-tts-flash';
const voices = { 'en-gb': 'Emily_v3.1', 'en-us': 'Abby_v3.1' };
const defaultOutput = fileURLToPath(new URL('../test-audio/', import.meta.url));
const readme = new URL('../README.md', import.meta.url);
const help = `用法  node src/tts-test.js [选项]

  --model <ID>       默认 ${nextModel}
  --group <1–5>     只生成指定测试组
  --case <编号>     只生成指定条目，例如 1-01
  --accent <口音>   en-gb 或 en-us，默认两种都生成
  --voice-en-gb     覆盖英式音色
  --voice-en-us     覆盖美式音色
  --adapter <文件>  加载其他服务的 ESM 适配器
  --output <目录>   自定义试听文件的根目录
  --force          重新生成已存在的试听文件
  --dry-run        只列出请求计划
  --help, -h       显示帮助`;

async function readCases() {
  const content = await readFile(readme, 'utf8');
  const table = content.split('<!-- tts-test-cases -->')[1]?.split('<!-- /tts-test-cases -->')[0];
  if (!table) throw new Error('README 中缺少统一测试文本表。');
  const cases = Array.from(table.matchAll(/^\|\s*([1-5]-\d{2})\s*\|\s*([^|\r\n]+?)\s*\|/gm),
    ([, id, text]) => ({ id, text, category: Number(id[0]) <= 3 ? 'words' : 'sentences' }));
  if (!cases.length || new Set(cases.map(({ id }) => id)).size !== cases.length) {
    throw new Error('README 的测试文本为空或编号重复。');
  }
  return cases;
}

async function createTestTts(model, selectedAccents, voiceOverrides, adapter) {
  if (adapter) {
    const { createTts } = await import(pathToFileURL(resolve(adapter)).href);
    if (typeof createTts !== 'function') throw new Error('适配器需导出 createTts({ model, voices })。');
    const tts = await createTts({ model, voices: voiceOverrides });
    if (typeof tts !== 'function') throw new Error('适配器的 createTts 需返回合成函数。');
    return tts;
  }

  const settings = { ...await loadQwenSettings(), model };
  if (/^qwen-audio-.+-tts-next$/.test(model)) {
    for (const accent of selectedAccents) {
      if (voiceOverrides[accent]) settings.voices[accent].description = voiceOverrides[accent];
    }
    return createQwenTts(settings);
  }

  if (!/^qwen-audio-.+-tts-(?:flash|plus)$/.test(model)) {
    throw new Error(`模型 ${model} 需要通过 --adapter 指定服务适配器。`);
  }
  const voiceIds = { ...(model === flashModel ? voices : {}), ...voiceOverrides };
  for (const accent of selectedAccents) {
    if (!voiceIds[accent]) throw new Error(`请通过 --voice-${accent} 指定 ${model} 的音色 ID。`);
  }
  return createQwenSpeechTts(settings, voiceIds);
}

async function generate(jobs, tts, output, force) {
  await mkdir(output, { recursive: true });
  let next = 0;
  let completed = 0;
  let failure;
  async function worker() {
    while (!failure && next < jobs.length) {
      const job = jobs[next++];
      const destination = join(output, `${job.id}-${job.accent}.mp3`);
      const temporary = `${destination}.${randomUUID()}.tmp`;
      try {
        const existing = force ? null : await stat(destination).catch((error) => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        });
        const cached = existing?.isFile() && existing.size > 0;
        if (!cached) {
          const audio = await tts(job.text, { accent: job.accent, category: job.category });
          if (!(audio instanceof Uint8Array) || !audio.length) throw new Error('合成未返回音频数据。');
          await writeFile(temporary, audio, { flag: 'wx' });
          await rename(temporary, destination);
        }
        completed++;
        const percent = Math.floor(completed * 100 / jobs.length);
        console.log(`生成进度 ${percent}%（${completed}/${jobs.length}） ${job.id} ${job.accent}${cached ? '（已存在）' : ''} ${job.text}`);
      } catch (error) {
        failure ??= new Error(`${job.id} ${job.accent} ${job.text}：${error.message}`);
      } finally {
        await rm(temporary, { force: true });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  if (failure) throw failure;
}

async function main() {
  const { values } = parseArgs({ options: {
    model: { type: 'string', default: nextModel },
    group: { type: 'string' },
    case: { type: 'string' },
    accent: { type: 'string' },
    'voice-en-gb': { type: 'string' },
    'voice-en-us': { type: 'string' },
    adapter: { type: 'string' },
    output: { type: 'string', default: defaultOutput },
    force: { type: 'boolean' },
    'dry-run': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log(help);
    return;
  }
  const model = values.model.trim();
  if (!/^[a-zA-Z0-9][\w./:-]*$/.test(model)) throw new Error('--model 格式无效。');
  if (values.group && !/^[1-5]$/.test(values.group)) throw new Error('--group 必须是 1 到 5。');
  if (values.accent && !Object.hasOwn(accents, values.accent)) throw new Error('--accent 必须是 en-gb 或 en-us。');
  const selectedAccents = values.accent ? [values.accent] : Object.keys(accents);
  const voiceOverrides = Object.fromEntries(selectedAccents.flatMap((accent) => {
    const value = values[`voice-${accent}`]?.trim();
    return value ? [[accent, value]] : [];
  }));
  const cases = (await readCases()).filter(({ id }) => (!values.group || id[0] === values.group)
    && (!values.case || id === values.case));
  if (!cases.length) throw new Error('没有匹配的测试文本。');
  const jobs = cases.flatMap((test) => selectedAccents.map((accent) => ({ ...test, accent })));
  const output = resolve(values.output, encodeURIComponent(model));
  console.log(`${model} · ${jobs.length} 个 MP3 · ${output}`);
  if (values['dry-run']) {
    for (const { id, accent, text } of jobs) console.log(`${id} ${accent} ${text}`);
    return;
  }
  const tts = await createTestTts(model, selectedAccents, voiceOverrides, values.adapter);
  await generate(jobs, tts, output, values.force);
}

main().catch((error) => {
  console.error(`语音试听失败：${error.message}`);
  process.exitCode = 1;
});
