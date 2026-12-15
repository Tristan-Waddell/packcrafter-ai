# Error Log

Running record of errors encountered during debug generation runs.
Add a new entry after each run that surfaces a new issue.

See [DEBUGGING.md](DEBUGGING.md) for how to run the debug script and read log files.

---

## Entry Template

```
## Run YYYY-MM-DD — <short description>

**Config:** theme="..." mc=X.X.X loader=fabric/forge mode=safe/standard modCap=N
**Log:** `docs/debug-runs/run-YYYY-MM-DD-HH-MM-SS.log`
**Report:** `docs/debug-runs/run-YYYY-MM-DD-HH-MM-SS-report.json`

**Errors:**
- [Step N] Error message here

**Root Cause:**
Brief explanation.

**Fix Applied:**
What was changed (file + line), or "None — auto-recovered" / "Pending".

**Status:** Fixed | Pending | Won't Fix
```

---

## Run 2026-02-22 (Batch) — Run 3 (Forge adventure/rpg) — FTB Quests addons require ftbquests (missing)

**Config:** theme="adventure rpg dungeon loot quests" mc=1.20.1 loader=forge

**Errors (Forge mod loader):**
```
Missing or unsupported mandatory dependencies:
  ftbquests [2001,) required by: extraquests, certain_questing_additions, ftbqkeys, create_questing
  ftblibrary [0,) required by: create_questing
  mekanism [10.4.5,) required by: slidersmod
```

**Root Cause:**
FTB Quests is a large questing framework mod. The pipeline included multiple FTB Quests addon mods
(`extra-quests`, `certain-questing-additions`, `FTBQLocalKeys`, `create-questing`, `ftb-quests-localizer`,
`ftb-quests-freeze-fix`) and `sliders-mod` (requires Mekanism) as theme candidates. None of these can load
without their large framework dependencies which are not in standard packs. Same pattern as
`ftb-quests-optimizer` (already denylisted).

**Fix Applied:**
- `denylist.json`: Added FTB Quests ecosystem addons: `extra-quests`/`extraquests`,
  `certain-questing-additions`/`certain_questing_additions`, `ftb-local-keys`/`ftbqkeys`,
  `create-questing`/`create_questing`, `ftb-quests-localizer`/`ftbquestlocalizer`,
  `ftb-quests-freeze-fix`/`ftbquestsfreezefix`.
- `denylist.json`: Added `sliders-mod`/`slidersmod` (requires Mekanism).

**Status:** Fixed via denylist

---

## Run 2026-02-22 (Batch) — Run 3 (Forge adventure/rpg) — Sinytra Connector JVM module conflict

**Config:** theme="adventure rpg dungeon loot quests" mc=1.20.1 loader=forge

**Errors:**
```
java.lang.module.ResolutionException: Module mixinextras.neoforge contains package
com.llamalad7.mixinextras.ap.expressions, module MixinExtras exports same package to mixinextras.neoforge
```

**Root Cause:**
Sinytra Connector (Fabric-on-Forge bridge) creates a split-package collision with the standard MixinExtras
module on Forge 47.x. The JVM module system crashes before any mods load.

**Fix Applied:**
- `denylist.json`: Added `connector` and `connector-extras`.

**Status:** Fixed via denylist

---

## Run 2026-02-22 (Batch) — Run 4 (Fabric farming) — glitchcore mixin conflict

**Config:** theme="farming crops harvest animals nature sea" mc=1.20.1 loader=fabric

**Errors:**
```
@Redirect conflict: glitchcore.mixins.json:client.MixinMinecraft->startUseItem_getItemInHand priority 1000
already redirected by better_farming_right_click priority 1000
InjectionError: Critical injection failure (0/1 succeeded)
```

**Root Cause:**
Both `glitchcore` and `better_farming_right_click` register `@Redirect` on
`MixinMinecraft.startUseItem_getItemInHand` at equal priority 1000. Glitchcore loses and throws
`InjectionError: Critical injection failure`. Same pattern as `icterine`/`cerulean`.

**Fix Applied:**
- `denylist.json`: Added `glitch-core` and `glitchcore` (Fabric mod ID).

**Status:** Fixed via denylist

---

## Run 2026-02-22 (Batch) — Run 4 (Fabric farming) — fabric-seasons-delight broken mixin targets

**Config:** theme="farming crops harvest animals nature sea" mc=1.20.1 loader=fabric

**Errors:**
```
ClassNotFoundException: com/nhoryzon/mc/farmersdelight/block/BuddingBushBlock
@Mixin target not found: seasonsdelightcompat.mixins.json:BuddingBushBlockMixin
(+ BuddingTomatoBlock, MushroomColonyBlock, RiceCropBlock, TomatoVineBlock)
```

**Root Cause:**
`fabric-seasons-delight` mixins target `com.nhoryzon.mc.farmersdelight.*` — the class path from
`farmers-delight-refabricated` (now denylisted). The canonical `farmers-delight-fabric` uses a different
package structure. Mixin targets are not found regardless of which FD port is present.

**Fix Applied:**
- `denylist.json`: Added `fabric-seasons-delight` and `seasonsdelightcompat` (Fabric mod ID).

**Status:** Fixed via denylist

---

## Run 2026-02-22 (Batch) — Run 5 (Fabric building) — three version constraint failures

**Config:** theme="building decoration furniture architecture" mc=1.20.1 loader=fabric

**Errors:**
```
building_gizmos 1.0.1 requires architectury >= 9.2.14, but 9.1.12 present!
excessive_building 3.2.7 requires forgeconfigapiport == 8.0.0, but 8.0.3 present!
interiors 0.5.6 requires create >= 0.5.1-h-build.1516, which is missing!
```

**Root Cause A — building-gizmos:** Needs `architectury >= 9.2.14`; other mods pulled in 9.1.12.
**Root Cause B — excessive-building:** Pins `forgeconfigapiport` to exactly 8.0.0; solver selects 8.0.3. Same exact-version pattern as `arcane-abyss`.
**Root Cause C — create-interiors:** Requires `create >= 0.5.1-h-build.1516`; pipeline selects `0.5.1-j-build`. Fabric Loader cannot compare h-build vs j-build fork strings — same issue as `garnished-stone-automation`.

**Fix Applied:**
- `denylist.json`: Added `building-gizmos`/`building_gizmos`, `excessive-building`/`excessive_building`,
  `create-interiors`/`interiors`.

**Status:** Fixed via denylist

---

## Run 2026-02-22 (Batch) — createphotomovement Create 6.x conflict (Run 1 — tech/automation Fabric)

**Config:** theme="tech automation factory machines" mc=1.20.1 loader=fabric modCap=100

**Errors (Prism Launcher):**
```
Mod 'createphotomovement' requires create >= 6.0.0
```

**Root Cause:**
`create-photomovement` is a Create addon targeting Create Fabric 6.x exclusively. Create Fabric 6.x is
version-denylisted (unofficial fork with incompatible internals). The pipeline falls back to
`create 0.5.1-j-build`, which this addon cannot load under.

**Fix Applied:**
- `denylist.json`: Added `create-photomovement` and `createphotomovement` (Fabric mod ID).

**Status:** Fixed via denylist

---

## Run 2026-02-22 (Batch) — duplicate Farmer's Delight ports (Run 1 — tech/automation Fabric)

**Config:** theme="tech automation factory machines" mc=1.20.1 loader=fabric modCap=100

**Issue:** Pack contained both `FarmersDelight-1.20.1-2.4.1+refabricated` AND `farmers-delight-fabric-1.4.3`.

