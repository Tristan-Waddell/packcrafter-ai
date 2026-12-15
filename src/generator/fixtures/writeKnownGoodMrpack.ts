import * as fs from 'fs';
import * as path from 'path';
import archiver from 'archiver';
import { KNOWN_GOOD_FABRIC_1201_MANIFEST } from './knownGoodFabric1201';

export async function writeKnownGoodMrpack(outputDirectory: string): Promise<string> {
  await fs.promises.mkdir(outputDirectory, { recursive: true });
  const finalPath = path.join(outputDirectory, 'packcrafter-known-good-fabric-1.20.1-v1.mrpack');
  const temporaryPath = `${finalPath}.partial`;

  // These paths are owned by this fixture writer. Clearing only its known files
  // keeps the command repeatable without touching unrelated output.
  await fs.promises.rm(temporaryPath, { force: true });

  await new Promise<void>((resolve, reject) => {
    const output = fs.createWriteStream(temporaryPath, { flags: 'wx' });
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.once('close', resolve);
    output.once('error', reject);
    archive.once('error', reject);
    archive.pipe(output);
    archive.append(JSON.stringify(KNOWN_GOOD_FABRIC_1201_MANIFEST, null, 2), {
      name: 'modrinth.index.json',
    });
    void archive.finalize();
  });

  await fs.promises.rm(finalPath, { force: true });
  await fs.promises.rename(temporaryPath, finalPath);
  return finalPath;
}
