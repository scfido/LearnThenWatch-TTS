import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBritishSentences } from './british-phonemes.js';
import { encodeMp3 } from './mp3-encoder.js';

const cacheDir = fileURLToPath(new URL('../../.cache/klein-tts/', import.meta.url));
const defaultVoices = { default: 'Sarah', 'en-gb': 'Isabella', 'en-us': 'Sarah' };
const britishVoices = new Set(['Isabella', 'Harriet', 'Edmund', 'Arthur']);
const americanVoices = new Set(['Sarah', 'Lyra', 'Maya', 'Ivy', 'Bella', 'Owen', 'Caleb']);

export async function createSynthesis({ accents, voices }) {
  const { KleinTTS, toWav, phonemize } = await import('@kleinml/kleintts');
  const modelDir = process.env.KLEIN_MODEL_DIR?.trim();
  const tts = await KleinTTS.load(modelDir ? resolve(modelDir) : 'pro', { cacheDir, threads: 2 });
  const voiceByAccent = { ...defaultVoices, ...voices };
  for (const accent of accents) {
    const voice = tts.voices.find((name) => name.toLowerCase() === voiceByAccent[accent].toLowerCase());
    if (!voice || (accent === 'en-gb' && !britishVoices.has(voice)) || (accent === 'en-us' && !americanVoices.has(voice))) {
      throw new Error(`Klein Pro 音色 ${voiceByAccent[accent]} 不适用于 ${accent}。`);
    }
    voiceByAccent[accent] = voice;
  }

  const britishPhonemizer = accents.some((accent) => britishVoices.has(voiceByAccent[accent]))
    ? await loadBritishSentences() : null;
  // Initialize the SDK's US eSpeak fallback before workers share it.
  if (accents.some((accent) => !britishVoices.has(voiceByAccent[accent]))) await phonemize('42');
  const vocab = tts.model.info.vocab;

  return async (text, { accent = 'default', category, format = 'mp3', speed = 1 } = {}) => {
    if (format !== 'mp3' && format !== 'wav') throw new Error('Klein Pro 支持 MP3 和 WAV 输出。');
    if (!Number.isFinite(speed) || speed < 0.9 || speed > 1.1) throw new Error('Klein Pro 语速必须在 0.9 到 1.1 之间。');
    const voice = voiceByAccent[accent];
    const british = britishVoices.has(voice);
    const input = british ? await britishPhonemizer(text) : text;
    if (british && (!/\p{L}/u.test(input) || Array.from(input).some((phone) => !Object.hasOwn(vocab, phone)))) {
      throw new Error(`Klein Pro 收到不受支持的英式音素 ${JSON.stringify(input)}。`);
    }
    const { audio, sampleRate } = await tts.generate(input, { voice, speed, seed: 0, phonemes: british });
    if (!audio.some((sample) => Math.abs(sample) > 0.001)) throw new Error('Klein Pro 合成结果没有可播放的信号。');
    const wav = toWav(audio, sampleRate);
    return format === 'wav' ? wav : encodeMp3(wav, category);
  };
}
