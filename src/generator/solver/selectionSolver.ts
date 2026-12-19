import type { GenerationSpecification } from '../contract';
import { CURATED_CONFLICTS } from '../validation/curatedConflicts';
import type { CuratedConflict, VersionDependency } from '../validation/types';
import type { ModrinthCatalogCandidate } from '../catalog/modrinth';
import { THEME_STOP_WORDS } from '../themeInterpreter';
import type { ModJudgment } from '../modJudge';

export const DEFAULT_MINIMUM_DOWNLOADS = 2500;

export interface DependencyCandidateResolver {
  resolve(dependency: VersionDependency): Promise<ModrinthCatalogCandidate | null>;
}

export interface SelectionRejection {
  readonly slug: string;
  readonly code:
    | 'UNRESOLVED_DEPENDENCY'
    | 'VERSION_CONFLICT'
    | 'DECLARED_INCOMPATIBILITY'
    | 'CURATED_CONFLICT'
    | 'COUNT_LIMIT'
    | 'LOW_DOWNLOADS'
    | 'AI_JUDGE_REJECTED';
  readonly message: string;
  readonly related?: readonly string[];
}

export interface SelectionResult {
  readonly status: 'selected' | 'unsatisfiable';
  readonly passed: boolean;
  readonly selected: readonly ModrinthCatalogCandidate[];
  readonly rejections: readonly SelectionRejection[];
  readonly target: number;
  readonly acceptedMinimum: number;
  readonly acceptedMaximum: number;
  readonly count: number;
}

interface SelectionSolverOptions {
  readonly themeConcepts?: readonly string[];
  readonly resolveDependency?: DependencyCandidateResolver;
  readonly curatedConflicts?: readonly CuratedConflict[];
  readonly requiredProjects?: readonly (readonly ModrinthCatalogCandidate[])[];
  readonly minimumDownloads?: number;
  readonly judgeScores?: ReadonlyMap<string, ModJudgment>;
}

interface ClosureResult {
  readonly selected: Map<string, ModrinthCatalogCandidate>;
  readonly rejection?: SelectionRejection;
}

function releaseRank(candidate: ModrinthCatalogCandidate): number {
  switch (candidate.version.releaseType) {
    case 'release': return 0;
    case 'beta': return 1;
    case 'alpha': return 2;
  }
}

function candidateMatchesDependency(
  candidate: ModrinthCatalogCandidate,
  dependency: VersionDependency,
): boolean {
  if (dependency.versionId && candidate.version.versionId !== dependency.versionId) return false;
  if (dependency.projectId && candidate.version.projectId !== dependency.projectId) return false;
  return Boolean(dependency.versionId || dependency.projectId);
}

function findDependencyCandidate(
  dependency: VersionDependency,
  candidates: readonly ModrinthCatalogCandidate[],
): ModrinthCatalogCandidate | undefined {
  if (dependency.versionId) {
    return candidates.find((candidate) => candidate.version.versionId === dependency.versionId
      && (!dependency.projectId || candidate.version.projectId === dependency.projectId));
  }
  if (!dependency.projectId) return undefined;
  return candidates
    .filter((candidate) => candidate.version.projectId === dependency.projectId)
    .sort((a, b) => releaseRank(a) - releaseRank(b))[0];
}

function incompatibilityMatches(
  dependency: VersionDependency,
  candidate: ModrinthCatalogCandidate,
): boolean {
  return candidateMatchesDependency(candidate, dependency);
}

function checkPair(
  first: ModrinthCatalogCandidate,
  second: ModrinthCatalogCandidate,
  rules: readonly CuratedConflict[],
): SelectionRejection | undefined {
  for (const source of [first, second]) {
    for (const dependency of source.version.dependencies) {
      if (
        dependency.type === 'incompatible'
        && incompatibilityMatches(dependency, source === first ? second : first)
      ) {
        const other = source === first ? second : first;
        return {
          slug: source.project.slug,
          code: 'DECLARED_INCOMPATIBILITY',
          message: `${source.project.slug} declares ${other.project.slug} incompatible.`,
          related: [other.project.slug],
        };
      }
    }
  }

  for (const rule of rules) {
    const firstSlug = first.project.slug.toLowerCase();
    const secondSlug = second.project.slug.toLowerCase();
    if (
      (firstSlug === rule.firstSlug.toLowerCase() && secondSlug === rule.secondSlug.toLowerCase())
      || (secondSlug === rule.firstSlug.toLowerCase() && firstSlug === rule.secondSlug.toLowerCase())
    ) {
      return {
        slug: first.project.slug,
        code: 'CURATED_CONFLICT',
        message: `${rule.firstSlug} conflicts with ${rule.secondSlug}: ${rule.reason}.`,
        related: [second.project.slug],
      };
    }
  }
  return undefined;
}

