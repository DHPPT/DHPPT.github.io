# 本地电脑相册只读桥接代理 (`pc-agent`)

让你的本地电脑无需公网 IP、无需 IPv6、无需改动路由器、无需开放任何本地端口，开机运行即可把指定照片文件夹（完整保留多级子文件夹分类结构）安全映射到云端私人相册浏览器中。

## 电脑侧准备（3 步）

1. 确保电脑已安装 **Node.js 18+**（[nodejs.org](https://nodejs.org/)）。
2. 复制 `config.example.json` 为 `config.local.json`，修改三项配置：
   - `serverWsUrl`：云端地址（如 `ws://39.106.164.141/ws/pc-bridge`，备案开 HTTPS 后改为 `wss://dihong.wang/ws/pc-bridge`）
   - `secret`：云端服务器 `/etc/dihong-hub.env` 中的 `PC_BRIDGE_SECRET`
   - `photoDir`：你要共享浏览的本地照片根目录（例如 `D:\Photos`）
3. 双击 `start.bat`（或在终端运行 `npm install && npm start`）即可上线；如想开机静默自启，可把 `start.bat` 的快捷方式放进 Windows 启动文件夹（`Win+R` 输入 `shell:startup`）。
