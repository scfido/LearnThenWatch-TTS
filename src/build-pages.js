import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { testGroups } from './tts-test-cases.js';

const root = new URL('../', import.meta.url);
const output = new URL('.cache/github-pages/', root);
const models = ['qwen-audio-3.1-tts-next', 'qwen-audio-3.1-tts-flash'];
const accents = [['en-gb', '英式'], ['en-us', '美式']];

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

const audioPaths = [];
const sections = testGroups.map(({ id: group, title, guide, cases }) => {
  const rows = Object.entries(cases).map(([id, text]) => {
    if (!/^[1-5]-\d{2}$/.test(id) || !id.startsWith(`${group}-`)) throw new Error(`试听编号无效 ${id}`);
    const cells = models.map((model, modelIndex) => {
      const label = modelIndex === 0 ? 'Next' : 'Flash';
      const buttons = accents.map(([accent, accentLabel]) => {
        const path = `test-audio/${model}/${id}-${accent}.mp3`;
        audioPaths.push(path);
        const sampleLabel = `${label} · ${accentLabel}`;
        return `<button type="button" class="clip" data-src="${path}" data-text="${escapeHtml(text)}" data-variant="${sampleLabel}" aria-label="播放 ${escapeHtml(text)}，${sampleLabel}" aria-pressed="false">${accentLabel}</button>`;
      }).join('');
      return `<div class="model"><span class="model-label">${label}</span><div class="variants">${buttons}</div></div>`;
    }).join('');
    return `<li class="case"><span class="case-id">${id}</span><p lang="en">${escapeHtml(text)}</p>${cells}</li>`;
  }).join('\n');
  if (!rows) throw new Error(`缺少第 ${group} 组试听样本。`);
  return `<section class="group" id="group-${group}" aria-labelledby="heading-${group}"><h2 id="heading-${group}">${escapeHtml(title)}</h2><p class="group-guide">${escapeHtml(guide)}</p><ul class="cases">${rows}</ul></section>`;
}).join('\n');

await mkdir(output, { recursive: true });
for (const model of models) await mkdir(new URL(`test-audio/${model}/`, output), { recursive: true });
await Promise.all(audioPaths.map((path) => copyFile(new URL(path, root), new URL(path, output))));
for (const asset of ['styles.css', 'player.js']) await copyFile(new URL(`pages/${asset}`, root), new URL(asset, output));
const template = await readFile(new URL('pages/index.html', root), 'utf8');
await writeFile(new URL('index.html', output), template.replace('<!-- LISTENING_GROUPS -->', () => sections));
const caseCount = testGroups.reduce((count, { cases }) => count + Object.keys(cases).length, 0);
console.log(`已构建 ${caseCount} 条对照测试和 ${audioPaths.length} 个 MP3。`);
