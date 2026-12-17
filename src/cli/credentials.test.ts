import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { readEnvKey, saveEnvKey } from './credentials';

it('updates the key while preserving unrelated environment settings', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'packcrafter-env-'));
  const file = path.join(directory, '.env');
  try {
    await writeFile(file, '# comment\nOTHER=value\nOPENROUTER_API_KEY=old\nLAST=value\n');
    await saveEnvKey('test#key', file);
    expect(await readEnvKey(file)).toBe('test#key');
    expect(await readFile(file, 'utf8')).toBe('# comment\nOTHER=value\nOPENROUTER_API_KEY="test#key"\nLAST=value\n');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
