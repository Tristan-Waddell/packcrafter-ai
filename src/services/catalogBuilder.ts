import {
  CatalogDependency,
  CatalogMod,
  CatalogSource,
  ModLoader,
  ModrinthProject,
  ModSide,
} from '../types';
import { getVersionsFiltered, getMultipleVersions, scoreVersion, searchProjects, deriveSide, getProject as fetchModrinthProject } from './modrinthClient';
import { denylistConfig, isVersionDenylisted } from '../config/quality';

/**
 * Build a denylist lookup set that includes both the original slug AND a
 * hyphen/underscore-normalised variant so that either the Modrinth slug
 * (hyphenated) or the Fabric mod-id (underscored) will match.
 */
function buildDenySlugSet(): Set<string> {
  const set = new Set<string>();
  for (const entry of denylistConfig.projects) {
    const lower = entry.slug.toLowerCase();
    set.add(lower);
    // Add normalised variant: underscores ↔ hyphens
    const alt = lower.includes('_') ? lower.replace(/_/g, '-') : lower.replace(/-/g, '_');
    if (alt !== lower) set.add(alt);
  }
  return set;
}

const CURSEFORGE_API_BASE = 'https://api.curseforge.com/v1';
const CURSEFORGE_GAME_ID = 432;
const CURSEFORGE_CLASS_ID = 6; // Mods

export interface CatalogProvider {
  source: CatalogSource;
  search(query: string, mcVersion: string, loader: ModLoader, limit: number, seen?: Set<string>): Promise<CatalogMod[]>;
  getProject(projectId: string, mcVersion: string, loader: ModLoader): Promise<CatalogMod | null>;
}

function mapModrinthDependencyType(value: string): CatalogDependency['dependencyType'] {
  if (value === 'required' || value === 'optional' || value === 'embedded' || value === 'incompatible') {
    return value;
  }
  return 'optional';
}

function isLoaderCompatible(mod: CatalogMod, loader: ModLoader): boolean {
  return mod.loaders.includes(loader);
}

function isGameVersionCompatible(mod: CatalogMod, mcVersion: string): boolean {
  // Require exact MC version match to prevent "1.20" versions being included in "1.20.1" packs.
  // Fabric Loader enforces strict version ranges declared in fabric.mod.json, so a mod
  // tagged only for "1.20" can explicitly reject "1.20.1" even though it's a patch release.
  return mod.gameVersions.includes(mcVersion);
}

async function fetchCurseforge<T>(path: string): Promise<T> {
  const apiKey = process.env.CURSEFORGE_API_KEY;
  if (!apiKey) {
    throw new Error('CURSEFORGE_API_KEY is not set');
  }

  const response = await fetch(`${CURSEFORGE_API_BASE}${path}`, {
    headers: {
      Accept: 'application/json',
      'x-api-key': apiKey,
    },
  });

  if (!response.ok) {
    throw new Error(`CurseForge API failed: ${response.status}`);
  }

  return (await response.json()) as T;
}

function mapCurseforgeLoader(loader: ModLoader): number {
  if (loader === 'fabric') return 4;
  return 1;
}

function mapCurseforgeSide(mod: { allowModDistribution?: boolean }): ModSide {
  // CurseForge search payload does not always provide side in a uniform field.
  // Default to both for compatibility unless explicit unsupported signals are added later.
  return mod.allowModDistribution === false ? 'server' : 'both';
}

interface CurseforgeHash {
  value: string;
  algo: number;
}

interface CurseforgeDependency {
  modId: number;
  relationType: number;
}

interface CurseforgeFile {
  id: number;
  fileName: string;
  fileDate: string;
  gameVersions: string[];
  downloadUrl: string | null;
  fileLength: number;
  hashes: CurseforgeHash[];
  dependencies: CurseforgeDependency[];
}