**Root Cause:**
Two separate Modrinth projects are both Fabric ports of Farmer's Delight (`farmers-delight-refabricated`
and `farmers-delight-fabric`). The `wouldConflict` function only compares slugs, so these two distinct
projects are not caught as duplicates and both enter the pack.

**Fix Applied:**
- `denylist.json`: Added `farmers-delight-refabricated` and `farmersdelightrefabricated` (Fabric mod ID).
  The canonical Fabric port (`farmers-delight-fabric`) is retained.

**Status:** Fixed via denylist

---

## Run 2026-02-22 (Batch) — arcaneabyss dark-matter exact version pin (Run 2 — magic/spells Fabric)

**Config:** theme="magic spells wizardry arcane" mc=1.20.1 loader=fabric modCap=80

**Errors (Prism Launcher):**
```
Mod 'arcaneabyss' requires dark-matter @ [3.1.0-1.20] but 4.1.1-1.20.1-build.90 was selected
```

**Root Cause:**
`arcane-abyss` pins `dark-matter` to the exact range `[3.1.0-1.20]` which no longer matches the current
Modrinth release (4.1.1). This exact-version pinning cannot be resolved by the constraint solver without a
compatible dark-matter version being available.

**Fix Applied:**
- `denylist.json`: Added `arcane-abyss` and `arcaneabyss` (Fabric mod ID).

**Status:** Fixed via denylist

---

## Run 2026-02-22 (Batch) — Java 21 mods crash on Java 17 (Run 2 — magic/spells Fabric)

**Config:** theme="magic spells wizardry arcane" mc=1.20.1 loader=fabric modCap=80

**Errors (Prism Launcher):**
```
UnsupportedClassVersionError (class file version 65.0):
  enchantment-transfer (Fabric mod ID: gtb)
  magic-mirror (Fabric mod ID: magicmirror)
  masi
```

**Root Cause:**
These three mods are compiled with Java 21 class format but declared compatible with 1.20.1/Fabric.
Users on Java 17 cannot load them. Same pattern as `idle_boost`.

**Fix Applied:**
- `denylist.json`: Added `enchantment-transfer` + `gtb`, `magic-mirror` + `magicmirror`, `masi`.

**Status:** Fixed via denylist

---

## Run 2026-02-22 (Batch) — nova_arcana undeclared lodestone dep (Run 2 — magic/spells Fabric)

**Config:** theme="magic spells wizardry arcane" mc=1.20.1 loader=fabric modCap=80

**Errors (Prism Launcher):**
```
NoClassDefFoundError: nova_arcana — missing: lodestone
```

**Root Cause:**
`nova-arcana` requires `lodestone` at runtime but does not declare it as a required Modrinth dependency.
Same optional-but-required pattern as irons_spellbooks, tales-from-the-void, etc.

**Fix Applied:**
- `denylist.json`: Added `nova-arcana` and `nova_arcana` (Fabric mod ID).

**Status:** Fixed via denylist

---

## Run 2026-02-22 (Batch) — wizards 1.0.4 removed spell_power API (Run 2 — magic/spells Fabric)

**Config:** theme="magic spells wizardry arcane" mc=1.20.1 loader=fabric modCap=80

**Errors (Prism Launcher):**
```
NoClassDefFoundError: net/spell_power/api/SpellAttributes — wizards-1.0.4+1.20.1
```

**Root Cause:**
`wizards 1.0.4` calls `net.spell_power.api.SpellAttributes` which was removed in spell_power 0.12.0.
Version 1.4.1 targets the updated API. Only 1.0.4 is broken; newer versions work correctly.

**Fix Applied:**
- `denylist.json`: Added `{ "project": "wizards", "versionPrefix": "1.0.4", ... }` to the `versions`
  array. Blocks 1.0.4 only while allowing 1.4.1+ to be selected.

**Status:** Fixed via version denylist

---

## Run 2026-02-21 (Batch) — survivality crashes (Runs 4 & 10 — missing yacl3 dep)

**Config:** Run 4: theme="survival hardcore challenge" mc=1.20.1 loader=fabric modCap=40 / Run 10: similar survival theme
**Report:** `docs/debug-runs/runs 02212026.txt`

**Errors (Prism Launcher):**
```
NoClassDefFoundError: dev/isxander/yacl3/api/...
```

**Root Cause:**
`survivality` declares `yet-another-config-lib` (yacl3) as `optional` on Modrinth but requires it at runtime.
Same optional-but-required dependency pattern as irons_spellbooks and ore-vein-generation. yacl3 is not
included in standard packs and is not a baseline mod.

**Fix Applied:**
- `denylist.json`: Added `survivality` with reason documenting the undeclared yacl3 runtime requirement.

**Status:** Fixed via denylist

---

## Run 2026-02-21 (Batch) — factocrafty crashes Forge pack (Run 7 — unresolvable FactoryAPI dep)

**Config:** theme="tech factory automation" mc=1.20.1 loader=forge modCap=80
**Report:** `docs/debug-runs/runs 02212026.txt`

**Errors (Prism Launcher / mod loader):**
```
Missing dependency: FactoryAPI — required by factocrafty
```

**Root Cause:**
`factocrafty` requires `FactoryAPI` at runtime but `FactoryAPI` is not available on Modrinth for
1.20.1/Forge. The dependency chain is completely unresolvable; no version of FactoryAPI can be fetched
to satisfy the requirement.

**Fix Applied:**
- `denylist.json`: Added `factocrafty` with reason documenting the unresolvable FactoryAPI dep.

**Status:** Fixed via denylist

---

## Run 2026-02-21 (Batch) — masa-gadget magiclib version mismatch (Run 9)

**Config:** theme="utility quality-of-life tools" mc=1.20.1 loader=fabric modCap=60
**Report:** `docs/debug-runs/runs 02212026.txt`

**Errors (Prism Launcher):**
```
Mod 'masa-gadget' requires magiclib >= 0.8.784 but 0.8.632 was selected
```

**Root Cause:**
`masa-gadget` requires a specific minimum version of `magiclib`, but the constraint solver non-deterministically
selects between `magiclib 0.8.632` and `0.8.784` depending on what other mods are in the pool. When 0.8.632
is selected, masa-gadget fails to load. The inconsistency makes this unreliable across runs.

**Fix Applied:**
- `denylist.json`: Added `masa-gadget` and `masa_gadget_mod` with reason documenting the non-deterministic
  magiclib version conflict.

**Status:** Fixed via denylist

---

## Run 2026-02-21 (Batch) — advanced-reborn crashes (Run 11 — undeclared mcpitanlib dep)

**Config:** theme="technology advanced machines" mc=1.20.1 loader=fabric modCap=100
**Report:** `docs/debug-runs/runs 02212026.txt`

**Errors (Prism Launcher):**
```
NoClassDefFoundError: mcpitanlib ...
```

**Root Cause:**
`advanced-reborn` requires `mcpitanlib` at runtime but does not declare it as a required dependency on
Modrinth. Same undeclared-runtime-dep pattern as tales-from-the-void (GeckoLib).

**Fix Applied:**
- `denylist.json`: Added `advanced-reborn` and `advanced_reborn` (Fabric mod ID).

**Status:** Fixed via denylist

---

## Run 2026-02-21 (Batch) — biomesyougo + hexal + hex-casting crash (Run 12 — 1.19.2)

**Config:** theme="biomes exploration magic" mc=1.19.2 loader=fabric modCap=60
**Report:** `docs/debug-runs/runs 02212026.txt`

