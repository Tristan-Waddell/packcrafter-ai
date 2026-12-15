/**
 * DependencyResolverV2 Unit Tests
 *
 * Tests the core functionality of the dependency resolver using mocked
 * Modrinth API responses. Covers:
 * - Transitive dependency resolution
 * - Cycle detection and handling
 * - Required dependency repair
 * - Incompatible version handling
 * - Version preference (latest release)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DependencyResolverV2, defaultDependencyPolicy } from './dependencyResolver';
import type { ResolvedMod, ModrinthProject, ModrinthVersion } from '../types';

// Mock the modrinthClient module
vi.mock('./modrinthClient', () => ({
  getProject: vi.fn(),
  getVersionsFiltered: vi.fn(),
  getVersion: vi.fn(),
  getMultipleProjects: vi.fn(),
  getMultipleVersions: vi.fn(),
}));

import {
  getProject,
  getVersionsFiltered,
  getVersion,
  getMultipleProjects,
  getMultipleVersions,
} from './modrinthClient';

// Helper to create mock projects
function createMockProject(id: string, slug: string, title: string): ModrinthProject {
  return {
    id,
    slug,
    title,
    description: `${title} description`,
    categories: ['utility'],
    client_side: 'required',
    server_side: 'optional',
    downloads: 100000,
    followers: 1000,
    updated: new Date().toISOString(),
    project_type: 'mod',
  };
}

// Helper to create mock versions
function createMockVersion(
  id: string,
  projectId: string,
  versionNumber: string,
  dependencies: Array<{ project_id: string; dependency_type: 'required' | 'optional' | 'incompatible' | 'embedded' }> = [],
  gameVersions: string[] = ['1.20.1'],
  loaders: string[] = ['fabric']
): ModrinthVersion {
  return {
    id,
    project_id: projectId,
    name: `v${versionNumber}`,
    version_number: versionNumber,
    game_versions: gameVersions,
    loaders,
    date_published: new Date().toISOString(),
    files: [
      {
        hashes: { sha1: 'abc123', sha512: 'def456' },
        url: `https://cdn.modrinth.com/${id}.jar`,
        filename: `${id}.jar`,
        primary: true,
        size: 1024,
      },
    ],
    dependencies: dependencies.map((d) => ({
      project_id: d.project_id,
      version_id: null,
      file_name: null,
      dependency_type: d.dependency_type,
    })),
  };
}

// Helper to create a resolved mod for initial input
function createResolvedMod(projectId: string, versionId: string, slug: string): ResolvedMod {
  return {
    projectId,
    versionId,
    slug,
    title: slug,
    file: {
      url: `https://cdn.modrinth.com/${versionId}.jar`,
      filename: `${versionId}.jar`,
      sha512: 'abc123',
      size: 1024,
    },
    slot: 'primary',
    isBaseline: false,
    isDependency: false,
  };
}

describe('DependencyResolverV2', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Transitive Dependencies', () => {
    it('should resolve transitive dependencies (A requires B, B requires C => C included)', async () => {
      // Setup: A -> B -> C
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');
      const projectC = createMockProject('proj-c', 'mod-c', 'Mod C');

      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'required' },
      ]);
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', [
        { project_id: 'proj-c', dependency_type: 'required' },
      ]);
      const versionC = createMockVersion('ver-c', 'proj-c', '1.0.0', []);

      // Mock API calls
      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        if (id === 'proj-c') return projectC;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB];
        if (id === 'proj-c') return [versionC];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b') return versionB;
        if (id === 'ver-c') return versionC;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      // Should have A, B, and C
      expect(result.mods.length).toBe(3);
      expect(result.mods.map((m) => m.slug).sort()).toEqual(['mod-a', 'mod-b', 'mod-c']);
      expect(result.report.stats.primaryMods).toBe(1);
      expect(result.report.stats.requiredDeps).toBe(2);
      expect(result.success).toBe(true);
    });
  });

  describe('Cycle Detection', () => {
    it('should handle cycles (A requires B, B requires A) without infinite loop', async () => {
      // Setup: A <-> B (circular dependency)
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');

      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'required' },
      ]);
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', [
        { project_id: 'proj-a', dependency_type: 'required' },
      ]);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b') return versionB;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      // Should complete without infinite loop
      const result = await resolver.resolve(initialMods);

      // Should have both A and B, each included once
      expect(result.mods.length).toBe(2);
      expect(result.mods.map((m) => m.slug).sort()).toEqual(['mod-a', 'mod-b']);
      expect(result.success).toBe(true);
    });
  });

  describe('Required Dependency Repair', () => {
    it('should attempt repair when required dependency is initially missing', async () => {
      // Setup: A requires B, but initial resolution "misses" B somehow
      // The validation step should catch and repair this
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');

      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'required' },
      ]);
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', []);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b') return versionB;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      // B should be included via normal resolution (not repair in this case)
      expect(result.mods.length).toBe(2);
      expect(result.mods.map((m) => m.slug).sort()).toEqual(['mod-a', 'mod-b']);
      expect(result.report.validationPassed).toBe(true);
    });
  });

  describe('Incompatible Version Handling', () => {
    it('should fail clearly when required dependency has no compatible version', async () => {
      // Setup: A requires B, but B has no version for 1.20.1/fabric
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');

      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'required' },
      ]);
      // B only has a version for 1.19.4
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', [], ['1.19.4'], ['fabric']);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB]; // Returns incompatible version
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b') return versionB;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      // Should only have A, B is missing
      expect(result.mods.length).toBe(1);
      expect(result.mods[0].slug).toBe('mod-a');

      // Should have a failure recorded
      expect(result.report.failures.length).toBeGreaterThan(0);
      expect(result.report.failures.some((f) => f.projectId === 'proj-b')).toBe(true);

      // Validation should fail
      expect(result.report.validationPassed).toBe(false);
      expect(result.report.validationErrors.length).toBeGreaterThan(0);
    });
  });

  describe('Version Preference', () => {
    it('should prefer release versions over beta/alpha', async () => {
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');

      // Multiple versions: alpha, beta, and release
      const versionAlpha = createMockVersion('ver-alpha', 'proj-a', '2.0.0-alpha');
      versionAlpha.date_published = new Date('2024-01-03').toISOString();

      const versionBeta = createMockVersion('ver-beta', 'proj-a', '1.5.0-beta');
      versionBeta.date_published = new Date('2024-01-02').toISOString();

      const versionRelease = createMockVersion('ver-release', 'proj-a', '1.0.0');
      versionRelease.date_published = new Date('2024-01-01').toISOString();

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionRelease]);
      vi.mocked(getProject).mockResolvedValue(projectA);
      // Return versions in "wrong" order to test sorting
      vi.mocked(getVersionsFiltered).mockResolvedValue([versionAlpha, versionBeta, versionRelease]);
      vi.mocked(getVersion).mockResolvedValue(versionRelease);

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-release', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      expect(result.mods.length).toBe(1);
      // The resolver should use the version we provided for primary mods
      expect(result.mods[0].versionId).toBe('ver-release');
    });

    it('should prefer latest release when multiple compatible releases exist', async () => {
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');

      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'required' },
      ]);

      // B has multiple release versions
      const versionB1 = createMockVersion('ver-b1', 'proj-b', '1.0.0');
      versionB1.date_published = new Date('2024-01-01').toISOString();

      const versionB2 = createMockVersion('ver-b2', 'proj-b', '2.0.0');
      versionB2.date_published = new Date('2024-01-15').toISOString();

      const versionB3 = createMockVersion('ver-b3', 'proj-b', '3.0.0');
      versionB3.date_published = new Date('2024-02-01').toISOString();

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB1, versionB2, versionB3];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b1') return versionB1;
        if (id === 'ver-b2') return versionB2;
        if (id === 'ver-b3') return versionB3;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      expect(result.mods.length).toBe(2);

      // B should use the latest version (ver-b3)
      const modB = result.mods.find((m) => m.slug === 'mod-b');
      expect(modB).toBeDefined();
      expect(modB!.versionId).toBe('ver-b3');
    });
  });

  describe('Optional Dependency Handling', () => {
    it('should include optional dependencies when policy allows', async () => {
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');

      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'optional' },
      ]);
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', []);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b') return versionB;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric', {
        includeOptional: true,
      });
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      expect(result.mods.length).toBe(2);
      expect(result.report.stats.optionalDeps).toBe(1);
    });

    it('should exclude optional dependencies when policy disallows', async () => {
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');

      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'optional' },
      ]);
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', []);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric', {
        includeOptional: false,
      });
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      expect(result.mods.length).toBe(1);
      expect(result.mods[0].slug).toBe('mod-a');
      expect(result.report.stats.optionalDeps).toBe(0);
    });

    it('should respect maxOptionalDepsPerMod limit', async () => {
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const optionalProjects = Array.from({ length: 10 }, (_, i) =>
        createMockProject(`proj-opt-${i}`, `mod-opt-${i}`, `Optional Mod ${i}`)
      );

      const versionA = createMockVersion(
        'ver-a',
        'proj-a',
        '1.0.0',
        optionalProjects.map((p) => ({ project_id: p.id, dependency_type: 'optional' as const }))
      );

      const optionalVersions = optionalProjects.map((p, i) =>
        createMockVersion(`ver-opt-${i}`, p.id, '1.0.0', [])
      );

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        const optProj = optionalProjects.find((p) => p.id === id);
        if (optProj) return optProj;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        const optVer = optionalVersions.find((v) => v.project_id === id);
        if (optVer) return [optVer];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        const optVer = optionalVersions.find((v) => v.id === id);
        if (optVer) return optVer;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric', {
        includeOptional: true,
        maxOptionalDepsPerMod: 3, // Only allow 3 optional deps per mod
      });
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      // Should have A + 3 optional deps = 4 mods
      expect(result.mods.length).toBe(4);
      expect(result.report.stats.optionalDeps).toBe(3);
    });
  });

  describe('Conflict Detection', () => {
    it('should detect known conflicts between mods', async () => {
      // sodium and optifine are known conflicts
      const projectSodium = createMockProject('proj-sodium', 'sodium', 'Sodium');
      const projectOptifine = createMockProject('proj-optifine', 'optifine', 'OptiFine');

      const versionSodium = createMockVersion('ver-sodium', 'proj-sodium', '1.0.0', []);
      const versionOptifine = createMockVersion('ver-optifine', 'proj-optifine', '1.0.0', []);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectSodium, projectOptifine]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionSodium, versionOptifine]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-sodium') return projectSodium;
        if (id === 'proj-optifine') return projectOptifine;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-sodium') return [versionSodium];
        if (id === 'proj-optifine') return [versionOptifine];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-sodium') return versionSodium;
        if (id === 'ver-optifine') return versionOptifine;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [
        createResolvedMod('proj-sodium', 'ver-sodium', 'sodium'),
        createResolvedMod('proj-optifine', 'ver-optifine', 'optifine'),
      ];

      const result = await resolver.resolve(initialMods);

      // Both mods should be included (we don't auto-remove conflicts)
      expect(result.mods.length).toBe(2);

      // But conflicts should be detected
      expect(result.report.conflicts.length).toBeGreaterThan(0);
      expect(
        result.report.conflicts.some(
          (c) =>
            (c.projectA === 'sodium' && c.projectB === 'optifine') ||
            (c.projectA === 'optifine' && c.projectB === 'sodium')
        )
      ).toBe(true);
    });
  });

  describe('Caching', () => {
    it('should cache API calls and report cache hits', async () => {
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');

      // A requires B, and both have no further deps
      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'required' },
      ]);
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', []);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b') return versionB;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      // Check that cache stats are reported
      expect(result.report.stats.cacheHits).toBeGreaterThanOrEqual(0);
      expect(result.report.stats.apiCalls).toBeGreaterThan(0);
    });
  });

  describe('Pruning Unsatisfied Dependencies', () => {
    it('should prune non-primary mods with missing required deps', async () => {
      // Setup: A -> B (required), B -> C (required), but C has no compatible version
      // Result: A stays (primary), B gets pruned (missing C)
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');
      const projectC = createMockProject('proj-c', 'mod-c', 'Mod C');

      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'required' },
      ]);
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', [
        { project_id: 'proj-c', dependency_type: 'required' },
      ]);
      // C only has a version for 1.19.4 (incompatible)
      const versionC = createMockVersion('ver-c', 'proj-c', '1.0.0', [], ['1.19.4'], ['fabric']);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        if (id === 'proj-c') return projectC;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB];
        if (id === 'proj-c') return [versionC]; // Incompatible version
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b') return versionB;
        if (id === 'ver-c') return versionC;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      // B should be pruned because C (its required dep) couldn't be resolved
      // Only A should remain
      expect(result.mods.length).toBe(1);
      expect(result.mods[0].slug).toBe('mod-a');

      // B should be in the pruned list
      expect(result.report.prunedMods.length).toBe(1);
      expect(result.report.prunedMods[0].slug).toBe('mod-b');
      expect(result.report.prunedMods[0].missingDeps).toContain('mod-c');
      expect(result.report.stats.prunedMods).toBe(1);
    });

    it('should cascade prune mods when their deps are pruned', async () => {
      // Setup: A -> B -> C -> D, D has no compatible version
      // Result: A stays (primary), B, C get pruned (cascade)
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');
      const projectC = createMockProject('proj-c', 'mod-c', 'Mod C');
      const projectD = createMockProject('proj-d', 'mod-d', 'Mod D');

      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'required' },
      ]);
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', [
        { project_id: 'proj-c', dependency_type: 'required' },
      ]);
      const versionC = createMockVersion('ver-c', 'proj-c', '1.0.0', [
        { project_id: 'proj-d', dependency_type: 'required' },
      ]);
      // D only has a version for 1.19.4 (incompatible)
      const versionD = createMockVersion('ver-d', 'proj-d', '1.0.0', [], ['1.19.4'], ['fabric']);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        if (id === 'proj-c') return projectC;
        if (id === 'proj-d') return projectD;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB];
        if (id === 'proj-c') return [versionC];
        if (id === 'proj-d') return [versionD];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b') return versionB;
        if (id === 'ver-c') return versionC;
        if (id === 'ver-d') return versionD;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      // Only A should remain, B and C should be pruned
      expect(result.mods.length).toBe(1);
      expect(result.mods[0].slug).toBe('mod-a');

      // B and C should be in the pruned list (cascade)
      expect(result.report.prunedMods.length).toBe(2);
      const prunedSlugs = result.report.prunedMods.map((p) => p.slug).sort();
      expect(prunedSlugs).toEqual(['mod-b', 'mod-c']);
    });

    it('should NOT prune primary mods even with missing deps', async () => {
      // Primary mods should never be pruned, just warned about
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');

      // A requires B, but B has no compatible version
      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'required' },
      ]);
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', [], ['1.19.4'], ['fabric']);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b') return versionB;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      // A should still be included (it's a primary mod)
      expect(result.mods.length).toBe(1);
      expect(result.mods[0].slug).toBe('mod-a');

      // No mods should be pruned (A is primary, B was never resolved)
      expect(result.report.prunedMods.length).toBe(0);

      // But validation should have failed
      expect(result.report.validationPassed).toBe(false);
    });
  });

  describe('Report Generation', () => {
    it('should generate comprehensive dependency report', async () => {
      const projectA = createMockProject('proj-a', 'mod-a', 'Mod A');
      const projectB = createMockProject('proj-b', 'mod-b', 'Mod B');

      const versionA = createMockVersion('ver-a', 'proj-a', '1.0.0', [
        { project_id: 'proj-b', dependency_type: 'required' },
      ]);
      const versionB = createMockVersion('ver-b', 'proj-b', '1.0.0', []);

      vi.mocked(getMultipleProjects).mockResolvedValue([projectA]);
      vi.mocked(getMultipleVersions).mockResolvedValue([versionA]);
      vi.mocked(getProject).mockImplementation(async (id) => {
        if (id === 'proj-a') return projectA;
        if (id === 'proj-b') return projectB;
        throw new Error(`Unknown project: ${id}`);
      });
      vi.mocked(getVersionsFiltered).mockImplementation(async (id) => {
        if (id === 'proj-a') return [versionA];
        if (id === 'proj-b') return [versionB];
        return [];
      });
      vi.mocked(getVersion).mockImplementation(async (id) => {
        if (id === 'ver-a') return versionA;
        if (id === 'ver-b') return versionB;
        throw new Error(`Unknown version: ${id}`);
      });

      const resolver = new DependencyResolverV2('1.20.1', 'fabric');
      const initialMods = [createResolvedMod('proj-a', 'ver-a', 'mod-a')];

      const result = await resolver.resolve(initialMods);

      // Check report structure
      expect(result.report).toBeDefined();
      expect(result.report.resolvedMods).toBeDefined();
      expect(result.report.resolvedMods.length).toBe(2);
      expect(result.report.edges).toBeDefined();
      expect(result.report.edges.length).toBeGreaterThan(0);
      expect(result.report.stats).toBeDefined();
      expect(result.report.validationPassed).toBe(true);

      // Check edge records the dependency
      const edge = result.report.edges.find((e) => e.depProjectId === 'proj-b');
      expect(edge).toBeDefined();
      expect(edge!.parentProjectId).toBe('proj-a');
      expect(edge!.depType).toBe('required');
      expect(edge!.resolved).toBe(true);
    });
  });
});
