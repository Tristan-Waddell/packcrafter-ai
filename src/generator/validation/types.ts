import type { GenerationSpecification } from '../contract';

export type EnvironmentSupport = 'required' | 'optional' | 'unsupported';
export type ModrinthDependencyType =
  | 'required'
  | 'optional'
  | 'incompatible'
  | 'embedded';

export interface VersionDependency {
  readonly projectId: string | null;
  readonly versionId: string | null;
  readonly type: ModrinthDependencyType;
  /** Present for external dependencies that Modrinth cannot resolve to a project/version. */
  readonly fileName?: string | null;
}

export interface SelectedModrinthVersion {
  readonly source: 'modrinth';
  readonly projectId: string;
  readonly slug: string;
  readonly versionId: string;
  readonly versionNumber: string;
  readonly releaseType: 'release' | 'beta' | 'alpha';
  readonly gameVersions: readonly string[];
  readonly loaders: readonly string[];
  readonly side: Readonly<{
    client: EnvironmentSupport;
    server: EnvironmentSupport;
  }>;
  readonly dependencies: readonly VersionDependency[];
  readonly file: Readonly<{
    filename: string;
    url: string;
    size: number;
    hashes: Readonly<{
      sha1: string;
      sha512: string;
    }>;
  }>;
}

export interface ModrinthPackFile {
  readonly path: string;
  readonly hashes: Readonly<{
    sha1?: string;
    sha512?: string;
  }>;
  readonly env?: Readonly<{
    client: EnvironmentSupport;
    server: EnvironmentSupport;
  }>;
  readonly downloads: readonly string[];
  readonly fileSize: number;
}

export interface ModrinthPackManifest {
  readonly formatVersion: 1;
  readonly game: 'minecraft';
  readonly versionId: string;
  readonly name: string;
  readonly summary?: string;
  readonly files: readonly ModrinthPackFile[];
  readonly dependencies: Readonly<{
    minecraft: string;
    'fabric-loader': string;
  }>;
}

export interface CuratedConflict {
  readonly firstSlug: string;
  readonly secondSlug: string;
  readonly reason: string;
}

export interface PackProofInput {
  readonly specification: GenerationSpecification;
  readonly manifest: unknown;
  readonly versions: readonly SelectedModrinthVersion[];
  readonly curatedConflicts?: readonly CuratedConflict[];
  /** A launch-guided retry may test a different version of the same required project. */
  readonly allowCatalogVersionOverrides?: boolean;
  /** Permit repair to prioritize a working pack over the requested minimum size. */
  readonly allowBelowMinimum?: boolean;
}

export type CompatibilityFindingSeverity = 'error' | 'warning' | 'info';

export interface CompatibilityFinding {
  readonly code: string;
  readonly severity: CompatibilityFindingSeverity;
  readonly message: string;
  readonly subject?: string;
  readonly related?: readonly string[];
}

export interface CompatibilityProof {
  readonly gate: 'final-compatibility-validation';
  readonly profileId: string;
  readonly passed: boolean;
  readonly findings: readonly CompatibilityFinding[];
  readonly evidence: Readonly<{
    manifestFiles: number;
    selectedVersions: number;
    requiredDependencies: number;
    resolvedRequiredDependencies: number;
    declaredIncompatibilities: number;
    curatedConflictRulesChecked: number;
    targetModCount: number;
    acceptedMinimum: number;
    acceptedMaximum: number;
  }>;
}
