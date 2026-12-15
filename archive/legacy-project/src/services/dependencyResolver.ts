/**
 * DependencyResolverV2
 *
 * Robust, recursive dependency resolver with:
 * - BFS-based transitive closure
 * - Cycle detection and handling
 * - Proper version selection rules
 * - Post-resolution validation with repair
 * - Caching layer for API calls
 * - Comprehensive reporting
 */

import {
  ModLoader,
  ModrinthVersion,
  ModrinthProject,
  ModrinthDependency,
  ResolvedMod,
} from '../types';
import {
  getProject,
  getVersionsFiltered,
  getVersion,
  getMultipleProjects,
  getMultipleVersions,
} from './modrinthClient';
import { knownConflicts, libraryMods } from '../config/pipeline';
import { getDenylist, getRequiredDepRules, RequiredDepSpec } from '../config/quality';

// ============================================================================
// Types
// ============================================================================

export interface DependencyPolicy {
  includeOptional: boolean;
  includeRecommended: boolean;
  includeSuggested: boolean;
  maxOptionalDepsTotal: number;
  maxOptionalDepsPerMod: number;
  preferLibraries: boolean;
  allowBetaVersions: boolean;
  allowAlphaVersions: boolean;
}

export const defaultDependencyPolicy: DependencyPolicy = {
  includeOptional: false,        // Optional deps cause excessive API calls; safe mode turns them off
  includeRecommended: false,
  includeSuggested: false,
  maxOptionalDepsTotal: 20,      // Hard cap to prevent runaway dependency tree fetching
  maxOptionalDepsPerMod: 3,      // At most 3 optional deps pulled per mod
  preferLibraries: true,
  allowBetaVersions: true,
  allowAlphaVersions: false,     // Alpha versions are unstable; skip them
};

export interface ResolvedVersion {
  projectId: string;
  versionId: string;
  version: ModrinthVersion;
  project: ModrinthProject;
  dependencyType: 'primary' | 'required' | 'optional' | 'recommended';
  pulledBy: string | null; // projectId of the mod that pulled this as a dep
  depth: number; // How deep in the dependency tree
}

export interface DependencyEdge {
  parentProjectId: string;
  parentVersionId: string;
  parentSlug: string;
  depProjectId: string;
  depType: ModrinthDependency['dependency_type'];
  resolved: boolean;
  failureReason?: string;
}

export interface ConflictRule {
  projectA: string;
  projectB: string;
  reason: string;
}

export interface ResolutionFailure {
  projectId: string;
  slug?: string;
  requiredBy: string;
  reason: string;
  attemptedRepair: boolean;
}

export interface PrunedMod {
  projectId: string;
  slug: string;
  reason: string;
  missingDeps: string[];
}

export interface DependencyReport {
  resolvedMods: Array<{
    projectId: string;
    slug: string;
    versionId: string;
    versionNumber: string;
    dependencyType: string;
    pulledBy: string | null;
    depth: number;
  }>;
  edges: DependencyEdge[];
  conflicts: ConflictRule[];
  failures: ResolutionFailure[];
  prunedMods: PrunedMod[];
  stats: {
    primaryMods: number;
    requiredDeps: number;
    optionalDeps: number;
    totalResolved: number;
    conflictsDetected: number;
    failedResolutions: number;
    repairAttempts: number;
    repairSuccesses: number;
    prunedMods: number;
    cacheHits: number;
    apiCalls: number;
  };
  validationPassed: boolean;
  validationErrors: string[];
}

export interface ResolverResult {
  mods: ResolvedMod[];
  report: DependencyReport;
  success: boolean;
}

// ============================================================================
// Caching Layer
// ============================================================================

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const DENYLIST = getDenylist();

function normalizeSlug(value: string): string {
  return value.trim().toLowerCase().replace(/_/g, '-');
}

// Baseline mod slugs (always included, check for conflicts with these)
const BASELINE_MODS = [
  'sodium', 'lithium', 'ferrite-core', 'indium', 'iris', 'modmenu',
  'jei', 'xaeros-minimap', 'embeddium', 'oculus', 'rubidium'
];

class ApiCache {
  private projectCache = new Map<string, CacheEntry<ModrinthProject>>();
  private versionCache = new Map<string, CacheEntry<ModrinthVersion>>();
  private compatibleVersionCache = new Map<string, CacheEntry<ModrinthVersion | null>>();

  public stats = { hits: 0, misses: 0 };

  private isValid<T>(entry: CacheEntry<T> | undefined): entry is CacheEntry<T> {
    return entry !== undefined && Date.now() - entry.fetchedAt < CACHE_TTL_MS;
  }

