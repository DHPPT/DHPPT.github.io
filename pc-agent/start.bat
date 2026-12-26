@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE_BIN=node"
where node >nul 2>nul
if not errorlevel 1 goto :HAS_NODE
if exist "C:\Program Files\nodejs\node.exe" (
  set "PATH=C:\Program Files\nodejs;%PATH%"
  goto :HAS_NODE
)
echo [ERROR] Node.js is not installed on this PC.
echo Please download and install Node.js LTS first:
echo   https://nodejs.org/
echo   (China mirror: https://npmmirror.com/mirrors/node/latest-v22.x/)
echo After installing, double-click start.bat again.
pause
exit /b 1

:HAS_NODE
if exist "node_modules\ws" goto :CHECK_SHARP
echo [1/2] Installing dependencies from China mirror...
call npm install --registry=https://registry.npmmirror.com --no-audit --no-fund
goto :RUN_AGENT

:CHECK_SHARP
if exist "node_modules\sharp" goto :RUN_AGENT
echo [1/2] Installing sharp for fast local WebP thumbnails...
call npm install sharp --registry=https://registry.npmmirror.com --no-audit --no-fund

:RUN_AGENT
echo [2/2] Starting PC Album Agent...
node agent.mjs
pause
