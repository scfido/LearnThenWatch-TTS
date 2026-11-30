import { lstatSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import { accents, createQwenTts, loadQwenSettings } from './qwen-tts.js';

const help = `千问 · 百炼在线语音合成

用法
  pnpm tts [选项] "文本"
  pnpm tts [选项] --input <文件或 ->

选项
  -i, --input <路径>      读取 UTF-8 文本，使用 - 从标准输入读取
  -o, --output <路径>     输出文件，默认 output.mp3，使用 .wav 后缀可输出 WAV
  -a, --accent <口音>     en-gb（英式）或 en-us（美式），省略时使用默认音色
  -s, --speed <倍率>      覆盖 .env 中的语速，范围 0.5–2.0
  -h, --help              显示帮助

默认 24 kHz 单声道。如目标文件已存在，请使用新的输出路径。`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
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

  const tts = createQwenTts(await loadQwenSettings());
  const format = extname(output).toLowerCase() === '.wav' ? 'wav' : 'mp3';
  const audio = await tts(text, { accent: values.accent, speed, format });
  await writeFile(output, audio, { flag: 'wx' });
  console.log(`已生成 ${output}`);
}

main().catch((error) => {
  const message = error.code === 'EEXIST'
    ? `输出文件已存在 ${error.path}，请使用 --output 指定新路径。`
    : error.message;
  console.error(`合成失败：${message}`);
  process.exitCode = 1;
});