**Errors (Prism Launcher):**
```
NoClassDefFoundError: terrablender ... (biomesyougo)
cloth-config version constraint: hexal requires 8.2.x, resolved 8.3.x
```

**Root Cause A — biomesyougo:**
Oh The Biomes You'll Go (`biomesyougo`) requires TerraBlender at runtime but declares it as `optional`
on Modrinth. TerraBlender is never fetched, causing a NoClassDefFoundError on launch.

**Root Cause B — hexal/hex-casting:**
`hexal` and `hex-casting` both depend on `cloth-config` in the `8.2.x` range. On 1.19.2, the resolver
selects `cloth-config 8.3.x` which is incompatible with both mods' pinned range. This is a version
constraint conflict that only manifests on 1.19.2.

**Fix Applied:**
- `denylist.json`: Added `biomesyougo` + `byg` (Fabric mod ID) for undeclared TerraBlender dep.
- `denylist.json`: Added `hexal`, `hex-casting`, and `hexcasting` (Fabric mod ID) for cloth-config
  8.2 vs 8.3 version conflict.

**Status:** Fixed via denylist

---

## Run 2026-02-22 — f-tech-equipment RC version constraint failure

**Config:** theme="tech automation" mc=1.20.1 loader=fabric modCap=120
**Report:** `docs/debug-runs/run-2026-02-22-00-49-23-report.json`

**Errors:**
- Fabric Loader: `HARD_DEP_NO_CANDIDATE f_tech_equipment 1.0-rc.11 {depends f_tech_core @ [>=2.0-rc.3]}`
- `f_tech_core` 2.0-rc.2 selected but f_tech_equipment requires 2.0-rc.3+ (unavailable on Modrinth for 1.20.1)

**Root Cause:** f-tech-equipment and f-tech-core are RC pre-release mods with an unsatisfiable dep chain — the required f_tech_core version simply doesn't exist for 1.20.1.

**Fix Applied:** Denylisted `f-tech-equipment`, `f_tech_equipment`, `f-tech-core`, `f_tech_core` in `src/config/denylist.json`.

**Status:** Fixed

---

## Run 2026-02-22 — garnished-stone-automation Create fork mismatch

**Config:** theme="tech automation" mc=1.20.1 loader=fabric modCap=120
**Report:** `docs/debug-runs/run-2026-02-22-00-49-23-report.json`

**Errors:**
- Fabric Loader: `HARD_DEP garnishedstoneautomation 0.1+1.20.1-fabric {depends create @ [0.5.1-f-build.1335+mc1.20.1]}`
- garnishedstoneautomation requires the old "f" fork of Create Fabric but resolver selects the "j" fork (0.5.1-j-build.1631+mc1.20.1)

**Root Cause:** garnished-stone-automation was built against `create-fabric` "f-build" (original fork) but the active Create Fabric version is the "j-build" variant — incompatible forks.

**Fix Applied:** Denylisted `garnished-stone-automation` and `garnishedstoneautomation` in `src/config/denylist.json`.

**Status:** Fixed

---

## Run 2026-02-22 — invocations (invoke) removed spell_power API class

**Config:** theme="I want to play with magic and casting spells" mc=1.20.1 loader=fabric modCap=50
**Report:** `docs/debug-runs/run-2026-02-22-00-49-47-report.json`

**Errors:**
- `NoClassDefFoundError: net/spell_power/api/attributes/CustomEntityAttribute`
- Caused by: `ClassNotFoundException: net.spell_power.api.attributes.CustomEntityAttribute`
- Crash entrypoint: `com.invoke.InvokeClient` (mod: `invoke` / Modrinth slug: `invocations`)

**Root Cause:** `invocations` (Fabric mod ID: `invoke`) calls `spell_power.api.attributes.CustomEntityAttribute` which was removed in `spell_power` 0.12.0. The resolver selects current spell_power 0.12.x, breaking invocations at startup.

**Fix Applied:** Denylisted `invocations` and `invoke` in `src/config/denylist.json`.

**Status:** Fixed

---

<!-- Add new entries below, newest first -->

---

## 2026-02-20 — simplyskills denylist entry never matched (Run 5 — RPG/combat pack)

**Config:** theme="rpg combat skills weapons armor" mc=1.20.1 loader=fabric mode=safe modCap=40

**Errors (Prism Launcher):**
```
Mod 'SimplySkills' (simplyskills) 1.2.0+1.20.1 requires any version between 0.12.0+1.20.1 and 0.13.0+1.20.1 of mod 'Spell Engine' (spell_engine), but only the wrong version is present: 0.15.12+1.20.1!
Mod 'SimplySkills' (simplyskills) 1.2.0+1.20.1 requires version 0.11.3 of mod 'Pufferfish's Skills' (puffish_skills), but only the wrong version is present: 0.6.0!
```

**Root Cause:**
The denylist entry used slug `simplyskills` (Fabric mod ID), but the real Modrinth project slug is
`simply-skills` (hyphenated). Confirmed from report: `"slug": "simply-skills"`, filename
`simplyskills-1.2.0+1.20.1.jar`. Same slug-mismatch pattern as `combatroll` → `combat-roll` and
`ore-veins` → `ore-vein-generation`.

**Fix Applied:**
- `denylist.json`: Changed `simplyskills` to `simply-skills` (real Modrinth slug). Retained `simplyskills`
  as a second entry for the Fabric mod ID.

**Status:** Fixed via denylist

---

## 2026-02-20 — tales-from-the-void crashes adventure pack (Run 4 — undeclared GeckoLib dep)

**Config:** theme="adventure exploration biome worldgen" mc=1.20.1 loader=fabric mode=safe modCap=40

**Errors (Prism Launcher):**
```
java.lang.RuntimeException: Could not execute entrypoint stage 'main' due to errors, provided by 'voidtales'
Caused by: java.lang.NoClassDefFoundError: software/bernie/geckolib/animatable/GeoItem
Caused by: java.lang.ClassNotFoundException: software.bernie.geckolib.animatable.GeoItem
```

**Root Cause:**
`tales-from-the-void` (Modrinth slug; Fabric mod ID: `voidtales`) requires GeckoLib at runtime but either does not
declare it or declares it as `optional` on Modrinth. GeckoLib was never fetched, causing a fatal
`NoClassDefFoundError` when the mod tried to reference `software.bernie.geckolib.animatable.GeoItem`.
Same optional-but-required pattern as `irons_spellbooks`, `ore-vein-generation`.

**Fix Applied:**
- `denylist.json`: Added `tales-from-the-void` and `voidtales` (Fabric mod ID).

**Status:** Fixed via denylist

---

## 2026-02-20 — icterine mixin conflict crashes performance pack (Run 1)

**Config:** theme="performance optimization" mc=1.20.1 loader=fabric mode=safe modCap=30

**Errors (Prism Launcher):**
```
[mixin/FATAL] Mixin apply for mod icterine failed icterine.mixins.json:AbstractContainerMenuMixin -> net.minecraft.class_1847 from MIXIN
java.lang.RuntimeException: Critical injection failure: Redirector addSlot in icterine.mixins.json:AbstractContainerMenuMixin failed injection check
```

**Root Cause:**
Both `icterine` and `cerulean` register an `@Redirect` targeting `AbstractContainerMenuMixin.addSlot` at equal
priority 1000. Cerulean wins the conflict arbitrarily. Icterine's injection then tries to redirect a target
that has already been redirected, which Mixin treats as a fatal injection failure and throws
`InjectionError: Critical injection failure`. There is no API-level way to detect this before launch.

