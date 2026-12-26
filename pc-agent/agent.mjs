import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

let sharp = null;
try {
  const mod = await import('sharp');
  sharp = mod.default || mod;
} catch {
  console.log('[pc-agent] sharp 未安装，缩略图将自动由云端服务器压缩缓存');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.join(__dirname, 'config.local.json');

function loadConfig() {
  let cfg = {};
  if (fs.existsSync(CONFIG_PATH)) {
    cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  }
  const serverWsUrl = process.env.PC_SERVER_WS_URL || cfg.serverWsUrl || '';
  const secret = process.env.PC_BRIDGE_SECRET || cfg.secret || '';
  const photoDir = process.env.PC_PHOTO_DIR || cfg.photoDir || '';
  const pcName = process.env.PC_NAME || cfg.pcName || os.hostname();
  return { serverWsUrl, secret, photoDir, pcName };
}

const config = loadConfig();
if (!config.serverWsUrl || !config.secret) {
  console.error('缺少 serverWsUrl 或 secret！请检查 config.local.json。');
  process.exit(1);
}

if (!config.photoDir || !fs.existsSync(path.resolve(config.photoDir))) {
  const rl = readline.createInterface({ input, output });
  try {
    console.log('\n首次启动，请设置要共享给手机浏览的照片文件夹（只读，不会修改原图）：');
    const answer = await rl.question('可直接把文件夹拖进此窗口，或粘贴路径后按回车: ');
    const cleaned = answer.trim().replace(/^["']|["']$/g, '');
    if (!cleaned || !fs.existsSync(path.resolve(cleaned))) {
      console.error(`找不到文件夹：${cleaned}`);
      process.exit(1);
    }
    config.photoDir = path.resolve(cleaned);
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({
      serverWsUrl: config.serverWsUrl,
      secret: config.secret,
      photoDir: config.photoDir,
      pcName: config.pcName
    }, null, 2), 'utf8');
    console.log(`已保存配置到 ${CONFIG_PATH}\n`);
  } finally {
    rl.close();
  }
}

const ROOT_DIR = path.resolve(config.photoDir);

const IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif', '.heic', '.heif']);
const MIME_MAP = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif'
};

// id -> { absPath, relPath, ext, size, mtime }
let idMap = new Map();

function makeId(relPath) {
  return crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 16);
}

async function scanPhotoTree() {
  const nextIdMap = new Map();
  const photos = [];
  const folderMap = new Map();

  const ensureFolder = (folderPath) => {
    if (folderMap.has(folderPath)) return folderMap.get(folderPath);
    const parts = folderPath ? folderPath.split('/') : [];
    const name = parts.length ? parts[parts.length - 1] : path.basename(ROOT_DIR);
    const parentPath = parts.length > 1 ? parts.slice(0, -1).join('/') : (parts.length === 1 ? '' : null);
    const info = {
      path: folderPath,
      name,
      parentPath,
      directCount: 0,
      totalCount: 0,
      coverId: ''
    };
    folderMap.set(folderPath, info);
    if (parentPath !== null) ensureFolder(parentPath);
    return info;
  };

  ensureFolder('');

  async function walk(absDir, relDir) {
    let entries = [];
    try {
      entries = await fsp.readdir(absDir, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === '$RECYCLE.BIN' || entry.name === 'System Volume Information') {
        continue;
      }
      const absPath = path.join(absDir, entry.name);
      const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        await walk(absPath, relPath);
        continue;
      }

      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!IMG_EXTS.has(ext)) continue;

      let st;
      try {
        st = await fsp.stat(absPath);
      } catch {
        continue;
      }

      const id = makeId(relPath);
      const folderPath = relDir || '';
      const format = ext.replace('.', '').toUpperCase();

      nextIdMap.set(id, { absPath, relPath, ext, size: st.size, mtime: st.mtimeMs });
      photos.push({
        id,
        name: entry.name,
        folderPath,
        relPath,
        size: st.size,
        format,
        mtime: Math.round(st.mtimeMs)
      });

      const curFolder = ensureFolder(folderPath);
      curFolder.directCount += 1;
      if (!curFolder.coverId) curFolder.coverId = id;

      // 向上累加所有祖先文件夹的 totalCount 与封面图
      let p = folderPath;
      while (p !== null) {
        const f = ensureFolder(p);
        f.totalCount += 1;
        if (!f.coverId) f.coverId = id;
        p = f.parentPath;
      }
    }
  }

  await walk(ROOT_DIR, '');
  idMap = nextIdMap;

  // 只保留包含图片（直接或子目录包含）的文件夹
  const folders = Array.from(folderMap.values())
    .filter((f) => f.path === '' || f.totalCount > 0)
    .sort((a, b) => {
      if (a.path === '') return -1;
      if (b.path === '') return 1;
      return a.path.localeCompare(b.path, 'zh-CN');
    });

  return {
    rootName: path.basename(ROOT_DIR),
    totalPhotos: photos.length,
    folderCount: Math.max(0, folders.length - 1),
    folders,
    photos
  };
}

