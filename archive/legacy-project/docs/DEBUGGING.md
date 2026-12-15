# Debugging Guide

## Quick Start

### Running a debug generation

**PowerShell (Windows)** — use environment variables to pass config:
```powershell
# Default run
npm run debug:generate

# Custom run — set env vars before calling npm
$env:GEN_THEME="tech automation factory"; $env:GEN_MC="1.20.1"; $env:GEN_LOADER="fabric"; $env:GEN_MOD_CAP="50"; $env:GEN_MODE="standard"; npm run debug:generate

# Clear env vars after you're done
Remove-Item Env:GEN_THEME, Env:GEN_MC, Env:GEN_LOADER, Env:GEN_MOD_CAP, Env:GEN_MODE
```

**Bash / macOS / Linux** — use `--flag=value` style (no spaces around `=`):
```bash
# Default run
npm run debug:generate

# Custom run
npm run debug:generate -- --theme="magic exploration dungeon" --mcVersion=1.20.1 --loader=fabric --modCap=50 --mode=standard
```

Outputs written to `docs/debug-runs/`:
- `run-YYYY-MM-DD-HH-MM-SS.log` — full console output with timestamps and log levels
- `run-YYYY-MM-DD-HH-MM-SS-report.json` — generation report (selected mods, conflicts, warnings)
- `run-YYYY-MM-DD-HH-MM-SS/<packname>.mrpack` — the generated pack (if successful)

### CLI flags

| Flag | Default | Description |
|------|---------|-------------|
| `--theme` | `"tech automation machinery"` | Theme string |
| `--mcVersion` | `1.20.1` | Minecraft version |
| `--loader` | `fabric` | `fabric` or `forge` |
| `--modCap` | `40` | Desired total mod count including dependencies |
| `--mode` | `safe` | `safe` (conservative) or `standard` (more candidates) |

### Running the dev server (for API testing)

```bash
npm run dev
# Server starts at http://localhost:3000
# Health check: GET http://localhost:3000/api/health
# Generate: POST http://localhost:3000/api/generate (requires auth + premium)
```

---

## Pipeline Steps

| Step | File | What it does | Most likely failure |
|------|------|---|---|
| 1 | `themeIntent.ts` | Parses theme string into pillars/secondary/banned/weightBias | None — pure keyword matching, no I/O |
| 2 | `catalogBuilder.ts` | Queries Modrinth (+ CurseForge if key set) for mods matching theme terms | Rate limiting (429), network timeout |
| 3 | `deterministicScoring.ts` | Scores each mod by semantic similarity, popularity, compatibility | None — pure function |
| 4 | `constraintSolver.ts` | Greedy mod selection with dependency resolution and conflict checking | Missing required dep on Modrinth, duplicate slug conflict |
| 5 | `replacementStrategy.ts` | Finds a substitute when a mod fails constraint solving | Returns null if no candidates remain |
| 6 | `catalogPackBuilder.ts` | Writes `modrinth.index.json` + `.mrpack` zip + `report.json` | Disk write failure, archiver error |

---

## Reading Log Files

Log line format:
```
[ISO-TIMESTAMP] [LEVEL] message
```

Useful search patterns (use Ctrl+F in your editor, or grep):

```bash
# All errors in a run
grep "\[ERROR\]" docs/debug-runs/run-YYYY-MM-DD-HH-MM-SS.log

# Rejected mods and reasons (from constraint solver)
grep "\[Solver\] Rejected" docs/debug-runs/run-YYYY-MM-DD-HH-MM-SS.log

# Rate limit events
grep "429\|Rate limit" docs/debug-runs/run-YYYY-MM-DD-HH-MM-SS.log

# Final result
grep "Done\|FAILED" docs/debug-runs/run-YYYY-MM-DD-HH-MM-SS.log

# Candidate pool size
grep "\[Generation\]" docs/debug-runs/run-YYYY-MM-DD-HH-MM-SS.log
```

---

## Common Errors

### `Invalid environment variables` or `process.exit`
**Cause:** `.env` file is missing or a required var is unset.
**Fix:** Copy `.env.example` to `.env`. See the env var table below.

### `Rate limited (429), waiting Ns`
**Cause:** Modrinth rate limit (300 req/min unauthenticated).
**Fix:** Set `MODRINTH_API_KEY` for higher limits. The client retries automatically — this is usually self-resolving.

