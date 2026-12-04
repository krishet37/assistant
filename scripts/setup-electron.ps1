# Makes sure Electron (the program that draws Friday's window) is really
# installed. Newer npm versions skip Electron's own download step, which left
# Friday unable to start. Safe to run any time.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ed = Join-Path $root 'node_modules\electron'
if (-not (Test-Path $ed)) { Write-Host ' Electron package missing - npm install did not finish.'; exit 1 }
$ver = (Get-Content (Join-Path $ed 'package.json') -Raw | ConvertFrom-Json).version
$exe = Join-Path $ed 'dist\electron.exe'
if (-not (Test-Path $exe)) {
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $url = "https://github.com/electron/electron/releases/download/v$ver/electron-v$ver-win32-$arch.zip"
  $zip = Join-Path $env:TEMP "electron-$ver-$arch.zip"
  Write-Host " Downloading Electron $ver ($arch), about 100 MB..."
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest $url -OutFile $zip -UseBasicParsing
  Expand-Archive $zip -DestinationPath (Join-Path $ed 'dist') -Force
  Remove-Item $zip -ErrorAction SilentlyContinue
}
Set-Content -NoNewline -Path (Join-Path $ed 'path.txt') -Value 'electron.exe' -Encoding ascii
Remove-Item (Join-Path $root 'electron.exe') -ErrorAction SilentlyContinue
if (Test-Path $exe) { Write-Host ' Electron ready.' } else { Write-Host ' Electron download failed - your network may block github.com downloads.'; exit 1 }
