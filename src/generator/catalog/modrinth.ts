import type { GenerationSpecification } from '../contract';
import type {
  EnvironmentSupport,
  SelectedModrinthVersion,
  VersionDependency,
} from '../validation/types';

const API_BASE_URL = 'https://api.modrinth.com/v2';
const USER_AGENT = 'PackCrafter/1.0.0';

export interface ModrinthProjectMetadata {
  readonly projectId: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly categories: readonly string[];
  readonly downloads: number;
  readonly modifiedAt: string;
}

export interface ModrinthCatalogCandidate {
  readonly project: ModrinthProjectMetadata;
  readonly version: SelectedModrinthVersion;
}

export interface ModrinthCatalogOptions {
  readonly apiBaseUrl?: string;
  readonly userAgent?: string;
  readonly fetch?: typeof fetch;
}

export interface SearchCatalogOptions {
  readonly limit?: number;
  readonly sort?: 'relevance' | 'downloads' | 'follows' | 'newest' | 'updated';
}

interface ProjectRecord {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly categories: readonly string[];
  readonly downloads: number;
  readonly modifiedAt: string;
  readonly clientSide?: unknown;
  readonly serverSide?: unknown;
}

export class ModrinthCatalogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModrinthCatalogError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  if (typeof value !== 'string' || value.length === 0) {
    throw new ModrinthCatalogError(`Modrinth response has an invalid ${field} field.`);
  }
  return value;
}

function requiredStringArray(record: Record<string, unknown>, field: string): string[] {
  const value = record[field];
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new ModrinthCatalogError(`Modrinth response has an invalid ${field} field.`);
  }
  return value;
}

function requiredNumber(record: Record<string, unknown>, field: string): number {
  const value = record[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ModrinthCatalogError(`Modrinth response has an invalid ${field} field.`);
  }
  return value;
}

function parseProject(value: unknown): ProjectRecord {
  if (!isRecord(value)) {
    throw new ModrinthCatalogError('Modrinth returned an invalid project record.');
  }
  const id = typeof value.project_id === 'string' ? value.project_id : requiredString(value, 'id');
  const modifiedAt = typeof value.date_modified === 'string'
    ? value.date_modified
    : requiredString(value, 'updated');
  return {
    id,
    slug: requiredString(value, 'slug'),
    title: requiredString(value, 'title'),
    description: requiredString(value, 'description'),
    categories: requiredStringArray(value, 'categories'),
    downloads: requiredNumber(value, 'downloads'),
    modifiedAt,
    clientSide: value.client_side,
    serverSide: value.server_side,
  };
}

function parseDependency(value: unknown): VersionDependency {
  if (!isRecord(value)) {
    throw new ModrinthCatalogError('Modrinth returned an invalid dependency record.');
  }
  const type = value.dependency_type;
  if (type !== 'required' && type !== 'optional' && type !== 'incompatible' && type !== 'embedded') {
    throw new ModrinthCatalogError('Modrinth returned an unsupported dependency type.');
  }
  return Object.freeze({
    projectId: typeof value.project_id === 'string' ? value.project_id : null,
    versionId: typeof value.version_id === 'string' ? value.version_id : null,
    type,
    fileName: typeof value.file_name === 'string' ? value.file_name : null,
  });
}

function mapEnvironment(environment: unknown): Readonly<{
  client: EnvironmentSupport;
  server: EnvironmentSupport;
}> {
  if (isRecord(environment)) {
    const support = (value: unknown): EnvironmentSupport =>
      value === 'required' || value === 'unsupported' || value === 'optional' ? value : 'optional';
    return Object.freeze({
      client: support(environment.client),
      server: support(environment.server),
    });
  }
  switch (environment) {
    case 'client_only':
    case 'singleplayer_only':
      return Object.freeze({ client: 'required', server: 'unsupported' });
    case 'client_only_server_optional':
      return Object.freeze({ client: 'required', server: 'optional' });
    case 'server_only':
    case 'dedicated_server_only':
      return Object.freeze({ client: 'unsupported', server: 'required' });
    case 'server_only_client_optional':
      return Object.freeze({ client: 'optional', server: 'required' });
    case 'client_and_server':
    case 'client_or_server':
    case 'client_or_server_prefers_both':
    default:
      return Object.freeze({ client: 'optional', server: 'optional' });
  }
}

