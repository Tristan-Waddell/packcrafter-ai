import { createWriteStream } from 'fs';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import * as path from 'path';
import archiver from 'archiver';
import { expect, it } from 'vitest';
import { readFabricModId } from './fabricJar';

it('reads a Fabric ID from a JAR', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'packcrafter-jar-'));
  const jar = path.join(directory, 'test.jar');
  try {
    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(jar);
      const archive = archiver('zip');
      output.on('close', resolve);
      output.on('error', reject);
      archive.on('error', reject);
      archive.pipe(output);
      archive.append(JSON.stringify({ id: 'example_mod' }), { name: 'fabric.mod.json' });
      void archive.finalize().catch(reject);
    });
    expect(await readFabricModId(jar)).toBe('example_mod');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
