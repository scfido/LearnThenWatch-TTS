import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { comparisonModels, doubaoModel, qwenFlash, qwenNext } from './models/index.js';
import { testGroups } from './tts-test-cases.js';

const root = new URL('../', import.meta.url);
const output = new URL('.cache/github-pages/', root);
const accents = [['en-us', 'flag-us.svg', '美式'], ['en-gb', 'flag-gb.svg', '英式']];
const modelIcons = new Map([
  [qwenNext, ['qwen-next', 'N']],
  [qwenFlash, ['qwen-flash', 'F']],
  [doubaoModel, ['doubao', '豆']],
  ['klein-tts-x1.5-pro', ['klein', 'K']],
  ['kokoro-82m-fp32', ['kokoro', '♥']],
]);

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

const ids = testGroups.flatMap(({ id: group, cases }) => Object.keys(cases).map((id) => {
  if (!/^[1-5]-\d{2}$/.test(id) || !id.startsWith(`${group}-`)) throw new Error(`试听编号无效 ${id}`);
  return id;
}));
const models = await Promise.all(comparisonModels.map(async (model) => {
  const paths = new Set();
  for (const id of ids) {
    await Promise.all(accents.map(async ([accent]) => {
      const path = `test-audio/${model.id}/${id}-${accent}.mp3`;
      const info = await stat(new URL(path, root)).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (info?.isFile() && info.size > 0) paths.add(path);
      else if (!model.optional) throw new Error(`缺少可用的试听文件 ${path}`);
    }));
  }
  return { ...model, paths };
}));
const qwenModels = [qwenNext, qwenFlash];
const modelOrder = [...qwenModels, doubaoModel];
const visibleModels = [
  ...modelOrder.map((id) => models.find((model) => model.id === id)),
  ...models.filter(({ id }) => !modelOrder.includes(id)),
].filter((model) => model?.paths.size);
const sections = testGroups.map(({ id: group, title, guide, cases }) => {
  const rows = Object.entries(cases).map(([id, text]) => {
    const escapedText = escapeHtml(text);
    const columns = accents.map(([accent, flag, accentLabel]) => {
      const clips = visibleModels.map(({ id: model, label, shortLabel = label, playbackLabel = label, paths }) => {
        const path = `test-audio/${model}/${id}-${accent}.mp3`;
        const fullModelName = qwenModels.includes(model) ? model : undefined;
        const sampleLabel = escapeHtml(`${fullModelName ?? playbackLabel} · ${accentLabel}`);
        const buttonLabel = escapeHtml(fullModelName ?? shortLabel);
        const [iconStyle, mark] = modelIcons.get(model) ?? ['', [...shortLabel][0]];
        const icon = `<span class="model-icon" data-icon="${iconStyle}" aria-hidden="true">${escapeHtml(mark)}</span>`;
        if (!paths.has(path)) return `<button type="button" class="clip" disabled title="${buttonLabel} · 未生成" aria-label="${sampleLabel}未生成">${icon}</button>`;
        return `<button type="button" class="clip" title="${buttonLabel}" data-src="${path}" data-text="${escapedText}" data-variant="${sampleLabel}" aria-label="${buttonLabel}，播放${accentLabel}版 ${escapedText}" aria-pressed="false">${icon}</button>`;
      }).join('');
      const headingId = `${id}-${accent}-heading`;
      return `<div class="accent-column" role="group" aria-labelledby="${headingId}"><img class="accent-flag" id="${headingId}" src="${flag}" alt="${accentLabel}" title="${accentLabel}"><div class="accent-buttons">${clips}</div></div>`;
    }).join('');
    return `<li class="case"><span class="case-id">${id}</span><p class="case-text" lang="en">${escapedText}</p><div class="accent-grid">${columns}</div></li>`;
  }).join('\n');
  if (!rows) throw new Error(`缺少第 ${group} 组试听样本。`);
  return `<section class="group" id="group-${group}" aria-labelledby="heading-${group}"><h2 id="heading-${group}">${escapeHtml(title)}</h2><p class="group-guide">${escapeHtml(guide)}</p><ul class="cases">${rows}</ul></section>`;
}).join('\n');

await mkdir(output, { recursive: true });
await rm(new URL('test-audio/', output), { recursive: true, force: true });
for (const { id } of visibleModels) await mkdir(new URL(`test-audio/${id}/`, output), { recursive: true });
const audioPaths = visibleModels.flatMap(({ paths }) => [...paths]);
await Promise.all(audioPaths.map((path) => copyFile(new URL(path, root), new URL(path, output))));
for (const asset of ['styles.css', 'player.js', 'mark-github.svg', ...accents.map(([, flag]) => flag)]) {
  await copyFile(new URL(`pages/${asset}`, root), new URL(asset, output));
}
const template = await readFile(new URL('pages/index.html', root), 'utf8');
await writeFile(new URL('index.html', output), template.replace('<!-- LISTENING_GROUPS -->', () => sections));
console.log(`已构建 ${ids.length} 条对照测试和 ${audioPaths.length} 个 MP3。`);
