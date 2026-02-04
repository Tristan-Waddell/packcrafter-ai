/**
 * Pack Builder
 *
 * Resolves all mods, dependencies (including optional with guardrails),
 * detects conflicts, and generates the .mrpack file.
 *
 * Uses DependencyResolverV2 for robust recursive dependency resolution.
 */

import * as fs from 'fs';
import * as path from 'path';
import archiver from 'archiver';
import {
  CandidatePool,
  LLMSelectionResult,
  ModLoader,
  ResolvedMod,
  PackManifest,
  PackFile,
  PackReport,
  ConflictEntry,
  BaselineEntry,
} from '../types';
import {
  getCompatibleVersion,
  getProject,
} from './modrinthClient';
import { defaultPipelineConfig, knownConflicts } from '../config/pipeline';
import baselineConfig from '../config/baseline.json';
import {
  DependencyResolverV2,
  DependencyReport,
  defaultDependencyPolicy,
} from './dependencyResolver';

const FABRIC_META_API = 'https://meta.fabricmc.net/v2';
const LOADER_VERSION_CACHE_MS = 60 * 60 * 1000;

interface LoaderVersionCache {
  version: string;
  fetchedAt: number;
}

let fabricLoaderCache: LoaderVersionCache | null = null;

// Extended mod info for reporting
interface ResolvedModExtended extends ResolvedMod {
  dependencyType?: 'required' | 'optional' | 'recommended' | 'primary';
  pulledBy?: string | null; // Which mod required this dependency
  exclusionReason?: string; // Why an optional dep was excluded
}

async function getLatestFabricLoaderVersion(): Promise<string> {
  if (fabricLoaderCache && Date.now() - fabricLoaderCache.fetchedAt < LOADER_VERSION_CACHE_MS) {
    return fabricLoaderCache.version;
  }

  try {
    const response = await fetch(`${FABRIC_META_API}/versions/loader`);
    if (!response.ok) {
      throw new Error(`Fabric API error: ${response.status}`);
    }

    const versions = await response.json() as Array<{ version: string; stable: boolean }>;
    const stable = versions.find((v) => v.stable);
    const version = stable?.version || versions[0]?.version || '0.16.0';

    fabricLoaderCache = { version, fetchedAt: Date.now() };
    console.log(`[PackBuilder] Using Fabric loader version: ${version}`);
    return version;
  } catch (error) {
    console.warn('[PackBuilder] Failed to fetch Fabric loader version, using fallback:', error);
    return '0.16.0';
  }
}

async function getLatestForgeVersion(mcVersion: string): Promise<string> {
  return `${mcVersion}-recommended`;
}

interface BuildResult {
  mrpackPath: string;
  reportPath: string;
  readmePath: string;
  report: PackReport;
}

function getBaseline(mcVersion: string, loader: ModLoader): BaselineEntry[] {
  const config = baselineConfig as Record<string, Record<string, BaselineEntry[]>>;
  const loaderBaseline = config[loader] || {};

  const majorMinor = mcVersion.split('.').slice(0, 2).join('.');
  if (loaderBaseline[mcVersion]) return loaderBaseline[mcVersion];
  if (loaderBaseline[majorMinor]) return loaderBaseline[majorMinor];

  const versions = Object.keys(loaderBaseline).sort().reverse();
  return versions.length > 0 ? loaderBaseline[versions[0]] : [];
}

function generatePackName(theme: string): string {
  const sanitized = theme
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30);
  const timestamp = Date.now().toString(36);
  return `${sanitized}-${timestamp}`;
}

