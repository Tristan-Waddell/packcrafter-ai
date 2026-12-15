@echo off
REM ============================================================
REM  Packcrafter.ai — Quick Status Check
REM  Shows the latest test run results at a glance
REM  Usage: scripts\check-status.bat
REM ============================================================

cd /d "%~dp0\..\docs\test-runs"

echo.
echo ========================================
echo   Latest Test Run Results
echo ========================================

REM Find the most recent run directory
for /f "delims=" %%d in ('dir /b /ad /o-n run_* 2^>nul') do (
    set LATEST_RUN=%%d
    goto :found
)
echo No test runs found.
goto :eof

:found
echo   Run: %LATEST_RUN%
echo ========================================
echo.

REM Show analysis report summary if it exists
if exist "%LATEST_RUN%\analysis-report.json" (
    echo --- Analysis Report ---
    powershell -Command "try { $r = Get-Content '%LATEST_RUN%\analysis-report.json' | ConvertFrom-Json; Write-Host ('  Failed packs:    {0}' -f $r.failedPacks); Write-Host ('  Issues found:    {0}' -f $r.issuesFound); Write-Host ('  New denylist:    {0}' -f $r.newDenylistEntries); if ($r.addedSlugs) { Write-Host ('  Added slugs:     {0}' -f ($r.addedSlugs -join ', ')) } } catch { Write-Host '  (Could not parse report)' }"
    echo.
)

REM Count pass/fail from log files
echo --- Pack Results ---
set PASS=0
set FAIL=0
set TIMEOUT=0
for %%f in ("%LATEST_RUN%\*.log") do (
    findstr /c:"SUCCESS" "%%f" >nul 2>&1 && set /a PASS+=1
    findstr /c:"FAILED" "%%f" >nul 2>&1 && set /a FAIL+=1
    findstr /c:"TIMEOUT" "%%f" >nul 2>&1 && set /a TIMEOUT+=1
)

echo   Passed:   %PASS%
echo   Failed:   %FAIL%
echo   Timeout:  %TIMEOUT%
echo.

REM Show denylist size
echo --- Denylist Size ---
powershell -Command "try { $d = Get-Content '%~dp0\..\src\config\denylist.json' | ConvertFrom-Json; Write-Host ('  Project entries: {0}' -f $d.projects.Count); Write-Host ('  Version entries: {0}' -f $d.versions.Count) } catch { Write-Host '  (Could not read denylist)' }"
echo.
echo ========================================
pause
