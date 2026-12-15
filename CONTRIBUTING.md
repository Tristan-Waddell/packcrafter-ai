# Contributing to PackCrafter

Contributions are welcome, including bug reports, documentation, compatibility findings, and code. Please read the [code of conduct](CODE_OF_CONDUCT.md). For security issues, use the process in [SECURITY.md](SECURITY.md).

## Before you start

PackCrafter's active scope is a local Minecraft Java 1.20.1 generator for Fabric and Modrinth. The previous application under `archive/legacy-project/` is reference material; active generator changes belong in `src/generator/` and `src/cli/`. See the [generator-first plan](docs/GENERATOR_FIRST_PLAN.md) for direction. For a large change or a new provider, loader, or Minecraft version, open an issue first so the approach can be discussed.

## Set up

Install Node.js 22, npm, and Java 17. From a clone of the repository:

```bash
npm ci
npm run typecheck
npm test
npm run build
```

To try the CLI, run `npm link` once and then `packcrafter create --theme "cozy farming and exploration" --mods 20`. The CLI uses the compiled files, so rebuild after editing TypeScript. Generation and the server launch check download files from Modrinth, Fabric, and Minecraft and may take several minutes. They create local files under `output/` by default. See the [README](README.md) for options and verification limits.

## Submit a change

1. Create a branch from the current development branch. Keep changes focused and explain their motivation.
2. Add or update tests when behavior changes, especially around dependency selection, compatibility, and repair. Prefer fixtures and injected services for repeatable checks.
3. Run `npm run typecheck`, `npm test`, and `npm run build`. For changes to the proof fixture, also run `npm run generator:proof`. If a live generation or launch is relevant, include the result and its coverage in the pull request.
4. Open a pull request describing the behavior before and after your change, how you tested it, and any known limitations. Link a related issue if there is one.

Don't commit generated packs, launch workspaces, secrets, or private logs. Remove sensitive information from reports before attaching them to an issue. PackCrafter's server launch proof does not cover client-only mods or rendering; describe that distinction when reporting a successful check.

By submitting a contribution, you agree that it can be distributed under the [MIT License](LICENSE). Only submit material you have the right to contribute. Third-party mods, game files, names, and artwork may have their own licenses and are not automatically covered by this repository's license.
