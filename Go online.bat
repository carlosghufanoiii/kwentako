@echo off
rem Opens KwentaKo to the internet through Tailscale Funnel, on its own port so your other links are not touched.
rem Run "KwentaKo Server (online).bat" first: the tunnel forwards to its public door on port 4630.
setlocal
set "TS=%ProgramFiles%\Tailscale\tailscale.exe"
if not exist "%TS%" set "TS=tailscale"
"%TS%" funnel --bg --https=10000 http://127.0.0.1:4630
if errorlevel 1 (
  echo.
  echo Could not open the tunnel. Is Tailscale running and signed in?
  pause
  exit /b 1
)
echo.
echo KwentaKo is now on the internet. Your address:
"%TS%" funnel status
echo.
echo It stays online while this computer is on and "KwentaKo Server (online).bat" is running.
echo To take it offline, run "Go offline.bat".
pause
