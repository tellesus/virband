@echo off
REM Virband launcher: builds the client, starts the game server on this PC and opens the DM page in your browser.
REM The "Virband" shortcut on the desktop runs this file. Closing this window stops the game (it saves as it goes).
title Virband server - close this window to stop the game
cd /d "%~dp0"

REM Already running (a second click on the shortcut, or a server started elsewhere)? Just open the DM page.
netstat -ano | findstr /r /c:":3000 .*LISTENING" >nul
if not errorlevel 1 (
  echo The game is already running on this PC. Opening the DM page...
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\opendm.ps1 -WaitSeconds 5
  "%SystemRoot%\System32\timeout.exe" /t 3 /nobreak >nul
  exit /b 0
)

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed on this PC. Double-click install.bat in this folder to set everything up,
  echo then start the game again.
  pause
  exit /b 1
)

REM Install packages the first time, and again whenever an update changed them (package-lock.json newer than the install).
set NEED_INSTALL=0
if not exist node_modules\.package-lock.json set NEED_INSTALL=1
if %NEED_INSTALL%==0 powershell -NoProfile -Command "if ((Get-Item package-lock.json).LastWriteTime -gt (Get-Item node_modules\.package-lock.json).LastWriteTime) { exit 1 }"
if errorlevel 1 set NEED_INSTALL=1
if %NEED_INSTALL%==1 (
  echo Installing dependencies...
  call npm ci --no-audit --no-fund
)
call npm run build
if errorlevel 1 (
  echo.
  echo The build failed - see the messages above.
  pause
  exit /b 1
)
echo.
echo Starting server. Keep this window open while you play; close it to stop the game.
echo The DM page opens in your browser in a moment.
echo To let friends outside your network join, run tunnel.bat as well.
echo.
start "" /min powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File scripts\opendm.ps1
call npx tsx server/index.ts
echo.
echo The server has stopped.
pause
