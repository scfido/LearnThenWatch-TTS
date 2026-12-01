import { isMain, runCommand } from './command.js';

const commands = {
  synth: () => import('./synthesize.js'),
  test: () => import('./tts-test.js'),
  course: () => import('./course-audio.js'),
};

const help = `学后看 · TTS

  pnpm tts synth [选项] "文本"   合成单条音频
  pnpm tts test [选项]           生成教育试听对照样本
  pnpm tts course [选项]         生成或发布电视英语课程发音库

使用 pnpm tts <命令> --help 查看选项。`;

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const [first, ...rest] = args;
  if (args.length === 0 || (args.length === 1 && ['-h', '--help'].includes(first))) {
    console.log(help);
  } else {
    const hasCommand = Object.hasOwn(commands, first);
    const name = hasCommand ? first : 'synth';
    await runCommand(name, async () => {
      const { run } = await commands[name]();
      await run(hasCommand ? rest : args);
    });
  }
}
