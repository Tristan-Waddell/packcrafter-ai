import { describe, expect, it } from 'vitest';
import { KNOWN_GOOD_FABRIC_1201_FIXTURE } from '../fixtures/knownGoodFabric1201';
import { validatePackCompatibility } from './compatibilityValidator';

function mutableFixture(): any {
  return structuredClone(KNOWN_GOOD_FABRIC_1201_FIXTURE);
}

function findingCodes(input: any): string[] {
  return validatePackCompatibility(input).findings.map((finding) => finding.code);
}

describe('compatibility proof', () => {
  it('passes the pinned known-good Fabric 1.20.1 fixture', () => {
    const proof = validatePackCompatibility(KNOWN_GOOD_FABRIC_1201_FIXTURE);

    expect(proof.passed).toBe(true);
    expect(proof.findings).toEqual([]);
    expect(proof.evidence).toMatchObject({
      manifestFiles: 20,
      selectedVersions: 20,
      requiredDependencies: 7,
      resolvedRequiredDependencies: 7,
      targetModCount: 20,
      acceptedMinimum: 18,
      acceptedMaximum: 22,
    });
  });

  it('rejects malformed manifests without throwing', () => {
    const input = mutableFixture();
    input.manifest = { formatVersion: 1 };

    expect(findingCodes(input)).toContain('MANIFEST_INVALID');
  });

  it('rejects an unresolved exact or project dependency', () => {
    const input = mutableFixture();
    input.versions = input.versions.filter((version: any) => version.slug !== 'fabric-api');
    input.manifest.files = input.manifest.files.filter((file: any) => !file.path.includes('fabric-api'));

    expect(findingCodes(input)).toContain('REQUIRED_DEPENDENCY_MISSING');
  });

  it('allows a same-project version override only when explicitly testing a repair', () => {
    const input = mutableFixture();
    input.versions[0].dependencies.push({ projectId: input.versions[1].projectId,
      versionId: 'different-exact-version', type: 'required', fileName: null });
    expect(validatePackCompatibility(input).passed).toBe(false);
    input.allowCatalogVersionOverrides = true;
    const proof = validatePackCompatibility(input);
    expect(proof.passed).toBe(true);
    expect(proof.findings).toContainEqual(expect.objectContaining({ code: 'CATALOG_VERSION_OVERRIDE', severity: 'warning' }));
    input.versions[0].dependencies.at(-1).projectId = 'unknown-project';
    expect(validatePackCompatibility(input).passed).toBe(false);
  });

  it('rejects declared incompatibilities in either selected version identity form', () => {
    const input = mutableFixture();
    input.versions[0].dependencies.push({
      projectId: input.versions[1].projectId,
      versionId: input.versions[1].versionId,
      type: 'incompatible',
    });

    expect(findingCodes(input)).toContain('DECLARED_INCOMPATIBILITY');
  });

  it('enforces generator-owned curated conflicts', () => {
    const input = mutableFixture();
    input.curatedConflicts = [{
      firstSlug: 'lithium',
      secondSlug: 'ferrite-core',
      reason: 'test rule',
    }];

    expect(findingCodes(input)).toContain('CURATED_CONFLICT');
  });

  it('rejects unsafe and duplicate archive paths', () => {
    const input = mutableFixture();
    input.manifest.files[0].path = 'mods/../escape.jar';
    input.manifest.files[1].path = input.manifest.files[2].path.toUpperCase();

    const codes = findingCodes(input);
    expect(codes).toContain('UNSAFE_FILE_PATH');
    expect(codes).toContain('DUPLICATE_FILE_PATH');
  });

  it('rejects tampered hashes, file sizes, downloads, and side metadata', () => {
    const input = mutableFixture();
    input.manifest.files[0].hashes.sha512 = '0'.repeat(128);
    input.manifest.files[1].fileSize += 1;
    input.manifest.files[2].downloads[0] = 'https://example.invalid/wrong.jar';
    input.manifest.files[3].env.server = 'unsupported';

    const codes = findingCodes(input);
    expect(codes.filter((code) => code === 'VERSION_FILE_MISMATCH')).toHaveLength(3);
    expect(codes).toContain('SIDE_METADATA_MISMATCH');
  });

  it('rejects loader and Minecraft version mismatches', () => {
    const input = mutableFixture();
    input.versions[0].gameVersions = ['1.21.1'];
    input.versions[1].loaders = ['forge'];
    input.manifest.dependencies.minecraft = '1.21.1';
    input.manifest.dependencies['fabric-loader'] = '0.15.0';
    input.manifest.dependencies.forge = '47.2.0';

    expect(findingCodes(input)).toEqual(expect.arrayContaining([
      'MINECRAFT_VERSION_MISMATCH',
      'LOADER_MISMATCH',
      'MANIFEST_MINECRAFT_VERSION_MISMATCH',
      'MANIFEST_LOADER_VERSION_MISMATCH',
      'UNSUPPORTED_MANIFEST_LOADER',
    ]));
  });

  it('enforces the dependency-inclusive final count range', () => {
    const input = mutableFixture();
    input.versions = input.versions.slice(0, 10);
    input.manifest.files = input.manifest.files.slice(0, 10);

    expect(findingCodes(input)).toContain('MOD_COUNT_OUT_OF_RANGE');
    input.allowBelowMinimum = true;
    expect(findingCodes(input)).not.toContain('MOD_COUNT_OUT_OF_RANGE');
    expect(findingCodes(input)).toContain('MOD_COUNT_BELOW_REQUESTED_MINIMUM');
    input.specification.modCount.acceptedMaximum = 5;
    expect(findingCodes(input)).toContain('MOD_COUNT_OUT_OF_RANGE');
  });
});
