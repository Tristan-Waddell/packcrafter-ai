@echo off
REM ============================================================
REM  Packcrafter.ai — Quick Test Run Launcher
REM  Just double-click or type: scripts\run-test.bat
REM  Optional: scripts\run-test.bat 10        (custom pack count)
REM ============================================================

cd /d "%~dp0\.."

set PACK_COUNT=15
if not "%~1"=="" set PACK_COUNT=%~1

echo.
echo ========================================
echo   Packcrafter.ai Test Run
echo   Packs: %PACK_COUNT%  |  Fabric 1.20.1
echo ========================================
echo.
echo Starting at %date% %time%
echo.

powershell -ExecutionPolicy Bypass -File "%~dp0auto-test-loop.ps1" -PackCount %PACK_COUNT%

echo.
echo ========================================
echo   Run complete at %date% %time%
echo   Check docs\test-runs\ for results
echo ========================================
echo.
pause
