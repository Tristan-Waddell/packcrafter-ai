import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import * as path from 'path';
import { afterEach, expect, it, vi } from 'vitest';
import * as yauzl from 'yauzl';
import { createGenerationSpecification } from './contract';
import { ModrinthCatalog } from './catalog/modrinth';
import { generateModrinthPack, packName, writeMrpack } from './workflow';
import { KNOWN_GOOD_FABRIC_1201_MANIFEST } from './fixtures/knownGoodFabric1201';

let directory: string | undefined;

it('creates a safe pack name from the theme and Minecraft version', () => {
  expect(packName(createGenerationSpecification({ theme: 'Cozy farming / exploration', targetModCount: 20 })))
    .toBe('Cozy-farming-exploration-1.20.1-packcrafter-ai');
  expect(packName(createGenerationSpecification({ theme: '///', targetModCount: 20 })))
    .toBe('theme-1.20.1-packcrafter-ai');
});

it('includes the supplied icon in generated archives', async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'packcrafter-icon-'));
  const archivePath = path.join(directory, 'pack.mrpack');
  await writeMrpack(archivePath, KNOWN_GOOD_FABRIC_1201_MANIFEST);
  const icon = await new Promise<Buffer>((resolve, reject) => {
    yauzl.open(archivePath, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(error ?? new Error('Could not open archive'));
      zip.on('error', reject);
      zip.on('end', () => reject(new Error('Icon missing from archive')));
      zip.on('entry', (entry) => {
        if (entry.fileName !== 'overrides/icon.png') return zip.readEntry();
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return reject(streamError ?? new Error('Could not read icon'));
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('error', reject);
          stream.on('end', () => { resolve(Buffer.concat(chunks)); zip.close(); });
        });
      });
      zip.readEntry();
    });
  });
  expect(icon).toEqual(await readFile(path.join(__dirname, '../../assets/packcrafter-box.png')));
});

it('does not overwrite an existing pack', async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'packcrafter-existing-'));
  const archivePath = path.join(directory, 'pack.mrpack');
  await writeMrpack(archivePath, KNOWN_GOOD_FABRIC_1201_MANIFEST);
  const original = await readFile(archivePath);
  await expect(writeMrpack(archivePath, KNOWN_GOOD_FABRIC_1201_MANIFEST)).rejects.toMatchObject({ code: 'EEXIST' });
  expect(await readFile(archivePath)).toEqual(original);
});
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
  expect(path.dirname(result.reportPath)).toBe(path.join(directory, 'reports'));
  expect(result).toMatchObject({ status: 'validation-failed', stage: 'catalog search' });
  expect(result.error).toContain('network unavailable');
  expect(report).toMatchObject({ status: result.status, stage: result.stage, error: result.error });
  expect(progress.some((message) => message.includes('Searching Modrinth'))).toBe(true);
});
