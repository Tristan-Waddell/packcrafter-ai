#!/usr/bin/env node

import * as path from 'path';
import { createGenerationSpecification } from '../generator/contract';
import { GeneratorContractError } from '../generator/errors';
import { generateModrinthPack } from '../generator/workflow';

function option(name: string): string | undefined {
  const prefix = `--${name}=`;
  const inline = process.argv.slice(2).find((argument) => argument.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    process.stdout.write(`PackCrafter local generator\n\nUsage:\n  npm run generator:generate -- --theme "cozy farming and exploration" --mods 30 [--output output/generated] [--java java]\n\nThis searches Modrinth, selects a dependency-complete pack, validates it, writes a .mrpack and report, and runs a dedicated-server launch proof.\n`);
    return;
  }
  const theme = option('theme');
  const mods = option('mods');
  if (!theme || !mods) throw new Error('Both --theme and --mods are required.');
  const specification = createGenerationSpecification({ theme, targetModCount: Number(mods) });
  const outputDirectory = path.resolve(option('output') ?? path.join('output', 'generated'));
  const result = await generateModrinthPack(specification, {
    outputDirectory,
    javaCommand: option('java'),
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.status !== 'passed') process.exitCode = 1;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${JSON.stringify({ status: 'failed', error: message,
    ...(error instanceof GeneratorContractError ? { code: error.code, details: error.details } : {}),
  }, null, 2)}\n`);
  process.exitCode = 1;
});
