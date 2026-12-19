#!/usr/bin/env node

import * as path from 'path';
import * as fs from 'fs';
import { randomUUID } from 'crypto';
import { createGenerationSpecification } from '../generator/contract';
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

let logPath: string | undefined;

function log(message: string): void {
  if (logPath) fs.appendFileSync(logPath, `${message}\n`);
}

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    process.stdout.write(`PackCrafter local generator\n\nUsage:\n  packcrafter create --theme "cozy farming and exploration" --mods 30 [--theme-search classic|ai] [--no-ai-judge] [--openrouter-model MODEL] [--output output] [--java java] [--attempts 8]\n\nAI search and AI mod curation are enabled by default. They use the configured OpenRouter model (openrouter/free by default) and fall back cleanly if unavailable. Use --theme-search classic to skip all AI, or --no-ai-judge to disable only AI mod judging.\nRequires internet access and Java 17. Mod count must be 20–80 and includes required dependencies. The final pack has at most 80 mods.\nSearches Modrinth, checks compatibility and runs a dedicated-server launch proof.\nWrites packs, reports and logs to separate folders under the output directory. Temporary server files are removed after each attempt.\nCheck the report status before using a generated pack.\n`);
    return;
  }
  const outputDirectory = path.resolve(option('output') ?? 'output');
  const logsDirectory = path.join(outputDirectory, 'logs');
  fs.mkdirSync(logsDirectory, { recursive: true });
  logPath = path.join(logsDirectory, `generation-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.log`);
  fs.writeFileSync(logPath, 'PackCrafter generation log\n', { flag: 'wx' });
  const args = process.argv.slice(2);
  const positional: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--no-ai-judge') {
      continue;
    } else if (args[index].startsWith('--')) {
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
  const themeSearch = parseThemeSearchMode(option('theme-search'));
  const openRouterApiKey = themeSearch === 'ai'
    ? await getOpenRouterKey()
    : undefined;
  const aiJudge = !process.argv.includes('--no-ai-judge');
  process.stderr.write('Generating pack...\n');
  const result = await generateModrinthPack(specification, {
    outputDirectory,
    themeSearch,
    aiJudge,
    openRouterApiKey,
    openRouterModel: themeSearch === 'ai' ? selectOpenRouterModel(await readConfig(), option('openrouter-model')) : option('openrouter-model'),
    javaCommand: option('java'),
    maxLaunchAttempts: option('attempts') === undefined ? undefined : Number(option('attempts')),
    onProgress: log,
  });
  const reason = result.error
    ?? result.launch?.findings.find((finding) => finding.severity === 'error')?.message
    ?? result.compatibility?.findings.find((finding) => finding.severity === 'error')?.message
    ?? (result.status === 'unsatisfiable' ? 'Could not select enough compatible mods for this theme.' : undefined)
    ?? (result.status === 'launch-not-run' ? 'Server launch verification was not run.' : 'Generation did not pass validation.');
  const summary = result.status === 'passed'
    ? `Success!\nPack: ${result.artifactPath}\nLog: ${logPath}\nReport: ${result.reportPath}`
    : `Failed: ${reason}\nLog: ${logPath}\nReport: ${result.reportPath}`;
  log(summary);
  if (result.logPath) log(`Server log: ${result.logPath}`);
  (result.status === 'passed' ? process.stdout : process.stderr).write(`${summary}\n`);
  if (result.status !== 'passed') process.exitCode = 1;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const summary = `Failed: ${message}${logPath ? `\nLog: ${logPath}` : ''}`;
  try { log(summary); } catch { /* Report the original failure even if the log is unavailable. */ }
  process.stderr.write(`${summary}\n`);
  process.exitCode = 1;
});
