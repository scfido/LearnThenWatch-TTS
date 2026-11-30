import { lstatSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const voiceGroups = {
  'en-us': ['Sarah', 'Lyra', 'Maya', 'Ivy', 'Bella', 'Owen', 'Caleb'],
  'en-gb': ['Isabella', 'Harriet', 'Edmund', 'Arthur'],
  es: ['Lucia', 'Mateo', 'Diego'],
  fr: ['Camille'],
  it: ['Giulia', 'Marco'],
};
const voices = Object.values(voiceGroups).flat();
const defaultVoices = [...voiceGroups['en-us'], ...voiceGroups['en-gb']];
const cacheDir = fileURLToPath(new URL('../.cache/klein-tts/', import.meta.url));

const help = `Klein-TTS X1.5 Pro · 本地语音合成

用法
  pnpm tts [选项] "文本"
  pnpm tts [选项] --input <文件或 ->
  pnpm tts --list-voices

选项
  -i, --input <路径>      读取 UTF-8 文本，使用 - 从标准输入读取
  -o, --output <路径>     输出 WAV 文件，默认 output.wav
  -v, --voice <音色>      只生成指定音色，省略时生成全部 11 个英语音色
  -s, --speed <倍率>      语速，默认 1，范围 0.9–1.1
      --model-dir <路径>  从本地 ONNX 模型目录加载
      --list-voices       列出 Pro 音色
  -h, --help              显示帮助

输出为 24 kHz 单声道 WAV。批量生成时，output.wav 会展开为
output-Sarah.wav、output-Lyra.wav 等。如目标文件已存在，请使用新的输出路径。`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      input: { type: 'string', short: 'i' },
      output: { type: 'string', short: 'o', default: 'output.wav' },
      voice: { type: 'string', short: 'v' },
      speed: { type: 'string', short: 's', default: '1' },
      'model-dir': { type: 'string' },
      'list-voices': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) {
    console.log(help);
    return;
  }
  if (values['list-voices']) {
    for (const [language, names] of Object.entries(voiceGroups)) {
      console.log(`${language.padEnd(5)}  ${names.join(', ')}`);
    }
    return;
  }
  if (values.input !== undefined && positionals.length) {
    throw new Error('请在命令行文本和 --input 中选择一种输入方式。');
  }
  if (!values.output.trim()) {
    throw new Error('请为 --output 指定文件路径。');
  }
  if (values['model-dir'] !== undefined && !values['model-dir'].trim()) {
    throw new Error('请为 --model-dir 指定目录路径。');
  }
  const speed = Number(values.speed);
  if (!Number.isFinite(speed) || speed < 0.9 || speed > 1.1) {
    throw new Error('--speed 必须是 0.9 到 1.1 之间的数字。');
  }

  const output = resolve(values.output);
  const stem = output.replace(/\.wav$/i, '');
  let jobs = defaultVoices.map((voice) => ({ voice, path: `${stem}-${voice}.wav` }));
  if (values.voice !== undefined) {
    const voice = voices.find((name) => name.toLowerCase() === values.voice.toLowerCase());
    if (!voice) {
      throw new Error(`未知音色 ${JSON.stringify(values.voice)}。使用 --list-voices 查看可选音色。`);
    }
    jobs = [{ voice, path: output }];
  }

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

  for (const { path } of jobs) {
    const existing = lstatSync(path, { throwIfNoEntry: false });
    if (existing) {
      throw new Error(`输出文件已存在 ${path}，请使用 --output 指定新路径。`);
    }
  }

  const { KleinTTS } = await import('@kleinml/kleintts');
  const model = values['model-dir'] === undefined ? 'pro' : resolve(values['model-dir']);
  const tts = await KleinTTS.load(model, { cacheDir });
  for (const { voice, path } of jobs) {
    const wav = await tts.wav(text, { voice, speed });
    await writeFile(path, wav, { flag: 'wx' });
    console.log(`已生成 ${path}`);
  }
}

main().catch((error) => {
  const message = error.code === 'EEXIST'
    ? `输出文件已存在 ${error.path}，请使用 --output 指定新路径。`
    : error.message;
  console.error(`合成失败：${message}`);
  process.exitCode = 1;
});
