import * as yauzl from 'yauzl';

export interface FabricJarMetadata {
  readonly id?: string;
  readonly depends?: Readonly<Record<string, string | readonly string[]>>;
  readonly mixinJavaCompatibilityLevel?: number;
}

function readZipEntries(filePath: string, targets: ReadonlySet<string>): Promise<Map<string, string>> {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(error ?? new Error(`Cannot open ${filePath}`));
      const contents = new Map<string, string>();
      let settled = false;
      const finish = (failure?: Error): void => {
        if (settled) return;
        settled = true;
        zip.close();
        if (failure) reject(failure);
        else resolve(contents);
      };
      zip.on('error', (failure) => finish(failure));
      zip.on('end', () => finish());
      zip.on('entry', (entry) => {
        if (!targets.has(entry.fileName)) return zip.readEntry();
        if (entry.uncompressedSize > 1024 * 1024) return finish(new Error(`Fabric metadata is too large in ${filePath}`));
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return finish(streamError ?? new Error(`Cannot read ${filePath}`));
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('error', (failure) => finish(failure));
          stream.on('end', () => {
            contents.set(entry.fileName, Buffer.concat(chunks).toString('utf8'));
            if (contents.size === targets.size) finish();
            else zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

function parseVersionTuple(value: string): number[] | undefined {
  const cleaned = value.trim().replace(/^v/i, '').replace(/[-+].*$/, '');
  if (!/^[0-9]+(?:\.[0-9]+)*$/.test(cleaned)) return undefined;
  return cleaned.split('.').map(Number);
}

function compareTuples(a: readonly number[], b: readonly number[]): number {
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function matchesSinglePredicate(actual: readonly number[], rawPredicate: string): boolean {
  const predicate = rawPredicate.trim();
  if (!predicate || predicate === '*') return true;

  // Wildcard forms like 1.20.x or 1.20.*
  if (/^[0-9]+(?:\.[0-9]+)*\.[xX*]$/.test(predicate)) {
    const prefix = predicate.slice(0, -2).split('.').map(Number);
    return prefix.every((part, index) => (actual[index] ?? 0) === part);
  }

  const opMatch = predicate.match(/^(>=|<=|>|<|=|\^|~)?(.+)$/);
  if (!opMatch) return true;
  const operator = opMatch[1] ?? '=';
  const target = parseVersionTuple(opMatch[2]);
  if (!target) return true;

  const cmp = compareTuples(actual, target);
  switch (operator) {
    case '>=': return cmp >= 0;
    case '<=': return cmp <= 0;
    case '>': return cmp > 0;
    case '<': return cmp < 0;
    case '=': return cmp === 0;
    case '^': {
      if (cmp < 0) return false;
      const upper = [target[0] + 1];
      return compareTuples(actual, upper) < 0;
    }
    case '~': {
      if (cmp < 0) return false;
      const upper = target.length >= 2 ? [target[0], target[1] + 1] : [target[0] + 1];
      return compareTuples(actual, upper) < 0;
    }
    default:
      return true;
  }
}

export function fabricVersionSatisfies(actualVersion: string, constraint: string | readonly string[]): boolean {
  const actual = parseVersionTuple(actualVersion);
  if (!actual) return true;
  const alternatives: readonly string[] = typeof constraint === 'string'
    ? constraint.split('||')
    : constraint;
  return alternatives.some((alternative) => {
    const parts = String(alternative).trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return true;
    return parts.every((part) => matchesSinglePredicate(actual, part));
  });
}

function parseJavaLevel(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const match = value.trim().match(/^JAVA_(\d+)$/i);
  return match ? Number(match[1]) : undefined;
}

/** Read Fabric mod ID, dependency constraints, and server-side mixin Java level from a verified JAR. */
export async function readFabricJarMetadata(filePath: string): Promise<FabricJarMetadata> {
  const initial = await readZipEntries(filePath, new Set(['fabric.mod.json']));
  const rawModJson = initial.get('fabric.mod.json');
  if (!rawModJson) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawModJson);
  } catch (failure) {
    throw new Error(`Invalid Fabric metadata in ${filePath}: ${String(failure)}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const record = parsed as Record<string, unknown>;
  const id = typeof record.id === 'string' ? record.id : undefined;

  let depends: Record<string, string | readonly string[]> | undefined;
  if (record.depends && typeof record.depends === 'object' && !Array.isArray(record.depends)) {
    depends = {};
    for (const [key, value] of Object.entries(record.depends as Record<string, unknown>)) {
      if (typeof value === 'string') depends[key] = value;
      else if (Array.isArray(value) && value.every((item) => typeof item === 'string')) depends[key] = value;
    }
  }

  const mixinFiles = new Set<string>();
  if (Array.isArray(record.mixins)) {
    for (const entry of record.mixins) {
      if (typeof entry === 'string' && entry.trim()) {
        mixinFiles.add(entry.trim());
      } else if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const mixinRecord = entry as Record<string, unknown>;
        const env = typeof mixinRecord.environment === 'string' ? mixinRecord.environment.toLowerCase() : '*';
        if (env !== 'client' && typeof mixinRecord.config === 'string' && mixinRecord.config.trim()) {
          mixinFiles.add(mixinRecord.config.trim());
        }
      }
    }
  }

  let mixinJavaCompatibilityLevel: number | undefined;
  if (mixinFiles.size > 0) {
    try {
      const mixinContents = await readZipEntries(filePath, mixinFiles);
      for (const content of mixinContents.values()) {
        try {
          const mixinJson: unknown = JSON.parse(content);
          if (mixinJson && typeof mixinJson === 'object' && !Array.isArray(mixinJson)) {
            const level = parseJavaLevel((mixinJson as Record<string, unknown>).compatibilityLevel);
            if (level !== undefined && (mixinJavaCompatibilityLevel === undefined || level > mixinJavaCompatibilityLevel)) {
              mixinJavaCompatibilityLevel = level;
            }
          }
        } catch {
          // Ignore malformed individual mixin JSON; Fabric will report it if fatal.
        }
      }
    } catch {
      // Fall back to fabric.mod.json metadata if secondary read fails.
    }
  }

  return { id, depends, mixinJavaCompatibilityLevel };
}

/** Check whether a JAR's Fabric metadata declares an incompatible Java or Minecraft runtime requirement. */
export function findRuntimeIncompatibility(
  metadata: FabricJarMetadata,
  runtime: { readonly javaMajor: number; readonly minecraftVersion: string },
): string | undefined {
  if (metadata.mixinJavaCompatibilityLevel !== undefined && metadata.mixinJavaCompatibilityLevel > runtime.javaMajor) {
    return `requires Mixin JAVA_${metadata.mixinJavaCompatibilityLevel} on Java ${runtime.javaMajor}`;
  }
  const javaConstraint = metadata.depends?.java;
  if (javaConstraint !== undefined && !fabricVersionSatisfies(String(runtime.javaMajor), javaConstraint)) {
    const label = Array.isArray(javaConstraint) ? javaConstraint.join(' || ') : javaConstraint;
    return `requires Java ${label} on Java ${runtime.javaMajor}`;
  }
  const minecraftConstraint = metadata.depends?.minecraft;
  if (minecraftConstraint !== undefined && !fabricVersionSatisfies(runtime.minecraftVersion, minecraftConstraint)) {
    const label = Array.isArray(minecraftConstraint) ? minecraftConstraint.join(' || ') : minecraftConstraint;
    return `requires Minecraft ${label} on Minecraft ${runtime.minecraftVersion}`;
  }
  return undefined;
}

/** Read the top-level Fabric mod ID from a verified JAR. */
export async function readFabricModId(filePath: string): Promise<string | undefined> {
  return (await readFabricJarMetadata(filePath)).id;
}