interface CurseforgeMod {
  id: number;
  slug: string;
  name: string;
  summary: string;
  downloadCount: number;
  dateModified: string;
  categories: Array<{ slug: string }>;
  latestFiles: CurseforgeFile[];
  allowModDistribution?: boolean;
}

interface CurseforgeSearchResponse {
  data: CurseforgeMod[];
}

interface CurseforgeModResponse {
  data: CurseforgeMod;
}

function mapCurseforgeDependencyType(relationType: number): CatalogDependency['dependencyType'] {
  if (relationType === 3) return 'required';
  if (relationType === 2) return 'optional';
  if (relationType === 1) return 'embedded';
  if (relationType === 5) return 'incompatible';
  return 'optional';
}

function toCurseforgeCatalogMod(
  mod: CurseforgeMod,
  file: CurseforgeFile,
  loader: ModLoader
): CatalogMod {
  const sha1 = file.hashes.find((h) => h.algo === 1)?.value;
  const dependencies: CatalogDependency[] = file.dependencies.map((dep) => ({
    source: 'curseforge',
    projectId: String(dep.modId),
    dependencyType: mapCurseforgeDependencyType(dep.relationType),
  }));

  return {
    source: 'curseforge',
    id: `curseforge:${mod.id}`,
    projectId: String(mod.id),
    slug: mod.slug,
    title: mod.name,
    description: mod.summary || '',
    categories: mod.categories.map((c) => c.slug),
    downloads: mod.downloadCount,
    updatedAt: file.fileDate || mod.dateModified,
    loaders: [loader],
    gameVersions: file.gameVersions,
    side: mapCurseforgeSide(mod),
    dependencies,
    file: file.downloadUrl
      ? {
          url: file.downloadUrl,
          filename: file.fileName,
          size: file.fileLength,
          hashes: { sha1 },
        }
      : null,
  };
}

function pickBestCurseforgeFile(
  files: CurseforgeFile[],
  mcVersion: string
): CurseforgeFile | null {
  const compatible = files.filter((file) =>
    file.gameVersions.some((v) => v === mcVersion || v.startsWith(mcVersion) || mcVersion.startsWith(v))
  );
  if (compatible.length === 0) return null;

  const sorted = [...compatible].sort((a, b) => {
    return new Date(b.fileDate).getTime() - new Date(a.fileDate).getTime();
  });
  return sorted[0];
}

