import type { GenerationSpecification } from '../contract';
import type { ModrinthCatalog, ModrinthCatalogCandidate } from '../catalog/modrinth';

export interface RepairAction { readonly mod: string; readonly action: 'install' | 'replace' | 'remove'; readonly versionId: string; readonly reason?: string; }

const COMPACT = (value: string): string => value.toLowerCase().replace(/[-_.]/g, '');

function matchesSlugId(candidate: ModrinthCatalogCandidate, id: string): boolean {
  const normalized = id.toLowerCase().replace(/[_ ]/g, '-');
  const slug = candidate.project.slug.toLowerCase();
  return slug === normalized || slug === `${normalized}-api` || COMPACT(slug) === COMPACT(normalized);
}

function findModIndex(
  items: readonly ModrinthCatalogCandidate[],
  modId: string,
  runtimeIds: ReadonlyMap<string, string>,
): number {
  const lower = modId.toLowerCase();
  const byRuntime = items.filter((candidate) => runtimeIds.get(candidate.version.versionId)?.toLowerCase() === lower);
  if (byRuntime.length === 1) return items.indexOf(byRuntime[0]);
  const bySlug = items.filter((candidate) => matchesSlugId(candidate, modId));
  return bySlug.length === 1 ? items.indexOf(bySlug[0]) : -1;
}

function countDependants(items: readonly ModrinthCatalogCandidate[], projectId: string): number {
  let count = 0;
  for (const item of items) {
    if (item.version.projectId === projectId) continue;
    if (item.version.dependencies.some((dep) => dep.type === 'required' && dep.projectId === projectId)) {
      count += 1;
    }
  }
  return count;
}

function suggestedVersion(log: string, id: string): { version: string; minimum: boolean } | undefined {
  for (const line of log.split(/\r?\n/)) {
    const match = line.match(/^\s*- Replace mod '.+?' \(([a-z0-9_.-]+)\).*? with (?:mod '.+?' \([^)]+\), )?version ([0-9]+(?:\.[0-9]+)+)( or later)?[.,]/i);
    if (match && match[1].toLowerCase() === id.toLowerCase()) return { version: match[2], minimum: !!match[3] };
  }
  return undefined;
}

function matchesSuggestedVersion(version: string, suggestion: { version: string; minimum: boolean }, minecraftVersion: string): boolean {
  const withoutGamePrefix = version.startsWith(`${minecraftVersion}-`) ? version.slice(minecraftVersion.length + 1) : version;
  const match = withoutGamePrefix.match(/(?:^|[^0-9])v?([0-9]+(?:\.[0-9]+)+)/i);
  if (!match) return false;
  const actual = match[1].split('.').map(Number);
  const target = suggestion.version.split('.').map(Number);
  for (let index = 0; index < Math.max(actual.length, target.length); index += 1) {
    const difference = (actual[index] ?? 0) - (target[index] ?? 0);
    if (difference) return suggestion.minimum && difference > 0;
  }
  return true;
}

/** Attribute all unambiguous entrypoint-crashing candidates (primary + Suppressed + provided-by mod ID). */
export function crashingEntrypointCandidates(
  log: string,
  selected: readonly ModrinthCatalogCandidate[],
  runtimeIds: ReadonlyMap<string, string> = new Map(),
): ModrinthCatalogCandidate[] {
  const entrypoint = log.indexOf('Could not execute entrypoint stage');
  if (entrypoint < 0) return [];
  const section = log.slice(entrypoint);
  const found: ModrinthCatalogCandidate[] = [];
  const add = (candidate: ModrinthCatalogCandidate | undefined): void => {
    if (candidate && !found.some((existing) => existing.version.projectId === candidate.version.projectId)) {
      found.push(candidate);
    }
  };

  // 1. Primary top-level Caused by block (same conservative 1-JAR check as before).
  const topLevelCause = /^Caused by:/m.exec(section);
  if (topLevelCause) {
    const firstCause = section.slice(topLevelCause.index).split(/\r?\nCaused by:/)[0];
    const filenames = new Set([...firstCause.matchAll(/~\[([^\]\r\n]+\.jar)(?::[^\]]*)?\]/gi)].map((match) => match[1].toLowerCase()));
    const matches = selected.filter((candidate) => filenames.has(candidate.version.file.filename.toLowerCase()));
    if (matches.length === 1) add(matches[0]);
  }

  // 2. Fallback to explicit Fabric `provided by '<modId>'` header (catches UnsupportedClassVersionError with no JAR frame).
  if (found.length === 0) {
    const provided = section.match(/Could not execute entrypoint stage '[^']+' due to errors, provided by '([a-z0-9_.-]+)'/i);
    if (provided) {
      const idx = findModIndex(selected, provided[1], runtimeIds);
      if (idx >= 0) add(selected[idx]);
    }
  }

  // 3. Also gather unambiguous single-JAR culprits from Suppressed: blocks emitted by Fabric's ExceptionUtil.
  const suppressedBlocks = section.split(/\r?\n\tSuppressed:/).slice(1);
  for (const block of suppressedBlocks) {
    const head = block.split(/\r?\n(?:Caused by:|\tCaused by:)/)[0];
    const filenames = new Set([...head.matchAll(/~\[([^\]\r\n]+\.jar)(?::[^\]]*)?\]/gi)].map((match) => match[1].toLowerCase()));
    const matches = selected.filter((candidate) => filenames.has(candidate.version.file.filename.toLowerCase()));
    if (matches.length === 1) add(matches[0]);
  }

  return found;
}

