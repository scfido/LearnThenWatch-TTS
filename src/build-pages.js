import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('.cache/github-pages/', root);
const models = ['qwen-audio-3.1-tts-next', 'qwen-audio-3.1-tts-flash'];
const groups = ['孤立单词和短语', '英美发音差异', '相似单词辨识度', '句子完整性', '真人自然度'];
const accents = [['en-gb', '英式'], ['en-us', '美式']];

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

const readme = await readFile(new URL('README.md', root), 'utf8');
const fixture = readme.split('<!-- tts-test-cases -->')[1]?.split('<!-- /tts-test-cases -->')[0] ?? '';
const cases = Array.from(fixture.matchAll(/^\|\s*([1-5]-\d{2})\s*\|\s*([^|\r\n]+?)\s*\|([^\r\n]+)$/gm),
  ([, id, text, links]) => ({ id, text, links }));
if (!cases.length || new Set(cases.map(({ id }) => id)).size !== cases.length) {
  throw new Error('README 的试听表缺失或测试编号重复。');
}

const audioPaths = [];
const sections = groups.map((title, index) => {
  const group = index + 1;
  const rows = cases.filter(({ id }) => id.startsWith(`${group}-`)).map(({ id, text, links }) => {
    const cells = models.map((model, modelIndex) => {
      const label = modelIndex === 0 ? 'Next' : 'Flash';
      const buttons = accents.map(([accent, accentLabel]) => {
        const path = `test-audio/${model}/${id}-${accent}.mp3`;
        if (!links.includes(`(${path})`)) throw new Error(`试听表缺少链接 ${path}`);
        audioPaths.push(path);
        const sampleLabel = `${label} · ${accentLabel}`;
        return `<button type="button" class="clip" data-src="${path}" data-text="${escapeHtml(text)}" data-variant="${sampleLabel}" aria-label="播放 ${escapeHtml(text)}，${sampleLabel}" aria-pressed="false">${accentLabel}</button>`;
      }).join('');
      return `<div class="model"><span class="model-label">${label}</span><div class="variants">${buttons}</div></div>`;
    }).join('');
    return `<li class="case"><span class="case-id">${id}</span><p lang="en">${escapeHtml(text)}</p>${cells}</li>`;
  }).join('\n');
  if (!rows) throw new Error(`README 缺少第 ${group} 组试听样本。`);
  return `<section class="group" id="group-${group}" aria-labelledby="heading-${group}"><h2 id="heading-${group}">${title}</h2><ul class="cases">${rows}</ul></section>`;
}).join('\n');

await mkdir(output, { recursive: true });
for (const model of models) await mkdir(new URL(`test-audio/${model}/`, output), { recursive: true });
await Promise.all(audioPaths.map((path) => copyFile(new URL(path, root), new URL(path, output))));
for (const asset of ['styles.css', 'player.js']) await copyFile(new URL(`pages/${asset}`, root), new URL(asset, output));
const template = await readFile(new URL('pages/index.html', root), 'utf8');
await writeFile(new URL('index.html', output), template.replace('<!-- LISTENING_GROUPS -->', () => sections));
console.log(`已构建 ${cases.length} 条对照测试和 ${audioPaths.length} 个 MP3。`);
