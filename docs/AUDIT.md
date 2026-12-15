# PackCrafter AI Repository Audit

**Audit date:** 2026-07-20  
**Audited goal:** AI-powered Minecraft modpack generation  
**Overall assessment:** Not production-ready. The project compiles and its unit tests pass after a clean dependency install, but the active generation path does not provide enough compatibility guarantees to reliably create launchable packs. There is also a critical authorization flaw in the billing schema.

This audit treats the repository as the source of truth. Existing README and implementation-status claims were not assumed to be accurate.

## Executive summary

The repository has a useful skeleton: a typed TypeScript backend, a deterministic catalog/scoring/solver pipeline, Modrinth pack creation, authentication, job records, and a functional static UI. The current implementation nevertheless fails the core product promise for structural reasons:

1. The active solver loses exact version dependency information, ignores declared incompatibilities and configured conflict pairs, and does not validate its final result.
2. The jobs API is synchronous and stores artifacts on an ephemeral local filesystem. The polling route gives the appearance of a worker system that does not exist.
3. The AI step only rewrites the input string. Theme interpretation is then a small keyword table, so many normal-language requests collapse to generic exploration packs.
4. An authenticated Supabase user can update every column in their own `profiles` row, including `premium_enabled` and Stripe identifiers. The comment says billing fields are excluded, but the policy does not enforce that.
5. Deployment configuration omits environment variables that startup requires, so the declared Render deployment cannot boot as written.

The recommended approach is to stabilize a narrow Modrinth-only vertical slice first: one Minecraft version, one loader, asynchronous jobs, version-aware dependency closure, conflict validation, durable artifacts, and an automated launcher smoke test. Billing and broad catalog support should remain out of the critical path until pack generation is trustworthy.

## Project reset proposal — draft (2026-10-08)

### Proposal

Reset the active repository around a dependable Minecraft modpack generator. The first release should be a local-first, credential-free vertical slice for Minecraft Java 1.20.1, Fabric, and Modrinth. It accepts a theme and target mod count, resolves exact version-level dependencies, validates the completed `.mrpack`, and only reports success when the configured launch proof passes. Unsupported or unsatisfiable requests should fail with useful diagnostics.

### Product boundary

The active project will focus on the generator core, deterministic catalog and solver workflow, artifact/report creation, compatibility validation, and automated launch evidence. A CLI is the first product interface. A hosted API, accounts, billing, website, additional providers, loaders, game versions, and games are deferred until the local generator meets its compatibility and launch gates.

### Reset and preservation

The previous website, waitlist, account/billing implementation, older project-level generation pipeline, and their deployment/debug artifacts have been moved under `archive/legacy-project/`. The isolated `src/generator/` implementation, fixed known-good fixture, launch harness, generator CLI, and their current plan/contract/proof documentation remain active. The archive is reference material; new work should not import its runtime modules into the generator.

### Proposed sequence

1. Build a version-level Modrinth catalog adapter backed by recorded fixtures and a reproducible snapshot.
2. Implement structured theme intent and a deterministic solver that commits candidates with their complete required-dependency closures.
3. Enforce incompatible edges, curated conflicts, side metadata, and the dependency-inclusive count range.
4. Produce a diagnostic report and `.mrpack`, then run both compatibility and launch gates before success.
5. Add golden theme cases and repeatable end-to-end checks; only after these pass, propose durable jobs and a user-facing delivery surface.

### First-release exit criteria

- Every selected artifact is pinned to an exact compatible version and file.
- Every required dependency resolves; all declared and curated conflicts are rejected.
- Final pack size obeys the agreed dependency-inclusive count range.
- Manifest, archive paths, file hashes, and report pass the compatibility validator.
- Representative generated packs pass the supported launch milestone; the report states the limits of server-only proof.
- Fixture-backed generation is deterministic and works without hosted-service credentials.

This proposal carries forward the tested contract and proof harness, while treating the old app and generation runtime as archived reference. The detailed implementation steps remain in [the generator-first plan](GENERATOR_FIRST_PLAN.md).

**Progress:** The version-level catalog and first selection pass are underway. The injectable Modrinth adapter searches only the locked profile, preserves exact version/file and dependency metadata, and can fetch missing dependency candidates. The selection pass adds required-dependency closures atomically and rejects conflicts and count-limit violations. Fixture coverage, a stable snapshot, structured intent, manifest/report building, and end-to-end generated-pack launch proof remain outstanding; these modules are not yet a production-ready generation workflow.

