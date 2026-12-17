import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { z } from 'zod';
import { readEnvKey, saveEnvKey } from './credentials';
import { DEFAULT_OPENROUTER_MODEL } from '../generator/themeInterpreter';

const configSchema = z.object({ openRouterKeyConfigured: z.boolean().optional(), openRouterApiKey: z.string().min(1).optional(), openRouterModel: z.string().trim().min(1).max(200).optional() }).passthrough();
export type UserConfig = z.infer<typeof configSchema>;

export function selectOpenRouterModel(config: UserConfig, override?: string): string {
  return override ?? config.openRouterModel ?? DEFAULT_OPENROUTER_MODEL;
}

export function configPath(): string {
  return path.join(os.homedir(), '.packcrafter', 'config.json');
}

export async function readConfig(file = configPath(), envFile?: string): Promise<UserConfig> {
  let config: UserConfig;
  try {
    config = configSchema.parse(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error(`Could not read PackCrafter configuration at ${file}.`, { cause: error });
  }
  if (config.openRouterApiKey) {
    try {
      if (!await readEnvKey(envFile)) await saveEnvKey(config.openRouterApiKey, envFile);
      const { openRouterApiKey: _legacyKey, ...rest } = config;
      config = { ...rest, openRouterKeyConfigured: true };
      await saveConfig(config, file);
    } catch {
      throw new Error(`Could not migrate the legacy OpenRouter key from ${file} to .env.`);
    }
  }
  return config;
}

export async function saveConfig(config: UserConfig, file = configPath()): Promise<void> {
  if (config.openRouterApiKey !== undefined) throw new Error('API keys cannot be saved in the configuration file.');
  const directory = path.dirname(file);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.writeFile(file, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  if (process.platform !== 'win32') await fs.chmod(file, 0o600);
}
