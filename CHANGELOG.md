# Changelog

## v0.2.1

- Organize generated packs, reports, and logs under separate folders in `output/`.
- Remove temporary server launch workspaces after each attempt to save disk space.
- Show a concise success or failure message with file locations, and save generation progress to a log.
- Give generated packs theme-based names and include the PackCrafter box image as `overrides/icon.png` (icon display depends on the launcher).

## v0.2.0 alpha

PackCrafter can now use AI to understand your modpack idea and search for related mods. This is an early release, so results and compatibility can still vary.

- **AI theme search:** Describe the kind of pack you want and PackCrafter uses OpenRouter to suggest related search phrases. The original theme and its keywords are also searched to help find enough mods.
- **Easier setup:** Run `packcrafter setup` to configure an OpenRouter API key and choose a model. The default is `openrouter/free`; other models may cost money. Run `packcrafter test theme` to preview the search phrases.
- **Classic search is still available:** Use `--theme-search classic` to search by your own words without AI. If AI search is unavailable, PackCrafter falls back to classic search and explains why in the report.
- **More reliable repairs:** PackCrafter can try other mod versions when Fabric reports a conflict, handle some missing dependencies, and remove certain broken mods when a safe repair is possible. It checks compatibility again before retrying the server.
- **Clearer diagnostics:** Generation reports record the search plan and explain failures. A pack is ready to use when its report says `passed`.

To get started, run `npm ci`, `npm run build`, and `npm link`, then `packcrafter setup` and `packcrafter create --theme "cozy farming and exploration" --mods 40`. See the README for requirements and more options.
