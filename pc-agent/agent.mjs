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
  console.log('[pc-agent] sharp 已就绪：缩略图将在电脑本地压缩为 ~20KB WebP（节省 99% 上行流量）');
} catch {
  console.log('[pc-agent] sharp 未安装：缩略图将自动由云端服务器压缩缓存（建议运行 npm install 启用本地压图）');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.join(__dirname, 'config.local.json');
const WRITABLE_DB_PATH = path.join(__dirname, 'writable-roots.json');
const LOCAL_THUMB_CACHE = path.join(__dirname, '.thumb-cache');
const MAX_LOCAL_CACHE_BYTES = 500 * 1024 * 1024; // 500 MB local thumb cache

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
    console.log('\n首次启动，请设置要共享给手机浏览的照片根目录（原始目录严格只读，绝不删改原图）：');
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
await fsp.mkdir(LOCAL_THUMB_CACHE, { recursive: true });

// ===================== 可读写目录白名单（仅允许由系统新建的文件夹及其子目录） =====================
let writableRoots = [];
try {
  if (fs.existsSync(WRITABLE_DB_PATH)) {
    const parsed = JSON.parse(fs.readFileSync(WRITABLE_DB_PATH, 'utf8'));
    if (Array.isArray(parsed)) writableRoots = parsed.map(normalizeRel).filter(Boolean);
  }
} catch {
  writableRoots = [];
}

function saveWritableRoots() {
  fs.writeFileSync(WRITABLE_DB_PATH, JSON.stringify(writableRoots, null, 2), 'utf8');
}

function normalizeRel(p) {
  return String(p || '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
}

function isWritableRelPath(relPath) {
  const norm = normalizeRel(relPath);
  if (!norm) return false;
  const lower = norm.toLowerCase();
  return writableRoots.some((root) => {
    const r = root.toLowerCase();
    return lower === r || lower.startsWith(`${r}/`);
  });
}

function resolveSafePath(relPath) {
  const norm = normalizeRel(relPath);
  const abs = norm ? path.resolve(ROOT_DIR, norm) : ROOT_DIR;
  if (abs !== ROOT_DIR && !abs.startsWith(ROOT_DIR + path.sep)) {
    throw Object.assign(new Error('非法路径访问'), { status: 403 });
  }
  return { norm, abs };
}

function sanitizeName(name) {
  const decoded = (() => {
    try { return decodeURIComponent(String(name || '')); } catch { return String(name || ''); }
  })();
  return path.basename(decoded).replace(/[\r\n\0<>:"/\\|?*]+/g, '_').trim().slice(0, 120);
}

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

function makeId(relPath) {
  return crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 16);
}

// ===================== 本地缩略图并发队列（最多 4 并发） + LRU 清理 =====================
let activeThumbJobs = 0;
const thumbQueue = [];
const inflightThumbs = new Map();
let localCacheWrites = 0;

function runWithThumbQueue(taskFn) {
  return new Promise((resolve, reject) => {
    const execute = async () => {
      activeThumbJobs++;
      try {
        resolve(await taskFn());
      } catch (err) {
        reject(err);
      } finally {
        activeThumbJobs--;
        if (thumbQueue.length > 0) {
          const next = thumbQueue.shift();
          next();
        }
      }
    };
    if (activeThumbJobs < 4) execute();
    else thumbQueue.push(execute);
  });
}

async function pruneLocalThumbCache() {
  try {
    const names = await fsp.readdir(LOCAL_THUMB_CACHE);
    const items = [];
    let total = 0;
    for (const n of names) {
      const full = path.join(LOCAL_THUMB_CACHE, n);
      try {
        const st = await fsp.stat(full);
        total += st.size;
        items.push({ full, size: st.size, atime: st.atimeMs || st.mtimeMs });
      } catch {}
    }
    if (total <= MAX_LOCAL_CACHE_BYTES) return;
    items.sort((a, b) => a.atime - b.atime);
    const target = MAX_LOCAL_CACHE_BYTES * 0.78;
    for (const item of items) {
      if (total <= target) break;
      await fsp.unlink(item.full).catch(() => {});
      total -= item.size;
    }
  } catch {}
}

async function generateOrReadThumb(absPath, cacheKey) {
  const safeKey = cacheKey.replace(/[^a-zA-Z0-9_-]/g, '');
  const cacheFile = path.join(LOCAL_THUMB_CACHE, `${safeKey}.webp`);

  if (fs.existsSync(cacheFile)) {
    return { buf: await fsp.readFile(cacheFile), contentType: 'image/webp' };
  }

  if (inflightThumbs.has(safeKey)) {
    return inflightThumbs.get(safeKey);
  }

  const promise = runWithThumbQueue(async () => {
    if (fs.existsSync(cacheFile)) {
      return { buf: await fsp.readFile(cacheFile), contentType: 'image/webp' };
    }
    const rawBuf = await fsp.readFile(absPath);
    if (sharp) {
      try {
        const webpBuf = await sharp(rawBuf, { failOn: 'none' })
          .rotate()
          .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 76 })
          .toBuffer();
        fsp.writeFile(cacheFile, webpBuf).catch(() => {});
        localCacheWrites++;
        if (localCacheWrites % 80 === 0) pruneLocalThumbCache();
        return { buf: webpBuf, contentType: 'image/webp' };
      } catch {}
    }
    const ext = path.extname(absPath).toLowerCase();
    return { buf: rawBuf, contentType: MIME_MAP[ext] || 'application/octet-stream' };
  }).finally(() => {
    inflightThumbs.delete(safeKey);
  });

  inflightThumbs.set(safeKey, promise);
  return promise;
}

// ===================== 按需单层目录懒加载 + 分页（大磁盘毫秒级响应） =====================
async function findFirstCoverInDir(absDir, relDir, depth = 0) {
  if (depth > 2) return null;
  let entries;
  try {
    entries = await fsp.readdir(absDir, { withFileTypes: true });
  } catch {
    return null;
  }

  const subDirs = [];
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === '$RECYCLE.BIN' || e.name === 'System Volume Information') continue;
    if (e.isFile()) {
      const ext = path.extname(e.name).toLowerCase();
      if (IMG_EXTS.has(ext)) {
        const abs = path.join(absDir, e.name);
        const rel = relDir ? `${relDir}/${e.name}` : e.name;
        try {
          const st = await fsp.stat(abs);
          return { id: makeId(rel), relPath: rel, mtime: Math.round(st.mtimeMs) };
        } catch {}
      }
    } else if (e.isDirectory() && subDirs.length < 6) {
      subDirs.push(e.name);
    }
  }

  for (const sub of subDirs) {
    const cover = await findFirstCoverInDir(path.join(absDir, sub), relDir ? `${relDir}/${sub}` : sub, depth + 1);
    if (cover) return cover;
  }
  return null;
}

