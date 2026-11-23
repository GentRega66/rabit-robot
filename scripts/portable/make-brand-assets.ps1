# Generate installer brand assets: wizard images + app icon
# Run: powershell -ExecutionPolicy Bypass -File scripts\portable\make-brand-assets.ps1

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent (Split-Path -Parent $here)
$src = Join-Path $root 'client\public\home-hero.jpg'
$outLarge = Join-Path $here 'wizard-large.png'
$outSmall = Join-Path $here 'wizard-small.png'
$outIco = Join-Path $here 'RabbitRobot.ico'

if (-not (Test-Path $src)) { throw "mascot not found: $src" }

$cream = [System.Drawing.Color]::FromArgb(255, 255, 248, 239)
$pinkSoft = [System.Drawing.Color]::FromArgb(255, 253, 226, 236)
$blueSoft = [System.Drawing.Color]::FromArgb(255, 214, 236, 250)
$pink = [System.Drawing.Color]::FromArgb(255, 243, 175, 198)
$blue = [System.Drawing.Color]::FromArgb(255, 143, 198, 235)
$ink = [System.Drawing.Color]::FromArgb(255, 92, 74, 88)
$inkSoft = [System.Drawing.Color]::FromArgb(255, 146, 128, 140)

function New-RoundRect([System.Drawing.RectangleF]$r, [float]$radius) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $radius * 2
  $p.AddArc($r.X, $r.Y, $d, $d, 180, 90)
  $p.AddArc($r.Right - $d, $r.Y, $d, $d, 270, 90)
  $p.AddArc($r.Right - $d, $r.Bottom - $d, $d, $d, 0, 90)
  $p.AddArc($r.X, $r.Bottom - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function Get-Font([string]$name, [float]$size, [System.Drawing.FontStyle]$style) {
  try { return New-Object System.Drawing.Font($name, $size, $style, [System.Drawing.GraphicsUnit]::Pixel) }
  catch { return New-Object System.Drawing.Font('Microsoft YaHei', $size, $style, [System.Drawing.GraphicsUnit]::Pixel) }
}

$mascot = [System.Drawing.Image]::FromFile($src)
$sw = $mascot.Width
$sh = $mascot.Height

# ---------------- large wizard image (164x314 @4x) ----------------
$W = 656; $H = 1256
$card = New-Object System.Drawing.Bitmap $W, $H, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($card)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

$rect = New-Object System.Drawing.RectangleF 0, 0, $W, $H
$bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $cream, $blueSoft, [System.Drawing.Drawing2D.LinearGradientMode]::Vertical)
$blend = New-Object System.Drawing.Drawing2D.ColorBlend 3
$blend.Colors = @($cream, $pinkSoft, $blueSoft)
$blend.Positions = @(0.0, 0.5, 1.0)
$bgBrush.InterpolationColors = $blend
$g.FillRectangle($bgBrush, $rect)

# photo area
$photoTop = 268
$photoH = $H - $photoTop
$cropH = 1300
$cropW = [int]($cropH * ($W / $photoH))
$cropX = [int](0.47 * $sw - $cropW / 2)
if ($cropX -lt 0) { $cropX = 0 }
if ($cropX + $cropW -gt $sw) { $cropX = $sw - $cropW }
$cropY = 60
if ($cropY + $cropH -gt $sh) { $cropY = $sh - $cropH }
$srcRect = New-Object System.Drawing.RectangleF $cropX, $cropY, $cropW, $cropH
$dstRect = New-Object System.Drawing.RectangleF 0, $photoTop, $W, $photoH
$g.DrawImage($mascot, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)

# fade photo top into cream
$fadeH = 190
$fadeRect = New-Object System.Drawing.RectangleF 0, $photoTop, $W, $fadeH
$fadeTop = [System.Drawing.Color]::FromArgb(255, 255, 248, 239)
$fadeEnd = [System.Drawing.Color]::FromArgb(0, 255, 248, 239)
$fade = New-Object System.Drawing.Drawing2D.LinearGradientBrush($fadeRect, $fadeTop, $fadeEnd, [System.Drawing.Drawing2D.LinearGradientMode]::Vertical)
$g.FillRectangle($fade, $fadeRect)

# soft bottom scrim + badge
$botH = 300
$botRect = New-Object System.Drawing.RectangleF 0, ($H - $botH), $W, $botH
$botTop = [System.Drawing.Color]::FromArgb(0, 255, 248, 239)
$botEnd = [System.Drawing.Color]::FromArgb(232, 255, 248, 239)
$bot = New-Object System.Drawing.Drawing2D.LinearGradientBrush($botRect, $botTop, $botEnd, [System.Drawing.Drawing2D.LinearGradientMode]::Vertical)
$g.FillRectangle($bot, $botRect)