export const modrinthCatalogProvider: CatalogProvider = {
  source: 'modrinth',
  async search(query, mcVersion, loader, limit, seen) {
    const result = await searchProjects(query, mcVersion, loader, limit);

    // Filter to unprocessed mods that have a latest_version ID we can batch-fetch
    const relevantHits = result.hits.filter(
      (h) => h.project_type === 'mod' && !seen?.has(h.project_id)
    );

    // Collect version IDs from search hits — Modrinth returns `latest_version`
    // (a single version ID) on each hit, already filtered by the facets we sent.
    // Batch-fetching all of them in ONE call eliminates the N+1 pattern entirely.
    const batchVersionIds = relevantHits
      .map((h) => h.latest_version)
      .filter((id): id is string => Boolean(id));

    // ONE batch call replaces up to `limit` individual getVersionsFiltered calls
    const batchVersions =
      batchVersionIds.length > 0 ? await getMultipleVersions(batchVersionIds) : [];

    // Build a lookup: projectId → version (from batch results)
    const versionByProjectId = new Map(batchVersions.map((v) => [v.project_id, v]));

    const mapped: CatalogMod[] = [];

    for (const hit of relevantHits) {
      // Skip projects already processed by a previous query (cross-query dedup)
      if (seen?.has(hit.project_id)) continue;

      let best = versionByProjectId.get(hit.project_id);

      if (!best) {
        // Fallback: hit had no latest_version or wasn't returned in batch.
        // Use server-side filtered endpoint (rare path).
        const fallback = await getVersionsFiltered(hit.project_id, mcVersion, loader);
        if (fallback.length === 0) continue;
        best = fallback
          .map((v) => ({ v, score: scoreVersion(v, mcVersion) }))
          .sort((a, b) => b.score - a.score)[0].v;
      }

      // Version denylist check — if the best version is blocked (e.g. Create Fabric 6.x),
      // fetch all compatible versions and pick the best non-blocked one instead.
      if (isVersionDenylisted(hit.slug, best.version_number)) {
        const allVersions = await getVersionsFiltered(hit.project_id, mcVersion, loader);
        const allowed = allVersions.filter(
          (v) =>
            !isVersionDenylisted(hit.slug, v.version_number) &&
            v.game_versions.includes(mcVersion) &&
            v.loaders.map((l) => l.toLowerCase()).includes(loader)
        );
        if (allowed.length === 0) continue;
        best = allowed
          .map((v) => ({ v, score: scoreVersion(v, mcVersion) }))
          .sort((a, b) => b.score - a.score)[0].v;
      }

      // Verify the version is actually compatible (batch results should be, but guard anyway)
      const isCompatible =
        best.game_versions.includes(mcVersion) &&
        best.loaders.map((l) => l.toLowerCase()).includes(loader);
      if (!isCompatible) continue;

      const file = best.files.find((f) => f.primary) || best.files[0];
      if (!file) continue;

      seen?.add(hit.project_id);
      mapped.push({
        source: 'modrinth',
        id: `modrinth:${hit.project_id}`,
        projectId: hit.project_id,
        slug: hit.slug,
        title: hit.title,
        description: hit.description,
        categories: hit.categories,
        downloads: hit.downloads,
        updatedAt: hit.date_modified,
        loaders: [loader],
        gameVersions: best.game_versions,
        side: deriveSide(hit.client_side, hit.server_side),
        dependencies: best.dependencies
          .filter((d) => d.project_id)
          .map((d) => ({
            source: 'modrinth',
            projectId: d.project_id!,
            dependencyType: mapModrinthDependencyType(d.dependency_type),
          })),
        file: {
          url: file.url,
          filename: file.filename,
          size: file.size,
          hashes: { sha1: file.hashes.sha1, sha512: file.hashes.sha512 },
        },
      });
    }

    return mapped;
  },
  async getProject(projectId, mcVersion, loader) {
    // Fetch real project metadata (slug, title, categories, side) so denylist checks
    // work correctly. Without this, slug would be the raw UUID (a silent bug where
    // all denylist slug comparisons fail for dependencies).
    let projectData: ModrinthProject;
    try {
      projectData = await fetchModrinthProject(projectId);
    } catch {
      // 404 or network error — treat as missing
      return null;
    }

    const versions = await getVersionsFiltered(projectId, mcVersion, loader);
    if (versions.length === 0) return null;

    const exactMatch = versions.filter(
      (v) =>
        v.game_versions.includes(mcVersion) &&
        v.loaders.map((l) => l.toLowerCase()).includes(loader)
    );
    if (exactMatch.length === 0) return null;

    const realSlug = projectData.slug;

    // Apply version denylist using the real slug — catches blocked versions pulled in
    // as transitive dependencies (e.g. Create Fabric 6.x required by Create addons).
    const allowed = exactMatch.filter((v) => !isVersionDenylisted(realSlug, v.version_number));
    if (allowed.length === 0) {
      console.log(`[Catalog] Dependency "${realSlug}" (${projectId}): all ${exactMatch.length} version(s) are denylisted — rejecting`);
      return null;
    }

    const best = allowed
      .map((v) => ({ v, score: scoreVersion(v, mcVersion) }))
      .sort((a, b) => b.score - a.score)[0].v;

    const file = best.files.find((f) => f.primary) || best.files[0];
    if (!file) return null;

    return {
      source: 'modrinth',
      id: `modrinth:${projectData.id}`,
      projectId: projectData.id,
      slug: realSlug,
      title: projectData.title,
      description: projectData.description,
      categories: projectData.categories,
      downloads: projectData.downloads,
      updatedAt: best.date_published,
      loaders: [loader],
      gameVersions: best.game_versions,
      side: deriveSide(projectData.client_side, projectData.server_side),
      dependencies: best.dependencies
        .filter((d) => d.project_id)
        .map((d) => ({
          source: 'modrinth',
          projectId: d.project_id!,
          dependencyType: mapModrinthDependencyType(d.dependency_type),
        })),
      file: {
        url: file.url,
        filename: file.filename,
        size: file.size,
        hashes: { sha1: file.hashes.sha1, sha512: file.hashes.sha512 },
      },
    };
  },
};

