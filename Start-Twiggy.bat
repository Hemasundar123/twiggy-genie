@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || goto :install
node -e "if (parseInt(process.versions.node.split('.')[0]) < 22) process.exit(1)" || goto :install
echo Opening Twiggy Genie. Keep this window open while using the app.
start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:3000'"
node --env-file-if-exists=.env standalone/server.mjs
if errorlevel 1 pause
exit /b
:install
echo Install Node.js 24 from https://nodejs.org and run this file again.
pause
exit /b 1
