@echo off
chcp 65001 >nul
cd /d "%~dp0source"
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.18 이상을 설치한 뒤 다시 실행하세요.
  pause
  exit /b 1
)
call npm ci --ignore-scripts
if errorlevel 1 goto end
call npx playwright install chromium
:end
pause
