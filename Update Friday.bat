@echo off
rem Update Friday: pull the latest code, then re-run setup (fetches only what's missing).
cd /d "%~dp0"
echo Updating Friday...
where git >nul 2>nul || (echo Git is not installed, or this folder is not a clone. Install Git, or re-clone Friday. & pause & exit /b 1)
git pull
if errorlevel 1 (echo.& echo git pull failed - check your internet or any local changes. & pause & exit /b 1)
if exist "Setup Friday.bat" (call "Setup Friday.bat") else (echo Setup Friday.bat not found - run: npm install & pause)
echo.
echo Friday is up to date. You can close this window.
pause
