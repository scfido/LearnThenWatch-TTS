import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const errors = { synth: '合成失败', test: '语音试听失败', course: '课程音频失败' };

export function isMain(url) {
  return Boolean(process.argv[1]) && pathToFileURL(resolve(process.argv[1])).href === url;
}

export async function runCommand(name, loadAndRun) {
  try {
    await loadAndRun();
  } catch (error) {
    const message = name === 'synth' && error.code === 'EEXIST'
      ? `输出文件已存在 ${error.path}，请使用 --output 指定新路径。`
      : error.message;
    console.error(`${errors[name]}：${message}`);
    process.exitCode = 1;
  }
}