  async getProject(projectId: string): Promise<ModrinthProject> {
    const cached = this.projectCache.get(projectId);
    if (this.isValid(cached)) {
      this.stats.hits++;
      return cached.data;
    }
    this.stats.misses++;
    const data = await getProject(projectId);
    this.projectCache.set(projectId, { data, fetchedAt: Date.now() });
    return data;
  }

  async getVersion(versionId: string): Promise<ModrinthVersion> {
    const cached = this.versionCache.get(versionId);
    if (this.isValid(cached)) {
      this.stats.hits++;
      return cached.data;
    }
    this.stats.misses++;
    const data = await getVersion(versionId);
    this.versionCache.set(versionId, { data, fetchedAt: Date.now() });
    return data;
  }

  async getCompatibleVersion(
    projectId: string,
    mcVersion: string,
    loader: ModLoader
  ): Promise<ModrinthVersion | null> {
    const key = `${projectId}:${mcVersion}:${loader}`;
    const cached = this.compatibleVersionCache.get(key);
    if (this.isValid(cached)) {
      this.stats.hits++;
      return cached.data;
    }
    this.stats.misses++;
    // Use server-side filtering — returns only 1-3 compatible versions instead of
    // the full 20-50 version history that the old getVersions() call returned.
    const data = await this.pickBestCompatibleVersion(projectId, mcVersion, loader);
    this.compatibleVersionCache.set(key, { data, fetchedAt: Date.now() });
    return data;
  }