async function resolveBaseline(
  mcVersion: string,
  loader: ModLoader
): Promise<ResolvedModExtended[]> {
  const baseline = getBaseline(mcVersion, loader);
  const resolved: ResolvedModExtended[] = [];

  for (const entry of baseline) {
    try {
      const project = await getProject(entry.slug);
      const version = await getCompatibleVersion(project.id, mcVersion, loader);

      if (!version) {
        console.warn(`[PackBuilder] Baseline mod "${entry.slug}" has no compatible version`);
        continue;
      }

      const primaryFile = version.files.find((f) => f.primary) || version.files[0];
      if (!primaryFile) {
        console.warn(`[PackBuilder] Baseline mod "${entry.slug}" has no files`);
        continue;
      }

      resolved.push({
        projectId: project.id,
        versionId: version.id,
        slug: project.slug,
        title: project.title,
        file: {
          url: primaryFile.url,
          filename: primaryFile.filename,
          sha512: primaryFile.hashes.sha512,
          size: primaryFile.size,
        },
        slot: 'baseline',
        isBaseline: true,
        isDependency: false,
      });
    } catch (error) {
      console.error(`[PackBuilder] Failed to resolve baseline mod "${entry.slug}":`, error);
    }
  }

  return resolved;
}

async function resolveLLMSelection(
  selection: LLMSelectionResult,
  pool: CandidatePool,
  mcVersion: string,
  loader: ModLoader
): Promise<ResolvedModExtended[]> {
  const resolved: ResolvedModExtended[] = [];
  const candidateMap = new Map(pool.candidates.map((c) => [c.id, c]));

  for (const [slotId, pick] of Object.entries(selection.slots)) {
    const candidate = candidateMap.get(pick.pick);
    if (!candidate) {
      console.warn(`[PackBuilder] Selected mod "${pick.pick}" not found in candidates`);
      continue;
    }

    try {
      const version = await getCompatibleVersion(candidate.id, mcVersion, loader);
      if (!version) {
        console.warn(`[PackBuilder] Mod "${candidate.slug}" has no compatible version`);
        continue;
      }

      const primaryFile = version.files.find((f) => f.primary) || version.files[0];
      if (!primaryFile) continue;

      resolved.push({
        projectId: candidate.id,
        versionId: version.id,
        slug: candidate.slug,
        title: candidate.title,
        file: {
          url: primaryFile.url,
          filename: primaryFile.filename,
          sha512: primaryFile.hashes.sha512,
          size: primaryFile.size,
        },
        slot: slotId,
        isBaseline: false,
        isDependency: false,
      });
    } catch (error) {
      console.error(`[PackBuilder] Failed to resolve mod "${candidate.slug}":`, error);
    }
  }

  return resolved;
}

function detectConflicts(mods: ResolvedModExtended[]): ConflictEntry[] {
  const conflicts: ConflictEntry[] = [];
  const slugSet = new Set(mods.map((m) => m.slug.toLowerCase()));

  // Check all known conflict pairs
  for (const [modA, conflictList] of Object.entries(knownConflicts)) {
    if (slugSet.has(modA.toLowerCase())) {
      for (const modB of conflictList) {
        if (slugSet.has(modB.toLowerCase())) {
          conflicts.push({
            modA,
            modB,
            resolution: `${modA} and ${modB} may be incompatible`,
          });
        }
      }
    }
  }

  return conflicts;
}

function buildManifest(
  packName: string,
  theme: string,
  mcVersion: string,
  loader: ModLoader,
  loaderVersion: string,
  mods: ResolvedModExtended[]
): PackManifest {
  const files: PackFile[] = mods.map((mod) => ({
    path: `mods/${mod.file.filename}`,
    hashes: { sha512: mod.file.sha512 },
    downloads: [mod.file.url],
    fileSize: mod.file.size,
  }));

  const dependencies: PackManifest['dependencies'] = {
    minecraft: mcVersion,
  };

  if (loader === 'fabric') {
    dependencies['fabric-loader'] = loaderVersion;
  } else {
    dependencies['forge'] = loaderVersion;
  }

  return {
    formatVersion: 1,
    game: 'minecraft',
    versionId: packName,
    name: `PackCrafter: ${theme}`,
    summary: `AI-generated mod pack based on theme: "${theme}"`,
    files,
    dependencies,
  };
}

