import { CatalogMod, ModLoader } from '../types';
import {
  buildCatalogPool,
  curseforgeCatalogProvider,
  modrinthCatalogProvider,
} from './catalogBuilder';
import { scoreCatalog } from './deterministicScoring';
import { solveCatalogSelection } from './constraintSolver';
import { interpretTheme, cleanThemeInput } from './themeIntent';
import { buildCatalogPack } from './catalogPackBuilder';
import { DEFAULT_CONFIG } from '../config/modes';
import { getBaselinePerformance } from '../config/quality';

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function extractTerms(theme: string): string[] {
  return theme
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((v) => v.length >= 3);
}

// Extra Modrinth search terms for each pillar. These supplement the words extracted
// directly from the theme string and are only used when we need more queries to fill
// the targetCandidates pool. Ordered by expected relevance (best terms first).
const PILLAR_SEARCH_EXPANSION: Record<string, string[]> = {
  tech:        ['technology', 'industrial', 'engineering', 'machinery', 'create', 'factory'],
  magic:       ['wizardry', 'arcane', 'sorcery', 'enchantment', 'spell', 'mana'],
  exploration: ['adventure', 'biome', 'dimension', 'dungeon', 'worldgen', 'structure'],
  building:    ['decoration', 'architecture', 'furniture', 'design', 'decor'],
  survival:    ['hardcore', 'realism', 'challenge', 'food', 'seasons'],
  farming:     ['agriculture', 'harvest', 'crops', 'food', 'garden'],
  combat:      ['weapon', 'battle', 'armor', 'boss', 'rpg', 'dungeon'],
  performance: ['optimization', 'fps', 'sodium', 'rendering', 'performance'],
};

async function resolveLoaderVersion(loader: ModLoader, mcVersion: string): Promise<string> {
  if (loader === 'forge') {
    // Fetch actual Forge build number from the promotions API.
    // Prism Launcher rejects placeholder strings like "1.20.1-recommended" —
    // it needs the real version e.g. "47.2.0".
    try {
      const response = await fetch(
        'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json',
        { signal: AbortSignal.timeout(8000) }
      );
      if (response.ok) {
        const data = (await response.json()) as { promos: Record<string, string> };
        // Prefer the recommended (stable) build for this MC version
        const recommended = data.promos[`${mcVersion}-recommended`];
        if (recommended) return recommended;
        // Fall back to "latest" if no recommended
        const latest = data.promos[`${mcVersion}-latest`];
        if (latest) return latest;
      }
    } catch {
      // Network or parse failure — fall through to hardcoded fallback
    }
    // Known-good fallback for 1.20.1; a bad default is still better than
    // an invalid placeholder string.
    return mcVersion === '1.20.1' ? '47.2.0' : '47.0.0';
  }

  try {
    const response = await fetch('https://meta.fabricmc.net/v2/versions/loader');
    if (!response.ok) return '0.16.0';
    const versions = (await response.json()) as Array<{ version: string; stable: boolean }>;
    return versions.find((v) => v.stable)?.version || versions[0]?.version || '0.16.0';
  } catch {
    return '0.16.0';
  }
}

export interface DeterministicGenerationResult {
  artifactPath: string;
  reportPath: string;
  report: Record<string, unknown>;
  packName: string;
  candidatesFound: number;
  selectedMods: number;
}

