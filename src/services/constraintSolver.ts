import {
  CatalogDependency,
  CatalogMod,
  DependencyGraph,
  ModLoader,
  SolverState,
} from '../types';
import { CatalogProvider } from './catalogBuilder';
import { ScoredCatalogMod } from './deterministicScoring';
import { findReplacement } from './replacementStrategy';
import { denylistConfig } from '../config/quality';

/**
 * Build a denylist lookup set that includes both the original slug AND a
 * hyphen/underscore-normalised variant so that either the Modrinth slug
 * (hyphenated) or the Fabric mod-id (underscored) will match.
 */
function buildDenySlugSet(): Set<string> {
  const set = new Set<string>();
  for (const entry of denylistConfig.projects) {
    const lower = entry.slug.toLowerCase();
    set.add(lower);
    const alt = lower.includes('_') ? lower.replace(/_/g, '-') : lower.replace(/-/g, '_');
    if (alt !== lower) set.add(alt);
  }
  return set;
}

interface SolverOptions {
  targetCount: number;
  toleranceRatio?: number;
  /** Target Minecraft version — used for all dependency resolution calls */
  mcVersion: string;
  /** Target mod loader — used for all dependency resolution calls */
  loader: ModLoader;
  providersBySource: Partial<Record<'modrinth' | 'curseforge', CatalogProvider>>;
  /** Mods that MUST be included in every pack (e.g. baseline performance mods).
   *  Processed before the greedy loop so their required dependencies are resolved
   *  through the normal constraint pipeline and included in the final selection. */
  forcedMods?: CatalogMod[];
}

export interface SolverResult {
  selected: CatalogMod[];
  state: SolverState;
}

function modKey(source: 'modrinth' | 'curseforge', projectId: string): string {
  return `${source}:${projectId}`;
}

function cloneState(state: SolverState): SolverState {
  return {
    selected: new Map(state.selected),
    rejected: new Set(state.rejected),
    dependencyGraph: {
      nodes: { ...state.dependencyGraph.nodes },
      edges: [...state.dependencyGraph.edges],
    },
    reasons: { ...state.reasons },
  };
}

function createInitialState(): SolverState {
  return {
    selected: new Map(),
    rejected: new Set(),
    dependencyGraph: { nodes: {}, edges: [] },
    reasons: {},
  };
}

function pushReason(state: SolverState, key: string, reason: string): void {
  const existing = state.reasons[key] || [];
  state.reasons[key] = [...existing, reason];
}

async function resolveRequiredDeps(
  mod: CatalogMod,
  modIndex: Map<string, CatalogMod>,
  providersBySource: SolverOptions['providersBySource'],
  mcVersion: string,
  loader: ModLoader,
  visited = new Set<string>()
): Promise<{ ok: true; resolved: CatalogMod[]; edges: DependencyGraph['edges'] } | { ok: false; reason: string }> {
  if (visited.has(mod.id)) {
    return { ok: true, resolved: [], edges: [] };
  }
  visited.add(mod.id);

  const required = mod.dependencies.filter((d) => d.dependencyType === 'required' || d.dependencyType === 'embedded');
  const resolved: CatalogMod[] = [];
  const edges: DependencyGraph['edges'] = [];

  for (const dep of required) {
    const key = modKey(dep.source, dep.projectId);
    let depMod = modIndex.get(key) || null;

    if (!depMod) {
      const provider = providersBySource[dep.source];
      if (!provider) {
        return { ok: false, reason: `No provider available for dependency source ${dep.source}` };
      }
      // Use the target mcVersion/loader, NOT mod.gameVersions[0] — that field can
      // contain multiple versions (e.g. ["1.20", "1.20.1"]) and [0] may not be
      // the target version, causing wrong dependency versions to be resolved.
      depMod = await provider.getProject(dep.projectId, mcVersion, loader);
      if (!depMod) {
        return { ok: false, reason: `Missing dependency ${key}` };
      }
      const depSlug = depMod.slug.toLowerCase();
      // Check both exact slug and underscore↔hyphen variant
      const depSlugAlt = depSlug.includes('_') ? depSlug.replace(/_/g, '-') : depSlug.replace(/-/g, '_');
      if (denylistConfig.projects.some((e) => {
        const s = e.slug.toLowerCase();
        return s === depSlug || s === depSlugAlt;
      })) {
        return { ok: false, reason: `Dependency "${depMod.slug}" is on the denylist` };
      }
      modIndex.set(depMod.id, depMod);
    }

    edges.push({
      from: mod.id,
      to: depMod.id,
      dependencyType: normalizeDependencyType(dep),
    });
    resolved.push(depMod);

    const nested = await resolveRequiredDeps(depMod, modIndex, providersBySource, mcVersion, loader, visited);
    if (!nested.ok) return nested;
    resolved.push(...nested.resolved);
    edges.push(...nested.edges);
  }

  return { ok: true, resolved, edges };
}