### `[Solver] Rejected "mod-slug": Missing dependency modrinth:<id>`
**Cause:** A required dependency doesn't exist for this MC version + loader.
**Fix:** Normal behaviour — the mod is skipped. If too many are rejected, try a higher `--modCap` or `--mode standard`.

### Very low selected mod count (< 10)
**Cause:** Theme terms returned few compatible candidates, or most were rejected by the solver.
**Fix:** Check log for `[Solver] Rejected` lines and their reasons. Try a broader theme or bump `--modCap`.

### `Request timeout after 10000ms`
**Cause:** Modrinth API slow or unreachable.
**Fix:** Client retries up to 5 times. If persistent, check your network connection.

### Pack file not created / `Archive error`
**Cause:** Disk permission issue or archiver failure.
**Fix:** Check that `docs/debug-runs/` is writable. Look for `[ERROR]` lines near the end of the log.

---

## Environment Variables for the Debug Script

The debug script does not call any billing or auth endpoints directly, but `src/env.ts` validates all vars at import time. Required vars must be in `.env`:

| Variable | Required | Notes |
|----------|----------|-------|
| `ANTHROPIC_API_KEY` | Yes | Claude API (used by theme intent if LLM path enabled) |
| `SUPABASE_URL` | Yes | Validated at startup — not called by pipeline itself |
| `SUPABASE_ANON_KEY` | Yes | Same |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Same |
| `STRIPE_SECRET_KEY` | Yes* | Set to a placeholder like `sk_test_placeholder` |
| `STRIPE_WEBHOOK_SECRET` | Yes* | Set to `whsec_placeholder` |
| `STRIPE_PRICE_ID` | Yes* | Set to `price_placeholder` |
| `MODRINTH_API_KEY` | Recommended | Higher rate limits |
| `CURSEFORGE_API_KEY` | Optional | Enables CurseForge as a second mod source |

*Stripe keys are validated at startup but the debug script never calls any billing endpoints, so placeholder values work fine.

---

## Reading the Report JSON

```json
{
  "packName": "packcrafterai_tech_1.20.1",
  "theme": "tech automation",
  "mcVersion": "1.20.1",
  "loader": "fabric",
  "generatedAt": "2026-02-17T14:30:00.000Z",
  "mods": [
    { "slug": "sodium", "title": "Sodium", "isDependency": false, "source": "modrinth" }
  ],
  "conflicts": [],
  "warnings": []
}
```

Key fields to check:
- `mods.length` — total mods selected (includes resolved dependencies)
- `mods.filter(m => m.isDependency).length` — how many are pulled deps vs. primary picks
- `warnings` — non-fatal issues during pack build
- `conflicts` — detected conflicts (may not be blocking)

---

## Recommended Test Runs

Run these in order to stress-test the pipeline across different scenarios.

**Run 1 — Performance/safe** (best Modrinth coverage, minimal deps):
```powershell
$env:GEN_THEME="performance optimization"; $env:GEN_MC="1.20.1"; $env:GEN_LOADER="fabric"; $env:GEN_MOD_CAP="30"; $env:GEN_MODE="safe"; npm run debug:generate
```

**Run 2 — Tech/standard** (stresses dependency resolver and replacement strategy):
```powershell
$env:GEN_THEME="tech automation factory machine"; $env:GEN_MC="1.20.1"; $env:GEN_LOADER="fabric"; $env:GEN_MOD_CAP="50"; $env:GEN_MODE="standard"; npm run debug:generate
```

**Run 3 — Forge/magic** (hardest — fewer mods, deeper dependency chains):
```powershell
$env:GEN_THEME="magic adventure dungeon exploration"; $env:GEN_MC="1.20.1"; $env:GEN_LOADER="forge"; $env:GEN_MOD_CAP="40"; $env:GEN_MODE="safe"; npm run debug:generate
```

---

## Debug Run Directory Structure

```
docs/
  debug-runs/
    run-2026-02-17-14-30-00.log
    run-2026-02-17-14-30-00-report.json
    run-2026-02-17-14-30-00/
      packcrafterai_performance_1.20.1.mrpack
      packcrafterai_performance_1.20.1-report.json
  DEBUGGING.md
  error-log.md
```
