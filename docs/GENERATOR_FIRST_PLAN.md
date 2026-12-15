# Generator-First Plan

**Branch:** `dev`  
**Public state:** The waitlist landing page is live.  
**Only product priority:** A dependable Minecraft modpack generator.

No account, billing, editing, additional game, additional provider, or marketing work starts until the generator is ready for beta.

## First-release promise

Given a theme and a target number of mods, PackCrafter produces a valid Modrinth pack for the single supported profile below or rejects the request with an honest explanation.

- Minecraft Java Edition
- Minecraft `1.20.1`
- Fabric
- Modrinth only
- `.mrpack` output plus a diagnostic report
- Required dependencies count toward the requested total
- Final count must be within ±10% of the target
- An unsatisfiable request fails; the generator never pads, exceeds the range, or publishes a knowingly invalid pack

The executable source of truth is `src/generator/contract.ts`. See [GENERATOR_CORE_CONTRACT.md](./GENERATOR_CORE_CONTRACT.md) for the handoff details.

## Build order

### 1. Lock the core contract — complete

- [x] Define the one supported game/version/loader/source combination.
- [x] Define exact mod-count semantics, including required dependencies.
- [x] Reject unsupported inputs with stable error codes.
- [x] Create a standalone core boundary with no website, database, credential, or deployment dependency.
- [x] Add a local CLI that validates requests against the contract.
- [x] Add focused contract tests.

The old generator remains in place only as reference material. New generator work belongs under `src/generator` and must not import the old pipeline wholesale.

### 2. Build the proof harness first — complete

Before writing the new selection algorithm, define what “working” means in executable checks.

- [x] Create a reviewed, known-good Fabric 1.20.1 pack fixture with 20 pinned Modrinth versions.
- [x] Build a compatibility validator for manifest shape, exact files and hashes, loader/version support, required dependency closure, declared incompatibilities, duplicate files, safe paths, side metadata, and final count range.
- [x] Build a repeatable launch runner that installs the server-capable pack contents in an isolated workspace.
- [x] Require the exact Fabric dedicated-server ready marker and a clean shutdown.
- [x] Return structured compatibility and launch evidence.
- [x] Prove the fixture with a real Minecraft 1.20.1 launch on 2026-07-21.

The current launch coverage is deliberately named `fabric-dedicated-server`; it does not claim to prove graphical client rendering. See [GENERATOR_PROOF_HARNESS.md](./GENERATOR_PROOF_HARNESS.md).

### 3. Build a version-level Modrinth catalog — in progress

- [x] Add an injectable, bounded-concurrency Modrinth search/version adapter.
- [x] Preserve exact version/file identity, hashes, release channel, side metadata, and required/optional/incompatible/embedded dependencies (including external filenames).
- [x] Add fixture-backed parsing and adapter contract coverage.
- [ ] Capture a stable, reviewed catalog snapshot for deterministic selection.

- Treat a specific project version and file as the selectable unit, not a project.
- Preserve project ID, version ID, file name, URL, hashes, size, release type, supported game versions/loaders, side metadata, and every dependency declaration.
- Resolve `version_id`-only dependency declarations instead of dropping them.
- Use recorded Modrinth fixtures for deterministic tests and a cache/snapshot for live runs.
- Keep the provider behind an interface so tests do not need network access.

### 4. Build the compatibility solver — in progress

- [x] Add atomic required-dependency closure selection with exact version matching when version IDs are supplied.
- [x] Reject unresolved edges, duplicate project versions, declared incompatibilities, curated conflicts, and closures above the hard maximum.
- [x] Return an explicit unsatisfiable result when selection cannot reach the accepted minimum.
- [x] Add fixture-backed tests for closure, cycles, count boundaries, and conflict behavior.
- [ ] Replace the current theme-token ranking heuristic with the validated structured-intent scorer below.

- Interpret the theme into a versioned, validated intent object.
- Score exact versions, with deterministic tie-breaking and recorded reasons.
- Add a candidate only with its complete required-dependency closure.
- Treat incompatible edges, curated conflicts, loader/version mismatch, duplicate files, and unresolved dependencies as hard failures.
- Enforce the final dependency-inclusive count range atomically.
- Return a clear unsatisfiable result when no valid solution exists.

### 5. Build and verify the artifact

- Produce a schema-valid `modrinth.index.json` and `.mrpack` safely and atomically.
- Produce an accurate report containing versions, files, dependency edges, selection reasons, exclusions, substitutions, and validation evidence.
- Run the compatibility validator on the final archive.
- Run the launch check on representative generated packs.
- Never label or publish an artifact as complete when either required gate fails.

### 6. Finish the local end-to-end generator

- Extend the standalone CLI from contract validation to full local generation.
- Add representative golden themes and failure cases.
- Make fixture-backed checks required on every generator change.
- Add a broader scheduled run against live Modrinth data.

At this point internal human testing can begin. Automated compatibility and launch evidence comes first.

### 7. Add product delivery only after the core works

- Run generation as a durable background job rather than a long web request.
- Persist real progress, attempts, errors, and validation results.
- Store packs and reports in private durable object storage.
- Provide controlled downloads that survive deployments.
- Connect the web UI only to the new generator facade; do not revive the legacy route.

## Beta gate

- [ ] A version/file-level dependency graph is used throughout.
- [ ] Every required dependency resolves or generation fails.
- [ ] Declared incompatibilities and curated conflicts are enforced.
- [ ] The final dependency-inclusive mod count is within ±10%.
- [ ] The archive and report pass automated compatibility validation.
- [ ] Representative generated packs pass the automated launch milestone.
- [ ] Failures return useful evidence instead of broken downloads.
- [ ] Generation jobs and artifacts survive restarts and deployments.
- [ ] Internal testing shows the requested themes are reflected meaningfully.

## Explicitly deferred

- Forge, NeoForge, Quilt, or additional Minecraft versions
- CurseForge or other mod sources
- Other games
- Pack editing
- Accounts, subscriptions, and billing
- Nonessential website work

Expansion begins only after reviewing real compatibility results, launch results, and a small internal test set from this one supported profile.