function matchesThemeToken(words: ReadonlySet<string>, token: string): boolean {
  if (words.has(token)) return true;
  if (words.has(`${token}s`)) return true;
  if (token.length > 3 && token.endsWith('s') && words.has(token.slice(0, -1))) return true;
  return false;
}

function scoreCandidate(
  candidate: ModrinthCatalogCandidate,
  themeTokens: readonly string[],
  inputOrder: number,
): number {
  const searchable = [
    candidate.project.title,
    candidate.project.description,
    ...candidate.project.categories,
  ].join(' ').toLowerCase();
  const words = new Set(searchable.match(/[a-z0-9]+/g) ?? []);
  const matches = themeTokens.reduce((count, token) => count + (matchesThemeToken(words, token) ? 1 : 0), 0);
  // Cap lexical matches so keyword-stuffed descriptions cannot drown out popularity,
  // Modrinth relevance order, and stable release preference.
  return Math.min(matches, 4) * 100_000
    - inputOrder * 1_500
    + Math.log10(Math.max(1, candidate.project.downloads)) * 30_000
    - releaseRank(candidate) * 40_000;
}

async function buildClosure(
  root: ModrinthCatalogCandidate,
  pool: readonly ModrinthCatalogCandidate[],
  selected: ReadonlyMap<string, ModrinthCatalogCandidate>,
  specification: GenerationSpecification,
  resolver: DependencyCandidateResolver | undefined,
  rules: readonly CuratedConflict[],
): Promise<ClosureResult> {
  const closure = new Map<string, ModrinthCatalogCandidate>();
  const versionIds = new Set<string>();

  const include = async (candidate: ModrinthCatalogCandidate): Promise<SelectionRejection | undefined> => {
    const version = candidate.version;
    if (
      !version.gameVersions.includes(specification.platform.minecraftVersion)
      || !version.loaders.includes(specification.platform.loader)
      || version.source !== specification.platform.source
    ) {
      return {
        slug: candidate.project.slug,
        code: 'UNRESOLVED_DEPENDENCY',
        message: `${candidate.project.slug} does not match the supported Minecraft, loader, and source profile.`,
      };
    }

    const already = closure.get(version.projectId) ?? selected.get(version.projectId);
    if (already) {
      return already.version.versionId === version.versionId
        ? undefined
        : {
          slug: candidate.project.slug,
          code: 'VERSION_CONFLICT',
          message: `The dependency closure requires two versions of ${candidate.project.slug}.`,
          related: [already.version.versionId, version.versionId],
        };
    }
    if (versionIds.has(version.versionId)) return undefined;

    for (const other of [...selected.values(), ...closure.values()]) {
      const conflict = checkPair(candidate, other, rules);
      if (conflict) return conflict;
    }

    // Insert before descending so circular dependency declarations terminate.
    closure.set(version.projectId, candidate);
    versionIds.add(version.versionId);

    for (const dependency of version.dependencies) {
      if (dependency.type !== 'required') continue;
      let target = findDependencyCandidate(dependency, [...selected.values(), ...closure.values(), ...pool]);
      if (!target && resolver) target = await resolver.resolve(dependency) ?? undefined;
      if (!target || !candidateMatchesDependency(target, dependency)) {
        const dependencyName = dependency.versionId ?? dependency.projectId ?? dependency.fileName ?? 'unknown';
        return {
          slug: candidate.project.slug,
          code: 'UNRESOLVED_DEPENDENCY',
          message: `${candidate.project.slug} requires unresolved dependency ${dependencyName}.`,
          related: [dependencyName],
        };
      }
      const failure = await include(target);
      if (failure) return failure;
    }

    return undefined;
  };

  const rejection = await include(root);
  if (rejection) return { selected: closure, rejection };
  return { selected: closure };
}

