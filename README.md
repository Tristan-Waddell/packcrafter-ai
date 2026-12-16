<img width="1280" height="320" alt="packcrafter-banner" src="https://github.com/user-attachments/assets/5ebc5105-6491-4e3c-a656-628910efb8c2" />


An experimental Minecraft modpack generator. Give it a theme and a mod count, and it creates a Modrinth pack for Minecraft Java 1.20.1 with Fabric.

## Get started

Requires Node.js 22, Java 17, and internet access.

```bash
npm ci
npm run build
npm link
packcrafter create --theme "cozy farming and exploration" --mods 40
```

Choose a target from 20 to 80 mods, including dependencies. The final pack may vary by 10%, up to a maximum of 80. Run `packcrafter create --help` for more options.

Packs and diagnostic reports are saved in `output/generated/` in your current directory. PackCrafter checks compatibility and attempts to launch a dedicated server, repairing some failures automatically. Use a pack when its report says `passed`. The server check does not verify client-only mods or rendering.

## Contributing

Run `npm run typecheck` and `npm test` before submitting changes. See the [contribution guide](docs/CONTRIBUTING.md), [code of conduct](docs/CODE_OF_CONDUCT.md), and [security policy](docs/SECURITY.md).

Licensed under the [MIT License](LICENSE). Third-party mods and game files have their own licenses.