$badge = New-Object System.Drawing.RectangleF 42, ($H - 196), ($W - 84), 132
$badgePath = New-RoundRect $badge 46
$badgeBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(232, 255, 255, 255))
$g.FillPath($badgeBrush, $badgePath)
$badgePen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(150, 243, 175, 198)), 4
$g.DrawPath($badgePen, $badgePath)

$fmt = New-Object System.Drawing.StringFormat
$fmt.Alignment = [System.Drawing.StringAlignment]::Center
$fmt.LineAlignment = [System.Drawing.StringAlignment]::Center

$fTitle = Get-Font 'Microsoft YaHei UI' 58 ([System.Drawing.FontStyle]::Bold)
$titleRect = New-Object System.Drawing.RectangleF 0, 26, $W, 82
$g.DrawString('Rabbit Robot', $fTitle, (New-Object System.Drawing.SolidBrush $ink), $titleRect, $fmt)

$fSub = Get-Font 'Microsoft YaHei UI' 32 ([System.Drawing.FontStyle]::Regular)
$subRect = New-Object System.Drawing.RectangleF 0, 112, $W, 52
$g.DrawString('QQ 群聊小机器人', $fSub, (New-Object System.Drawing.SolidBrush $inkSoft), $subRect, $fmt)

$fBadge = Get-Font 'Microsoft YaHei UI' 38 ([System.Drawing.FontStyle]::Bold)
$g.DrawString('小兔机器人', $fBadge, (New-Object System.Drawing.SolidBrush $ink), $badge, $fmt)

$g.Dispose()

# downscale to 164x314
$large = New-Object System.Drawing.Bitmap 164, 314, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g2 = [System.Drawing.Graphics]::FromImage($large)
$g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g2.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g2.DrawImage($card, (New-Object System.Drawing.Rectangle 0, 0, 164, 314))
$g2.Dispose()
$large.Save($outLarge, [System.Drawing.Imaging.ImageFormat]::Png)
$large.Dispose()
$card.Dispose()

# ---------------- small wizard image (58x58 @4x) ----------------
$S = 232
$smallBmp = New-Object System.Drawing.Bitmap $S, $S, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$gs = [System.Drawing.Graphics]::FromImage($smallBmp)
$gs.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$gs.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$gs.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$gs.Clear($cream)
$clip = New-Object System.Drawing.Drawing2D.GraphicsPath
$clip.AddEllipse(6, 6, ($S - 12), ($S - 12))
$gs.SetClip($clip)
$faceSize = 700
$faceX = [int](0.55 * $sw - $faceSize / 2)
$faceY = 120
if ($faceY + $faceSize -gt $sh) { $faceY = $sh - $faceSize }
$gs.DrawImage($mascot, (New-Object System.Drawing.RectangleF 6, 6, ($S - 12), ($S - 12)), (New-Object System.Drawing.RectangleF $faceX, $faceY, $faceSize, $faceSize), [System.Drawing.GraphicsUnit]::Pixel)
$gs.ResetClip()
$gs.DrawEllipse((New-Object System.Drawing.Pen ($pink, 8)), 6, 6, ($S - 12), ($S - 12))
$gs.Dispose()
$smallBmp.Save($outSmall, [System.Drawing.Imaging.ImageFormat]::Png)
$smallBmp.Dispose()

# ---------------- wizard background (cream + pink/blue blobs + mascot watermark) ----------------
$BW = 960; $BH = 720
$back = New-Object System.Drawing.Bitmap $BW, $BH, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$gb = [System.Drawing.Graphics]::FromImage($back)
$gb.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$gb.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$gb.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$gb.Clear($cream)

$pinkBlob = New-Object System.Drawing.Drawing2D.GraphicsPath
$pinkBlob.AddEllipse(470, -260, 860, 860)
$pgb = New-Object System.Drawing.Drawing2D.PathGradientBrush ($pinkBlob)
$pgb.CenterColor = [System.Drawing.Color]::FromArgb(165, 249, 190, 212)
$pgb.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 249, 190, 212))
$gb.FillPath($pgb, $pinkBlob)

$blueBlob = New-Object System.Drawing.Drawing2D.GraphicsPath
$blueBlob.AddEllipse(-300, 300, 980, 980)
$bgb = New-Object System.Drawing.Drawing2D.PathGradientBrush ($blueBlob)
$bgb.CenterColor = [System.Drawing.Color]::FromArgb(175, 140, 198, 238)
$bgb.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 140, 198, 238))
$gb.FillPath($bgb, $blueBlob)

