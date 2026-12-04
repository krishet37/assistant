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

# curl.exe ships with Windows 10/11, shows progress and is much faster than
# Invoke-WebRequest for big files; fall back if it's missing.
function Get-File([string]$Url, [string]$Out) {
  $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
  if (Test-Path $curl) {
    & $curl -L --fail --retry 3 -o $Out $Url
    if ($LASTEXITCODE -ne 0) { throw "Download failed ($LASTEXITCODE): $Url" }
  } else {
    Invoke-WebRequest $Url -OutFile $Out -UseBasicParsing
  }
}

$cli = Get-ChildItem -Path $dir -Recurse -Filter 'whisper-cli.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $cli) {
  Write-Host ' Finding the latest Whisper program for Windows...'
  # The "latest" release is sometimes source-only, so look through recent
  # releases for the first one that ships the plain Windows x64 build.
  $url = $null
  try {
    $rels = Invoke-RestMethod 'https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=30' -Headers @{ 'User-Agent' = 'Friday-setup' } -UseBasicParsing
    foreach ($want in @('whisper-bin-x64.zip', 'whisper-blas-bin-x64.zip')) {
      foreach ($r in $rels) {
        $a = $r.assets | Where-Object { $_.name -eq $want } | Select-Object -First 1
        if ($a) { $url = $a.browser_download_url; break }
      }
      if ($url) { break }
    }
  } catch { Write-Host " Could not list releases: $($_.Exception.Message)" }
  if (-not $url) { $url = 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.7.6/whisper-bin-x64.zip' }
  Write-Host " Downloading $url"
  $zip = Join-Path $env:TEMP 'whisper-bin-x64.zip'
  Get-File $url $zip
  Expand-Archive $zip -DestinationPath $dir -Force
  Remove-Item $zip -ErrorAction SilentlyContinue
  $cli = Get-ChildItem -Path $dir -Recurse -Filter 'whisper-cli.exe' | Select-Object -First 1
  if (-not $cli) { Write-Host ' Could not find whisper-cli.exe in the download.'; exit 1 }
}
$modelPath = Join-Path $dir $Model
if (-not (Test-Path $modelPath) -or (Get-Item $modelPath).Length -lt 50MB) {
  Write-Host " Downloading the speech model $Model (about 550 MB, a few minutes)..."
  Get-File "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$Model" $modelPath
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
# whisper-cli prints its help on stderr; PowerShell 5 treats that as an error
# under 'Stop', so relax it for this one check and judge by whether it ran.
$ErrorActionPreference = 'Continue'
$null = & $cli.FullName --help 2>&1
if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne 1) {
  Write-Host " Whisper is installed but did not start (code $LASTEXITCODE). It may need the Microsoft Visual C++ Redistributable:"
  Write-Host '   https://aka.ms/vs/17/release/vc_redist.x64.exe'
}
Write-Host " Whisper ready: $($cli.FullName)"
Write-Host ' Restart Friday. Settings -> Meeting audio should say "Both sides of the call".'
