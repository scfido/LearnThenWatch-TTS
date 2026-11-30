import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);

// Use the same British diphthong symbols as the model's Misaki front end.
const symbols = {
  aɪ: 'I', aʊ: 'W', eɪ: 'A', ɔɪ: 'Y', əʊ: 'Q', eə: 'ɛː', iə: 'ɪə',
  dʒ: 'ʤ', tʃ: 'ʧ', r: 'ɹ', e: 'ɛ', o: 'ɔ', ɐ: 'ə', ɚ: 'əɹ', x: 'k', ç: 'k', ɬ: 'l',
};

function modelPhonemes(ipa) {
  return ipa.replace(/\^/g, '')
    .replace(/aɪ|aʊ|eɪ|ɔɪ|əʊ|eə|iə|dʒ|tʃ|[reoɐɚxçɬ]/gu, (phone) => symbols[phone])
    .replace(/(\S)\u0329/gu, 'ᵊ$1')
    .replace(/[\u0329\u032a\u0303]/gu, '');
}

export function britishWord(ipa) {
  return modelPhonemes(ipa.slice(1, -1));
}

export async function loadBritishSentences() {
  const executable = require.resolve('espeak-ng/dist/espeak-ng.js');
  const { default: createEspeak } = await import(pathToFileURL(executable));
  const wasm = await WebAssembly.compile(await readFile(join(dirname(executable), 'espeak-ng.wasm')));

  async function phonemize(text) {
    const espeak = await createEspeak({
      arguments: ['--phonout', 'out', '-q', '--ipa', '--tie=^', '-v', 'en-gb-x-rp', text],
      instantiateWasm(imports, done) {
        WebAssembly.instantiate(wasm, imports).then((instance) => done(instance, wasm));
        return {};
      },
      print() {},
      printErr() {},
    });
    return espeak.FS.readFile('out', { encoding: 'utf8' }).trim().split(/\r?\n/)
      .map((clause) => clause.replace(/\([a-z-]+\)/gi, '').trim()).filter(Boolean);
  }

  return async (sentence) => {
    const clauses = await phonemize(sentence);
    const punctuation = Array.from(sentence.matchAll(/[,:;.!?]+(?=\s|["'”’)]|$)/gu), (match) => match[0]);
    if (clauses.length === punctuation.length) {
      return clauses.map((clause, index) => modelPhonemes(clause) + punctuation[index]).join(' ');
    }
    const ending = sentence.match(/[.!?](?=["'”’)]*$)/u)?.[0] ?? '.';
    return clauses.map(modelPhonemes).join(', ') + ending;
  };
}
