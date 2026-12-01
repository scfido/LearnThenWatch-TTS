import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const accents = { 'en-gb': 'British English', 'en-us': 'American English' };

export const qwenNext = 'qwen-audio-3.1-tts-next';
export const qwenFlash = 'qwen-audio-3.1-tts-flash';
export const doubaoModel = 'doubao-seed-tts-3-0';

const loadQwen = () => import('./qwen.js');

export const comparisonModels = [
  { id: qwenNext, label: 'Qwen Next', load: loadQwen },
  { id: qwenFlash, label: 'Qwen Flash', load: loadQwen },
  { id: 'klein-tts-x1.5-pro', label: 'Klein Pro', playbackLabel: 'Klein-TTS-X1.5-Pro', load: () => import('./klein.js') },
  { id: 'kokoro-82m-fp32', label: 'Kokoro FP32', shortLabel: 'Kokoro', load: () => import('./kokoro.js') },
  { id: doubaoModel, label: '豆包 TTS 3.0', shortLabel: '豆包 3.0', optional: true, load: () => import('./doubao.js') },
];

export async function createSynthesis({ model, accents = ['default'], voices = {}, adapter, usage } = {}) {
  if (adapter) {
    const { createTts } = await import(pathToFileURL(resolve(adapter)).href);
    if (typeof createTts !== 'function') throw new Error('适配器需导出 createTts({ model, voices })。');
    const synthesize = await createTts({ model, voices });
    if (typeof synthesize !== 'function') throw new Error('适配器的 createTts 需返回合成函数。');
    return synthesize;
  }
  const builtin = comparisonModels.find(({ id }) => id === model);
  const qwenVariant = !model || /^qwen-audio-.+-tts-(?:next|flash|plus)$/.test(model);
  const load = builtin?.load ?? (qwenVariant ? loadQwen : undefined);
  if (!load) throw new Error(`未知模型 ${model}。试听时可通过 --adapter 指定服务适配器。`);
  const provider = await load();
  return provider.createSynthesis({ model, accents, voices, usage });
}

export async function prepareCourseSynthesis(model) {
  if (model === doubaoModel) {
    const { prepareDoubaoCourse } = await import('./doubao.js');
    return prepareDoubaoCourse();
  }
  const { prepareQwenCourse } = await loadQwen();
  return prepareQwenCourse(model);
}
