import { describe, expect, it, vi } from 'vitest';
import searchFixture from '../fixtures/modrinth-search.json';
import projectFixture from '../fixtures/modrinth-project.json';
import versionFixture from '../fixtures/modrinth-version.json';
import { createGenerationSpecification } from '../contract';
import { ModrinthCatalog, ModrinthCatalogError } from './modrinth';

const specification = createGenerationSpecification({
  theme: 'cozy technology',
  targetModCount: 20,
});

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('ModrinthCatalog', () => {
  it('uses project side metadata when version metadata has no environment', async () => {
    const { environment: _environment, ...version } = versionFixture;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/v2/project/fixture-mod') return jsonResponse({ ...projectFixture, client_side: 'required', server_side: 'unsupported' });
      if (url.pathname === '/v2/project/a1b2c3d4/version') return jsonResponse([version]);
      throw new Error(`Unexpected fixture request: ${url.pathname}`);
    });
    const catalog = new ModrinthCatalog({ apiBaseUrl: 'https://fixture.invalid/v2', fetch: fetchMock });
    const result = await catalog.projectVersions('fixture-mod', specification);
    expect(result[0].version.side).toEqual({ client: 'required', server: 'unsupported' });
  });
  it('parses version and file identity, side metadata, and all dependency kinds from fixtures', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/v2/search') return jsonResponse(searchFixture);
      if (url.pathname === '/v2/project/a1b2c3d4/version') return jsonResponse([versionFixture]);
      throw new Error(`Unexpected fixture request: ${url.pathname}`);
    });
    const catalog = new ModrinthCatalog({ apiBaseUrl: 'https://fixture.invalid/v2', fetch: fetchMock });

    const results = await catalog.search('  fixture mod  ', specification, { limit: 7, sort: 'downloads' });

    expect(results).toHaveLength(1);
    expect(results[0].project).toMatchObject({
      projectId: 'a1b2c3d4',
      slug: 'fixture-mod',
      downloads: 12345,
      modifiedAt: '2026-09-01T12:00:00Z',
    });
    expect(results[0].version).toMatchObject({
      projectId: 'a1b2c3d4',
      versionId: 'v1234567',
      versionNumber: '1.2.3',
      releaseType: 'release',
      side: { client: 'required', server: 'optional' },
      file: {
        filename: 'fixture-mod.jar',
        url: 'https://cdn.modrinth.com/data/a1b2c3d4/versions/v1234567/fixture-mod.jar',
        size: 4096,
      },
    });
    expect(results[0].version.file.hashes).toEqual({
      sha1: '0123456789abcdef0123456789abcdef01234567',
      sha512: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    expect(results[0].version.dependencies).toEqual([
      { versionId: 'required1', projectId: 'required-project', type: 'required', fileName: null },
      { versionId: null, projectId: 'optional-project', type: 'optional', fileName: null },
      { versionId: null, projectId: 'incompatible-project', type: 'incompatible', fileName: null },
      { versionId: null, projectId: null, type: 'embedded', fileName: 'embedded-lib.jar' },
    ]);

    const searchUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(searchUrl.searchParams.get('query')).toBe('fixture mod');
    expect(searchUrl.searchParams.get('limit')).toBe('7');
    expect(searchUrl.searchParams.get('index')).toBe('downloads');
    expect(JSON.parse(searchUrl.searchParams.get('facets') ?? 'null')).toEqual([
      ['project_type:mod'],
      ['versions:1.20.1'],
      ['categories:fabric'],
    ]);
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      Accept: 'application/json',
      'User-Agent': 'PackCrafter/1.0.0',
    });
  });

  it('resolves exact version dependencies and rejects versions outside the supported profile', async () => {
    const otherProfile = {
      ...versionFixture,
      game_versions: ['1.19.2'],
    };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/v2/version/v1234567') return jsonResponse(versionFixture);
      if (url.pathname === '/v2/project/a1b2c3d4') return jsonResponse(projectFixture);
      if (url.pathname === '/v2/search') return jsonResponse(searchFixture);
      if (url.pathname === '/v2/project/a1b2c3d4/version') return jsonResponse([otherProfile]);
      throw new Error(`Unexpected fixture request: ${url.pathname}`);
    });
    const catalog = new ModrinthCatalog({ apiBaseUrl: 'https://fixture.invalid/v2', fetch: fetchMock });

    const resolved = await catalog.resolveDependency({
      projectId: 'a1b2c3d4',
      versionId: 'v1234567',
      type: 'required',
    }, specification);
    const filtered = await catalog.search('fixture mod', specification);

    expect(resolved?.version.versionId).toBe('v1234567');
    expect(filtered).toEqual([]);
  });

  it('applies profile filters and resolves version-only dependency edges', async () => {
    const exactVersion = { ...versionFixture, dependencies: [] };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/v2/version/v1234567') return jsonResponse(exactVersion);
      if (url.pathname === '/v2/project/a1b2c3d4') return jsonResponse(projectFixture);
      if (url.pathname === '/v2/search') return jsonResponse(searchFixture);
      if (url.pathname === '/v2/project/a1b2c3d4/version') return jsonResponse([versionFixture]);
      throw new Error(`Unexpected fixture request: ${url.pathname}`);
    });
    const catalog = new ModrinthCatalog({ apiBaseUrl: 'https://fixture.invalid/v2', fetch: fetchMock });

    await catalog.search('fixture mod', specification);
    await catalog.resolveDependency({ projectId: null, versionId: 'v1234567', type: 'required' }, specification);

    const versionsUrl = new URL(String(fetchMock.mock.calls[1][0]));
    expect(JSON.parse(versionsUrl.searchParams.get('loaders') ?? 'null')).toEqual(['fabric']);
    expect(JSON.parse(versionsUrl.searchParams.get('game_versions') ?? 'null')).toEqual(['1.20.1']);
    expect(String(fetchMock.mock.calls[2][0])).toContain('/version/v1234567');
  });

  it('rejects -dev.jar primary files and falls back to non-dev JAR when available', async () => {
    const devOnlyVersion = {
      ...versionFixture,
      id: 'v-dev-only',
      files: [{ ...versionFixture.files[0], filename: 'broken-mod-1.0.0-dev.jar', primary: true }],
    };
    const mixedVersion = {
      ...versionFixture,
      id: 'v-mixed',
      files: [
        { ...versionFixture.files[0], filename: 'good-mod-1.0.0-dev.jar', primary: true },
        { ...versionFixture.files[0], filename: 'good-mod-1.0.0.jar', primary: false },
      ],
    };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/v2/project/fixture-mod') return jsonResponse(projectFixture);
      if (url.pathname === '/v2/project/a1b2c3d4/version') return jsonResponse([devOnlyVersion, mixedVersion]);
      throw new Error(`Unexpected fixture request: ${url.pathname}`);
    });
    const catalog = new ModrinthCatalog({ apiBaseUrl: 'https://fixture.invalid/v2', fetch: fetchMock });
    const result = await catalog.projectVersions('fixture-mod', specification);
    expect(result).toHaveLength(1);
    expect(result[0].version.versionId).toBe('v-mixed');
    expect(result[0].version.file.filename).toBe('good-mod-1.0.0.jar');
  });

  it('returns null instead of throwing when a required dependency project returns HTTP 404', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('Not Found', { status: 404 }));
    const catalog = new ModrinthCatalog({ apiBaseUrl: 'https://fixture.invalid/v2', fetch: fetchMock });
    await expect(catalog.resolveDependency({ projectId: 'deleted1', versionId: null, type: 'required' }, specification))
      .resolves.toBeNull();
  });

  it('rejects invalid search limits before making a request', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const catalog = new ModrinthCatalog({ fetch: fetchMock });

    await expect(catalog.search('fixture mod', specification, { limit: 101 }))
      .rejects.toBeInstanceOf(ModrinthCatalogError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
