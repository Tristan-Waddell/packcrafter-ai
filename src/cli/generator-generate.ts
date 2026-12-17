#!/usr/bin/env node

import * as path from 'path';
import { createGenerationSpecification } from '../generator/contract';
import { GeneratorContractError } from '../generator/errors';
import { generateModrinthPack } from '../generator/workflow';
import { getOpenRouterKey } from './credentials';
import { readConfig, selectOpenRouterModel } from './config';
import { parseThemeSearchMode } from './themeSearchMode';

function option(name: string): string | undefined {
  const prefix = `--${name}=`;
  const inline = process.argv.slice(2).find((argument) => argument.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    process.stdout.write(`PackCrafter local generator\n\nUsage:\n  packcrafter create --theme "cozy farming and exploration" --mods 30 [--theme-search classic|ai] [--openrouter-model MODEL] [--output output/generated] [--java java] [--attempts 8]\n\nAI search is the default. It uses the configured OpenRouter model (openrouter/free by default) and falls back to classic search if unavailable. Use --theme-search classic to skip AI.\nRequires internet access and Java 17. Mod count must be 20–80 and includes required dependencies. The final pack has at most 80 mods.\nSearches Modrinth, checks compatibility and runs a dedicated-server launch proof.\nWrites a .mrpack, JSON report and bounded server log to the output directory.\nA failed launch may leave a draft .mrpack; check the report status before using it.\n`);
    return;
  }
  const args = process.argv.slice(2);
  const positional: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index].startsWith('--')) {
      if (!args[index].includes('=')) index += 1;
    } else {
      positional.push(args[index]);
    }
  }
  const positionalMods = positional.length >= 2 ? positional.pop() : undefined;
  const theme = option('theme') ?? (positional.length ? positional.join(' ') : undefined);
  const mods = option('mods') ?? positionalMods;
  if (!theme || !mods) throw new Error('Both --theme and --mods are required.');
  const specification = createGenerationSpecification({ theme, targetModCount: Number(mods) });
  const outputDirectory = path.resolve(option('output') ?? path.join('output', 'generated'));
  const themeSearch = parseThemeSearchMode(option('theme-search'));
  const openRouterApiKey = themeSearch === 'ai'
    ? await getOpenRouterKey()
    : undefined;
  const result = await generateModrinthPack(specification, {
    outputDirectory,
    themeSearch,
    openRouterApiKey,
    openRouterModel: themeSearch === 'ai' ? selectOpenRouterModel(await readConfig(), option('openrouter-model')) : option('openrouter-model'),
    javaCommand: option('java'),
    maxLaunchAttempts: option('attempts') === undefined ? undefined : Number(option('attempts')),
    onProgress: (message) => process.stderr.write(`${message}\n`),
  });
  const launch = result.launch && (({ logTail: _logTail, ...summary }) => summary)(result.launch);
  const attempts = result.attempts?.map(({ launch: { logTail: _logTail, ...summary }, ...rest }) => ({ ...rest, launch: summary }));
  process.stdout.write(`${JSON.stringify({ ...result, ...(launch ? { launch } : {}), ...(attempts ? { attempts } : {}) }, null, 2)}\n`);
  process.stderr.write(`Report: ${result.reportPath}\n`);
  if (result.logPath) process.stderr.write(`Server log (last 128 KiB): ${result.logPath}\n`);
  if (result.error) process.stderr.write(`Error during ${result.stage ?? 'generation'}: ${result.error}\n`);
  if (result.status !== 'passed') process.exitCode = 1;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${JSON.stringify({ status: 'failed', error: message,
    ...(error instanceof GeneratorContractError ? { code: error.code, details: error.details } : {}),
  }, null, 2)}\n`);
  process.exitCode = 1;
});