export async function runDeterministicGeneration(
  theme: string,
  mcVersion: string,
  loader: ModLoader,
  desiredTotalMods: number,
  outputDir: string,
): Promise<DeterministicGenerationResult> {
  const modeConfig = DEFAULT_CONFIG;

  // Scale candidate pool from desiredTotalMods directly.
  // We need roughly 2× the target in candidates to absorb denylist hits,
  // failed dep resolution, and cross-query duplicates (popular mods appear in
  // multiple search results). Modrinth allows up to 100 hits per query; we cap at 50.
  const targetCandidates = Math.ceil(desiredTotalMods * 2);
  // More queries → more topical diversity (each term surfaces different mods)
  const effectiveQueriesPerTheme = Math.min(Math.max(5, Math.ceil(targetCandidates / 20)), 12);
  // Per-query limit: spread targetCandidates evenly, minimum 15, maximum 50
  const effectiveQueryLimit = Math.min(50, Math.max(15, Math.ceil(targetCandidates / effectiveQueriesPerTheme)));

  // Used only for logging — ~40% of total are hand-picked primaries, rest are deps
  const targetPrimary = Math.max(
    modeConfig.selection.minPrimaryMods,
    Math.round(desiredTotalMods * modeConfig.selection.primaryRatio),
  );

  const cleanedTheme = await cleanThemeInput(theme);
  console.log(`[Generation] Theme: "${theme}" → "${cleanedTheme}"`);

  const intent = interpretTheme(cleanedTheme);

  // Build the search term list:
  // 1. Pillar/secondary names (e.g. "tech", "exploration")
  // 2. Raw words extracted from the cleaned theme input
  // 3. Pillar-specific synonyms to pad up to effectiveQueriesPerTheme — without
  //    these, a short theme like "tech automation" yields only 3-4 unique terms and
  //    the search runs far fewer queries than needed, starving the candidate pool.
  const expansionTerms: string[] = [];
  for (const pillar of [...intent.pillars, ...intent.secondary]) {
    expansionTerms.push(...(PILLAR_SEARCH_EXPANSION[pillar] ?? []));
  }
  const allTerms = unique([
    ...intent.pillars,
    ...intent.secondary,
    ...extractTerms(cleanedTheme),
    ...expansionTerms,
  ]);
  const themeTerms = allTerms.slice(0, effectiveQueriesPerTheme);

  console.log(
    `[Generation] modCap: ${desiredTotalMods}, targetPrimary: ${targetPrimary}, queries: ${themeTerms.length}, queryLimit: ${effectiveQueryLimit}, targetCandidates: ${targetCandidates}`
  );

  const candidates = await buildCatalogPool({
    themeTerms,
    mcVersion,
    loader,
    queryLimit: effectiveQueryLimit,
  });

  // Fetch required baseline mods (Sodium, Lithium, FerriteCore, Iris, Mod Menu, etc.)
  // BEFORE the solver so their required dependencies (e.g. resourcefullib for Heracles)
  // are resolved through the normal constraint pipeline and included in the final pack.
  const baselineEntries = getBaselinePerformance(mcVersion, loader);
  const baselineMods: CatalogMod[] = [];
  for (const entry of baselineEntries) {
    const lookupKey = entry.projectId ?? entry.slug;
    const mod = await modrinthCatalogProvider.getProject(lookupKey, mcVersion, loader);
    if (mod) {
      baselineMods.push(mod);
      console.log(`[Generation] Baseline queued: "${mod.slug}"`);
    } else {
      console.warn(`[Generation] Baseline "${entry.slug}" not found for ${mcVersion}/${loader} — omitted`);
    }
  }

  const ranked = scoreCatalog(candidates, intent, mcVersion, loader);
  const solved = await solveCatalogSelection(ranked, {
    // Target the full desired total (primaries + deps). The solver counts ALL mods
    // in state.selected (both hand-picked primaries and auto-resolved dependencies),
    // so passing targetPrimary here caused the loop to stop at ~44 mods for modCap=100.
    targetCount: desiredTotalMods,
    mcVersion,
    loader,
    providersBySource: {
      modrinth: modrinthCatalogProvider,
      curseforge: curseforgeCatalogProvider,
    },
    forcedMods: baselineMods,
  });

  const allMods = [...solved.selected];

  const loaderVersion = await resolveLoaderVersion(loader, mcVersion);
  const built = await buildCatalogPack(
    theme,
    mcVersion,
    loader,
    loaderVersion,
    allMods,
    outputDir
  );

  return {
    artifactPath: built.mrpackPath,
    reportPath: built.reportPath,
    report: built.report as unknown as Record<string, unknown>,
    packName: built.report.packName,
    candidatesFound: candidates.length,
    selectedMods: allMods.length,
  };
}
