import { readFile, writeFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const accents = { 'en-gb': 'British English', 'en-us': 'American English' };

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
const exampleFile = new URL('../.env.example', import.meta.url);

function readingPrompt(text, { accent, ipa = '', category, voice, languageHint }) {
  const language = accent ? accents[accent] : (languageHint === 'en' ? '英语' : '与原文一致的语言');
  const unit = category === 'words' ? '词或短语' : '文本';
  const pronunciation = ipa ? `发音参考 ${ipa}。` : '';
  const wordEnding = category === 'words' ? '完整读清词尾音素，自然收尾。读完后保留约半秒安静，再结束录音。' : '';
  const speaker = voice.reference ? `@voice1（${voice.description}）` : voice.description;
  return `${speaker}以${language}自然朗读。只读以下${unit}一遍，不添加解释、翻译、拼写、背景音乐或音效。${pronunciation}${wordEnding}朗读内容：${JSON.stringify(text)}`;
}

function hasMp3FrameHeader(audio) {
  let offset = 0;
  if (audio.toString('ascii', 0, 3) === 'ID3') {
    if (audio.length < 10 || audio.subarray(6, 10).some((byte) => byte & 0x80)) return false;
    const tagSize = audio.subarray(6, 10).reduce((size, byte) => (size << 7) | byte, 0);
    const footerSize = audio[3] === 4 && (audio[5] & 0x10) ? 10 : 0;
    offset = 10 + tagSize + footerSize;
  }
  if (audio.length - offset < 24) return false;
  const [sync, versionAndLayer, rateAndSample] = audio.subarray(offset, offset + 3);
  const bitRateIndex = rateAndSample >> 4;
  return sync === 0xff && (versionAndLayer & 0xe0) === 0xe0 && (versionAndLayer & 0x18) !== 0x08
    && (versionAndLayer & 0x06) === 0x02 && bitRateIndex > 0 && bitRateIndex < 15 && (rateAndSample & 0x0c) !== 0x0c;
}

async function postSynthesis(endpoint, apiKey, payload) {
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(300_000),
    });
  } catch (error) {
    throw new Error(`百炼合成请求失败（${error.name === 'TimeoutError' ? '超时' : '连接失败'}）。`);
  }

  return { response, result: await response.json().catch(() => null) };
}

function retryAfterMs(value) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  return Math.max(0, Date.parse(value) - Date.now()) || 0;
}

function createSynthesisRequester(endpoint, apiKey, intervalMs) {
  const maxRetries = 5;
  let nextRequestAt = 0;

  return async (payload) => {
    for (let attempt = 0; ; attempt++) {
      // All synthesis calls and retries share this deadline within the client.
      let remaining;
      while ((remaining = nextRequestAt - performance.now()) > 0) {
        await delay(Math.ceil(remaining));
      }
      nextRequestAt = performance.now() + intervalMs;
      const { response, result } = await postSynthesis(endpoint, apiKey, payload);
      const requestId = result?.request_id ? `，request_id=${result.request_id}` : '';
      if (response.ok && !result?.code) return { result, requestId };

      const rateLimited = response.status === 429 && (!result?.code || result.code === 'Throttling.RateQuota');
      const serverDelay = retryAfterMs(response.headers.get('Retry-After'));
      if (rateLimited && attempt < maxRetries && serverDelay <= 60_000) {
        const backoff = Math.max(2000 * 2 ** attempt, serverDelay);
        nextRequestAt = Math.max(nextRequestAt, performance.now() + backoff);
        console.warn(`百炼请求限流（HTTP 429${requestId}），等待至少 ${Math.ceil(backoff / 1000)} 秒后重试（${attempt + 1}/${maxRetries}）。`);
        continue;
      }
      const detail = [result?.code, result?.message].filter(Boolean).join(' ').replaceAll(apiKey, '[已隐藏]');
      throw new Error(`百炼合成失败（HTTP ${response.status}${requestId}）${detail ? `：${detail}` : ''}`);
    }
  };
}

async function requestAudio(synthesize, payload) {
  const { result, requestId } = await synthesize(payload);
  const downloadUrl = result?.output?.audio?.url;
  const url = typeof downloadUrl === 'string' ? URL.parse(downloadUrl) : null;
  if (result?.output?.finish_reason !== 'stop' || !url || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`百炼未返回完整的音频下载地址${requestId}。`);
  }
  // BaiLian can return a signed OSS URL with an HTTP scheme. OSS accepts it via HTTPS.
  url.protocol = 'https:';

  let audio;
  try {
    // The response URL is signed by the provider and does not need the API key.
    const download = await fetch(url.href, { signal: AbortSignal.timeout(60_000) });
    if (!download.ok) throw new Error(`HTTP ${download.status}`);
    audio = Buffer.from(await download.arrayBuffer());
  } catch (error) {
    const detail = error.name === 'TimeoutError' ? '超时' : /^HTTP \d{3}$/.test(error.message) ? error.message : '连接失败';
    throw new Error(`百炼音频下载失败（${detail}${requestId}）。`);
  }
  const format = payload.input.format;
  const valid = format === 'mp3' ? hasMp3FrameHeader(audio)
    : audio.length > 44 && audio.toString('ascii', 0, 4) === 'RIFF' && audio.toString('ascii', 8, 12) === 'WAVE';
  if (!valid) {
    throw new Error(`百炼音频下载结果不是有效的 ${format.toUpperCase()}${requestId}。`);
  }
  return audio;
}

