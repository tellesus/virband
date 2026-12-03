@echo off
REM First-time setup on a new PC: installs Node.js (and Git, cloudflared) if missing, installs the game's packages,
REM and puts "Virband" and "Virband tunnel" shortcuts on the desktop. Safe to run again.
title Virband setup
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
echo.
pause