**Fix Applied:**
- `denylist.json`: Added `icterine` with reason explaining the mixin conflict with `cerulean`.

**Status:** Fixed via denylist

---

## 2026-02-20 — ore-veins denylist entry never matched (Run 4 — adventure pack)

**Config:** theme="adventure exploration biome worldgen" mc=1.20.1 loader=fabric mode=safe

**Errors (Prism Launcher):**
```
Mod 'Ore Veins' (ore_veins) 1.3.1 requires version 1.13.7+kotlin.2.2.21 or later of fabric-language-kotlin, which is missing!
```

**Root Cause:**
The denylist entry added in the 2026-02-19 run used the slug `ore-veins`, but the real Modrinth project slug
is `ore-vein-generation` (confirmed from report JSON: `"slug": "ore-vein-generation"`, file
`OreVeins-mc1.20.1-1.3.1.jar`). The denylist check compares `projectData.slug` returned by `getProject()`,
so `ore-veins` never matched and the mod was still included.

**Fix Applied:**
- `denylist.json`: Changed `ore-veins` to `ore-vein-generation` (real Modrinth slug). Kept `ore_veins`
  (Fabric mod ID — may appear in dep resolution paths).

**Status:** Fixed via denylist

---

## 2026-02-20 — combatroll denylist entry never matched (Run 5 — RPG/combat pack)

**Config:** theme="rpg combat skills weapons armor" mc=1.20.1 loader=fabric mode=safe

**Errors (Prism Launcher):**
```
Mod 'Combat Roll' (combatroll) 1.2.0+1.20.1 requires version 1.0.2 or later of mod 'Player Animator' (player-animator), but only the wrong version is present: 1.0.2-rc1+1.20!
```

**Root Cause:**
The denylist entry added in the 2026-02-19 run used the slug `combatroll`, but the real Modrinth project slug
is `combat-roll` (confirmed from report JSON: `"slug": "combat-roll"`, file `combatroll-fabric-1.2.0+1.20.1.jar`,
and confirmed via Modrinth API search returning slug `combat-roll`). The denylist check compares
`projectData.slug`, so `combatroll` never matched.

**Fix Applied:**
- `denylist.json`: Changed `combatroll` to `combat-roll` (real Modrinth slug).

**Status:** Fixed via denylist

---

## 2026-02-19 — combatroll/simplyskills version conflicts crash RPG pack (Run 5)

**Config:** theme="rpg combat skills weapons armor" mc=1.20.1 loader=fabric

**Errors (Prism Launcher):**
```
Mod 'Combat Roll' (combatroll) 1.2.0+1.20.1 requires version 1.0.2 or later of mod 'Player Animator' (player-animator), but only the wrong version is present: 1.0.2-rc1+1.20!
Mod 'SimplySkills' (simplyskills) 1.2.0+1.20.1 requires any version between 0.12.0+1.20.1 (inclusive) and 0.13.0+1.20.1 (exclusive) of mod 'Spell Engine' (spell_engine), but only the wrong version is present: 0.15.12+1.20.1!
Mod 'SimplySkills' (simplyskills) 1.2.0+1.20.1 requires version 0.11.3 of mod 'Pufferfish's Skills' (puffish_skills), but only the wrong version is present: 0.6.0!
```

**Root Cause A — combatroll:**
`combatroll` requires `player-animator >= 1.0.2` (release), but `player-animator 1.0.2-rc1+1.20` is the only
version available for 1.20.1/fabric on Modrinth. Fabric Loader's strict semver treats `1.0.2-rc1 < 1.0.2`
(pre-release is strictly less than release), so the constraint always fails. `scoreVersion` already applies
a -100 penalty to RC versions, but if no release version exists for 1.20.1, the RC is still selected.

**Root Cause B — simplyskills:**
`simplyskills` requires `spell_engine >= 0.12.0+1.20.1 < 0.13.0+1.20.1` (old pinned range) and
`puffish_skills == 0.11.3` (exact pin). Other theme mods in the pack pulled in `spell_engine 0.15.12`
and `puffish_skills 0.6.0` — both are far outside simplyskills' pinned ranges. The constraint solver
can't detect cross-mod version range conflicts; it only resolves declared required dependencies.

**Fix Applied:**
- `denylist.json`: Added `combatroll` (unsatisfiable player-animator dep for 1.20.1) and `simplyskills`
  (pinned old version requirements conflict with other mods).

**Status:** Fixed via denylist

---

## 2026-02-19 — ore_veins crashes adventure pack (Run 4 — undeclared fabric-language-kotlin dep)

**Config:** theme="adventure exploration biome worldgen" mc=1.20.1 loader=fabric

**Errors (Prism Launcher):**
```
Mod 'Ore Veins' (ore_veins) 1.3.1 requires version 1.13.7+kotlin.2.2.21 or later of fabric-language-kotlin, which is missing!
```

**Root Cause:**
`ore_veins` (OreVeins) declares `fabric-language-kotlin` as an `optional` dependency on Modrinth, but
requires it at runtime (same pattern as `irons_spellbooks`). The solver only resolves `required` deps,
so `fabric-language-kotlin` was never fetched. The mod was included in the pack as a transitive dependency
of a theme mod; its runtime-required dep was not.

**Fix Applied:**
- `denylist.json`: Added `ore-veins` and `ore_veins` (Modrinth slug and Fabric mod ID).

**Status:** Fixed via denylist

---

## 2026-02-19 — Forge packs missing shader support (Run 3)

**Config:** theme="magic adventure dungeon exploration" mc=1.20.1 loader=forge mode=safe modCap=40

**Issue:** Pack launched successfully but no shader mod present. Forge baseline only had `embeddium` and
`ferrite-core`. Iris is Fabric-only; the Forge equivalent is Oculus.

**Fix Applied:**
- `baselinePerformance.json`: Added `{ "slug": "oculus" }` to all three Forge version entries (1.19, 1.20, 1.21).

**Status:** Fixed

---

## 2026-02-19 — Double minimap in performance pack (Run 1)

**Config:** theme="performance optimization" mc=1.20.1 loader=fabric mode=safe modCap=30

**Issue:** Pack contained both `xaerominimap-fabric-1.20.1-25.3.10` (from `xaeros-minimap` baseline) and
`whymap-1.7.0` (selected as a theme candidate from the "performance" search results). Two minimaps conflict
in-game and one is redundant.

**Root Cause:** The conflict detector only blocks mods with identical slugs. `whymap` and `xaeros-minimap`
have different slugs so no conflict is raised, but they both provide a minimap overlay. Since `xaeros-minimap`
is a baseline guaranteed in every Fabric pack, any other minimap mod is always redundant.

**Fix Applied:**
- `denylist.json`: Added `whymap` with reason "Duplicate minimap — conflicts with xaeros-minimap baseline".

**Status:** Fixed via denylist

---

## 2026-02-18 — Baseline mods missing required dependencies (Runs 1–2: heracles crashes)

**Config:** Run 1: theme="performance optimization" mc=1.20.1 loader=fabric mode=safe modCap=30
**Config:** Run 2: theme="tech automation factory machine" mc=1.20.1 loader=fabric mode=standard modCap=50

**Errors (Prism Launcher crash — identical in both runs):**
```
[main/INFO]: Immediate reason: [HARD_DEP_NO_CANDIDATE heracles 1.1.13 {depends resourcefullib @ [>=2.1.17]}]
Mod 'Heracles' (heracles) 1.1.13 requires version 2.1.17 or later of resourcefullib, which is missing!
```

