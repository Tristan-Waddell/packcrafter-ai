import { spawn } from 'child_process';
import { FABRIC_SERVER_READY_PATTERN, classifyFabricServerLog } from './logClassifier';
import type { LaunchFinding, LaunchProcessInput, LaunchProof } from './types';

const MAX_LOG_TAIL_BYTES = 128 * 1024;

function trimLogTail(log: string): string {
  return log.length <= MAX_LOG_TAIL_BYTES
    ? log
    : log.slice(log.length - MAX_LOG_TAIL_BYTES);
}

export function runLaunchProcess(input: LaunchProcessInput): Promise<LaunchProof> {
  const startedAt = Date.now();

  return new Promise((resolve) => {
    let output = '';
    let timedOut = false;
    let requestedStop = false;
    let settled = false;
    let fatalShutdown: NodeJS.Timeout | undefined;

    const child = spawn(input.command, [...input.args], {
      cwd: input.cwd,
      env: { ...process.env, ...input.environment },
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const append = (chunk: Buffer | string): void => {
      output = trimLogTail(output + chunk.toString());
      if (!requestedStop && FABRIC_SERVER_READY_PATTERN.test(output)) {
        requestedStop = true;
        child.stdin.write('stop\n');
      }
      if (!requestedStop && /Failed to start the minecraft server/i.test(output)) {
        if (fatalShutdown) clearTimeout(fatalShutdown);
        fatalShutdown = setTimeout(() => child.kill('SIGTERM'), 8_000);
      }
    };

    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.stdin.on('error', () => {
      // The process may close between the ready marker and the graceful stop.
      // The close event remains the authoritative result.
    });

    let forceKill: NodeJS.Timeout | undefined;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      forceKill = setTimeout(() => child.kill('SIGKILL'), 5_000);
    }, input.timeoutMs);

    const finish = (
      exitCode: number | null,
      signal: NodeJS.Signals | null,
      spawnError?: Error,
    ): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (fatalShutdown) clearTimeout(fatalShutdown);
      if (forceKill) clearTimeout(forceKill);

      const classified = classifyFabricServerLog(output);
      const findings: LaunchFinding[] = [...classified.findings];
      if (spawnError) {
        findings.push(Object.freeze({
          code: 'LAUNCH_PROCESS_ERROR',
          severity: 'error',
          message: spawnError.message,
        }));
      }
      if (timedOut) {
        findings.push(Object.freeze({
          code: 'LAUNCH_TIMEOUT',
          severity: 'error',
          message: `Launch exceeded ${input.timeoutMs}ms.`,
        }));
      }
      if (exitCode !== 0) {
        findings.push(Object.freeze({
          code: 'NONZERO_EXIT',
          severity: 'error',
          message: `Launch process exited with code ${String(exitCode)}${signal ? ` (${signal})` : ''}.`,
        }));
      }

      const passed = classified.reachedReadyMilestone
        && exitCode === 0
        && !timedOut
        && !findings.some((finding) => finding.severity === 'error');

      resolve(Object.freeze({
        gate: 'automated-launch-check',
        coverage: 'fabric-dedicated-server',
        milestone: 'fabric-dedicated-server-ready',
        passed,
        durationMs: Date.now() - startedAt,
        exitCode,
        signal,
        timedOut,
        findings: Object.freeze(findings),
        logTail: output,
      }));
    };

    child.once('error', (error) => finish(null, null, error));
    child.once('close', (code, signal) => finish(code, signal));
  });
}
