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
    pattern: /Mixin apply failed|MixinTransformerError|InvalidMixinException|Error parsing or using Mixin config|MixinInitialisationError/i,
    message: 'A required Minecraft code transformation failed.',
  },
  {
    code: 'DATAPACK_LOAD_FAILED',
    pattern: /Failed to load datapacks|Failed to load registries due to above errors/i,
    message: 'Minecraft failed while loading mod datapacks or worldgen registries.',
  },
  {
    code: 'HEADLESS_GUI_FAILED',
    pattern: /java\.awt\.HeadlessException/i,
    message: 'A mod attempted to open a GUI window during headless server launch.',
  },
  {
    code: 'OUT_OF_MEMORY',
    pattern: /java\.lang\.OutOfMemoryError/i,
    message: 'The Minecraft server ran out of JVM heap memory during launch.',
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
