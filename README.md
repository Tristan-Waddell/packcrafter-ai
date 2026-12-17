<img width="1280" height="320" alt="packcrafter-banner" src="https://github.com/user-attachments/assets/5ebc5105-6491-4e3c-a656-628910efb8c2" />
packcrafter.ai is a Minecraft modpack generator.
You describe your modpack, and you get a verified working output!

## Installation & Usage

Requires Node.js 22, Java 17, and internet access.

```bash
npm ci
npm run build
npm link
packcrafter setup
packcrafter create --theme "cozy farming and exploration" --mods 40
```
Use `packcrafter create --help` for more options.

Choose a target from 20 to 80 mods, including dependencies. The final pack may vary by 10%, up to a maximum of 80.

During setup, enter an OpenRouter API key to enable optional AI search, or press Enter to skip. You can also choose an OpenRouter model ID; the default is `openrouter/free`. The key is saved in a `.env` file in the current working directory; `~/.packcrafter/config.json` records whether a key is configured and your model choice. Run commands from the same directory to use that file. Running setup again lets you replace the key or model; pressing Enter keeps the current setting. An existing `OPENROUTER_API_KEY` environment variable takes precedence over `.env`. Keep `.env` out of version control; this repository ignores it. Keys saved by earlier versions in the config file are moved to `.env` when the config is next read.

Pack creation uses OpenRouter to expand the theme into related search concepts by default:

```powershell
packcrafter create --theme "a peaceful life in a magical forest" --mods 40
```

AI mode sends the theme to OpenRouter. `openrouter/free` routes to available free models; free usage is rate limited. Use `packcrafter setup` to change the default model, or `--openrouter-model provider/model` to override it for one command. Other models may have a cost. Use `--theme-search classic` to search using the original theme and its words. If AI interpretation fails or no key is configured, generation falls back to classic search and records the reason and queries in the report. Compatibility and launch checks apply in both modes.

Preview the search phrases without creating a pack with `packcrafter test theme "a peaceful life in a magical forest"`. Add `--theme-search classic` to preview classic search, or run `packcrafter test theme` without a description to enter one interactively. AI results can vary between requests.

Packs and diagnostic reports are saved in `output/generated/` in your current directory. PackCrafter checks compatibility and attempts to launch a dedicated server, repairing some failures automatically. Use a pack when its report says `passed`. The server check does not verify client-only mods or rendering.
## Additional Info & Future Plans

Packcrafter.ai uses Modrinth's .mrpack as an output.
[Prism Launcher](https://prismlauncher.org) is recommended for installing and using these modpacks!

## Contributing

Run `npm run typecheck` and `npm test` before submitting changes. See the [contribution guide](docs/CONTRIBUTING.md), [code of conduct](docs/CODE_OF_CONDUCT.md), and [security policy](docs/SECURITY.md).

Licensed under the [MIT License](LICENSE). Third-party mods and game files have their own licenses.
