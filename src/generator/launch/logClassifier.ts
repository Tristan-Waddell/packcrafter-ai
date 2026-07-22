import type { LaunchFinding } from './types';

export const FABRIC_SERVER_READY_PATTERN = /Done \([^)]+\)! For help, type ["']help["']/;

const FATAL_PATTERNS: readonly Readonly<{
  code: string;
  pattern: RegExp;
  message: string;
}>[] = Object.freeze([
  {
    code: 'MOD_RESOLUTION_FAILED',
    pattern: /Mod resolution encountered an incompatible mod set|Incompatible mods found|Could not find required mod/i,
    message: 'Fabric reported an incompatible or incomplete mod set.',
  },
  {
    code: 'MINECRAFT_CRASHED',
    pattern: /---- Minecraft Crash Report ----|This crash report has been saved to/i,
    message: 'Minecraft produced a crash report.',
  },
  {
    code: 'SERVER_STARTUP_FAILED',
    pattern: /Failed to start the minecraft server|Exception in server tick loop|Could not load '.*' in environment type SERVER/i,
    message: 'Minecraft failed before reaching the server-ready milestone.',
  },
  {
    code: 'MOD_ENTRYPOINT_FAILED',
    pattern: /Could not execute entrypoint stage|A mod crashed on startup/i,
    message: 'A mod failed while executing its startup entrypoint.',
  },
  {
    code: 'MIXIN_APPLICATION_FAILED',
    pattern: /Mixin apply failed|MixinTransformerError|InvalidMixinException/i,
    message: 'A required Minecraft code transformation failed.',
  },
]);

export interface ClassifiedLaunchLog {
  readonly reachedReadyMilestone: boolean;
  readonly findings: readonly LaunchFinding[];
}

export function classifyFabricServerLog(log: string): ClassifiedLaunchLog {
  const findings: LaunchFinding[] = [];
  for (const fatal of FATAL_PATTERNS) {
    if (fatal.pattern.test(log)) {
      findings.push(Object.freeze({
        code: fatal.code,
        severity: 'error',
        message: fatal.message,
      }));
    }
  }

  const reachedReadyMilestone = FABRIC_SERVER_READY_PATTERN.test(log);
  if (reachedReadyMilestone) {
    findings.push(Object.freeze({
      code: 'SERVER_READY_MILESTONE_REACHED',
      severity: 'info',
      message: 'Fabric dedicated server reached the ready milestone.',
    }));
  } else {
    findings.push(Object.freeze({
      code: 'SERVER_READY_MILESTONE_MISSING',
      severity: 'error',
      message: 'Fabric dedicated server never emitted the required ready marker.',
    }));
  }

  return Object.freeze({
    reachedReadyMilestone,
    findings: Object.freeze(findings),
  });
}
