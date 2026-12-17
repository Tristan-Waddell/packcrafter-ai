import { emitKeypressEvents } from 'node:readline';
import { createInterface } from 'node:readline/promises';
import { readConfig, saveConfig, selectOpenRouterModel } from './config';
import { envPath, saveEnvKey } from './credentials';

function promptKey(): Promise<string> {
  return new Promise((resolve, reject) => {
    let value = '';
    const wasRaw = process.stdin.isRaw;
    emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const finish = (cancelled: boolean): void => {
      process.stdin.removeListener('keypress', onKeypress);
      process.stdin.setRawMode(Boolean(wasRaw));
      process.stdin.pause();
      process.stdout.write('\n');
      if (cancelled) reject(new Error('Setup cancelled.'));
      else resolve(value.trim());
    };
    const onKeypress = (text: string | undefined, key: { name?: string; ctrl?: boolean; meta?: boolean }): void => {
      if (key.ctrl && key.name === 'c') return finish(true);
      if (key.name === 'return' || key.name === 'enter') return finish(false);
      if (key.name === 'backspace' || key.name === 'delete') value = Array.from(value).slice(0, -1).join('');
      else if (text && !key.ctrl && !key.meta && !/[\x00-\x1f\x7f]/.test(text)) value += text;
      process.stdout.write(`\r\x1b[2KOpenRouter API key: ${'.'.repeat(Array.from(value).length)}`);
    };
    process.stdin.on('keypress', onKeypress);
  });
}

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    process.stdout.write('Usage: packcrafter setup\n\nConfigure an OpenRouter API key and model, or keep the existing settings.\n');
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Setup requires an interactive terminal.');
  const config = await readConfig();
  process.stdout.write(`PackCrafter setup\n\nAn OpenRouter API key enables optional AI theme search.\nGet a key at https://openrouter.ai/keys\n${config.openRouterKeyConfigured ? 'A key is configured. Enter a new key to replace it.\n' : ''}Press Enter to skip.\n\nOpenRouter API key: `);
  const key = await promptKey();
  if (key) {
    try {
      await saveEnvKey(key);
    } catch {
      throw new Error('Cannot save the key in the local .env file.');
    }
    await saveConfig({ ...config, openRouterKeyConfigured: true });
    process.stdout.write(`Key saved in ${envPath()}.\n`);
  } else {
    process.stdout.write('Key unchanged.\n');
  }
  const currentModel = selectOpenRouterModel(config);
  process.stdout.write('\nChoose an OpenRouter model ID. Models other than openrouter/free may have a cost.\n');
  const input = createInterface({ input: process.stdin, output: process.stdout });
  let model: string;
  try { model = (await input.question(`OpenRouter model [${currentModel}]: `)).trim() || currentModel; }
  finally { input.close(); }
  if (model.length > 200 || /\s/.test(model)) throw new Error('Enter a valid OpenRouter model ID without spaces (up to 200 characters).');
  await saveConfig({ ...config, ...(key ? { openRouterKeyConfigured: true } : {}), openRouterModel: model });
  process.stdout.write(`Model set to ${model}. AI search is the default when creating a pack.\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
