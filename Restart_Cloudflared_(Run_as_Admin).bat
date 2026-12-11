@echo off
title Restart Service Cloudflared (Terapkan Route medcore.rsudalmulkmobile.xyz)
color 0B
cd /d "%~dp0"

echo ====================================================================
echo      RESTART WINDOWS SERVICE CLOUDFLARED (TUNNEL SMARTPPI)
echo         Mengaktifkan https://medcore.rsudalmulkmobile.xyz
echo ====================================================================
echo.
echo Pastikan file ini dijalankan dengan: Klik Kanan -^> Run as Administrator!
echo.

net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [PERLU AKSES ADMIN] Silakan klik kanan file ini ^> Run as Administrator.
    pause
    exit /b 1
)

echo [*] Memastikan server lokal MEDCORE RM port 4004 aktif...
wscript.exe "%~dp0Jalankan_Server_MEDCORE_Background.vbs"

echo [*] Me-restart service Cloudflared agar memuat Route Version 13 terbaru...
net stop Cloudflared
timeout /t 2 /nobreak >nul
net start Cloudflared

echo [*] Menunggu koneksi tunnel aktif ke Cloudflare Edge...
timeout /t 5 /nobreak >nul

echo [*] Mengosongkan cache DNS lokal Windows...
ipconfig /flushdns >nul

echo [*] Menguji akses https://medcore.rsudalmulkmobile.xyz ...
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'https://medcore.rsudalmulkmobile.xyz/' -UseBasicParsing -TimeoutSec 8; Write-Host ('[OK] HTTP ' + $r.StatusCode + ' - https://medcore.rsudalmulkmobile.xyz AKTIF!') -ForegroundColor Green } catch { $c = & curl.exe -s -o NUL -w '%%{http_code}' --resolve medcore.rsudalmulkmobile.xyz:443:104.21.41.38 https://medcore.rsudalmulkmobile.xyz/; if ($c -eq '200' -or $c -eq '302') { Write-Host ('[OK] Tunnel aktif (HTTP ' + $c + ') - silakan buka https://medcore.rsudalmulkmobile.xyz di Chrome!') -ForegroundColor Green } else { Write-Host ('[INFO] Status edge HTTP ' + $c + ' (' + $_.Exception.Message + ')') -ForegroundColor Yellow } }"

echo.
pause
