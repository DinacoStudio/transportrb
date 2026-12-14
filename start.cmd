@echo off
cd /d "%~dp0"
if not exist "dist\index.html" (
  call npm.cmd ci || exit /b 1
  call npm.cmd run build || exit /b 1
)
node -e "fetch('http://127.0.0.1:5173/').then(r=>r.text()).then(s=>process.exit(s.includes('bus.svg')?0:1)).catch(()=>process.exit(1))"
if %errorlevel% equ 0 (
  start "" http://localhost:5173/
  exit /b 0
)
start "" http://localhost:5173/
node server.mjs
pause
