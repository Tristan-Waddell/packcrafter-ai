import { expect, it } from 'vitest';
import { latestStableFabricLoader } from './fabricLoader';
import { crashingEntrypointCandidate, fabricSuggestions, repairFromFabricLog } from './repair';
import type { ModrinthCatalog, ModrinthCatalogCandidate } from '../catalog/modrinth';
import { createGenerationSpecification } from '../contract';

it('uses the first stable Fabric metadata entry and rejects an unavailable list', async () => {
  const fetcher: typeof fetch = async () => new Response(JSON.stringify([
    { loader: { version: '0.21.0', stable: false } },
    { loader: { version: '0.20.1', stable: true } },
  ]));
  expect(await latestStableFabricLoader('1.20.1', fetcher)).toBe('0.20.1');
  await expect(latestStableFabricLoader('1.20.1', async () => new Response('[]'))).rejects.toThrow('no stable loader');
});

it('retries the uniquely identified crashing mod with another version', async () => {
  const candidate = (versionId: string): ModrinthCatalogCandidate => ({
    project: { projectId: 'project', slug: 'cozy-cafe', title: 'Cozy Cafe', description: '', categories: [], downloads: 0, modifiedAt: '' },
    version: { projectId: 'project', versionId, file: { filename: `${versionId}.jar` }, dependencies: [] },
  } as unknown as ModrinthCatalogCandidate);
  const original = candidate('broken');
  const alternative = candidate('other');
  const log = "Could not execute entrypoint stage 'main' provided by 'mod_id'\nCaused by: java.lang.NoClassDefFoundError\n at example.Mod.init(Mod.java:1) ~[broken.jar:?]\n";
  const catalog = {} as ModrinthCatalog;
  const specification = createGenerationSpecification({ theme: 'cozy farming', targetModCount: 20 });
  const result = await repairFromFabricLog(log, [original], catalog, specification, [original, alternative]);
  expect(result.selected).toEqual([alternative]);
  expect(result.actions).toEqual([{ mod: 'cozy-cafe', action: 'replace', versionId: 'other' }]);
  expect(crashingEntrypointCandidate(log.replace('broken.jar', 'unknown.jar'), [original])).toBeUndefined();
});

it('matches a Fabric mod ID with underscores to the existing Modrinth project', async () => {
  const makeCandidate = (versionId: string): ModrinthCatalogCandidate => ({
    project: { projectId: 'project', slug: 'mezzconfig' },
    version: { projectId: 'project', versionId, releaseType: 'release', dependencies: [] },
  } as unknown as ModrinthCatalogCandidate);
  const old = makeCandidate('old');
  const latest = makeCandidate('latest');
  const catalog = { projectVersions: async () => [latest] } as unknown as ModrinthCatalog;
  const log = " - Replace mod 'MezzConfig' (mezz_config) 0.6.5 with any compatible version.\n";
  const specification = createGenerationSpecification({ theme: 'cozy farming', targetModCount: 20 });
  const result = await repairFromFabricLog(log, [old], catalog, specification);
  expect(result.selected).toEqual([latest]);
  expect(result.actions).toEqual([{ action: 'replace', mod: 'mezz_config', versionId: 'latest' }]);
});

it('extracts actionable Fabric suggestions without treating Java as a mod automatically', () => {
  expect(fabricSuggestions(" - Install architectury, version 9.2.14 or later.\n - Replace mod 'GeckoLib 4' (geckolib) 4.4.8 with version 4.8.3 or later.\n - Replace Java 17 with Java 21.")).toEqual([
    { action: 'install', id: 'architectury' }, { action: 'replace', id: 'geckolib' },
  ]);
});
