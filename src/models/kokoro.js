import { fileURLToPath } from 'node:url';
import { encodeMp3 } from './mp3-encoder.js';

const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const cacheDir = fileURLToPath(new URL('../../.cache/kokoro/', import.meta.url));
const defaultVoices = { default: 'af_heart', 'en-gb': 'bf_emma', 'en-us': 'af_heart' };

export async function createSynthesis({ accents, voices }) {
  const [{ KokoroTTS }, { AutoTokenizer, StyleTextToSpeech2Model }] = await Promise.all([
    import('kokoro-js'),
    import('@huggingface/transformers'),
  ]);
  const [model, tokenizer] = await Promise.all([
    StyleTextToSpeech2Model.from_pretrained(modelId, { dtype: 'fp32', device: 'cpu', cache_dir: cacheDir }),
    AutoTokenizer.from_pretrained(modelId, { cache_dir: cacheDir }),
  ]);
  const tts = new KokoroTTS(model, tokenizer);
  const voiceByAccent = { ...defaultVoices, ...voices };
  for (const accent of accents) {
    const voice = voiceByAccent[accent];
    if (!Object.hasOwn(tts.voices, voice) || (accent !== 'default' && tts.voices[voice].language !== accent)) {
      throw new Error(`Kokoro 音色 ${voice} 不适用于 ${accent}。`);
    }
  }

  return async (text, { accent = 'default', category, format = 'mp3', speed = 1 } = {}) => {
    if (format !== 'mp3' && format !== 'wav') throw new Error('Kokoro 支持 MP3 和 WAV 输出。');
    if (!Number.isFinite(speed) || speed < 0.5 || speed > 2) throw new Error('Kokoro 语速必须在 0.5 到 2.0 之间。');
    const result = await tts.generate(text, { voice: voiceByAccent[accent], speed });
    if (!result.audio.some((sample) => Math.abs(sample) > 0.001)) {
      throw new Error('Kokoro 合成结果没有可播放的信号。');
    }
    const wav = Buffer.from(result.toWav());
    return format === 'wav' ? wav : encodeMp3(wav, category);
  };
}