function buildReadme(
  packName: string,
  theme: string,
  mcVersion: string,
  loader: ModLoader,
  modCount: number,
  primaryCount: number,
  depCount: number
): string {
  return `# ${packName}

## About This Pack
This mod pack was generated by PackCrafter AI based on the theme: "${theme}"

- Minecraft Version: ${mcVersion}
- Mod Loader: ${loader.charAt(0).toUpperCase() + loader.slice(1)}
- Total Mods: ${modCount}
  - Primary Mods: ${primaryCount}
  - Dependencies: ${depCount}

## Installation (Prism Launcher)

1. Open Prism Launcher
2. Click "Add Instance"
3. Select "Import" tab
4. Click "Browse" and select this .mrpack file
5. Click "OK" to create the instance
6. Prism will automatically download all mods from Modrinth

## Legal Notice

This pack does not contain any mod files directly. All mods are downloaded
from Modrinth by your launcher, respecting the original mod authors'
distribution rights.

## Generated By
PackCrafter AI - https://github.com/packcrafter-ai
Generated: ${new Date().toISOString()}
`;
}

export async function buildPack(
  theme: string,
  mcVersion: string,
  loader: ModLoader,
  pool: CandidatePool,
  selection: LLMSelectionResult,
  outputDir: string
): Promise<BuildResult> {
  const packName = generatePackName(theme);

  console.log(`[PackBuilder] Building pack: ${packName}`);

  // Ensure output directory exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // Resolve baseline and selected mods (primary mods)
  const baselineMods = await resolveBaseline(mcVersion, loader);
  console.log(`[PackBuilder] Resolved ${baselineMods.length} baseline mods`);

  const selectedMods = await resolveLLMSelection(selection, pool, mcVersion, loader);
  console.log(`[PackBuilder] Resolved ${selectedMods.length} selected mods`);

  const primaryMods: ResolvedMod[] = [...baselineMods, ...selectedMods];

  // Use DependencyResolverV2 for robust dependency resolution
  const depConfig = defaultPipelineConfig.dependencies;
  const resolver = new DependencyResolverV2(mcVersion, loader, {
    includeOptional: depConfig.includeOptional,
    includeRecommended: depConfig.includeRecommended,
    includeSuggested: false,
    maxOptionalDepsTotal: depConfig.maxTotalOptionalDeps,
    maxOptionalDepsPerMod: depConfig.maxOptionalPerMod,
    preferLibraries: depConfig.preferLibraries,
    allowBetaVersions: true,
    allowAlphaVersions: false,
  });

  const resolverResult = await resolver.resolve(primaryMods);
  const depReport = resolverResult.report;

  console.log(`[PackBuilder] Dependency resolution complete:`);
  console.log(`  - Total resolved: ${depReport.stats.totalResolved}`);
  console.log(`  - Required deps: ${depReport.stats.requiredDeps}`);
  console.log(`  - Optional deps: ${depReport.stats.optionalDeps}`);
  console.log(`  - Conflicts detected: ${depReport.stats.conflictsDetected}`);
  console.log(`  - Failed resolutions: ${depReport.stats.failedResolutions}`);
  console.log(`  - Pruned mods: ${depReport.stats.prunedMods}`);
  console.log(`  - Repair attempts: ${depReport.stats.repairAttempts}, successes: ${depReport.stats.repairSuccesses}`);
  console.log(`  - Cache hits: ${depReport.stats.cacheHits}, API calls: ${depReport.stats.apiCalls}`);

  if (depReport.prunedMods.length > 0) {
    console.warn(`[PackBuilder] Pruned ${depReport.prunedMods.length} mods with unsatisfied deps:`);
    for (const pruned of depReport.prunedMods) {
      console.warn(`  - ${pruned.slug}: ${pruned.reason}`);
    }
  }

  if (!depReport.validationPassed) {
    console.warn(`[PackBuilder] Validation warnings:`);
    for (const error of depReport.validationErrors) {
      console.warn(`  - ${error}`);
    }
  }

  // Convert to extended format for reporting
  const finalMods: ResolvedModExtended[] = resolverResult.mods.map((mod) => {
    const depInfo = depReport.resolvedMods.find((r) => r.projectId === mod.projectId);
    return {
      ...mod,
      dependencyType: depInfo?.dependencyType as ResolvedModExtended['dependencyType'],
      pulledBy: depInfo?.pulledBy || null,
    };
  });

  const primaryCount = depReport.stats.primaryMods;
  const depCount = depReport.stats.requiredDeps + depReport.stats.optionalDeps;
  console.log(`[PackBuilder] Final mod count: ${finalMods.length} (${primaryCount} primary + ${depCount} deps)`);

  // Convert conflict format
  const conflicts: ConflictEntry[] = depReport.conflicts.map((c) => ({
    modA: c.projectA,
    modB: c.projectB,
    resolution: c.reason,
  }));

  if (conflicts.length > 0) {
    console.warn(`[PackBuilder] Detected ${conflicts.length} potential conflicts`);
  }

  // Get loader version
  const loaderVersion = loader === 'fabric'
    ? await getLatestFabricLoaderVersion()
    : await getLatestForgeVersion(mcVersion);

  // Build manifest
  const manifest = buildManifest(packName, theme, mcVersion, loader, loaderVersion, finalMods);

  // Build enhanced report
  const report: PackReport = {
    packName,
    theme,
    mcVersion,
    loader,
    generatedAt: new Date().toISOString(),
    mods: finalMods,
    llmSelection: selection,
    conflicts,
    warnings: [
      ...conflicts.map((c) => `${c.modA} + ${c.modB}: ${c.resolution}`),
      ...depReport.validationErrors,
      ...depReport.failures.slice(0, 10).map((f) => `Failed to resolve: ${f.slug || f.projectId} (required by ${f.requiredBy}): ${f.reason}`),
      ...depReport.prunedMods.slice(0, 10).map((p) => `Pruned: ${p.slug} - ${p.reason}`),
    ],
  };

  // Build README
  const readme = buildReadme(packName, theme, mcVersion, loader, finalMods.length, primaryCount, depCount);

  // Write files
  const mrpackPath = path.join(outputDir, `${packName}.mrpack`);
  const reportPath = path.join(outputDir, `${packName}-report.json`);
  const readmePath = path.join(outputDir, `${packName}-README.txt`);

  // Create .mrpack (ZIP file)
  await new Promise<void>((resolve, reject) => {
    const output = fs.createWriteStream(mrpackPath);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', resolve);
    archive.on('error', reject);

    archive.pipe(output);
    archive.append(JSON.stringify(manifest, null, 2), { name: 'modrinth.index.json' });
    archive.finalize();
  });

  // Write detailed report with dependency resolver info
  const detailedReport = {
    ...report,
    dependencyStats: {
      primaryMods: depReport.stats.primaryMods,
      requiredDeps: depReport.stats.requiredDeps,
      optionalDeps: depReport.stats.optionalDeps,
      totalResolved: depReport.stats.totalResolved,
      conflictsDetected: depReport.stats.conflictsDetected,
      failedResolutions: depReport.stats.failedResolutions,
      prunedMods: depReport.stats.prunedMods,
      repairAttempts: depReport.stats.repairAttempts,
      repairSuccesses: depReport.stats.repairSuccesses,
      cacheHits: depReport.stats.cacheHits,
      apiCalls: depReport.stats.apiCalls,
    },
    dependencyEdges: depReport.edges.slice(0, 100), // Limit for readability
    failedDependencies: depReport.failures,
    prunedMods: depReport.prunedMods,
    validationPassed: depReport.validationPassed,
    validationErrors: depReport.validationErrors,
    modsBySlot: Object.entries(
      finalMods.reduce((acc, mod) => {
        const slot = mod.slot || 'unknown';
        if (!acc[slot]) acc[slot] = [];
        acc[slot].push({
          slug: mod.slug,
          title: mod.title,
          isBaseline: mod.isBaseline,
          isDependency: mod.isDependency,
          dependencyType: mod.dependencyType,
          pulledBy: mod.pulledBy,
        });
        return acc;
      }, {} as Record<string, Array<{ slug: string; title: string; isBaseline: boolean; isDependency: boolean; dependencyType?: string; pulledBy?: string | null }>>)
    ),
  };

  fs.writeFileSync(reportPath, JSON.stringify(detailedReport, null, 2));
  fs.writeFileSync(readmePath, readme);

  console.log(`[PackBuilder] Pack built successfully: ${mrpackPath}`);

  return {
    mrpackPath,
    reportPath,
    readmePath,
    report,
  };
}
