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
  const log = "Could not execute entrypoint stage 'main' provided by 'mod_id'\n\tCaused by: java.lang.Exception: suppressed\n at example.Other.init(Other.java:1) ~[other.jar:?]\nCaused by: java.lang.NoClassDefFoundError\n at example.Mod.init(Mod.java:1) ~[broken.jar:?]\n";
  const catalog = {} as ModrinthCatalog;
  const specification = createGenerationSpecification({ theme: 'cozy farming', targetModCount: 20 });
  const result = await repairFromFabricLog(log, [original], catalog, specification, [original, alternative]);
  expect(result.selected).toEqual([alternative]);
  expect(result.actions).toEqual([{ mod: 'cozy-cafe', action: 'replace', versionId: 'other' }]);
  expect(crashingEntrypointCandidate(log.replace('broken.jar', 'unknown.jar'), [original])).toBeUndefined();
});

it('removes a repeatedly crashing non-baseline project after trying another version', async () => {
  const make = (id: string): ModrinthCatalogCandidate => ({
    project: { projectId: 'project', slug: 'broken-mod' },
    version: { projectId: 'project', versionId: id, dependencies: [], file: { filename: `${id}.jar` } },
  } as unknown as ModrinthCatalogCandidate);
  const original = make('one');
  const alternative = make('two');
  const spec = createGenerationSpecification({ theme: 'farming', targetModCount: 20 });
  const failures = new Map<string, number>();
  const first = await repairFromFabricLog("Could not execute entrypoint stage\nCaused by: error\n at x ~[one.jar:?]", [original], {} as ModrinthCatalog, spec, [original, alternative], new Set(), new Map(), new Set(), failures);
  expect(first.selected).toEqual([alternative]);
  const second = await repairFromFabricLog("Could not execute entrypoint stage\nCaused by: error\n at x ~[two.jar:?]", [alternative], {} as ModrinthCatalog, spec, [original, alternative], new Set(), new Map(), new Set(), failures);
  expect(second.selected).toEqual([]);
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

it('uses Fabric runtime IDs and selects the exact requested version', async () => {
  const make = (id: string, versionNumber: string): ModrinthCatalogCandidate => ({
    project: { projectId: 'lib', slug: 'different-project-slug' },
    version: { projectId: 'lib', versionId: id, versionNumber, releaseType: 'release', dependencies: [] },
  } as unknown as ModrinthCatalogCandidate);
  const old = make('old', '2.1.3');
  const wanted = make('wanted', '2.1.2');
  const catalog = { projectVersions: async () => [old, wanted] } as unknown as ModrinthCatalog;
  const spec = createGenerationSpecification({ theme: 'farming', targetModCount: 20 });
  const result = await repairFromFabricLog(" - Replace mod 'Resourcefulconfig' (resourcefulconfig) 2.1.3 with version 2.1.2.", [old], catalog, spec, [], new Set(), new Map([['old', 'resourcefulconfig']]));
  expect(result.selected).toEqual([wanted]);
});

it('tries an untested version when Fabric requests any compatible replacement', async () => {
  const make = (id: string): ModrinthCatalogCandidate => ({
    project: { projectId: 'project', slug: 'medieval-origins' },
    version: { projectId: 'project', versionId: id, releaseType: 'release', dependencies: [] },
  } as unknown as ModrinthCatalogCandidate);
  const current = make('current');
  const tried = make('tried');
  const alternative = make('alternative');
  const catalog = { projectVersions: async () => [current, tried, alternative] } as unknown as ModrinthCatalog;
  const spec = createGenerationSpecification({ theme: 'medieval dragons', targetModCount: 30 });
  const log = " - Replace mod 'Medieval Origins Revival' (medievalorigins) 6.7.9 with any version that is compatible with:\n - icarus 2.14.1";
  const result = await repairFromFabricLog(log, [current], catalog, spec, [], new Set(['tried']), new Map([['current', 'medievalorigins']]));
  expect(result.selected).toEqual([alternative]);
});

it('handles a Minecraft version prefix when matching Fabric minimum versions', async () => {
  const make = (id: string, versionNumber: string): ModrinthCatalogCandidate => ({
    project: { projectId: 'lib', slug: 'collective' },
    version: { projectId: 'lib', versionId: id, versionNumber, releaseType: 'release', dependencies: [] },
  } as unknown as ModrinthCatalogCandidate);
  const old = make('old', '1.20.1-6.74-fabric');
  const latest = make('latest', '1.20.1-9.0-fabric');
  const catalog = { projectVersions: async () => [latest, old] } as unknown as ModrinthCatalog;
  const spec = createGenerationSpecification({ theme: 'farming', targetModCount: 20 });
  const result = await repairFromFabricLog(" - Replace mod 'Collective' (collective) 6.74 with version 8.40 or later.", [old], catalog, spec);
  expect(result.selected).toEqual([latest]);
});

it('removes only the selected JAR named in a Fabric removal suggestion', async () => {
  const candidate = { project: { slug: 'conflicting-mod' }, version: {
    projectId: 'conflicting-project', versionId: 'v1', file: { filename: 'conflicting.jar' }, dependencies: [],
  } } as unknown as ModrinthCatalogCandidate;
  const specification = createGenerationSpecification({ theme: 'automation', targetModCount: 20 });
  const log = " - Remove mod 'Conflicting Mod' (conflicting) 1.0 (C:\\server\\mods\\conflicting.jar).";
  const result = await repairFromFabricLog(log, [candidate], {} as ModrinthCatalog, specification);
  expect(result.selected).toEqual([]);
  expect(result.actions).toEqual([{ mod: 'conflicting-mod', action: 'remove', versionId: 'v1' }]);
});

it('removes the identified requiring mod when its missing dependency cannot be found', async () => {
  const candidate = { project: { slug: 'farming-experience-core' }, version: {
    projectId: 'project', versionId: 'v1', file: { filename: 'farming.jar' }, dependencies: [],
  } } as unknown as ModrinthCatalogCandidate;
  const catalog = { search: async () => [] } as unknown as ModrinthCatalog;
  const specification = createGenerationSpecification({ theme: 'farming', targetModCount: 20 });
  const log = " - Install cratedelight, any version.\n - Mod 'Farming Experience' (farmingexperience) 1.0 requires any version of cratedelight, which is missing!";
  const ids = new Map([['v1', 'farmingexperience']]);
  const result = await repairFromFabricLog(log, [candidate], catalog, specification, [], new Set(), ids);
  expect(result.actions).toEqual([{ mod: 'farming-experience-core', action: 'remove', versionId: 'v1', reason: 'Server dependency cratedelight is unavailable.' }]);
  const protectedResult = await repairFromFabricLog(log, [candidate], catalog, specification, [], new Set(), ids, new Set(['project']));
  expect(protectedResult.selected).toEqual([candidate]);
});

it('removes server mods requiring client-only dependencies and their dependants', async () => {
  const make = (slug: string, id: string, side: string, dependencies: unknown[] = []) => ({
    project: { slug }, version: { projectId: slug, versionId: id, side: { server: side }, dependencies, file: { filename: `${slug}.jar` } },
  } as unknown as ModrinthCatalogCandidate);
  const polytone = make('polytone', 'poly', 'unsupported');
  const indium = make('indium', 'indium', 'unsupported');
  const believe = make('believe-mod', 'believe', 'optional');
  const timber = make('timber-frames', 'timber', 'optional');
  const addon = make('addon', 'addon', 'optional', [{ type: 'required', projectId: 'believe-mod', versionId: null }]);
  const log = " - Install polytone, version 1.20-3.2.9 or later.\n - Install indium, version 1.0.36+mc1.20.1.\n - Mod 'Believe Mod' (believemod) 1.20.1 requires version 1.20-3.2.9 or later of polytone, which is missing!\n - Mod 'Timber Frames' (timber_frames) 3.0 requires version 1.0.36+mc1.20.1 of indium, which is missing!";
  const ids = new Map([['believe', 'believemod'], ['timber', 'timber_frames']]);
  const result = await repairFromFabricLog(log, [polytone, indium, believe, timber, addon], {} as ModrinthCatalog, createGenerationSpecification({ theme: 'farming', targetModCount: 20 }), [], new Set(), ids);
  expect(result.selected).toEqual([polytone, indium]);
  expect(result.actions.map((action) => action.mod)).toEqual(['believe-mod', 'timber-frames', 'addon']);
});

it('does not install a client-only dependency as a server repair', async () => {
  const source = { project: { slug: 'source' }, version: { projectId: 'source', versionId: 'source', dependencies: [] } } as unknown as ModrinthCatalogCandidate;
  const client = { project: { slug: 'polytone' }, version: { projectId: 'poly', versionId: 'poly', releaseType: 'release', side: { server: 'unsupported' }, dependencies: [] } } as unknown as ModrinthCatalogCandidate;
  const catalog = { search: async () => [client] } as unknown as ModrinthCatalog;
  const result = await repairFromFabricLog(" - Install polytone, any version.\n - Mod 'Source' (source) 1.0 requires any version of polytone, which is missing!", [source], catalog, createGenerationSpecification({ theme: 'farming', targetModCount: 20 }), [], new Set(), new Map([['source', 'source']]));
  expect(result.selected).toEqual([]);
  expect(result.actions[0]).toMatchObject({ action: 'remove', mod: 'source' });
});

it('removes an unambiguous mod responsible for a failed mixin', async () => {
  const candidate = { project: { slug: 'reduced-loot' }, version: {
    projectId: 'project', versionId: 'v1', file: { filename: 'reducedloot.jar' }, dependencies: [],
  } } as unknown as ModrinthCatalogCandidate;
  const spec = createGenerationSpecification({ theme: 'farming', targetModCount: 20 });
  const log = 'Mixin [reducedloot.mixins.json:LootMixin from mod reducedloot] from phase [DEFAULT] in config [reducedloot.mixins.json] FAILED during APPLY';
  const result = await repairFromFabricLog(log, [candidate], {} as ModrinthCatalog, spec, [], new Set(), new Map([['v1', 'reducedloot']]));
  expect(result.actions).toEqual([{ mod: 'reduced-loot', action: 'remove', versionId: 'v1' }]);
});

it('extracts actionable Fabric suggestions without treating Java as a mod automatically', () => {
  expect(fabricSuggestions(" - Install architectury, version 9.2.14 or later.\n - Replace mod 'GeckoLib 4' (geckolib) 4.4.8 with version 4.8.3 or later.\n - Replace Java 17 with Java 21.")).toEqual([
    { action: 'install', id: 'architectury' }, { action: 'replace', id: 'geckolib' },
  ]);
});
