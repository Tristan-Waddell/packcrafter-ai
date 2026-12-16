import * as yauzl from 'yauzl';

/** Read the top-level Fabric mod ID from a verified JAR. */
export function readFabricModId(filePath: string): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(error ?? new Error(`Cannot open ${filePath}`));
      let settled = false;
      const finish = (failure?: Error, id?: string): void => {
        if (settled) return;
        settled = true;
        zip.close();
        if (failure) reject(failure);
        else resolve(id);
      };
      zip.on('error', (failure) => finish(failure));
      zip.on('end', () => finish());
      zip.on('entry', (entry) => {
        if (entry.fileName !== 'fabric.mod.json') return zip.readEntry();
        if (entry.uncompressedSize > 1024 * 1024) return finish(new Error(`Fabric metadata is too large in ${filePath}`));
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return finish(streamError ?? new Error(`Cannot read ${filePath}`));
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('error', (failure) => finish(failure));
          stream.on('end', () => {
            try {
              const metadata: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              const id = metadata && typeof metadata === 'object' && 'id' in metadata ? metadata.id : undefined;
              finish(undefined, typeof id === 'string' ? id : undefined);
            } catch (failure) {
              finish(new Error(`Invalid Fabric metadata in ${filePath}: ${String(failure)}`));
            }
          });
        });
      });
      zip.readEntry();
    });
  });
}