function normalizeDependencyType(dep: CatalogDependency): DependencyGraph['edges'][number]['dependencyType'] {
  if (dep.dependencyType === 'required' || dep.dependencyType === 'optional' || dep.dependencyType === 'embedded' || dep.dependencyType === 'incompatible') {
    return dep.dependencyType;
  }
  return 'required';
}

function wouldConflict(state: SolverState, mod: CatalogMod): boolean {
  for (const selected of state.selected.values()) {
    if (selected.slug.toLowerCase() === mod.slug.toLowerCase()) {
      return true;
    }
  }
  return false;
}

async function tryIncludeMod(
  state: SolverState,
  mod: CatalogMod,
  modIndex: Map<string, CatalogMod>,
  options: SolverOptions
): Promise<SolverState | null> {
  if (state.rejected.has(mod.id)) return null;
  if (state.selected.has(mod.id)) return state;
  if (wouldConflict(state, mod)) {
    pushReason(state, mod.id, 'Conflicts with already selected mod (duplicate slug)');
    return null;
  }

  const deps = await resolveRequiredDeps(mod, modIndex, options.providersBySource, options.mcVersion, options.loader);
  if (!deps.ok) {
    pushReason(state, mod.id, deps.reason);
    return null;
  }

  const next = cloneState(state);
  next.selected.set(mod.id, mod);
  next.dependencyGraph.nodes[mod.id] = mod;

  for (const depMod of deps.resolved) {
    next.selected.set(depMod.id, depMod);
    next.dependencyGraph.nodes[depMod.id] = depMod;
  }
  for (const edge of deps.edges) {
    next.dependencyGraph.edges.push(edge);
  }

  return next;
}


export async function solveCatalogSelection(
  ranked: ScoredCatalogMod[],
  options: SolverOptions
): Promise<SolverResult> {
  const tolerance = options.toleranceRatio ?? 0.1;
  const maxTarget = Math.ceil(options.targetCount * (1 + tolerance));

  // Build denylist set once for the entire solve pass.
  // Includes both original slugs and underscore↔hyphen variants.
  const deniedSlugs = buildDenySlugSet();

  // Shared mod lookup — populated with catalog mods upfront so dependency resolution
  // can find known mods without hitting the API. Missing deps are fetched on-demand
  // and cached in this map so they're only ever fetched once.
  const modIndex = new Map<string, CatalogMod>(ranked.map((entry) => [entry.mod.id, entry.mod]));

  // Pre-populate modIndex with forced mods so their deps can be found without extra fetches
  if (options.forcedMods) {
    for (const forced of options.forcedMods) {
      modIndex.set(forced.id, forced);
    }
  }

  let state = createInitialState();

  // Process forced (baseline) mods first so their required dependencies are resolved
  // through the normal constraint pipeline and appear in the final selection.
  if (options.forcedMods) {
    for (const forced of options.forcedMods) {
      if (state.selected.has(forced.id)) continue;
      const next = await tryIncludeMod(state, forced, modIndex, options);
      if (next) {
        state = next;
        console.log(`[Solver] Baseline included: "${forced.slug}"`);
      } else {
        console.warn(`[Solver] Baseline "${forced.slug}" failed dep resolution — omitting`);
      }
    }
  }

  // Greedy selection: take mods in rank order (highest score first), include each
  // if its required dependencies can be satisfied, skip otherwise.
  // This is O(N) vs the prior exponential DFS, and produces near-optimal results
  // because mods are already sorted by relevance score.
  for (const entry of ranked) {
    if (state.selected.size >= maxTarget) break;

    const current = entry.mod;

    // Skip if already selected (pulled in as a dependency of a prior mod)
    if (state.selected.has(current.id)) continue;

    // Skip denylisted mods without attempting resolution
    if (deniedSlugs.has(current.slug.toLowerCase())) {
      state = cloneState(state);
      state.rejected.add(current.id);
      console.log(`[Solver] Skipping denylisted mod: "${current.slug}"`);
      continue;
    }

    const next = await tryIncludeMod(state, current, modIndex, options);
    if (next) {
      state = next;
      continue;
    }

    // Current mod failed — try a replacement with similar tags/categories
    const replacement = findReplacement(
      current,
      ranked,
      state.rejected,
      new Set(state.selected.keys())
    );
    if (replacement && !state.selected.has(replacement.id)) {
      const replaced = await tryIncludeMod(state, replacement, modIndex, options);
      if (replaced) {
        state = replaced;
        continue;
      }
    }

    // Neither the mod nor its replacement could be included — mark rejected
    state = cloneState(state);
    state.rejected.add(current.id);
    console.log(`[Solver] Rejected "${current.slug}": ${(state.reasons[current.id] || []).join('; ')}`);
  }

  return {
    selected: [...state.selected.values()],
    state,
  };
}
