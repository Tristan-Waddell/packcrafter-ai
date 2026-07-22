#!/usr/bin/env node

import * as path from 'path';
import { KNOWN_GOOD_FABRIC_1201_FIXTURE } from '../generator/fixtures/knownGoodFabric1201';
import { writeKnownGoodMrpack } from '../generator/fixtures/writeKnownGoodMrpack';
import { validatePackCompatibility } from '../generator/validation/compatibilityValidator';

async function main(): Promise<void> {
  const outputDirectory = path.resolve(process.cwd(), 'output', 'proof-fixture');
  const proof = validatePackCompatibility(KNOWN_GOOD_FABRIC_1201_FIXTURE);

  if (!proof.passed) {
    process.stderr.write(`${JSON.stringify(proof, null, 2)}\n`);
    process.exitCode = 1;
    return;
  }

  const artifactPath = await writeKnownGoodMrpack(outputDirectory);
  process.stdout.write(`${JSON.stringify({
    status: 'passed',
    artifactPath,
    proof,
  }, null, 2)}\n`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${JSON.stringify({ status: 'failed', error: message }, null, 2)}\n`);
  process.exitCode = 1;
});