async function listDirectoryPaged(folderPath, page = 1, pageSize = 60, sort = 'newest') {
  const { norm, abs } = resolveSafePath(folderPath);
  const dirents = await fsp.readdir(abs, { withFileTypes: true });

  const subfolderNames = [];
  const imageNames = [];

  for (const e of dirents) {
    if (e.name.startsWith('.') || e.name === '$RECYCLE.BIN' || e.name === 'System Volume Information') {
      continue;
    }
    if (e.isDirectory()) {
      subfolderNames.push(e.name);
    } else if (e.isFile()) {
      const ext = path.extname(e.name).toLowerCase();
      if (IMG_EXTS.has(ext)) imageNames.push(e.name);
    }
  }

  subfolderNames.sort((a, b) => a.localeCompare(b, 'zh-CN'));

  // 仅在首屏 (page === 1) 抓取子文件夹封面（轻量 2 层浅探测，不递归全盘）
  const subfolders = [];
  if (page === 1) {
    const batchSize = 8;
    for (let i = 0; i < subfolderNames.length; i += batchSize) {
      const slice = subfolderNames.slice(i, i + batchSize);
      const batch = await Promise.all(
        slice.map(async (name) => {
          const subRel = norm ? `${norm}/${name}` : name;
          const subAbs = path.join(abs, name);
          let directImages = 0;
          let directDirs = 0;
          try {
            const subEntries = await fsp.readdir(subAbs, { withFileTypes: true });
            for (const se of subEntries) {
              if (se.name.startsWith('.')) continue;
              if (se.isDirectory()) directDirs++;
              else if (se.isFile() && IMG_EXTS.has(path.extname(se.name).toLowerCase())) directImages++;
            }
          } catch {}
          const cover = await findFirstCoverInDir(subAbs, subRel, 0);
          return {
            name,
            path: subRel,
            writable: isWritableRelPath(subRel),
            directImages,
            directDirs,
            cover
          };
        })
      );
      subfolders.push(...batch);
    }
  }

  // 对当前目录照片按需分批 stat（单目录即使有数千张也能几十毫秒完成）
  let photoMetaList = [];
  if (sort === 'name') {
    imageNames.sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const start = (page - 1) * pageSize;
    const pagedNames = imageNames.slice(start, start + pageSize);
    photoMetaList = await Promise.all(
      pagedNames.map(async (name) => {
        const relPath = norm ? `${norm}/${name}` : name;
        const st = await fsp.stat(path.join(abs, name)).catch(() => ({ size: 0, mtimeMs: 0 }));
        return {
          id: makeId(relPath),
          name,
          folderPath: norm,
          relPath,
          size: st.size || 0,
          format: path.extname(name).slice(1).toUpperCase(),
          mtime: Math.round(st.mtimeMs || 0),
          writable: isWritableRelPath(relPath)
        };
      })
    );
  } else {
    const allStats = [];
    const batchSize = 48;
    for (let i = 0; i < imageNames.length; i += batchSize) {
      const slice = imageNames.slice(i, i + batchSize);
      const res = await Promise.all(
        slice.map(async (name) => {
          const st = await fsp.stat(path.join(abs, name)).catch(() => ({ size: 0, mtimeMs: 0 }));
          return { name, size: st.size || 0, mtimeMs: st.mtimeMs || 0 };
        })
      );
      allStats.push(...res);
    }
    if (sort === 'size') {
      allStats.sort((a, b) => b.size - a.size);
    } else {
      allStats.sort((a, b) => b.mtimeMs - a.mtimeMs);
    }
    const start = (page - 1) * pageSize;
    photoMetaList = allStats.slice(start, start + pageSize).map((item) => {
      const relPath = norm ? `${norm}/${item.name}` : item.name;
      return {
        id: makeId(relPath),
        name: item.name,
        folderPath: norm,
        relPath,
        size: item.size,
        format: path.extname(item.name).slice(1).toUpperCase(),
        mtime: Math.round(item.mtimeMs),
        writable: isWritableRelPath(relPath)
      };
    });
  }

  return {
    rootName: path.basename(ROOT_DIR),
    pcName: config.pcName,
    folderPath: norm,
    writable: isWritableRelPath(norm),
    totalPhotosInDir: imageNames.length,
    totalSubfolders: subfolderNames.length,
    page,
    pageSize,
    hasMore: page * pageSize < imageNames.length,
    subfolders,
    photos: photoMetaList
  };
}

