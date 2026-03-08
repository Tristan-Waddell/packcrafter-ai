// Load env FIRST — before any src/ imports that call parseEnv() at import time
import * as dotenv from 'dotenv';
dotenv.config();

// Force development mode so src/env.ts does not process.exit(1) on missing
// Stripe/Supabase keys that this script doesn't need
process.env.NODE_ENV = 'development';

import * as fs from 'fs';
import * as path from 'path';

import { runDeterministicGeneration } from '../src/services/deterministicGeneration';
import type { ModLoader } from '../src/types';

// ─── CLI Argument Parsing ─────────────────────────────────────────────────────

interface RunConfig {
  theme: string;
  mcVersion: string;
  loader: ModLoader;
  modCap: number;
}

function parseArgs(): RunConfig {
  // npm + PowerShell strips --flag names from "-- --flag value" style args,
  // passing only the values. Use environment variables as the primary input
  // method (immune to shell/npm processing), with --flag=value as fallback.
  //
  // PowerShell usage:
  //   $env:GEN_THEME="tech automation"; $env:GEN_MC="1.20.1"; npm run debug:generate
  //
  // Bash/macOS usage (--flag=value style also works):
  //   npm run debug:generate -- --theme="tech automation" --mcVersion=1.20.1
  const args = process.argv.slice(2).filter(a => a !== '--');

  const getFlag = (flag: string, fallback: string): string => {
    // --flag=value style (survives npm arg processing)
    const eqArg = args.find(a => a.startsWith(`${flag}=`));
    if (eqArg) return eqArg.slice(flag.length + 1);
    // --flag value style (works in bash, stripped by PowerShell+npm)
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
  };

  const loader = process.env.GEN_LOADER ?? getFlag('--loader', 'fabric');

  return {
    theme:     process.env.GEN_THEME     ?? getFlag('--theme',     'tech automation machinery'),
    mcVersion: process.env.GEN_MC        ?? getFlag('--mcVersion', '1.20.1'),
    loader:    (loader === 'forge' ? 'forge' : 'fabric') as ModLoader,
    modCap:    parseInt(process.env.GEN_MOD_CAP ?? getFlag('--modCap', '40'), 10),
  };
}

// ─── Log Capture ──────────────────────────────────────────────────────────────

type LogLine = { ts: string; level: 'LOG' | 'ERROR' | 'WARN'; msg: string };

function buildLogInterceptor(): { lines: LogLine[]; restore: () => void } {
  const lines: LogLine[] = [];

  const originalLog   = console.log.bind(console);
  const originalError = console.error.bind(console);
  const originalWarn  = console.warn.bind(console);

  function tee(level: LogLine['level'], original: (...a: unknown[]) => void) {
    return (...args: unknown[]) => {
      original(...args);
      lines.push({
        ts: new Date().toISOString(),
        level,
        msg: args
          .map(a => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a)))
          .join(' '),
      });
    };
  }

  console.log   = tee('LOG',   originalLog);
  console.error = tee('ERROR', originalError);
  console.warn  = tee('WARN',  originalWarn);

  return {
    lines,
    restore: () => {
      console.log   = originalLog;
      console.error = originalError;
      console.warn  = originalWarn;
    },
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function timestamp(): string {
  return new Date()
    .toISOString()
    .replace('T', '-')
    .replace(/:/g, '-')
    .slice(0, 19); // YYYY-MM-DD-HH-MM-SS
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function hr(): string {
  return '─'.repeat(60);
}

// ─── Summary ──────────────────────────────────────────────────────────────────

function printSummary(params: {
  config: RunConfig;
  durationMs: number;
  logPath: string;
  reportPath: string | null;
  packDir: string;
  errorCount: number;
  error: Error | null;
  candidatesFound: number;
  selectedMods: number;
}): void {
  console.log(`\n${hr()}`);
  console.log('DEBUG RUN SUMMARY');
  console.log(hr());
  console.log(`Theme:        ${params.config.theme}`);
  console.log(`MC Version:   ${params.config.mcVersion}`);
  console.log(`Loader:       ${params.config.loader}`);
  console.log(`Mod Cap:      ${params.config.modCap}`);
  console.log(`Duration:     ${formatDuration(params.durationMs)}`);
  console.log(`Candidates:   ${params.candidatesFound}`);
  console.log(`Selected:     ${params.selectedMods}`);
  console.log(`Errors:       ${params.errorCount}`);
  console.log(hr());
  if (params.error) {
    console.log(`STATUS:       FAILED — ${params.error.message}`);
  } else {
    console.log('STATUS:       SUCCESS');
  }
  console.log(`Log:          ${params.logPath}`);
  if (params.reportPath) console.log(`Report:       ${params.reportPath}`);
  if (!params.error)     console.log(`Pack dir:     ${params.packDir}`);
  console.log(hr());
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  // Log raw argv before interception so you can see exactly what was received
  process.stdout.write(`[Debug] process.argv: ${JSON.stringify(process.argv)}\n`);

  const config = parseArgs();
  const ts = timestamp();
  const debugDir = process.env.GEN_OUTPUT_DIR
    ? path.resolve(__dirname, '..', process.env.GEN_OUTPUT_DIR)
    : path.resolve(__dirname, '..', 'docs', 'debug-runs');
  const packDir  = path.join(debugDir, ts);
  const logPath  = path.join(debugDir, `run-${ts}.log`);
  const reportDest = path.join(debugDir, `run-${ts}-report.json`);

  ensureDir(debugDir);
  ensureDir(packDir);

  const interceptor = buildLogInterceptor();

  console.log(`[Debug] Starting run: ${ts}`);
  console.log(`[Debug] Config: ${JSON.stringify(config)}`);

  const startMs = Date.now();
  let candidatesFound = 0;
  let selectedMods = 0;
  let runError: Error | null = null;

  try {
    const result = await runDeterministicGeneration(
      config.theme,
      config.mcVersion,
      config.loader,
      config.modCap,
      packDir,
    );

    candidatesFound = result.candidatesFound;
    selectedMods    = result.selectedMods;

    if (fs.existsSync(result.reportPath)) {
      fs.copyFileSync(result.reportPath, reportDest);
    }

    console.log(
      `[Debug] Done — ${selectedMods} mods selected from ${candidatesFound} candidates`,
    );
  } catch (err) {
    runError = err instanceof Error ? err : new Error(String(err));
    console.error(`[Debug] FAILED: ${runError.message}`);
    if (runError.stack) console.error(runError.stack);
  }

  const durationMs = Date.now() - startMs;

  // Restore console before writing summary (summary goes to terminal only)
  interceptor.restore();

  const logContent = interceptor.lines
    .map(l => `[${l.ts}] [${l.level}] ${l.msg}`)
    .join('\n');
  fs.writeFileSync(logPath, logContent, 'utf8');

  const errorCount = interceptor.lines.filter(l => l.level === 'ERROR').length;

  printSummary({
    config,
    durationMs,
    logPath,
    reportPath: fs.existsSync(reportDest) ? reportDest : null,
    packDir,
    errorCount,
    error: runError,
    candidatesFound,
    selectedMods,
  });

  process.exit(runError ? 1 : 0);
}

main().catch(err => {
  console.error('[Debug] Fatal:', err);
  process.exit(1);
});
