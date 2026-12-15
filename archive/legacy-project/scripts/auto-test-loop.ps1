<#
.SYNOPSIS
    Packcrafter.ai Single-Pass Test Run
    Generates modpacks, imports into Prism Launcher, launches Minecraft,
    captures logs, and runs the analyzer - then exits for human review.

.DESCRIPTION
    This script runs a single test cycle:
    1. Generate N modpacks via test-generate.ts with varied themes
    2. Import each .mrpack into Prism Launcher (headless, no GUI)
    3. Launch each instance and monitor for success/failure
    4. Collect error logs from failed instances
    5. Run log analyzer to identify broken mods
    6. Clean up Prism Launcher instances
    7. Print summary and exit - review results before running again

.PARAMETER PackCount
    Number of modpacks to generate (default: 15)

.PARAMETER McVersion
    Minecraft version to target (default: 1.20.1)

.PARAMETER Loader
    Mod loader: fabric or forge (default: fabric)

.PARAMETER ModCap
    Target mod count per pack (default: 120)

.PARAMETER LaunchTimeoutSec
    Seconds to wait for Minecraft to reach main menu or crash (default: 180)

.PARAMETER PrismPath
    Path to PrismLauncher.exe (auto-detected if not specified)

.PARAMETER PrismDataDir
    Path to Prism Launcher data directory (auto-detected if not specified)

.PARAMETER SkipCleanup
    If set, keeps Prism instances after the run for manual inspection

.PARAMETER SkipAnalyzer
    If set, skips running the log analyzer at the end

.EXAMPLE
    .\auto-test-loop.ps1
    .\auto-test-loop.ps1 -PackCount 10 -Loader forge
    .\auto-test-loop.ps1 -SkipCleanup   # keep instances for inspection
#>

param(
    [int]$PackCount = 15,
    [string]$McVersion = '1.20.1',
    [string]$Loader = 'fabric',
    [int]$ModCap = 120,
    [int]$LaunchTimeoutSec = 240,
    [string]$PrismPath = '',
    [string]$PrismDataDir = '',
    [switch]$SkipCleanup,
    [switch]$SkipAnalyzer
)

$ErrorActionPreference = 'Continue'
$ProjectRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

# --- Theme Pool ---------------------------------------------------------------
# Shuffled; first $PackCount are used

