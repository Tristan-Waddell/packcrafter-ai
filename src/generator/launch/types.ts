export interface LaunchFinding {
  readonly code: string;
  readonly severity: 'error' | 'warning' | 'info';
  readonly message: string;
}

export interface LaunchProof {
  readonly gate: 'automated-launch-check';
  readonly coverage: 'fabric-dedicated-server';
  readonly milestone: 'fabric-dedicated-server-ready';
  readonly passed: boolean;
  readonly durationMs: number;
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly timedOut: boolean;
  readonly findings: readonly LaunchFinding[];
  readonly logTail: string;
}

export interface LaunchProcessInput {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly environment?: Readonly<Record<string, string>>;
}
