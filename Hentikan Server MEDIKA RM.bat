@echo off
cd /d "%~dp0"
node "%~dp0scripts\stop-medika.mjs"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-medika.ps1"
echo Server MEDIKA RM telah dihentikan.
timeout /t 2 >nul