function judgeBonus(judgment: ModJudgment | undefined): number {
  if (!judgment) return 0;
  switch (judgment.score) {
    case 3: return 900_000;
    case 2: return 600_000;
    case 1: return 100_000;
    case 0: return -1_000_000;
  }
}

function buildThemeTokens(
  specification: GenerationSpecification,
  themeConcepts?: readonly string[],
): string[] {
  const themeTokens = specification.intent.normalizedTheme
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !THEME_STOP_WORDS.has(token));
  if (themeConcepts) {
    for (const token of themeConcepts.flatMap((concept) => concept.toLowerCase().split(/[^a-z0-9]+/))) {
      if (token.length > 2 && !THEME_STOP_WORDS.has(token) && !themeTokens.includes(token)) themeTokens.push(token);
    }
  }
  return themeTokens;
}

/** Rank eligible non-baseline projects deterministically so the AI judge evaluates the strongest candidates first. */
export function rankUniqueCandidateProjects(
  specification: GenerationSpecification,
  candidates: readonly ModrinthCatalogCandidate[],
  options: {
    readonly themeConcepts?: readonly string[];
    readonly excludeProjectIds?: ReadonlySet<string>;
    readonly minimumDownloads?: number;
  } = {},
): ModrinthCatalogCandidate[] {
  const themeTokens = buildThemeTokens(specification, options.themeConcepts);
  const minimumDownloads = options.minimumDownloads ?? 0;
  const exclude = options.excludeProjectIds ?? new Set<string>();
  const projectOrder = new Map<string, number>();
  for (const candidate of candidates) {
    if (!projectOrder.has(candidate.version.projectId)) {
      projectOrder.set(candidate.version.projectId, projectOrder.size);
    }
  }
  const bestByProject = new Map<string, { candidate: ModrinthCatalogCandidate; index: number; score: number }>();
  candidates.forEach((candidate, index) => {
    const projectId = candidate.version.projectId;
    if (exclude.has(projectId)) return;
    if (minimumDownloads > 0 && candidate.project.downloads < minimumDownloads) return;
    const score = scoreCandidate(candidate, themeTokens, projectOrder.get(projectId) ?? 0);
    const existing = bestByProject.get(projectId);
    if (!existing || score > existing.score) {
      bestByProject.set(projectId, { candidate, index, score });
    }
  });
  return [...bestByProject.values()]
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.candidate);
}

/**
 * Deterministic, atomic dependency-closure selection. A candidate is committed
 * only when its complete closure is compatible and remains under the hard cap.
 */
