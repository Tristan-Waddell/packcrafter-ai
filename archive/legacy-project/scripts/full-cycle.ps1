<#
.SYNOPSIS
    Packcrafter.ai Full Cycle - Generate, Test, Analyze, Patch Denylist
    Designed to be run by Claude Code for fully autonomous test cycles.

.DESCRIPTION
    This script runs a complete test-analyze-patch cycle:
    1. Runs auto-test-loop.ps1 (generate packs, import, launch, collect logs, analyze)
    2. Reads the analysis report from the latest run
    3. Cross-references analyzer findings with the current denylist
    4. Identifies mods that need BOTH their Fabric mod ID and Modrinth slug added
    5. Patches denylist.json with new entries
    6. Outputs a structured JSON summary to stdout for Claude Code to read

    Claude Code can run this script and then review the output to decide
    if further manual denylist adjustments are needed.

.PARAMETER PackCount
    Number of modpacks to generate (default: 15)

.PARAMETER SkipGenerate
    Skip the generation/test step and just analyze the latest existing run

.PARAMETER DryRun
    Show what denylist changes would be made without applying them

.EXAMPLE
    .\full-cycle.ps1
    .\full-cycle.ps1 -PackCount 10
    .\full-cycle.ps1 -SkipGenerate          # analyze latest run only
    .\full-cycle.ps1 -SkipGenerate -DryRun   # preview denylist patches
#>

param(
    [int]$PackCount = 15,
    [switch]$SkipGenerate,
    [switch]$DryRun
)

$ErrorActionPreference = 'Continue'
$ProjectRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$TestRunsDir = Join-Path $ProjectRoot 'docs\test-runs'
$DenylistPath = Join-Path $ProjectRoot 'src\config\denylist.json'
$ScriptsDir = Join-Path $ProjectRoot 'scripts'

# ─── Helpers ──────────────────────────────────────────────────────────────────

function Write-Status($msg) {
    Write-Host "`n>>> $msg" -ForegroundColor Cyan
}

function Get-LatestRunDir {
    Get-ChildItem -Path $TestRunsDir -Directory -Filter 'run_*' |
        Sort-Object Name -Descending |
        Select-Object -First 1
}

# ─── Step 1: Run test loop (unless skipped) ──────────────────────────────────

if (-not $SkipGenerate) {
    Write-Status "Starting test run with $PackCount packs..."
    $testScript = Join-Path $ScriptsDir 'auto-test-loop.ps1'
    & $testScript -PackCount $PackCount
    Write-Status "Test run complete."
} else {
    Write-Status "Skipping generation - will analyze latest existing run."
}

# ─── Step 2: Find latest run ─────────────────────────────────────────────────

$latestRun = Get-LatestRunDir
if (-not $latestRun) {
    Write-Host '{"error": "No test runs found in docs/test-runs/"}'
    exit 1
}

$runName = $latestRun.Name
Write-Status "Analyzing run: $runName"

# ─── Step 3: Read results and analysis ───────────────────────────────────────

$resultsPath = Join-Path $latestRun.FullName 'results.json'
$analysisPath = Join-Path $latestRun.FullName 'analysis-report.json'

$results = $null
$analysis = $null

if (Test-Path $resultsPath) {
    $results = Get-Content $resultsPath -Raw | ConvertFrom-Json
}
if (Test-Path $analysisPath) {
    $analysis = Get-Content $analysisPath -Raw | ConvertFrom-Json
}

# Count pass/fail
$passed = 0; $failed = 0; $timeout = 0
if ($results -and $results.results) {
    foreach ($r in $results.results) {
        switch ($r.Result) {
            'SUCCESS' { $passed++ }
            'FAILED'  { $failed++ }
            'TIMEOUT' { $timeout++ }
        }
    }
}

Write-Status "Results: $passed passed, $failed failed, $timeout timeout (of $($results.totalPacks) total)"

# ─── Step 4: Load current denylist ───────────────────────────────────────────

$denylist = Get-Content $DenylistPath -Raw | ConvertFrom-Json
$existingSlugs = @{}
foreach ($p in $denylist.projects) {
    $existingSlugs[$p.slug.ToLower()] = $true
}

Write-Status "Current denylist: $($denylist.projects.Count) project entries"

# ─── Step 5: Identify new entries needed ─────────────────────────────────────

$newEntries = @()
$alreadyDenied = @()
$slugVariants = @()