/** Only attribute an entrypoint crash when its first cause names one selected JAR. */
export function crashingEntrypointCandidate(log: string, selected: readonly ModrinthCatalogCandidate[]): ModrinthCatalogCandidate | undefined {
  const entrypoint = log.indexOf('Could not execute entrypoint stage');
  if (entrypoint < 0) return undefined;
  const topLevelCause = /^Caused by:/m.exec(log.slice(entrypoint));
  const cause = topLevelCause ? entrypoint + topLevelCause.index : -1;
  if (cause < 0) return undefined;
  const firstCause = log.slice(cause).split(/\r?\nCaused by:/)[0];
  const filenames = new Set([...firstCause.matchAll(/~\[([^\]\r\n]+\.jar)(?::[^\]]*)?\]/gi)].map((match) => match[1].toLowerCase()));
  const matches = selected.filter((candidate) => filenames.has(candidate.version.file.filename.toLowerCase()));
  return matches.length === 1 ? matches[0] : undefined;
}

/** Use only Fabric's explicit install/replace suggestions, not free-form crash text. */
export function fabricSuggestions(log: string): { action: 'install' | 'replace'; id: string }[] {
  const results: { action: 'install' | 'replace'; id: string }[] = [];
  for (const line of log.split(/\r?\n/)) {
    const install = line.match(/^\s*- Install ([a-z0-9_.-]+)(?:,|\s)/i);
    const replace = line.match(/^\s*- Replace mod '.+?' \(([a-z0-9_.-]+)\)/i);
    const wrongVersion = line.match(/requires version .+? of mod '.+?' \(([a-z0-9_.-]+)\), but only the wrong version/i);
    if (install) results.push({ action: 'install', id: install[1] });
    if (replace) results.push({ action: 'replace', id: replace[1] });
    if (wrongVersion) results.push({ action: 'replace', id: wrongVersion[1] });
  }
  return results.filter((item, index) => results.findIndex((other) => other.id === item.id) === index);
}

/** Extract top-level mod IDs from Fabric's loaded-mods tree that embed a given nested mod ID (e.g. owo-sentinel). */
function parentsEmbeddingMod(log: string, nestedModId: string): string[] {
  const parents = new Set<string>();
  let currentParent: string | undefined;
  const lowerNested = nestedModId.toLowerCase();
  for (const line of log.split(/\r?\n/)) {
    const topLevel = line.match(/^\t- ([a-z0-9_.-]+)\s+/i);
    if (topLevel) {
      currentParent = topLevel[1];
      continue;
    }
    const nested = line.match(/^\t\s+(?:\|--|\\--)\s+([a-z0-9_.-]+)\s+/i);
    if (nested && currentParent && nested[1].toLowerCase() === lowerNested) {
      parents.add(currentParent);
    } else if (line.trim() && !line.startsWith('\t')) {
      currentParent = undefined;
    }
  }
  return [...parents];
}

