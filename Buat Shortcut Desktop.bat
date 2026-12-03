@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\create-desktop-shortcut.ps1"
echo.
if %errorlevel% equ 0 (
  echo Silakan tutup jendela ini dan cek ikon "MEDCORE RM" di Desktop Anda.
) else (
  echo Gagal membuat otomatis. Anda bisa salin langsung file "MEDCORE RM.lnk" di folder ini ke Desktop.
)
pause