function parseCandidate(
  project: ProjectRecord,
  value: unknown,
  specification: GenerationSpecification,
): ModrinthCatalogCandidate | null {
  if (!isRecord(value) || !Array.isArray(value.dependencies) || !Array.isArray(value.files)) {
    throw new ModrinthCatalogError(`Modrinth returned an invalid version for ${project.slug}.`);
  }

  const gameVersions = requiredStringArray(value, 'game_versions');
  const loaders = requiredStringArray(value, 'loaders');
  if (
    requiredString(value, 'project_id') !== project.id
    || (typeof value.status === 'string' && value.status !== 'listed')
    || !gameVersions.includes(specification.platform.minecraftVersion)
    || !loaders.includes(specification.platform.loader)
  ) {
    return null;
  }

  const versionType = value.version_type;
  if (versionType !== 'release' && versionType !== 'beta' && versionType !== 'alpha') {
    throw new ModrinthCatalogError(`Modrinth returned an invalid release type for ${project.slug}.`);
  }

  const files = value.files.map((file) => {
    if (!isRecord(file) || !isRecord(file.hashes)) {
      throw new ModrinthCatalogError(`Modrinth returned an invalid file for ${project.slug}.`);
    }
    return file;
  });
  const nonDevJar = (candidate: Record<string, unknown>): boolean => typeof candidate.filename === 'string'
    && candidate.filename.toLowerCase().endsWith('.jar')
    && !/(?:^|[-_.])(dev|sources|javadoc)\.jar$/i.test(candidate.filename);
  const nonDevJars = files.filter(nonDevJar);
  const file = nonDevJars.find((candidate) => candidate.primary === true)
    ?? (nonDevJars.length === 1 ? nonDevJars[0] : undefined);
  if (!file || !isRecord(file.hashes)) return null;

  const url = requiredString(file, 'url');
  const filename = requiredString(file, 'filename');
  const size = requiredNumber(file, 'size');
  const sha1 = file.hashes.sha1;
  const sha512 = file.hashes.sha512;
  if (
    !url.startsWith('https://')
    || !filename.toLowerCase().endsWith('.jar')
    || !Number.isInteger(size)
    || size <= 0
    || typeof sha1 !== 'string'
    || typeof sha512 !== 'string'
  ) {
    return null;
  }

  const environment = mapEnvironment(value.environment ?? { client: project.clientSide, server: project.serverSide });
  const version: SelectedModrinthVersion = Object.freeze({
    source: 'modrinth',
    projectId: project.id,
    slug: project.slug,
    versionId: requiredString(value, 'id'),
    versionNumber: requiredString(value, 'version_number'),
    releaseType: versionType,
    gameVersions: Object.freeze(gameVersions),
    loaders: Object.freeze(loaders),
    side: environment,
    dependencies: Object.freeze(value.dependencies.map(parseDependency)),
    file: Object.freeze({
      filename,
      url,
      size,
      hashes: Object.freeze({ sha1, sha512 }),
    }),
  });

  return Object.freeze({
    project: Object.freeze({
      projectId: project.id,
      slug: project.slug,
      title: project.title,
      description: project.description,
      categories: Object.freeze([...project.categories]),
      downloads: project.downloads,
      modifiedAt: project.modifiedAt,
    }),
    version,
  });
}

async function mapWithConcurrency<T, U>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T) => Promise<U>,
): Promise<U[]> {
  const result = new Array<U>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      result[index] = await mapper(items[index]);
    }
  });
  await Promise.all(workers);
  return result;
}

