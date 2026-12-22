@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.18 이상을 설치한 뒤 다시 실행하세요.
  pause
  exit /b 1
)
node -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]>22 || (v[0]===22&&v[1]>=18)?0:1)"
if errorlevel 1 (
  echo Node.js 22.18 이상이 필요합니다.
  pause
  exit /b 1
)
start "" "http://127.0.0.1:4173/"
node serve.mjs
pause
