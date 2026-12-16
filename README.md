<img width="1280" height="320" alt="packcrafter-banner" src="https://github.com/user-attachments/assets/5ebc5105-6491-4e3c-a656-628910efb8c2" />


PackCrafter is an experimental, local-first Minecraft modpack generator. It selects mods for a theme, builds a Modrinth pack, and checks whether its server starts. Contributions are welcome.

## First supported profile

- Minecraft Java 1.20.1 with Fabric
- Modrinth as the only catalog source
- `.mrpack` output and a diagnostic report
- Required dependencies count toward the requested mod total
- Invalid or unsatisfiable requests fail with evidence

The active project is a standalone TypeScript CLI and generator with a compatibility validator and dedicated-server launch check. It does not depend on the former website, authentication, billing, or hosted runtime. Generated packs are experimental: the launch check does not exercise the graphical client or client-only mods.

## Start here

- [Project proposal and audit](docs/AUDIT.md)
- [Generator-first plan](docs/GENERATOR_FIRST_PLAN.md)
- [Core contract](docs/GENERATOR_CORE_CONTRACT.md)
- [Proof harness and launch evidence](docs/GENERATOR_PROOF_HARNESS.md)

## Commands

Requirements: Node.js 22, npm, Java 17, and internet access for generation and the launch check. The fixture-based unit tests run without live catalog access.

```bash
npm ci
npm run build
npm link
packcrafter create --theme "cozy farming and exploration" --mods 40
npm run typecheck
npm test
npm run generator:plan -- --theme "cozy farming and exploration" --mods 40
npm run generator:generate -- --theme "cozy farming and exploration" --mods 40
npm run generator:proof
```

The real launch proof requires Java 17. Generated files go under `output/` and are ignored by Git.

## Generate and verify a pack

Run `npm ci`, `npm run build`, and `npm link` once from the repository to install the local `packcrafter` command. Then run `packcrafter create --theme "cozy farming and exploration" --mods 40` from any directory. Run `npm run build` again after changing the TypeScript source; the linked command uses the compiled output. The count must be a whole number from 20 to 120 and includes required dependencies; the final count can vary by up to 10%. The command needs internet access and Java 17. Use `--java "C:\path\to\java.exe"` to select Java and `--output output/my-packs` to choose the output directory. By default, output goes under `output/generated` in the directory where you run the command.

The command looks up the latest stable Fabric Loader for the supported Minecraft version, searches Modrinth, resolves catalog dependencies, and checks compatibility. It starts an isolated Fabric server to verify it reaches the ready milestone and shuts down cleanly. If Fabric suggests installing or replacing a mod, the generator attempts repairs and can launch up to eight times by default (`--attempts` accepts 1–50). When a startup crash identifies one selected mod, it can try another version or remove the mod if the remaining pack still meets its constraints. A retry may test a different version of the same required project when Fabric's suggestion conflicts with an exact Modrinth version pin; this is recorded as a warning and the pack still has to pass the launch check. Repairs may be unavailable, ambiguous, repeated, or violate the pack's count or other compatibility constraints; in that case the run fails with diagnostics. Each attempt has its own workspace and log. The report records the selected loader, attempts, and applied repairs.

Every generated pack includes the Fabric baseline: Sodium, Lithium, FerriteCore, Indium, Iris, Mod Menu, Just Enough Items (JEI), Xaero's Minimap, and Odyssey Quests. These mods and their dependencies count toward the requested total. If a required baseline cannot be resolved or verified, generation fails rather than silently omitting it. Client-only baseline mods are excluded from the dedicated-server launch check.

Progress and report locations appear on stderr; the result is JSON on stdout. A successful run exits with code 0. Any failed gate exits nonzero. Each run writes a JSON report, including selection rejections, compatibility findings, and launch findings where available. When a server process starts, a separate `.server.log` contains the last 128 KiB of its output; the report also contains that log tail. Preparation errors appear in the report's `error` field. A failed launch can leave a draft `.mrpack` on disk: use it only if the report's status is `passed`.

The launch check covers the dedicated server, not the graphical client or client-only mods. `npm run generator:proof` checks the fixed known-good fixture, while `npm run generator:launch-proof` launches that fixture; neither command verifies a newly generated pack. Use `packcrafter create --help` for command options.

## Archive

The previous website, waitlist, account/billing APIs, and project-level generation pipeline are preserved under [archive/legacy-project](archive/legacy-project/). Local generated outputs and build artifacts are preserved under `archive/legacy-project/generated/` and intentionally ignored by Git.

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks, and pull requests, [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community expectations, and [SECURITY.md](SECURITY.md) for vulnerability reporting.

PackCrafter is available under the [MIT License](LICENSE). Third-party mods, Minecraft files, names, and artwork may be subject to their own licenses.
