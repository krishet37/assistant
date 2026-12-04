@echo off
cd /d "%~dp0"
if not exist node_modules\electron\dist (
  echo Installing Friday the first time...
  call npm install
)
start "" npx electron ui\app-main.js
