import { describe, expect, it } from 'vitest';
import { createGenerationSpecification } from '../contract';
import type { ModrinthCatalogCandidate } from '../catalog/modrinth';
import { solveModrinthSelection } from './selectionSolver';
import type { VersionDependency } from '../validation/types';

const specification = createGenerationSpecification({ theme: 'cozy technology', targetModCount: 20 });

function candidate(
  slug: string,
  projectId: string,
  dependencies: readonly VersionDependency[] = [],
): ModrinthCatalogCandidate {
  return {
    project: {
      projectId,
      slug,
      title: slug,
      description: 'Recorded selection fixture',
      categories: ['technology'],
      downloads: 1000,
      modifiedAt: '2026-09-01T12:00:00Z',
    },
    version: {
      source: 'modrinth',
      projectId,
      slug,
      versionId: `version-${projectId}`,
      versionNumber: '1.0.0',
      releaseType: 'release',
      gameVersions: ['1.20.1'],
      loaders: ['fabric'],
      side: { client: 'required', server: 'optional' },
      dependencies,
      file: {
        filename: `${slug}.jar`,
        url: `https://cdn.modrinth.com/${slug}.jar`,
        size: 1024,
        hashes: { sha1: 'a'.repeat(40), sha512: 'b'.repeat(128) },
      },
    },
  };
}

function required(projectId: string): VersionDependency {
  return { projectId, versionId: null, type: 'required' };
}

describe('solveModrinthSelection', () => {
  it('includes required baseline mods before filling the requested count', async () => {
    const baseline = candidate('baseline', 'baseline');
    const themed = Array.from({ length: 20 }, (_, index) => candidate(`fixture-${index}`, `f${index}`));
    const result = await solveModrinthSelection(specification, [...themed, baseline], { requiredProjects: [[baseline]] });
    expect(result.passed).toBe(true);
    expect(result.count).toBe(20);
    expect(result.selected.map((item) => item.project.slug)).toContain('baseline');
  });

  it('fails when a required baseline cannot be resolved even if themed mods could fill the pack', async () => {
    const baseline = candidate('baseline', 'baseline', [required('missing')]);
    const themed = Array.from({ length: 20 }, (_, index) => candidate(`fixture-${index}`, `f${index}`));
    const result = await solveModrinthSelection(specification, [...themed, baseline], { requiredProjects: [[baseline]] });
    expect(result.status).toBe('unsatisfiable');
    expect(result.rejections[0].code).toBe('UNRESOLVED_DEPENDENCY');
  });

  it('backtracks baseline versions when a later baseline mod pins a dependency', async () => {
    const first = candidate('base-a', 'a');
    const older = { ...first, version: { ...first.version, versionId: 'older-a' } };
    const second = candidate('base-b', 'b', [{ projectId: 'a', versionId: 'older-a', type: 'required' }]);
    const themed = Array.from({ length: 18 }, (_, index) => candidate(`f-${index}`, `f${index}`));
    const result = await solveModrinthSelection(specification, [first, older, second, ...themed], { requiredProjects: [[first, older], [second]] });
    expect(result.passed).toBe(true);
    expect(result.selected.find((item) => item.project.projectId === 'a')?.version.versionId).toBe('older-a');
  });
  it('selects required dependency closure atomically and terminates dependency cycles at the minimum boundary', async () => {
    const root = candidate('root-mod', 'root', [required('child')]);
    const child = candidate('child-mod', 'child', [required('root')]);
    const fillers = Array.from({ length: 16 }, (_, index) => candidate(`fixture-${index}`, `f${index}`));

    const result = await solveModrinthSelection(specification, [root, child, ...fillers]);

    expect(result).toMatchObject({ status: 'selected', passed: true, count: 18, acceptedMinimum: 18 });
    expect(result.selected.map((item) => item.version.projectId)).toContain('root');
    expect(result.selected.map((item) => item.version.projectId)).toContain('child');
  });

  it('allows a dependency closure to reach the accepted maximum without exceeding it', async () => {
    const fillers = Array.from({ length: 17 }, (_, index) => candidate(`fixture-${index}`, `f${index}`));
    const root = candidate('bundle-root', 'root', [required('d1'), required('d2'), required('d3')]);
    const dependencies = ['d1', 'd2', 'd3'].map((id) => candidate(`dependency-${id}`, id));

    const result = await solveModrinthSelection(specification, [...fillers, root, ...dependencies]);

    expect(result.status).toBe('selected');
    expect(result.count).toBe(21);
    expect(result.count).toBeLessThanOrEqual(result.acceptedMaximum);
  });

  it('rejects dependency closures that contain a curated conflict', async () => {
    const root = candidate('conflicting-root', 'root', [required('child')]);
    const child = candidate('conflicting-child', 'child');
    const fillers = Array.from({ length: 16 }, (_, index) => candidate(`fixture-${index}`, `f${index}`));

    const result = await solveModrinthSelection(specification, [root, child, ...fillers], {
      curatedConflicts: [{ firstSlug: 'conflicting-root', secondSlug: 'conflicting-child', reason: 'fixture conflict' }],
    });

    expect(result.status).toBe('unsatisfiable');
    expect(result.rejections.some((rejection) => rejection.code === 'CURATED_CONFLICT')).toBe(true);
    expect(result.selected.some((item) => item.version.projectId === 'root')).toBe(false);
  });

  it('rejects declared incompatibilities between selected versions', async () => {
    const root = candidate('declaring-mod', 'root', [{ projectId: 'other', versionId: null, type: 'incompatible' }]);
    const other = candidate('other-mod', 'other');
    const fillers = Array.from({ length: 16 }, (_, index) => candidate(`fixture-${index}`, `f${index}`));

    const result = await solveModrinthSelection(specification, [root, other, ...fillers]);

    expect(result.status).toBe('unsatisfiable');
    expect(result.rejections.some((rejection) => rejection.code === 'DECLARED_INCOMPATIBILITY')).toBe(true);
  });

  it('reports unresolved required dependencies instead of selecting a partial closure', async () => {
    const root = candidate('broken-root', 'root', [required('missing')]);
    const fillers = Array.from({ length: 17 }, (_, index) => candidate(`fixture-${index}`, `f${index}`));

    const result = await solveModrinthSelection(specification, [root, ...fillers]);

    expect(result.status).toBe('unsatisfiable');
    expect(result.selected.some((item) => item.version.projectId === 'root')).toBe(false);
    expect(result.rejections.some((rejection) => rejection.code === 'UNRESOLVED_DEPENDENCY')).toBe(true);
  });
});
