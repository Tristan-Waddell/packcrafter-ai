import { createWriteStream } from 'fs';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import * as path from 'path';
import archiver from 'archiver';
import { expect, it } from 'vitest';
import { fabricVersionSatisfies, findRuntimeIncompatibility, readFabricJarMetadata, readFabricModId } from './fabricJar';

async function buildJar(files: Record<string, string>): Promise<{ directory: string; jar: string }> {
  const directory = await mkdtemp(path.join(tmpdir(), 'packcrafter-jar-'));
  const jar = path.join(directory, 'test.jar');
  await new Promise<void>((resolve, reject) => {
    const output = createWriteStream(jar);
    const archive = archiver('zip');
    output.on('close', resolve);
    output.on('error', reject);
    archive.on('error', reject);
    archive.pipe(output);
    for (const [name, content] of Object.entries(files)) {
      archive.append(content, { name });
    }
    void archive.finalize().catch(reject);
  });
  return { directory, jar };
}

it('reads a Fabric ID from a JAR', async () => {
  const { directory, jar } = await buildJar({ 'fabric.mod.json': JSON.stringify({ id: 'example_mod' }) });
  try {
    expect(await readFabricModId(jar)).toBe('example_mod');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('detects Java 21 dependencies and server-side Mixin JAVA_21 compatibility levels', async () => {
  const java21Jar = await buildJar({
    'fabric.mod.json': JSON.stringify({
      id: 'paleoak',
      depends: { java: '>=17', minecraft: '~1.20.1' },
      mixins: ['paleoak.mixins.json', { config: 'paleoak.client.mixins.json', environment: 'client' }],
    }),
    'paleoak.mixins.json': JSON.stringify({ compatibilityLevel: 'JAVA_21' }),
    'paleoak.client.mixins.json': JSON.stringify({ compatibilityLevel: 'JAVA_21' }),
  });
  const okJar = await buildJar({
    'fabric.mod.json': JSON.stringify({
      id: 'okmod',
      depends: { java: '>=17', minecraft: '1.20.x' },
      mixins: [{ config: 'okmod.client.mixins.json', environment: 'client' }],
    }),
    'okmod.client.mixins.json': JSON.stringify({ compatibilityLevel: 'JAVA_21' }),
  });
  try {
    const badMeta = await readFabricJarMetadata(java21Jar.jar);
    expect(badMeta.mixinJavaCompatibilityLevel).toBe(21);
    expect(findRuntimeIncompatibility(badMeta, { javaMajor: 17, minecraftVersion: '1.20.1' })).toContain('JAVA_21');

    const okMeta = await readFabricJarMetadata(okJar.jar);
    expect(okMeta.mixinJavaCompatibilityLevel).toBeUndefined();
    expect(findRuntimeIncompatibility(okMeta, { javaMajor: 17, minecraftVersion: '1.20.1' })).toBeUndefined();
  } finally {
    await rm(java21Jar.directory, { recursive: true, force: true });
    await rm(okJar.directory, { recursive: true, force: true });
  }
});

it('evaluates Fabric semver constraints accurately', () => {
  expect(fabricVersionSatisfies('17', '>=21')).toBe(false);
  expect(fabricVersionSatisfies('17', '>=17')).toBe(true);
  expect(fabricVersionSatisfies('1.20.1', '>=1.20.2-')).toBe(false);
  expect(fabricVersionSatisfies('1.20.1', '~1.20.1')).toBe(true);
  expect(fabricVersionSatisfies('1.20.1', '1.20.x')).toBe(true);
  expect(fabricVersionSatisfies('1.20.1', ['1.20', '1.20.1'])).toBe(true);
  expect(fabricVersionSatisfies('1.20.1', '>=26.4 <26.5')).toBe(false);
});
