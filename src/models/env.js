import { readFile, writeFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
const exampleFile = new URL('../../.env.example', import.meta.url);

export async function loadEnv() {
  const template = await readFile(exampleFile, 'utf8');
  try {
    await writeFile(envFile, template, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  loadEnvFile(envFile);
  return { ...parseEnv(template), ...process.env };
}
