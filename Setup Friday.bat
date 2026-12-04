@echo off
rem Installs everything Friday needs, in this folder. Safe to run again after
rem every "git pull" - it only fetches what's missing.
cd /d "%~dp0"
echo.
echo  Setting up Friday in %CD%
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo  Node.js is not installed. Install the LTS version from https://nodejs.org
  echo  then run this file again.
  pause
  exit /b 1
)
echo  [1/4] Installing Friday's parts...
call npm.cmd install --no-audit --no-fund --loglevel=error
if errorlevel 1 (
  echo  npm install failed - see the message above.
  pause
  exit /b 1
)
echo  [2/4] Checking Electron...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-electron.ps1"
if errorlevel 1 (
  pause
  exit /b 1
)
echo  [3/4] Settings file...
if not exist .env (copy .env.example .env >nul & echo  Created .env) else (echo  .env already there - kept as is)
echo  [4/4] Shortcuts...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\make-shortcuts.ps1"
if not exist "whisper\*" (
  echo.
  choice /m " Set up Whisper for accurate meeting transcripts - English, Hindi, Hinglish (about 600 MB)"
  if not errorlevel 2 powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-whisper.ps1"
)
where ollama >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Note: Ollama ^(the local AI^) is not installed. Get it from https://ollama.com
  echo  then run:  ollama pull qwen3:8b
)
echo.
echo  Done. Start Friday from the "Friday" icon on your Desktop.
echo.
pause
