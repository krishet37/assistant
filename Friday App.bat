@echo off
rem Starts Friday without a terminal window. Runs setup the first time.
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" call "%~dp0Setup Friday.bat"
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0ui\app-main.js"
