import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import archiver from 'archiver';
import type { GenerationSpecification } from './contract';
import { ModrinthCatalog, type ModrinthCatalogCandidate } from './catalog/modrinth';
import { DEFAULT_MINIMUM_DOWNLOADS, rankUniqueCandidateProjects, solveModrinthSelection, type SelectionRejection } from './solver/selectionSolver';
import { validatePackCompatibility } from './validation/compatibilityValidator';
import type { ModrinthPackManifest, PackProofInput } from './validation/types';
import { prepareAndLaunchFabricServer } from './launch/fabricServerHarness';
import type { LaunchProof } from './launch/types';
import { latestStableFabricLoader } from './launch/fabricLoader';
import { cascadeRemoveDependants, repairFromFabricLog, type RepairAction } from './launch/repair';
import { BASELINE_MOD_SLUGS } from './baseline';
import { readFabricModId } from './launch/fabricJar';
import { planThemeSearch, type ThemeSearch } from './themeInterpreter';
import { judgeModCandidates, type ModJudgeSummary } from './modJudge';

export interface GenerationWorkflowOptions {
  readonly outputDirectory: string;
  readonly catalog?: ModrinthCatalog;
  readonly runLaunchProof?: boolean;
  readonly javaCommand?: string;
  readonly onProgress?: (message: string) => void;
  readonly resolveFabricLoader?: (minecraftVersion: string) => Promise<string>;
  readonly maxLaunchAttempts?: number;
  readonly themeSearch?: 'classic' | 'ai';
  readonly openRouterModel?: string;
  readonly openRouterApiKey?: string;
  readonly minimumDownloads?: number;
  readonly aiJudge?: boolean;
}

export interface GenerationWorkflowResult {
  readonly status: 'passed' | 'unsatisfiable' | 'validation-failed' | 'launch-failed' | 'launch-not-run';
  readonly artifactPath?: string;
  readonly reportPath: string;
  readonly logPath?: string;
  readonly stage?: string;
  readonly selection?: Readonly<{
    count: number;
    target: number;
    acceptedMinimum: number;
    acceptedMaximum: number;
    rejections: readonly SelectionRejection[];
  }>;
  readonly compatibility?: ReturnType<typeof validatePackCompatibility>;
  readonly launch?: LaunchProof;
  readonly error?: string;
  readonly attempts?: readonly { readonly launch: LaunchProof; readonly logPath: string; readonly repairs: readonly RepairAction[] }[];
  readonly themeSearch?: ThemeSearch;
  readonly modJudge?: ModJudgeSummary;
}

export function packName(specification: GenerationSpecification): string {
  const theme = specification.intent.normalizedTheme
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '') || 'theme';
  return `${theme}-${specification.platform.minecraftVersion}-packcrafter-ai`;
}

function makeManifest(specification: GenerationSpecification, candidates: readonly ModrinthCatalogCandidate[]): ModrinthPackManifest {
  return Object.freeze({
    formatVersion: 1,
    game: 'minecraft',
    versionId: `packcrafter-${Date.now()}`,
    name: packName(specification),
    summary: `Generated for: ${specification.intent.originalTheme}`,
    files: Object.freeze(candidates.map(({ version }) => Object.freeze({
      path: `mods/${version.file.filename}`,
      hashes: Object.freeze({ sha1: version.file.hashes.sha1, sha512: version.file.hashes.sha512 }),
      env: version.side,
      downloads: Object.freeze([version.file.url]),
      fileSize: version.file.size,
    }))),
    dependencies: Object.freeze({
      minecraft: specification.platform.minecraftVersion,
      'fabric-loader': specification.platform.fabricLoaderVersion,
    }),
  });
}

