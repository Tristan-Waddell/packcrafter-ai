/**
 * ConstraintSolver Unit Tests
 *
 * Tests the greedy mod selection logic. Covers:
 * - Denylisted mods are skipped
 * - Mods with resolvable deps (in ranked list) are selected with their deps
 * - Mods with unresolvable deps are rejected
 * - Forced (baseline) mods are always included
 * - targetCount caps selection size
 * - Duplicate slug conflicts are detected and rejected
 * - Empty input produces empty output
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { solveCatalogSelection } from './constraintSolver';
import type { CatalogMod } from '../types';
import type { ScoredCatalogMod } from './deterministicScoring';
import type { CatalogProvider } from './catalogBuilder';

function makeMod(id: string, slug: string, overrides: Partial<CatalogMod> = {}): CatalogMod {
  return {
    source: 'modrinth',
    id,
    projectId: id.replace('modrinth:', ''),
    slug,
    title: slug,
    description: '',
    categories: ['utility'],
    downloads: 100_000,
    updatedAt: new Date().toISOString(),
    loaders: ['fabric'],
    gameVersions: ['1.20.1'],
    side: 'both',
    dependencies: [],
    file: {
      url: `https://example.com/${slug}.jar`,
      filename: `${slug}.jar`,
      size: 1024,
      hashes: { sha512: 'abc' },
    },
    ...overrides,
  };
}

function scored(mod: CatalogMod, score = 0.8): ScoredCatalogMod {
  return {
    mod,
    score,
    scoreBreakdown: { semantic: score, popularity: score, compatibility: 1, category: score },
  };
}

describe('constraintSolver', () => {
  let mockGetProject: ReturnType<typeof vi.fn>;
  let mockProvider: CatalogProvider;

  beforeEach(() => {
    mockGetProject = vi.fn();
    mockProvider = {
      source: 'modrinth',
      search: vi.fn() as unknown as CatalogProvider['search'],
      getProject: mockGetProject as unknown as CatalogProvider['getProject'],
    };
  });

  const baseOptions = {
    targetCount: 20,
    mcVersion: '1.20.1',
    loader: 'fabric' as const,
    providersBySource: {} as Record<string, CatalogProvider>,
  };

  it('should select a mod along with its required dependency from the ranked list', async () => {
    // modB is a required dep of modA, but both are in the ranked list
    const modB = makeMod('modrinth:proj-b', 'mod-b');
    const modA = makeMod('modrinth:proj-a', 'mod-a', {
      dependencies: [{ source: 'modrinth', projectId: 'proj-b', dependencyType: 'required' }],
    });

    const result = await solveCatalogSelection(
      [scored(modA, 0.9), scored(modB, 0.7)],
      baseOptions
    );

    const slugs = result.selected.map((m) => m.slug);
    expect(slugs).toContain('mod-a');
    expect(slugs).toContain('mod-b');
  });

  it('should reject a mod when its required dep cannot be resolved', async () => {
    // dep not in ranked list and no provider available
    const modA = makeMod('modrinth:proj-a', 'mod-a', {
      dependencies: [{ source: 'modrinth', projectId: 'proj-missing', dependencyType: 'required' }],
    });

    const result = await solveCatalogSelection([scored(modA)], baseOptions);

    expect(result.selected.map((m) => m.slug)).not.toContain('mod-a');
    expect(result.state.rejected.has('modrinth:proj-a')).toBe(true);
  });

  it('should reject a mod when the provider cannot find its required dep', async () => {
    mockGetProject.mockResolvedValue(null);

    const modA = makeMod('modrinth:proj-a', 'mod-a', {
      dependencies: [{ source: 'modrinth', projectId: 'proj-missing', dependencyType: 'required' }],
    });

    const result = await solveCatalogSelection([scored(modA)], {
      ...baseOptions,
      providersBySource: { modrinth: mockProvider },
    });

    expect(result.selected.map((m) => m.slug)).not.toContain('mod-a');
    expect(result.state.rejected.has('modrinth:proj-a')).toBe(true);
  });

  it('should always include forced mods even when ranked list is empty', async () => {
    const forcedMod = makeMod('modrinth:forced', 'sodium');

    const result = await solveCatalogSelection([], {
      ...baseOptions,
      forcedMods: [forcedMod],
    });

    expect(result.selected.map((m) => m.slug)).toContain('sodium');
  });

  it('should stop selecting when targetCount (with tolerance) is reached', async () => {
    const mods = Array.from({ length: 30 }, (_, i) =>
      makeMod(`modrinth:proj-${i}`, `mod-${i}`)
    );

    const result = await solveCatalogSelection(
      mods.map((m) => scored(m)),
      { ...baseOptions, targetCount: 5 }
    );

    // maxTarget = ceil(5 * 1.1) = 6
    expect(result.selected.length).toBeLessThanOrEqual(6);
  });

  it('should reject a mod with a duplicate slug when one with the same slug is already selected', async () => {
    const modA = makeMod('modrinth:proj-a', 'same-slug');
    const modB = makeMod('modrinth:proj-b', 'same-slug'); // different project, same slug

    const result = await solveCatalogSelection(
      [scored(modA, 0.9), scored(modB, 0.8)],
      baseOptions
    );

    const selectedSlugs = result.selected.map((m) => m.slug);
    const duplicates = selectedSlugs.filter((s) => s === 'same-slug');
    expect(duplicates).toHaveLength(1);
  });

  it('should skip a mod on the denylist without attempting resolution', async () => {
    // 'optifine' is on the real denylist and should always be rejected
    const optifine = makeMod('modrinth:optifine', 'optifine');
    const normalMod = makeMod('modrinth:sodium', 'sodium');

    const result = await solveCatalogSelection(
      [scored(optifine, 0.99), scored(normalMod, 0.5)],
      baseOptions
    );

    const slugs = result.selected.map((m) => m.slug);
    expect(slugs).not.toContain('optifine');
    expect(slugs).toContain('sodium');
    // Provider should not have been called for the denylisted mod
    expect(mockGetProject).not.toHaveBeenCalled();
  });

  it('should return an empty selection when both ranked and forcedMods are empty', async () => {
    const result = await solveCatalogSelection([], baseOptions);
    expect(result.selected).toHaveLength(0);
  });
});
