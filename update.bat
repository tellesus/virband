@echo off
REM Fetches the latest version of the game from GitHub. Your saves (the saves folder) and lore.json edits are kept.
REM Close the game first (the "Virband server" window), then run this.
title Virband update
cd /d "%~dp0"
netstat -ano | findstr /r /c:":3000 .*LISTENING" >nul
if not errorlevel 1 (
  echo The game is running. Close the "Virband server" window first, then run this again.
  pause
  exit /b 1
)
where git >nul 2>nul
if errorlevel 1 (
  echo Git is not installed. Run install.bat first.
  pause
  exit /b 1
)
git pull --ff-only
if errorlevel 1 (
  echo.
  echo The update could not be applied - see the messages above.
  pause
  exit /b 1
)
call npm ci --no-audit --no-fund
call npm run build
echo.
echo Up to date. Start the game with the Virband shortcut.
pause
