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

  // Scale pipeline parameters from the user's desired mod count.
  // primaryRatio (0.4) estimates the fraction of the total that are hand-picked
  // primary mods; the rest come from dependency resolution.
  const targetPrimary = Math.max(
    modeConfig.selection.minPrimaryMods,
    Math.round(desiredTotalMods * modeConfig.selection.primaryRatio),
  );
  // More primaries → more theme queries (capped at 12 to avoid API abuse)
  const effectiveQueriesPerTheme = Math.min(Math.max(5, Math.ceil(targetPrimary / 5)), 12);
  // Ensure enough candidates: ~3× target primary mods spread across queries
  const effectiveQueryLimit = Math.max(
    modeConfig.candidatePool.resultsPerQuery,
    Math.ceil((targetPrimary * 3) / effectiveQueriesPerTheme),
  );

  const cleanedTheme = await cleanThemeInput(theme);
  console.log(`[Generation] Theme: "${theme}" → "${cleanedTheme}"`);

  const intent = interpretTheme(cleanedTheme);
  const allTerms = unique([...intent.pillars, ...intent.secondary, ...extractTerms(cleanedTheme)]);
  const themeTerms = allTerms.slice(0, effectiveQueriesPerTheme);

  console.log(
    `[Generation] modCap: ${desiredTotalMods}, targetPrimary: ${targetPrimary}, queries: ${themeTerms.length}, queryLimit: ${effectiveQueryLimit}`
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
    targetCount: targetPrimary,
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