export async function loadQwenSettings() {
  const template = await readFile(exampleFile, 'utf8');
  try {
    await writeFile(envFile, template, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  loadEnvFile(envFile);
  const env = { ...parseEnv(template), ...process.env };
  const region = env.SFM_REGION.trim();
  if (region !== 'cn-beijing' && region !== 'ap-southeast-1') {
    throw new Error('SFM_REGION 必须是 cn-beijing 或 ap-southeast-1。');
  }
  const model = env.QWEN_MODEL.trim();
  if (!model) throw new Error('请填写 QWEN_MODEL。');
  const languageHint = env.QWEN_LANGUAGE_HINTS.trim();
  if (languageHint && !/^[a-z]{2,3}$/.test(languageHint)) throw new Error('QWEN_LANGUAGE_HINTS 需填写单个语言代码。');
  const rate = Number(env.QWEN_RATE);
  const seed = Number(env.QWEN_SEED);
  const sampleRate = Number(env.QWEN_SAMPLE_RATE);
  const channels = Number(env.QWEN_CHANNELS);
  const wordBitRate = Number(env.QWEN_MP3_WORD_BIT_RATE);
  const sentenceBitRate = Number(env.QWEN_MP3_SENTENCE_BIT_RATE);
  if (!Number.isFinite(rate) || rate < 0.5 || rate > 2) throw new Error('QWEN_RATE 必须在 0.5 到 2.0 之间。');
  if (!env.QWEN_SEED.trim() || !Number.isSafeInteger(seed)) throw new Error('QWEN_SEED 必须是整数。');
  if (![8000, 16000, 24000, 44100, 48000].includes(sampleRate)) throw new Error('QWEN_SAMPLE_RATE 不受支持。');
  if (channels !== 1 && channels !== 2) throw new Error('QWEN_CHANNELS 必须是 1 或 2。');
  if (![wordBitRate, sentenceBitRate].every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('MP3 码率必须为正整数（kbps）。');
  }
  const voice = (suffix) => {
    const description = env[`QWEN_VOICE_${suffix}`].trim();
    const reference = env[`QWEN_REFERENCE_AUDIO_${suffix}`].trim();
    if (!description) throw new Error(`请填写 QWEN_VOICE_${suffix}。`);
    if (reference && URL.parse(reference)?.protocol !== 'https:') {
      throw new Error(`QWEN_REFERENCE_AUDIO_${suffix} 必须是 HTTPS URL。`);
    }
    return { description, reference };
  };
  const voices = { default: voice('DEFAULT'), 'en-gb': voice('EN_GB'), 'en-us': voice('EN_US') };
  return { region, model, languageHint, rate, seed, sampleRate, channels, voices, wordBitRate, sentenceBitRate };
}

function createQwenAudioRequester(region) {
  const apiKey = process.env.DASHSCOPE_API_KEY?.trim();
  const workspace = process.env.SFM_WORKSPACE_ID?.trim();
  if (!apiKey || !workspace) {
    throw new Error(`请在 ${envFile} 填写 DASHSCOPE_API_KEY 和 SFM_WORKSPACE_ID 后重试。`);
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(workspace)) throw new Error('SFM_WORKSPACE_ID 格式无效。');
  const intervalMs = Number(process.env.QWEN_REQUEST_INTERVAL_MS ?? 500);
  if (!Number.isInteger(intervalMs) || intervalMs < 1 || intervalMs > 60_000) {
    throw new Error('QWEN_REQUEST_INTERVAL_MS 必须是 1 到 60000 之间的整数。');
  }
  const endpoint = `https://${workspace}.${region}.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer`;
  const synthesize = createSynthesisRequester(endpoint, apiKey, intervalMs);
  return (model, input) => requestAudio(synthesize, { model, input });
}

export function createQwenSpeechTts({ region, model, rate, seed, sampleRate }, voiceIds) {
  const request = createQwenAudioRequester(region);
  return (text, { accent }) => request(model, {
    text,
    voice: voiceIds[accent],
    format: 'mp3',
    sample_rate: sampleRate,
    rate,
    seed,
  });
}

export function createQwenTts({ region, model, languageHint, rate, seed, sampleRate, channels, voices, wordBitRate, sentenceBitRate }) {
  const request = createQwenAudioRequester(region);
  return (text, { accent, ipa, category, format = 'mp3', speed = rate } = {}) => {
    const voice = voices[accent ?? 'default'];
    const prompt = readingPrompt(text, { accent, ipa, category, voice, languageHint });
    if (Array.from(prompt).length > 3000) throw new Error('合成提示词超过 3000 字符，请缩短文本。');
    const input = { text_prompt: prompt, format, sample_rate: sampleRate, channels, rate: speed, seed };
    if (format === 'mp3' && category) {
      input.enable_cbr = true;
      input.bit_rate = category === 'words' ? wordBitRate : sentenceBitRate;
    }
    if (languageHint) input.language_hints = [languageHint];
    if (voice.reference) input.references = [{ audio_url: voice.reference }];
    return request(model, input);
  };
}
