import { spawn } from 'node:child_process';
import { text as readText, buffer } from 'node:stream/consumers';
import { hasMp3FrameHeader } from './audio.js';

export async function encodeMp3(wav, category) {
  const executable = process.env.FFMPEG_BINARY || 'ffmpeg';
  const ffmpeg = spawn(executable, ['-v', 'error', '-f', 'wav', '-i', 'pipe:0', '-ar', '24000', '-ac', '1',
    '-c:a', 'libmp3lame', '-b:a', category === 'words' ? '48k' : '64k', '-map_metadata', '-1', '-f', 'mp3', 'pipe:1']);
  const exit = new Promise((resolve, reject) => {
    ffmpeg.once('error', reject);
    ffmpeg.once('close', (code, signal) => resolve(code ?? signal));
    ffmpeg.stdin.once('error', (error) => {
      if (error.code !== 'EPIPE') reject(error);
    });
  });
  ffmpeg.stdin.end(wav);
  try {
    const [code, mp3, errors] = await Promise.all([exit, buffer(ffmpeg.stdout), readText(ffmpeg.stderr)]);
    if (code !== 0) throw new Error(errors.trim() || `FFmpeg 退出状态 ${code}`);
    if (!hasMp3FrameHeader(mp3)) throw new Error('FFmpeg 未生成有效的 MP3。');
    return mp3;
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('找不到 FFmpeg。请安装带 libmp3lame 的 FFmpeg，或设置 FFMPEG_BINARY。');
    throw error;
  }
}