## What was verified

| Check | Result | Notes |
|---|---:|---|
| `npm ci` | Pass | Clean install completed; npm reported 14 total vulnerabilities including 1 critical across dev and production dependencies. |
| `npm run build` | Pass | TypeScript compiles. |
| `npm test` | Pass | 63 tests across 6 files. Most are isolated unit tests; they do not establish that a generated pack launches. |
| `npm run lint` | Fail | `eslint: command not found`; ESLint is referenced by the script but is not a dependency and no configuration is present. |
| `npm audit --omit=dev` | Fail | 9 production vulnerabilities: 6 high and 3 moderate at audit time. Fixes were reported as available. |
| `npm start` without local secrets | Fail | Expectedly fails environment validation. More importantly, local generation is unnecessarily coupled to Supabase and Stripe configuration. |
| End-to-end generation | Not run | No local `.env` or service credentials were available. The repository has no credential-free fixture/cassette mode. |

Passing unit tests should not be interpreted as a working product. A large, well-tested `DependencyResolverV2` is not imported by the active generation pipeline; production uses the much smaller `constraintSolver.ts` implementation instead.

## Current runtime flow

```text
Browser POST /api/generate
  -> authenticate with Supabase
  -> check profiles.premium_enabled
  -> insert job, immediately mark processing
  -> block the HTTP request while generation runs
     -> ask Claude to shorten the theme string
     -> map keywords to a fixed intent profile
     -> query Modrinth and optionally CurseForge
     -> score candidates with token overlap/popularity
     -> greedily add mods and required dependencies
     -> write a minimal .mrpack ZIP to local disk
  -> mark job completed
  -> return a local download URL
```

There is no queue, worker, retryable job execution, cancellation, progress persistence, object storage, or recovery after a process restart.

## Findings by severity

### P0 — Fix before exposing the application

#### 1. Premium access can be self-granted

The migration creates an UPDATE policy on `profiles` that checks only row ownership. PostgreSQL RLS controls rows, not individual columns. An authenticated user can therefore update `premium_enabled`, `stripe_customer_id`, `stripe_subscription_id`, `stripe_price_id`, and `premium_since` through the Supabase API.

**Impact:** Complete paywall bypass and billing-data tampering.

**Fix:** Revoke authenticated UPDATE access to the table, or grant UPDATE only on an explicit safe column list. Prefer server-owned billing columns in a separate private table. Add an integration test proving a user JWT cannot mutate premium or Stripe state. Also make webhook updates transactional and fail/retry when database writes fail.

#### 2. Dependency resolution discards version identity and version-specific constraints

`CatalogMod` stores a project ID and chosen file but no real version ID. Modrinth dependencies are normalized to only `projectId` and `dependencyType`; dependencies that contain only `version_id` are dropped. When resolving a dependency, the provider independently chooses its preferred compatible version rather than honoring the parent version's requested dependency version.

**Impact:** The manifest can contain individually compatible files that are mutually incompatible. Required dependencies can silently disappear.

**Fix:** Make the selected artifact/version the primary catalog entity. Preserve `versionId`, exact dependency `versionId`, project ID, file ID, hashes, release type, and version constraints. Resolve the graph at version level, not project level. Reject any unresolved required edge.

#### 3. Conflicts are not enforced by the active solver

The active solver's `wouldConflict` function only detects duplicate slugs. It does not evaluate Modrinth `incompatible` dependencies or the configured conflict pairs. Those helpers are used only by legacy/dead code. API metadata hard-codes `conflictsDetected: 0`, and generated reports always contain empty conflict and warning arrays.

**Impact:** Known-bad combinations are emitted while reports claim that no conflict was found.

**Fix:** Consolidate on one resolver. Treat declared incompatible edges and curated conflict rules as hard constraints. Validate both directions whenever a candidate or dependency is added, and run a separate final graph validator before artifact publication.

#### 4. There is no proof that a generated pack launches

Tests validate mapping and local algorithms with mocks. They do not generate against a recorded catalog, validate the ZIP against a schema, import into a launcher, start Minecraft, or inspect a launch log. Some legacy tests explicitly expect a primary mod with missing dependencies to be retained as incomplete, which is contrary to the product's reliability goal even though that resolver is currently unused.

**Impact:** Regressions can pass CI while every real pack is broken.

