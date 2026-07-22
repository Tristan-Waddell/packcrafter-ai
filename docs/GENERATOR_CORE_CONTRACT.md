# Generator Core Contract

This document is the implementation handoff for step 1 of the generator-first plan. The TypeScript contract in `src/generator/contract.ts` is authoritative if this document ever drifts.

## Locked decisions

| Concern | First supported value |
|---|---|
| Game | Minecraft |
| Edition | Java |
| Minecraft version | `1.20.1` |
| Loader | Fabric |
| Fabric Loader version | `0.16.14` |
| Catalog source | Modrinth |
| Artifact | `.mrpack` with a diagnostic report |
| User input | Theme and target total mod count |
| Target limits | 20–120 |
| Accepted result | Within ±10% of target |
| Dependency counting | Every included required dependency counts |
| Unsatisfied result | Reject with evidence |

For integer targets, the accepted minimum rounds up and the maximum rounds down. A target of 35 therefore accepts 32–38 total mods. This avoids quietly widening the agreed tolerance.

## Contract behavior

`createGenerationSpecification()` normalizes a request into an immutable specification. The specification is deterministic: it performs no network, file, environment, database, website, or LLM work.

Unsupported values are never silently converted:

| Example | Error code |
|---|---|
| Another game | `UNSUPPORTED_GAME` |
| Bedrock | `UNSUPPORTED_MINECRAFT_EDITION` |
| Minecraft 1.21.1 | `UNSUPPORTED_MINECRAFT_VERSION` |
| Forge | `UNSUPPORTED_LOADER` |
| CurseForge | `UNSUPPORTED_SOURCE` |
| Invalid count | `INVALID_MOD_COUNT` |

Every accepted specification also carries the two release gates: final compatibility validation and an automated launch check. Later code cannot honestly call a pack release-ready without evidence from both.

## Architecture boundary

New work belongs under `src/generator` and should follow this dependency direction:

```text
CLI / future worker / future API
              |
              v
       generator facade
              |
       application workflow
              |
     pure domain + interfaces
              ^
              |
 Modrinth / filesystem / launch adapters
```

The core must not import Express, Neon, Supabase, Stripe, Vercel configuration, environment parsing, or the legacy `src/services` generator. External systems should implement small injected interfaces. This keeps local and fixture-backed generation possible without credentials.

The existing pipeline can be mined for test cases, conflict knowledge, and provider edge cases, but should not become the foundation of the rewrite. Its project-level model is incompatible with the new exact-version requirement.

## Local contract check

```bash
npm run generator:plan -- --theme "cozy farming and exploration" --mods 40
```

The command prints the normalized specification as JSON. It exits with code 2 and a stable structured error when the request falls outside the supported profile.

## Next coding task

Step 2 should begin with a known-good handcrafted `.mrpack`, not a selection algorithm. Define typed compatibility findings and a validator that can prove the fixture has:

1. a valid Modrinth manifest;
2. exact files with supported hashes;
3. Fabric 1.20.1 compatibility;
4. a complete required-dependency graph;
5. no declared or curated conflicts;
6. unique safe archive paths; and
7. a dependency-inclusive total within its specification.

In parallel with that validator, establish the smallest reproducible launch harness and its precise success marker. Once the known-good fixture passes both gates, the new generator has an objective target to satisfy.

## Step 1 acceptance evidence

- The project typechecks and builds.
- Contract tests cover the supported profile, normalization, count boundaries, unsupported values, and immutability.
- The CLI accepts the supported request and clearly rejects unsupported versions, loaders, and sources.
- Importing the generator contract requires no application secrets or running services.

## Step 2 status

The proof harness described above is complete. Its implementation and live evidence are documented in [GENERATOR_PROOF_HARNESS.md](./GENERATOR_PROOF_HARNESS.md). The next coding task is the version-level Modrinth catalog in step 3.
