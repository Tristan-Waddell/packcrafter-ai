import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { readConfig, saveConfig, selectOpenRouterModel } from './config';

it('selects the command override, configured model, then free router', () => {
  expect(selectOpenRouterModel({})).toBe('openrouter/free');
  expect(selectOpenRouterModel({ openRouterModel: 'provider/model' })).toBe('provider/model');
  expect(selectOpenRouterModel({ openRouterModel: 'provider/model' }, 'other/model')).toBe('other/model');
});

it('migrates a legacy key into .env and removes it from configuration', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'packcrafter-config-'));
  const file = path.join(directory, 'nested', 'config.json');
  const envFile = path.join(directory, '.env');
  try {
    expect(await readConfig(file)).toEqual({});
    await saveConfig({ futureSetting: true }, file);
    await writeFile(file, JSON.stringify({ openRouterApiKey: 'example-key', futureSetting: true }));
    expect(await readConfig(file, envFile)).toEqual({ openRouterKeyConfigured: true, futureSetting: true });
    expect(await readFile(envFile, 'utf8')).toContain('example-key');
    expect(await readFile(file, 'utf8')).not.toContain('example-key');
    await expect(saveConfig({ openRouterApiKey: 'example-key' }, file)).rejects.toThrow();
    await writeFile(file, '{ invalid');
    await expect(readConfig(file)).rejects.toThrow('Could not read PackCrafter configuration');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('retains the legacy key when .env cannot be written', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'packcrafter-config-'));
  const file = path.join(directory, 'config.json');
  try {
    await writeFile(file, JSON.stringify({ openRouterApiKey: 'example-key' }));
    await expect(readConfig(file, path.join(directory, 'missing', '.env'))).rejects.toThrow('Could not migrate');
    expect(JSON.parse(await readFile(file, 'utf8')).openRouterApiKey).toBe('example-key');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
