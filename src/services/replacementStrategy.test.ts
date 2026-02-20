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
});