export async function solveModrinthSelection(
  specification: GenerationSpecification,
  candidates: readonly ModrinthCatalogCandidate[],
  options: SelectionSolverOptions = {},
): Promise<SelectionResult> {
  const selected = new Map<string, ModrinthCatalogCandidate>();
  const rejections: SelectionRejection[] = [];
  const rules = options.curatedConflicts ?? CURATED_CONFLICTS;
  const themeTokens = buildThemeTokens(specification, options.themeConcepts);
  const judgeScores = options.judgeScores;
  const projectOrder = new Map<string, number>();
  for (const candidate of candidates) {
    if (!projectOrder.has(candidate.version.projectId)) {
      projectOrder.set(candidate.version.projectId, projectOrder.size);
    }
  }
  const ranked = candidates
    .map((candidate, index) => ({
      candidate,
      index,
      score: scoreCandidate(candidate, themeTokens, projectOrder.get(candidate.version.projectId) ?? 0)
        + judgeBonus(judgeScores?.get(candidate.project.slug)),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index);

  let lastBaselineFailure: SelectionRejection | undefined;
  let baselineBranches = 0;
  const chooseBaseline = async (index: number, chosen: Map<string, ModrinthCatalogCandidate>): Promise<Map<string, ModrinthCatalogCandidate> | undefined> => {
    const groups = options.requiredProjects ?? [];
    if (index === groups.length) return chosen;
    const versions = groups[index];
    if (versions.some((candidate) => chosen.has(candidate.version.projectId))) return chooseBaseline(index + 1, chosen);
    for (const candidate of versions) {
      if (++baselineBranches > 2000) {
        lastBaselineFailure = { slug: candidate.project.slug, code: 'UNRESOLVED_DEPENDENCY', message: 'Baseline version search exceeded its limit.' };
        return undefined;
      }
      const closure = await buildClosure(candidate, candidates, chosen, specification, options.resolveDependency, rules);
      if (closure.rejection) { lastBaselineFailure = closure.rejection; continue; }
      const next = new Map(chosen);
      for (const item of closure.selected.values()) next.set(item.version.projectId, item);
      if (next.size > specification.modCount.acceptedMaximum) {
        lastBaselineFailure = { slug: candidate.project.slug, code: 'COUNT_LIMIT', message: `Required baseline ${candidate.project.slug} exceeds the maximum mod count.` };
        continue;
      }
      const result = await chooseBaseline(index + 1, next);
      if (result) return result;
    }
    return undefined;
  };
  const baselineSelection = await chooseBaseline(0, selected);
  if (!baselineSelection) {
    rejections.push(lastBaselineFailure ?? { slug: 'baseline', code: 'UNRESOLVED_DEPENDENCY', message: 'No compatible version of a required baseline mod was available.' });
    return Object.freeze({ status: 'unsatisfiable', passed: false, selected: Object.freeze([]), rejections: Object.freeze(rejections),
      target: specification.modCount.target, acceptedMinimum: specification.modCount.acceptedMinimum,
      acceptedMaximum: specification.modCount.acceptedMaximum, count: 0 });
  }
  for (const [projectId, candidate] of baselineSelection) selected.set(projectId, candidate);

  const minimumDownloads = options.minimumDownloads ?? 0;
  const rejectedLowDownloadProjects = new Set<string>();
  const rejectedJudgeProjects = new Set<string>();
  if (judgeScores) {
    for (const { candidate } of ranked) {
      if (selected.has(candidate.version.projectId)) continue;
      const judgment = judgeScores.get(candidate.project.slug);
      if (judgment && judgment.score === 0 && !rejectedJudgeProjects.has(candidate.version.projectId)) {
        rejectedJudgeProjects.add(candidate.version.projectId);
        rejections.push(Object.freeze({
          slug: candidate.project.slug,
          code: 'AI_JUDGE_REJECTED',
          message: judgment.reason
            ? `${candidate.project.slug} rejected by AI judge: ${judgment.reason}.`
            : `${candidate.project.slug} rejected by AI judge as off-theme or redundant.`,
        }));
      }
    }
  }

  for (const { candidate } of ranked) {
    if (selected.size >= specification.modCount.target) break;
    if (selected.has(candidate.version.projectId)) continue;
    if (rejectedJudgeProjects.has(candidate.version.projectId)) continue;
    if (minimumDownloads > 0 && candidate.project.downloads < minimumDownloads) {
      if (!rejectedLowDownloadProjects.has(candidate.version.projectId)) {
        rejectedLowDownloadProjects.add(candidate.version.projectId);
        rejections.push(Object.freeze({
          slug: candidate.project.slug,
          code: 'LOW_DOWNLOADS',
          message: `${candidate.project.slug} has ${candidate.project.downloads} downloads, below the minimum of ${minimumDownloads}.`,
        }));
      }
      continue;
    }

    const closure = await buildClosure(
      candidate,
      candidates,
      selected,
      specification,
      options.resolveDependency,
      rules,
    );
    if (closure.rejection) {
      rejections.push(Object.freeze(closure.rejection));
      continue;
    }

    const newCandidates = [...closure.selected.values()].filter((item) => !selected.has(item.version.projectId));
    if (selected.size + newCandidates.length > specification.modCount.acceptedMaximum) {
      rejections.push(Object.freeze({
        slug: candidate.project.slug,
        code: 'COUNT_LIMIT',
        message: `Adding ${candidate.project.slug} with its required dependencies would exceed the maximum of ${specification.modCount.acceptedMaximum} mods.`,
      }));
      continue;
    }
    for (const item of newCandidates) selected.set(item.version.projectId, item);
  }

  const count = selected.size;
  const passed = count >= specification.modCount.acceptedMinimum
    && count <= specification.modCount.acceptedMaximum;
  return Object.freeze({
    status: passed ? 'selected' : 'unsatisfiable',
    passed,
    selected: Object.freeze([...selected.values()]),
    rejections: Object.freeze(rejections),
    target: specification.modCount.target,
    acceptedMinimum: specification.modCount.acceptedMinimum,
    acceptedMaximum: specification.modCount.acceptedMaximum,
    count,
  });
}