/** Fetches exact Modrinth versions/files while preserving every dependency edge. */
export class ModrinthCatalog {
  private readonly baseUrl: string;
  private readonly userAgent: string;
  private readonly fetcher: typeof fetch;
  private readonly requests = new Map<string, Promise<unknown>>();
  private activeRequests = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(options: ModrinthCatalogOptions = {}) {
    this.baseUrl = (options.apiBaseUrl ?? API_BASE_URL).replace(/\/$/, '');
    this.userAgent = options.userAgent ?? USER_AGENT;
    this.fetcher = options.fetch ?? fetch;
  }

  /** Fetch all compatible files for an exact project slug, without a search ranking. */
  async projectVersions(slug: string, specification: GenerationSpecification): Promise<readonly ModrinthCatalogCandidate[]> {
    const project = parseProject(await this.getJson(new URL(`${this.baseUrl}/project/${encodeURIComponent(slug)}`)));
    const url = new URL(`${this.baseUrl}/project/${encodeURIComponent(project.id)}/version`);
    url.searchParams.set('loaders', JSON.stringify([specification.platform.loader]));
    url.searchParams.set('game_versions', JSON.stringify([specification.platform.minecraftVersion]));
    url.searchParams.set('include_changelog', 'false');
    const response = await this.getJson(url);
    if (!Array.isArray(response)) throw new ModrinthCatalogError(`Modrinth returned an invalid version list for ${slug}.`);
    return response.map((value) => parseCandidate(project, value, specification))
      .filter((candidate): candidate is ModrinthCatalogCandidate => candidate !== null);
  }

  async search(
    query: string,
    specification: GenerationSpecification,
    options: SearchCatalogOptions = {},
  ): Promise<readonly ModrinthCatalogCandidate[]> {
    const normalizedQuery = query.trim();
    if (normalizedQuery.length < 2) {
      throw new ModrinthCatalogError('Search query must contain at least two characters.');
    }
    const limit = options.limit ?? 40;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new ModrinthCatalogError('Search limit must be between 1 and 100.');
    }

    const url = new URL(`${this.baseUrl}/search`);
    url.searchParams.set('query', normalizedQuery);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('index', options.sort ?? 'relevance');
    url.searchParams.set('facets', JSON.stringify([
      ['project_type:mod'],
      [`versions:${specification.platform.minecraftVersion}`],
      [`categories:${specification.platform.loader}`],
    ]));
    const search = await this.getJson(url);
    if (!isRecord(search) || !Array.isArray(search.hits)) {
      throw new ModrinthCatalogError('Modrinth search response did not contain project hits.');
    }

    const projects = search.hits.map(parseProject);
    const candidates = await mapWithConcurrency(projects, 5, async (project) => {
      const versionsUrl = new URL(`${this.baseUrl}/project/${encodeURIComponent(project.id)}/version`);
      versionsUrl.searchParams.set('loaders', JSON.stringify([specification.platform.loader]));
      versionsUrl.searchParams.set('game_versions', JSON.stringify([specification.platform.minecraftVersion]));
      versionsUrl.searchParams.set('include_changelog', 'false');
      let rawVersions: unknown;
      try {
        rawVersions = await this.getJson(versionsUrl);
      } catch (error) {
        if (error instanceof ModrinthCatalogError && error.message.includes('HTTP 404')) return [];
        throw error;
      }
      if (!Array.isArray(rawVersions)) {
        throw new ModrinthCatalogError(`Modrinth returned an invalid version list for ${project.slug}.`);
      }
      return rawVersions
        .map((version) => parseCandidate(project, version, specification))
        .filter((candidate): candidate is ModrinthCatalogCandidate => candidate !== null);
    });