function packBinaryResponse(headerObj, bodyBuf) {
  const headerBuf = Buffer.from(JSON.stringify(headerObj), 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(headerBuf.length, 0);
  return Buffer.concat([lenBuf, headerBuf, bodyBuf || Buffer.alloc(0)]);
}

async function handleRequest(ws, msg) {
  const { reqId, cmd } = msg;

  try {
    if (cmd === 'scan') {
      const data = await scanPhotoTree();
      ws.send(JSON.stringify({ reqId, ok: true, data }));
      return;
    }

    if (cmd === 'thumb' || cmd === 'raw') {
      if (idMap.size === 0) await scanPhotoTree();
      const rec = idMap.get(msg.id);
      if (!rec) {
        ws.send(packBinaryResponse({ reqId, ok: false, status: 404, error: '照片不存在或已移动' }));
        return;
      }

      const rawBuf = await fsp.readFile(rec.absPath);
      if (cmd === 'thumb' && sharp) {
        try {
          const thumbBuf = await sharp(rawBuf, { failOn: 'none' })
            .rotate()
            .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 78 })
            .toBuffer();
          ws.send(packBinaryResponse({ reqId, ok: true, contentType: 'image/webp' }, thumbBuf));
          return;
        } catch {}
      }

      ws.send(packBinaryResponse({
        reqId,
        ok: true,
        contentType: MIME_MAP[rec.ext] || 'application/octet-stream'
      }, rawBuf));
      return;
    }

    ws.send(JSON.stringify({ reqId, ok: false, error: `未知指令: ${cmd}` }));
  } catch (err) {
    if (cmd === 'thumb' || cmd === 'raw') {
      ws.send(packBinaryResponse({ reqId, ok: false, status: 500, error: err.message || '读取失败' }));
    } else {
      ws.send(JSON.stringify({ reqId, ok: false, error: err.message || '处理失败' }));
    }
  }
}

let retryDelay = 1500;

function connect() {
  console.log(`[pc-agent] 正在连接云端桥接：${config.serverWsUrl} (目录: ${ROOT_DIR})`);
  const ws = new WebSocket(config.serverWsUrl, {
    headers: {
      'x-pc-secret': config.secret,
      'x-pc-name': encodeURIComponent(config.pcName)
    }
  });

  ws.on('open', async () => {
    retryDelay = 1500;
    console.log(`[pc-agent] 已上线！设备名：${config.pcName}`);
    const data = await scanPhotoTree().catch(() => null);
    if (data) {
      console.log(`[pc-agent] 扫描完成：共 ${data.totalPhotos} 张图片，${data.folderCount} 个子文件夹`);
    }
    ws.send(JSON.stringify({
      type: 'hello',
      pcName: config.pcName,
      rootName: path.basename(ROOT_DIR)
    }));
  });

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg && msg.reqId) {
        handleRequest(ws, msg);
      }
    } catch {}
  });

  ws.on('close', (code, reason) => {
    console.log(`[pc-agent] 连接已断开 (${code} ${reason || ''})，${Math.round(retryDelay / 1000)} 秒后重连...`);
    setTimeout(connect, retryDelay);
    retryDelay = Math.min(15000, retryDelay * 1.5);
  });

  ws.on('error', (err) => {
    console.error(`[pc-agent] 网络错误：${err.message}`);
  });
}

connect();
