@echo off
rem Accurate meeting transcripts (English, Hindi, Hinglish), on this PC.
cd /d "%~dp0"
echo.
echo  Setting up Whisper for meeting transcripts (about 600 MB download)...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-whisper.ps1"
echo.
pause
