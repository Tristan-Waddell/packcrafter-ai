import type { GenerationSpecification } from '../contract';
import type { ModrinthCatalog, ModrinthCatalogCandidate } from '../catalog/modrinth';

export interface RepairAction { readonly mod: string; readonly action: 'install' | 'replace' | 'remove'; readonly versionId: string; }

/** Only attribute an entrypoint crash when its first cause names one selected JAR. */
export function crashingEntrypointCandidate(log: string, selected: readonly ModrinthCatalogCandidate[]): ModrinthCatalogCandidate | undefined {
  const entrypoint = log.indexOf('Could not execute entrypoint stage');
  if (entrypoint < 0) return undefined;
  const cause = log.indexOf('Caused by:', entrypoint);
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
): Promise<{ selected: ModrinthCatalogCandidate[]; actions: RepairAction[] }> {
  const next = [...selected];
  const actions: RepairAction[] = [];
  for (const suggestion of fabricSuggestions(log)) {
    if (['fabricloader', 'minecraft', 'java'].includes(suggestion.id.toLowerCase())) continue;
    const id = suggestion.id.toLowerCase().replace(/[_ ]/g, '-');
    const matches = (candidate: ModrinthCatalogCandidate): boolean => {
      const slug = candidate.project.slug.toLowerCase();
      const compact = (value: string): string => value.replace(/[-_.]/g, '');
      return slug === id || slug === `${id}-api` || compact(slug) === compact(id);
    };
    const existing = next.findIndex(matches);
    if (suggestion.action === 'replace' && existing < 0) continue;
    if (suggestion.action === 'install' && existing >= 0) continue;
    const candidates = existing >= 0
      ? await catalog.projectVersions(next[existing].project.slug, specification)
      : await catalog.search(suggestion.id.replace(/_/g, ' '), specification, { limit: 20 });
    const projectId = existing >= 0 ? next[existing].version.projectId : undefined;
    const eligible = candidates.filter((candidate) => projectId ? candidate.version.projectId === projectId : matches(candidate));
    const distinctProjects = new Set(eligible.map((candidate) => candidate.version.projectId));
    if (distinctProjects.size !== 1) continue;
    const candidate = eligible.find((item) => item.version.releaseType === 'release') ?? eligible[0];
    if (!candidate || (existing >= 0 && candidate.version.versionId === next[existing].version.versionId)) continue;
    if (existing >= 0) next[existing] = candidate;
    else next.push(candidate);
    actions.push({ mod: suggestion.id, action: suggestion.action, versionId: candidate.version.versionId });
  }
  if (actions.length === 0) {
    const failed = crashingEntrypointCandidate(log, selected);
    if (failed) {
      const index = next.indexOf(failed);
      const fingerprint = (items: readonly ModrinthCatalogCandidate[]): string => items.map((item) => item.version.versionId).sort().join(',');
      const alternatives = candidates.filter((item) => item.version.projectId === failed.version.projectId
        && item.version.versionId !== failed.version.versionId);
      const alternative = alternatives.find((item) => {
        const proposed = [...next];
        proposed[index] = item;
        return !seen.has(fingerprint(proposed));
      });
      if (alternative) {
        next[index] = alternative;
        actions.push({ mod: failed.project.slug, action: 'replace', versionId: alternative.version.versionId });
      } else {
        next.splice(index, 1);
        actions.push({ mod: failed.project.slug, action: 'remove', versionId: failed.version.versionId });
      }
    }
  }
  // Modrinth may declare dependencies of an installed repair which Fabric's
  // original error could not yet see. Resolve those before validating a retry.
  for (let index = 0; index < next.length; index += 1) {
    for (const dependency of next[index].version.dependencies) {
      if (dependency.type !== 'required') continue;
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
