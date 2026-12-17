import { createInterface } from 'node:readline/promises';
import { createGenerationSpecification } from '../generator/contract';
import { planThemeSearch } from '../generator/themeInterpreter';
import { getOpenRouterKey } from './credentials';
import { readConfig, selectOpenRouterModel } from './config';
import { parseThemeSearchMode } from './themeSearchMode';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    process.stdout.write('Usage: packcrafter test theme ["theme description"] [--theme-search classic|ai] [--openrouter-model MODEL]\n\nOmit the description to enter it interactively. AI search is the default.\n');
    return;
  }
  const positional: string[] = [];
  let requestedMode: string | undefined;
  let model: string | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    const [name, inline] = arg.split(/=(.*)/s, 2);
    if (name === '--theme-search' || name === '--openrouter-model') {
      const value = inline ?? args[++i];
      if (!value || value.startsWith('--')) throw new Error(`${name} requires a value.`);
      if (name === '--theme-search') requestedMode = value;
      else model = value;
    } else if (arg.startsWith('--')) throw new Error(`Unknown option: ${arg}`);
    else positional.push(arg);
  }
  const mode = parseThemeSearchMode(requestedMode);
  let theme = positional.join(' ');
  if (!theme) {
    if (!process.stdin.isTTY) throw new Error('Provide a theme description or run in an interactive terminal.');
    const input = createInterface({ input: process.stdin, output: process.stdout });
    try { theme = await input.question('Describe your theme: '); } finally { input.close(); }
  }
  const normalized = createGenerationSpecification({ theme, targetModCount: 20 }).intent.normalizedTheme;
  const apiKey = mode === 'ai' ? await getOpenRouterKey() : undefined;
  if (mode === 'ai') model = selectOpenRouterModel(await readConfig(), model);
  const plan = await planThemeSearch(normalized, { mode, apiKey, model, onProgress: (message) => process.stderr.write(`${message}\n`) });
  process.stdout.write(`Theme: ${normalized}\nSearch mode: ${plan.mode}${plan.mode === 'ai' ? ` (${plan.model})` : ''}\n\nSearch phrases:\n${plan.queries.map((query) => `  - ${query}`).join('\n')}\n`);
  if (plan.traits?.length) process.stdout.write(`\nRanking concepts:\n${plan.traits.map((trait) => `  - ${trait}`).join('\n')}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
