import { CatalogMod } from '../types';
import { ScoredCatalogMod } from './deterministicScoring';

function overlapScore(a: string[], b: string[]): number {
  const aSet = new Set(a.map((v) => v.toLowerCase()));
  const bSet = new Set(b.map((v) => v.toLowerCase()));
  let overlap = 0;
  for (const v of aSet) {
    if (bSet.has(v)) overlap += 1;
  }
  return overlap;
}

export function findReplacement(
  failed: CatalogMod,
  ranked: ScoredCatalogMod[],
  rejectedIds: Set<string>,
  selectedIds: Set<string>
): CatalogMod | null {
  const candidates = ranked
    .filter((entry) => !rejectedIds.has(entry.mod.id) && !selectedIds.has(entry.mod.id) && entry.mod.id !== failed.id)
    .map((entry) => ({
      mod: entry.mod,
      distance:
        Math.abs(entry.score - 0.75) * 0.25 -
        overlapScore(failed.categories, entry.mod.categories) * 0.2 -
        overlapScore(failed.dependencies.map((d) => d.projectId), entry.mod.dependencies.map((d) => d.projectId)) * 0.1,
    }))
    .sort((a, b) => a.distance - b.distance);

  return candidates[0]?.mod || null;
}
