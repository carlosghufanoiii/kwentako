@echo off
rem Undoes "Start with Windows (optional).bat". KwentaKo itself keeps running until you close its window.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'KwentaKo Server.lnk'; if (Test-Path $lnk) { Remove-Item $lnk -Confirm:$false; Write-Host ('Removed: ' + $lnk) } else { Write-Host 'KwentaKo was not set to start with Windows.' }"
pause
