@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "node_modules" (
  echo 首次运行，正在安装依赖...
  call npm install --registry=https://registry.npmmirror.com --no-audit --no-fund
)
echo 正在启动本地电脑相册只读桥接服务...
node agent.mjs
pause
