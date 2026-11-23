# Build Windows portable package / installer
# Usage: powershell -ExecutionPolicy Bypass -File scripts\build-portable.ps1
# If Inno Setup 6 is installed, also produces release\RabbitRobot-Setup.exe

param(
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Wizard images / app icon (regenerate if missing)
if (-not (Test-Path (Join-Path $root 'scripts\portable\wizard-large.png'))) {
  Write-Host '==> Generating brand assets...'
  & powershell -ExecutionPolicy Bypass -File (Join-Path $root 'scripts\portable\make-brand-assets.ps1')
}

if (-not $SkipBuild) {
  Write-Host '==> Building server and client...'
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
}

$release = Join-Path $root 'release'
$stage = Join-Path $release 'RabbitRobot'
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force $stage | Out-Null
New-Item -ItemType Directory -Force (Join-Path $stage 'server'), (Join-Path $stage 'client'), (Join-Path $stage 'node_modules') | Out-Null

Write-Host '==> Copying build output and Node runtime...'
Copy-Item (Join-Path $root 'server\dist') (Join-Path $stage 'server\dist') -Recurse
Copy-Item (Join-Path $root 'server\package.json') (Join-Path $stage 'server\package.json') -Force
Copy-Item (Join-Path $root 'client\dist') (Join-Path $stage 'client\dist') -Recurse
Copy-Item (Get-Command node).Source (Join-Path $stage 'node.exe')

Write-Host '==> Collecting production dependencies...'
$prev = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$paths = & npm ls --omit=dev --parseable --all 2>$null
$ErrorActionPreference = $prev
if (-not $paths) { throw 'npm ls failed' }
foreach ($p in $paths) {
  $clean = "$p".Trim()
  if (-not $clean -or $clean -notmatch '\\node_modules\\') { continue }
  $rel = $clean.Substring($root.Length).TrimStart('\')
  if (-not $rel -or $rel -like 'node_modules\@new-bot*') { continue }
  if ($rel -like 'node_modules\@deepseek-ai\dsh-tools*') { continue }
  if (-not (Test-Path $clean)) { continue }
  $dest = Join-Path $stage $rel
  if (-not (Test-Path $dest)) {
    $parent = Split-Path $dest -Parent
    if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Force $parent | Out-Null }
    try { Copy-Item $clean $dest -Recurse -Force } catch { Write-Warning "skip $rel" }
  }
}

# Local DSH compatibility shim (file: dependency may become a broken junction)
$shimSrc = Join-Path $root 'vendor\dsh-tools-shim'
$shimDst = Join-Path $stage 'node_modules\@deepseek-ai\dsh-tools'
if (-not (Test-Path (Join-Path $shimDst 'index.js'))) {
  New-Item -ItemType Directory -Force $shimDst | Out-Null
  Copy-Item (Join-Path $shimSrc '*') $shimDst -Recurse -Force
}

Write-Host '==> Writing launcher scripts...'
Copy-Item (Join-Path $root 'scripts\portable\start.cmd') $stage -Force
Copy-Item (Join-Path $root 'scripts\portable\start-hidden.vbs') $stage -Force
Copy-Item (Join-Path $root 'scripts\portable\stop.cmd') $stage -Force
Copy-Item (Join-Path $root 'scripts\portable\RabbitRobot.ico') $stage -Force

Write-Host '==> Creating zip...'
$zip = Join-Path $release 'RabbitRobot-portable.zip'
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
Write-Host "    Portable zip: $zip"

Write-Host '==> Preparing installer script...'
$iss = Join-Path $release 'RabbitRobot.iss'
Copy-Item (Join-Path $root 'scripts\portable\RabbitRobot.iss') $iss -Force
Copy-Item (Join-Path $root 'scripts\portable\ChineseSimplified.isl') $release -Force
Copy-Item (Join-Path $root 'scripts\portable\wizard-large.png') $release -Force
Copy-Item (Join-Path $root 'scripts\portable\wizard-small.png') $release -Force
Copy-Item (Join-Path $root 'scripts\portable\wizard-back.png') $release -Force

$iscc = @(
  (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe'),
  'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
  'C:\Program Files\Inno Setup 6\ISCC.exe'
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($iscc) {
  Write-Host "==> Compiling installer with $iscc"
  & $iscc /Qp $iss
  if ($LASTEXITCODE -eq 0) {
    Write-Host "    Installer: $(Join-Path $release 'RabbitRobot-Setup.exe')"
  } else {
    Write-Warning 'Inno Setup failed, see output above'
  }
} else {
  Write-Host ''
  Write-Host 'Inno Setup 6 not found. RabbitRobot.iss has been generated.' -ForegroundColor Yellow
  Write-Host 'Install Inno Setup and rerun this script to produce RabbitRobot-Setup.exe:' -ForegroundColor Yellow
  Write-Host '  winget install --id JRSoftware.InnoSetup -e' -ForegroundColor Yellow
  Write-Host 'Or use the portable package directly: release\RabbitRobot\start.cmd' -ForegroundColor Yellow
}

Write-Host ''
Write-Host 'Done.' -ForegroundColor Green
