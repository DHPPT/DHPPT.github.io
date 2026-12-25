import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 80);
const DATA_DIR = process.env.DATA_DIR || '/var/lib/dihong-hub';
const STATIC_DIR = process.env.STATIC_DIR || '/var/www/dihong-store';
const HUB_PASSWORD = process.env.HUB_PASSWORD || '';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per photo

const PHOTOS_DIR = path.join(DATA_DIR, 'photos');
const THUMBS_DIR = path.join(DATA_DIR, 'thumbs');
const META_FILE = path.join(DATA_DIR, 'meta.json');

if (!HUB_PASSWORD) {
  console.error('ERROR: HUB_PASSWORD environment variable must be set.');
  process.exit(1);
}

await fsp.mkdir(PHOTOS_DIR, { recursive: true });
await fsp.mkdir(THUMBS_DIR, { recursive: true });

// ===================== 元数据加载与持久化 =====================
let photosMeta = [];
try {
  const raw = await fsp.readFile(META_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  if (Array.isArray(parsed)) photosMeta = parsed;
} catch {
  photosMeta = [];
}

let saveChain = Promise.resolve();
function persistMeta() {
  const snapshot = JSON.stringify(photosMeta, null, 2);
  saveChain = saveChain.then(async () => {
    const tmp = `${META_FILE}.tmp`;
    await fsp.writeFile(tmp, snapshot, 'utf8');
    await fsp.rename(tmp, META_FILE);
  }).catch((err) => console.error('Persist meta failed:', err));
  return saveChain;
}

// ===================== 安全鉴权（HMAC Token + 暴力破解限流） =====================
const loginAttempts = new Map();

function checkRateLimit(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now - rec.windowStart > 15 * 60 * 1000) {
    loginAttempts.set(ip, { count: 1, windowStart: now });
    return true;
  }
  rec.count += 1;
  return rec.count <= 20;
}

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function issueToken() {
  const exp = Date.now() + 30 * 24 * 60 * 60 * 1000; // 30 days
  const payload = Buffer.from(JSON.stringify({ exp, v: 1 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof data.exp === 'number' && data.exp > Date.now();
  } catch {
    return false;
  }
}

function extractToken(req, urlObj) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const q = urlObj.searchParams.get('token');
  if (q) return q.trim();
  return '';
}

// ===================== HTTP 辅助 =====================
function setCors(req, res) {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Filename, X-Last-Modified');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readBodyBuffer(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.glb': 'model/gltf-binary',
  '.ico': 'image/x-icon'
};

function sanitizeFilename(name) {
  const decoded = (() => {
    try { return decodeURIComponent(name || ''); } catch { return name || ''; }
  })();
  const base = path.basename(decoded).replace(/[\r\n\0<>:"/\\|?*]+/g, '_').trim();
  return base.slice(0, 120) || `photo_${Date.now()}.jpg`;
}

function extFromFormat(fmt) {
  const map = { jpeg: '.jpg', jpg: '.jpg', png: '.png', webp: '.webp', gif: '.gif', avif: '.avif', heif: '.heic' };
  return map[String(fmt || '').toLowerCase()] || '.jpg';
}

function mimeFromExt(ext) {
  return MIME_MAP[ext.toLowerCase()] || 'application/octet-stream';
}

async function serveStatic(req, res, pathname) {
  let rel = pathname;
  try { rel = decodeURIComponent(pathname); } catch {}
  if (rel.endsWith('/')) rel += 'index.html';

  const resolved = path.resolve(STATIC_DIR, '.' + rel);
  if (!resolved.startsWith(path.resolve(STATIC_DIR))) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let filePath = resolved;
  try {
    const stat = await fsp.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
    const finalStat = await fsp.stat(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
      'Content-Length': finalStat.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    });
    fs.createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

// ===================== HTTP 路由 =====================
const server = http.createServer(async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  try {
    // 公共健康检查
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        service: 'dihong-hub',
        version: '1.0.0',
        photos: photosMeta.length,
        uptimeSec: Math.round(process.uptime())
      });
    }

    // 口令登录换取 Token
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const ip = req.socket.remoteAddress || 'unknown';
      if (!checkRateLimit(ip)) {
        return sendJson(res, 429, { error: '尝试次数过多，请 15 分钟后再试' });
      }
      const raw = await readBodyBuffer(req, 8 * 1024);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8')); } catch {}
      if (!timingSafeEqualStr(body.password || '', HUB_PASSWORD)) {
        return sendJson(res, 401, { error: '访问口令错误' });
      }
      loginAttempts.delete(ip);
      return sendJson(res, 200, {
        ok: true,
        token: issueToken(),
        expiresInDays: 30
      });
    }

    // 以下全部 /api/album/* 必须通过 Token 鉴权
    if (pathname.startsWith('/api/album/')) {
      const token = extractToken(req, urlObj);
      if (!verifyToken(token)) {
        return sendJson(res, 401, { error: '未登录或口令已失效，请重新验证' });
      }

      // 获取列表
      if (pathname === '/api/album/list' && req.method === 'GET') {
        const usedBytes = photosMeta.reduce((sum, p) => sum + (p.size || 0), 0);
        return sendJson(res, 200, {
          ok: true,
          count: photosMeta.length,
          usedBytes,
          photos: photosMeta
        });
      }

      // 上传单张图片（原始二进制体 + X-Filename）
      if (pathname === '/api/album/upload' && req.method === 'POST') {
        const buf = await readBodyBuffer(req, MAX_UPLOAD_BYTES);
        if (!buf.length) {
          return sendJson(res, 400, { error: '空文件' });
        }

        const origName = sanitizeFilename(req.headers['x-filename']);
        const lastModified = Number(req.headers['x-last-modified']) || Date.now();
        const id = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

        let width = 0;
        let height = 0;
        let format = 'IMAGE';
        let ext = path.extname(origName).toLowerCase() || '.jpg';
        let hasThumb = false;

        try {
          const img = sharp(buf, { failOn: 'none' });
          const meta = await img.metadata();
          const swapped = meta.orientation && meta.orientation >= 5 && meta.orientation <= 8;
          width = (swapped ? meta.height : meta.width) || 0;
          height = (swapped ? meta.width : meta.height) || 0;
          format = (meta.format || ext.replace('.', '') || 'IMAGE').toUpperCase();
          if (!path.extname(origName) && meta.format) {
            ext = extFromFormat(meta.format);
          }

          // 生成 480px 高速 WebP 缩略图（自动根据 EXIF 方向旋转）
          await sharp(buf, { failOn: 'none' })
            .rotate()
            .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 78 })
            .toFile(path.join(THUMBS_DIR, `${id}.webp`));
          hasThumb = true;
        } catch (err) {
          console.warn('Thumbnail generation fallback:', err.message);
        }

        const storedFilename = `${id}${ext}`;
        await fsp.writeFile(path.join(PHOTOS_DIR, storedFilename), buf);

        const record = {
          id,
          name: origName,
          storedFilename,
          hasThumb,
          size: buf.length,
          format,
          width,
          height,
          lastModified,
          uploadedAt: Date.now(),
          favorite: false
        };

        photosMeta.unshift(record);
        await persistMeta();
        return sendJson(res, 200, { ok: true, photo: record });
      }

      // 缩略图
      if (pathname.startsWith('/api/album/thumb/') && req.method === 'GET') {
        const id = pathname.slice('/api/album/thumb/'.length);
        const item = photosMeta.find((p) => p.id === id);
        if (!item) return sendJson(res, 404, { error: '照片不存在' });

        const thumbPath = path.join(THUMBS_DIR, `${item.id}.webp`);
        if (item.hasThumb && fs.existsSync(thumbPath)) {
          const st = await fsp.stat(thumbPath);
          res.writeHead(200, {
            'Content-Type': 'image/webp',
            'Content-Length': st.size,
            'Cache-Control': 'private, max-age=604800'
          });
          fs.createReadStream(thumbPath).pipe(res);
          return;
        }

        const rawPath = path.join(PHOTOS_DIR, item.storedFilename);
        const st = await fsp.stat(rawPath);
        res.writeHead(200, {
          'Content-Type': mimeFromExt(path.extname(item.storedFilename)),
          'Content-Length': st.size,
          'Cache-Control': 'private, max-age=604800'
        });
        fs.createReadStream(rawPath).pipe(res);
        return;
      }

      // 原图
      if (pathname.startsWith('/api/album/raw/') && req.method === 'GET') {
        const id = pathname.slice('/api/album/raw/'.length);
        const item = photosMeta.find((p) => p.id === id);
        if (!item) return sendJson(res, 404, { error: '照片不存在' });

        const rawPath = path.join(PHOTOS_DIR, item.storedFilename);
        const st = await fsp.stat(rawPath);
        res.writeHead(200, {
          'Content-Type': mimeFromExt(path.extname(item.storedFilename)),
          'Content-Length': st.size,
          'Cache-Control': 'private, max-age=604800'
        });
        fs.createReadStream(rawPath).pipe(res);
        return;
      }

      // 收藏切换
      if (pathname.startsWith('/api/album/favorite/') && req.method === 'POST') {
        const id = pathname.slice('/api/album/favorite/'.length);
        const item = photosMeta.find((p) => p.id === id);
        if (!item) return sendJson(res, 404, { error: '照片不存在' });
        item.favorite = !item.favorite;
        await persistMeta();
        return sendJson(res, 200, { ok: true, id: item.id, favorite: item.favorite });
      }

      // 删除照片
      if (pathname.startsWith('/api/album/') && req.method === 'DELETE') {
        const id = pathname.slice('/api/album/'.length);
        const idx = photosMeta.findIndex((p) => p.id === id);
        if (idx === -1) return sendJson(res, 404, { error: '照片不存在' });
        const [removed] = photosMeta.splice(idx, 1);
        await persistMeta();
        await fsp.unlink(path.join(PHOTOS_DIR, removed.storedFilename)).catch(() => {});
        await fsp.unlink(path.join(THUMBS_DIR, `${removed.id}.webp`)).catch(() => {});
        return sendJson(res, 200, { ok: true, deletedId: id });
      }

      return sendJson(res, 404, { error: 'Unknown album endpoint' });
    }

    // 静态托管私人应用商店页面
    if (req.method === 'GET' || req.method === 'HEAD') {
      return await serveStatic(req, res, pathname);
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    console.error('Request error:', err);
    sendJson(res, err.status || 500, { error: err.message || 'Internal Server Error' });
  }
});