**Fix:** Add a fixture-based end-to-end test and a nightly live test. At minimum: generate a small known pack, validate `modrinth.index.json`, verify every URL/hash, import it into a headless-compatible launcher workflow, and confirm the game reaches a stable startup marker. Never publish a pack whose final validator fails.

### P1 — Required for a reliable first release

#### 5. “Jobs” are synchronous request handlers

`POST /api/generate` creates and updates a job but awaits the entire network-heavy generation process before responding. Modrinth retries alone can wait for many tens of seconds. Client progress is simulated with timers. The GET polling endpoint does not make generation asynchronous.

**Impact:** HTTP/proxy timeouts, duplicate requests, lost work on deploy, poor concurrency, and no retry or cancellation semantics.

**Fix:** Return `202 Accepted` immediately after enqueueing. Run generation in a separate worker using a durable queue (for example, Postgres-backed jobs initially). Add leases/heartbeats, attempt counts, structured failure codes, cancellation, idempotency keys, and persisted progress stages.

#### 6. Artifacts are stored on ephemeral local disk

Generated packs and reports live under `output/<userId>`. A restart or multi-instance deployment makes completed job downloads disappear. Account deletion also does not remove these files.

**Fix:** Upload the pack and report to private object storage, store an object key plus checksum/size, and issue short-lived signed URLs after ownership checks. Add retention and deletion policies.

#### 7. Solver count limits and “forced” mods are not hard constraints

The loop checks the cap before adding a candidate but never checks the size of the candidate's full dependency closure. One inclusion can exceed the tolerance substantially. A forced baseline mod that cannot resolve is logged and omitted, contradicting the “must include” contract. There is no minimum-count failure condition.

**Fix:** Evaluate each candidate as an atomic closure before committing it. Reject closures above the remaining budget, distinguish required from preferred baseline mods, and return an explicit unsatisfiable result when hard constraints cannot be met. Define whether `modCap` is a target, maximum, or range and enforce that meaning consistently.

#### 8. Theme understanding is too shallow for the mission

Claude is used only to return a short string. A fixed table recognizes eight themes, after which scoring looks for exact token matches. Negation is broken: tokenization removes two-letter `no`, while the banned-term logic only looks for tokens beginning with `no`. Requests such as “no magic,” nuanced themes, desired/undesired mechanics, pack intensity, multiplayer/server needs, and client-side preferences are not represented.

**Fix:** Have the model return a versioned, Zod-validated intent object containing positive mechanics, exclusions, priorities, audience, performance preference, progression style, difficulty, client/server scope, and confidence. Use a deterministic fallback parser. Preserve the original request and interpreted intent in the report. Treat prompt content as untrusted and use a system instruction plus strict structured output.

#### 9. Candidate retrieval is narrow, slow, and not reproducible

Search is performed sequentially for every provider and term. Results depend on live rankings and “latest” files, with no catalog snapshot, cache, or generation seed. A shared “seen project” set crosses providers even though provider project ID namespaces are unrelated. CurseForge compatibility is inferred from search parameters and the selected file is chosen from `latestFiles` rather than a loader-verified file query.

**Fix:** Start with Modrinth only and build a cached catalog snapshot keyed by game version/loader. Batch and parallelize within rate limits, store source response/version timestamps, and use deterministic tie-breakers. Add CurseForge later behind provider contract tests and distribution-policy checks.

#### 10. Deployment configuration cannot satisfy startup validation

Production startup requires Stripe keys, `STRIPE_PRICE_ID`, and `APP_BASE_URL`. `render.yaml` declares none of those. It also omits the optional CurseForge key while the project advertises dual-source behavior.

**Fix:** Make feature dependencies conditional: generation should be runnable without billing, and billing routes should be enabled only when configured. Add the actually required production variables to deployment configuration. Add a deployment smoke test that boots the built artifact and checks readiness.

#### 11. Health and readiness are conflated

The health endpoint reports OK based only on process uptime and reaches back into the server entrypoint via a runtime `require`, creating a circular dependency. It does not check database connectivity, storage, queue health, or worker availability.

**Fix:** Separate `/health/live` from `/health/ready`. Keep start time in a dependency-free module. Readiness should verify required configured dependencies with short timeouts and expose only safe status information.

### P2 — Quality, maintainability, and product cleanup

#### 12. Reports contain incorrect data

The report uses a namespaced project ID as `versionId`, marks a mod as a dependency when that mod has any dependencies of its own, marks every baseline as false, and emits empty warnings/conflicts. The `.mrpack` does not set per-file client/server environment metadata despite catalog side information being available.

