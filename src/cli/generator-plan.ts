#!/usr/bin/env node

import {
  createGenerationSpecification,
  GENERATOR_V1_PROFILE,
  GeneratorContractError,
} from '../generator';

const HELP = `PackCrafter generator contract

Validates a request against the first supported generator profile. This command
does not build a pack yet; it is the stable entry point for the rewritten core.

Usage:
  npm run generator:plan -- --theme "automation and exploration" --mods 40

Options:
  --theme <text>         Required pack description
  --mods <number>        Required target total, including dependencies (20-120)
  --game <value>         Defaults to minecraft
  --edition <value>      Defaults to java
  --mc-version <value>   Defaults to 1.20.1
  --loader <value>       Defaults to fabric
  --source <value>       Defaults to modrinth
  --help                 Show this help
`;

const ALLOWED_OPTIONS = new Set([
  'theme',
  'mods',
  'game',
  'edition',
  'mc-version',
  'loader',
  'source',
  'help',
]);

function parseArguments(args: string[]): Record<string, string> {
  const values: Record<string, string> = {};

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument.startsWith('--')) {
      throw new Error(`Unexpected argument: ${argument}`);
    }

    const equalsIndex = argument.indexOf('=');
    if (equalsIndex !== -1) {
      const key = argument.slice(2, equalsIndex);
      if (!ALLOWED_OPTIONS.has(key)) {
        throw new Error(`Unknown option: --${key}.`);
      }
      values[key] = argument.slice(equalsIndex + 1);
      continue;
    }

    const key = argument.slice(2);
    if (!ALLOWED_OPTIONS.has(key)) {
      throw new Error(`Unknown option: --${key}.`);
    }
    if (key === 'help') {
      values.help = 'true';
      continue;
    }

    const value = args[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`Missing value for --${key}.`);
    }
    values[key] = value;
    index += 1;
  }

  return values;
}

function main(): void {
  try {
    const args = parseArguments(process.argv.slice(2));
    if (args.help === 'true') {
      process.stdout.write(HELP);
      return;
    }

    if (!args.theme) {
      throw new Error('Missing required option --theme.');
    }
    if (!args.mods) {
      throw new Error('Missing required option --mods.');
    }

    const specification = createGenerationSpecification({
      theme: args.theme,
      targetModCount: Number(args.mods),
      game: args.game ?? GENERATOR_V1_PROFILE.game,
      edition: args.edition ?? GENERATOR_V1_PROFILE.edition,
      minecraftVersion: args['mc-version'] ?? GENERATOR_V1_PROFILE.minecraftVersion,
      loader: args.loader ?? GENERATOR_V1_PROFILE.loader,
      source: args.source ?? GENERATOR_V1_PROFILE.source,
    });

    process.stdout.write(`${JSON.stringify({ status: 'accepted', specification }, null, 2)}\n`);
  } catch (error) {
    if (error instanceof GeneratorContractError) {
      process.stderr.write(`${JSON.stringify({
        status: 'rejected',
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      }, null, 2)}\n`);
      process.exitCode = 2;
      return;
    }

    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n\n${HELP}`);
    process.exitCode = 2;
  }
}

main();