// ===================== WebSocket 预留：3D 贪吃蛇联机房间 =====================
const wss = new WebSocketServer({ server, path: '/ws/snake3d' });
const rooms = new Map();

wss.on('connection', (ws) => {
  let currentRoom = null;
  const clientId = crypto.randomBytes(4).toString('hex');

  ws.send(JSON.stringify({ type: 'welcome', clientId }));

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg.type === 'join') {
        const roomId = String(msg.room || 'default').slice(0, 24);
        if (!rooms.has(roomId)) rooms.set(roomId, new Set());
        currentRoom = roomId;
        rooms.get(roomId).add(ws);
        ws.send(JSON.stringify({ type: 'joined', room: roomId, online: rooms.get(roomId).size }));
        return;
      }
      if (currentRoom && rooms.has(currentRoom)) {
        const out = JSON.stringify({ ...msg, from: clientId });
        for (const peer of rooms.get(currentRoom)) {
          if (peer !== ws && peer.readyState === 1) peer.send(out);
        }
      }
    } catch {}
  });

  ws.on('close', () => {
    if (currentRoom && rooms.has(currentRoom)) {
      rooms.get(currentRoom).delete(ws);
      if (rooms.get(currentRoom).size === 0) rooms.delete(currentRoom);
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`dihong-hub listening on http://0.0.0.0:${PORT} (static: ${STATIC_DIR}, data: ${DATA_DIR})`);
});
