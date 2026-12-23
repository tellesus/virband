@echo off
REM Copies the online game (Cloudflare) saves to this PC, into saves\cloud-backups. Changes nothing online.
title Virband - back up the online game
cd /d "%~dp0"
call npm run cloud:pull
echo.
pause
