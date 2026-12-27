@echo off
REM Virband playtest: a second, separate copy of the game on this PC, for trying things out.
REM It keeps its own saves in saves-playtest\ and runs on port 3002, so it never touches the real game's saves
REM (saves\ and lore.json), the game on port 3000, or the online game. Both can run at the same time.
REM   playtest.bat         carry on the playtest where it was left
REM   playtest.bat fresh   throw the playtest's campaign away and start a new one
REM Closing this window stops the playtest (it saves as it goes).
title Virband PLAYTEST - close this window to stop it
cd /d "%~dp0"

netstat -ano | findstr /r /c:":3002 .*LISTENING" >nul
if not errorlevel 1 (
  echo The playtest is already running on this PC. Opening its DM page...
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\opendm.ps1 -Port 3002 -Saves saves-playtest -WaitSeconds 5
  "%SystemRoot%\System32\timeout.exe" /t 3 /nobreak >nul
  exit /b 0
)

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed on this PC. Double-click install.bat in this folder to set everything up,
  echo then start the playtest again.
  pause
  exit /b 1
)
if not exist node_modules\.package-lock.json (
  echo Installing dependencies...
  call npm ci --no-audit --no-fund
)

if not exist saves-playtest mkdir saves-playtest
if /i "%~1"=="fresh" (
  echo Starting the playtest from scratch.
  if exist saves-playtest\campaign.json del /q saves-playtest\campaign.json
  if exist saves-playtest\delve-current.json del /q saves-playtest\delve-current.json
)
REM The playtest gets its own copy of the lore library the first time, so editing lore there leaves the real one alone.
if not exist saves-playtest\lore.json if exist lore.json copy /y lore.json saves-playtest\lore.json >nul

call npm run build
if errorlevel 1 (
  echo.
  echo The build failed - see the messages above.
  pause
  exit /b 1
)
echo.
echo Starting the PLAYTEST server on port 3002. Its saves are in saves-playtest\ and nowhere else.
echo Keep this window open while you play; close it to stop the playtest.
echo.
start "" /min powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File scripts\opendm.ps1 -Port 3002 -Saves saves-playtest
call npx tsx server/index.ts --port=3002 --saves=saves-playtest --lore=saves-playtest/lore.json
echo.
echo The playtest server has stopped.
pause