**Fix:** Carry provenance through solver state: role (`primary`, `required_dependency`, `baseline`), parent edges, score breakdown, chosen version/file IDs, rejection reasons, substitutions, warnings, and validation results. Derive manifest `env` from verified side metadata.

#### 13. Pack building lacks final safety checks

The builder does not detect duplicate target filenames, missing hashes, empty/invalid download URLs, unsafe paths, duplicate projects, an empty pack, invalid loader versions, or archive stream failures on the output stream. File I/O is partly synchronous inside request processing.

**Fix:** Validate a typed manifest before archiving, require supported hashes, ensure unique normalized paths, verify the ZIP after creation, handle both output and archive errors, write atomically, and clean partial files on failure.

#### 14. Environment configuration is globally coupled

Importing `env.ts` immediately requires Anthropic, Supabase, and Stripe configuration, even when only a pure generation or test module is needed. The default `NODE_ENV` is production. The sample environment file omits `APP_BASE_URL`, `ALLOWED_ORIGIN`, and `CURSEFORGE_API_KEY` even though code references them.

**Fix:** Split config by subsystem, validate at composition-root startup, and inject clients into services. Provide a local mode with no auth/billing and recorded provider fixtures. Keep production fail-fast behavior only for enabled features.

#### 15. Dependency hygiene and linting are broken

The lint script cannot run because ESLint is undeclared. TypeScript and type packages are production dependencies rather than build/dev dependencies. The production tree has known high-severity advisories, and several packages are materially behind current releases.

**Fix:** Add ESLint with TypeScript rules, move build-only packages to dev dependencies, update direct dependencies in controlled groups, run `npm audit` in CI with an explicit policy, and use a supported pinned Node LTS rather than `>=18`.

#### 16. Tests overrepresent dead code and underrepresent boundaries

About half of the test cases target the unused 1,276-line legacy dependency resolver. There are no API route tests, auth/RLS tests, queue tests, provider contract fixtures, real report assertions, startup tests, or frontend tests.

**Fix:** Delete or quarantine the unused pipeline after selecting one implementation. Shift coverage toward invariants and boundaries: version-specific dependency closure, incompatibilities, cap behavior, pack schema, storage ownership, billing authorization, webhook idempotency, and full request-to-artifact flow.

#### 17. Frontend code is duplicated and misleading

Large inline scripts and auth/menu logic are repeated across static pages. Generation holds one long request open and displays simulated progress. History exposes an edit workflow whose backend intentionally fails; it then redirects to a generation page that has no job polling logic for the query parameter.

**Fix:** Remove unfinished features from the UI, extract shared modules/components, render real persisted progress, add accessible error/status states, and adopt a minimal bundler/test setup. A full framework migration is optional and should follow backend stabilization.

#### 18. Logging and operational controls need redesign

The code logs user IDs, emails, full theme text, mod lists, and numerous free-form messages. There are no request IDs, job correlation fields, log levels, metrics, tracing, external-call budgets, or cleanup/retention jobs. Rate limiting is global per IP and applies the same policy to cheap reads, downloads, webhooks, and expensive generation.

**Fix:** Use structured logs with request/job IDs and redaction, metrics for each pipeline stage, per-user generation quotas, route-specific limits, concurrency controls, and external-call budgets. Exclude Stripe webhooks from inappropriate general throttling and rely on signature verification plus webhook-specific protections.

#### 19. Billing webhook handling is not robust

Events are not recorded for idempotency, database update errors are generally ignored, and the endpoint can acknowledge an event even when state was not persisted. Premium access relies on a mutable cached boolean rather than a clearly reconciled subscription entitlement.

**Fix:** Store processed Stripe event IDs, process each event transactionally, check every database result, return a retryable error on transient failure, and add a periodic reconciliation job. Define entitlement rules explicitly, especially for `past_due`.

## Recommended target architecture

Keep the first reliable version intentionally small:

```text
API
  POST /generations -> validate -> persist -> enqueue -> 202
  GET /generations/:id -> persisted status/progress/result
  GET /generations/:id/download -> ownership -> signed object URL

Worker
  intent parser -> catalog snapshot -> version-level scorer/solver
  -> final graph validator -> manifest validator -> object storage

Infrastructure
  Postgres/Supabase: users, jobs, job attempts, Stripe event ledger
  Private object storage: .mrpack and report artifacts
  Queue: Postgres-backed initially; dedicated queue only when scale requires it
```

