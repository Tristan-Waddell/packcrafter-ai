import { describe, it, expect } from 'vitest';
import { scoreCatalog } from './deterministicScoring';
import type { CatalogMod, ThemeIntentProfile } from '../types';

function makeMod(id: string, overrides: Partial<CatalogMod> = {}): CatalogMod {
  return {
    source: 'modrinth',
    id,
    projectId: id,
    slug: id,
    title: id,
    description: '',
    categories: ['utility'],
    downloads: 100_000,
    updatedAt: new Date().toISOString(),
    loaders: ['fabric'],
    gameVersions: ['1.20.1'],
    side: 'both',
    dependencies: [],
    file: {
      url: `https://example.com/${id}.jar`,
      filename: `${id}.jar`,
      size: 1024,
      hashes: { sha512: 'abc' },
    },
    ...overrides,
  };
}

const techIntent: ThemeIntentProfile = {
  pillars: ['tech'],
  secondary: ['exploration'],
  banned: [],
  weightBias: { tech: 0.9, exploration: 0.5 },
};

describe('deterministicScoring', () => {
  describe('semantic scoring', () => {
    it('should give higher semantic score to a mod whose title matches a pillar keyword', () => {
      const techMod = makeMod('tech-mod', { title: 'Tech Factory' });
      const magicMod = makeMod('magic-mod', { title: 'Magic Spells' });

      const results = scoreCatalog([techMod, magicMod], techIntent, '1.20.1', 'fabric');

      const techResult = results.find((r) => r.mod.id === 'tech-mod')!;
      const magicResult = results.find((r) => r.mod.id === 'magic-mod')!;
      expect(techResult.scoreBreakdown.semantic).toBeGreaterThan(magicResult.scoreBreakdown.semantic);
    });

    it('should apply weight bias from intent when scoring pillar matches', () => {
      const heavyBiasIntent: ThemeIntentProfile = {
        pillars: ['tech'],
        secondary: [],
        banned: [],
        weightBias: { tech: 1.0 },
      };
      const lightBiasIntent: ThemeIntentProfile = {
        pillars: ['tech'],
        secondary: [],
        banned: [],
        weightBias: { tech: 0.5 },
      };

      const techMod = makeMod('tech-mod', { title: 'Tech Factory' });

      const heavyResults = scoreCatalog([techMod], heavyBiasIntent, '1.20.1', 'fabric');
      const lightResults = scoreCatalog([techMod], lightBiasIntent, '1.20.1', 'fabric');

      expect(heavyResults[0].scoreBreakdown.semantic).toBeGreaterThan(
        lightResults[0].scoreBreakdown.semantic
      );
    });

    it('should penalize a mod whose text matches a banned keyword', () => {
      const intentWithBan: ThemeIntentProfile = {
        pillars: ['tech'],
        secondary: [],
        banned: ['magic'],
        weightBias: { tech: 0.9 },
      };
      const techOnlyMod = makeMod('clean', { title: 'Tech Factory' });
      const bannedMod = makeMod('banned', { title: 'Magic Tech' });

      const results = scoreCatalog([techOnlyMod, bannedMod], intentWithBan, '1.20.1', 'fabric');

      const cleanResult = results.find((r) => r.mod.id === 'clean')!;
      const bannedResult = results.find((r) => r.mod.id === 'banned')!;
      expect(cleanResult.scoreBreakdown.semantic).toBeGreaterThan(bannedResult.scoreBreakdown.semantic);
    });
  });

  describe('compatibility scoring', () => {
    it('should give compatibility score 0 for a mod with the wrong loader', () => {
      const forgeMod = makeMod('forge-mod', { loaders: ['forge'] });
      const results = scoreCatalog([forgeMod], techIntent, '1.20.1', 'fabric');
      expect(results[0].scoreBreakdown.compatibility).toBe(0);
    });

    it('should give compatibility score 0 for a mod with an incompatible game version', () => {
      const oldMod = makeMod('old-mod', { gameVersions: ['1.19.2'] });
      const results = scoreCatalog([oldMod], techIntent, '1.20.1', 'fabric');
      expect(results[0].scoreBreakdown.compatibility).toBe(0);
    });

    it('should give compatibility score 0 for a mod with no file', () => {
      const noFileMod = makeMod('no-file', { file: null });
      const results = scoreCatalog([noFileMod], techIntent, '1.20.1', 'fabric');
      expect(results[0].scoreBreakdown.compatibility).toBe(0);
    });
  });

  describe('popularity scoring', () => {
    it('should give popularity score 0 for a mod with 0 downloads', () => {
      const zeroDl = makeMod('zero', { downloads: 0 });
      const results = scoreCatalog([zeroDl], techIntent, '1.20.1', 'fabric');
      expect(results[0].scoreBreakdown.popularity).toBe(0);
    });
  });

  describe('category scoring', () => {
    it('should give higher category score when mod categories match intent pillars', () => {
      const techCatMod = makeMod('tech-cat', { categories: ['tech'] });
      const genericMod = makeMod('generic', { categories: ['utility'] });

      const results = scoreCatalog([techCatMod, genericMod], techIntent, '1.20.1', 'fabric');

      const techResult = results.find((r) => r.mod.id === 'tech-cat')!;
      const genericResult = results.find((r) => r.mod.id === 'generic')!;
      expect(techResult.scoreBreakdown.category).toBeGreaterThan(genericResult.scoreBreakdown.category);
    });
  });

  describe('result ordering', () => {
    it('should return results sorted by final score in descending order', () => {
      // High scorer: matches pillar, has many downloads
      const highScorer = makeMod('high', { title: 'Tech Factory', downloads: 5_000_000 });
      // Low scorer: no pillar match, no downloads, incompatible
      const lowScorer = makeMod('low', {
        title: 'Unrelated Mod',
        downloads: 0,
        loaders: ['forge'],
      });

      const results = scoreCatalog([lowScorer, highScorer], techIntent, '1.20.1', 'fabric');

      // Should be sorted highest first regardless of input order
      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
      }
      expect(results[0].mod.id).toBe('high');
    });
  });
});
