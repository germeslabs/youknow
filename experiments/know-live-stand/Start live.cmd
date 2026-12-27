@echo off
cd /d "%~dp0"
start "" /min cmd /c "timeout /t 4 >nul & start http://localhost:4600"
echo Know live stand. Close this window to stop it.
node server.mjs
pause
