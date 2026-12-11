@echo off
setlocal enabledelayedexpansion
title MEDCORE RM - Akses Online Cloudflare (medcore.rsudalmulkmobile.xyz)
color 0B
cd /d "%~dp0"

set "PATH=C:\Program Files\nodejs;%PATH%"
set "TARGET_URL=https://medcore.rsudalmulkmobile.xyz"

echo ====================================================================
echo         MEDCORE RM - AKSES ONLINE CLOUDFLARE TUNNEL
echo               %TARGET_URL%
echo ====================================================================
echo.

rem 1. Pastikan server lokal MEDCORE RM port 4004 aktif
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:4004/api/store' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %errorlevel% equ 0 (
    echo [OK] Server lokal MEDCORE RM sudah aktif di http://127.0.0.1:4004
) else (
    echo [*] Menyalakan server lokal MEDCORE RM di background...
    wscript.exe "%~dp0Jalankan_Server_MEDCORE_Background.vbs"
    powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:4004/api/store' -UseBasicParsing -TimeoutSec 3; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
    if !errorlevel! equ 0 (
        echo [OK] Server lokal MEDCORE RM siap di http://127.0.0.1:4004
    ) else (
        echo [GAGAL] Server lokal port 4004 belum merespons. Cek data\server.err.log
        pause
        exit /b 1
    )
)

echo.
rem 2. Cek apakah service Windows Cloudflared berjalan
powershell -NoProfile -Command "$s = Get-Service -Name '*cloudflared*' -ErrorAction SilentlyContinue; if ($s -and $s.Status -eq 'Running') { exit 0 } else { exit 1 }" >nul 2>&1
if %errorlevel% equ 0 (
    echo [OK] Layanan Windows Cloudflared (tunnel smartppi^) aktif.
) else (
    echo [!] Layanan Windows Cloudflared tidak aktif. Jalankan service Cloudflared terlebih dahulu.
)

echo.
rem 3. Uji koneksi domain publik medcore.rsudalmulkmobile.xyz
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri '%TARGET_URL%' -UseBasicParsing -TimeoutSec 6; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %errorlevel% equ 0 (
    echo ====================================================================
    echo  [AKTIF] MEDCORE RM SUDAH ONLINE!
    echo  Alamat : %TARGET_URL%
    echo ====================================================================
    start "" "%TARGET_URL%"
    exit /b 0
)

echo ====================================================================
echo  [BELUM TERROUTING DI CLOUDFLARE DASHBOARD]
echo  Server lokal port 4004 dan layanan Cloudflared di laptop SUDAH SIAP.
echo  Tinggal tambahkan 1 route di Cloudflare Zero Trust Dashboard:
echo    Tunnel    : smartppi (69117cf9-7e37-4509-99e1-aba89293f8fe^)
echo    Subdomain : medcore
echo    Domain    : rsudalmulkmobile.xyz
echo    Type      : HTTP
echo    URL       : 127.0.0.1:4004
echo ====================================================================
echo.
pause
exit /b 0
