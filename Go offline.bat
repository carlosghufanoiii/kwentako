@echo off
rem Takes KwentaKo off the internet. Only KwentaKo's port is closed; your other Tailscale links stay as they are.
setlocal
set "TS=%ProgramFiles%\Tailscale\tailscale.exe"
if not exist "%TS%" set "TS=tailscale"
"%TS%" funnel --https=10000 off
echo.
echo KwentaKo is no longer reachable from the internet. It still works on this computer at http://localhost:4620
"%TS%" funnel status
pause
