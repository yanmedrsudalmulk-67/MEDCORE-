@echo off
setlocal enabledelayedexpansion
title Pasang AutoStart Server MEDCORE RM (Port 4004)
cd /d "%~dp0"

echo ====================================================================
echo         PASANG AUTO-START SERVER MEDCORE RM (PORT 4004)
echo ====================================================================
echo.
echo Skrip ini memasang pintasan di Windows Startup agar setiap kali
echo laptop dinyalakan, server MEDCORE RM langsung aktif di background
echo (siap melayani http://127.0.0.1:4004 dan https://medcore.rsudalmulkmobile.xyz).
echo.

set "VBS_PATH=%~dp0Jalankan_Server_MEDCORE_Background.vbs"
set "WORK_DIR=%~dp0"
if "%WORK_DIR:~-1%"=="\" set "WORK_DIR=%WORK_DIR:~0,-1%"
set "STARTUP_LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\MEDCORE_Server_AutoStart.lnk"

powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $sc = $ws.CreateShortcut('%STARTUP_LNK%'); $sc.TargetPath = 'wscript.exe'; $sc.Arguments = ([char]34 + '%VBS_PATH%' + [char]34); $sc.WorkingDirectory = '%WORK_DIR%'; $sc.Description = 'Auto-Start Server MEDCORE RM Port 4004'; $sc.Save()"

if exist "%STARTUP_LNK%" (
    echo [OK] Auto-Start berhasil dipasang di:
    echo      %STARTUP_LNK%
    echo.
    echo [*] Memastikan server MEDCORE RM port 4004 aktif sekarang...
    wscript.exe "%VBS_PATH%"
    powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:4004/api/store' -UseBasicParsing -TimeoutSec 3; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
    if !errorlevel! equ 0 (
        echo [OK] Server MEDCORE RM siap di http://127.0.0.1:4004
    ) else (
        echo [!] Server sedang start. Cek data\server.err.log jika belum merespons.
    )
) else (
    echo [GAGAL] Tidak dapat membuat shortcut Windows Startup.
)

echo.
pause