// ===================== 二进制帧封装与指令处理 =====================
function packBinaryResponse(headerObj, bodyBuf) {
  const headerBuf = Buffer.from(JSON.stringify(headerObj), 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(headerBuf.length, 0);
  return Buffer.concat([lenBuf, headerBuf, bodyBuf || Buffer.alloc(0)]);
}

async function handleJsonRequest(ws, msg) {
  const { reqId, cmd } = msg;

  try {
    if (cmd === 'list_dir') {
      const page = Math.max(1, Number(msg.page || 1));
      const pageSize = Math.min(120, Math.max(12, Number(msg.pageSize || 60)));
      const sort = ['newest', 'size', 'name'].includes(msg.sort) ? msg.sort : 'newest';
      const data = await listDirectoryPaged(msg.folderPath || '', page, pageSize, sort);
      ws.send(JSON.stringify({ reqId, ok: true, data }));
      return;
    }

    if (cmd === 'thumb' || cmd === 'raw') {
      const { norm, abs } = resolveSafePath(msg.relPath || '');
      if (!norm || !fs.existsSync(abs)) {
        ws.send(packBinaryResponse({ reqId, ok: false, status: 404, error: '照片不存在或已移动' }));
        return;
      }
      const st = await fsp.stat(abs);
      if (!st.isFile()) {
        ws.send(packBinaryResponse({ reqId, ok: false, status: 400, error: '目标不是图片文件' }));
        return;
      }

      if (cmd === 'thumb') {
        const key = `${makeId(norm)}_${Math.round(st.mtimeMs)}`;
        const { buf, contentType } = await generateOrReadThumb(abs, key);
        ws.send(packBinaryResponse({ reqId, ok: true, contentType, mtime: Math.round(st.mtimeMs) }, buf));
        return;
      }

      const rawBuf = await fsp.readFile(abs);
      const ext = path.extname(abs).toLowerCase();
      ws.send(packBinaryResponse({
        reqId,
        ok: true,
        contentType: MIME_MAP[ext] || 'application/octet-stream',
        filename: path.basename(abs)
      }, rawBuf));
      return;
    }

    // 在选中的父文件夹下新建可读写文件夹（或在其内部新建子文件夹）
    if (cmd === 'mkdir') {
      const parent = resolveSafePath(msg.parentPath || '');
      const cleanName = sanitizeName(msg.name);
      if (!cleanName || cleanName === '.' || cleanName === '..') {
        ws.send(JSON.stringify({ reqId, ok: false, status: 400, error: '文件夹名称无效' }));
        return;
      }
      const newRel = parent.norm ? `${parent.norm}/${cleanName}` : cleanName;
      const target = resolveSafePath(newRel);

      // 安全防线：若同名目录已存在，拒绝创建，防止把原有只读目录错误加入可读写白名单
      if (fs.existsSync(target.abs)) {
        ws.send(JSON.stringify({ reqId, ok: false, status: 409, error: `文件夹「${cleanName}」已存在，请换一个新名称` }));
        return;
      }

      await fsp.mkdir(target.abs, { recursive: false });
      if (!isWritableRelPath(target.norm)) {
        writableRoots.push(target.norm);
        saveWritableRoots();
      }
      ws.send(JSON.stringify({
        reqId,
        ok: true,
        folder: { name: cleanName, path: target.norm, writable: true }
      }));
      return;
    }

    // 删除：仅允许删除通过系统新建的可读写目录内的文件或子目录
    if (cmd === 'delete') {
      const target = resolveSafePath(msg.relPath || '');
      if (!target.norm || !isWritableRelPath(target.norm)) {
        ws.send(JSON.stringify({ reqId, ok: false, status: 403, error: '原始只读照片与目录受保护，禁止删除' }));
        return;
      }
      if (!fs.existsSync(target.abs)) {
        ws.send(JSON.stringify({ reqId, ok: false, status: 404, error: '目标不存在' }));
        return;
      }
      await fsp.rm(target.abs, { recursive: true, force: true });
      // 如果删除的是某个可读写根目录本身，同步清理白名单记录
      writableRoots = writableRoots.filter((r) => r.toLowerCase() !== target.norm.toLowerCase());
      saveWritableRoots();
      ws.send(JSON.stringify({ reqId, ok: true }));
      return;
    }

    ws.send(JSON.stringify({ reqId, ok: false, error: `未知指令: ${cmd}` }));
  } catch (err) {
    if (cmd === 'thumb' || cmd === 'raw') {
      ws.send(packBinaryResponse({ reqId, ok: false, status: err.status || 500, error: err.message || '读取失败' }));
    } else {
      ws.send(JSON.stringify({ reqId, ok: false, status: err.status || 500, error: err.message || '操作失败' }));
    }
  }
}

async function handleBinaryUpload(ws, header, bodyBuf) {
  const { reqId } = header;
  try {
    const folder = resolveSafePath(header.folderPath || '');
    if (!folder.norm || !isWritableRelPath(folder.norm)) {
      ws.send(JSON.stringify({ reqId, ok: false, status: 403, error: '当前文件夹为只读保护目录，请先新建一个上传文件夹' }));
      return;
    }
    if (!fs.existsSync(folder.abs)) {
      ws.send(JSON.stringify({ reqId, ok: false, status: 404, error: '目标文件夹不存在' }));
      return;
    }

    let cleanName = sanitizeName(header.filename) || `photo_${Date.now()}.jpg`;
    const ext = path.extname(cleanName).toLowerCase() || '.jpg';
    const base = path.basename(cleanName, path.extname(cleanName));
    if (!IMG_EXTS.has(ext)) {
      ws.send(JSON.stringify({ reqId, ok: false, status: 400, error: '仅支持上传图片格式文件' }));
      return;
    }

    // 避免覆盖同名文件，自动加序号
    let finalName = `${base}${ext}`;
    let counter = 1;
    while (fs.existsSync(path.join(folder.abs, finalName))) {
      finalName = `${base}_${counter}${ext}`;
      counter++;
    }

    const finalAbs = path.join(folder.abs, finalName);
    await fsp.writeFile(finalAbs, bodyBuf);
    const st = await fsp.stat(finalAbs);
    const relPath = `${folder.norm}/${finalName}`;

    ws.send(JSON.stringify({
      reqId,
      ok: true,
      photo: {
        id: makeId(relPath),
        name: finalName,
        folderPath: folder.norm,
        relPath,
        size: st.size,
        format: ext.slice(1).toUpperCase(),
        mtime: Math.round(st.mtimeMs),
        writable: true
      }
    }));
  } catch (err) {
    ws.send(JSON.stringify({ reqId, ok: false, status: err.status || 500, error: err.message || '上传写入失败' }));
  }
}

let retryDelay = 1500;

function connect() {
  console.log(`[pc-agent] 正在连接云端桥接：${config.serverWsUrl}`);
  console.log(`[pc-agent] 照片根目录（默认只读保护）：${ROOT_DIR}`);
  if (writableRoots.length > 0) {
    console.log(`[pc-agent] 已授权可读写上传目录：${writableRoots.join(', ')}`);
  }

  const ws = new WebSocket(config.serverWsUrl, {
    maxPayload: 35 * 1024 * 1024,
    headers: {
      'x-pc-secret': config.secret,
      'x-pc-name': encodeURIComponent(config.pcName)
    }
  });

  ws.on('open', () => {
    retryDelay = 1500;
    console.log(`[pc-agent] 已上线！设备名：${config.pcName}（按需目录懒加载模式，支持超大规模磁盘）`);
    ws.send(JSON.stringify({
      type: 'hello',
      pcName: config.pcName,
      rootName: path.basename(ROOT_DIR)
    }));
  });

  ws.on('message', (raw, isBinary) => {
    try {
      if (isBinary) {
        const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
        if (buf.length < 4) return;
        const headerLen = buf.readUInt32BE(0);
        if (buf.length < 4 + headerLen) return;
        const header = JSON.parse(buf.subarray(4, 4 + headerLen).toString('utf8'));
        const body = buf.subarray(4 + headerLen);
        if (header.cmd === 'upload') {
          handleBinaryUpload(ws, header, body);
        }
        return;
      }
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg && msg.reqId) {
        handleJsonRequest(ws, msg);
      }
    } catch (err) {
      console.error('[pc-agent] message error:', err);
    }
  });

  ws.on('close', (code, reason) => {
    console.log(`[pc-agent] 连接断开 (${code} ${reason || ''})，${Math.round(retryDelay / 1000)} 秒后自动重连...`);
    setTimeout(connect, retryDelay);
    retryDelay = Math.min(15000, retryDelay * 1.5);
  });

  ws.on('error', (err) => {
    console.error(`[pc-agent] 网络错误：${err.message}`);
  });
}

connect();