**Root Cause:**
Baseline mods (Sodium, Lithium, FerriteCore, Indium, Iris, Mod Menu, Xaero's Minimap, Heracles, Coordinate Display)
were fetched and injected AFTER `solveCatalogSelection()` returned, by appending them directly to the mod list.
Because they bypassed the constraint solver entirely, their required dependencies were never resolved.

Heracles (the `heracles` slug on Modrinth, previously listed as `odyssey-quests`) requires `resourcefullib >= 2.1.17`
as a required dependency. Since Heracles was injected post-solve, `resourcefullib` was never fetched or added to
the pack — causing a hard dependency crash on launch.

Both Run 1 and Run 2 confirmed this (identical crash, both Fabric 1.20.1 packs).

**Fix Applied:**
- `constraintSolver.ts`: Added `forcedMods?: CatalogMod[]` to `SolverOptions`. Before the greedy selection loop,
  pre-populated `modIndex` with all forced mods, then iterated each through `tryIncludeMod()` so their deps are
  resolved via the normal `resolveRequiredDeps()` path. Log lines added:
  `[Solver] Baseline included: "heracles"`, `[Solver] Baseline "..." failed dep resolution — omitting`.
- `deterministicGeneration.ts`: Moved baseline fetching to BEFORE `solveCatalogSelection()`. Passes fetched
  `baselineMods` array as `forcedMods` option. Removed post-solve injection loop; `allMods` is now just
  `[...solved.selected]` (which already contains baseline mods and all their resolved deps).
- `baselinePerformance.json`: Updated slug from `odyssey-quests` to `heracles` (confirmed real slug from run logs).

**Status:** Fixed

---

## 2026-02-18 — irons_spellbooks crashes Forge pack (Run 3: forge/magic — undeclared runtime deps)

**Config:** theme="magic adventure dungeon exploration" mc=1.20.1 loader=forge mode=safe modCap=40

**Errors (Prism Launcher):**
```
Mod irons_spellbooks requires playeranimator 1.0.2-rc1+1.20 or above — Currently, playeranimator is not installed
Mod irons_spellbooks requires curios 5.14.1+1.20.1 or above — Currently, curios is not installed
```

**Root Cause:**
Iron's Spells and Spellbooks (`irons-spells-n-spellbooks` on Modrinth) declares `playeranimator` and `curios`
as `optional` dependencies on Modrinth, but the Forge `mods.toml` manifest marks them as required at runtime.
The constraint solver trusts the Modrinth dependency type — it only resolves `required` deps, so `optional`
ones are never fetched. No API-level way to detect this mismatch without inspecting the JAR.

**Fix Applied:**
- `denylist.json`: Added `irons-spells-n-spellbooks` and `irons_spellbooks` (Forge mod ID) with a note
  explaining the undeclared runtime dependency issue.

**Status:** Fixed via denylist

---

## 2026-02-18 — getProject() used UUID as slug — denylist and version block bypassed for all dependencies

**Config:** All runs — affects every generation that includes mods with dependencies

**Errors (newly generated packs still contained):**
- `AchievementOptimizer-fabric-1.20.1-1.0.0` still in Run 1 pack (denylist not catching it)
- `create-fabric-6.0.8.1+build.1744-mc1.20.1` still in Run 2 pack (version block not triggering)

**Root Cause:**
`modrinthCatalogProvider.getProject()` in `catalogBuilder.ts` was called when resolving transitive
dependencies. It called `getVersionsFiltered()` to get version data, but returned a `CatalogMod`
with `slug: projectId` — setting the slug to the raw Modrinth UUID (e.g. `"Xbc0uyRg"`) instead
of the human-readable slug (e.g. `"create-fabric"`).

This had two downstream effects:
1. **Project denylist never matched deps**: `constraintSolver.ts`'s `resolveRequiredDeps()` checks
   `depMod.slug` against `denylistConfig.projects` — but comparing `"achiopt"` against `"P7dR8mSH"`
   (UUID) always returns false. All denylisted mods could still enter the pack as dependencies.
2. **Version denylist never applied to deps**: `getProject()` never called `isVersionDenylisted()`,
   so Create Fabric 6.x was returned as the best version whenever a Create addon listed it as a
   required dependency — bypassing the version block that correctly works in `search()`.

The `search()` path was correctly applying the version block (it has `hit.slug` from the search hit),
but Create Fabric enters through the dependency path, not via search.

**Fix Applied:**
- `catalogBuilder.ts`: Imported `getProject as fetchModrinthProject` from `modrinthClient`.
  Rewrote `modrinthCatalogProvider.getProject()` to:
  1. Call `fetchModrinthProject(projectId)` (Modrinth `/project/{id}` endpoint) to get real
     slug, title, description, categories, side, downloads.
  2. Apply `isVersionDenylisted(realSlug, v.version_number)` to filter out blocked versions
     before selecting the best one. If all versions are blocked, return `null` so the parent
     mod is rejected.
  3. Set `slug: realSlug` (the human-readable slug) on the returned `CatalogMod` so all
     downstream denylist comparisons work correctly.
- `catalogBuilder.ts`: Added debug logging in `buildCatalogPool()`:
  - Prints all slugs returned by each search query (e.g. `[Catalog] "performance" on modrinth: [sodium, lithium, ...]`)
  - Prints blocked mods: `[Catalog] Blocked denylisted mod: "achievement-optimizer-fabric"` — this
    will reveal AchievementOptimizer's real Modrinth slug on the next run.

**Status:** Fixed — re-generate to confirm. Check log for `[Catalog] Blocked denylisted mod` and
`[Catalog] Dependency ... all version(s) are denylisted — rejecting` lines.

**Follow-up 2026-02-19:** After adding debug logging, new Run 1 log showed:
```
[Catalog] "performance" on modrinth: [..., achievements-optimizer, ...]
```
The actual Modrinth slug is `achievements-optimizer` (plural, with `s`) — not `achievement-optimizer`
(singular) which is what we had in the denylist. Added `achievements-optimizer` to `denylist.json`.
Run 2 confirmed clean (Create Fabric 6.x fix verified working).

---

## 2026-02-18 — Create Fabric 6.x selected instead of 0.5.x — addons crash (Run 2: tech/standard)

**Config:** theme="tech automation factory machine" mc=1.20.1 loader=fabric mode=standard modCap=50

**Errors (Prism Launcher crash report):**
- `createoreexcavation` crashes: `NoClassDefFoundError: com/simibubi/create/content/equipment/goggles/IHaveGoggleInformation`
- `sliceanddice` crashes: `NoClassDefFoundError: com/simibubi/create/content/kinetics/BlockStressDefaults`

**Root Cause:**
`create-fabric-6.0.8.1+build.1744-mc1.20.1` was selected. Create 6.x is an unofficial Fabric fork with a completely different internal package layout from the official `0.5.x` release. All Create addons (`createoreexcavation`, `sliceanddice`, etc.) are compiled against the `0.5.x` API. `scoreVersion()` uses publish date as a tiebreaker — Create 6.x is newer than 0.5.1-f, so it scored higher.

**Fix Applied:**
- `quality.ts`: Extended `DenylistVersionEntry` with optional `versionPrefix?: string` field. Added `isVersionDenylisted(slug, versionNumber)` that checks both exact `version` and `versionPrefix` matches.
- `catalogBuilder.ts`: Imported `isVersionDenylisted`. In `modrinthCatalogProvider.search()`, after resolving the best version, check if it's version-denylisted. If so, call `getVersionsFiltered()` for all compatible versions, filter out blocked ones, and pick the best remaining. If none remain, skip the project.
- `denylist.json`: Added `versions` entry for `create-fabric` with `versionPrefix: "6."` — blocks all 6.x builds and falls back to `0.5.1-f`.

**Status:** Fixed

---

## 2026-02-18 — achiopt still in pack (Run 1: performance/safe) — old pack, not a new bug

**Config:** theme="performance optimization" mc=1.20.1 loader=fabric mode=safe modCap=30

**Note:** This is the same error as the original Run 1. These packs were generated BEFORE today's denylist enforcement code fix (`catalogBuilder.ts` + `constraintSolver.ts` were updated to read `denylist.json`). The already-installed Prism instance was not regenerated. Re-run `npm run debug:generate` with the same config, delete the old Prism instance, and install the newly generated `.mrpack`. The denylist enforcement will exclude `achiopt`.

**Status:** Fixed (re-generate required)

---

## 2026-02-18 — Denylist not enforced (design_decor, immersive_machinery persist in pack)

**Config:** All runs — affects every generation
**Log:** Observed in second round of Run 2 and Run 3 launcher outputs

**Errors (Prism Launcher):**
- `design_decor-0.2a+1.20.1` present in pack despite being in `denylist.json`
- `immersive_machinery-0.0.1+1.20.1-fabric` present in pack despite being in `denylist.json`

**Root Cause:**
`denylist.json` was loaded in `quality.ts` and exported via `getDenylist()` / `denylistConfig`, but nothing in the generation pipeline ever called it. `catalogBuilder.ts`'s `buildCatalogPool()` had no denylist check — it only checked loader and game version compatibility. Similarly, `constraintSolver.ts`'s `solveCatalogSelection()` had no denylist check for primary candidates, and `resolveRequiredDeps()` had no check for on-demand fetched dependencies. The denylist was defined but completely unenforced.

**Fix Applied:**
- `catalogBuilder.ts`: Imported `denylistConfig` from `../config/quality`. Added `deniedSlugs` Set built once before the provider loop. In the inner mod loop, added `if (deniedSlugs.has(mod.slug.toLowerCase())) continue;` before `mods.push(mod)`.
- `constraintSolver.ts`: Imported `denylistConfig`. In `solveCatalogSelection()`, built `deniedSlugs` Set once at the top, then added early-continue for denylisted primary candidates with a `[Solver] Skipping denylisted mod: "..."` log line. In `resolveRequiredDeps()`, added a check immediately after a dependency is fetched from the API — returns `{ ok: false, reason: "Dependency ... is on the denylist" }` so the parent mod is rejected.

**Status:** Fixed

---

## Run 2026-02-18 — Fabric API wrong version cascade (Run 2: tech/standard)

**Config:** theme="tech automation factory machine" mc=1.20.1 loader=fabric mode=standard modCap=50
**Log:** `docs/debug-runs/run-2026-02-18-HH-MM-SS.log`

**Errors (Prism Launcher):**
- Fabric API `0.83.0+1.20` selected — required ≥0.92.2+1.20.1 by Create, JEI, Reborn Core, etc.
- Create `6.0.8.1+build.1744-mc1.20.1` selected — design_decor requires Create `0.5.1-f`
- `immersive_machinery` included — requires `immersive_aircraft` which was not in pack (undeclared dep on Modrinth)
- `technomodel` incompatible with current mod combination

**Root Cause A — Critical:**
`constraintSolver.ts` `resolveRequiredDeps()` used `mod.gameVersions[0]` when fetching dependencies from the provider. If a mod declares `gameVersions: ["1.20", "1.20.1"]`, then `gameVersions[0]` is `"1.20"`, causing dependencies to be resolved against the wrong MC version. Fabric API `0.83.0+1.20` (only compatible with `1.20`) was returned instead of `0.92.2+1.20.1`.

**Fix Applied:**
- `constraintSolver.ts`: Added `mcVersion: string` and `loader: ModLoader` to `SolverOptions`. Passed them through `resolveRequiredDeps()` and `tryIncludeMod()`. Dependency provider calls now always use the target version, not the parent mod's version array.
- `deterministicGeneration.ts`: Added `mcVersion` and `loader` to the `solveCatalogSelection()` options call.
- `denylist.json`: Added `immersive_machinery`, `immersive-machinery`, `technomodel`, plus Run 1 mods (see below).

**Status:** Fixed

---

## Run 2026-02-18 — Wrong MC version mods included (Run 1: performance/safe)

**Config:** theme="performance optimization" mc=1.20.1 loader=fabric mode=safe modCap=30

**Errors (Prism Launcher):**
- `AchievementOptimizer` (achiopt) 1.0 — requires Minecraft 1.20.2 (declared 1.20.1 on Modrinth, enforces stricter range in fabric.mod.json)
- `FTBQuestsOptimizer` (ftbqoptimizer) 1.2.2 — requires `ftbquests` mod not present in pack
- `Idle Boost` (idle_boost) 1.2.0 — requires Java 21 at runtime; user had Java 17

**Root Cause:**
Modrinth's `game_versions` field is self-declared by mod authors and can be broader than what the mod actually enforces in `fabric.mod.json`. No API-level way to detect this without downloading and inspecting each JAR.

**Fix Applied:**
- `denylist.json`: Added `idle-boost`/`idle_boost` (Java 21 requirement), `achiopt`/`achievement-optimizer` (wrong MC range), `ftbqoptimizer`/`ftb-quests-optimizer` (requires FTB Quests).

**Status:** Fixed via denylist

---

## Run 2026-02-18 — Invalid Forge version string (Run 3: forge/magic)

**Config:** theme="magic adventure dungeon exploration" mc=1.20.1 loader=forge mode=safe modCap=40

**Errors (Prism Launcher):**
- "Instance update failed because: Component metadata update task failed"
- Prism could not download Forge metadata for version `"1.20.1-recommended"`

**Root Cause:**
`deterministicGeneration.ts` `resolveLoaderVersion()` returned the string `"1.20.1-recommended"` as the Forge loader version. Prism Launcher (and Modrinth pack format) expects a real build number like `"47.2.0"`, not a symbolic placeholder.

**Fix Applied:**
- `deterministicGeneration.ts`: `resolveLoaderVersion()` for Forge now fetches `https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json`, extracts `promos["1.20.1-recommended"]` (e.g., `"47.2.0"`), and uses that. Falls back to `"47.2.0"` for 1.20.1 if the API is unreachable.

---

## 25-Pack Crash Sweep — 2026-02-27

**Runs:** 25 packs generated via `scripts/batch-generate.ps1`, all fabric 1.20.1 modCap=100, output to `docs/debug-runs/25packs/`. 20/25 crashed on launch in Prism Launcher (Java 17.0.15). Pack 24 (dimensions) failed due to disk-full, not a mod issue.

---

### Run S1 — Create addon fork mismatches (tech pack)

**Config:** theme="tech automation factory machines create" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Some of your mods are incompatible`
- create_jetpack 4.3.0 requires create >= 0.5.1-j (present: 0.5.1-f-build.1335)
- createaddition 1.3.4 requires create >= 6.0.7.0 (present: 0.5.1-f-build.1335)
- createbigcannons requires create 0.5.1-f-build.1417 (present: 0.5.1-f-build.1335)
- createcontraptionterminals requires create >= 0.6.7 (present: 0.5.1-f-build.1335)
- railways requires create >= 6.0.7 (present: 0.5.1-f-build.1335)
- mi_nukes 1.1 requires modern_industrialization 1.8.6 (present: 1.7.4)

**Root Cause:** All six mods pin specific Create Fabric fork build numbers or versions above 6.0.7. Pipeline uses 0.5.1-f-build.1335 which satisfies none of these constraints.

**Fix Applied:** Denylisted create-jetpack, create_jetpack, createaddition, create-addition, create-big-cannons, createbigcannons, create-contraption-terminals, createcontraptionterminals, create-steam-n-rails, railways, mi-nukes, mi_nukes.

**Status:** Fixed

---

### Run S2 — Malformed mod jar: SpellInvoker (magic pack)

**Config:** theme="magic spells wizards arcane mana casting" mc=1.20.1 loader=fabric modCap=100

**Errors:**
```
Caused by: net.fabricmc.loader.impl.metadata.ParseMetadataException: Error reading fabric.mod.json file for mod at ...\mods\tempmod.jar: MalformedJsonException: Use JsonReader.setLenient(true) to accept malformed JSON at line 1 column 1 path $
```

**Root Cause:** Modrinth project `spellinvoker` (SpellInvoker, ID: ggKd4aGu) ships a 298-byte file named `tempmod.jar` with completely invalid/empty JSON in fabric.mod.json. Fabric Loader crashes immediately on discovery.

**Fix Applied:** Denylisted `spellinvoker`.

**Status:** Fixed

---

### Run S3 — Multiple dep failures (adventure pack)

**Config:** theme="adventure exploration dungeons biomes structures ruins" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Mod resolution failed`
- dungeonnowloading 1.3 requires fabricloader 0.15.10 (present: 0.18.4 — version range excludes 0.18.x)
- larion 3.0.1 requires more_density_functions 1.0.5 (missing)
- ruinedportalsonly requires java >= 21 (present: 17)

**Root Cause:** Three separate failure modes — old Fabric Loader range constraint, missing undeclared dep, Java 21 requirement on Java 17 environment.

**Fix Applied:** Denylisted dungeon-now-loading, dungeonnowloading, larion, ruined-portals-only, ruinedportalsonly.

**Status:** Fixed

---

### Run S4 — Broken download: The Null (horror pack)

**Config:** theme="horror dark cursed undead nightmare void corruption" mc=1.20.1 loader=fabric modCap=100

**Errors:** Prism Launcher download task failure:
```
The tasks failed. Failed urls
https://cdn.modrinth.com/data/g3qMftO7/versions/pBPthgZE/error_null-1.0.0.jar
```

**Root Cause:** Modrinth project `the-null` (The Null, ID: g3qMftO7) ships a file named `error_null-1.0.0.jar` — a broken placeholder. Prism cannot download it.

**Fix Applied:** Denylisted `the-null`, `thenull`.

**Status:** Fixed

---

### Run S5 — Valkyrien Skies + Create NEG_HARD_DEP (steampunk pack)

**Config:** theme="steampunk clockwork gears brass pipes industrial contraptions" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Some of your mods are incompatible`
- valkyrienskies 2.4.10 NEG_HARD_DEP: incompatible with create < 6.0.7
- create_interactive requires valkyrienskies >= 2.1.3-beta.1 (VS itself NEG_HARD_DEP conflicts with create)
- createcontraptionterminals requires create >= 0.6.7
- createproximity requires create 0.5.1-j-build.1631 (present: 0.5.1-f-build)
- coggle requires create 0.5.1-f-build.1335 (exact old build)
- litematica_printer requires litematica (missing)
- mi_nukes requires modern_industrialization 1.8.6 (present: 1.7.4)

**Root Cause:** Valkyrien Skies 2.x has a hard-coded NEG_HARD_DEP against Create < 6.0.7. Since pipeline uses Create 0.5.1-x, entire VS ecosystem always crashes.

**Fix Applied:** Denylisted entire Valkyrien Skies ecosystem: valkyrien-skies, valkyrienskies, create-interactive, createinteractive, vsplit, vs-wakes-compat, vswakescompat, valkyrien-engines, valkyrian-engines, valkyrianengines, valkyrian-pirates, valkyrien-sails, eureka, vs-grapples, vs-hit-run, valkyrien-weightlifting, vs-ship-retrieval-service, valkib. Also denylisted coggle, create-proximity, createproximity, litematica-printer, litematicaprinter.

**Status:** Fixed

---

### Run S6 — Patchouli version range conflict (nature pack)

**Config:** theme="nature ecology animals wildlife realistic botany forest" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- wildlife requires patchouli in a range that excludes 1.20.1-84.1-FABRIC

**Root Cause:** wildlife mod pins a patchouli version range that the current available build falls outside of.

**Fix Applied:** Denylisted `wildlife`.

**Status:** Fixed

---

### Run S7 — Multiple failures (ocean pack)

**Config:** theme="ocean aquatic underwater sea fish coral nautical shipwrecks" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- create_aquatic_ambitions requires create 0.5.1-f-build.1417 (present: 0.5.1-j-build)
- mstv-mfrv requires java >= 21 (present: 17)
- oceansdelight requires farmersdelight (missing — undeclared Modrinth dep)
- seasonhud requires fabricloader ~0.16.2 (present: 0.18.4 — tilde range excludes 0.18)
- seasonhud NEG_HARD_DEP: incompatible with seasons < 2.4.2-BETA (present: 2.3+1.20)

**Root Cause:** Four separate failure modes in one pack.

**Fix Applied:** Denylisted create-aquatic-ambitions, createaquaticambitions, more-fishing-rod-variants, mstv-mfrv, oceans-delight, oceansdelight, season-hud, seasonhud.

**Status:** Fixed

---

### Run S8 — Cobblemon/restapi version conflicts (medieval pack)

**Config:** theme="medieval knights castles siege weapons armors feudal" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- cobblemon-armors-feature requires cobblemonarmors [1.5.0, 1.6) (present: 1.0.0)
- horse_armors requires restapi 0.9-1.20.1-Fabric (present: 0.10.1 — restapi 0.10 broke compat)

**Root Cause:** Cobblemon ecosystem has fragmented version ranges; restapi 0.10 is not backwards-compatible with 0.9 consumers.

**Fix Applied:** Denylisted cobblemon-armors-feature, cobblemonarmorfeature, horse-armors, horse_armors.

**Status:** Fixed

---

### Run S9 — Missing geckolib dependency (farming pack)

**Config:** theme="farming agriculture food cooking crops harvest kitchen" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Missing dependency`
- farmers-dislikes requires geckolib >= 4.1 (missing — not declared on Modrinth, undeclared runtime dep)

**Root Cause:** farmers-dislikes requires geckolib at runtime but declares it as optional on Modrinth.

**Fix Applied:** Denylisted `farmers-dislikes`, `farmersdislikes`.

**Status:** Fixed

---

### Run S10 — Multiple combat mod failures (combat pack)

**Config:** theme="combat battle weapons armor skills warrior boss fight" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- armordamagelimit requires forgeconfigscreens (Forge-only, unavailable on Fabric)
- bettercombat requires player-animator >= 1.0.2 (present: 1.0.2-rc1 — RC < release in Fabric semver)
- puffish_attributes NEG_HARD_DEP: incompatible with puffish_skills < 0.12.0 (present: 0.6.0)
- vr-combat requires vivecraft (VR mod, not in standard packs)

**Root Cause:** Same player-animator RC issue as combat-roll. puffish_attributes has a NEG_HARD_DEP on a puffish_skills version that does not exist for 1.20.1.

**Fix Applied:** Denylisted armor-damage-limit, armordamagelimit, better-combat, bettercombat, puffish-attributes, puffish_attributes, vr-combat, vrcombat.

**Status:** Fixed

---

### Run S11 — Architectury 9.2.14 requirement (building pack)

**Config:** theme="building decoration furniture architecture interior design" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- fetzisasiandeco requires architectury >= 9.2.14 (present: 9.1.12)
- jamlib requires architectury >= 9.2.14 (present: 9.1.12)

**Root Cause:** Same architectury version conflict pattern as building-gizmos (already denylisted).

**Fix Applied:** Denylisted fetzis-asian-deco, fetzisasiandeco, jamlib.

**Status:** Fixed

---

### Run S12 — Missing croptopia dependency (survival pack)

**Config:** theme="survival hardcore realism food health stamina danger" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Missing dependency`
- seasonscroptopiacompat requires croptopia (missing — not in standard packs)

**Root Cause:** Compat mod for croptopia which is not included in packs.

**Fix Applied:** Denylisted seasons-croptopia-compat, seasonscroptopiacompat.

**Status:** Fixed

---

### Run S13 — Multiple missing deps (RPG pack)

**Config:** theme="rpg progression levels skills experience character stats" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- moretools requires java >= 21 (present: 17)
- oredetector requires restapi 0.9-1.20.1-Fabric (present: 0.10.1)
- sdmorestages requires crafttweaker >= 14.0.40 (missing)
- underground_rivers requires lithostitched >= 1.4.11 (missing)

**Root Cause:** Four separate failure modes — Java 21, restapi backwards break, two missing scripting framework deps.

**Fix Applied:** Denylisted more-tools, moretools, ore-detector, oredetector, sd-more-stages, sdmorestages, underground-rivers, underground_rivers.

**Status:** Fixed

---

### Run S14 — Wrong MC version mods + exact version pinning (mining pack)

**Config:** theme="mining caves underground ore gems excavation spelunking" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- astrocompat requires ad_astra 1.15.5 (present: 1.15.20 — breaking minor version changes)
- bigglobe_nickel_compat requires bigglobe (itself NEG_HARD_DEP with terralith)
- fantasy 0.6.8+1.21.11-pre2 requires minecraft >= 1.21.5 (falsely tagged for 1.20.1 on Modrinth)
- multiworld 1.12 requires minecraft 1.21.11 (falsely tagged for 1.20.1 on Modrinth)
- icommon requires minecraft >= 1.21.9 (falsely tagged for 1.20.1 on Modrinth)

**Root Cause:** Several 1.21.x mods are falsely tagged for 1.20.1 on Modrinth; their fabric.mod.json reveals true MC constraint. astrocompat uses strict minor version pinning. bigglobe-nickel-compat depends on denylisted bigglobe.

**Fix Applied:** Denylisted astro-compat, astrocompat, bigglobe-nickel-compat, bigglobe_nickel_compat.

**Status:** Fixed (denylist); Systemic: false MC version tags not caught at catalog query time

---

### Run S15 — Broken download repeat: The Null (alchemy pack)

**Config:** theme="alchemy potions chemistry brewing experiments laboratory" mc=1.20.1 loader=fabric modCap=100

**Errors:** Same broken download as Run S4 — the-null / error_null-1.0.0.jar reappears in alchemy theme.

**Root Cause:** Same as S4.

**Fix Applied:** Already denylisted from S4.

**Status:** Fixed

---

### Run S16 — azurelib major version + wrong MC range + missing voicechat dep (space pack)

**Config:** theme="space stars planets cosmos dimensions galaxy stellar" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- beings_of_elderia requires azurelib 2.0.31 (present: 3.1.3 — azurelib 3.x is breaking major version)
- mc_237017_fix requires minecraft [1.18, 1.20) (present: 1.20.1 — range excludes 1.20.1)
- pv-addon-lavaplayer-lib requires plasmovoice >= 2.1.0 (missing)

**Root Cause:** beings-of-elderia pins azurelib 2.x while resolver selects 3.x (major API break). mc-237017-fix has a range that excludes 1.20.1. pv-addon requires a voice chat mod not in packs.

**Fix Applied:** Denylisted beings-of-elderia, beings_of_elderia, mc-237017-fix, mc_237017_fix, pv-addon-lavaplayer-lib.

**Status:** Fixed

---

### Run S17 — Sodium NEG_HARD_DEP + terrablender pinning + missing KubeJS dep (nether pack)

**Config:** theme="nether hellfire demons lava magma corrupted blazing" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- darkside requires entityjs >= 0.3.5-1.20.1-fabric (KubeJS scripting lib, missing)
- eldritchrealms requires terrablender exactly 3.0.1.7 (present: 3.0.1.10)
- sodium 0.5.13 NEG_HARD_DEP: incompatible with fluidvoidfading < 1.1.2 (present: 1.1.0)
- jurassicsaga requires travelerslib >= 0.5.1 (missing)

**Root Cause:** fluidvoidfading 1.1.0 is the only available version for 1.20.1, and sodium (baseline) is explicitly incompatible with it. eldritch-realms uses exact micro-version pinning on terrablender.

**Fix Applied:** Denylisted darkside, eldritch-realms, eldritchrealms, fluid-void-fading, fluidvoidfading, jurassic-saga, jurassicsaga.

**Status:** Fixed

---

### Run S18 — Kotlin runtime + Java 21 + patchouli pinning (end/void pack)

**Config:** theme="end void dragon eldritch cosmic alien aberration" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- cobblemon_spawn_notification requires fabric-language-kotlin (missing — Cobblemon ecosystem needs Kotlin)
- fastminecart requires java >= 21 (present: 17)
- larion requires more_density_functions 1.0.5 (missing — same as Run S3)
- mythicmounts requires patchouli range excluding 1.20.1-84.1-FABRIC

**Root Cause:** larion reappears in second pack. fastminecart needs Java 21. Cobblemon mods require Kotlin runtime. mythicmounts has same patchouli pinning as wildlife.

**Fix Applied:** Denylisted cobblemon-spawn-notification, cobblemon_spawn_notification, fast-minecart, fastminecart, mythic-mounts, mythicmounts.

**Status:** Fixed

---

### Run S19 — VS ecosystem + bigglobe/terralith NEG_HARD_DEP (dragons pack)

**Config:** theme="dragons mythical beasts creatures epic fantasy monsters" mc=1.20.1 loader=fabric modCap=100

**Errors:** `net.fabricmc.loader.impl.FormattedException: Incompatible mods`
- valkyrienskies 2.4.10 NEG_HARD_DEP: incompatible with create < 6.0.7
- bigglobe 5.2.0 NEG_HARD_DEP: incompatible with terralith (any version; terralith 2.5.4 present)
- sneakfertilizingmod requires java >= 21 (present: 17)
- vsplit requires valkyrienskies [2.3.0-beta.10, 2.4) AND vtil (missing)
- vs-wakes-compat requires wakes 0.2.3 (present: 0.4.0)

**Root Cause:** VS ecosystem reappears via dragon/fantasy queries. bigglobe and terralith are mutually exclusive worldgen mods and terralith is frequently selected. sneakfertilizing requires Java 21.

**Fix Applied:** Denylisted big-globe, bigglobe, sneak-fertilizing, sneakfertilizing, sneakfertilizingmod.

**Status:** Fixed

**Status:** Fixed
