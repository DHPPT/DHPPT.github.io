@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未检测到 Node.js！请先前往 https://nodejs.org/ 下载安装 LTS 版本后重新双击运行。
  pause
  exit /b 1
)
if not exist "node_modules\ws" (
  echo 首次运行，正在从国内镜像安装依赖（含 sharp 本地缩略图加速）...
  call npm install --registry=https://registry.npmmirror.com --no-audit --no-fund
) else if not exist "node_modules\sharp" (
  echo 正在补充安装 sharp 本地缩略图加速模块（节省 99%% 家庭上行带宽）...
  call npm install sharp --registry=https://registry.npmmirror.com --no-audit --no-fund
)
echo 正在启动本地电脑相册桥接服务...
node agent.mjs
pause
