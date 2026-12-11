$ErrorActionPreference = 'Stop'

$AppRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $AppRoot

$DataDir = Join-Path $AppRoot 'data'
if (-not (Test-Path -LiteralPath $DataDir)) {
    New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}

$PidFile = Join-Path $DataDir 'server.pid'
$StdOutLog = Join-Path $DataDir 'server.log'
$StdErrLog = Join-Path $DataDir 'server.err.log'
$TargetPort = 4004

function Test-MedikaServer {
    param([int]$Port)
    foreach ($hostName in @('127.0.0.1', 'localhost')) {
        try {
            $resp = Invoke-RestMethod -Uri "http://${hostName}:$Port/api/store" -TimeoutSec 2 -ErrorAction Stop
            if ($resp -and $resp.ok -eq $true -and $resp.state -and $resp.state.records) {
                return $true
            }
        } catch {
        }
    }
    return $false
}

function Test-PortInUse {
    param([int]$Port)
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $async = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        $connected = $async.AsyncWaitHandle.WaitOne(250, $false)
        if ($connected -and $client.Connected) {
            $client.EndConnect($async)
            $client.Close()
            return $true
        }
        $client.Close()
    } catch {
        return $false
    }
    return $false
}

# 1. Reuse already-running MEDIKA RM server on port 4004 if found
if (Test-MedikaServer -Port $TargetPort) {
    Start-Process "http://localhost:$TargetPort"
    exit 0
}

# 2. Ensure port 4004 is free so it does not collide with other apps
if (Test-PortInUse -Port $TargetPort) {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show(
        "Port localhost:$TargetPort sedang dipakai aplikasi lain.",
        "MEDIKA RM",
        'OK',
        'Error'
    ) | Out-Null
    exit 1
}

# 3. Ensure dependencies and production build exist
$NextCli = Join-Path $AppRoot 'node_modules\next\dist\bin\next'
if (-not (Test-Path -LiteralPath $NextCli)) {
    & npm.cmd install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

$BuildId = Join-Path $AppRoot '.next\BUILD_ID'
if (-not (Test-Path -LiteralPath $BuildId)) {
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

# 4. Launch Next.js server in the background
$NodeExe = (Get-Command node -ErrorAction Stop).Source
$ArgsList = "`"$NextCli`" start -p $TargetPort -H 0.0.0.0"
$Proc = Start-Process -FilePath $NodeExe `
    -ArgumentList $ArgsList `
    -WorkingDirectory $AppRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $StdOutLog `
    -RedirectStandardError $StdErrLog `
    -PassThru

Set-Content -LiteralPath $PidFile -Value "$($Proc.Id):$TargetPort" -Encoding ASCII

# 5. Wait until localhost responds before opening browser
$Ready = $false
for ($i = 0; $i -lt 90; $i++) {
    if ($Proc.HasExited) { break }
    if (Test-MedikaServer -Port $TargetPort) {
        $Ready = $true
        break
    }
    Start-Sleep -Milliseconds 300
}

if ($Ready) {
    Start-Process "http://localhost:$TargetPort"
    exit 0
} else {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show(
        "Server MEDIKA RM gagal dijalankan di localhost:$TargetPort. Cek log di $StdErrLog",
        "MEDIKA RM",
        'OK',
        'Error'
    ) | Out-Null
    exit 1
}
