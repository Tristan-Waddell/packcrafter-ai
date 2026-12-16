<img width="1280" height="320" alt="packcrafter-banner" src="https://github.com/user-attachments/assets/5ebc5105-6491-4e3c-a656-628910efb8c2" />
packcrafter.ai is a Minecraft modpack generator.
You describe your modpack, and you get a verified working output!

## Installation & Usage

Requires Node.js 22, Java 17, and internet access.

```bash
npm ci
npm run build
npm link
packcrafter create --theme "cozy farming and exploration" --mods 40
```
Use `packcrafter create --help` for more options.

You can pick up to 80 mods! 

Packs and diagnostic reports are saved in `output/generated/` in your current directory. 
PackCrafter checks compatibility and attempts to launch a dedicated server, repairing some failures automatically.

## Additional Info & Future Plans

Packcrafter.ai uses Modrinth's .mrpack as an output.
[Prism Launcher](https://prismlauncher.org) is recommended for installing and using these modpacks!

## Contributing

Run `npm run typecheck` and `npm test` before submitting changes. See the [contribution guide](docs/CONTRIBUTING.md), [code of conduct](docs/CODE_OF_CONDUCT.md), and [security policy](docs/SECURITY.md).

Licensed under the [MIT License](LICENSE). Third-party mods and game files have their own licenses.
