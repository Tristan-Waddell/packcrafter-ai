import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { parse } from 'dotenv';

export function envPath(): string {
  return path.resolve(process.cwd(), '.env');
}

export async function readEnvKey(file = envPath()): Promise<string | undefined> {
  try {
    return parse(await fs.readFile(file)).OPENROUTER_API_KEY || undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new Error(`Could not read ${file}.`, { cause: error });
  }
}

export async function saveEnvKey(key: string, file = envPath()): Promise<void> {
  if (!key || /[\r\n]/.test(key)) throw new Error('The OpenRouter key must be a single non-empty line.');
  let contents = '';
  try { contents = await fs.readFile(file, 'utf8'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const line = `OPENROUTER_API_KEY=${JSON.stringify(key)}`;
  const pattern = /^(?:[ \t]*export[ \t]+)?[ \t]*OPENROUTER_API_KEY[ \t]*=.*$/gm;
  const matches = [...contents.matchAll(pattern)];
  if (matches.length) {
    let first = true;
    contents = contents.replace(pattern, () => { if (first) { first = false; return line; } return ''; });
  } else {
    contents += `${contents && !contents.endsWith('\n') ? '\n' : ''}${line}\n`;
  }
  await fs.writeFile(file, contents, { mode: 0o600 });
  if (process.platform !== 'win32') await fs.chmod(file, 0o600);
}

export async function getOpenRouterKey(): Promise<string | undefined> {
  const { readConfig } = await import('./config');
  await readConfig();
  return process.env.OPENROUTER_API_KEY || await readEnvKey();
}
