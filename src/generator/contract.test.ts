import { describe, expect, it } from 'vitest';
import {
  createGenerationSpecification,
  GENERATOR_V1_PROFILE,
  GeneratorContractError,
} from './index';

describe('generator v1 contract', () => {
  it('creates the exact first-release specification without environment config', () => {
    const specification = createGenerationSpecification({
      theme: '  cozy   farming and exploration  ',
      targetModCount: 40,
    });

    expect(specification).toMatchObject({
      schemaVersion: '1',
      profileId: 'minecraft-java-1.20.1-fabric-modrinth-v1',
      intent: {
        originalTheme: '  cozy   farming and exploration  ',
        normalizedTheme: 'cozy farming and exploration',
      },
      platform: {
        game: 'minecraft',
        edition: 'java',
        minecraftVersion: '1.20.1',
        loader: 'fabric',
        fabricLoaderVersion: '0.16.14',
        source: 'modrinth',
      },
      modCount: {
        target: 40,
        acceptedMinimum: 36,
        acceptedMaximum: 44,
        tolerancePercent: 10,
        includesRequiredDependencies: true,
        unsatisfiedResult: 'reject',
      },
      output: {
        format: 'mrpack',
        includeDiagnosticReport: true,
      },
    });
    expect(specification.releaseGates).toEqual([
      'final-compatibility-validation',
      'automated-launch-check',
    ]);
    expect(Object.isFrozen(specification)).toBe(true);
    expect(Object.isFrozen(specification.modCount)).toBe(true);
  });

  it('uses deterministic integer bounds for odd targets', () => {
    const specification = createGenerationSpecification({
      theme: 'lightweight adventure',
      targetModCount: 35,
    });

    expect(specification.modCount.acceptedMinimum).toBe(32);
    expect(specification.modCount.acceptedMaximum).toBe(38);
  });

  it('caps the dependency-inclusive pack size at 80', () => {
    const specification = createGenerationSpecification({ theme: 'adventure', targetModCount: 80 });
    expect(specification.modCount).toMatchObject({ target: 80, acceptedMinimum: 72, acceptedMaximum: 80 });
  });

  it.each([
    ['game', { game: 'hytale' }, 'UNSUPPORTED_GAME'],
    ['edition', { edition: 'bedrock' }, 'UNSUPPORTED_MINECRAFT_EDITION'],
    ['version', { minecraftVersion: '1.21.1' }, 'UNSUPPORTED_MINECRAFT_VERSION'],
    ['loader', { loader: 'forge' }, 'UNSUPPORTED_LOADER'],
    ['source', { source: 'curseforge' }, 'UNSUPPORTED_SOURCE'],
  ])('rejects an unsupported %s explicitly', (_name, override, expectedCode) => {
    expect(() => createGenerationSpecification({
      theme: 'automation',
      targetModCount: 40,
      ...override,
    })).toThrowError(expect.objectContaining({ code: expectedCode }));
  });

  it.each([19, 20.5, 81, 121, Number.NaN])(
    'rejects invalid target mod count %s',
    (targetModCount) => {
      expect(() => createGenerationSpecification({
        theme: 'automation',
        targetModCount,
      })).toThrowError(expect.objectContaining({ code: 'INVALID_MOD_COUNT' }));
    },
  );

  it('returns a typed error for a missing theme', () => {
    try {
      createGenerationSpecification({ theme: '   ', targetModCount: 40 });
      throw new Error('Expected contract validation to fail.');
    } catch (error) {
      expect(error).toBeInstanceOf(GeneratorContractError);
      expect(error).toMatchObject({ code: 'MISSING_THEME' });
    }
  });

  it('keeps the public profile as the single source of supported values', () => {
    expect(GENERATOR_V1_PROFILE).toEqual({
      id: 'minecraft-java-1.20.1-fabric-modrinth-v1',
      game: 'minecraft',
      edition: 'java',
      minecraftVersion: '1.20.1',
      loader: 'fabric',
      fabricLoaderVersion: '0.16.14',
      source: 'modrinth',
      outputFormat: 'mrpack',
      minimumTargetModCount: 20,
      maximumTargetModCount: 80,
      countTolerancePercent: 10,
    });
  });
});
