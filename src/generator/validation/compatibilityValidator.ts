import { CURATED_CONFLICTS } from './curatedConflicts';
import type {
  CompatibilityFinding,
  CompatibilityProof,
  CuratedConflict,
  EnvironmentSupport,
  ModrinthPackManifest,
  PackProofInput,
  SelectedModrinthVersion,
  VersionDependency,
} from './types';

const SHA1_PATTERN = /^[a-f0-9]{40}$/i;
const SHA512_PATTERN = /^[a-f0-9]{128}$/i;
const ENVIRONMENT_VALUES = new Set<EnvironmentSupport>([
  'required',
  'optional',
  'unsupported',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEnvironmentSupport(value: unknown): value is EnvironmentSupport {
  return typeof value === 'string' && ENVIRONMENT_VALUES.has(value as EnvironmentSupport);
}

function parseManifest(value: unknown): ModrinthPackManifest | null {
  if (!isRecord(value) || !Array.isArray(value.files) || !isRecord(value.dependencies)) {
    return null;
  }

  if (
    value.formatVersion !== 1
    || value.game !== 'minecraft'
    || typeof value.versionId !== 'string'
    || value.versionId.length === 0
    || typeof value.name !== 'string'
    || value.name.length === 0
    || typeof value.dependencies.minecraft !== 'string'
    || typeof value.dependencies['fabric-loader'] !== 'string'
  ) {
    return null;
  }

  for (const file of value.files) {
    if (
      !isRecord(file)
      || typeof file.path !== 'string'
      || !isRecord(file.hashes)
      || !Array.isArray(file.downloads)
      || !file.downloads.every((download) => typeof download === 'string')
      || typeof file.fileSize !== 'number'
    ) {
      return null;
    }

    if (file.env !== undefined) {
      if (
        !isRecord(file.env)
        || !isEnvironmentSupport(file.env.client)
        || !isEnvironmentSupport(file.env.server)
      ) {
        return null;
      }
    }
  }

  return value as unknown as ModrinthPackManifest;
}

function isSafeModPath(path: string): boolean {
  if (!path.startsWith('mods/') || !path.endsWith('.jar') || path.includes('\\')) {
    return false;
  }

  const segments = path.split('/');
  return !segments.some((segment) => segment === '' || segment === '.' || segment === '..');
}

function addFinding(
  findings: CompatibilityFinding[],
  code: string,
  message: string,
  subject?: string,
  related?: readonly string[],
): void {
  findings.push(Object.freeze({
    code,
    severity: 'error',
    message,
    ...(subject ? { subject } : {}),
    ...(related ? { related: Object.freeze([...related]) } : {}),
  }));
}

function findDependency(
  dependency: VersionDependency,
  versionsById: ReadonlyMap<string, SelectedModrinthVersion>,
  versionsByProject: ReadonlyMap<string, SelectedModrinthVersion>,
): SelectedModrinthVersion | undefined {
  if (dependency.versionId) {
    return versionsById.get(dependency.versionId);
  }
  return dependency.projectId ? versionsByProject.get(dependency.projectId) : undefined;
}

function dependencyMatchesSelected(
  dependency: VersionDependency,
  selected: SelectedModrinthVersion,
): boolean {
  if (dependency.versionId && dependency.versionId !== selected.versionId) {
    return false;
  }
  if (dependency.projectId && dependency.projectId !== selected.projectId) {
    return false;
  }
  return dependency.versionId !== null || dependency.projectId !== null;
}

function checkCuratedConflicts(
  versions: readonly SelectedModrinthVersion[],
  rules: readonly CuratedConflict[],
  findings: CompatibilityFinding[],
): void {
  const slugs = new Set(versions.map((version) => version.slug.toLowerCase()));
  for (const rule of rules) {
    if (slugs.has(rule.firstSlug.toLowerCase()) && slugs.has(rule.secondSlug.toLowerCase())) {
      addFinding(
        findings,
        'CURATED_CONFLICT',
        `${rule.firstSlug} conflicts with ${rule.secondSlug}: ${rule.reason}.`,
        rule.firstSlug,
        [rule.secondSlug],
      );
    }
  }
}

export function validatePackCompatibility(input: PackProofInput): CompatibilityProof {
  const findings: CompatibilityFinding[] = [];
  const rules = input.curatedConflicts ?? CURATED_CONFLICTS;
  const manifest = parseManifest(input.manifest);
  let requiredDependencies = 0;
  let resolvedRequiredDependencies = 0;
  let declaredIncompatibilities = 0;

  if (!manifest) {
    addFinding(
      findings,
      'MANIFEST_INVALID',
      'modrinth.index.json does not match the required Modrinth manifest shape.',
      'modrinth.index.json',
    );
  }

  const versionsById = new Map<string, SelectedModrinthVersion>();
  const versionsByProject = new Map<string, SelectedModrinthVersion>();
  const slugs = new Map<string, SelectedModrinthVersion>();

  for (const version of input.versions) {
    if (versionsById.has(version.versionId)) {
      addFinding(findings, 'DUPLICATE_VERSION', `Version ${version.versionId} is selected more than once.`, version.slug);
    }
    if (versionsByProject.has(version.projectId)) {
      addFinding(findings, 'DUPLICATE_PROJECT', `Project ${version.projectId} is selected more than once.`, version.slug);
    }
    if (slugs.has(version.slug.toLowerCase())) {
      addFinding(findings, 'DUPLICATE_SLUG', `Slug ${version.slug} is selected more than once.`, version.slug);
    }
    versionsById.set(version.versionId, version);
    versionsByProject.set(version.projectId, version);
    slugs.set(version.slug.toLowerCase(), version);

    if (!version.gameVersions.includes(input.specification.platform.minecraftVersion)) {
      addFinding(
        findings,
        'MINECRAFT_VERSION_MISMATCH',
        `${version.slug}@${version.versionNumber} does not support Minecraft ${input.specification.platform.minecraftVersion}.`,
        version.slug,
      );
    }
    if (!version.loaders.includes(input.specification.platform.loader)) {
      addFinding(
        findings,
        'LOADER_MISMATCH',
        `${version.slug}@${version.versionNumber} does not support ${input.specification.platform.loader}.`,
        version.slug,
      );
    }
    if (version.source !== input.specification.platform.source) {
      addFinding(findings, 'SOURCE_MISMATCH', `${version.slug} is not from Modrinth.`, version.slug);
    }
  }

  for (const version of input.versions) {
    for (const dependency of version.dependencies) {
      if (dependency.type === 'required') {
        requiredDependencies += 1;
        const selected = findDependency(dependency, versionsById, versionsByProject);
        const alternative = dependency.projectId ? versionsByProject.get(dependency.projectId) : undefined;
        if ((!selected || !dependencyMatchesSelected(dependency, selected)) && input.allowCatalogVersionOverrides
          && dependency.versionId && alternative && alternative.versionId !== dependency.versionId) {
          findings.push(Object.freeze({
            code: 'CATALOG_VERSION_OVERRIDE', severity: 'warning', subject: version.slug,
            message: `${version.slug} lists ${dependency.versionId}, but launch verification is testing ${alternative.versionId} of the same project.`,
            related: Object.freeze([dependency.versionId, alternative.versionId]),
          }));
          resolvedRequiredDependencies += 1;
        } else if (!selected || !dependencyMatchesSelected(dependency, selected)) {
          addFinding(
            findings,
            'REQUIRED_DEPENDENCY_MISSING',
            `${version.slug} has an unresolved required dependency.`,
            version.slug,
            [dependency.versionId ?? dependency.projectId ?? 'unknown'],
          );
        } else {
          resolvedRequiredDependencies += 1;
        }
      }

      if (dependency.type === 'incompatible') {
        declaredIncompatibilities += 1;
        const selected = dependency.versionId
          ? versionsById.get(dependency.versionId)
          : dependency.projectId
            ? versionsByProject.get(dependency.projectId)
            : undefined;
        if (selected && dependencyMatchesSelected(dependency, selected)) {
          addFinding(
            findings,
            'DECLARED_INCOMPATIBILITY',
            `${version.slug} declares ${selected.slug} incompatible.`,
            version.slug,
            [selected.slug],
          );
        }
      }
    }
  }

  checkCuratedConflicts(input.versions, rules, findings);

  if (manifest) {
    if (manifest.dependencies.minecraft !== input.specification.platform.minecraftVersion) {
      addFinding(
        findings,
        'MANIFEST_MINECRAFT_VERSION_MISMATCH',
        `Manifest requests Minecraft ${manifest.dependencies.minecraft}.`,
        'modrinth.index.json',
      );
    }
    if (manifest.dependencies['fabric-loader'] !== input.specification.platform.fabricLoaderVersion) {
      addFinding(
        findings,
        'MANIFEST_LOADER_VERSION_MISMATCH',
        `Manifest requests Fabric Loader ${manifest.dependencies['fabric-loader']}.`,
        'modrinth.index.json',
      );
    }
    const unsupportedDependencies = Object.keys(manifest.dependencies)
      .filter((dependency) => dependency !== 'minecraft' && dependency !== 'fabric-loader');
    if (unsupportedDependencies.length > 0) {
      addFinding(
        findings,
        'UNSUPPORTED_MANIFEST_LOADER',
        `Manifest contains unsupported loader dependencies: ${unsupportedDependencies.join(', ')}.`,
        'modrinth.index.json',
      );
    }

    const paths = new Set<string>();
    const downloads = new Set<string>();
    const manifestFilesByPath = new Map(manifest.files.map((file) => [file.path, file]));

    for (const file of manifest.files) {
      const normalizedPath = file.path.toLowerCase();
      if (!isSafeModPath(file.path)) {
        addFinding(findings, 'UNSAFE_FILE_PATH', `Unsafe or invalid mod path: ${file.path}.`, file.path);
      }
      if (paths.has(normalizedPath)) {
        addFinding(findings, 'DUPLICATE_FILE_PATH', `Duplicate mod path: ${file.path}.`, file.path);
      }
      paths.add(normalizedPath);

      if (!SHA1_PATTERN.test(file.hashes.sha1 ?? '') || !SHA512_PATTERN.test(file.hashes.sha512 ?? '')) {
        addFinding(findings, 'INVALID_FILE_HASH', `${file.path} must contain valid SHA-1 and SHA-512 hashes.`, file.path);
      }
      if (!Number.isInteger(file.fileSize) || file.fileSize <= 0) {
        addFinding(findings, 'INVALID_FILE_SIZE', `${file.path} has an invalid file size.`, file.path);
      }
      if (file.downloads.length !== 1 || !file.downloads[0].startsWith('https://')) {
        addFinding(findings, 'INVALID_DOWNLOAD', `${file.path} must have exactly one HTTPS download.`, file.path);
      } else if (downloads.has(file.downloads[0])) {
        addFinding(findings, 'DUPLICATE_DOWNLOAD', `${file.path} reuses a download URL.`, file.path);
      } else {
        downloads.add(file.downloads[0]);
      }
    }

    for (const version of input.versions) {
      const path = `mods/${version.file.filename}`;
      const manifestFile = manifestFilesByPath.get(path);
      if (!manifestFile) {
        addFinding(findings, 'VERSION_FILE_MISSING', `${version.slug}'s exact file is absent from the manifest.`, version.slug);
        continue;
      }
      if (
        manifestFile.hashes.sha1 !== version.file.hashes.sha1
        || manifestFile.hashes.sha512 !== version.file.hashes.sha512
        || manifestFile.fileSize !== version.file.size
        || manifestFile.downloads.length !== 1
        || manifestFile.downloads[0] !== version.file.url
      ) {
        addFinding(findings, 'VERSION_FILE_MISMATCH', `${version.slug}'s manifest file does not match its pinned version.`, version.slug);
      }
      if (
        !manifestFile.env
        || manifestFile.env.client !== version.side.client
        || manifestFile.env.server !== version.side.server
      ) {
        addFinding(findings, 'SIDE_METADATA_MISMATCH', `${version.slug}'s client/server metadata is missing or incorrect.`, version.slug);
      }
    }

    const knownPaths = new Set(input.versions.map((version) => `mods/${version.file.filename}`));
    for (const file of manifest.files) {
      if (!knownPaths.has(file.path)) {
        addFinding(findings, 'UNPINNED_MANIFEST_FILE', `${file.path} has no pinned Modrinth version record.`, file.path);
      }
    }

    if (manifest.files.length !== input.versions.length) {
      addFinding(findings, 'FILE_VERSION_COUNT_MISMATCH', 'Manifest file count does not match selected version count.');
    }
  }

  const selectedCount = input.versions.length;
  if (input.allowBelowMinimum && selectedCount < input.specification.modCount.acceptedMinimum) {
    findings.push({ code: 'MOD_COUNT_BELOW_REQUESTED_MINIMUM', severity: 'warning', message: `Repair reduced the pack to ${selectedCount} mods, below the requested minimum of ${input.specification.modCount.acceptedMinimum}.` });
  }
  if (
    (!input.allowBelowMinimum && selectedCount < input.specification.modCount.acceptedMinimum)
    || selectedCount > input.specification.modCount.acceptedMaximum
  ) {
    addFinding(
      findings,
      'MOD_COUNT_OUT_OF_RANGE',
      `Selected total ${selectedCount} is outside ${input.specification.modCount.acceptedMinimum}-${input.specification.modCount.acceptedMaximum}.`,
    );
  }

  const frozenFindings = Object.freeze([...findings]);
  return Object.freeze({
    gate: 'final-compatibility-validation',
    profileId: input.specification.profileId,
    passed: !frozenFindings.some((finding) => finding.severity === 'error'),
    findings: frozenFindings,
    evidence: Object.freeze({
      manifestFiles: manifest?.files.length ?? 0,
      selectedVersions: selectedCount,
      requiredDependencies,
      resolvedRequiredDependencies,
      declaredIncompatibilities,
      curatedConflictRulesChecked: rules.length,
      targetModCount: input.specification.modCount.target,
      acceptedMinimum: input.specification.modCount.acceptedMinimum,
      acceptedMaximum: input.specification.modCount.acceptedMaximum,
    }),
  });
}
