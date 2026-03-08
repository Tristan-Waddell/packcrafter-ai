import { describe, expect, it } from 'vitest';
import { findReplacement } from './replacementStrategy';
import { ScoredCatalogMod } from './deterministicScoring';
import { CatalogMod } from '../types';

function makeMod(id: string, categories: string[]): CatalogMod {
  return {
    source: 'modrinth',
    id,
    projectId: id.replace('modrinth:', ''),
    slug: id,
    title: id,
    description: '',
    categories,
    downloads: 1000,
    updatedAt: new Date().toISOString(),
    loaders: ['fabric'],
    gameVersions: ['1.20.1'],
    side: 'both',
    dependencies: [],
    file: {
      url: `https://example.com/${id}.jar`,
      filename: `${id}.jar`,
      size: 100,
      hashes: { sha512: 'abc' },
    },
  };
}

describe('replacementStrategy', () => {
  it('finds a similar replacement that is not rejected/selected', () => {
    const failed = makeMod('modrinth:failed', ['tech', 'automation']);
    const candidateA = makeMod('modrinth:a', ['tech', 'automation']);
    const candidateB = makeMod('modrinth:b', ['magic']);

    const ranked: ScoredCatalogMod[] = [
      {
        mod: candidateA,
        score: 0.8,
        scoreBreakdown: { semantic: 1, popularity: 1, compatibility: 1, category: 1 },
      },
      {
        mod: candidateB,
        score: 0.8,
        scoreBreakdown: { semantic: 1, popularity: 1, compatibility: 1, category: 1 },
      },
    ];

    const replacement = findReplacement(
      failed,
      ranked,
      new Set<string>(),
      new Set<string>()
    );

    expect(replacement?.id).toBe('modrinth:a');
  });

  it('returns null when the ranked list is empty', () => {
    const failed = makeMod('modrinth:failed', ['tech']);
    const replacement = findReplacement(failed, [], new Set(), new Set());
    expect(replacement).toBeNull();
  });

  it('returns null when all candidates are in the rejected set', () => {
    const failed = makeMod('modrinth:failed', ['tech']);
    const candidate = makeMod('modrinth:a', ['tech']);
    const ranked: ScoredCatalogMod[] = [
      { mod: candidate, score: 0.8, scoreBreakdown: { semantic: 1, popularity: 1, compatibility: 1, category: 1 } },
    ];

    const replacement = findReplacement(failed, ranked, new Set(['modrinth:a']), new Set());
    expect(replacement).toBeNull();
  });

  it('returns null when all candidates are already selected', () => {
    const failed = makeMod('modrinth:failed', ['tech']);
    const candidate = makeMod('modrinth:a', ['tech']);
    const ranked: ScoredCatalogMod[] = [
      { mod: candidate, score: 0.8, scoreBreakdown: { semantic: 1, popularity: 1, compatibility: 1, category: 1 } },
    ];

    const replacement = findReplacement(failed, ranked, new Set(), new Set(['modrinth:a']));
    expect(replacement).toBeNull();
  });

  it('never returns the failed mod itself as its own replacement', () => {
    const failed = makeMod('modrinth:failed', ['tech']);
    const ranked: ScoredCatalogMod[] = [
      { mod: failed, score: 0.9, scoreBreakdown: { semantic: 1, popularity: 1, compatibility: 1, category: 1 } },
    ];

    const replacement = findReplacement(failed, ranked, new Set(), new Set());
    expect(replacement).toBeNull();
  });

  it('prefers candidates with more overlapping categories', () => {
    const failed = makeMod('modrinth:failed', ['tech', 'automation', 'factory']);

    // highOverlap shares 2 of 3 categories; lowOverlap shares 0
    const highOverlap = makeMod('modrinth:high', ['tech', 'automation']);
    const lowOverlap = makeMod('modrinth:low', ['magic', 'spells']);

    const ranked: ScoredCatalogMod[] = [
      { mod: highOverlap, score: 0.8, scoreBreakdown: { semantic: 1, popularity: 1, compatibility: 1, category: 1 } },
      { mod: lowOverlap, score: 0.8, scoreBreakdown: { semantic: 1, popularity: 1, compatibility: 1, category: 1 } },
    ];

    const replacement = findReplacement(failed, ranked, new Set(), new Set());
    expect(replacement?.id).toBe('modrinth:high');
  });
});
