import {
  ModrinthProject,
  ModrinthVersion,
  ModrinthSearchResult,
  ModLoader,
} from '../types';

const MODRINTH_API_BASE = 'https://api.modrinth.com/v2';
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RETRIES = 5;            // More retries — rate limit can take up to 60s to reset
const BASE_DELAY_MS = 1000;
const RATE_LIMIT_BACKOFF_MS = 15_000; // Wait 15s on 429 before first retry
const MIN_REQUEST_INTERVAL_MS = 200; // ~5 req/sec, well under 300/min authenticated limit

// Each concurrent caller atomically reserves the next available slot.
// This prevents the race condition where two simultaneous callers both see
// the same timestamp and both proceed without delay.
let nextSlotTime = 0;

async function throttle(): Promise<void> {
  const now = Date.now();
  const mySlot = nextSlotTime;
  nextSlotTime = Math.max(now, nextSlotTime) + MIN_REQUEST_INTERVAL_MS;
  if (mySlot > now) {
    await sleep(mySlot - now);
  }
}

interface FetchOptions {
  method?: string;
  body?: string;
}

async function fetchWithRetry<T>(
  url: string,
  options: FetchOptions = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'PackCrafterAI/1.0.0 (contact@example.com)',
  };

  if (process.env.MODRINTH_API_KEY) {
    headers['Authorization'] = process.env.MODRINTH_API_KEY;
  }

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    await throttle();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        return (await response.json()) as T;
      }

      if (response.status === 429) {
        // Respect Retry-After header if present, otherwise use progressive backoff
        // starting at 15s so the 60-second rate limit window has time to recover.
        const retryAfter = response.headers.get('retry-after');
        const delay = retryAfter
          ? parseInt(retryAfter, 10) * 1000
          : RATE_LIMIT_BACKOFF_MS * Math.pow(2, attempt);
        console.log(`[Modrinth] Rate limited (429), waiting ${Math.round(delay / 1000)}s before retry ${attempt + 1}/${MAX_RETRIES}...`);
        await sleep(delay);
        continue;
      }

      if (response.status >= 500) {
        const delay = BASE_DELAY_MS * Math.pow(2, attempt);
        console.log(
          `[Modrinth] Server error (${response.status}), retrying in ${delay}ms...`
        );
        await sleep(delay);
        continue;
      }

      // Don't retry 404s - resource doesn't exist
      if (response.status === 404) {
        throw new Error(`Modrinth resource not found: ${url}`);
      }

      throw new Error(
        `Modrinth API error: ${response.status} ${response.statusText}`
      );
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof Error && error.name === 'AbortError') {
        lastError = new Error(`Request timeout after ${REQUEST_TIMEOUT_MS}ms`);
      } else {
        lastError = error as Error;
      }

      if (attempt < MAX_RETRIES - 1) {
        const delay = BASE_DELAY_MS * Math.pow(2, attempt);
        console.log(`[Modrinth] Request failed, retrying in ${delay}ms...`);
        await sleep(delay);
      }
    }
  }

  throw lastError || new Error('Request failed after max retries');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function searchProjects(
  query: string,
  mcVersion: string,
  loader: ModLoader,
  limit = 20,
  offset = 0
): Promise<ModrinthSearchResult> {
  const facets = JSON.stringify([
    [`project_type:mod`],
    [`versions:${mcVersion}`],
    [`categories:${loader}`],
  ]);

  const params = new URLSearchParams({
    query,
    facets,
    limit: String(limit),
    offset: String(offset),
  });

  const url = `${MODRINTH_API_BASE}/search?${params}`;
  return fetchWithRetry<ModrinthSearchResult>(url);
}

export async function getProject(
  projectIdOrSlug: string
): Promise<ModrinthProject> {
  const url = `${MODRINTH_API_BASE}/project/${encodeURIComponent(projectIdOrSlug)}`;
  return fetchWithRetry<ModrinthProject>(url);
}

export async function getVersions(projectId: string): Promise<ModrinthVersion[]> {
  const url = `${MODRINTH_API_BASE}/project/${encodeURIComponent(projectId)}/version`;
  return fetchWithRetry<ModrinthVersion[]>(url);
}

/**
 * Fetch only versions compatible with a specific MC version + loader.
 * Much cheaper than getVersions() — Modrinth filters server-side, returning
 * 1-3 results instead of the full 20-50 version history.
 */
