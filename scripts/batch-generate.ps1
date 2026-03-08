$themes = @(
    'tech automation factory machines create',
    'magic spells wizards arcane mana casting',
    'adventure exploration dungeons biomes structures ruins',
    'horror dark cursed undead nightmare void corruption',
    'steampunk clockwork gears brass pipes industrial contraptions',
    'nature ecology animals wildlife realistic botany forest',
    'ocean aquatic underwater sea fish coral nautical shipwrecks',
    'medieval knights castles siege weapons armors feudal',
    'farming agriculture food cooking crops harvest kitchen',
    'combat battle weapons armor skills warrior boss fight',
    'building decoration furniture architecture interior design',
    'survival hardcore realism food health stamina danger',
    'rpg progression levels skills experience character stats',
    'mining caves underground ore gems excavation spelunking',
    'alchemy potions chemistry brewing experiments laboratory',
    'space stars planets cosmos dimensions galaxy stellar',
    'nether hellfire demons lava magma corrupted blazing',
    'end void dragon eldritch cosmic alien aberration',
    'dragons mythical beasts creatures epic fantasy monsters',
    'pirate seafaring ships sailing naval treasure plunder',
    'vampire werewolf lycanthrope blood gothic dark fantasy',
    'fairy fae forest spirit ancient elven mushroom mystical',
    'post apocalyptic wasteland ruins zombie nuclear fallout survival',
    'dimensions portals multiverse realm hopping planar travel',
    'kitchen sink variety mixed general everything popular best'
)

$total = $themes.Count
$successCount = 0
$failCount = 0
$failed = @()

Write-Host ''
Write-Host '--- Packcrafter.ai 25-Pack Crash Sweep ---'
Write-Host "Output: docs/debug-runs/25packs/"
Write-Host ''

for ($i = 0; $i -lt $total; $i++) {
    $theme = $themes[$i]
    $runNum = $i + 1
    Write-Host "[$runNum/$total] $theme"
    $env:GEN_THEME      = $theme
    $env:GEN_MC         = '1.20.1'
    $env:GEN_LOADER     = 'fabric'
    $env:GEN_MOD_CAP    = '100'
    $env:GEN_OUTPUT_DIR = 'docs/debug-runs/25packs'
    npm run debug:generate
    if ($LASTEXITCODE -eq 0) {
        $successCount++
        Write-Host "OK: run $runNum done"
    } else {
        $failCount++
        $failed += $runNum
        Write-Host "FAIL: run $runNum exit $LASTEXITCODE"
    }
    if ($i -lt $total - 1) {
        Start-Sleep -Seconds 3
    }
}

Write-Host ''
Write-Host "--- DONE: $successCount succeeded, $failCount failed ---"
if ($failed.Count -gt 0) {
    Write-Host "Failed runs: $($failed -join ', ')"
}
