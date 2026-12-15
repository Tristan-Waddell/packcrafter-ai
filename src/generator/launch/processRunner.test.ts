import { describe, expect, it } from 'vitest';
import { runLaunchProcess } from './processRunner';

describe('Minecraft launch process proof', () => {
  it('passes only after the exact server-ready marker and a clean stop', async () => {
    const proof = await runLaunchProcess({
      command: process.execPath,
      args: ['-e', [
        'console.log(\'[Server thread/INFO]: Done (1.234s)! For help, type "help"\');',
        'process.stdin.once("data", () => process.exit(0));',
      ].join('')],
      cwd: process.cwd(),
      timeoutMs: 2_000,
    });

    expect(proof).toMatchObject({
      passed: true,
      coverage: 'fabric-dedicated-server',
      milestone: 'fabric-dedicated-server-ready',
      exitCode: 0,
      timedOut: false,
    });
  });

  it('fails on Fabric mod resolution errors', async () => {
    const proof = await runLaunchProcess({
      command: process.execPath,
      args: ['-e', 'console.error("Mod resolution encountered an incompatible mod set!"); process.exit(1);'],
      cwd: process.cwd(),
      timeoutMs: 2_000,
    });

    expect(proof.passed).toBe(false);
    expect(proof.findings.map((finding) => finding.code)).toEqual(expect.arrayContaining([
      'MOD_RESOLUTION_FAILED',
      'SERVER_READY_MILESTONE_MISSING',
      'NONZERO_EXIT',
    ]));
  });

  it('fails and terminates a launch that never reaches the milestone', async () => {
    const proof = await runLaunchProcess({
      command: process.execPath,
      args: ['-e', 'setInterval(() => {}, 1000);'],
      cwd: process.cwd(),
      timeoutMs: 50,
    });

    expect(proof.passed).toBe(false);
    expect(proof.timedOut).toBe(true);
    expect(proof.findings.map((finding) => finding.code)).toContain('LAUNCH_TIMEOUT');
  });
});
