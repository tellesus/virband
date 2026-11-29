@echo off
REM Virband launcher: builds the client and starts the game server on this PC.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
call npm run build
echo.
echo Starting server. Keep this window open while you play.
echo To let friends outside your network join, open a SECOND window and run tunnel.bat
echo.
call npx tsx server/index.ts
pause
