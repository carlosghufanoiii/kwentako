@echo off
rem Optional. Makes "KwentaKo Server (online).bat" start by itself each time you sign in to Windows,
rem so KwentaKo comes back online after a restart. Run this once. To undo it, run "Stop starting with Windows.bat".
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$dir = (Get-Location).Path; $lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'KwentaKo Server.lnk'; $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk); $s.TargetPath = Join-Path $dir 'KwentaKo Server (online).bat'; $s.WorkingDirectory = $dir; $s.WindowStyle = 7; $s.Description = 'KwentaKo server'; $s.Save(); Write-Host ('Created: ' + $lnk)"
if errorlevel 1 (
  echo Could not create the start-up shortcut.
) else (
  echo KwentaKo will now start each time you sign in to Windows.
)
pause
