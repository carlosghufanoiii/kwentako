@echo off
rem Runs KwentaKo for real use on this computer and keeps it running.
rem  - http://localhost:4620 works as before (for you, on this computer or your own network).
rem  - Port 4630 is the public door: only the HTTPS tunnel on this computer can reach it.
rem Keep this window open. Closing it stops KwentaKo.
cd /d "%~dp0"
title KwentaKo server - keep this window open
set KWENTAKO_PUBLIC_PORT=4630
if not exist "data\logs" mkdir "data\logs"
:loop
echo [%date% %time%] starting KwentaKo>> "data\logs\server.log"
echo KwentaKo is running. Local: http://localhost:4620   Log: data\logs\server.log
node server.js >> "data\logs\server.log" 2>&1
echo [%date% %time%] KwentaKo stopped (exit %errorlevel%), starting again in 5 seconds>> "data\logs\server.log"
echo KwentaKo stopped. Starting again in 5 seconds. Close this window to stop it for good.
ping -n 6 127.0.0.1 >nul
goto loop
