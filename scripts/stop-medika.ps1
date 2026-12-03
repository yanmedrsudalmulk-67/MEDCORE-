$ErrorActionPreference = 'SilentlyContinue'
$AppRoot = Split-Path -Parent $PSScriptRoot
$PidFile = Join-Path $AppRoot 'data\server.pid'

if (Test-Path -LiteralPath $PidFile) {
    $raw = (Get-Content -LiteralPath $PidFile -Raw).Trim()
    $pidPart = ($raw -split ':')[0]
    if ($pidPart -match '^\d+$') {
        $procId = [int]$pidPart
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if ($proc) {
            Stop-Process -Id $procId -Force
        }
    }
    Remove-Item -LiteralPath $PidFile -Force
}

$medikaNodeProcs = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -like "*$AppRoot*" -and $_.CommandLine -like "*next*start*" }
foreach ($p in $medikaNodeProcs) {
    Stop-Process -Id $p.ProcessId -Force
}
