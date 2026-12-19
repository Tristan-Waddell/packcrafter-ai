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

it('removes mods requiring incompatible Java or Minecraft versions from Fabric logs', async () => {
  const make = (slug: string, versionId: string): ModrinthCatalogCandidate => ({
    project: { projectId: slug, slug },
    version: { projectId: slug, versionId, file: { filename: `${slug}.jar` }, dependencies: [] },
  } as unknown as ModrinthCatalogCandidate);
  const masi = make('masi', 'v1');
  const keep = make('keep', 'v2');
  const log = "A potential solution has been determined:\n\t - Replace 'OpenJDK 64-Bit Server VM' (java) 17 with version 21 or later.\nMore details:\n\t - Mod 'Masi' (masi) 1.0.0 requires version 21 or later of 'OpenJDK 64-Bit Server VM' (java), but only the wrong version is present: 17!";
  const spec = createGenerationSpecification({ theme: 'horror', targetModCount: 20 });
  const result = await repairFromFabricLog(log, [masi, keep], {} as ModrinthCatalog, spec, [], new Set(), new Map([['v1', 'masi'], ['v2', 'keep']]));
  expect(result.selected).toEqual([keep]);
  expect(result.actions).toEqual([{ mod: 'masi', action: 'remove', versionId: 'v1', reason: 'Incompatible java requirement.' }]);
});

it('removes requiring mod when installing an undeclared dependency would exceed acceptedMaximum', async () => {
  const make = (slug: string, versionId: string): ModrinthCatalogCandidate => ({
    project: { projectId: slug, slug },
    version: { projectId: slug, versionId, file: { filename: `${slug}.jar` }, dependencies: [], side: { server: 'optional' } },
  } as unknown as ModrinthCatalogCandidate);
  const spec = createGenerationSpecification({ theme: 'magic', targetModCount: 20 }); // acceptedMaximum = 22
  const fillers = Array.from({ length: 21 }, (_, idx) => make(`mod-${idx}`, `v-${idx}`));
  const hive = make('hivequeen', 'v-hive');
  const log = " - Install hexal, version 0.3.1 or later.\n - Mod 'Hive Queen' (hivequeen) 1.0.2 requires version 0.3.1 or later of hexal, which is missing!";
  const ids = new Map<string, string>([['v-hive', 'hivequeen']]);
  const result = await repairFromFabricLog(log, [...fillers, hive], {} as ModrinthCatalog, spec, [], new Set(), ids);
  expect(result.selected).toHaveLength(21);
  expect(result.selected.some((item) => item.project.slug === 'hivequeen')).toBe(false);
});

it('removes leaf conflicting addon when version replacements are exhausted', async () => {
  const create = {
    project: { projectId: 'create', slug: 'create-fabric' },
    version: { projectId: 'create', versionId: 'c1', versionNumber: '6.0.7', releaseType: 'release', dependencies: [], file: { filename: 'create.jar' } },
  } as unknown as ModrinthCatalogCandidate;
  const addon = {
    project: { projectId: 'addon', slug: 'create-sandpaper-overhaul' },
    version: { projectId: 'addon', versionId: 'a1', versionNumber: '1.6', releaseType: 'release', dependencies: [{ type: 'required', projectId: 'create', versionId: null }], file: { filename: 'create_so.jar' } },
  } as unknown as ModrinthCatalogCandidate;
  const catalog = { projectVersions: async () => [create] } as unknown as ModrinthCatalog;
  const spec = createGenerationSpecification({ theme: 'industrial tech', targetModCount: 20 });
  const log = " - Replace mod 'Create' (create) 6.0.7 with version 6.0.7 or later that is compatible with:\n\t - create_so 1.6\nMore details:\n\t - Mod 'Create' (create) 6.0.7 is incompatible with version 1.6 or earlier of mod 'Create: Sandpaper Overhaul' (create_so), yet a conflicting version is present: 1.6!";
  const ids = new Map([['c1', 'create'], ['a1', 'create_so']]);
  const result = await repairFromFabricLog(log, [create, addon], catalog, spec, [], new Set(), ids);
  expect(result.selected).toEqual([create]);
  expect(result.actions[0]).toMatchObject({ action: 'remove', mod: 'create-sandpaper-overhaul' });
});

