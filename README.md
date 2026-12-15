# PackCrafter AI

PackCrafter is being reset around one goal: build a dependable Minecraft modpack generator that can prove a pack is compatible and can launch before it is delivered.

## First supported profile

- Minecraft Java 1.20.1 with Fabric
- Modrinth as the only catalog source
- `.mrpack` output and a diagnostic report
- Required dependencies count toward the requested mod total
- Invalid or unsatisfiable requests fail with evidence

The current implementation is a standalone TypeScript generator core with a fixed known-good pack, compatibility validator, and dedicated-server launch proof. It has no dependency on the former website, auth, billing, or hosted runtime.

## Start here

- [Project proposal and audit](docs/AUDIT.md)
- [Generator-first plan](docs/GENERATOR_FIRST_PLAN.md)
- [Core contract](docs/GENERATOR_CORE_CONTRACT.md)
- [Proof harness and launch evidence](docs/GENERATOR_PROOF_HARNESS.md)

## Commands

```bash
npm ci
npm run typecheck
npm test
npm run generator:plan -- --theme "cozy farming and exploration" --mods 40
npm run generator:proof
```

The real launch proof requires Java 17. Generated files go under `output/` and are ignored by Git.

## Archive

The previous website, waitlist, account/billing APIs, and project-level generation pipeline are preserved under [archive/legacy-project](archive/legacy-project/). Local generated outputs and build artifacts are preserved under `archive/legacy-project/generated/` and intentionally ignored by Git.