$AllThemes = @(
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

# --- Auto-detect Prism Launcher -----------------------------------------------

function Find-PrismLauncher {
    if ($PrismPath -and (Test-Path $PrismPath)) { return $PrismPath }

    $candidates = @(
        "$env:LOCALAPPDATA\Programs\PrismLauncher\prismlauncher.exe",
        "$env:LOCALAPPDATA\PrismLauncher\prismlauncher.exe",
        "$env:ProgramFiles\PrismLauncher\prismlauncher.exe",
        "${env:ProgramFiles(x86)}\PrismLauncher\prismlauncher.exe"
    )

    # Also check Get-Command (PS 5.1 compatible)
    $cmdResult = Get-Command prismlauncher -ErrorAction SilentlyContinue
    if ($cmdResult) { $candidates += $cmdResult.Source }

    foreach ($c in $candidates) {
        if ($c -and (Test-Path $c)) { return $c }
    }

    # Try scoop / winget / chocolatey paths
    $scoopPath = "$env:USERPROFILE\scoop\apps\prismlauncher\current\prismlauncher.exe"
    if (Test-Path $scoopPath) { return $scoopPath }

    Write-Error "Cannot find PrismLauncher.exe. Specify -PrismPath explicitly."
    exit 1
}

function Find-PrismDataDir {
    if ($PrismDataDir -and (Test-Path $PrismDataDir)) { return $PrismDataDir }

    $candidates = @(
        "$env:APPDATA\PrismLauncher",
        "$env:LOCALAPPDATA\PrismLauncher"
    )
    foreach ($c in $candidates) {
        if (Test-Path "$c\instances") { return $c }
    }

    Write-Error "Cannot find Prism Launcher data directory. Specify -PrismDataDir explicitly."
    exit 1
}

$PrismExe = Find-PrismLauncher
$PrismData = Find-PrismDataDir
$InstancesDir = Join-Path $PrismData 'instances'

Write-Host "Prism Launcher: $PrismExe"
Write-Host "Prism Data:     $PrismData"
Write-Host "Instances Dir:  $InstancesDir"

# --- Helpers ------------------------------------------------------------------

function Get-Timestamp {
    return (Get-Date -Format 'yyyy-MM-dd-HH-mm-ss')
}

function Ensure-Dir([string]$Path) {
    if (-not (Test-Path $Path)) {
        New-Item -ItemType Directory -Path $Path -Force | Out-Null
    }
}

# --- Fabric Success/Failure Detection -----------------------------------------

$FabricSuccessPatterns = @(
    'Setting user:',                     # Logged right before main menu
    'Created:.*MainWindow',              # GLFW window created
    'Backend library: LWJGL',            # Rendering initialized
    'Narrator library'                   # Narrator loaded = main menu reachable
)

$FabricFailurePatterns = @(
    'java.lang.NoClassDefFoundError',
    'java.lang.ClassNotFoundException',
    'net.fabricmc.loader.impl.FormattedException',
    'Mixin apply for mod .* failed',
    'InjectionError: Critical injection failure',
    'ParseMetadataException',
    'Caused by:.*Exception',
    'has failed to load correctly',
    'The game crashed',
    'A critical error occurred'
)

$ForgeFailurePatterns = @(
    'net.minecraftforge.fml.LoadingFailedException',
    'LoadingErrorScreen',
    'ModLoadingException',
    'has failed to load correctly',
    'Errors during mod loading',
    'java.lang.NoClassDefFoundError',
    'Mixin apply .* failed',
    'The game crashed'
)

$ForgeSuccessPatterns = @(
    'Setting user:',
    'Forge mod loading, currentState:DONE'
)

# --- Core Functions -----------------------------------------------------------

function Import-MrPack {
    param([string]$MrPackPath)

    Write-Host "  Importing (headless): $MrPackPath"

    # --- Step 1: Extract .mrpack (it's a zip) into a temp directory -----------
    $tempDir = Join-Path $env:TEMP "packcrafter_import_$(Get-Random)"
    Ensure-Dir $tempDir

    try {
        # Copy to .zip extension for Expand-Archive compatibility
        $zipCopy = Join-Path $tempDir 'pack.zip'
        Copy-Item $MrPackPath $zipCopy -Force
        Expand-Archive -Path $zipCopy -DestinationPath $tempDir -Force
    } catch {
        Write-Host "    ERROR: Failed to extract .mrpack: $($_.Exception.Message)"
        Remove-Item $tempDir -Recurse -Force -ErrorAction SilentlyContinue
        return $null
    }

    # --- Step 2: Parse modrinth.index.json ------------------------------------
    $indexPath = Join-Path $tempDir 'modrinth.index.json'
    if (-not (Test-Path $indexPath)) {
        Write-Host "    ERROR: No modrinth.index.json found in .mrpack"
        Remove-Item $tempDir -Recurse -Force -ErrorAction SilentlyContinue
        return $null
    }

    $index = Get-Content $indexPath -Raw | ConvertFrom-Json

    # Derive instance name from pack name
    $packName = $index.name
    if (-not $packName) { $packName = [System.IO.Path]::GetFileNameWithoutExtension($MrPackPath) }
    # Sanitize for filesystem
    $instanceName = $packName -replace '[^\w\-\. ]', '_'
    # Ensure uniqueness
    $baseName = $instanceName
    $counter = 1
    while (Test-Path (Join-Path $InstancesDir $instanceName)) {
        $instanceName = "${baseName}_${counter}"
        $counter++
    }

    Write-Host "    Pack: $packName -> Instance: $instanceName"

    # --- Step 3: Determine loader and versions from dependencies --------------
    $mcVersion = $null
    $fabricVersion = $null
    $forgeVersion = $null

    if ($index.dependencies) {
        $deps = $index.dependencies
        if ($deps.minecraft) { $mcVersion = $deps.minecraft }
        if ($deps.'fabric-loader') { $fabricVersion = $deps.'fabric-loader' }
        if ($deps.forge) { $forgeVersion = $deps.forge }
    }

    if (-not $mcVersion) {
        Write-Host "    ERROR: No minecraft version in dependencies"
        Remove-Item $tempDir -Recurse -Force -ErrorAction SilentlyContinue
        return $null
    }

    Write-Host "    MC: $mcVersion | Fabric: $fabricVersion | Forge: $forgeVersion"

    # --- Step 4: Create instance directory structure --------------------------
    $instanceDir = Join-Path $InstancesDir $instanceName
    $minecraftDir = Join-Path $instanceDir '.minecraft'
    $modsDir = Join-Path $minecraftDir 'mods'
    Ensure-Dir $instanceDir
    Ensure-Dir $minecraftDir
    Ensure-Dir $modsDir

    # --- Step 5: Write instance.cfg -------------------------------------------
    $instanceCfg = @"
[General]
ConfigVersion=1.2
iconKey=default
name=$packName
OverrideCommands=false
OverrideConsole=false
OverrideGameTime=false
OverrideJavaArgs=false
OverrideJavaLocation=false
OverrideMemory=true
OverrideNativeWorkarounds=false
OverridePerformance=false
OverrideWindow=false
MaxMemAlloc=4096
MinMemAlloc=512
"@
    Set-Content (Join-Path $instanceDir 'instance.cfg') $instanceCfg -Encoding UTF8

    # --- Step 6: Write mmc-pack.json ------------------------------------------
    $components = @()
    $components += @{
        uid = 'net.minecraft'
        version = $mcVersion
        dependencyOnly = $false
    }

    if ($fabricVersion) {
        # Intermediary is required for Fabric
        $components += @{
            uid = 'net.fabricmc.intermediary'
            version = $mcVersion
            dependencyOnly = $true
        }
        $components += @{
            uid = 'net.fabricmc.fabric-loader'
            version = $fabricVersion
            dependencyOnly = $false
        }
    }

    if ($forgeVersion) {
        $components += @{
            uid = 'net.minecraftforge'
            version = $forgeVersion
            dependencyOnly = $false
        }
    }

    $mmcPack = @{
        formatVersion = 1
        components = $components
    }
    $mmcJson = $mmcPack | ConvertTo-Json -Depth 5
    [System.IO.File]::WriteAllText((Join-Path $instanceDir 'mmc-pack.json'), $mmcJson, (New-Object System.Text.UTF8Encoding $false))

    # --- Step 7: Copy overrides -----------------------------------------------
    $overridesDir = Join-Path $tempDir 'overrides'
    if (Test-Path $overridesDir) {
        Write-Host "    Copying overrides..."
        Get-ChildItem $overridesDir | ForEach-Object {
            $dest = Join-Path $minecraftDir $_.Name
            if ($_.PSIsContainer) {
                Copy-Item $_.FullName $dest -Recurse -Force
            } else {
                Copy-Item $_.FullName $dest -Force
            }
        }
    }

    $clientOverridesDir = Join-Path $tempDir 'client-overrides'
    if (Test-Path $clientOverridesDir) {
        Get-ChildItem $clientOverridesDir | ForEach-Object {
            $dest = Join-Path $minecraftDir $_.Name
            if ($_.PSIsContainer) {
                Copy-Item $_.FullName $dest -Recurse -Force
            } else {
                Copy-Item $_.FullName $dest -Force
            }
        }
    }

    # --- Step 8: Download mod files -------------------------------------------
    $files = $index.files
    $totalFiles = $files.Count
    $downloaded = 0
    $failed = 0

    Write-Host "    Downloading $totalFiles files..."

    foreach ($file in $files) {
        $filePath = $file.path
        $destPath = Join-Path $minecraftDir $filePath

        # Ensure parent directory exists
        $destDir = Split-Path $destPath -Parent
        Ensure-Dir $destDir

        # Get download URL (first in array)
        $url = $null
        if ($file.downloads -and $file.downloads.Count -gt 0) {
            $url = $file.downloads[0]
        }

        if (-not $url) {
            Write-Host "      SKIP (no URL): $filePath"
            $failed++
            continue
        }

        try {
            # Use .NET WebClient for faster downloads (no progress bar overhead)
            $webClient = New-Object System.Net.WebClient
            $webClient.Headers.Add('User-Agent', 'Packcrafter-AutoTest/1.0 (tristancwaddell@gmail.com)')
            $webClient.DownloadFile($url, $destPath)
            $downloaded++

            # Progress every 20 files
            if ($downloaded % 20 -eq 0) {
                Write-Host "      Progress: $downloaded / $totalFiles"
            }
        } catch {
            Write-Host "      FAIL: $filePath -> $($_.Exception.Message)"
            $failed++
        }
    }

    Write-Host "    Downloaded: $downloaded / $totalFiles ($failed failed)"

    # --- Step 9: Register in instgroups.json ----------------------------------
    $groupsFile = Join-Path $InstancesDir 'instgroups.json'
    if (Test-Path $groupsFile) {
        try {
            $groups = Get-Content $groupsFile -Raw | ConvertFrom-Json
            if (-not $groups.groups) {
                $groups | Add-Member -NotePropertyName 'groups' -NotePropertyValue @{} -Force
            }
        } catch {
            # If parse fails, don't worry about it
        }
    }

    # --- Cleanup temp dir -----------------------------------------------------
    Remove-Item $tempDir -Recurse -Force -ErrorAction SilentlyContinue

    if ($failed -gt ($totalFiles / 2)) {
        Write-Host "    ERROR: Too many download failures ($failed / $totalFiles) -- skipping instance"
        Remove-Item $instanceDir -Recurse -Force -ErrorAction SilentlyContinue
        return $null
    }

    Write-Host "    Instance created: $instanceName"
    return $instanceName
}

function Launch-AndMonitor {
    param(
        [string]$InstanceName,
        [string]$LogOutputDir
    )

    $instanceDir = Join-Path $InstancesDir $InstanceName
    $minecraftDir = Join-Path $instanceDir '.minecraft'
    $logFile = Join-Path (Join-Path $minecraftDir 'logs') 'latest.log'
    $crashDir = Join-Path $minecraftDir 'crash-reports'

    # Clear old logs
    if (Test-Path $logFile) { Remove-Item $logFile -Force }
    if (Test-Path $crashDir) { Remove-Item $crashDir -Recurse -Force }

    Write-Host "  Launching instance: $InstanceName"
    $proc = Start-Process -FilePath $PrismExe -ArgumentList "--launch `"$InstanceName`"" -PassThru

    $successPatterns = if ($Loader -eq 'forge') { $ForgeSuccessPatterns } else { $FabricSuccessPatterns }
    $failurePatterns = if ($Loader -eq 'forge') { $ForgeFailurePatterns } else { $FabricFailurePatterns }

    $elapsed = 0
    $result = 'TIMEOUT'
    $failureReason = ''

    while ($elapsed -lt $LaunchTimeoutSec) {
        Start-Sleep -Seconds 3
        $elapsed += 3

        if (-not (Test-Path $logFile)) { continue }

        $logContent = Get-Content $logFile -Raw -ErrorAction SilentlyContinue
        if (-not $logContent) { continue }

        # Check for failure first
        foreach ($pattern in $failurePatterns) {
            if ($logContent -match $pattern) {
                $result = 'FAILED'
                $failureReason = $Matches[0]
                break
            }
        }
        if ($result -eq 'FAILED') { break }

        # Check for crash reports
        if ((Test-Path $crashDir) -and (Get-ChildItem $crashDir -File -ErrorAction SilentlyContinue).Count -gt 0) {
            $result = 'CRASHED'
            $crashFile = Get-ChildItem $crashDir -File | Select-Object -First 1
            $failureReason = "Crash report: $($crashFile.Name)"
            break
        }

        # Check for success
        foreach ($pattern in $successPatterns) {
            if ($logContent -match $pattern) {
                $result = 'SUCCESS'
                break
            }
        }
        if ($result -eq 'SUCCESS') { break }

        # Check if Java/Minecraft process has exited prematurely
        $javaProcs = Get-Process -Name java, javaw -ErrorAction SilentlyContinue
        if ($elapsed -gt 30 -and -not $javaProcs -and $proc.HasExited) {
            $result = 'CRASHED'
            $failureReason = 'Process exited prematurely'
            break
        }
    }

    # Save logs regardless of outcome
    Ensure-Dir $LogOutputDir
    $safeInstanceName = $InstanceName -replace '[^\w\-\.]', '_'

    if (Test-Path $logFile) {
        Copy-Item $logFile (Join-Path $LogOutputDir "${safeInstanceName}_latest.log") -Force
    }
    if (Test-Path $crashDir) {
        $crashFiles = Get-ChildItem $crashDir -File -ErrorAction SilentlyContinue
        foreach ($cf in $crashFiles) {
            Copy-Item $cf.FullName (Join-Path $LogOutputDir "${safeInstanceName}_$($cf.Name)") -Force
        }
    }

    # Kill Minecraft and Prism processes
    Get-Process -Name java, javaw -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
    if (-not $proc.HasExited) {
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    }
    # Also kill any lingering Prism Launcher
    Get-Process -Name prismlauncher -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2

    return @{
        Result        = $result
        FailureReason = $failureReason
        InstanceName  = $InstanceName
        LogDir        = $LogOutputDir
    }
}

function Remove-PrismInstance {
    param([string]$InstanceName)

    $instanceDir = Join-Path $InstancesDir $InstanceName
    if (Test-Path $instanceDir) {
        Remove-Item $instanceDir -Recurse -Force -ErrorAction SilentlyContinue
        Write-Host "  Cleaned up instance: $InstanceName"
    }
    # Also remove from instgroups.json if present
    $groupsFile = Join-Path $InstancesDir 'instgroups.json'
    if (Test-Path $groupsFile) {
        try {
            $groups = Get-Content $groupsFile -Raw | ConvertFrom-Json
            $modified = $false
            foreach ($prop in $groups.PSObject.Properties) {
                if ($prop.Value -is [System.Collections.IList]) {
                    $newList = $prop.Value | Where-Object { $_ -ne $InstanceName }
                    if ($newList.Count -ne $prop.Value.Count) {
                        $prop.Value = $newList
                        $modified = $true
                    }
                }
            }
            if ($modified) {
                $groups | ConvertTo-Json -Depth 10 | Set-Content $groupsFile -Encoding UTF8
            }
        } catch {
            # Not critical if cleanup fails
        }
    }
}

# --- Main Run -----------------------------------------------------------------

$ts = Get-Timestamp
$runDir = Join-Path (Join-Path $ProjectRoot 'docs') 'test-runs'
$iterDir = Join-Path $runDir "run_${ts}"
$packsDir = Join-Path $iterDir 'packs'
$logsDir = Join-Path $iterDir 'logs'
$genLogsDir = Join-Path $iterDir 'gen-logs'
Ensure-Dir $packsDir
Ensure-Dir $logsDir
Ensure-Dir $genLogsDir

Write-Host ''
Write-Host '==============================================================='
Write-Host '  Packcrafter.ai -- Single-Pass Test Run'
Write-Host '==============================================================='
Write-Host "  Pack Count:     $PackCount"
Write-Host "  MC Version:     $McVersion"
Write-Host "  Loader:         $Loader"
Write-Host "  Mod Cap:        $ModCap"
Write-Host "  Launch Timeout: ${LaunchTimeoutSec}s"
Write-Host "  Output Dir:     $iterDir"
Write-Host '==============================================================='
Write-Host ''

# Shuffle themes and pick $PackCount
$shuffled = $AllThemes | Get-Random -Count ([Math]::Min($PackCount, $AllThemes.Count))
$themes = $shuffled[0..([Math]::Min($PackCount - 1, $shuffled.Count - 1))]

# --- PHASE 1: Generate packs -------------------------------------------------
Write-Host "-- Phase 1: Generating $($themes.Count) modpacks --"
$packResults = @()

for ($i = 0; $i -lt $themes.Count; $i++) {
    $theme = $themes[$i]
    $runNum = $i + 1
    Write-Host "  [$runNum/$($themes.Count)] Theme: $theme"

    $env:GEN_THEME      = $theme
    $env:GEN_MC          = $McVersion
    $env:GEN_LOADER      = $Loader
    $env:GEN_MOD_CAP     = "$ModCap"
    $env:GEN_OUTPUT_DIR  = $packsDir

    $genLogFile = Join-Path $genLogsDir "gen-${runNum}.log"

    try {
        Push-Location $ProjectRoot
        $output = & npm run debug:generate 2>&1
        $output | Out-File $genLogFile -Encoding UTF8
        $genSuccess = ($LASTEXITCODE -eq 0)
        Pop-Location
    } catch {
        $genSuccess = $false
        $_.Exception.Message | Out-File $genLogFile -Encoding UTF8
        Pop-Location
    }

    if ($genSuccess) {
        Write-Host "    OK: Generated successfully"
    } else {
        Write-Host "    FAIL: Generation failed (see $genLogFile)"
    }

    $packResults += @{
        Theme   = $theme
        RunNum  = $runNum
        Success = $genSuccess
        GenLog  = $genLogFile
    }

    # Brief pause between generations for API rate limits
    if ($i -lt $themes.Count - 1) {
        Start-Sleep -Seconds 3
    }
}

# Find all generated .mrpack files
$mrpacks = @()
if (Test-Path $packsDir) {
    $mrpacks = @(Get-ChildItem -Path $packsDir -Recurse -Filter '*.mrpack' -File)
}
Write-Host "  Generated $($mrpacks.Count) .mrpack files"

if ($mrpacks.Count -eq 0) {
    Write-Host "  No packs generated -- nothing to test. Exiting."
    exit 1
}

# --- PHASE 2: Import and Test ------------------------------------------------
Write-Host ''
Write-Host "-- Phase 2: Importing and testing $($mrpacks.Count) packs in Prism Launcher --"

$testResults = @()
$createdInstances = @()

for ($i = 0; $i -lt $mrpacks.Count; $i++) {
    $mrpack = $mrpacks[$i]
    $packNum = $i + 1
    Write-Host ""
    Write-Host "  [$packNum/$($mrpacks.Count)] Testing: $($mrpack.Name)"

    # Import
    $instanceName = Import-MrPack -MrPackPath $mrpack.FullName

    if (-not $instanceName) {
        Write-Host "    FAIL: Import timed out or failed"
        $testResults += @{
            PackFile      = $mrpack.Name
            InstanceName  = $null
            Result        = 'IMPORT_FAILED'
            FailureReason = 'Import timeout or failure'
        }
        continue
    }

    $createdInstances += $instanceName

    # Launch and monitor
    $launchResult = Launch-AndMonitor -InstanceName $instanceName -LogOutputDir $logsDir

    $statusIcon = switch ($launchResult.Result) {
        'SUCCESS' { '[PASS]' }
        'FAILED'  { '[FAIL]' }
        'CRASHED' { '[CRASH]' }
        'TIMEOUT' { '[TIMEOUT]' }
        default   { '[?]' }
    }

    Write-Host "    $statusIcon $($launchResult.Result)"
    if ($launchResult.FailureReason) {
        Write-Host "    Reason: $($launchResult.FailureReason)"
    }

    $testResults += @{
        PackFile      = $mrpack.Name
        InstanceName  = $instanceName
        Result        = $launchResult.Result
        FailureReason = $launchResult.FailureReason
    }
}

# --- PHASE 3: Summary --------------------------------------------------------
Write-Host ''
Write-Host '-- Phase 3: Results --'

$passed = @($testResults | Where-Object { $_.Result -eq 'SUCCESS' }).Count
$failed = @($testResults | Where-Object { $_.Result -ne 'SUCCESS' }).Count

# Save results as JSON
$resultsSummary = @{
    timestamp     = $ts
    mcVersion     = $McVersion
    loader        = $Loader
    modCap        = $ModCap
    totalPacks    = $testResults.Count
    passed        = $passed
    failed        = $failed
    results       = $testResults
}
# Write results.json without BOM (PS 5.1's -Encoding UTF8 adds BOM which breaks JSON.parse)
$resultsJson = $resultsSummary | ConvertTo-Json -Depth 5
$resultsPath = Join-Path $iterDir 'results.json'
[System.IO.File]::WriteAllText($resultsPath, $resultsJson, (New-Object System.Text.UTF8Encoding $false))

# Print per-pack results table
Write-Host ''
Write-Host '  # | Result       | Pack'
Write-Host '  --|--------------|-----'
for ($i = 0; $i -lt $testResults.Count; $i++) {
    $r = $testResults[$i]
    $num = ($i + 1).ToString().PadLeft(3)
    $status = $r.Result.PadRight(12)
    Write-Host "  $num | $status | $($r.PackFile)"
}
Write-Host ''
Write-Host "  TOTAL: $passed passed, $failed failed out of $($testResults.Count)"

# --- PHASE 4: Run Analyzer (optional) ----------------------------------------
if (-not $SkipAnalyzer -and $failed -gt 0) {
    Write-Host ''
    Write-Host '-- Phase 4: Running log analyzer --'

    Push-Location $ProjectRoot
    try {
        $analyzerOutput = & npx ts-node --transpile-only scripts/analyze-logs.ts `
            --logsDir "$logsDir" `
            --packsDir "$packsDir" `
            --resultsFile (Join-Path $iterDir 'results.json') 2>&1

        $analyzerOutput | ForEach-Object { Write-Host "    $_" }
        $analyzerOutput | Out-File (Join-Path $iterDir 'analyzer-output.log') -Encoding UTF8
    } catch {
        Write-Host "    Analyzer error: $($_.Exception.Message)"
    }
    Pop-Location

    Write-Host ''
    Write-Host '  Analyzer complete. Review denylist changes before the next run.'
} elseif ($failed -eq 0) {
    Write-Host ''
    Write-Host '  All packs passed! No analysis needed.'
}

# --- PHASE 5: Cleanup (optional) ---------------------------------------------
if (-not $SkipCleanup) {
    Write-Host ''
    Write-Host '-- Phase 5: Cleaning up test instances --'
    foreach ($inst in $createdInstances) {
        Remove-PrismInstance -InstanceName $inst
    }
} else {
    Write-Host ''
    Write-Host '  Skipping cleanup -- instances kept for manual inspection.'
    Write-Host "  Instances: $($createdInstances -join ', ')"
}

# --- Final Output -------------------------------------------------------------
Write-Host ''
Write-Host '==============================================================='
Write-Host '  RUN COMPLETE'
Write-Host '==============================================================='
Write-Host "  Passed: $passed / $($testResults.Count)"
Write-Host "  Failed: $failed / $($testResults.Count)"
Write-Host "  Logs:   $iterDir"
Write-Host '==============================================================='
Write-Host ''
Write-Host '  Next steps:'
Write-Host '    1. Review results.json and logs in the output directory'
Write-Host '    2. Discuss findings with Claude to update denylist/logic'
Write-Host '    3. Run this script again to test improvements'
Write-Host ''
