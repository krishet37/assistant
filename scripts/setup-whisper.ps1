# Installs Whisper (accurate, local speech-to-text for meetings: English,
# Hindi, Hinglish) next to Friday and points .env at it. Nothing leaves the PC
# once it's downloaded. Downloads about 600 MB the first time.
param([string]$Model = 'ggml-large-v3-turbo-q5_0.bin')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $root 'whisper'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'

$cli = Get-ChildItem -Path $dir -Recurse -Filter 'whisper-cli.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $cli) {
  Write-Host ' Downloading the Whisper program (about 5 MB)...'
  $zip = Join-Path $env:TEMP 'whisper-bin-x64.zip'
  Invoke-WebRequest 'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip' -OutFile $zip -UseBasicParsing
  Expand-Archive $zip -DestinationPath $dir -Force
  Remove-Item $zip -ErrorAction SilentlyContinue
  $cli = Get-ChildItem -Path $dir -Recurse -Filter 'whisper-cli.exe' | Select-Object -First 1
  if (-not $cli) { Write-Host ' Could not find whisper-cli.exe in the download.'; exit 1 }
}
$modelPath = Join-Path $dir $Model
if (-not (Test-Path $modelPath) -or (Get-Item $modelPath).Length -lt 50MB) {
  Write-Host " Downloading the speech model $Model (about 550 MB, a few minutes)..."
  Invoke-WebRequest "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$Model" -OutFile $modelPath -UseBasicParsing
}

# point .env at it (replace old lines, keep everything else)
$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) { Copy-Item (Join-Path $root '.env.example') $envFile }
$lines = Get-Content $envFile | Where-Object { $_ -notmatch '^\s*FRIDAY_WHISPER_(BIN|MODEL|LANG)\s*=' }
$lines += "FRIDAY_WHISPER_BIN=$($cli.FullName)"
$lines += "FRIDAY_WHISPER_MODEL=$modelPath"
$lines += 'FRIDAY_WHISPER_LANG=auto'
Set-Content -Path $envFile -Value $lines -Encoding ascii

Write-Host ' Testing Whisper...'
$test = & $cli.FullName --help 2>&1 | Select-Object -First 1
Write-Host " Whisper ready: $($cli.FullName)"
Write-Host ' Restart Friday. Settings -> Meeting audio should say "Both sides of the call".'
