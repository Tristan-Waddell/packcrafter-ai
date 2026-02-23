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

**Status:** Fixed
