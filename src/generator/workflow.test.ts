import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import * as path from 'path';
import { afterEach, expect, it } from 'vitest';
import { createGenerationSpecification } from './contract';
import { ModrinthCatalog } from './catalog/modrinth';
import { generateModrinthPack } from './workflow';

let directory: string | undefined;
afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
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