export async function writeMrpack(destination: string, manifest: ModrinthPackManifest): Promise<void> {
  const temporary = `${destination}.${randomUUID()}.partial`;
  try {
    const icon = await fs.promises.readFile(path.join(__dirname, '../../assets/packcrafter-box.png'));
    await new Promise<void>((resolve, reject) => {
      const output = fs.createWriteStream(temporary, { flags: 'wx' });
      const archive = archiver('zip', { zlib: { level: 9 } });
      output.once('close', resolve);
      output.once('error', reject);
      archive.once('error', reject);
      archive.pipe(output);
      archive.append(JSON.stringify(manifest, null, 2), { name: 'modrinth.index.json' });
      archive.append(icon, { name: 'overrides/icon.png' });
      void archive.finalize().catch(reject);
    });
    // Linking fails if the destination exists, so concurrent runs cannot overwrite a pack.
    await fs.promises.link(temporary, destination);
    await fs.promises.rm(temporary);
  } catch (error) {
    await fs.promises.rm(temporary, { force: true });
    throw error;
  }
}

export async function generateModrinthPack(
  specification: GenerationSpecification,
  options: GenerationWorkflowOptions,
): Promise<GenerationWorkflowResult> {
  const catalog = options.catalog ?? new ModrinthCatalog();
  const outputDirectory = path.resolve(options.outputDirectory);
  const packsDirectory = path.join(outputDirectory, 'packs');
  const reportsDirectory = path.join(outputDirectory, 'reports');
  const logsDirectory = path.join(outputDirectory, 'logs');
  const workspacesDirectory = path.join(outputDirectory, 'workspaces');
  await Promise.all([packsDirectory, reportsDirectory, logsDirectory, workspacesDirectory].map((directory) => fs.promises.mkdir(directory, { recursive: true })));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = `packcrafter-${stamp}-${randomUUID().slice(0, 8)}`;
  const reportPath = path.join(reportsDirectory, `${base}.report.json`);
  let stage = 'catalog search';
  let themeSearch: GenerationWorkflowResult['themeSearch'];
  let modJudge: ModJudgeSummary | undefined;
  const progress = (message: string): void => options.onProgress?.(message);

  try {
    stage = 'Fabric loader lookup';
    progress('Looking up the latest stable Fabric Loader...');
    const fabricLoaderVersion = await (options.resolveFabricLoader ?? latestStableFabricLoader)(specification.platform.minecraftVersion);
    specification = { ...specification, platform: { ...specification.platform, fabricLoaderVersion } };
    stage = 'catalog search';
    progress('Searching Modrinth for compatible mods...');
    themeSearch = await planThemeSearch(specification.intent.normalizedTheme, {
      mode: options.themeSearch, model: options.openRouterModel, apiKey: options.openRouterApiKey, onProgress: progress,
    });
    const searchResults = await Promise.all(themeSearch.queries.map((query) =>
      catalog.search(query, specification, { limit: 40 }),
    ));
    stage = 'baseline lookup';
    progress('Loading required baseline mods...');
    const baseline = await Promise.all(BASELINE_MOD_SLUGS.map(async (slug) => {
      const versions = await catalog.projectVersions(slug, specification);
      if (!versions.length) throw new Error(`Required baseline mod ${slug} has no compatible version for this profile.`);
      return versions;
    }));
    const byVersion = new Map<string, ModrinthCatalogCandidate>();
    const searchCandidates = themeSearch.mode === 'ai'
      ? Array.from({ length: Math.max(0, ...searchResults.map((result) => result.length)) }, (_, index) => searchResults.map((result) => result[index]).filter((candidate): candidate is ModrinthCatalogCandidate => candidate !== undefined)).flat()
      : searchResults.flat();
    for (const candidate of [...baseline.flat(), ...searchCandidates]) byVersion.set(candidate.version.versionId, candidate);
    const candidates = [...byVersion.values()];
    const minimumDownloads = options.minimumDownloads ?? DEFAULT_MINIMUM_DOWNLOADS;
    const themeConcepts = themeSearch.mode === 'ai' ? [...themeSearch.queries.slice(1), ...(themeSearch.traits ?? [])] : undefined;
    const baselineProjectIds = new Set(baseline.map((versions) => versions[0].version.projectId));

    stage = 'AI mod curation';
    const judgeEnabled = options.aiJudge !== false && options.themeSearch === 'ai';
    const rankedUnique = judgeEnabled
      ? rankUniqueCandidateProjects(specification, candidates, {
        themeConcepts,
        excludeProjectIds: baselineProjectIds,
        minimumDownloads,
      })
      : [];
    const judgeResult = await judgeModCandidates(specification.intent.normalizedTheme, rankedUnique, {
      enabled: judgeEnabled,
      apiKey: options.openRouterApiKey,
      model: options.openRouterModel ?? themeSearch.model,
      maxCandidates: Math.max(100, specification.modCount.target * 2),
      onProgress: progress,
    });
    modJudge = judgeResult.summary;

    stage = 'dependency selection';
    progress(`Selecting mods and resolving dependencies from ${candidates.length} candidates...`);
    const selection = await solveModrinthSelection(specification, candidates, {
      requiredProjects: baseline,
      minimumDownloads,
      ...(themeConcepts ? { themeConcepts } : {}),
      ...(judgeResult.judgments.size > 0 ? { judgeScores: judgeResult.judgments } : {}),
      resolveDependency: {
        resolve: (dependency) => catalog.resolveDependency(dependency, specification),
      },
    });
    const selectionSummary = {
      count: selection.count,
      target: selection.target,
      acceptedMinimum: selection.acceptedMinimum,
      acceptedMaximum: selection.acceptedMaximum,
      rejections: selection.rejections,
    };

    if (!selection.passed) {
      const result: GenerationWorkflowResult = {
        status: 'unsatisfiable',
        reportPath,
        selection: selectionSummary, themeSearch, ...(modJudge ? { modJudge } : {}),
      };
      await fs.promises.writeFile(reportPath, `${JSON.stringify({ specification, ...result }, null, 2)}\n`, { flag: 'wx' });
      return result;
    }

    stage = 'compatibility validation';
    progress(`Checking compatibility of ${selection.count} selected mods...`);
    let selected = [...selection.selected];
    let manifest = makeManifest(specification, selected);
    let proofInput: PackProofInput = { specification, manifest, versions: selected.map(({ version }) => version) };
    let compatibility = validatePackCompatibility(proofInput);
    if (!compatibility.passed) {
      const result: GenerationWorkflowResult = {
        status: 'validation-failed', reportPath, selection: selectionSummary, compatibility, themeSearch, ...(modJudge ? { modJudge } : {}),
      };
      await fs.promises.writeFile(reportPath, `${JSON.stringify({ specification, ...result }, null, 2)}\n`, { flag: 'wx' });
      return result;
    }

    const artifactFilename = `${packName(specification)}.mrpack`;
    let artifactPath = path.join(packsDirectory, artifactFilename);
    let launch: LaunchProof | undefined;
    let launchError: string | undefined;
    let logPath: string | undefined;
    const attempts: { launch: LaunchProof; logPath: string; repairs: readonly RepairAction[] }[] = [];
    const downloadCache = new Map<string, Promise<Buffer>>();
    if (options.runLaunchProof !== false) {
      stage = 'server launch';
      const maxAttempts = options.maxLaunchAttempts ?? 8;
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 50) throw new Error('maxLaunchAttempts must be an integer from 1 to 50.');
      const fingerprint = (items: readonly ModrinthCatalogCandidate[]): string => items.map((item) => item.version.versionId).sort().join(',');
      const seen = new Set([fingerprint(selected)]);
      const crashingProjects = new Map<string, number>();
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        progress(`Launching Fabric server (attempt ${attempt}/${maxAttempts}); this can take several minutes...`);
        const workspaceDirectory = path.join(workspacesDirectory, `${base}-launch-${attempt}`);
        let preserveWorkspace = false;
        try {
          try {
            launch = await prepareAndLaunchFabricServer({ proofInput,
              workspaceDirectory, javaCommand: options.javaCommand, downloadCache });
          } catch (error) {
            launchError = error instanceof Error ? error.message : String(error);
            break;
          } finally {
            // Minecraft writes its own logs inside the server workspace. Keep them with the captured output.
            try {
              await fs.promises.rename(path.join(workspaceDirectory, 'logs'), path.join(logsDirectory, `${base}-launch-${attempt}`));
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                preserveWorkspace = true;
                throw error;
              }
            }
          }
          logPath = path.join(logsDirectory, `${base}.attempt-${attempt}.server.log`);
          await fs.promises.writeFile(logPath, launch.logTail, { flag: 'wx' });
          const record: { launch: LaunchProof; logPath: string; repairs: readonly RepairAction[] } = { launch, logPath, repairs: [] };
          attempts.push(record);
          if (launch.passed || attempt === maxAttempts) break;
          progress('Checking the launch failure for possible repairs...');
          let repair: Awaited<ReturnType<typeof repairFromFabricLog>>;
          try {
            const runtimeIds = new Map<string, string>();
            const workspace = path.join(workspaceDirectory, 'mods');
            for (const candidate of selected) {
              if (candidate.version.side.server === 'unsupported') continue;
              try {
                const id = await readFabricModId(path.join(workspace, candidate.version.file.filename));
                if (id) runtimeIds.set(candidate.version.versionId, id);
              } catch {
                // Fabric's log and other selected files can still identify the mod.
              }
            }
            repair = await repairFromFabricLog(launch.logTail, selected, catalog, specification, candidates, seen, runtimeIds, baselineProjectIds, crashingProjects);
          } catch (error) {
            launchError = `Could not look up suggested repairs: ${error instanceof Error ? error.message : String(error)}`;
            break;
          }
          if (!repair.actions.length) {
            launchError = 'No further supported repair could be identified from the launch log.';
            break;
          }
          let nextSelected = repair.selected;
          let nextActions = repair.actions;
          let repairedManifest = makeManifest(specification, nextSelected);
          let repairedInput: PackProofInput = { specification, manifest: repairedManifest, versions: nextSelected.map(({ version }) => version), allowCatalogVersionOverrides: true, allowBelowMinimum: true };
          let repairedCompatibility = validatePackCompatibility(repairedInput);
          if (!repairedCompatibility.passed && repair.actions.some((action) => action.action === 'replace' || action.action === 'install')) {
            // Fall back to removing non-baseline mods whose replacement or repair broke compatibility.
            const faultySubjects = new Set(
              repairedCompatibility.findings
                .filter((finding) => finding.severity === 'error' && finding.subject)
                .map((finding) => finding.subject!.toLowerCase()),
            );
            const replacedMods = new Set(
              repair.actions
                .filter((action) => action.action === 'replace')
                .map((action) => action.mod.toLowerCase()),
            );
            const fallbackSelected = [...selected];
            const fallbackActions: RepairAction[] = [];
            for (const candidate of [...fallbackSelected]) {
              if (baselineProjectIds.has(candidate.version.projectId)) continue;
              const slug = candidate.project.slug.toLowerCase();
              if (!faultySubjects.has(slug) && !replacedMods.has(slug)) continue;
              fallbackSelected.splice(fallbackSelected.indexOf(candidate), 1);
              fallbackActions.push({
                mod: candidate.project.slug,
                action: 'remove',
                versionId: candidate.version.versionId,
                reason: 'Replacement repair failed compatibility validation.',
              });
            }
            if (fallbackActions.length > 0) {
              cascadeRemoveDependants(fallbackSelected, selected, baselineProjectIds, fallbackActions);
              const fallbackFingerprint = fingerprint(fallbackSelected);
              const fallbackBaselineMissing = [...baselineProjectIds].some((id) => !fallbackSelected.some((item) => item.version.projectId === id));
              if (!fallbackBaselineMissing && !seen.has(fallbackFingerprint)) {
                const candidateManifest = makeManifest(specification, fallbackSelected);
                const candidateInput: PackProofInput = { specification, manifest: candidateManifest, versions: fallbackSelected.map(({ version }) => version), allowCatalogVersionOverrides: true, allowBelowMinimum: true };
                const candidateCompat = validatePackCompatibility(candidateInput);
                if (candidateCompat.passed) {
                  nextSelected = fallbackSelected;
                  nextActions = fallbackActions;
                  repairedManifest = candidateManifest;
                  repairedInput = candidateInput;
                  repairedCompatibility = candidateCompat;
                }
              }
            }
          }
          const removedBaseline = [...baselineProjectIds].filter((id) => !nextSelected.some((item) => item.version.projectId === id));
          if (removedBaseline.length) {
            launchError = `Repair would remove required baseline mod(s): ${selected.filter((item) => removedBaseline.includes(item.version.projectId)).map((item) => item.project.slug).join(', ')}.`;
            break;
          }
          const nextFingerprint = fingerprint(nextSelected);
          if (seen.has(nextFingerprint)) {
            launchError = 'Repair would repeat a previously tested mod combination.';
            break;
          }
          if (!repairedCompatibility.passed) {
            launchError = `Suggested repairs could not be applied safely: ${repairedCompatibility.findings.map((finding) => finding.message).join(' ')}`;
            break;
          }
          record.repairs = nextActions;
          seen.add(nextFingerprint);
          selected = nextSelected;
          manifest = repairedManifest;
          proofInput = repairedInput;
          compatibility = repairedCompatibility;
        } finally {
          if (!preserveWorkspace) await fs.promises.rm(workspaceDirectory, { recursive: true, force: true });
        }
      }
    }
    const status = launch
      ? (launch.passed ? 'passed' : 'launch-failed')
      : options.runLaunchProof === false ? 'launch-not-run' : 'launch-failed';
    stage = status === 'passed' || status === 'launch-not-run' ? 'artifact creation' : 'server launch';
    if (status === 'passed' || status === 'launch-not-run') {
      try {
        await writeMrpack(artifactPath, manifest);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        const artifactDirectory = path.join(packsDirectory, base);
        await fs.promises.mkdir(artifactDirectory, { recursive: true });
        artifactPath = path.join(artifactDirectory, artifactFilename);
        await writeMrpack(artifactPath, manifest);
      }
    }
    const result: GenerationWorkflowResult = {
      status, ...(status === 'passed' || status === 'launch-not-run' ? { artifactPath } : {}), reportPath, selection: { ...selectionSummary, count: selected.length }, compatibility, themeSearch,
      ...(modJudge ? { modJudge } : {}),
      ...(attempts.length ? { attempts } : {}),
      ...(launch ? { launch } : {}),
      ...(logPath ? { logPath } : {}),
      ...(status !== 'passed' ? { stage } : {}),
      ...(launchError ? { error: launchError } : {}),
    };
    await fs.promises.writeFile(reportPath, `${JSON.stringify({ specification, baseline: BASELINE_MOD_SLUGS, selected: selected.map(({ project, version }) => ({
      project: { projectId: project.projectId, slug: project.slug, title: project.title },
      version,
    })), ...result }, null, 2)}\n`, { flag: 'wx' });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const result: GenerationWorkflowResult = { status: 'validation-failed', reportPath, stage, error: message, ...(themeSearch ? { themeSearch } : {}), ...(modJudge ? { modJudge } : {}) };
    await fs.promises.writeFile(reportPath, `${JSON.stringify({ specification, ...result, stack: error instanceof Error ? error.stack : undefined }, null, 2)}\n`, { flag: 'wx' });
    return result;
  }
}
