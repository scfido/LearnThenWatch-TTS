import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { comparisonModels } from './models/index.js';
import { testGroups } from './tts-test-cases.js';

const root = new URL('../', import.meta.url);
const output = new URL('.cache/github-pages/', root);
const accents = [['en-gb', '英式'], ['en-us', '美式']];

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
const visibleModels = models.filter(({ paths }) => paths.size);
const sections = testGroups.map(({ id: group, title, guide, cases }) => {
  const rows = Object.entries(cases).map(([id, text]) => {
    const escapedText = escapeHtml(text);
    const cells = visibleModels.map(({ id: model, label, playbackLabel = label, paths }) => {
      const buttons = accents.map(([accent, accentLabel]) => {
        const path = `test-audio/${model}/${id}-${accent}.mp3`;
        const sampleLabel = escapeHtml(`${playbackLabel} · ${accentLabel}`);
        if (!paths.has(path)) return `<span class="clip-missing" aria-label="${sampleLabel}未生成">${accentLabel}未生成</span>`;
        return `<button type="button" class="clip" data-src="${path}" data-text="${escapedText}" data-variant="${sampleLabel}" aria-label="播放 ${escapedText}，${sampleLabel}" aria-pressed="false">${accentLabel}</button>`;
      }).join('');
      return `<div class="model"><span class="model-label">${escapeHtml(label)}</span><div class="variants">${buttons}</div></div>`;
    }).join('');
    return `<li class="case"><span class="case-id">${id}</span><p lang="en">${escapedText}</p>${cells}</li>`;
  }).join('\n');
  if (!rows) throw new Error(`缺少第 ${group} 组试听样本。`);
  return `<section class="group" id="group-${group}" aria-labelledby="heading-${group}"><h2 id="heading-${group}">${escapeHtml(title)}</h2><p class="group-guide">${escapeHtml(guide)}</p><ul class="cases" style="--model-count:${visibleModels.length}">${rows}</ul></section>`;
}).join('\n');

await mkdir(output, { recursive: true });
await rm(new URL('test-audio/', output), { recursive: true, force: true });
for (const { id } of visibleModels) await mkdir(new URL(`test-audio/${id}/`, output), { recursive: true });
const audioPaths = visibleModels.flatMap(({ paths }) => [...paths]);
await Promise.all(audioPaths.map((path) => copyFile(new URL(path, root), new URL(path, output))));
for (const asset of ['styles.css', 'player.js']) await copyFile(new URL(`pages/${asset}`, root), new URL(asset, output));
const template = await readFile(new URL('pages/index.html', root), 'utf8');
await writeFile(new URL('index.html', output), template.replace('<!-- LISTENING_GROUPS -->', () => sections));
console.log(`已构建 ${ids.length} 条对照测试和 ${audioPaths.length} 个 MP3。`);
