import {
  GeneratorContractError,
  GeneratorContractErrorCode,
} from './errors';

/**
 * The one product profile the rewritten generator is allowed to build.
 *
 * This object is intentionally boring and explicit. Provider adapters, APIs and
 * UIs must consume it instead of maintaining their own lists of supported
 * versions or loaders.
 */
export const GENERATOR_V1_PROFILE = Object.freeze({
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
} as const);

export interface GenerationRequestInput {
  readonly theme: string;
  readonly targetModCount: number;
  readonly game?: string;
  readonly edition?: string;
  readonly minecraftVersion?: string;
  readonly loader?: string;
  readonly source?: string;
}

export interface GenerationSpecification {
  readonly schemaVersion: '1';
  readonly profileId: typeof GENERATOR_V1_PROFILE.id;
  readonly intent: Readonly<{
    originalTheme: string;
    normalizedTheme: string;
  }>;
  readonly platform: Readonly<{
    game: typeof GENERATOR_V1_PROFILE.game;
    edition: typeof GENERATOR_V1_PROFILE.edition;
    minecraftVersion: typeof GENERATOR_V1_PROFILE.minecraftVersion;
    loader: typeof GENERATOR_V1_PROFILE.loader;
    fabricLoaderVersion: string;
    source: typeof GENERATOR_V1_PROFILE.source;
  }>;
  readonly modCount: Readonly<{
    target: number;
    acceptedMinimum: number;
    acceptedMaximum: number;
    tolerancePercent: typeof GENERATOR_V1_PROFILE.countTolerancePercent;
    includesRequiredDependencies: true;
    unsatisfiedResult: 'reject';
  }>;
  readonly output: Readonly<{
    format: typeof GENERATOR_V1_PROFILE.outputFormat;
    includeDiagnosticReport: true;
  }>;
  readonly releaseGates: readonly [
    'final-compatibility-validation',
    'automated-launch-check',
  ];
}

function normalizeTheme(theme: unknown): { original: string; normalized: string } {
  if (typeof theme !== 'string' || theme.trim().length === 0) {
    throw new GeneratorContractError(
      'MISSING_THEME',
      'A modpack theme is required.',
    );
  }

  const original = theme;
  const normalized = theme.trim().replace(/\s+/g, ' ');

  if (normalized.length < 3 || normalized.length > 200) {
    throw new GeneratorContractError(
      'INVALID_THEME',
      'The modpack theme must be between 3 and 200 characters after trimming.',
      { minimum: 3, maximum: 200, actual: normalized.length },
    );
  }

  return { original, normalized };
}

function requireSupportedValue(
  field: string,
  actual: unknown,
  supported: string,
  code: GeneratorContractErrorCode,
): void {
  if (actual !== undefined && actual !== supported) {
    throw new GeneratorContractError(
      code,
      `The first generator supports only ${field}=${supported}; received ${String(actual)}.`,
      { field, received: actual, supported },
    );
  }
}

function validateTargetModCount(target: unknown): asserts target is number {
  const { minimumTargetModCount: minimum, maximumTargetModCount: maximum } =
    GENERATOR_V1_PROFILE;

  if (
    typeof target !== 'number'
    || !Number.isInteger(target)
    || target < minimum
    || target > maximum
  ) {
    throw new GeneratorContractError(
      'INVALID_MOD_COUNT',
      `The target mod count must be a whole number from ${minimum} through ${maximum}.`,
      { minimum, maximum, received: target },
    );
  }
}

/**
 * Converts untrusted input into the immutable specification used by every later
 * generation stage. It performs no I/O and requires no application environment.
 */
export function createGenerationSpecification(
  input: GenerationRequestInput,
): GenerationSpecification {
  const theme = normalizeTheme(input.theme);

  requireSupportedValue(
    'game',
    input.game,
    GENERATOR_V1_PROFILE.game,
    'UNSUPPORTED_GAME',
  );
  requireSupportedValue(
    'edition',
    input.edition,
    GENERATOR_V1_PROFILE.edition,
    'UNSUPPORTED_MINECRAFT_EDITION',
  );
  requireSupportedValue(
    'minecraftVersion',
    input.minecraftVersion,
    GENERATOR_V1_PROFILE.minecraftVersion,
    'UNSUPPORTED_MINECRAFT_VERSION',
  );
  requireSupportedValue(
    'loader',
    input.loader,
    GENERATOR_V1_PROFILE.loader,
    'UNSUPPORTED_LOADER',
  );
  requireSupportedValue(
    'source',
    input.source,
    GENERATOR_V1_PROFILE.source,
    'UNSUPPORTED_SOURCE',
  );
  validateTargetModCount(input.targetModCount);

  // Integer arithmetic keeps the boundary deterministic for every target.
  const acceptedMinimum = Math.ceil(
    (input.targetModCount * (100 - GENERATOR_V1_PROFILE.countTolerancePercent)) / 100,
  );
  const acceptedMaximum = Math.min(
    GENERATOR_V1_PROFILE.maximumTargetModCount,
    Math.floor((input.targetModCount * (100 + GENERATOR_V1_PROFILE.countTolerancePercent)) / 100),
  );

  return Object.freeze({
    schemaVersion: '1',
    profileId: GENERATOR_V1_PROFILE.id,
    intent: Object.freeze({
      originalTheme: theme.original,
      normalizedTheme: theme.normalized,
    }),
    platform: Object.freeze({
      game: GENERATOR_V1_PROFILE.game,
      edition: GENERATOR_V1_PROFILE.edition,
      minecraftVersion: GENERATOR_V1_PROFILE.minecraftVersion,
      loader: GENERATOR_V1_PROFILE.loader,
      fabricLoaderVersion: GENERATOR_V1_PROFILE.fabricLoaderVersion,
      source: GENERATOR_V1_PROFILE.source,
    }),
    modCount: Object.freeze({
      target: input.targetModCount,
      acceptedMinimum,
      acceptedMaximum,
      tolerancePercent: GENERATOR_V1_PROFILE.countTolerancePercent,
      includesRequiredDependencies: true,
      unsatisfiedResult: 'reject',
    }),
    output: Object.freeze({
      format: GENERATOR_V1_PROFILE.outputFormat,
      includeDiagnosticReport: true,
    }),
    releaseGates: Object.freeze([
      'final-compatibility-validation',
      'automated-launch-check',
    ] as const),
  });
}
