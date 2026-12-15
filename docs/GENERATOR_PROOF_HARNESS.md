# Generator Proof Harness

Step 2 establishes independent evidence for the rewritten generator. It does not select mods. It judges a complete proposed pack and refuses to launch one that fails static compatibility checks.

## Known-good fixture

The fixture contains 20 exact Modrinth versions for Minecraft Java 1.20.1 and Fabric Loader 0.16.14. Every entry records:

- Modrinth project and version IDs;
- exact file name and download URL;
- SHA-1 and SHA-512 hashes;
- byte size;
- supported game versions and loaders;
- client/server side metadata; and
- required, optional, embedded, and incompatible dependency declarations where present.

The snapshot was reviewed from Modrinth's public API on 2026-07-21 and is intentionally frozen. Provider changes therefore cannot silently change the fixture test.

Run the static proof and build its `.mrpack`:

```bash
npm run generator:proof
```

The generated fixture is written under `output/proof-fixture`, which is ignored by Git.

## Compatibility gate

`validatePackCompatibility()` returns all findings instead of stopping after the first error. A pack fails when any error exists.

Checks currently cover:

- Modrinth manifest structure;
- Minecraft, loader, loader version, and source;
- pinned version-to-file identity;
- SHA-1, SHA-512, download URL, and byte size;
- required dependency closure, including exact version IDs;
- declared incompatibilities and generator-owned curated conflicts;
- duplicate projects, versions, slugs, files, and downloads;
- safe `mods/*.jar` paths;
- client/server side metadata; and
- the dependency-inclusive target range.

Passing this gate means the pack is internally consistent with the metadata snapshot. It does not by itself prove that Minecraft starts.

## Launch gate

The launch harness performs these steps in a new empty workspace:

1. runs the compatibility gate;
2. downloads every server-capable file;
3. verifies its byte size and both hashes;
4. downloads the pinned Fabric server launcher;
5. creates an isolated local server with the EULA accepted and no public listening port;
6. starts Minecraft with Java 17;
7. fails on known Fabric, entrypoint, mixin, crash, timeout, or process errors;
8. waits for `Done (...)! For help, type "help"`;
9. sends `stop`; and
10. requires a clean exit code.

Run it with Java 17 installed:

```bash
npm run generator:launch-proof
```

Use an explicit Java runtime or workspace if needed:

```bash
npm run generator:launch-proof -- --java /path/to/java --workspace output/my-launch-proof
```

The workspace must be empty. The command writes the complete structured report, including the bounded log tail, to `launch-proof.json` inside that workspace.

## First live result

The pinned fixture passed a real launch on 2026-07-21:

- all 20 external files passed size, SHA-1, and SHA-512 verification;
- Fabric Loader 0.16.14 loaded Minecraft 1.20.1;
- the server reached the required ready milestone;
- the harness requested a graceful stop; and
- Java exited with code 0.

The observed ready line reported `Done (8.346s)!`. This timing is evidence from that run, not a performance requirement.

## Honest coverage boundary

This launch proof covers the Fabric dedicated-server path. It catches dependency, loader, common-code, server-entrypoint, mixin, data-pack, and world-start failures for server-capable contents. It does not exercise client-only mods, rendering, resource packs, shaders, or authenticated multiplayer behavior.

Before beta, generated packs still need representative client launch coverage. The reports must preserve this distinction instead of presenting a server proof as universal compatibility.
