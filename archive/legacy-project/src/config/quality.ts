import allowlistJson from './allowlist.json';
import denylistJson from './denylist.json';
import conflictsJson from './conflicts.json';
import addonBaseJson from './addonBase.json';
import baselinePerformanceJson from './baselinePerformance.json';
import requiredDepsJson from './requiredDeps.json';
import type { BaselineEntry, ModLoader } from '../types';

export interface AllowlistConfig {
  global: string[];
  fabric: string[];
  forge: string[];
}

export interface DenylistEntry {
  slug: string;
  reason: string;
}

export interface DenylistVersionEntry {
  project: string;
  /** Exact version string to block */
  version?: string;
  /** Block any version whose version_number starts with this prefix (e.g. "6." blocks all 6.x) */
  versionPrefix?: string;
  reason: string;
}

export interface DenylistConfig {
  projects: DenylistEntry[];
  versions: DenylistVersionEntry[];
}

export interface ConflictPair {
  a: string;
  b: string;
  reason: string;
}

export interface ConflictsConfig {
  pairs: ConflictPair[];
}

export interface AddonRule {
  addon: string;
  requires: string[];
  reason: string;
}

export interface AddonBaseConfig {
  rules: AddonRule[];
  keywords: string[];
}

export interface BaselinePerformanceConfig {
  fabric: Record<string, BaselineEntry[]>;
  forge: Record<string, BaselineEntry[]>;
}

export interface RequiredDepSpec {
  slug: string;
  minVersion?: string;
  maxVersionExclusive?: string;
}

export interface RequiredDepRule {
  mod: string;
  requires: RequiredDepSpec[];
  reason: string;
}

export interface RequiredDepsConfig {
  rules: RequiredDepRule[];
}

export const allowlistConfig = allowlistJson as AllowlistConfig;
export const denylistConfig = denylistJson as DenylistConfig;
export const conflictsConfig = conflictsJson as ConflictsConfig;
export const addonBaseConfig = addonBaseJson as AddonBaseConfig;
export const baselinePerformanceConfig = baselinePerformanceJson as BaselinePerformanceConfig;
export const requiredDepsConfig = requiredDepsJson as RequiredDepsConfig;

export function buildConflictMap(): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const pair of conflictsConfig.pairs) {
    const a = pair.a.toLowerCase();
    const b = pair.b.toLowerCase();
    if (!map[a]) map[a] = [];
    if (!map[b]) map[b] = [];
    map[a].push(b);
    map[b].push(a);
  }
  return map;
}

export const conflictMap = buildConflictMap();

export function getAllowlistForLoader(loader: ModLoader): string[] {
  const global = allowlistConfig.global || [];
  const loaderSpecific = loader === 'fabric' ? allowlistConfig.fabric : allowlistConfig.forge;
  return Array.from(new Set([...global, ...(loaderSpecific || [])])).map((s) => s.toLowerCase());
}

export function getDenylist(): DenylistConfig {
  return denylistConfig;
}

export function getAddonBaseRules(): AddonBaseConfig {
  return addonBaseConfig;
}

export function getBaselinePerformance(
  mcVersion: string,
  loader: ModLoader
): BaselineEntry[] {
  const config = baselinePerformanceConfig as unknown as Record<string, Record<string, BaselineEntry[]>>;
  const loaderBaseline = config[loader] || {};

  const majorMinor = mcVersion.split('.').slice(0, 2).join('.');
  if (loaderBaseline[mcVersion]) return loaderBaseline[mcVersion];
  if (loaderBaseline[majorMinor]) return loaderBaseline[majorMinor];

  const versions = Object.keys(loaderBaseline).sort().reverse();
  return versions.length > 0 ? loaderBaseline[versions[0]] : [];
}

export function getRequiredDepRules(): RequiredDepsConfig {
  return requiredDepsConfig;
}

/**
 * Returns true if a specific version of a project is blocked by the versions denylist.
 * Matches on `slug` (case-insensitive) and checks both exact `version` and `versionPrefix`.
 */
export function isVersionDenylisted(slug: string, versionNumber: string): boolean {
  const slugLower = slug.toLowerCase();
  return denylistConfig.versions.some((entry) => {
    if (entry.project.toLowerCase() !== slugLower) return false;
    if (entry.version !== undefined && entry.version === versionNumber) return true;
    if (entry.versionPrefix !== undefined && versionNumber.startsWith(entry.versionPrefix)) return true;
    return false;
  });
}
