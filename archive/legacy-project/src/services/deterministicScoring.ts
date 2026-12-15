import { CatalogMod, ThemeIntentProfile } from '../types';

export interface ScoredCatalogMod {
  mod: CatalogMod;
  score: number;
  scoreBreakdown: {
    semantic: number;
    popularity: number;
    compatibility: number;
    category: number;
  };
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function semanticScore(mod: CatalogMod, intent: ThemeIntentProfile): number {
  const haystack = tokenize(`${mod.title} ${mod.description} ${mod.categories.join(' ')}`);
  const set = new Set(haystack);
  let score = 0;

  for (const pillar of intent.pillars) {
    if (set.has(pillar)) score += intent.weightBias[pillar] ?? 0.7;
  }
  for (const secondary of intent.secondary) {
    if (set.has(secondary)) score += (intent.weightBias[secondary] ?? 0.5) * 0.6;
  }
  for (const banned of intent.banned) {
    if (set.has(banned)) score -= 0.8;
  }

  return Math.max(0, Math.min(1, score));
}

function popularityScore(mod: CatalogMod): number {
  const downloads = mod.downloads;
  if (downloads <= 0) return 0;
  const maxLog = Math.log10(10_000_000);
  return Math.min(1, Math.log10(downloads) / maxLog);
}

function compatibilityScore(mod: CatalogMod, mcVersion: string, loader: string): number {
  const hasVersion = mod.gameVersions.some((v) => v === mcVersion || v.startsWith(mcVersion) || mcVersion.startsWith(v));
  const hasLoader = mod.loaders.includes(loader as 'fabric' | 'forge');
  const hasFile = !!mod.file?.url;
  if (!hasVersion || !hasLoader || !hasFile) return 0;
  return 1;
}

function categoryScore(mod: CatalogMod, intent: ThemeIntentProfile): number {
  const categories = new Set(mod.categories.map((c) => c.toLowerCase()));
  let score = 0;
  for (const pillar of intent.pillars) {
    if (categories.has(pillar)) score += 0.6;
  }
  for (const secondary of intent.secondary) {
    if (categories.has(secondary)) score += 0.3;
  }
  return Math.min(1, score);
}

export function scoreCatalog(
  mods: CatalogMod[],
  intent: ThemeIntentProfile,
  mcVersion: string,
  loader: 'fabric' | 'forge'
): ScoredCatalogMod[] {
  const scored = mods.map((mod) => {
    const scoreBreakdown = {
      semantic: semanticScore(mod, intent),
      popularity: popularityScore(mod),
      compatibility: compatibilityScore(mod, mcVersion, loader),
      category: categoryScore(mod, intent),
    };

    const score =
      scoreBreakdown.semantic * 0.45 +
      scoreBreakdown.popularity * 0.25 +
      scoreBreakdown.compatibility * 0.2 +
      scoreBreakdown.category * 0.1;

    return { mod, score, scoreBreakdown };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored;
}
