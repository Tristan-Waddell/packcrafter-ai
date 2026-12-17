import type { GenerationSpecification } from '../contract';
import type { ModrinthCatalog, ModrinthCatalogCandidate } from '../catalog/modrinth';

export interface RepairAction { readonly mod: string; readonly action: 'install' | 'replace' | 'remove'; readonly versionId: string; readonly reason?: string; }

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
  for (const suggestion of fabricSuggestions(log)) {
    if (['fabricloader', 'minecraft', 'java'].includes(suggestion.id.toLowerCase())) continue;
    const id = suggestion.id.toLowerCase().replace(/[_ ]/g, '-');
    const matches = (candidate: ModrinthCatalogCandidate): boolean => {
      const slug = candidate.project.slug.toLowerCase();
      const compact = (value: string): string => value.replace(/[-_.]/g, '');
      return slug === id || slug === `${id}-api` || compact(slug) === compact(id);
    };
    const matchingRuntime = next.filter((candidate) => runtimeIds.get(candidate.version.versionId)?.toLowerCase() === suggestion.id.toLowerCase());
    const existing = matchingRuntime.length === 1 ? next.indexOf(matchingRuntime[0]) : next.findIndex(matches);
    if (suggestion.action === 'replace' && existing < 0) continue;
    if (suggestion.action === 'install' && existing >= 0) {
      // A client-only file is selected in the pack but is absent from the server.
      if (next[existing].version.side?.server === 'unsupported') missingDependencies.add(suggestion.id.toLowerCase());
      continue;
    }
    const candidates = existing >= 0
      ? await catalog.projectVersions(next[existing].project.slug, specification)
      : await catalog.search(suggestion.id.replace(/_/g, ' '), specification, { limit: 20 });
    const projectId = existing >= 0 ? next[existing].version.projectId : undefined;
    const eligible = candidates.filter((candidate) => projectId ? candidate.version.projectId === projectId : matches(candidate));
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
    if (existing >= 0) next[existing] = candidate;
    else next.push(candidate);
    actions.push({ mod: suggestion.id, action: suggestion.action, versionId: candidate.version.versionId });
  }
  for (const line of log.split(/\r?\n/)) {
    const missing = line.match(/^\s*- Mod '.+?' \(([a-z0-9_.-]+)\).*?requires .*? of (?:mod '.+?' \()?([a-z0-9_.-]+)\)?, which is missing!/i);
    if (!missing || !missingDependencies.has(missing[2].toLowerCase())) continue;
    const sources = next.filter((item) => runtimeIds.get(item.version.versionId)?.toLowerCase() === missing[1].toLowerCase());
    if (sources.length !== 1 || protectedProjects.has(sources[0].version.projectId)) continue;
    const source = sources[0];
    next.splice(next.indexOf(source), 1);
    actions.push({ mod: source.project.slug, action: 'remove', versionId: source.version.versionId, reason: `Server dependency ${missing[2]} is unavailable.` });
  }
  // Fabric includes the exact JAR path when it recommends removing a mod.
  // Match the filename against the selected files so similarly named projects
  // cannot cause an unrelated mod to be removed.
  for (const line of log.split(/\r?\n/)) {
    const removal = line.match(/^\s*- Remove mod .+? \((?:[^()]*[\\/])([^\\/()]+\.jar)\)\.?$/i);
    if (!removal) continue;
    const matches = next.filter((item) => item.version.file.filename.toLowerCase() === removal[1].toLowerCase());
    if (matches.length !== 1) continue;
    const candidate = matches[0];
    next.splice(next.indexOf(candidate), 1);
    actions.push({ mod: candidate.project.slug, action: 'remove', versionId: candidate.version.versionId });
  }
  if (actions.length === 0) {
    const mixinIds = new Set([...log.matchAll(/Mixin \[[^\r\n]*? from mod ([a-z0-9_.-]+)\][^\r\n]*? FAILED/gi)].map((match) => match[1].toLowerCase()));
    const mixinCandidates = selected.filter((item) => mixinIds.has(runtimeIds.get(item.version.versionId)?.toLowerCase() ?? ''));
    const failed = crashingEntrypointCandidate(log, selected) ?? (mixinCandidates.length === 1 ? mixinCandidates[0] : undefined);
    if (failed) {
      const failureCount = (crashingProjects.get(failed.version.projectId) ?? 0) + 1;
      crashingProjects.set(failed.version.projectId, failureCount);
      const index = next.indexOf(failed);
      const fingerprint = (items: readonly ModrinthCatalogCandidate[]): string => items.map((item) => item.version.versionId).sort().join(',');
      const alternatives = candidates.filter((item) => item.version.projectId === failed.version.projectId
        && item.version.versionId !== failed.version.versionId);
      const alternative = failureCount < 2 ? alternatives.find((item) => {
        const proposed = [...next];
        proposed[index] = item;
        return !seen.has(fingerprint(proposed));
      }) : undefined;
      if (alternative) {
        next[index] = alternative;
        actions.push({ mod: failed.project.slug, action: 'replace', versionId: alternative.version.versionId });
      } else if (!protectedProjects.has(failed.version.projectId)) {
        next.splice(index, 1);
        actions.push({ mod: failed.project.slug, action: 'remove', versionId: failed.version.versionId });
      }
    }
  }
  // Remove dependants of removed projects rather than restoring a broken mod.
  // Keep protected dependants intact: the compatibility gate will explain why
  // the proposed repair cannot be applied.
  const removedProjects = new Set(selected.filter((item) => !next.some((other) => other.version.projectId === item.version.projectId)).map((item) => item.version.projectId));
  const removedVersions = new Set(selected.filter((item) => removedProjects.has(item.version.projectId)).map((item) => item.version.versionId));
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of [...next]) {
      const missing = item.version.dependencies.find((dependency) => dependency.type === 'required' && ((dependency.projectId && removedProjects.has(dependency.projectId)) || (dependency.versionId && removedVersions.has(dependency.versionId))));
      if (!missing || protectedProjects.has(item.version.projectId)) continue;
      next.splice(next.indexOf(item), 1);
      removedProjects.add(item.version.projectId);
      removedVersions.add(item.version.versionId);
      actions.push({ mod: item.project.slug, action: 'remove', versionId: item.version.versionId, reason: 'Required dependency was removed during repair.' });
      changed = true;
    }
  }
  // Modrinth may declare dependencies of an installed repair which Fabric's
  // original error could not yet see. Resolve those before validating a retry.
  for (let index = 0; index < next.length; index += 1) {
    for (const dependency of next[index].version.dependencies) {
      if (dependency.type !== 'required') continue;
      if ((dependency.projectId && removedProjects.has(dependency.projectId)) || (dependency.versionId && removedVersions.has(dependency.versionId))) continue;
      const present = next.find((item) => dependency.versionId
        ? item.version.versionId === dependency.versionId && (!dependency.projectId || item.version.projectId === dependency.projectId)
        : dependency.projectId && item.version.projectId === dependency.projectId);
      if (present) continue;
      if (dependency.projectId && next.some((item) => item.version.projectId === dependency.projectId)) continue;
      const candidate = await catalog.resolveDependency(dependency, specification);
      if (!candidate || next.some((item) => item.version.projectId === candidate.version.projectId)) continue;
      next.push(candidate);
      actions.push({ mod: candidate.project.slug, action: 'install', versionId: candidate.version.versionId });
      if (next.length > specification.modCount.acceptedMaximum) return { selected: next, actions };
    }
  }
  return { selected: next, actions };
}
