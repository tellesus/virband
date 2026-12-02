@echo off
REM Gives your local game a public https link using a free Cloudflare quick tunnel (no account needed).
REM Install once with:  winget install Cloudflare.cloudflared
REM Then share the https://....trycloudflare.com link printed below. Players open it as-is.
REM You (the DM) open the same link and add  ?dm=YOURTOKEN  (the token is printed by start.bat).
title Virband tunnel - close this window to cut remote players off
REM The tunnel only passes players through to the game, so the game must be running first.
netstat -ano | findstr /r /c:":3000 .*LISTENING" >nul
if errorlevel 1 (
  echo The game is not running yet. Start it first with the Virband shortcut ^(or start.bat^),
  echo then run this again.
  pause
  exit /b 1
)
where cloudflared >nul 2>nul
if errorlevel 1 (
  echo cloudflared is not installed. Run:  winget install Cloudflare.cloudflared
  echo Then close and reopen this window and run tunnel.bat again.
  pause
  exit /b 1
)
REM --protocol http2: the tunnel runs over an ordinary TCP connection. The default (QUIC, over UDP) dropped every remote
REM player twice in one evening on 2026-11-21 ("timeout: no recent network activity"); TCP rides out short hiccups better.
cloudflared tunnel --protocol http2 --url http://localhost:3000
pause
