@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未检测到 Node.js！请先前往 https://nodejs.org/ 下载安装 LTS 版本后重新双击运行。
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo 首次运行，正在安装依赖...
  call npm install --registry=https://registry.npmmirror.com --no-audit --no-fund --omit=optional
)
echo 正在启动本地电脑相册只读桥接服务...
node agent.mjs
pause
