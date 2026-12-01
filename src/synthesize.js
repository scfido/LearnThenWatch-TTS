import { lstatSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import { accents, comparisonModels, createSynthesis } from './models/index.js';
import { createUsageTracker } from './usage.js';

const help = `学后看 · 单条语音合成

用法
  pnpm tts synth [选项] "文本"
  pnpm tts synth [选项] --input <文件或 ->

选项
  -m, --model <ID>       模型，默认使用 QWEN_MODEL
  -v, --voice <音色>     覆盖所选模型和口音的音色
  -i, --input <路径>      读取 UTF-8 文本，使用 - 从标准输入读取
  -o, --output <路径>     输出文件，默认 output.mp3，支持 WAV 的模型可使用 .wav 后缀
  -a, --accent <口音>     en-gb（英式）或 en-us（美式），省略时使用默认音色
  -s, --speed <倍率>      覆盖模型默认语速，Klein 支持 0.9–1.1
  -h, --help              显示帮助

内置模型：
  ${comparisonModels.map(({ id }) => id).join('\n  ')}

如目标文件已存在，请使用新的输出路径。`;

export async function run(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      model: { type: 'string', short: 'm' },
      voice: { type: 'string', short: 'v' },
      input: { type: 'string', short: 'i' },
      output: { type: 'string', short: 'o', default: 'output.mp3' },
      accent: { type: 'string', short: 'a' },
      speed: { type: 'string', short: 's' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) {
    console.log(help);
    return;
  }
  if (values.input !== undefined && positionals.length) {
    throw new Error('请在命令行文本和 --input 中选择一种输入方式。');
  }
  if (!values.output.trim()) {
    throw new Error('请为 --output 指定文件路径。');
  }
  if (values.accent !== undefined && !Object.hasOwn(accents, values.accent)) {
    throw new Error('--accent 必须是 en-gb 或 en-us。');
  }
  if (values.model !== undefined && !values.model.trim()) throw new Error('请为 --model 指定模型 ID。');
  if (values.voice !== undefined && !values.voice.trim()) throw new Error('请为 --voice 指定音色。');
  const speed = values.speed === undefined ? undefined : Number(values.speed);
  if (speed !== undefined && (!Number.isFinite(speed) || speed < 0.5 || speed > 2)) {
    throw new Error('--speed 必须是 0.5 到 2.0 之间的数字。');
  }

  const output = resolve(values.output);

  let text = positionals.join(' ');
  if (values.input === '-') {
    text = (await buffer(process.stdin)).toString('utf8');
  } else if (values.input !== undefined) {
    text = await readFile(values.input, 'utf8');
  }
  text = text.trim();
  if (!text) {
    throw new Error('请输入要合成的文本。使用 --help 查看用法。');
  }

  if (lstatSync(output, { throwIfNoEntry: false })) {
    throw new Error(`输出文件已存在 ${output}，请使用 --output 指定新路径。`);
  }

  const accent = values.accent ?? 'default';
  const usage = createUsageTracker();
  const synthesize = await createSynthesis({
    model: values.model?.trim(),
    accents: [accent],
    voices: values.voice ? { [accent]: values.voice.trim() } : {},
    usage,
  });
  const format = extname(output).toLowerCase() === '.wav' ? 'wav' : 'mp3';
  try {
    const audio = await synthesize(text, { accent: values.accent, speed, format });
    await writeFile(output, audio, { flag: 'wx' });
    console.log(`已生成 ${output}`);
  } finally {
    const summary = usage.summary();
    if (summary) console.log(summary);
  }
}
