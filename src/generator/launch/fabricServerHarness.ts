import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { validatePackCompatibility } from '../validation/compatibilityValidator';
import type { ModrinthPackManifest, PackProofInput } from '../validation/types';
import { runLaunchProcess } from './processRunner';
import type { LaunchProof } from './types';
import { readFabricModId } from './fabricJar';

const FABRIC_INSTALLER_VERSION = '1.0.3';

export interface FabricServerLaunchInput {
  readonly proofInput: PackProofInput;
  readonly workspaceDirectory: string;
  readonly javaCommand?: string;
  readonly timeoutMs?: number;
  readonly maximumMemoryMb?: number;
  /** Shared only within one generation, to reuse verified downloads across attempts. */
  readonly downloadCache?: Map<string, Promise<Buffer>>;
}

async function download(url: string): Promise<Buffer> {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'PackCrafter-AI/step2-launch-harness' },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    throw new Error(`Download failed (${response.status}) for ${url}.`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function hash(buffer: Buffer, algorithm: 'sha1' | 'sha512'): string {
  return createHash(algorithm).update(buffer).digest('hex');
}

async function writeVerifiedMod(
  workspaceDirectory: string,
  file: ModrinthPackManifest['files'][number],
  cache?: Map<string, Promise<Buffer>>,
): Promise<void> {
  if (file.env?.server === 'unsupported') return;

  const key = `${file.hashes.sha512}:${file.downloads[0]}`;
  let pending = cache?.get(key);
  if (!pending) {
    pending = download(file.downloads[0]);
    if (cache && cache.size < 16 && file.fileSize <= 8 * 1024 * 1024) cache.set(key, pending);
  }
  let body: Buffer;
  try {
    body = await pending;
  } catch (error) {
    cache?.delete(key);
    throw error;
  }
  if (body.length !== file.fileSize) {
    cache?.delete(key);
    throw new Error(`Downloaded size mismatch for ${file.path}.`);
  }
  if (file.hashes.sha1 && hash(body, 'sha1') !== file.hashes.sha1) {
    cache?.delete(key);
    throw new Error(`Downloaded SHA-1 mismatch for ${file.path}.`);
  }
  if (file.hashes.sha512 && hash(body, 'sha512') !== file.hashes.sha512) {
    cache?.delete(key);
    throw new Error(`Downloaded SHA-512 mismatch for ${file.path}.`);
  }

  const destination = path.join(workspaceDirectory, file.path);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.partial`;
  await fs.writeFile(temporary, body, { flag: 'wx' });
  await fs.rename(temporary, destination);
}

async function runPool(tasks: readonly (() => Promise<void>)[], concurrency: number): Promise<void> {
  let nextTask = 0;
  const worker = async (): Promise<void> => {
    while (nextTask < tasks.length) {
      const task = tasks[nextTask];
      nextTask += 1;
      await task();
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
}

export async function prepareAndLaunchFabricServer(
  input: FabricServerLaunchInput,
): Promise<LaunchProof> {
  const compatibility = validatePackCompatibility(input.proofInput);
  if (!compatibility.passed) {
    throw new Error('Compatibility proof failed; refusing to prepare a Minecraft launch.');
  }

  const manifest = input.proofInput.manifest as ModrinthPackManifest;
  await fs.mkdir(input.workspaceDirectory, { recursive: true });
  const existing = await fs.readdir(input.workspaceDirectory);
  if (existing.length > 0) {
    throw new Error(`Launch workspace must be empty: ${input.workspaceDirectory}.`);
  }

  const modTasks = manifest.files.map((file) => () => writeVerifiedMod(input.workspaceDirectory, file, input.downloadCache));
  await runPool(modTasks, 4);

  const modIds = new Map<string, string>();
  const duplicateLines: string[] = [];
  const metadataWarnings: string[] = [];
  for (const file of manifest.files) {
    if (file.env?.server === 'unsupported') continue;
    const jarPath = path.join(input.workspaceDirectory, file.path);
    let id: string | undefined;
    try {
      id = await readFabricModId(jarPath);
    } catch (error) {
      metadataWarnings.push(`${file.path}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (!id) continue;
    const previous = modIds.get(id);
    if (previous) {
      duplicateLines.push(`Duplicate Fabric mod ID ${id} in ${previous} and ${file.path}.`);
      duplicateLines.push(` - Remove mod '${id}' (${id}) duplicate (${jarPath}).`);
    } else {
      modIds.set(id, file.path);
    }
  }
  if (duplicateLines.length) {
    return {
      gate: 'automated-launch-check', coverage: 'fabric-dedicated-server', milestone: 'fabric-dedicated-server-ready',
      passed: false, durationMs: 0, exitCode: null, signal: null, timedOut: false,
      findings: [{ code: 'DUPLICATE_FABRIC_MOD_ID', severity: 'error', message: 'Multiple server JARs declare the same Fabric mod ID.' }],
      logTail: `${duplicateLines.join('\n')}\n`,
    };
  }

  const launcherUrl = [
    'https://meta.fabricmc.net/v2/versions/loader',
    manifest.dependencies.minecraft,
    manifest.dependencies['fabric-loader'],
    FABRIC_INSTALLER_VERSION,
    'server/jar',
  ].join('/');
  const launcher = await download(launcherUrl);
  const launcherPath = path.join(input.workspaceDirectory, 'fabric-server-launch.jar');
  await fs.writeFile(launcherPath, launcher, { flag: 'wx' });
  await fs.writeFile(path.join(input.workspaceDirectory, 'eula.txt'), 'eula=true\n', { flag: 'wx' });
  await fs.writeFile(
    path.join(input.workspaceDirectory, 'server.properties'),
    'online-mode=false\nserver-ip=127.0.0.1\nserver-port=0\nmotd=PackCrafter launch proof\n',
    { flag: 'wx' },
  );

  const maximumMemoryMb = input.maximumMemoryMb ?? 1536;
  const proof = await runLaunchProcess({
    command: input.javaCommand ?? 'java',
    args: [
      `-Xms512M`,
      `-Xmx${maximumMemoryMb}M`,
      '-jar',
      launcherPath,
      'nogui',
    ],
    cwd: input.workspaceDirectory,
    timeoutMs: input.timeoutMs ?? 180_000,
  });
  if (!metadataWarnings.length) return proof;
  return { ...proof, findings: [...proof.findings, ...metadataWarnings.map((message) => ({
    code: 'FABRIC_METADATA_UNREADABLE', severity: 'warning' as const, message,
  }))] };
}
