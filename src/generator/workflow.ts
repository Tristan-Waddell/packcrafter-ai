import * as fs from 'fs';
import * as path from 'path';
import archiver from 'archiver';
import type { GenerationSpecification } from './contract';
import { ModrinthCatalog, type ModrinthCatalogCandidate } from './catalog/modrinth';
import { solveModrinthSelection, type SelectionRejection } from './solver/selectionSolver';
import { validatePackCompatibility } from './validation/compatibilityValidator';
import type { ModrinthPackManifest, PackProofInput } from './validation/types';
import { prepareAndLaunchFabricServer } from './launch/fabricServerHarness';
import type { LaunchProof } from './launch/types';

export interface GenerationWorkflowOptions {
  readonly outputDirectory: string;
  readonly catalog?: ModrinthCatalog;
  readonly runLaunchProof?: boolean;
  readonly javaCommand?: string;
}

export interface GenerationWorkflowResult {
  readonly status: 'passed' | 'unsatisfiable' | 'validation-failed' | 'launch-failed' | 'launch-not-run';
  readonly artifactPath?: string;
  readonly reportPath: string;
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
}

function searchQueries(theme: string): string[] {
  const words = theme.toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) ?? [];
  const queries = [theme.trim(), ...words];
  return [...new Set(queries)].slice(0, 6);
}

function makeManifest(specification: GenerationSpecification, candidates: readonly ModrinthCatalogCandidate[]): ModrinthPackManifest {
  return Object.freeze({
    formatVersion: 1,
    game: 'minecraft',
    versionId: `packcrafter-${Date.now()}`,
    name: `PackCrafter: ${specification.intent.normalizedTheme.slice(0, 80)}`,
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

async function writeMrpack(destination: string, manifest: ModrinthPackManifest): Promise<void> {
  const temporary = `${destination}.partial`;
  await fs.promises.rm(temporary, { force: true });
  try {
    await new Promise<void>((resolve, reject) => {
      const output = fs.createWriteStream(temporary, { flags: 'wx' });
      const archive = archiver('zip', { zlib: { level: 9 } });
      output.once('close', resolve);
      output.once('error', reject);
      archive.once('error', reject);
      archive.pipe(output);
      archive.append(JSON.stringify(manifest, null, 2), { name: 'modrinth.index.json' });
      void archive.finalize().catch(reject);
    });
    await fs.promises.rename(temporary, destination);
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
  await fs.promises.mkdir(outputDirectory, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = `packcrafter-${stamp}`;
  const reportPath = path.join(outputDirectory, `${base}.report.json`);

  try {
    const searchResults = await Promise.all(searchQueries(specification.intent.normalizedTheme).map((query) =>
      catalog.search(query, specification, { limit: 40 }),
    ));
    const byVersion = new Map<string, ModrinthCatalogCandidate>();
    for (const candidate of searchResults.flat()) byVersion.set(candidate.version.versionId, candidate);
    const candidates = [...byVersion.values()];
    const selection = await solveModrinthSelection(specification, candidates, {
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
        selection: selectionSummary,
      };
      await fs.promises.writeFile(reportPath, `${JSON.stringify({ specification, ...result }, null, 2)}\n`, { flag: 'wx' });
      return result;
    }

    const manifest = makeManifest(specification, selection.selected);
    const proofInput: PackProofInput = { specification, manifest, versions: selection.selected.map(({ version }) => version) };
    const compatibility = validatePackCompatibility(proofInput);
    if (!compatibility.passed) {
      const result: GenerationWorkflowResult = {
        status: 'validation-failed', reportPath, selection: selectionSummary, compatibility,
      };
      await fs.promises.writeFile(reportPath, `${JSON.stringify({ specification, ...result }, null, 2)}\n`, { flag: 'wx' });
      return result;
    }

    const artifactPath = path.join(outputDirectory, `${base}.mrpack`);
    await writeMrpack(artifactPath, manifest);
    let launch: LaunchProof | undefined;
    let launchError: string | undefined;
    if (options.runLaunchProof !== false) {
      const workspaceDirectory = path.join(outputDirectory, `${base}-launch`);
      try {
        launch = await prepareAndLaunchFabricServer({
          proofInput,
          workspaceDirectory,
          javaCommand: options.javaCommand,
        });
      } catch (error) {
        launchError = error instanceof Error ? error.message : String(error);
      }
    }
    const status = launch
      ? (launch.passed ? 'passed' : 'launch-failed')
      : options.runLaunchProof === false ? 'launch-not-run' : 'launch-failed';
    const result: GenerationWorkflowResult = {
      status, artifactPath, reportPath, selection: selectionSummary, compatibility,
      ...(launch ? { launch } : {}),
      ...(launchError ? { error: launchError } : {}),
    };
    await fs.promises.writeFile(reportPath, `${JSON.stringify({ specification, selected: selection.selected.map(({ project, version }) => ({
      project: { projectId: project.projectId, slug: project.slug, title: project.title },
      version,
    })), ...result }, null, 2)}\n`, { flag: 'wx' });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const result: GenerationWorkflowResult = { status: 'validation-failed', reportPath };
    await fs.promises.writeFile(reportPath, `${JSON.stringify({ status: result.status, error: message }, null, 2)}\n`, { flag: 'wx' });
    throw error;
  }
}
