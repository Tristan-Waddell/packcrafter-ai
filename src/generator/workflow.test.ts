import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import * as path from 'path';
import { afterEach, expect, it, vi } from 'vitest';
import { createGenerationSpecification } from './contract';
import { ModrinthCatalog } from './catalog/modrinth';
import { generateModrinthPack } from './workflow';

let directory: string | undefined;
afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
  vi.unstubAllGlobals();
});

it('uses AI concepts in catalog queries and records the plan on failure', async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'packcrafter-workflow-'));
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ searchQueries: ['herbalism', 'nature magic'], desiredTraits: ['peaceful'] }) } }] }))));
  const search = vi.fn(async (_query: string) => { throw new Error('catalog unavailable'); });
  const result = await generateModrinthPack(createGenerationSpecification({ theme: 'magical forest', targetModCount: 20 }), {
    outputDirectory: directory, catalog: { search } as unknown as ModrinthCatalog,
    resolveFabricLoader: async () => '0.20.1', themeSearch: 'ai', openRouterApiKey: 'test',
  });
  expect(search.mock.calls.map((call) => call[0])).toEqual(['magical forest', 'herbalism', 'nature magic', 'magical', 'forest']);
  expect(result.themeSearch).toMatchObject({ mode: 'ai', traits: ['peaceful'] });
  expect(JSON.parse(await readFile(result.reportPath, 'utf8')).themeSearch).toEqual(result.themeSearch);
});

it('falls back to classic queries when AI mode has no key', async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'packcrafter-workflow-'));
  const search = vi.fn(async (_query: string) => { throw new Error('catalog unavailable'); });
  const result = await generateModrinthPack(createGenerationSpecification({ theme: 'cozy farming', targetModCount: 20 }), {
    outputDirectory: directory, catalog: { search } as unknown as ModrinthCatalog,
    resolveFabricLoader: async () => '0.20.1', themeSearch: 'ai', openRouterApiKey: '',
  });
  expect(search.mock.calls.map((call) => call[0])).toEqual(['cozy farming', 'cozy', 'farming']);
  expect(result.themeSearch).toMatchObject({ mode: 'classic', fallbackReason: 'OPENROUTER_API_KEY is not set' });
});

it('writes a diagnostic report and returns its location when catalog access fails', async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'packcrafter-workflow-'));
  const catalog = new ModrinthCatalog({ fetch: async () => { throw new Error('network unavailable'); } });
  const progress: string[] = [];
  const result = await generateModrinthPack(
    createGenerationSpecification({ theme: 'cozy farming', targetModCount: 20 }),
    { outputDirectory: directory, catalog, resolveFabricLoader: async () => '0.20.1', onProgress: (message) => progress.push(message) },
  );
  const report = JSON.parse(await readFile(result.reportPath, 'utf8'));
  expect(result).toMatchObject({ status: 'validation-failed', stage: 'catalog search' });
  expect(result.error).toContain('network unavailable');
  expect(report).toMatchObject({ status: result.status, stage: result.stage, error: result.error });
  expect(progress.some((message) => message.includes('Searching Modrinth'))).toBe(true);
});