if ($analysis -and $analysis.issues) {
    foreach ($issue in $analysis.issues) {
        $slug = $issue.slug
        $modId = $issue.modId
        $reason = $issue.reason
        $slugLower = $slug.ToLower()
        $modIdLower = if ($modId) { $modId.ToLower() } else { '' }

        # Check if the Modrinth slug is already in denylist
        if (-not $existingSlugs.ContainsKey($slugLower)) {
            # Check if it was already queued
            $alreadyQueued = $newEntries | Where-Object { $_.slug -eq $slugLower }
            if (-not $alreadyQueued) {
                $newEntries += @{
                    slug   = $slugLower
                    reason = $reason
                    type   = 'modrinth-slug'
                }
            }
        } else {
            $alreadyDenied += $slugLower
        }

        # Also check the Fabric mod ID variant (if different from slug)
        if ($modIdLower -and $modIdLower -ne $slugLower) {
            if (-not $existingSlugs.ContainsKey($modIdLower)) {
                $alreadyQueued = $newEntries | Where-Object { $_.slug -eq $modIdLower }
                if (-not $alreadyQueued) {
                    $slugVariants += @{
                        slug        = $modIdLower
                        reason      = "$reason (Fabric modId variant of $slugLower)"
                        type        = 'fabric-modid'
                        modrinthSlug = $slugLower
                    }
                }
            }
        }

        # Add underscore/hyphen variants
        $hyphenVariant = $slugLower -replace '_', '-'
        $underscoreVariant = $slugLower -replace '-', '_'
        foreach ($variant in @($hyphenVariant, $underscoreVariant)) {
            if ($variant -ne $slugLower -and -not $existingSlugs.ContainsKey($variant)) {
                $alreadyQueued = $slugVariants | Where-Object { $_.slug -eq $variant }
                if (-not $alreadyQueued) {
                    $slugVariants += @{
                        slug        = $variant
                        reason      = "$reason (slug variant of $slugLower)"
                        type        = 'slug-variant'
                        modrinthSlug = $slugLower
                    }
                }
            }
        }
    }
}

$allNew = $newEntries + $slugVariants

Write-Status "Denylist changes: $($allNew.Count) new entries to add, $($alreadyDenied.Count) already denied"

# ─── Step 6: Patch denylist (unless dry run) ─────────────────────────────────

$addedSlugs = @()

if ($allNew.Count -gt 0 -and -not $DryRun) {
    foreach ($entry in $allNew) {
        $denylist.projects += [PSCustomObject]@{
            slug   = $entry.slug
            reason = $entry.reason
        }
        $addedSlugs += $entry.slug
    }

    $denylist | ConvertTo-Json -Depth 10 | Set-Content $DenylistPath -Encoding UTF8
    Write-Status "Patched denylist.json - now $($denylist.projects.Count) entries"
} elseif ($DryRun) {
    Write-Status "DRY RUN - no changes applied"
    $addedSlugs = $allNew | ForEach-Object { $_.slug }
}

# ─── Step 7: Output structured summary ──────────────────────────────────────

$summary = @{
    run           = $runName
    timestamp     = (Get-Date -Format 'o')
    totalPacks    = $results.totalPacks
    passed        = $passed
    failed        = $failed
    timeout       = $timeout
    passRate      = $(if ($results.totalPacks -gt 0) { [math]::Round($passed / $results.totalPacks * 100, 1) } else { 0 })
    denylistBefore = $existingSlugs.Count
    denylistAfter = $denylist.projects.Count
    newEntriesAdded = $addedSlugs.Count
    addedSlugs    = $addedSlugs
    alreadyDenied = $alreadyDenied | Select-Object -Unique
    dryRun        = [bool]$DryRun
    failedPacks   = @()
    issues        = @()
}

# Add failed pack details
if ($results -and $results.results) {
    foreach ($r in $results.results) {
        if ($r.Result -ne 'SUCCESS') {
            $summary.failedPacks += @{
                name   = $r.InstanceName
                result = $r.Result
                reason = $r.FailureReason
            }
        }
    }
}

# Add issue details
if ($analysis -and $analysis.issues) {
    foreach ($issue in $analysis.issues) {
        $summary.issues += @{
            slug       = $issue.slug
            modId      = $issue.modId
            reason     = $issue.reason
            confidence = $issue.confidence
        }
    }
}

# Output as JSON so Claude Code can parse it
Write-Host "`n`n=== CYCLE SUMMARY (JSON) ==="
$summary | ConvertTo-Json -Depth 5
Write-Host "=== END SUMMARY ==="

Write-Status "Full cycle complete. Pass rate: $($summary.passRate)%"