it('removes mods failing Mixin config bootstrap, datapack registries, or bundled owo-sentinel headless errors', async () => {
  const make = (slug: string, versionId: string): ModrinthCatalogCandidate => ({
    project: { projectId: slug, slug },
    version: { projectId: slug, versionId, file: { filename: `${slug}.jar` }, dependencies: [] },
  } as unknown as ModrinthCatalogCandidate);
  const spec = createGenerationSpecification({ theme: 'building', targetModCount: 20 });

  const pale = make('pale-oak-building-materials', 'v1');
  const mixinLog = 'Caused by: java.lang.RuntimeException: Error parsing or using Mixin config paleoak.mixins.json for mod paleoak\nCaused by: java.lang.IllegalArgumentException: The requested compatibility level JAVA_21 could not be set.';
  const mixinRes = await repairFromFabricLog(mixinLog, [pale], {} as ModrinthCatalog, spec, [], new Set(), new Map([['v1', 'paleoak']]));
  expect(mixinRes.selected).toEqual([]);

  const biomes = make('biomes-addon', 'v2');
  const datapackLog = 'Caused by: java.lang.RuntimeException: Unknown registry key in ResourceKey[minecraft:root / minecraft:worldgen/tree_decorator_type]: biomesaddon:mini_acacia\nFailed to load datapacks, can\'t proceed with server load.';
  const dpRes = await repairFromFabricLog(datapackLog, [biomes], {} as ModrinthCatalog, spec, [], new Set(), new Map([['v2', 'biomesaddon']]));
  expect(dpRes.selected).toEqual([]);

  const stoney = make('stoneycore', 'v3');
  const owoLog = '\t- stoneycore 1.0.0-rev7\n\t   |-- owo-sentinel 0.11.2+1.20\njava.awt.HeadlessException';
  const owoRes = await repairFromFabricLog(owoLog, [stoney], {} as ModrinthCatalog, spec, [], new Set(), new Map([['v3', 'stoneycore']]));
  expect(owoRes.selected).toEqual([]);
});

it('removes mods failing with UnsupportedClassVersionError and repairs Suppressed entrypoint failures together', async () => {
  const make = (slug: string, versionId: string, filename: string): ModrinthCatalogCandidate => ({
    project: { projectId: slug, slug },
    version: { projectId: slug, versionId, file: { filename }, dependencies: [] },
  } as unknown as ModrinthCatalogCandidate);
  const spec = createGenerationSpecification({ theme: 'magic', targetModCount: 20 });
  const sevenSeas = make('dungeons-arise-seven-seas', 'v1', 'seven-seas.jar');
  const spellAddon = make('broken-spell-addon', 'v2', 'broken-spell-addon.jar');
  const good = make('good-mod', 'v3', 'good.jar');
  const log = [
    "java.lang.RuntimeException: Could not execute entrypoint stage 'main' due to errors, provided by 'dungeons_arise_seven_seas' at 'net.aurelj.Main'!",
    '\tSuppressed: java.lang.NoClassDefFoundError: net/spell_engine/api/item/ItemConfig',
    '\t\tat example.SpellAddon.init(SpellAddon.java:10) ~[broken-spell-addon.jar:?]',
    'Caused by: java.lang.UnsupportedClassVersionError: net/aurelj/Main has been compiled by a more recent version of the Java Runtime (class file version 65.0)',
  ].join('\n');
  const ids = new Map([['v1', 'dungeons_arise_seven_seas'], ['v2', 'broken_spell_addon'], ['v3', 'good_mod']]);
  const res = await repairFromFabricLog(log, [sevenSeas, spellAddon, good], {} as ModrinthCatalog, spec, [], new Set(), ids);
  expect(res.selected).toEqual([good]);
  expect(res.actions.map((a) => a.mod)).toEqual(['dungeons-arise-seven-seas', 'broken-spell-addon']);
});

it('prioritizes failing Mixin author over target entrypoint mod and handles unbound registry errors', async () => {
  const make = (slug: string, versionId: string, filename: string): ModrinthCatalogCandidate => ({
    project: { projectId: slug, slug },
    version: { projectId: slug, versionId, file: { filename }, dependencies: [] },
  } as unknown as ModrinthCatalogCandidate);
  const spec = createGenerationSpecification({ theme: 'industrial tech', targetModCount: 20 });

  const techreborn = make('techreborn', 'tr1', 'TechReborn.jar');
  const compat = make('techreborn-player-ability-lib-compat', 'c1', 'compat.jar');
  const mixinEntryLog = [
    "Could not execute entrypoint stage 'main' due to errors, provided by 'techreborn'!",
    'Caused by: java.lang.RuntimeException: Mixin transformation failed',
    '\tat techreborn.TechReborn.onInitialize(TechReborn.java:10) ~[TechReborn.jar:?]',
    'Caused by: org.spongepowered.asm.mixin.throwables.MixinApplyError: Mixin [compat.mixins.json:ArmorMixin from mod techreborn-player-ability-lib-compat] from phase [DEFAULT] in config [compat.mixins.json] FAILED during APPLY',
  ].join('\n');
  const mixinRes = await repairFromFabricLog(mixinEntryLog, [techreborn, compat], {} as ModrinthCatalog, spec, [], new Set(), new Map([['tr1', 'techreborn'], ['c1', 'techreborn-player-ability-lib-compat']]));
  expect(mixinRes.selected).toEqual([techreborn]);
  expect(mixinRes.actions).toEqual([{ mod: 'techreborn-player-ability-lib-compat', action: 'remove', versionId: 'c1' }]);

  const deeper = make('deeperdarker', 'd1', 'deeperdarker.jar');
  const unboundLog = 'java.lang.IllegalStateException: Unbound values in registry ResourceKey[minecraft:root / minecraft:worldgen/biome]: [deeperdarker:blooming_caverns]\nFailed to load datapacks, can\'t proceed with server load.';
  const unboundRes = await repairFromFabricLog(unboundLog, [deeper], {} as ModrinthCatalog, spec, [], new Set(), new Map([['d1', 'deeperdarker']]));
  expect(unboundRes.selected).toEqual([]);
});
