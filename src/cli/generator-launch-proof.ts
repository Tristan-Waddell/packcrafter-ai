#!/usr/bin/env node

import * as path from 'path';
import { promises as fs } from 'fs';
import { KNOWN_GOOD_FABRIC_1201_FIXTURE } from '../generator/fixtures/knownGoodFabric1201';
import { prepareAndLaunchFabricServer } from '../generator/launch/fabricServerHarness';

function readOption(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const requestedWorkspace = readOption('--workspace');
  const workspaceDirectory = path.resolve(
    process.cwd(),
    requestedWorkspace ?? path.join('output', `launch-proof-${Date.now()}`),
  );
  const javaCommand = readOption('--java') ?? 'java';

  process.stderr.write(`Preparing isolated Fabric server in ${workspaceDirectory}\n`);
  const proof = await prepareAndLaunchFabricServer({
    proofInput: KNOWN_GOOD_FABRIC_1201_FIXTURE,
    workspaceDirectory,
    javaCommand,
  });

  const reportPath = path.join(workspaceDirectory, 'launch-proof.json');
  await fs.writeFile(reportPath, `${JSON.stringify(proof, null, 2)}\n`, { flag: 'wx' });
  const { logTail, ...summary } = proof;
  process.stdout.write(`${JSON.stringify({
    workspaceDirectory,
    reportPath,
    proof: {
      ...summary,
      logTailBytes: Buffer.byteLength(logTail),
    },
  }, null, 2)}\n`);
  if (!proof.passed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${JSON.stringify({ status: 'failed', error: message }, null, 2)}\n`);
  process.exitCode = 1;
});