  /**
   * Pick the best compatible version using server-side filtering.
   * Returns 1-3 compatible results instead of fetching the full 20-50 version history.
   * Applies a local compatibility guard as a defensive check against API edge cases.
   */
  private async pickBestCompatibleVersion(
    projectId: string,
    mcVersion: string,
    loader: ModLoader
  ): Promise<ModrinthVersion | null> {
    // getVersionsFiltered fetches only versions matching mcVersion + loader server-side.
    // This is 10-50x cheaper than getVersions() which returns the full version history.
    const versions = await getVersionsFiltered(projectId, mcVersion, loader);

    if (versions.length === 0) return null;

    // Require exact MC version match — Modrinth may return "1.20" versions for "1.20.1"
    // queries, but Fabric Loader enforces strict ranges. Accepting partial matches causes
    // "incompatible mods" launch errors in Prism/MultiMC.
    const compatible = versions.filter((v) => {
      const hasVersion = v.game_versions.includes(mcVersion);
      const hasLoader = v.loaders.map((l) => l.toLowerCase()).includes(loader.toLowerCase());
      return hasVersion && hasLoader;
    });

    if (compatible.length === 0) return null;

    // Score each version for ranking
    const scored = compatible.map((v) => {
      let score = 0;
      const text = v.version_number.toLowerCase() + ' ' + v.name.toLowerCase();

      if (text.includes('alpha')) {
        score -= 200;
      } else if (text.includes('beta') || text.includes('pre') || text.includes('rc') || text.includes('snapshot')) {
        score -= 100;
      } else {
        score += 100;
      }

      if (v.game_versions.includes(mcVersion)) {
        score += 50;
      }

      score += new Date(v.date_published).getTime() / (1000 * 60 * 60 * 24);
      return { version: v, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored[0].version;
  }

  // Pre-warm cache with batch fetches
  async batchFetchProjects(projectIds: string[]): Promise<void> {
    const uncached = projectIds.filter((id) => !this.isValid(this.projectCache.get(id)));
    if (uncached.length === 0) return;

    try {
      const projects = await getMultipleProjects(uncached);
      for (const project of projects) {
        this.projectCache.set(project.id, { data: project, fetchedAt: Date.now() });
      }
    } catch (error) {
      console.warn('[DependencyResolver] Batch project fetch failed, will fetch individually');
    }
  }

  async batchFetchVersions(versionIds: string[]): Promise<void> {
    const uncached = versionIds.filter((id) => !this.isValid(this.versionCache.get(id)));
    if (uncached.length === 0) return;

    try {
      const versions = await getMultipleVersions(uncached);
      for (const version of versions) {
        this.versionCache.set(version.id, { data: version, fetchedAt: Date.now() });
      }
    } catch (error) {
      console.warn('[DependencyResolver] Batch version fetch failed, will fetch individually');
    }
  }
}

// ============================================================================
// Dependency Resolver
// ============================================================================

export class DependencyResolverV2 {
  private readonly mcVersion: string;
  private readonly loader: ModLoader;
  private readonly policy: DependencyPolicy;
  private readonly cache: ApiCache;

  // Resolution state
  private resolvedByProjectId = new Map<string, ResolvedVersion>();
  private visitedVersionIds = new Set<string>();
  private edges: DependencyEdge[] = [];
  private conflicts: ConflictRule[] = [];
  private failures: ResolutionFailure[] = [];
  private prunedMods: PrunedMod[] = [];
  private optionalDepCount = 0;
  private optionalDepsPerMod = new Map<string, number>();

  // Stats
  private repairAttempts = 0;
  private repairSuccesses = 0;
  private forcedDeps: Array<{ parentSlug: string; depSlug: string; minVersion?: string }> = [];

  constructor(
    mcVersion: string,
    loader: ModLoader,
    policy: Partial<DependencyPolicy> = {}
  ) {
    this.mcVersion = mcVersion;
    this.loader = loader;
    this.policy = { ...defaultDependencyPolicy, ...policy };
    this.cache = new ApiCache();
  }

  /**
   * Main entry point: resolve all dependencies for the given initial mods
   */
  async resolve(initialMods: ResolvedMod[]): Promise<ResolverResult> {
    console.log(`[DependencyResolver] Starting resolution for ${initialMods.length} primary mods`);

    // Phase 1: Add primary mods to resolved set
    await this.addPrimaryMods(initialMods);

    // Phase 1.5: Apply forced dependency overrides
    await this.applyForcedDependencies();

    // Phase 2: BFS dependency resolution
    await this.resolveDependencies();

    // Phase 3: Validation with repair
    const validation = await this.validateAndRepair();

    // Phase 4: Prune mods with unsatisfied required deps
    await this.pruneUnsatisfied();

    // Phase 5: Build result
    return this.buildResult(validation);
  }

  /**
   * Add primary mods to the resolved set
   */
  private async addPrimaryMods(mods: ResolvedMod[]): Promise<void> {
    // Pre-warm cache
    const projectIds = mods.map((m) => m.projectId);
    const versionIds = mods.map((m) => m.versionId);
    await Promise.all([
      this.cache.batchFetchProjects(projectIds),
      this.cache.batchFetchVersions(versionIds),
    ]);

    for (const mod of mods) {
      try {
        const project = await this.cache.getProject(mod.projectId);
        const version = await this.cache.getVersion(mod.versionId);

        const resolved: ResolvedVersion = {
          projectId: mod.projectId,
          versionId: mod.versionId,
          version,
          project,
          dependencyType: 'primary',
          pulledBy: null,
          depth: 0,
        };

        this.resolvedByProjectId.set(mod.projectId, resolved);
        this.visitedVersionIds.add(mod.versionId);

        // Check conflicts with already resolved mods
        this.checkConflicts(mod.projectId, project.slug);
      } catch (error) {
        console.error(`[DependencyResolver] Failed to add primary mod ${mod.slug}:`, error);
        this.failures.push({
          projectId: mod.projectId,
          slug: mod.slug,
          requiredBy: 'primary',
          reason: `Failed to fetch: ${error instanceof Error ? error.message : 'Unknown error'}`,
          attemptedRepair: false,
        });
      }
    }
  }

  /**
   * Apply forced dependency overrides for mods that do not declare deps reliably.
   */
  private async applyForcedDependencies(): Promise<void> {
    const rules = getRequiredDepRules().rules || [];
    if (rules.length === 0) return;

    for (const resolved of this.resolvedByProjectId.values()) {
      if (resolved.dependencyType !== 'primary') continue;

      const rule = rules.find(
        (r) => normalizeSlug(r.mod) === normalizeSlug(resolved.project.slug)
      );
      if (!rule) continue;

      for (const req of rule.requires) {
        await this.resolveForcedDependency(resolved, req);
      }
    }
  }

  private async resolveForcedDependency(
    parent: ResolvedVersion,
    req: RequiredDepSpec
  ): Promise<void> {
    try {
      const depProject = await this.resolveProjectBySlug(req.slug);
      const depProjectId = depProject.id;

      if (this.resolvedByProjectId.has(depProjectId)) {
        return;
      }

      const version = (req.minVersion || req.maxVersionExclusive)
        ? await this.pickBestCompatibleVersionWithRange(
            depProjectId,
            req.minVersion,
            req.maxVersionExclusive
          )
        : await this.cache.getCompatibleVersion(depProjectId, this.mcVersion, this.loader);

      if (!version) {
        this.failures.push({
          projectId: depProjectId,
          slug: depProject.slug,
          requiredBy: parent.project.slug,
          reason: `Forced dependency missing: ${req.slug} ${req.minVersion ? `(min ${req.minVersion})` : ''}`,
          attemptedRepair: false,
        });
        return;
      }

      const resolved: ResolvedVersion = {
        projectId: depProjectId,
        versionId: version.id,
        version,
        project: depProject,
        dependencyType: 'required',
        pulledBy: parent.projectId,
        depth: parent.depth + 1,
      };

      this.resolvedByProjectId.set(depProjectId, resolved);
      this.visitedVersionIds.add(version.id);
      this.forcedDeps.push({
        parentSlug: parent.project.slug,
        depSlug: depProject.slug,
        minVersion: req.minVersion,
      });
    } catch (error) {
      this.failures.push({
        projectId: req.slug,
        slug: req.slug,
        requiredBy: parent.project.slug,
        reason: `Forced dependency fetch failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        attemptedRepair: false,
      });
    }
  }

  private async resolveProjectBySlug(slug: string): Promise<ModrinthProject> {
    const candidates = [
      slug,
      slug.replace(/_/g, '-'),
      slug.replace(/-/g, '_'),
    ];
    const tried = new Set<string>();

    for (const candidate of candidates) {
      const key = candidate.trim();
      if (!key || tried.has(key)) continue;
      tried.add(key);
      try {
        return await this.cache.getProject(key);
      } catch {
        // try next
      }
    }

    // Final attempt: use the original slug
    return await this.cache.getProject(slug);
  }

  private async pickBestCompatibleVersionWithRange(
    projectId: string,
    minVersion?: string,
    maxVersionExclusive?: string
  ): Promise<ModrinthVersion | null> {
    const versions = await getVersionsFiltered(projectId, this.mcVersion, this.loader);
    const compatible = versions.filter((v) => {
      const hasVersion = v.game_versions.includes(this.mcVersion); // Exact match only
      const hasLoader = v.loaders.map((l) => l.toLowerCase()).includes(this.loader.toLowerCase());
      return hasVersion && hasLoader;
    });

    if (compatible.length === 0) return null;

    const filtered = compatible.filter((v) => {
      if (minVersion && this.compareVersionNumbers(v.version_number, minVersion) < 0) {
        return false;
      }
      if (maxVersionExclusive && this.compareVersionNumbers(v.version_number, maxVersionExclusive) >= 0) {
        return false;
      }
      return true;
    });

    const candidates = filtered.length > 0 ? filtered : compatible;

    const scored = candidates.map((v) => {
      let score = 0;
      const versionLower = v.version_number.toLowerCase();
      const nameLower = v.name.toLowerCase();
      const text = versionLower + ' ' + nameLower;

      if (text.includes('alpha')) {
        score -= 200;
      } else if (text.includes('beta') || text.includes('pre') || text.includes('rc') || text.includes('snapshot')) {
        score -= 100;
      } else {
        score += 100;
      }

      if (v.game_versions.includes(this.mcVersion)) {
        score += 50;
      }

      const publishDate = new Date(v.date_published).getTime();
      score += publishDate / (1000 * 60 * 60 * 24);

      return { version: v, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored[0].version;
  }

  /**
   * BFS-based dependency resolution to fixed point
   */
  private async resolveDependencies(): Promise<void> {
    // Queue: [projectId, depth]
    const queue: Array<[string, number]> = [];

    // Initialize queue with all primary mods
    for (const [projectId] of this.resolvedByProjectId) {
      queue.push([projectId, 0]);
    }

    const MAX_DEPTH = 10;
    const MAX_ITERATIONS = 500;
    let iterations = 0;

    while (queue.length > 0 && iterations < MAX_ITERATIONS) {
      iterations++;
      const [currentProjectId, depth] = queue.shift()!;

      if (depth >= MAX_DEPTH) {
        console.warn(`[DependencyResolver] Max depth reached for ${currentProjectId}`);
        continue;
      }

      const resolved = this.resolvedByProjectId.get(currentProjectId);
      if (!resolved) continue;

      try {
        const version = resolved.version;

        for (const dep of version.dependencies) {
          if (!dep.project_id) continue;

          const depType = dep.dependency_type;
          const shouldInclude = this.shouldIncludeDependency(
            dep,
            currentProjectId,
            resolved.project.slug
          );

          // Record edge
          this.edges.push({
            parentProjectId: currentProjectId,
            parentVersionId: resolved.versionId,
            parentSlug: resolved.project.slug,
            depProjectId: dep.project_id,
            depType,
            resolved: false,
          });

          if (!shouldInclude.include) {
            continue;
          }

          // Skip if already resolved
          if (this.resolvedByProjectId.has(dep.project_id)) {
            // Mark edge as resolved
            const edge = this.edges[this.edges.length - 1];
            edge.resolved = true;
            continue;
          }

          // Resolve this dependency
          const depResolved = await this.resolveSingleDependency(
            dep,
            currentProjectId,
            resolved.project.slug,
            depth + 1,
            shouldInclude.type
          );

          if (depResolved) {
            // Mark edge as resolved
            const edge = this.edges[this.edges.length - 1];
            edge.resolved = true;

            // Enqueue for further resolution if this is a required dep or a library
            if (
              shouldInclude.type === 'required' ||
              this.isLibraryMod(depResolved.project.slug)
            ) {
              queue.push([dep.project_id, depth + 1]);
            }
          } else {
            // Mark edge as failed
            const edge = this.edges[this.edges.length - 1];
            edge.failureReason = 'No compatible version found';
          }
        }
      } catch (error) {
        console.error(`[DependencyResolver] Error processing ${currentProjectId}:`, error);
      }
    }

    if (iterations >= MAX_ITERATIONS) {
      console.warn(`[DependencyResolver] Hit max iterations (${MAX_ITERATIONS}), may have missed deps`);
    }

    console.log(`[DependencyResolver] Resolution complete after ${iterations} iterations`);
  }

  /**
   * Determine if a dependency should be included based on policy
   */
  private shouldIncludeDependency(
    dep: ModrinthDependency,
    parentProjectId: string,
    parentSlug: string
  ): { include: boolean; type: 'required' | 'optional' | 'recommended' } {
    const depType = dep.dependency_type;

    // Required deps are always included
    if (depType === 'required') {
      return { include: true, type: 'required' };
    }

    // Incompatible deps are never included
    if (depType === 'incompatible') {
      return { include: false, type: 'required' };
    }

    // Embedded deps are treated as required (bundled within)
    if (depType === 'embedded') {
      return { include: true, type: 'required' };
    }

    // Optional deps based on policy
    if (depType === 'optional') {
      if (!this.policy.includeOptional) {
        return { include: false, type: 'optional' };
      }

      // Check caps
      const modOptionalCount = this.optionalDepsPerMod.get(parentProjectId) || 0;
      if (modOptionalCount >= this.policy.maxOptionalDepsPerMod) {
        return { include: false, type: 'optional' };
      }
      if (this.optionalDepCount >= this.policy.maxOptionalDepsTotal) {
        return { include: false, type: 'optional' };
      }

      return { include: true, type: 'optional' };
    }

    return { include: false, type: 'optional' };
  }

  /**
   * Resolve a single dependency
   */
  private async resolveSingleDependency(
    dep: ModrinthDependency,
    parentProjectId: string,
    parentSlug: string,
    depth: number,
    depType: 'required' | 'optional' | 'recommended'
  ): Promise<ResolvedVersion | null> {
    if (!dep.project_id) return null;

    try {
      // Check for conflicts before fetching
      const existingConflict = this.checkForConflict(dep.project_id);
      if (existingConflict) {
        this.failures.push({
          projectId: dep.project_id,
          requiredBy: parentSlug,
          reason: `Conflicts with already resolved mod: ${existingConflict}`,
          attemptedRepair: false,
        });
        return null;
      }

      // Get project info
      const project = await this.cache.getProject(dep.project_id);

      // Check if mod is denylisted
      const projectSlugLower = project.slug.toLowerCase();
      if (DENYLIST.projects.some((p) => normalizeSlug(p.slug) === normalizeSlug(projectSlugLower))) {
        if (depType === 'required') {
          this.failures.push({
            projectId: dep.project_id,
            slug: project.slug,
            requiredBy: parentSlug,
            reason: `Denylisted mod: ${project.slug}`,
            attemptedRepair: false,
          });
        }
        return null;
      }

      // Check if mod conflicts with any baseline mod
      for (const baselineMod of BASELINE_MODS) {
        const baselineConflicts = knownConflicts[baselineMod];
        if (baselineConflicts?.some(c => c.toLowerCase() === projectSlugLower)) {
          if (depType === 'required') {
            this.failures.push({
              projectId: dep.project_id,
              slug: project.slug,
              requiredBy: parentSlug,
              reason: `Conflicts with baseline mod "${baselineMod}": ${project.slug}`,
              attemptedRepair: false,
            });
          }
          return null;
        }
      }

      // Check if any of this mod's known conflicts match a baseline mod
      const projectConflicts = knownConflicts[projectSlugLower];
      if (projectConflicts) {
        for (const baselineMod of BASELINE_MODS) {
          if (projectConflicts.some(c => c.toLowerCase() === baselineMod.toLowerCase())) {
            if (depType === 'required') {
              this.failures.push({
                projectId: dep.project_id,
                slug: project.slug,
                requiredBy: parentSlug,
                reason: `Known to conflict with baseline mod "${baselineMod}": ${project.slug}`,
                attemptedRepair: false,
              });
            }
            return null;
          }
        }
      }

      // Get compatible version
      const version = await this.cache.getCompatibleVersion(
        dep.project_id,
        this.mcVersion,
        this.loader
      );

      if (!version) {
        if (depType === 'required') {
          this.failures.push({
            projectId: dep.project_id,
            slug: project.slug,
            requiredBy: parentSlug,
            reason: `No compatible version for MC ${this.mcVersion} + ${this.loader}`,
            attemptedRepair: false,
          });
        }
        return null;
      }

      // Denylisted version check
      const denylistedVersion = DENYLIST.versions.some(
        (entry) =>
          entry.project.toLowerCase() === project.slug.toLowerCase() &&
          (
            (entry.version !== undefined &&
              entry.version.toLowerCase() === version.version_number.toLowerCase()) ||
            (entry.versionPrefix !== undefined &&
              version.version_number.toLowerCase().startsWith(entry.versionPrefix.toLowerCase()))
          )
      );
      if (denylistedVersion) {
        if (depType === 'required') {
          this.failures.push({
            projectId: dep.project_id,
            slug: project.slug,
            requiredBy: parentSlug,
            reason: `Denylisted version: ${version.version_number}`,
            attemptedRepair: false,
          });
        }
        return null;
      }

      // Check version stability based on policy
      if (!this.isVersionAcceptable(version)) {
        if (depType === 'required') {
          this.failures.push({
            projectId: dep.project_id,
            slug: project.slug,
            requiredBy: parentSlug,
            reason: 'Only alpha/beta versions available and policy disallows them',
            attemptedRepair: false,
          });
        }
        return null;
      }

      const resolved: ResolvedVersion = {
        projectId: dep.project_id,
        versionId: version.id,
        version,
        project,
        dependencyType: depType,
        pulledBy: parentProjectId,
        depth,
      };

      this.resolvedByProjectId.set(dep.project_id, resolved);
      this.visitedVersionIds.add(version.id);

      // Update optional dep counts
      if (depType === 'optional') {
        this.optionalDepCount++;
        this.optionalDepsPerMod.set(
          parentProjectId,
          (this.optionalDepsPerMod.get(parentProjectId) || 0) + 1
        );
      }

      // Check conflicts
      this.checkConflicts(dep.project_id, project.slug);

      return resolved;
    } catch (error) {
      if (depType === 'required') {
        this.failures.push({
          projectId: dep.project_id,
          requiredBy: parentSlug,
          reason: `Failed to fetch: ${error instanceof Error ? error.message : 'Unknown error'}`,
          attemptedRepair: false,
        });
      }
      return null;
    }
  }

  /**
   * Check if a version is acceptable based on policy
   */
  private isVersionAcceptable(version: ModrinthVersion): boolean {
    const text = (version.version_number + ' ' + version.name).toLowerCase();

    if (text.includes('alpha') && !this.policy.allowAlphaVersions) {
      return false;
    }

    // Note: we allow beta by default since many popular mods use beta versioning
    if (
      (text.includes('beta') || text.includes('pre') || text.includes('rc')) &&
      !this.policy.allowBetaVersions
    ) {
      return false;
    }

    return true;
  }

  /**
   * Check if a project conflicts with already resolved mods
   */
  private checkForConflict(projectId: string): string | null {
    for (const [resolvedId, resolved] of this.resolvedByProjectId) {
      const slug = resolved.project.slug.toLowerCase();
      const conflictList = knownConflicts[slug];
      if (conflictList) {
        // Would need to check the new project's slug, but we don't have it yet
        // This will be handled after we fetch the project
      }
    }
    return null;
  }

  /**
   * Add conflict entries after resolving
   */
  private checkConflicts(newProjectId: string, newSlug: string): void {
    const newSlugLower = newSlug.toLowerCase();

    for (const [resolvedId, resolved] of this.resolvedByProjectId) {
      if (resolvedId === newProjectId) continue;

      const existingSlug = resolved.project.slug.toLowerCase();

      // Check if new mod conflicts with existing
      const newConflicts = knownConflicts[newSlugLower];
      if (newConflicts?.includes(existingSlug)) {
        this.conflicts.push({
          projectA: newSlug,
          projectB: existingSlug,
          reason: `${newSlug} is known to conflict with ${existingSlug}`,
        });
      }

      // Check if existing mod conflicts with new
      const existingConflicts = knownConflicts[existingSlug];
      if (existingConflicts?.includes(newSlugLower)) {
        this.conflicts.push({
          projectA: existingSlug,
          projectB: newSlug,
          reason: `${existingSlug} is known to conflict with ${newSlug}`,
        });
      }
    }
  }

  /**
   * Check if a mod is a library/API
   */
  private isLibraryMod(slug: string): boolean {
    return libraryMods.some((lib) => slug.toLowerCase().includes(lib.toLowerCase()));
  }

  /**
   * Compare version strings using numeric dot segments.
   * Returns 1 if a > b, -1 if a < b, 0 if equal/unknown.
   */
  private compareVersionNumbers(a: string, b: string): number {
    const parse = (value: string) =>
      value
        .split(/[^0-9]+/)
        .filter(Boolean)
        .map((n) => parseInt(n, 10));

    const aParts = parse(a);
    const bParts = parse(b);
    const len = Math.max(aParts.length, bParts.length);

    for (let i = 0; i < len; i++) {
      const av = aParts[i] ?? 0;
      const bv = bParts[i] ?? 0;
      if (av > bv) return 1;
      if (av < bv) return -1;
    }
    return 0;
  }

  /**
   * Post-resolution validation with repair step
   */
  private async validateAndRepair(): Promise<{ passed: boolean; errors: string[] }> {
    console.log('[DependencyResolver] Running post-resolution validation...');

    const errors: string[] = [];
    const missingRequired: Array<{
      projectId: string;
      requiredBy: string;
      requiredBySlug: string;
    }> = [];

    // Check each resolved mod's required dependencies
    for (const [projectId, resolved] of this.resolvedByProjectId) {
      const version = resolved.version;

      for (const dep of version.dependencies) {
        if (dep.dependency_type !== 'required' && dep.dependency_type !== 'embedded') {
          continue;
        }

        if (!dep.project_id) continue;

        if (!this.resolvedByProjectId.has(dep.project_id)) {
          missingRequired.push({
            projectId: dep.project_id,
            requiredBy: projectId,
            requiredBySlug: resolved.project.slug,
          });
        }
      }
    }

    // Attempt repair for missing required deps
    if (missingRequired.length > 0) {
      console.log(
        `[DependencyResolver] Found ${missingRequired.length} missing required deps, attempting repair...`
      );

      for (const missing of missingRequired) {
        this.repairAttempts++;

        try {
          const repaired = await this.resolveSingleDependency(
            {
              project_id: missing.projectId,
              version_id: null,
              file_name: null,
              dependency_type: 'required',
            },
            missing.requiredBy,
            missing.requiredBySlug,
            999, // High depth to indicate repair
            'required'
          );

          if (repaired) {
            this.repairSuccesses++;
            console.log(
              `[DependencyResolver] Repaired: added missing dep ${repaired.project.slug}`
            );

            // Update the failure entry to mark repair attempted
            const failure = this.failures.find((f) => f.projectId === missing.projectId);
            if (failure) {
              failure.attemptedRepair = true;
            }
          }
        } catch (error) {
          errors.push(
            `Failed to repair missing required dep ${missing.projectId} (required by ${missing.requiredBySlug}): ${error}`
          );
        }
      }
    }

    // Re-validate after repair
    for (const [projectId, resolved] of this.resolvedByProjectId) {
      const version = resolved.version;

      for (const dep of version.dependencies) {
        if (dep.dependency_type !== 'required' && dep.dependency_type !== 'embedded') {
          continue;
        }

        if (!dep.project_id) continue;

        if (!this.resolvedByProjectId.has(dep.project_id)) {
          // Still missing after repair
          try {
            const depProject = await this.cache.getProject(dep.project_id);
            errors.push(
              `MISSING REQUIRED DEP: ${depProject.slug} (required by ${resolved.project.slug}) - No compatible version for MC ${this.mcVersion} + ${this.loader}`
            );
          } catch {
            errors.push(
              `MISSING REQUIRED DEP: ${dep.project_id} (required by ${resolved.project.slug}) - Could not fetch project info`
            );
          }
        }
      }
    }

    const passed = errors.length === 0;
    console.log(
      `[DependencyResolver] Validation ${passed ? 'PASSED' : 'FAILED'} with ${errors.length} errors`
    );

    return { passed, errors };
  }

  /**
   * Prune mods that have unsatisfied required dependencies.
   * This recursively removes mods until all remaining mods have their required deps met.
   */
  private async pruneUnsatisfied(): Promise<void> {
    console.log('[DependencyResolver] Pruning mods with unsatisfied required dependencies...');

    let prunedThisPass = true;
    let totalPruned = 0;
    const MAX_PASSES = 20; // Safety limit
    let pass = 0;

    while (prunedThisPass && pass < MAX_PASSES) {
      pass++;
      prunedThisPass = false;

      // Build a set of currently resolved project IDs
      const resolvedIds = new Set(this.resolvedByProjectId.keys());

      // Find mods with unsatisfied required deps
      const toPrune: Array<{ projectId: string; slug: string; missingDeps: string[] }> = [];

      for (const [projectId, resolved] of this.resolvedByProjectId) {
        const version = resolved.version;
        const missingDeps: string[] = [];

        for (const dep of version.dependencies) {
          // Only check required and embedded deps
          if (dep.dependency_type !== 'required' && dep.dependency_type !== 'embedded') {
            continue;
          }

          if (!dep.project_id) continue;

          // Check if this required dep is in our resolved set
          if (!resolvedIds.has(dep.project_id)) {
            // Try to get the dep's name for better reporting
            try {
              const depProject = await this.cache.getProject(dep.project_id);
              missingDeps.push(depProject.slug);
            } catch {
              missingDeps.push(dep.project_id);
            }
          }
        }

        if (missingDeps.length > 0) {
          toPrune.push({ projectId, slug: resolved.project.slug, missingDeps });
        }
      }

      // Prune the identified mods
      for (const { projectId, slug, missingDeps } of toPrune) {
        const resolved = this.resolvedByProjectId.get(projectId);
        if (!resolved) continue;

        // Don't prune primary mods - just report the issue
        if (resolved.dependencyType === 'primary') {
          console.warn(
            `[DependencyResolver] Primary mod "${slug}" has missing required deps: ${missingDeps.join(', ')} - keeping but will be incomplete`
          );
          continue;
        }

        // Remove from resolved set
        this.resolvedByProjectId.delete(projectId);
        prunedThisPass = true;
        totalPruned++;

        const reason = `Missing required dependencies: ${missingDeps.join(', ')}`;
        console.log(`[DependencyResolver] Pruned "${slug}": ${reason}`);

        this.prunedMods.push({
          projectId,
          slug,
          reason,
          missingDeps,
        });
      }
    }

    if (pass >= MAX_PASSES) {
      console.warn(`[DependencyResolver] Hit max prune passes (${MAX_PASSES}), may have unresolved deps`);
    }

    console.log(`[DependencyResolver] Pruning complete: removed ${totalPruned} mods in ${pass} passes`);
  }

  /**
   * Build the final result
   */
  private buildResult(validation: { passed: boolean; errors: string[] }): ResolverResult {
    const mods: ResolvedMod[] = [];

    for (const [projectId, resolved] of this.resolvedByProjectId) {
      const primaryFile = resolved.version.files.find((f) => f.primary) || resolved.version.files[0];

      if (!primaryFile) {
        console.warn(`[DependencyResolver] No file for ${resolved.project.slug}, skipping`);
        continue;
      }

      mods.push({
        projectId,
        versionId: resolved.versionId,
        slug: resolved.project.slug,
        title: resolved.project.title,
        file: {
          url: primaryFile.url,
          filename: primaryFile.filename,
          sha512: primaryFile.hashes.sha512,
          size: primaryFile.size,
        },
        slot: resolved.dependencyType === 'primary' ? 'primary' : 'dependency',
        isBaseline: false,
        isDependency: resolved.dependencyType !== 'primary',
      });
    }

    // Count stats
    const primaryMods = Array.from(this.resolvedByProjectId.values()).filter(
      (r) => r.dependencyType === 'primary'
    ).length;
    const requiredDeps = Array.from(this.resolvedByProjectId.values()).filter(
      (r) => r.dependencyType === 'required'
    ).length;
    const optionalDeps = Array.from(this.resolvedByProjectId.values()).filter(
      (r) => r.dependencyType === 'optional' || r.dependencyType === 'recommended'
    ).length;

    const report: DependencyReport = {
      resolvedMods: Array.from(this.resolvedByProjectId.values()).map((r) => ({
        projectId: r.projectId,
        slug: r.project.slug,
        versionId: r.versionId,
        versionNumber: r.version.version_number,
        dependencyType: r.dependencyType,
        pulledBy: r.pulledBy,
        depth: r.depth,
      })),
      edges: this.edges,
      conflicts: this.conflicts,
      failures: this.failures,
      prunedMods: this.prunedMods,
      stats: {
        primaryMods,
        requiredDeps,
        optionalDeps,
        totalResolved: this.resolvedByProjectId.size,
        conflictsDetected: this.conflicts.length,
        failedResolutions: this.failures.length,
        repairAttempts: this.repairAttempts,
        repairSuccesses: this.repairSuccesses,
        prunedMods: this.prunedMods.length,
        cacheHits: this.cache.stats.hits,
        apiCalls: this.cache.stats.misses,
      },
      validationPassed: validation.passed,
      validationErrors: validation.errors,
    };

    console.log(`[DependencyResolver] Final result: ${mods.length} mods resolved`);
    console.log(`[DependencyResolver] Stats: ${primaryMods} primary, ${requiredDeps} required deps, ${optionalDeps} optional deps`);
    console.log(`[DependencyResolver] Cache: ${this.cache.stats.hits} hits, ${this.cache.stats.misses} misses`);

    return {
      mods,
      report,
      success: validation.passed || validation.errors.length === 0,
    };
  }
}

/**
 * Convenience function to resolve dependencies
 */
export async function resolveDependencies(
  initialMods: ResolvedMod[],
  mcVersion: string,
  loader: ModLoader,
  policy?: Partial<DependencyPolicy>
): Promise<ResolverResult> {
  const resolver = new DependencyResolverV2(mcVersion, loader, policy);
  return resolver.resolve(initialMods);
}
