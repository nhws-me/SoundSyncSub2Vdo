@echo off
setlocal EnableExtensions EnableDelayedExpansion
title Update when new version - SoundSyncSub2Vdo

cd /d "%~dp0"

echo ========================================================
echo   Update when new version - SoundSyncSub2Vdo
echo ========================================================
echo.

where bun >nul 2>&1
if errorlevel 1 (
  echo [ERROR] bun not found in PATH.
  goto :end_fail
)

where git >nul 2>&1
if errorlevel 1 (
  echo [ERROR] git not found in PATH.
  goto :end_fail
)

for /f "delims=" %%b in ('git branch --show-current') do set "BRANCH=%%b"
if "%BRANCH%"=="" (
  echo [ERROR] Could not detect current git branch.
  goto :end_fail
)

for /f "delims=" %%v in ('powershell -NoProfile -Command "(Get-Content -Raw 'SoundSyncSub2Vdo/package.json' | ConvertFrom-Json).version"') do set "CUR_VER=%%v"
for /f "delims=" %%k in ('powershell -NoProfile -Command "$j = Get-Content -Raw 'SoundSyncSub2Vdo/src-tauri/tauri.conf.json' | ConvertFrom-Json; $pk = $j.plugins.updater.pubkey; if ([string]::IsNullOrWhiteSpace($pk)) { 'EMPTY' } else { 'OK' }"') do set "PUBKEY_STATE=%%k"

echo Branch  : %BRANCH%
echo Version : %CUR_VER%
echo Pubkey  : %PUBKEY_STATE%
echo.

if "%PUBKEY_STATE%"=="EMPTY" (
  echo [WARNING] plugins.updater.pubkey in tauri.conf.json is still EMPTY.
  echo           Auto-update signing will fail in GitHub Actions until you add it
  echo           and set TAURI_SIGNING_PRIVATE_KEY in GitHub Secrets.
  echo.
)

set "DIRTY="
for /f "delims=" %%s in ('git status --porcelain') do set "DIRTY=1"
if defined DIRTY (
  echo [WARNING] You have uncommitted changes in this repo:
  git status -s
  echo.
  set /p "CONT_DIRTY=Continue and include ALL changes in commit? (y/N): "
  if /i not "!CONT_DIRTY!"=="y" (
    echo Cancelled.
    goto :end_ok
  )
  echo.
)

echo Select version bump:
echo   [1] patch  (default, e.g. 1.2.4 -^> 1.2.5)
echo   [2] minor  (e.g. 1.2.4 -^> 1.3.0)
echo   [3] major  (e.g. 1.2.4 -^> 2.0.0)
echo   [4] custom (type x.y.z)
echo   [0] cancel
echo.
set "CHOICE="
set /p "CHOICE=Enter choice [1]: "
if "%CHOICE%"=="" set "CHOICE=1"

if "%CHOICE%"=="0" (
  echo Cancelled.
  goto :end_ok
) else if "%CHOICE%"=="1" (
  set "BUMP=patch"
) else if "%CHOICE%"=="2" (
  set "BUMP=minor"
) else if "%CHOICE%"=="3" (
  set "BUMP=major"
) else if "%CHOICE%"=="4" (
  set /p "BUMP=Enter version (x.y.z): "
  if "!BUMP!"=="" (
    echo Cancelled.
    goto :end_ok
  )
) else (
  echo [ERROR] Invalid choice: %CHOICE%
  goto :end_fail
)

echo.
echo Preview: running "bun run version %BUMP%" in SoundSyncSub2Vdo ...
pushd SoundSyncSub2Vdo
call bun run version %BUMP%
if errorlevel 1 (
  popd
  echo [ERROR] Failed to bump version.
  goto :end_fail
)
popd

for /f "delims=" %%v in ('powershell -NoProfile -Command "(Get-Content -Raw 'SoundSyncSub2Vdo/package.json' | ConvertFrom-Json).version"') do set "NEW_VER=%%v"
set "TAG=v%NEW_VER%"

echo.
echo New version : %NEW_VER%
echo Git tag     : %TAG%
echo Target      : origin/%BRANCH% + tag %TAG%
echo.
set "CONFIRM="
set /p "CONFIRM=Commit, push, and trigger GitHub Release for %TAG%? (y/N): "
if /i not "%CONFIRM%"=="y" (
  echo.
  echo Stopped before git commit/push. Note: version files were already bumped to %NEW_VER%.
  echo To revert version files, run:
  echo   git checkout -- SoundSyncSub2Vdo/package.json SoundSyncSub2Vdo/src-tauri/Cargo.toml SoundSyncSub2Vdo/src-tauri/tauri.conf.json SoundSyncSub2Vdo/CHANGELOG.md
  goto :end_ok
)

echo.
if defined DIRTY (
  git add -A
) else (
  git add SoundSyncSub2Vdo/package.json SoundSyncSub2Vdo/src-tauri/Cargo.toml SoundSyncSub2Vdo/src-tauri/tauri.conf.json
  if exist "SoundSyncSub2Vdo\CHANGELOG.md" git add SoundSyncSub2Vdo/CHANGELOG.md
)
if errorlevel 1 goto :end_fail

git commit -m "chore: release %TAG%"
if errorlevel 1 goto :end_fail

git push origin %BRANCH%
if errorlevel 1 goto :end_fail

git tag %TAG%
if errorlevel 1 goto :end_fail

git push origin %TAG%
if errorlevel 1 goto :end_fail

echo.
echo ========================================================
echo   DONE! Release %TAG% pushed.
echo   GitHub Actions will build, sign, and publish latest.json
echo   https://github.com/nhws-me/SoundSyncSub2Vdo/actions
echo ========================================================
goto :end_ok

:end_fail
echo.
echo [FAILED] Please check the message above.
pause
exit /b 1

:end_ok
echo.
pause
exit /b 0