export async function getVersionsFiltered(
  projectId: string,
  mcVersion: string,
  loader: ModLoader
): Promise<ModrinthVersion[]> {
  const params = new URLSearchParams({
    game_versions: JSON.stringify([mcVersion]),
    loaders: JSON.stringify([loader]),
  });
  const url = `${MODRINTH_API_BASE}/project/${encodeURIComponent(projectId)}/version?${params}`;
  return fetchWithRetry<ModrinthVersion[]>(url);
}

export async function getVersion(versionId: string): Promise<ModrinthVersion> {
  const url = `${MODRINTH_API_BASE}/version/${encodeURIComponent(versionId)}`;
  return fetchWithRetry<ModrinthVersion>(url);
}

/**
 * Score a version for ranking. Higher score = better version.
 * Prefers: release > beta > alpha, and newer versions over older.
 */
export function scoreVersion(version: ModrinthVersion, mcVersion: string): number {
  let score = 0;
  const versionLower = version.version_number.toLowerCase();
  const nameLower = version.name.toLowerCase();
  const text = versionLower + ' ' + nameLower;

  // Release type scoring (higher is better)
  if (text.includes('alpha')) {
    score -= 200;
  } else if (text.includes('beta') || text.includes('pre') || text.includes('rc') || text.includes('snapshot')) {
    score -= 100;
  } else {
    score += 100; // Release versions get a bonus
  }

  // Exact MC version match is better than partial
  if (version.game_versions.includes(mcVersion)) {
    score += 50;
  }

  // Recency bonus - newer versions are better
  const publishDate = new Date(version.date_published).getTime();
  score += publishDate / (1000 * 60 * 60 * 24); // Days since epoch as tiebreaker

  return score;
}

export async function getCompatibleVersion(
  projectId: string,
  mcVersion: string,
  loader: ModLoader
): Promise<ModrinthVersion | null> {
  const versions = await getVersions(projectId);

  // Exact MC version match only — partial matching (e.g. "1.20" for "1.20.1") causes
  // Fabric Loader incompatibility errors because mods can declare strict upper bounds.
  const compatible = versions.filter(
    (v) =>
      v.game_versions.includes(mcVersion) &&
      v.loaders.map((l) => l.toLowerCase()).includes(loader)
  );

  if (compatible.length === 0) {
    return null;
  }

  // Score and sort to get the best (latest stable) version
  const scored = compatible.map((v) => ({
    version: v,
    score: scoreVersion(v, mcVersion),
  }));

  scored.sort((a, b) => b.score - a.score);

  return scored[0].version;
}

export async function getMultipleProjects(
  projectIds: string[]
): Promise<ModrinthProject[]> {
  if (projectIds.length === 0) return [];

  // Modrinth batch limit is 50 IDs per call
  const BATCH_SIZE = 50;
  const results: ModrinthProject[] = [];
  for (let i = 0; i < projectIds.length; i += BATCH_SIZE) {
    const chunk = projectIds.slice(i, i + BATCH_SIZE);
    const url = `${MODRINTH_API_BASE}/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`;
    const batch = await fetchWithRetry<ModrinthProject[]>(url);
    results.push(...batch);
  }
  return results;
}

export async function getMultipleVersions(
  versionIds: string[]
): Promise<ModrinthVersion[]> {
  if (versionIds.length === 0) return [];

  // Modrinth batch limit is 50 IDs per call
  const BATCH_SIZE = 50;
  const results: ModrinthVersion[] = [];
  for (let i = 0; i < versionIds.length; i += BATCH_SIZE) {
    const chunk = versionIds.slice(i, i + BATCH_SIZE);
    const url = `${MODRINTH_API_BASE}/versions?ids=${encodeURIComponent(JSON.stringify(chunk))}`;
    const batch = await fetchWithRetry<ModrinthVersion[]>(url);
    results.push(...batch);
  }
  return results;
}

export function deriveSide(
  clientSide: 'required' | 'optional' | 'unsupported',
  serverSide: 'required' | 'optional' | 'unsupported'
): 'client' | 'server' | 'both' {
  const clientNeeded = clientSide !== 'unsupported';
  const serverNeeded = serverSide !== 'unsupported';

  if (clientNeeded && serverNeeded) return 'both';
  if (clientNeeded) return 'client';
  if (serverNeeded) return 'server';
  return 'both'; // Default fallback
}
