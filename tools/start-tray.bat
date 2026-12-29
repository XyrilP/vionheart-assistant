@echo off
set "VIONHEART_ASSISTANT_DIR=%~dp0"
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%VIONHEART_ASSISTANT_DIR%tray.ps1"
