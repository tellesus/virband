@echo off
REM Puts the newest version of the game on Cloudflare, where it runs without this PC and keeps one permanent link.
REM The online game keeps its own saves: this only replaces the program, the pictures and the sounds.
REM Players who are connected drop for a moment and come straight back. The first time, sign in once with:  npx wrangler login
title Virband - put the game online
cd /d "%~dp0"
call npm run cloud:deploy
echo.
pause
