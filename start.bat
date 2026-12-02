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

if not exist node_modules (
  echo Installing dependencies...
  call npm install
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
