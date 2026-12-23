@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0"

echo ==========================================
echo   SoundSyncSub2Vdo - Release to GitHub
echo ==========================================
echo.
set /p BUMP="Enter version bump (patch / minor / major / or x.y.z) [patch]: "
if "%BUMP%"=="" set BUMP=patch

cd SoundSyncSub2Vdo
call bun run version %BUMP%
if errorlevel 1 (
    echo [ERROR] Failed to bump version.
    pause
    exit /b 1
)

for /f "usebackq delims=" %%v in (`bun -e "console.log(require('./package.json').version)"`) do set VERSION=%%v
cd ..

echo.
echo New version: v%VERSION%
echo Committing, tagging, and pushing to GitHub...
echo.

git add SoundSyncSub2Vdo/package.json SoundSyncSub2Vdo/src-tauri/Cargo.toml SoundSyncSub2Vdo/src-tauri/tauri.conf.json SoundSyncSub2Vdo/CHANGELOG.md
git commit -m "chore: release v%VERSION%"
if errorlevel 1 (
    echo [ERROR] Git commit failed.
    pause
    exit /b 1
)

git tag "v%VERSION%"
git push origin HEAD
git push origin "v%VERSION%"

echo.
echo ==========================================
echo   Done! GitHub Actions is building v%VERSION%
echo   Check the Actions / Releases tab on GitHub.
echo ==========================================
pause
