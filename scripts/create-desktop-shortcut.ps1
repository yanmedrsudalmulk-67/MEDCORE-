$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

$AppRoot = Split-Path -Parent $PSScriptRoot
$IconPath = Join-Path $PSScriptRoot 'medika-rm.ico'
$BatPath = Join-Path $AppRoot 'Buka MEDIKA RM.bat'
$LocalShortcutPath = Join-Path $AppRoot 'MEDCORE RM.lnk'
$DesktopDir = [Environment]::GetFolderPath('Desktop')
$DesktopShortcutPath = Join-Path $DesktopDir 'MEDCORE RM.lnk'

function New-RoundedRectPath {
    param([float]$X, [float]$Y, [float]$W, [float]$H, [float]$R)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $R * 2
    $path.AddArc($X, $Y, $d, $d, 180, 90)
    $path.AddArc($X + $W - $d, $Y, $d, $d, 270, 90)
    $path.AddArc($X + $W - $d, $Y + $H - $d, $d, $d, 0, 90)
    $path.AddArc($X, $Y + $H - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function Render-IconPngBytes {
    param([int]$Size)
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.Clear([System.Drawing.Color]::Transparent)

    $pad = [Math]::Max(1.0, $Size * 0.06)
    $box = $Size - ($pad * 2)
    $radius = $box * 0.24

    $rect = New-Object System.Drawing.RectangleF($pad, $pad, $box, $box)
    $bgPath = New-RoundedRectPath -X $pad -Y $pad -W $box -H $box -R $radius

    $c1 = [System.Drawing.Color]::FromArgb(255, 91, 80, 240)
    $c2 = [System.Drawing.Color]::FromArgb(255, 123, 114, 255)
    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $c1, $c2, 45.0)
    $g.FillPath($brush, $bgPath)

    $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(70, 255, 255, 255), [Math]::Max(1.0, $Size * 0.025))
    $g.DrawPath($borderPen, $bgPath)

    $penWidth = [Math]::Max(1.6, $Size * 0.085)
    $pulsePen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, $penWidth)
    $pulsePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pulsePen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pulsePen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

    $pts = @(
        (New-Object System.Drawing.PointF(($Size * 0.20), ($Size * 0.54))),
        (New-Object System.Drawing.PointF(($Size * 0.34), ($Size * 0.54))),
        (New-Object System.Drawing.PointF(($Size * 0.43), ($Size * 0.28))),
        (New-Object System.Drawing.PointF(($Size * 0.55), ($Size * 0.72))),
        (New-Object System.Drawing.PointF(($Size * 0.65), ($Size * 0.44))),
        (New-Object System.Drawing.PointF(($Size * 0.80), ($Size * 0.44)))
    )
    $g.DrawLines($pulsePen, $pts)

    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()

    $ms.Dispose()
    $pulsePen.Dispose()
    $borderPen.Dispose()
    $brush.Dispose()
    $bgPath.Dispose()
    $g.Dispose()
    $bmp.Dispose()
    return ,$bytes
}

# Build multi-size PNG-backed ICO
$sizes = @(16, 32, 48, 256)
$frames = @()
foreach ($sz in $sizes) {
    $frames += ,@($sz, (Render-IconPngBytes -Size $sz))
}

$fs = [System.IO.File]::Open($IconPath, [System.IO.FileMode]::Create)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]$frames.Count)

$offset = 6 + (16 * $frames.Count)
foreach ($frame in $frames) {
    $sz = [int]$frame[0]
    $png = [byte[]]$frame[1]
    $dimByte = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
    $bw.Write($dimByte)
    $bw.Write($dimByte)
    $bw.Write([byte]0)
    $bw.Write([byte]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]32)
    $bw.Write([UInt32]$png.Length)
    $bw.Write([UInt32]$offset)
    $offset += $png.Length
}
foreach ($frame in $frames) {
    $png = [byte[]]$frame[1]
    $bw.Write($png)
}
$bw.Close()
$fs.Close()

function Save-MedikaShortcut {
    param([string]$OutPath)
    $wsh = New-Object -ComObject WScript.Shell
    $shortcut = $wsh.CreateShortcut($OutPath)
    $shortcut.TargetPath = $BatPath
    $shortcut.Arguments = ""
    $shortcut.WindowStyle = 1
    $shortcut.WorkingDirectory = $AppRoot
    $shortcut.IconLocation = "$IconPath, 0"
    $shortcut.Description = "Buka Aplikasi Rekam Medis MEDCORE RM (http://localhost:3006)"
    $shortcut.Save()
}

# Always save a copy inside the project folder
Save-MedikaShortcut -OutPath $LocalShortcutPath
Write-Output "ICON_CREATED: $IconPath"
Write-Output "LOCAL_SHORTCUT_CREATED: $LocalShortcutPath"

# Attempt to save directly to the Windows Desktop folder
try {
    Save-MedikaShortcut -OutPath $DesktopShortcutPath
    Write-Output "DESKTOP_SHORTCUT_CREATED: $DesktopShortcutPath"
    Write-Host ""
    Write-Host "BERHASIL: Shortcut 'MEDCORE RM' sudah dibuat di Desktop ($DesktopShortcutPath)." -ForegroundColor Green
} catch {
    Write-Output "DESKTOP_SHORTCUT_BLOCKED: $($_.Exception.Message)"
    Write-Host ""
    Write-Host "GAGAL menulis ke Desktop: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