export function cascadeRemoveDependants(
  next: ModrinthCatalogCandidate[],
  original: readonly ModrinthCatalogCandidate[],
  protectedProjects: ReadonlySet<string>,
  actions: RepairAction[],
): void {
  const removedProjects = new Set(
    original
      .filter((item) => !next.some((other) => other.version.projectId === item.version.projectId))
      .map((item) => item.version.projectId),
  );
  const removedVersions = new Set(
    original
      .filter((item) => removedProjects.has(item.version.projectId))
      .map((item) => item.version.versionId),
  );
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of [...next]) {
      const missing = item.version.dependencies.find(
        (dependency) => dependency.type === 'required' && (
          (dependency.projectId && removedProjects.has(dependency.projectId))
          || (dependency.versionId && removedVersions.has(dependency.versionId))
        ),
      );
      if (!missing || protectedProjects.has(item.version.projectId)) continue;
      next.splice(next.indexOf(item), 1);
      removedProjects.add(item.version.projectId);
      removedVersions.add(item.version.versionId);
      actions.push({ mod: item.project.slug, action: 'remove', versionId: item.version.versionId, reason: 'Required dependency was removed during repair.' });
      changed = true;
    }
  }
}

export async function repairFromFabricLog(
  log: string, selected: readonly ModrinthCatalogCandidate[], catalog: ModrinthCatalog,
  specification: GenerationSpecification, candidates: readonly ModrinthCatalogCandidate[] = [],
  seen: ReadonlySet<string> = new Set(),
  runtimeIds: ReadonlyMap<string, string> = new Map(),
  protectedProjects: ReadonlySet<string> = new Set(),
  crashingProjects: Map<string, number> = new Map(),
): Promise<{ selected: ModrinthCatalogCandidate[]; actions: RepairAction[] }> {
  const next = [...selected];
  const actions: RepairAction[] = [];
  const missingDependencies = new Set<string>();
  const installedBySuggestion = new Map<string, { candidate: ModrinthCatalogCandidate; suggestionId: string }>();

  for (const suggestion of fabricSuggestions(log)) {
    if (['fabricloader', 'minecraft', 'java'].includes(suggestion.id.toLowerCase())) continue;
    const existing = findModIndex(next, suggestion.id, runtimeIds);
    if (suggestion.action === 'replace' && existing < 0) continue;
    if (suggestion.action === 'install' && existing >= 0) {
      // Either a client-only file is absent from the server, or an already-installed mod
      // shares the slug/prefix (e.g. creo-api vs creo) without providing the required mod ID.
      missingDependencies.add(suggestion.id.toLowerCase());
      continue;
    }
    if (suggestion.action === 'install' && next.length >= specification.modCount.acceptedMaximum) {
      missingDependencies.add(suggestion.id.toLowerCase());
      continue;
    }
    const fetched = existing >= 0
      ? await catalog.projectVersions(next[existing].project.slug, specification)
      : await catalog.search(suggestion.id.replace(/_/g, ' '), specification, { limit: 20 });
    const projectId = existing >= 0 ? next[existing].version.projectId : undefined;
    const eligible = fetched.filter((candidate) => projectId ? candidate.version.projectId === projectId : matchesSlugId(candidate, suggestion.id));
    const distinctProjects = new Set(eligible.map((candidate) => candidate.version.projectId));
    if (distinctProjects.size !== 1) {
      if (suggestion.action === 'install') missingDependencies.add(suggestion.id.toLowerCase());
      continue;
    }
    const constraint = suggestedVersion(log, suggestion.id);
    const compatible = constraint ? eligible.filter((item) => matchesSuggestedVersion(item.version.versionNumber, constraint, specification.platform.minecraftVersion)) : eligible;
    const usable = suggestion.action === 'install' ? compatible.filter((item) => item.version.side?.server !== 'unsupported') : compatible;
    const alternatives = usable.filter((item) => {
      if (existing < 0) return true;
      if (item.version.versionId === next[existing].version.versionId) return false;
      const proposed = [...next];
      proposed[existing] = item;
      return !seen.has(proposed.map((entry) => entry.version.versionId).sort().join(','));
    });
    const candidate = alternatives.find((item) => item.version.releaseType === 'release') ?? alternatives[0];
    if (suggestion.action === 'install' && !candidate) missingDependencies.add(suggestion.id.toLowerCase());
    if (!candidate || (existing >= 0 && candidate.version.versionId === next[existing].version.versionId)) continue;
    if (existing >= 0) {
      next[existing] = candidate;
    } else {
      const unmetRequiredDeps = candidate.version.dependencies.filter(
        (dep) => dep.type === 'required' && dep.projectId && !next.some((item) => item.version.projectId === dep.projectId),
      ).length;
      if (next.length + 1 + unmetRequiredDeps > specification.modCount.acceptedMaximum) {
        missingDependencies.add(suggestion.id.toLowerCase());
        continue;
      }
      next.push(candidate);
      installedBySuggestion.set(candidate.version.projectId, { candidate, suggestionId: suggestion.id.toLowerCase() });
    }
    actions.push({ mod: suggestion.id, action: suggestion.action, versionId: candidate.version.versionId });
  }

  const removeModsRequiringMissing = (): void => {
    for (const line of log.split(/\r?\n/)) {
      const missing = line.match(/^\s*- Mod '.+?' \(([a-z0-9_.-]+)\).*?requires .*? of (?:mod '.+?' \()?([a-z0-9_.-]+)\)?, which is missing!/i);
      if (!missing || !missingDependencies.has(missing[2].toLowerCase())) continue;
      const index = findModIndex(next, missing[1], runtimeIds);
      if (index < 0 || protectedProjects.has(next[index].version.projectId)) continue;
      const [source] = next.splice(index, 1);
      actions.push({ mod: source.project.slug, action: 'remove', versionId: source.version.versionId, reason: `Server dependency ${missing[2]} is unavailable.` });
    }
  };
  removeModsRequiringMissing();

  // Remove mods whose runtime Java, Minecraft, or Fabric Loader constraint cannot be met.
  for (const line of log.split(/\r?\n/)) {
    const runtimeMismatch = line.match(/^\s*- Mod '.+?' \(([a-z0-9_.-]+)\) .+? (?:requires .+? of '(?:OpenJDK[^']*|Java[^']*|Minecraft|Fabric Loader)' \((java|minecraft|fabricloader)\)|is incompatible with .+? \((java|minecraft|fabricloader)\))/i);
    if (!runtimeMismatch) continue;
    const modId = runtimeMismatch[1];
    const targetRuntime = (runtimeMismatch[2] ?? runtimeMismatch[3]).toLowerCase();
    const index = findModIndex(next, modId, runtimeIds);
    if (index < 0 || protectedProjects.has(next[index].version.projectId)) continue;
    const [source] = next.splice(index, 1);
    actions.push({ mod: source.project.slug, action: 'remove', versionId: source.version.versionId, reason: `Incompatible ${targetRuntime} requirement.` });
  }

  // Fabric includes the exact JAR path when it recommends removing a mod.
  // Match the filename against the selected files so similarly named projects
  // cannot cause an unrelated mod to be removed.
  for (const line of log.split(/\r?\n/)) {
    const removal = line.match(/^\s*- Remove mod .+? \((?:[^()]*[\\/])([^\\/()]+\.jar)\)\.?$/i);
    if (!removal) continue;
    const matches = next.filter((item) => item.version.file.filename.toLowerCase() === removal[1].toLowerCase());
    if (matches.length !== 1 || protectedProjects.has(matches[0].version.projectId)) continue;
    const candidate = matches[0];
    next.splice(next.indexOf(candidate), 1);
    actions.push({ mod: candidate.project.slug, action: 'remove', versionId: candidate.version.versionId });
  }

  // If version replacement suggestions were exhausted, remove unresolvable conflicting addons.
  if (actions.length === 0) {
    for (const line of log.split(/\r?\n/)) {
      const wrongDep = line.match(/^\s*- Mod '.+?' \(([a-z0-9_.-]+)\) .+? requires version .+? of mod '.+?' \(([a-z0-9_.-]+)\), but only the wrong version is present/i);
      if (wrongDep) {
        const sourceIndex = findModIndex(next, wrongDep[1], runtimeIds);
        if (sourceIndex >= 0 && !protectedProjects.has(next[sourceIndex].version.projectId)) {
          const [removed] = next.splice(sourceIndex, 1);
          actions.push({ mod: removed.project.slug, action: 'remove', versionId: removed.version.versionId, reason: `No compatible version exists for ${wrongDep[2]}.` });
          continue;
        }
      }
      const incompatible = line.match(/^\s*- Mod '.+?' \(([a-z0-9_.-]+)\) .+? is incompatible with .+? of mod '.+?' \(([a-z0-9_.-]+)\), yet a conflicting version is present/i);
      if (incompatible) {
        const firstIdx = findModIndex(next, incompatible[1], runtimeIds);
        const secondIdx = findModIndex(next, incompatible[2], runtimeIds);
        const removable = [secondIdx, firstIdx]
          .filter((idx) => idx >= 0 && !protectedProjects.has(next[idx].version.projectId))
          .map((idx) => ({ candidate: next[idx], dependants: countDependants(next, next[idx].version.projectId) }))
          .sort((a, b) => a.dependants - b.dependants);
        if (removable.length > 0) {
          const victim = removable[0].candidate;
          const victimIdx = next.indexOf(victim);
          if (victimIdx >= 0) {
            next.splice(victimIdx, 1);
            actions.push({ mod: victim.project.slug, action: 'remove', versionId: victim.version.versionId, reason: `Incompatible with ${incompatible[1]}/${incompatible[2]}.` });
          }
        }
      }
    }
  }

  // Runtime crash attribution (Mixin bootstrap, entrypoint(s), Mixin apply, datapack registries, headless GUI).
  if (actions.length === 0) {
    const mixinBootstrapIds = new Set(
      [...log.matchAll(/Error parsing or using Mixin config \S+ for mod ([a-z0-9_.-]+)/gi)].map((match) => match[1].toLowerCase()),
    );
    const mixinBootstrapCandidates = next.filter((item) => mixinBootstrapIds.has(runtimeIds.get(item.version.versionId)?.toLowerCase() ?? ''));
    const mixinIds = new Set(
      [...log.matchAll(/Mixin \[[^\r\n]*? from mod ([a-z0-9_.-]+)\][^\r\n]*? FAILED/gi)].map((match) => match[1].toLowerCase()),
    );
    const mixinCandidates = next.filter((item) => mixinIds.has(runtimeIds.get(item.version.versionId)?.toLowerCase() ?? ''));
    const entrypointFailures = crashingEntrypointCandidates(log, next, runtimeIds);
    // Prioritize explicit Mixin failures over entrypoint frames: when mod B's Mixin breaks
    // class loading inside mod A's entrypoint, mod B is the real culprit (not mod A).
    const failedList: ModrinthCatalogCandidate[] = mixinBootstrapCandidates.length === 1
      ? mixinBootstrapCandidates
      : mixinCandidates.length === 1
        ? mixinCandidates
        : entrypointFailures;

    const javaIncompatible = /compatibility level JAVA_\d+ could not be set|UnsupportedClassVersionError/i.test(log);
    const fingerprint = (items: readonly ModrinthCatalogCandidate[]): string => items.map((item) => item.version.versionId).sort().join(',');
    for (const failed of failedList) {
      const index = next.indexOf(failed);
      if (index < 0) continue;
      const failureCount = (crashingProjects.get(failed.version.projectId) ?? 0) + 1;
      crashingProjects.set(failed.version.projectId, failureCount);
      const alternatives = candidates.filter((item) => item.version.projectId === failed.version.projectId
        && item.version.versionId !== failed.version.versionId);
      const alternative = !javaIncompatible && failureCount < 2 ? alternatives.find((item) => {
        const proposed = [...next];
        proposed[index] = item;
        return !seen.has(fingerprint(proposed));
      }) : undefined;
      if (alternative) {
        next[index] = alternative;
        actions.push({ mod: failed.project.slug, action: 'replace', versionId: alternative.version.versionId });
      } else if (!protectedProjects.has(failed.version.projectId)) {
        next.splice(index, 1);
        actions.push({
          mod: failed.project.slug,
          action: 'remove',
          versionId: failed.version.versionId,
          ...(javaIncompatible ? { reason: 'Compiled for an unsupported Java runtime version.' } : {}),
        });
      }
    }
  }

  // Datapack / registry load errors naming a mod namespace.
  if (actions.length === 0 && /Failed to load datapacks|Failed to load registries due to above errors/i.test(log)) {
    const namespaces = new Set<string>();
    for (const match of log.matchAll(/Unknown registry key in ResourceKey\[[^\]]+\]:\s*([a-z0-9_.-]+):/gi)) {
      const ns = match[1].toLowerCase();
      if (ns !== 'minecraft' && ns !== 'fabric') namespaces.add(ns);
    }
    for (const match of log.matchAll(/Unbound values in registry ResourceKey\[[^\]]+\]:\s*\[([^\]]+)\]/gi)) {
      for (const entry of match[1].matchAll(/([a-z0-9_.-]+):/gi)) {
        const ns = entry[1].toLowerCase();
        if (ns !== 'minecraft' && ns !== 'fabric') namespaces.add(ns);
      }
    }
    for (const ns of namespaces) {
      const index = findModIndex(next, ns, runtimeIds);
      if (index < 0 || protectedProjects.has(next[index].version.projectId)) continue;
      const [removed] = next.splice(index, 1);
      actions.push({ mod: removed.project.slug, action: 'remove', versionId: removed.version.versionId, reason: `Broken datapack or registry reference (${ns}).` });
    }
  }

  // Headless GUI / owo-sentinel pre-launch crash.
  if (actions.length === 0 && (/java\.awt\.HeadlessException/i.test(log) || /owo-sentinel|oωo-sentinel/i.test(log))) {
    const sentinelParents = parentsEmbeddingMod(log, 'owo-sentinel');
    for (const parentId of sentinelParents) {
      const index = findModIndex(next, parentId, runtimeIds);
      if (index < 0 || protectedProjects.has(next[index].version.projectId)) continue;
      const [removed] = next.splice(index, 1);
      actions.push({ mod: removed.project.slug, action: 'remove', versionId: removed.version.versionId, reason: 'Bundled owo-sentinel requires missing owo-lib or GUI prompt.' });
    }
  }

  // Remove dependants of removed projects rather than restoring a broken mod.
  // Keep protected dependants intact: the compatibility gate will explain why
  // the proposed repair cannot be applied.
  cascadeRemoveDependants(next, selected, protectedProjects, actions);

  // Modrinth may declare dependencies of an installed repair which Fabric's
  // original error could not yet see. Resolve those before validating a retry.
  const removedProjects = new Set(selected.filter((item) => !next.some((other) => other.version.projectId === item.version.projectId)).map((item) => item.version.projectId));
  const removedVersions = new Set(selected.filter((item) => removedProjects.has(item.version.projectId)).map((item) => item.version.versionId));
  let capExceededByInstall = false;
  for (let index = 0; index < next.length; index += 1) {
    for (const dependency of next[index].version.dependencies) {
      if (dependency.type !== 'required') continue;
      if ((dependency.projectId && removedProjects.has(dependency.projectId)) || (dependency.versionId && removedVersions.has(dependency.versionId))) continue;
      const present = next.find((item) => dependency.versionId
        ? item.version.versionId === dependency.versionId && (!dependency.projectId || item.version.projectId === dependency.projectId)
        : dependency.projectId && item.version.projectId === dependency.projectId);
      if (present) continue;
      if (dependency.projectId && next.some((item) => item.version.projectId === dependency.projectId)) continue;
      if (next.length >= specification.modCount.acceptedMaximum) {
        capExceededByInstall = true;
        break;
      }
      const candidate = await catalog.resolveDependency(dependency, specification);
      if (!candidate || next.some((item) => item.version.projectId === candidate.version.projectId)) continue;
      next.push(candidate);
      actions.push({ mod: candidate.project.slug, action: 'install', versionId: candidate.version.versionId });
    }
    if (capExceededByInstall) break;
  }

  // If resolving transitive deps of newly installed repairs hit the hard mod cap,
  // undo those installs and remove the non-baseline mods that required them instead.
  if (capExceededByInstall && installedBySuggestion.size > 0) {
    const rolledBack = [...selected];
    const fallbackActions: RepairAction[] = [];
    for (const { suggestionId } of installedBySuggestion.values()) {
      missingDependencies.add(suggestionId);
    }
    for (const line of log.split(/\r?\n/)) {
      const missing = line.match(/^\s*- Mod '.+?' \(([a-z0-9_.-]+)\).*?requires .*? of (?:mod '.+?' \()?([a-z0-9_.-]+)\)?, which is missing!/i);
      if (!missing || !missingDependencies.has(missing[2].toLowerCase())) continue;
      const index = findModIndex(rolledBack, missing[1], runtimeIds);
      if (index < 0 || protectedProjects.has(rolledBack[index].version.projectId)) continue;
      const [source] = rolledBack.splice(index, 1);
      fallbackActions.push({ mod: source.project.slug, action: 'remove', versionId: source.version.versionId, reason: `Installing missing dependency ${missing[2]} would exceed the mod limit.` });
    }
    if (fallbackActions.length > 0) {
      cascadeRemoveDependants(rolledBack, selected, protectedProjects, fallbackActions);
      return { selected: rolledBack, actions: fallbackActions };
    }
  }

  return { selected: next, actions };
}