# mascot watermark on its own transparent layer, then apply a soft edge mask
$layer = New-Object System.Drawing.Bitmap $BW, $BH, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$gl = [System.Drawing.Graphics]::FromImage($layer)
$gl.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$gl.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$ia = New-Object System.Drawing.Imaging.ImageAttributes
$cm = New-Object System.Drawing.Imaging.ColorMatrix
$cm.Matrix33 = 0.22
$ia.SetColorMatrix($cm)
$px = 500; $py = 30; $pw = 447; $ph = 670
$gl.DrawImage($mascot, (New-Object System.Drawing.Rectangle $px, $py, $pw, $ph), 0, 0, $sw, $sh, [System.Drawing.GraphicsUnit]::Pixel, $ia)
$gl.Dispose()

$rectL = New-Object System.Drawing.Rectangle 0, 0, $BW, $BH
$data = $layer.LockBits($rectL, [System.Drawing.Imaging.ImageLockMode]::ReadWrite, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$stride = $data.Stride
$bytes = New-Object byte[] ($stride * $BH)
[System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $bytes.Length)

$fadeL = 160.0; $fadeR = 70.0; $fadeT = 130.0; $fadeB = 170.0
$baseA = 56
for ($y = 0; $y -lt $ph; $y++) {
  $yy = $py + $y
  $my = 1.0
  if ($y -lt $fadeT) { $my = $y / $fadeT }
  $dy = ($ph - 1 - $y)
  if ($dy -lt $fadeB) { $mb = $dy / $fadeB; if ($mb -lt $my) { $my = $mb } }
  $rowBase = $yy * $stride
  for ($x = 0; $x -lt $pw; $x++) {
    $mx = 1.0
    if ($x -lt $fadeL) { $mx = $x / $fadeL }
    $dx = ($pw - 1 - $x)
    if ($dx -lt $fadeR) { $mr = $dx / $fadeR; if ($mr -lt $mx) { $mx = $mr } }
    $a = [int]($baseA * $mx * $my)
    $bytes[$rowBase + ($px + $x) * 4 + 3] = [byte]$a
  }
}
[System.Runtime.InteropServices.Marshal]::Copy($bytes, 0, $data.Scan0, $bytes.Length)
$layer.UnlockBits($data)
$gb.DrawImage($layer, 0, 0)
$layer.Dispose()
$gb.Dispose()

$backSmall = New-Object System.Drawing.Bitmap 480, 360, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$gb2 = [System.Drawing.Graphics]::FromImage($backSmall)
$gb2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$gb2.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$gb2.DrawImage($back, (New-Object System.Drawing.Rectangle 0, 0, 480, 360))
$gb2.Dispose()
$backSmall.Save((Join-Path $here 'wizard-back.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$backSmall.Dispose()
$back.Dispose()

# ---------------- app icon (multi-size PNG ico) ----------------
$sizes = @(16, 32, 48, 64, 128, 256)
$pngs = @()
foreach ($sz in $sizes) {
  $ib = New-Object System.Drawing.Bitmap $sz, $sz, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $gi = [System.Drawing.Graphics]::FromImage($ib)
  $gi.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $gi.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gi.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $gi.Clear($cream)
  $cp = New-Object System.Drawing.Drawing2D.GraphicsPath
  $cp.AddEllipse(1, 1, ($sz - 2), ($sz - 2))
  $gi.SetClip($cp)
  $gi.DrawImage($mascot, (New-Object System.Drawing.RectangleF 1, 1, ($sz - 2), ($sz - 2)), (New-Object System.Drawing.RectangleF $faceX, $faceY, $faceSize, $faceSize), [System.Drawing.GraphicsUnit]::Pixel)
  $gi.ResetClip()
  $ringW = [Math]::Max(1, [int]($sz * 0.045))
  $gi.DrawEllipse((New-Object System.Drawing.Pen ($pink, $ringW)), 1, 1, ($sz - 2), ($sz - 2))
  $gi.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $ib.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $pngs += , $ms.ToArray()
  $ib.Dispose()
  $ms.Dispose()
}

$fs = [System.IO.File]::Create($outIco)
$bw = New-Object System.IO.BinaryWriter $fs
$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $sz = $sizes[$i]
  $dim = if ($sz -ge 256) { 0 } else { $sz }
  $bw.Write([byte]$dim)
  $bw.Write([byte]$dim)
  $bw.Write([byte]0)
  $bw.Write([byte]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]32)
  $bw.Write([UInt32]$pngs[$i].Length)
  $bw.Write([UInt32]$offset)
  $offset += $pngs[$i].Length
}
foreach ($p in $pngs) { $bw.Write($p) }
$bw.Flush()
$bw.Close()
$fs.Close()

$mascot.Dispose()
Write-Host "brand assets written to $here"
