import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { countBillableCharacters } from '../usage.js';
import { hasMp3FrameHeader } from './audio.js';
import { envFile, loadEnv } from './env.js';
import { doubaoModel } from './index.js';

const host = 'https://voice.cn-beijing.volces.com';
const apiModel = 'doubao-seed-tts-3.0';
const defaultVoice = 'multi_female_tuanzi_v3_uranus_bigtts';
const sampleRate = 24_000;
const bitRate = 64_000;
const languageCodes = { default: 'en', 'en-gb': 'en-GB', 'en-us': 'en' };

async function* jsonLines(body) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  for await (const chunk of body) {
    pending += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = pending.indexOf('\n')) !== -1) {
      const line = pending.slice(0, end);
      pending = pending.slice(end + 1);
      if (line.trim()) yield JSON.parse(line);
    }
  }
  pending += decoder.decode();
  if (pending.trim()) yield JSON.parse(pending);
}

function errorDetails(event) {
  const error = event?.error;
  return [error?.code, error?.message, error?.request_id].filter((part) => typeof part === 'string' && part).join(' · ');
}

function decodeAudio(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error('收到无效的 Base64 音频片段。');
  }
  const bytes = Buffer.from(value, 'base64');
  const canonical = bytes.toString('base64');
  if (value !== canonical && value !== canonical.replace(/=+$/, '')) {
    throw new Error('收到无效的 Base64 音频片段。');
  }
  return bytes;
}

async function readMp3(body) {
  if (!body) throw new Error('响应未包含音频流。');
  const chunks = [];
  let ready = false;
  for await (const event of jsonLines(body)) {
    switch (event?.event) {
      case 'ready':
        ready = true;
        break;
      case 'audio':
        if (!ready) throw new Error('在就绪事件之前收到了音频。');
        chunks.push(decodeAudio(event.audio));
        break;
      case 'error':
        throw new Error(errorDetails(event) || '服务端中止合成。');
      case 'final': {
        if (!ready || event.is_final !== true || event.reason !== 'TTS_STREAM_FINAL_REASON_CLOSED') {
          throw new Error('合成流未正常结束。');
        }
        const mp3 = Buffer.concat(chunks);
        if (!hasMp3FrameHeader(mp3)) throw new Error('收到的音频为空或不是有效的 MP3。');
        return mp3;
      }
    }
  }
  throw new Error('合成流提前结束，未收到结束事件。');
}

function configuredVoices(env) {
  return {
    'en-gb': env.DOUBAO_VOICE_EN_GB?.trim() || defaultVoice,
    'en-us': env.DOUBAO_VOICE_EN_US?.trim() || defaultVoice,
  };
}

export async function createSynthesis({ voices, usage }, getEnv = loadEnv) {
  const env = await getEnv();
  const apiKey = env.DOUBAO_API_KEY?.trim();
  const voiceByAccent = { ...configuredVoices(env), ...voices };
  const defaultAccent = 'en-us';

  return async (text, { accent, format = 'mp3', speed = 1 } = {}) => {
    if (format !== 'mp3') throw new Error('豆包 TTS 3.0 仅支持 MP3 输出。');
    if (!apiKey) throw new Error(`请在 ${envFile} 填写 DOUBAO_API_KEY 后重试。`);
    if (!text.trim() || Array.from(text).length > 10_000) throw new Error('豆包文本需为 1 到 10000 个字符。');
    if (!Number.isFinite(speed) || speed < 0.5 || speed > 2) throw new Error('豆包语速必须在 0.5 到 2.0 之间。');

    const voice = voiceByAccent[accent ?? 'default'] ?? voiceByAccent[defaultAccent];
    if (voice === '.' || voice === '..') throw new Error('豆包音色 ID 无效。');
    const endpoint = `${host}/api/v3/text-to-speech/${encodeURIComponent(voice)}/streaming`;
    const requestId = randomUUID();
    const signal = AbortSignal.timeout(120_000);
    usage?.start('豆包');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json', 'X-Request-Id': requestId },
        body: JSON.stringify({
          text,
          model_id: apiModel,
          language_code: languageCodes[accent ?? 'default'],
          output_format: { format, sample_rate: sampleRate, bit_rate: bitRate },
          voice_settings: { speed },
          enable_subtitle: false,
        }),
        redirect: 'error',
        signal,
      });
      if (!response.ok) {
        const detail = errorDetails(await response.json().catch(() => null));
        const error = new Error(`HTTP ${response.status}${detail ? ` · ${detail}` : ''}`);
        error.status = response.status;
        error.retryAfter = response.headers.get('Retry-After');
        throw error;
      }
      const audio = await readMp3(response.body);
      usage?.complete({ 预计计费字符: countBillableCharacters(text) });
      return audio;
    } catch (error) {
      const detail = signal.aborted ? '请求超时' : error instanceof SyntaxError ? '收到无效的 JSONL' : error.message;
      const failure = new Error(`豆包合成失败（request_id=${requestId}）：${detail}`.replaceAll(apiKey, '[已隐藏]'));
      failure.retryable = signal.aborted || error.status === 429 || error.status >= 500 || error instanceof TypeError;
      failure.retryAfter = error.retryAfter;
      throw failure;
    }
  };
}

export async function prepareDoubaoCourse() {
  const env = await loadEnv();
  const voices = configuredVoices(env);
  return {
    model: doubaoModel,
    voices,
    settings: { model: apiModel, voices, languageCodes, sampleRate, bitRate },
    async createSynthesis(usage) {
      const synthesize = await createSynthesis({ voices, usage }, () => env);
      let nextRequest = 0;
      return async (text, options) => {
        for (let attempt = 0; ; attempt++) {
          let remaining;
          while ((remaining = nextRequest - Date.now()) > 0) await delay(remaining);
          try {
            return await synthesize(text, options);
          } catch (error) {
            if (!error.retryable || attempt >= 4) throw error;
            const retryAfter = error.retryAfter ?? '';
            const serverWait = /^\d+$/.test(retryAfter)
              ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now() || 0;
            if (serverWait > 60_000) throw error;
            const backoff = Math.max(serverWait, 1000 * 2 ** attempt + Math.floor(Math.random() * 1000));
            nextRequest = Math.max(nextRequest, Date.now() + backoff);
            console.warn(`豆包合成暂时失败，至少等待 ${Math.ceil(backoff / 1000)} 秒后重试（${attempt + 1}/4）。`);
          }
        }
      };
    },
  };
}