Core domain types should be redesigned around immutable selected versions:

- `Project`: descriptive catalog metadata.
- `ProjectVersion`: source version ID, supported Minecraft versions/loaders, release type, file, and dependency declarations.
- `DependencyRequirement`: project ID and/or exact version ID, type, and source.
- `SelectionNode`: chosen version plus role and scoring provenance.
- `SelectionGraph`: nodes, typed edges, rejected candidates, and hard/soft constraint outcomes.
- `GenerationIntent`: validated structured interpretation of the user's request.

External providers, LLMs, storage, queue, clock, and ID generation should be injected interfaces. This makes deterministic fixture tests possible without service credentials.

## Prioritized recovery roadmap

### Phase 0 — Security containment (1–2 days)

- Add a migration that prevents users from changing billing/entitlement fields.
- Rotate/review Supabase service-role and Stripe secrets if this schema has ever been deployed publicly.
- Disable generation billing claims until the authorization test passes.
- Update vulnerable runtime dependencies and add a functioning lint configuration.

**Exit criteria:** A test using an authenticated non-service client cannot change premium/Stripe fields; build, typecheck, test, lint, and the agreed audit threshold pass in CI.

### Phase 1 — One trustworthy generator (1–2 weeks)

- Support only Modrinth + Fabric + one high-support Minecraft version initially.
- Replace project-level resolution with version-level dependency graph resolution.
- Enforce required and incompatible edges, curated conflicts, unique files, side metadata, and a hard final validator.
- Make intent structured and test fallback behavior.
- Produce an accurate diagnostic report.
- Add recorded provider fixtures and one end-to-end golden pack test.

**Exit criteria:** A fixed suite of representative themes produces deterministic, schema-valid packs; every required edge resolves; every configured conflict is absent; packs launch successfully in automated smoke tests.

### Phase 2 — Durable asynchronous product flow (about 1 week)

- Add queue/worker semantics and return `202` from generation creation.
- Persist attempts, progress, errors, and heartbeats.
- Store artifacts privately in object storage and serve signed downloads.
- Update the UI to poll real state; remove simulated progress and unfinished editing.

**Exit criteria:** Jobs survive API/worker restarts, duplicate submissions are idempotent, artifacts remain downloadable across deploys, and stalled jobs are recoverable.

### Phase 3 — Product breadth (ongoing)

- Expand version and Forge support using the same compatibility test matrix.
- Add CurseForge only after provider and licensing/distribution tests pass.
- Reintroduce editing as a new generation request that modifies structured intent, not an in-place opaque artifact mutation.
- Add observability, quotas, retention, admin diagnostics, and cost controls.

**Exit criteria:** Each new loader/version/provider has a supported compatibility matrix and launch-smoke coverage before being shown in the UI.

## Suggested CI gates

Every pull request should run:

1. Clean lockfile install on a pinned Node LTS.
2. Formatting, lint, typecheck, and unit tests.
3. Database migration lint plus local Supabase authorization tests.
4. Provider contract tests using recorded fixtures.
5. Deterministic request-to-`.mrpack` integration test.
6. Manifest schema, hash, dependency-closure, conflict, and ZIP validation.
7. Dependency vulnerability and secret scanning.

Nightly or pre-release CI should additionally run live provider tests and launch a small generated pack.

## What should be kept

- TypeScript strict mode and Zod at input boundaries.
- The separation of intent, catalog, scoring, solving, and pack building as conceptual stages.
- Modrinth's reference-based `.mrpack` format rather than redistributing JAR contents.
- Per-user ownership checks on application download routes.
- Pure scoring/manifest functions where practical.
- The existing mock-heavy tests as a starting point, after removing tests for code that is not in the production path.

## Definition of “working” for this project

The project should not be called working merely because it emits a `.mrpack`. A generation is successful only when:

- the requested Minecraft version and loader are supported;
- the interpreted intent is visible and materially affects selection;
- every selected file has a verified compatible version, loader, URL, size, and hash;
- every required dependency is present at a compatible version;
- no declared or curated incompatibility is present;
- the total count obeys the documented contract;
- the manifest and archive pass validation;
- the artifact is durable and access-controlled;
- the pack reaches a defined launcher/game startup milestone;
- failures are persisted with actionable, non-sensitive diagnostics.

Until those conditions are automated, the system should describe output as an experimental draft rather than a reliable generated modpack.