export const curseforgeCatalogProvider: CatalogProvider = {
  source: 'curseforge',
  async search(query, mcVersion, loader, limit) {
    if (!process.env.CURSEFORGE_API_KEY) {
      return [];
    }

    const modLoaderType = mapCurseforgeLoader(loader);
    const params = new URLSearchParams({
      gameId: String(CURSEFORGE_GAME_ID),
      classId: String(CURSEFORGE_CLASS_ID),
      searchFilter: query,
      gameVersion: mcVersion,
      modLoaderType: String(modLoaderType),
      pageSize: String(limit),
      sortField: '2', // Popularity
      sortOrder: 'desc',
    });

    const response = await fetchCurseforge<CurseforgeSearchResponse>(`/mods/search?${params}`);
    const mapped: CatalogMod[] = [];
    for (const mod of response.data) {
      const file = pickBestCurseforgeFile(mod.latestFiles || [], mcVersion);
      if (!file || !file.downloadUrl) continue;
      mapped.push(toCurseforgeCatalogMod(mod, file, loader));
    }
    return mapped;
  },
  async getProject(projectId, mcVersion, loader) {
    if (!process.env.CURSEFORGE_API_KEY) {
      return null;
    }
    const response = await fetchCurseforge<CurseforgeModResponse>(`/mods/${projectId}`);
    const file = pickBestCurseforgeFile(response.data.latestFiles || [], mcVersion);
    if (!file || !file.downloadUrl) return null;
    return toCurseforgeCatalogMod(response.data, file, loader);
  },
};

export interface BuildCatalogPoolOptions {
  themeTerms: string[];
  mcVersion: string;
  loader: ModLoader;
  queryLimit?: number;
  providers?: CatalogProvider[];
}

export async function buildCatalogPool(options: BuildCatalogPoolOptions): Promise<CatalogMod[]> {
  const providers = options.providers || [modrinthCatalogProvider, curseforgeCatalogProvider];
  const queryLimit = options.queryLimit ?? 12;
  // seenProjectIds is shared across ALL queries and providers so we never fetch
  // version info for the same project twice (cross-query deduplication).
  const seenProjectIds = new Set<string>();
  const seenModIds = new Set<string>();
  const mods: CatalogMod[] = [];

  // Build denylist slug set once — checked for every candidate mod.
  // Includes both original slugs and underscore↔hyphen variants so both
  // Modrinth slugs (hyphenated) and Fabric mod-ids (underscored) match.
  const deniedSlugs = buildDenySlugSet();

  for (const provider of providers) {
    for (const term of options.themeTerms) {
      const results = await provider.search(term, options.mcVersion, options.loader, queryLimit, seenProjectIds);
      if (results.length > 0) {
        console.log(`[Catalog] "${term}" on ${provider.source}: [${results.map((m) => m.slug).join(', ')}]`);
      }
      for (const mod of results) {
        if (seenModIds.has(mod.id)) continue;
        if (!isLoaderCompatible(mod, options.loader)) continue;
        if (!isGameVersionCompatible(mod, options.mcVersion)) continue;
        if (deniedSlugs.has(mod.slug.toLowerCase())) {
          console.log(`[Catalog] Blocked denylisted mod: "${mod.slug}"`);
          continue;
        }
        seenModIds.add(mod.id);
        mods.push(mod);
      }
    }
  }

  return mods;
}