    return Object.freeze(candidates.flat());
  }

  /** Fetch an exact dependency version, or the best listed compatible version for a project edge. */
  async resolveDependency(
    dependency: VersionDependency,
    specification: GenerationSpecification,
  ): Promise<ModrinthCatalogCandidate | null> {
    if (!dependency.versionId && !dependency.projectId) return null;
    let rawVersions: unknown[];
    try {
      if (dependency.versionId) {
        const rawVersion = await this.getJson(
          new URL(`${this.baseUrl}/version/${encodeURIComponent(dependency.versionId)}`),
        );
        rawVersions = [rawVersion];
      } else {
        const url = new URL(`${this.baseUrl}/project/${encodeURIComponent(dependency.projectId!)}/version`);
        url.searchParams.set('loaders', JSON.stringify([specification.platform.loader]));
        url.searchParams.set('game_versions', JSON.stringify([specification.platform.minecraftVersion]));
        url.searchParams.set('include_changelog', 'false');
        const response = await this.getJson(url);
        if (!Array.isArray(response)) {
          throw new ModrinthCatalogError(`Modrinth returned an invalid dependency version list for ${dependency.projectId}.`);
        }
        rawVersions = response;
      }
    } catch (error) {
      // A required dependency may point to a deleted or unlisted Modrinth project/version.
      if (error instanceof ModrinthCatalogError && error.message.includes('HTTP 404')) return null;
      throw error;
    }

    const matchingRawVersions = rawVersions.filter((value) => {
      if (!isRecord(value)) return false;
      return (!dependency.versionId || value.id === dependency.versionId)
        && (!dependency.projectId || value.project_id === dependency.projectId);
    });
    if (matchingRawVersions.length === 0) return null;

    const projectId = dependency.projectId
      ?? (isRecord(matchingRawVersions[0]) && typeof matchingRawVersions[0].project_id === 'string'
        ? matchingRawVersions[0].project_id
        : null);
    if (!projectId) return null;
    let project: ProjectRecord;
    try {
      project = parseProject(await this.getJson(
        new URL(`${this.baseUrl}/project/${encodeURIComponent(projectId)}`),
      ));
    } catch (error) {
      if (error instanceof ModrinthCatalogError && error.message.includes('HTTP 404')) return null;
      throw error;
    }

    const candidates = matchingRawVersions
      .map((version) => parseCandidate(project, version, specification))
      .filter((candidate): candidate is ModrinthCatalogCandidate => candidate !== null)
      .sort((a, b) => {
        const rank = (item: ModrinthCatalogCandidate) => item.version.releaseType === 'release'
          ? 0
          : item.version.releaseType === 'beta' ? 1 : 2;
        // Modrinth returns project versions newest first. Preserve that order
        // within each release channel instead of sorting opaque version IDs.
        return rank(a) - rank(b);
      });
    return candidates[0] ?? null;
  }

  private async getJson(url: URL): Promise<unknown> {
    const key = url.toString();
    const cached = this.requests.get(key);
    if (cached) return cached;
    const request = this.fetchJson(url);
    this.requests.set(key, request);
    try {
      return await request;
    } catch (error) {
      this.requests.delete(key);
      throw error;
    }
  }

  private async fetchJson(url: URL): Promise<unknown> {
    if (this.activeRequests >= 5) await new Promise<void>((resolve) => this.waiting.push(resolve));
    else this.activeRequests += 1;
    try {
      return await this.fetchJsonWithRetry(url);
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.activeRequests -= 1;
    }
  }

  private async fetchJsonWithRetry(url: URL): Promise<unknown> {
    let response: Response;
    for (let attempt = 0; ; attempt += 1) {
    try {
      response = await this.fetcher(url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': this.userAgent },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'network request failed';
      throw new ModrinthCatalogError(`Could not reach Modrinth: ${detail}`);
    }
    if (response.status !== 429 || attempt >= 3) break;
    const retryAfter = response.headers.get('retry-after');
    const seconds = retryAfter === null ? NaN : Number(retryAfter);
    const delay = Number.isFinite(seconds) ? seconds * 1000 : 1000 * (2 ** attempt);
    await new Promise((resolve) => setTimeout(resolve, Math.min(30_000, Math.max(0, delay))));
    }
    if (!response.ok) {
      throw new ModrinthCatalogError(`Modrinth returned HTTP ${response.status} for ${url.pathname}.`);
    }
    try {
      return await response.json() as unknown;
    } catch {
      throw new ModrinthCatalogError(`Modrinth returned invalid JSON for ${url.pathname}.`);
    }
  }
}
