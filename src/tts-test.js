import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isMain, runCommand } from './command.js';
import { accents, comparisonModels, createSynthesis, qwenNext } from './models/index.js';
import { testGroups } from './tts-test-cases.js';
import { createUsageTracker } from './usage.js';

const defaultOutput = fileURLToPath(new URL('../test-audio/', import.meta.url));
const help = `用法  pnpm tts test [选项]

  --model <ID>       默认 ${qwenNext}
  --group <1–5>     只生成指定测试组
  --case <编号>     只生成指定条目，例如 1-01
  --accent <口音>   en-gb 或 en-us，默认两种都生成
  --voice-en-gb     覆盖英式音色
  --voice-en-us     覆盖美式音色
  --adapter <文件>  加载其他服务的 ESM 适配器
  --output <目录>   自定义试听文件的根目录
  --force          重新生成已存在的试听文件
  --dry-run        只列出请求计划
  --help, -h       显示帮助

测试文本位于 src/tts-test-cases.js。凭据可参照 .env.example 配置。
内置模型：${comparisonModels.map(({ id }) => id).join('、')}。
切换音色后使用 --force 重新生成，或用 --output 保存另一版。
其他服务的适配器需导出 createTts({ model, voices })，返回 (text, { accent, category }) => Promise<Uint8Array>，
其中 voices 以口音为键，category 为 words 或 sentences，Uint8Array 为 MP3 字节。`;

async function generate(jobs, tts, output, force, usage) {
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
        console.log(`生成进度 ${percent}%（${completed}/${jobs.length}） ${job.id} ${job.accent}${cached ? '（已存在）' : ''} ${job.text}${usage.suffix()}`);
      } catch (error) {
        failure ??= new Error(`${job.id} ${job.accent} ${job.text}：${error.message}`);
      } finally {
        await rm(temporary, { force: true });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  if (failure) {
    const summary = usage.summary();
    if (summary) console.log(summary);
    throw failure;
  }
}

export async function run(args) {
  const { values } = parseArgs({ args, options: {
    model: { type: 'string', default: qwenNext },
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
  const cases = testGroups.filter(({ id }) => !values.group || id === values.group)
    .flatMap(({ cases, category }) => Object.entries(cases).map(([id, text]) => ({ id, text, category })))
    .filter(({ id }) => !values.case || id === values.case);
  if (!cases.length) throw new Error('没有匹配的测试文本。');
  const jobs = cases.flatMap((test) => selectedAccents.map((accent) => ({ ...test, accent })));
  const output = resolve(values.output, encodeURIComponent(model));
  console.log(`${model} · ${jobs.length} 个 MP3 · ${output}`);
  if (values['dry-run']) {
    for (const { id, accent, text } of jobs) console.log(`${id} ${accent} ${text}`);
    return;
  }
  const usage = createUsageTracker();
  const synthesize = await createSynthesis({
    model, accents: selectedAccents, voices: voiceOverrides, adapter: values.adapter, usage,
  });
  await generate(jobs, synthesize, output, values.force, usage);
}

if (isMain(import.meta.url)) await runCommand('test', () => run(process.argv.slice(2)));
