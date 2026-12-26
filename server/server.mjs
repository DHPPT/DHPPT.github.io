import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { WebSocketServer } from 'ws';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || 80);
const DATA_DIR = process.env.DATA_DIR || '/var/lib/dihong-hub';
const STATIC_DIR = process.env.STATIC_DIR || '/var/www/dihong-store';
const HUB_PASSWORD = process.env.HUB_PASSWORD || '';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per photo
const MAX_FILE_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB per general file

const PHOTOS_DIR = path.join(DATA_DIR, 'photos');
const THUMBS_DIR = path.join(DATA_DIR, 'thumbs');
const PC_THUMBS_DIR = path.join(DATA_DIR, 'pc-thumbs');
const FILES_DIR = path.join(DATA_DIR, 'files');
const TRANSFER_DIR = path.join(DATA_DIR, 'public-transfer');
const TRANSFER_META_FILE = path.join(TRANSFER_DIR, '.transfer-meta.json');
const ANALYTICS_FILE = path.join(DATA_DIR, 'analytics.json');
const IP_GEO_CACHE_FILE = path.join(DATA_DIR, 'ip-geo-cache.json');
const MAX_IP_GEO_CACHE = 2000;
const OS_TR_CACHE_FILE = path.join(DATA_DIR, 'os-tr-cache.json');
const MAX_OS_TR_CACHE = 2000;
const MAX_TRANSFER_TOTAL_BYTES = 1024 * 1024 * 1024; // 严格 1 GB 总上限
const MAX_ANALYTICS_IPS = 2000;
const MAX_ANALYTICS_RECENT = 500;
const META_FILE = path.join(DATA_DIR, 'meta.json');
const PC_BRIDGE_SECRET = process.env.PC_BRIDGE_SECRET || '';

const FILE_SCOPES = {
  data: { root: DATA_DIR, writable: true, label: '个人数据' },
  web: { root: STATIC_DIR, writable: false, label: '网站目录' },
  root: { root: '/', writable: false, label: '全盘只读' }
};

if (!HUB_PASSWORD) {
  console.error('ERROR: HUB_PASSWORD environment variable must be set.');
  process.exit(1);
}

await fsp.mkdir(PHOTOS_DIR, { recursive: true });
await fsp.mkdir(THUMBS_DIR, { recursive: true });
await fsp.mkdir(PC_THUMBS_DIR, { recursive: true });
await fsp.mkdir(FILES_DIR, { recursive: true });
await fsp.mkdir(TRANSFER_DIR, { recursive: true });

// ===================== 公开暂存中转站元数据（严格 1 GB 限制） =====================
let transferMeta = [];
let transferInflightBytes = 0;
try {
  const raw = await fsp.readFile(TRANSFER_META_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  if (Array.isArray(parsed)) {
    transferMeta = parsed.filter((item) => item && item.storedName && fs.existsSync(path.join(TRANSFER_DIR, item.storedName)));
  }
} catch {
  transferMeta = [];
}

let transferSaveChain = Promise.resolve();
function persistTransferMeta() {
  const snapshot = JSON.stringify(transferMeta, null, 2);
  transferSaveChain = transferSaveChain.then(async () => {
    const tmp = `${TRANSFER_META_FILE}.tmp`;
    await fsp.writeFile(tmp, snapshot, 'utf8');
    await fsp.rename(tmp, TRANSFER_META_FILE);
  }).catch((err) => console.error('Persist transfer meta failed:', err));
  return transferSaveChain;
}

function getTransferUsedBytes() {
  return transferMeta.reduce((sum, f) => sum + (f.size || 0), 0);
}

// ===================== 开源项目多源聚合（HelloGitHub / OpenGithubs / DiscoverHub / GitHub Trending） =====================
const OS_CACHE_TTL_MS = 30 * 60 * 1000;
const osFeedCache = new Map();

// 轻量英文->中文翻译缓存（落盘持久化，上限 2000 条，重复项目 0ms 命中）
const osTrCache = new Map();
try {
  const rawTr = await fsp.readFile(OS_TR_CACHE_FILE, 'utf8');
  const parsedTr = JSON.parse(rawTr);
  if (parsedTr && typeof parsedTr === 'object') {
    for (const [k, v] of Object.entries(parsedTr)) {
      if (typeof v === 'string' && v.trim()) osTrCache.set(k, v);
    }
  }
} catch {}

let osTrDirty = false;
let osTrTimer = null;
let osTrWriteChain = Promise.resolve();

function scheduleOsTrFlush() {
  osTrDirty = true;
  if (osTrTimer) return;
  osTrTimer = setTimeout(() => {
    osTrTimer = null;
    if (!osTrDirty) return;
    osTrDirty = false;
    while (osTrCache.size > MAX_OS_TR_CACHE) {
      const firstKey = osTrCache.keys().next().value;
      osTrCache.delete(firstKey);
    }
    const obj = Object.fromEntries(osTrCache.entries());
    const snap = JSON.stringify(obj);
    osTrWriteChain = osTrWriteChain.then(async () => {
      const tmp = `${OS_TR_CACHE_FILE}.tmp`;
      await fsp.writeFile(tmp, snap, 'utf8');
      await fsp.rename(tmp, OS_TR_CACHE_FILE);
    }).catch((err) => console.error('Persist os-tr-cache failed:', err));
  }, 8000);
}

function hasChinese(str) {
  return /[\u4e00-\u9fa5]/.test(String(str || ''));
}

function isPrimarilyChinese(str) {
  const s = String(str || '');
  const zhCount = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
  const enCount = (s.match(/[A-Za-z]/g) || []).length;
  if (zhCount === 0) return false;
  if (enCount < 16) return true;
  return zhCount >= 6 && zhCount * 4 >= enCount;
}

async function translateEnToZh(text) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length < 4 || isPrimarilyChinese(cleaned)) return cleaned;
  const key = cleaned.slice(0, 420);
  if (osTrCache.has(key)) {
    const val = osTrCache.get(key);
    osTrCache.delete(key);
    osTrCache.set(key, val);
    return val;
  }
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(key)}&langpair=en|zh-CN&de=dihong@dihong.wang`;
    const raw = await fetchTextWithTimeout(url, {}, 6000);
    const json = JSON.parse(raw);
    const tr = String(json?.responseData?.translatedText || '').trim();
    if (tr && !/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(tr) && hasChinese(tr)) {
      osTrCache.set(key, tr);
      scheduleOsTrFlush();
      return tr;
    }
  } catch {}
  return cleaned;
}

async function enrichItemsWithChinese(items) {
  const pending = [];
  for (const item of items) {
    const s = String(item.summary || '').trim();
    if (!s) {
      item.summaryZh = '';
      item.autoTranslated = false;
      continue;
    }
    if (isPrimarilyChinese(s)) {
      item.summaryZh = s;
      item.autoTranslated = false;
      continue;
    }
    pending.push(item);
  }
  if (pending.length === 0) return items;

  const CONCURRENCY = 4;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, pending.length) }, async () => {
    while (cursor < pending.length) {
      const item = pending[cursor++];
      const zh = await translateEnToZh(item.summary);
      item.summaryZh = zh;
      item.autoTranslated = Boolean(zh && zh !== item.summary && hasChinese(zh));
    }
  });
  await Promise.all(workers);
  return items;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

async function fetchTextWithTimeout(url, headers = {}, timeoutMs = 10000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      ...headers
    }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function fetchHelloGitHub(sub = 'featured', page = 1) {
  const sortBy = sub === 'all' ? 'all' : 'featured';
  const raw = await fetchTextWithTimeout(`https://api.hellogithub.com/v1/?sort_by=${sortBy}&page=${page}`);
  const json = JSON.parse(raw);
  const items = (json.data || []).map((it, idx) => ({
    id: `hg_${it.item_id || it.full_name}`,
    rank: (page - 1) * 20 + idx + 1,
    fullName: it.full_name || `${it.author || ''}/${it.name || ''}`,
    title: it.title || it.name || it.full_name,
    summary: it.summary || it.title_en || '',
    lang: it.primary_lang || '',
    langColor: it.lang_color || '#3b82f6',
    stars: it.clicks_total ? `热度 ${it.clicks_total}` : '',
    delta: it.is_hot ? '🔥 热门' : '',
    repoUrl: `https://github.com/${it.full_name}`,
    detailUrl: it.item_id ? `https://hellogithub.com/repository/${it.item_id}` : `https://github.com/${it.full_name}`,
    sourceLabel: 'HelloGitHub'
  }));
  await enrichItemsWithChinese(items);
  return {
    source: 'hellogithub',
    sub: sortBy,
    page,
    hasMore: Boolean(json.has_more ?? items.length >= 10),
    siteUrl: 'https://hellogithub.com',
    items
  };
}

function parseOpenItcHtml(html, sourceLabel, detailSiteUrl) {
  const items = [];
  const seen = new Set();
  const blocks = html.split(/<div class="txtline">/);
  let rank = 1;
  for (let i = 1; i < blocks.length && items.length < 30; i++) {
    const blk = blocks[i];
    const repoMatch = blk.match(/href="https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)"/);
    if (!repoMatch) continue;
    const fullName = repoMatch[1];
    if (/^(login|OpenGithubs|discoverhubgroup)\//i.test(fullName) || seen.has(fullName)) continue;
    seen.add(fullName);
    const labelMatch = blk.match(/website\.svg"[^>]*\/>([^<]+)<\/a>/);
    const txtMatch = blk.match(/<div class="txt">[\s\S]*?<h3[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/);
    const summary = txtMatch ? stripTags(txtMatch[1]) : 'OpenGithubs 社区精选开源项目';
    items.push({
      id: `itc_${fullName}`,
      rank: rank++,
      fullName,
      title: labelMatch ? stripTags(labelMatch[1]) : fullName,
      summary,
      lang: '社区精选',
      langColor: '#8b5cf6',
      stars: '',
      delta: '原生中文',
      repoUrl: `https://github.com/${fullName}`,
      detailUrl: detailSiteUrl,
      sourceLabel
    });
  }
  return items;
}

function parseDiscoverHubWeeklyMd(md) {
  const items = [];
  const seen = new Set();
  const lines = md.split(/\r?\n/);
  let rank = 1;
  for (const line of lines) {
    if (!line.trim().startsWith('|') || !line.includes('https://github.com/')) continue;
    const cols = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cols.length < 6) continue;
    const repoCol = cols.find((c) => c.includes('https://github.com/'));
    if (!repoCol) continue;
    const repoMatch = repoCol.match(/\[([^\]]+)\]\((https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+))\)/);
    if (!repoMatch) continue;
    const fullName = repoMatch[3];
    if (/^(OpenGithubs|discoverhubgroup)\//i.test(fullName) || seen.has(fullName)) continue;
    seen.add(fullName);

    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(cols[0]) ? cols[0].slice(5) : '';
    const title = cols[1] || fullName;
    const category = cols[4] || '';
    const summary = cols[5] || '';
    const detailCol = cols[6] || '';
    const detailMatch = detailCol.match(/\(([^)]+)\)/);
    let detailUrl = repoMatch[2];
    if (detailMatch) {
      const rawRef = detailMatch[1].trim();
      detailUrl = /^https?:\/\//i.test(rawRef)
        ? rawRef
        : `https://github.com/OpenGithubs/weekly/blob/main/${rawRef.replace(/^\/+/, '')}`;
    }

    items.push({
      id: `dhw_${fullName}`,
      rank: rank++,
      fullName,
      title,
      summary,
      lang: category,
      langColor: '#8b5cf6',
      stars: dateStr ? `推荐 ${dateStr}` : '',
      delta: '中文周刊',
      repoUrl: repoMatch[2],
      detailUrl,
      sourceLabel: 'DiscoverHub 周刊'
    });
    if (items.length >= 40) break;
  }
  return {
    issueTitle: 'DiscoverHub 中文精选周刊',
    siteUrl: 'https://discoverhub.cn/trend/github/rank',
    hasMore: false,
    items
  };
}

function parseOpenGithubsRankMd(md, sourceLabel, siteUrl) {
  const items = [];
  const seen = new Set();

  // 解析排名表格: | 1 | [owner/repo](https://github.com/owner/repo)| 8.5k | 🔺652 |
  const rowRegex = /\|\s*(\d+)\s*\|\s*\[([^\]]+)\]\((https:\/\/github\.com\/[^)]+)\)\s*\|\s*([^|]+)\|\s*([^|]+)\|/g;
  let m;
  while ((m = rowRegex.exec(md)) !== null) {
    const rank = Number(m[1]);
    const fullName = m[2].trim();
    const repoUrl = m[3].trim();
    const stars = m[4].trim();
    const delta = m[5].trim();
    if (seen.has(fullName)) continue;
    seen.add(fullName);
    items.push({
      id: `og_${fullName}`,
      rank,
      fullName,
      title: fullName,
      summary: '',
      lang: '',
      langColor: '#f59e0b',
      stars: stars ? `⭐ ${stars}` : '',
      delta: delta || '',
      repoUrl,
      detailUrl: repoUrl,
      sourceLabel
    });
  }

  // 全文扫描补充每个项目的描述（兼容榜首推荐段落在表格之前的情况）
  for (const item of items) {
    let searchPos = 0;
    while (searchPos < md.length) {
      const idx = md.indexOf(item.repoUrl, searchPos);
      if (idx === -1) break;
      const chunk = md.slice(idx, idx + 700);
      const descMatch = chunk.match(/(?:项目描述|项目简介|简介|描述)\s*[:：]\s*([^\n]+)/);
      if (descMatch && descMatch[1].trim()) {
        item.summary = descMatch[1].trim();
        break;
      }
      searchPos = idx + item.repoUrl.length;
    }
  }

  // 兜底：如果没命中表格，解析普通 markdown 仓库链接列表
  if (items.length === 0) {
    const linkRegex = /\[([^\]]+)\]\((https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+))\)/g;
    let lm;
    let rank = 1;
    while ((lm = linkRegex.exec(md)) !== null && items.length < 30) {
      const fullName = lm[3];
      if (/^(OpenGithubs|discoverhubgroup)\//i.test(fullName) || seen.has(fullName)) continue;
      seen.add(fullName);
      const after = md.slice(lm.index + lm[0].length, lm.index + lm[0].length + 260);
      const lineDesc = after.split('\n')[0].replace(/^[\s:：\-–—|]+/, '').trim();
      items.push({
        id: `og_${fullName}`,
        rank: rank++,
        fullName,
        title: lm[1].trim() !== fullName ? lm[1].trim() : fullName,
        summary: lineDesc || '',
        lang: '',
        langColor: '#10b981',
        stars: '',
        delta: '',
        repoUrl: lm[2],
        detailUrl: lm[2],
        sourceLabel
      });
    }
  }

  const dateMatch = md.match(/(\d{4}\.\d{2}\.\d{2})/);
  return {
    issueTitle: dateMatch ? `${dateMatch[1]} 榜单` : sourceLabel,
    siteUrl,
    hasMore: false,
    items
  };
}

async function fetchOpenGithubs(sub = 'daily') {
  const mode = sub === 'monthly' ? 'monthly' : 'daily';
  const repo = mode === 'monthly' ? 'OpenGithubs/github-monthly-rank' : 'OpenGithubs/github-daily-rank';
  try {
    const md = await fetchTextWithTimeout(`https://api.github.com/repos/${repo}/readme`, {
      Accept: 'application/vnd.github.raw+json'
    });
    const parsed = parseOpenGithubsRankMd(md, mode === 'monthly' ? 'OpenGithubs 月榜' : 'OpenGithubs 日榜', 'https://open.itc.cn');
    await enrichItemsWithChinese(parsed.items);
    return { source: 'opengithubs', sub: mode, page: 1, ...parsed };
  } catch {
    const html = await fetchTextWithTimeout('https://open.itc.cn/');
    const items = parseOpenItcHtml(html, 'OpenGithubs 社区', 'https://open.itc.cn');
    await enrichItemsWithChinese(items);
    return { source: 'opengithubs', sub: mode, page: 1, hasMore: false, siteUrl: 'https://open.itc.cn', items };
  }
}

async function fetchDiscoverHub(sub = 'weekly') {
  const mode = sub === 'open' ? 'open' : 'weekly';
  if (mode === 'open') {
    const html = await fetchTextWithTimeout('https://open.itc.cn/');
    const items = parseOpenItcHtml(html, 'DiscoverHub 社区精选', 'https://open.itc.cn');
    await enrichItemsWithChinese(items);
    return {
      source: 'discoverhub',
      sub: mode,
      page: 1,
      hasMore: false,
      issueTitle: '社区精选（原生中文）',
      siteUrl: 'https://open.itc.cn',
      items
    };
  }

  // 读取 OpenGithubs/weekly 周刊（DiscoverHub 与 OpenGithubs 联合维护，原生中文）
  const md = await fetchTextWithTimeout('https://api.github.com/repos/OpenGithubs/weekly/readme', {
    Accept: 'application/vnd.github.raw+json'
  });
  let parsed = parseDiscoverHubWeeklyMd(md);
  if (parsed.items.length === 0) {
    parsed = parseOpenGithubsRankMd(md, 'DiscoverHub 周刊', 'https://discoverhub.cn/trend/github/rank');
  }
  await enrichItemsWithChinese(parsed.items);
  return { source: 'discoverhub', sub: mode, page: 1, ...parsed };
}

async function fetchGitHubTrending(sub = 'daily') {
  const since = ['daily', 'weekly', 'monthly'].includes(sub) ? sub : 'daily';
  const html = await fetchTextWithTimeout(`https://github.com/trending?since=${since}`, {}, 12000);
  const articles = html.match(/<article class="Box-row">[\s\S]*?<\/article>/g) || [];
  const items = [];

  articles.forEach((art, idx) => {
    const hrefMatch = art.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)"/);
    if (!hrefMatch) return;
    const fullName = hrefMatch[1].trim();
    const descMatch = art.match(/<p[^>]*class="[^"]*col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/);
    const langMatch = art.match(/itemprop="programmingLanguage">([^<]+)<\/span>/);
    const colorMatch = art.match(/repo-language-color"[^>]*style="background-color:\s*([^";]+)/);
    const starsMatch = art.match(/href="\/[^"]+\/stargazers"[^>]*>[\s\S]*?<\/svg>\s*([\d,]+)/);
    const deltaMatch = art.match(/([\d,]+\s+stars\s+(?:today|this week|this month))/i);

    items.push({
      id: `tr_${fullName}`,
      rank: idx + 1,
      fullName,
      title: fullName,
      summary: descMatch ? stripTags(descMatch[1]) : '',
      lang: langMatch ? stripTags(langMatch[1]) : '',
      langColor: colorMatch ? colorMatch[1].trim() : '#6366f1',
      stars: starsMatch ? `⭐ ${starsMatch[1].trim()}` : '',
      delta: deltaMatch ? `🔺 ${deltaMatch[1].replace(/stars\s+today/i, '今日').replace(/stars\s+this week/i, '本周').replace(/stars\s+this month/i, '本月')}` : '',
      repoUrl: `https://github.com/${fullName}`,
      detailUrl: `https://github.com/${fullName}`,
      sourceLabel: 'GitHub Trending'
    });
  });

  await enrichItemsWithChinese(items);

  return {
    source: 'trending',
    sub: since,
    page: 1,
    hasMore: false,
    issueTitle: since === 'weekly' ? 'GitHub 本周趋势（自动中文）' : since === 'monthly' ? 'GitHub 本月趋势（自动中文）' : 'GitHub 今日趋势（自动中文）',
    siteUrl: `https://github.com/trending?since=${since}`,
    items
  };
}

async function getOpensourceFeed(source, sub, page, refresh) {
  const key = `${source}:${sub || 'default'}:${page}`;
  const cached = osFeedCache.get(key);
  if (!refresh && cached && Date.now() - cached.at < OS_CACHE_TTL_MS) {
    return { ...cached.data, cachedAt: cached.at, fromCache: true };
  }

  let data;
  if (source === 'opengithubs') {
    data = await fetchOpenGithubs(sub || 'daily');
  } else if (source === 'discoverhub') {
    data = await fetchDiscoverHub(sub || 'weekly');
  } else if (source === 'trending') {
    data = await fetchGitHubTrending(sub || 'daily');
  } else {
    data = await fetchHelloGitHub(sub || 'featured', page);
  }

  const now = Date.now();
  osFeedCache.set(key, { at: now, data });
  if (osFeedCache.size > 60) {
    const firstKey = osFeedCache.keys().next().value;
    osFeedCache.delete(firstKey);
  }
  return { ...data, cachedAt: now, fromCache: false };
}

// ===================== 极轻量 IP 归属地与机房识别（批量查询 + 落盘缓存） =====================
const ipGeoCache = new Map();
try {
  const rawGeo = await fsp.readFile(IP_GEO_CACHE_FILE, 'utf8');
  const parsedGeo = JSON.parse(rawGeo);
  if (parsedGeo && typeof parsedGeo === 'object') {
    for (const [ip, info] of Object.entries(parsedGeo)) {
      if (info && typeof info === 'object') ipGeoCache.set(ip, info);
    }
  }
} catch {}

let ipGeoDirty = false;
let ipGeoTimer = null;
let ipGeoWriteChain = Promise.resolve();

function scheduleIpGeoFlush() {
  ipGeoDirty = true;
  if (ipGeoTimer) return;
  ipGeoTimer = setTimeout(() => {
    ipGeoTimer = null;
    if (!ipGeoDirty) return;
    ipGeoDirty = false;
    while (ipGeoCache.size > MAX_IP_GEO_CACHE) {
      const firstKey = ipGeoCache.keys().next().value;
      ipGeoCache.delete(firstKey);
    }
    const snap = JSON.stringify(Object.fromEntries(ipGeoCache.entries()));
    ipGeoWriteChain = ipGeoWriteChain.then(async () => {
      const tmp = `${IP_GEO_CACHE_FILE}.tmp`;
      await fsp.writeFile(tmp, snap, 'utf8');
      await fsp.rename(tmp, IP_GEO_CACHE_FILE);
    }).catch((err) => console.error('Persist ip-geo-cache failed:', err));
  }, 8000);
}

function isPrivateIp(ip) {
  return /^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|::1|fc|fd|fe80)/i.test(String(ip || ''));
}

function simplifyIsp(isp, org) {
  const combined = `${isp || ''} ${org || ''}`;
  if (/unicom|china169/i.test(combined)) return '中国联通';
  if (/chinanet|china telecom|chinatelecom/i.test(combined)) return '中国电信';
  if (/china mobile|cmnet|cmcc/i.test(combined)) return '中国移动';
  if (/alibaba|aliyun/i.test(combined)) return '阿里云/阿里';
  if (/tencent/i.test(combined)) return '腾讯云';
  if (/huawei/i.test(combined)) return '华为云';
  if (/shadowserver/i.test(combined)) return 'Shadowserver 扫描';
  return String(org || isp || '').replace(/\s+/g, ' ').trim().slice(0, 26);
}

function formatGeoRecord(g) {
  const parts = [];
  const country = String(g.country || '').trim();
  const region = String(g.regionName || '').replace(/省|市|自治区|回族|维吾尔|壮族|特别行政区/g, '').trim();
  const city = String(g.city || '').replace(/市$/g, '').trim();
  if (country) parts.push(country);
  if (region && region !== country) parts.push(region);
  if (city && city !== region && city !== country) parts.push(city);
  const location = parts.join(' ') || '未知地区';
  const rawMeta = `${g.isp || ''} ${g.org || ''}`;
  const isp = simplifyIsp(g.isp, g.org);
  const isAli = /alibaba|aliyun/i.test(rawMeta);
  const isScannerOrCloud = Boolean(g.hosting) || /shadowserver|digitalocean|linode|akamai|amazon|aws|google|hetzner|ovh|vultr|vps|cloud|hosting|datacenter|server|censys|shodan/i.test(rawMeta);
  let tag = '';
  if (isAli) tag = '阿里云';
  else if (isScannerOrCloud) tag = '机房/扫描';
  else if (country && country !== '中国') tag = '海外';
  return {
    location,
    isp,
    tag,
    isCloud: !isAli && isScannerOrCloud
  };
}

async function resolveIpGeos(ipList) {
  const unique = [...new Set(ipList.filter(Boolean))];
  const missing = [];
  for (const ip of unique) {
    if (isPrivateIp(ip)) {
      if (!ipGeoCache.has(ip)) {
        ipGeoCache.set(ip, { location: '本机/内网', isp: '内网', tag: '', isCloud: false });
      }
      continue;
    }
    if (!ipGeoCache.has(ip)) {
      missing.push(ip);
    }
  }

  if (missing.length > 0) {
    // ip-api 批量接口一次最多查 100 个 IP，耗时约 150ms
    const batch = missing.slice(0, 80);
    try {
      const res = await fetch('http://ip-api.com/batch?lang=zh-CN&fields=status,query,country,regionName,city,isp,org,hosting', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(3500)
      });
      if (res.ok) {
        const arr = await res.json();
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (item && item.query && item.status === 'success') {
              ipGeoCache.set(item.query, formatGeoRecord(item));
            }
          }
          scheduleIpGeoFlush();
        }
      }
    } catch {}
  }

  const out = {};
  for (const ip of unique) {
    out[ip] = ipGeoCache.get(ip) || { location: '未知地区', isp: '', tag: '', isCloud: false };
  }
  return out;
}

const SAFE_INLINE_IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif']);

// ===================== 极轻量访客与 IP 统计引擎（内存计数 + 30秒节流落盘） =====================
const PAGE_LABELS = {
  '/': '商店主页',
  '/apps/album/': '图片浏览器',
  '/apps/snake3d/': '地面贪吃蛇 3D',
  '/apps/screensaver/': '屏保测试',
  '/apps/character/': '人物测试场景',
  '/apps/transfer/': '文件中转站',
  '/apps/arch-design/': '建筑设计',
  '/apps/opensource/': '开源发现'
};

function createEmptyAnalytics() {
  return {
    totals: { pv: 0, blocked404: 0, failedLogins: 0 },
    daily: {},
    ipProfiles: {},
    authorizedIps: {},
    recent: [],
    ignoredIps: []
  };
}

let analytics = createEmptyAnalytics();
try {
  const raw = await fsp.readFile(ANALYTICS_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  if (parsed && typeof parsed === 'object') {
    analytics = {
      totals: {
        pv: Number(parsed.totals?.pv) || 0,
        blocked404: Number(parsed.totals?.blocked404) || 0,
        failedLogins: Number(parsed.totals?.failedLogins) || 0
      },
      daily: parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {},
      ipProfiles: parsed.ipProfiles && typeof parsed.ipProfiles === 'object' ? parsed.ipProfiles : {},
      authorizedIps: parsed.authorizedIps && typeof parsed.authorizedIps === 'object' ? parsed.authorizedIps : {},
      recent: Array.isArray(parsed.recent) ? parsed.recent.slice(0, MAX_ANALYTICS_RECENT) : [],
      ignoredIps: Array.isArray(parsed.ignoredIps) ? parsed.ignoredIps : []
    };
  }
} catch {
  analytics = createEmptyAnalytics();
}

let analyticsDirty = false;
let analyticsFlushTimer = null;
let analyticsWriteChain = Promise.resolve();

function flushAnalyticsNow() {
  if (!analyticsDirty) return analyticsWriteChain;
  analyticsDirty = false;
  if (analyticsFlushTimer) {
    clearTimeout(analyticsFlushTimer);
    analyticsFlushTimer = null;
  }
  const snapshot = JSON.stringify(analytics);
  analyticsWriteChain = analyticsWriteChain.then(async () => {
    const tmp = `${ANALYTICS_FILE}.tmp`;
    await fsp.writeFile(tmp, snapshot, 'utf8');
    await fsp.rename(tmp, ANALYTICS_FILE);
  }).catch((err) => console.error('Persist analytics failed:', err));
  return analyticsWriteChain;
}

function scheduleAnalyticsFlush() {
  analyticsDirty = true;
  if (analyticsFlushTimer) return;
  analyticsFlushTimer = setTimeout(() => {
    analyticsFlushTimer = null;
    flushAnalyticsNow();
  }, 30000);
}

process.on('SIGTERM', () => { flushAnalyticsNow().finally(() => process.exit(0)); });
process.on('SIGINT', () => { flushAnalyticsNow().finally(() => process.exit(0)); });

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  const raw = (typeof xff === 'string' && xff.split(',')[0].trim())
    || (typeof req.headers['x-real-ip'] === 'string' && req.headers['x-real-ip'].trim())
    || req.socket.remoteAddress
    || 'unknown';
  return raw.replace(/^::ffff:/, '');
}

function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader) return map;
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      map[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
    }
  });
  return map;
}

function classifyDevice(ua) {
  const s = String(ua || '');
  if (/bot|spider|crawler|slurp|curl|wget|python|httpclient|scrapy|headless|monitor/i.test(s)) {
    return { device: 'Bot', isBot: true };
  }
  if (/iPhone/i.test(s)) return { device: 'iPhone', isBot: false };
  if (/iPad/i.test(s)) return { device: 'iPad', isBot: false };
  if (/Android/i.test(s)) return { device: 'Android', isBot: false };
  if (/Windows/i.test(s)) return { device: 'Windows', isBot: false };
  if (/Macintosh|Mac OS X/i.test(s)) return { device: 'macOS', isBot: false };
  if (/Linux/i.test(s)) return { device: 'Linux', isBot: false };
  return { device: 'Other', isBot: false };
}

function getBeijingDateKey(ts = Date.now()) {
  const d = new Date(ts + 8 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizePageKey(pathname) {
  let p = String(pathname || '/').split('?')[0];
  p = p.replace(/\/index\.html$/i, '/');
  if (!p.startsWith('/')) p = '/' + p;
  if (!p.endsWith('/') && !path.extname(p)) p += '/';
  return p;
}

function pruneAnalyticsLimits() {
  const ipKeys = Object.keys(analytics.ipProfiles);
  if (ipKeys.length > MAX_ANALYTICS_IPS) {
    ipKeys.sort((a, b) => (analytics.ipProfiles[a].lastSeen || 0) - (analytics.ipProfiles[b].lastSeen || 0));
    const removeCount = ipKeys.length - Math.floor(MAX_ANALYTICS_IPS * 0.85);
    for (let i = 0; i < removeCount; i++) {
      delete analytics.ipProfiles[ipKeys[i]];
    }
  }
  const dayKeys = Object.keys(analytics.daily).sort();
  if (dayKeys.length > 365) {
    for (let i = 0; i < dayKeys.length - 365; i++) {
      delete analytics.daily[dayKeys[i]];
    }
  }
  const authKeys = Object.keys(analytics.authorizedIps || {});
  if (authKeys.length > 500) {
    authKeys.sort((a, b) => (analytics.authorizedIps[a].lastAuth || 0) - (analytics.authorizedIps[b].lastAuth || 0));
    const removeCount = authKeys.length - 400;
    for (let i = 0; i < removeCount; i++) {
      delete analytics.authorizedIps[authKeys[i]];
    }
  }
}

const authAccessThrottle = new Map();

function recordAuthorizedIp(req, method, appLabel) {
  const ip = getClientIp(req);
  if (!ip || ip === '127.0.0.1' || ip === '::1') return;

  const now = Date.now();
  const { device, isBot } = classifyDevice(req.headers['user-agent']);
  if (!analytics.authorizedIps || typeof analytics.authorizedIps !== 'object') {
    analytics.authorizedIps = {};
  }

  let rec = analytics.authorizedIps[ip];
  if (!rec) {
    rec = {
      ip,
      firstAuth: now,
      lastAuth: now,
      loginCount: 0,
      accessCount: 0,
      device,
      isBot,
      lastMethod: method === 'login' ? '口令登录' : '令牌访问',
      lastApp: appLabel || '私密空间',
      apps: {}
    };
    analytics.authorizedIps[ip] = rec;
  }

  rec.lastAuth = now;
  rec.device = device;
  rec.isBot = isBot;
  if (appLabel) rec.lastApp = appLabel;

  if (method === 'login') {
    rec.loginCount = (rec.loginCount || 0) + 1;
    rec.lastMethod = '口令登录';
    rec.apps[appLabel || '口令解锁'] = (rec.apps[appLabel || '口令解锁'] || 0) + 1;
    pruneAnalyticsLimits();
    analyticsDirty = true;
    flushAnalyticsNow();
    return;
  }

  // Token 令牌访问按 30 秒去重节流，避免一次加载 60 张缩略图计数暴涨
  const throttleKey = `${ip}|${appLabel}`;
  const prevAt = authAccessThrottle.get(throttleKey) || 0;
  if (now - prevAt >= 30000 || rec.accessCount === 0) {
    authAccessThrottle.set(throttleKey, now);
    rec.accessCount = (rec.accessCount || 0) + 1;
    if (appLabel) rec.apps[appLabel] = (rec.apps[appLabel] || 0) + 1;
    if (!rec.lastMethod) rec.lastMethod = '令牌访问';
    pruneAnalyticsLimits();
    scheduleAnalyticsFlush();
  }
}

function recordPageVisit(req, res, pathname) {
  const pageKey = normalizePageKey(pathname);
  // 跳过私密后台管理页面自身访问，避免污染公开商店访客数据
  if (pageKey.startsWith('/apps/analytics/') || pageKey.startsWith('/apps/files/')) {
    return;
  }

  const ip = getClientIp(req);
  const cookies = parseCookies(req.headers.cookie);
  let vid = cookies.dh_vid;
  if (!vid || !/^[a-f0-9]{12}$/.test(vid)) {
    vid = crypto.randomBytes(6).toString('hex');
    res.setHeader('Set-Cookie', `dh_vid=${vid}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`);
  }

  if (analytics.ignoredIps.includes(ip)) {
    return;
  }

  const now = Date.now();
  const dateKey = getBeijingDateKey(now);
  const { device, isBot } = classifyDevice(req.headers['user-agent']);
  const pageLabel = PAGE_LABELS[pageKey] || pageKey;

  analytics.totals.pv += 1;

  if (!analytics.daily[dateKey]) {
    analytics.daily[dateKey] = { pv: 0, ips: [], visitors: [], pages: {} };
  }
  const dayObj = analytics.daily[dateKey];
  dayObj.pv += 1;
  if (dayObj.ips.length < 5000 && !dayObj.ips.includes(ip)) dayObj.ips.push(ip);
  if (dayObj.visitors.length < 5000 && !dayObj.visitors.includes(vid)) dayObj.visitors.push(vid);
  dayObj.pages[pageKey] = (dayObj.pages[pageKey] || 0) + 1;

  if (!analytics.ipProfiles[ip]) {
    analytics.ipProfiles[ip] = {
      ip,
      count: 0,
      firstSeen: now,
      lastSeen: now,
      device,
      isBot,
      pages: {}
    };
  }
  const prof = analytics.ipProfiles[ip];
  prof.count += 1;
  prof.lastSeen = now;
  prof.device = device;
  prof.isBot = isBot;
  prof.pages[pageKey] = (prof.pages[pageKey] || 0) + 1;

  analytics.recent.unshift({
    time: now,
    ip,
    vid,
    page: pageKey,
    pageLabel,
    device,
    isBot
  });
  if (analytics.recent.length > MAX_ANALYTICS_RECENT) {
    analytics.recent.length = MAX_ANALYTICS_RECENT;
  }

  pruneAnalyticsLimits();
  scheduleAnalyticsFlush();
}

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
function resolveScopedPath(scopeKey, relPath) {
  const scope = FILE_SCOPES[scopeKey] || FILE_SCOPES.data;
  const rootAbs = path.resolve(scope.root);
  const cleaned = String(relPath || '/').replace(/\\/g, '/').replace(/^\/+/, '');
  const targetAbs = path.resolve(rootAbs, cleaned);
  if (rootAbs !== '/' && targetAbs !== rootAbs && !targetAbs.startsWith(rootAbs + path.sep)) {
    throw Object.assign(new Error('非法路径访问'), { status: 403 });
  }
  const normalizedRel = rootAbs === '/'
    ? targetAbs
    : '/' + path.relative(rootAbs, targetAbs).replace(/\\/g, '/');
  return {
    scope,
    rootAbs,
    targetAbs,
    relPath: normalizedRel === '/.' || normalizedRel === '' ? '/' : normalizedRel
  };
}

const TEXT_EXTS = new Set([
  '.txt', '.md', '.json', '.js', '.mjs', '.cjs', '.ts', '.css', '.html', '.htm',
  '.xml', '.yml', '.yaml', '.ini', '.conf', '.cfg', '.sh', '.env', '.log', '.py', '.csv', '.service'
]);
const IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.svg', '.avif']);

async function getDiskStats() {
  try {
    const { stdout } = await execFileAsync('df', ['-B1', '/']);
    const lines = stdout.trim().split('\n');
    if (lines.length >= 2) {
      const cols = lines[1].trim().split(/\s+/);
      const total = Number(cols[1]) || 0;
      const used = Number(cols[2]) || 0;
      const avail = Number(cols[3]) || 0;
      return { total, used, avail, percent: total > 0 ? Math.round((used / total) * 100) : 0 };
    }
  } catch {}
  return { total: 0, used: 0, avail: 0, percent: 0 };
}

function setCors(req, res) {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Filename, X-Last-Modified, X-Target-Dir, X-Scope');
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
    const isCodeAsset = ext === '.html' || ext === '.js' || ext === '.mjs' || ext === '.css';
    if (ext === '.html' && req.method === 'GET') {
      recordPageVisit(req, res, pathname);
    }
    res.writeHead(200, {
      'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
      'Content-Length': finalStat.size,
      'Cache-Control': isCodeAsset ? 'no-cache, must-revalidate' : 'public, max-age=86400'
    });
    fs.createReadStream(filePath).pipe(res);
  } catch {
    analytics.totals.blocked404 += 1;
    scheduleAnalyticsFlush();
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

    // ===================== 开源爆款项目聚合代理（30 分钟内存缓存） =====================
    if (pathname === '/api/opensource/feed' && req.method === 'GET') {
      const source = urlObj.searchParams.get('source') || 'hellogithub';
      const sub = urlObj.searchParams.get('sub') || '';
      const page = Math.max(1, Math.min(20, Number(urlObj.searchParams.get('page') || 1)));
      const refresh = urlObj.searchParams.get('refresh') === '1';
      const data = await getOpensourceFeed(source, sub, page, refresh);
      return sendJson(res, 200, { ok: true, ...data });
    }

    // ===================== 公开文件暂存中转站 API（免登录，严格 1 GB 总上限） =====================
    if (pathname === '/api/transfer' || pathname.startsWith('/api/transfer/')) {
      if (pathname === '/api/transfer/list' && req.method === 'GET') {
        const usedBytes = getTransferUsedBytes();
        return sendJson(res, 200, {
          ok: true,
          limitBytes: MAX_TRANSFER_TOTAL_BYTES,
          usedBytes,
          freeBytes: Math.max(0, MAX_TRANSFER_TOTAL_BYTES - usedBytes),
          files: transferMeta
        });
      }

      if (pathname === '/api/transfer/upload' && req.method === 'POST') {
        const origName = sanitizeFilename(req.headers['x-filename']) || `file_${Date.now()}`;
        const ext = path.extname(origName).toLowerCase();
        const declaredLen = Number(req.headers['content-length'] || 0);
        const currentUsed = getTransferUsedBytes();

        if (declaredLen > 0 && currentUsed + transferInflightBytes + declaredLen > MAX_TRANSFER_TOTAL_BYTES) {
          const freeMB = ((Math.max(0, MAX_TRANSFER_TOTAL_BYTES - currentUsed - transferInflightBytes)) / (1024 * 1024)).toFixed(1);
          return sendJson(res, 507, { error: `暂存区空间不足（总上限 1 GB，当前剩余 ${freeMB} MB），请先删除旧文件` });
        }

        const id = `${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
        const storedName = `${id}.bin`;
        const finalPath = path.join(TRANSFER_DIR, storedName);
        const tmpPath = `${finalPath}.uploading`;

        let written = 0;
        let aborted = false;
        const outStream = fs.createWriteStream(tmpPath);

        try {
          await new Promise((resolve, reject) => {
            const fail = (err) => {
              if (aborted) return;
              aborted = true;
              outStream.destroy();
              reject(err);
            };

            req.on('data', (chunk) => {
              if (aborted) return;
              written += chunk.length;
              transferInflightBytes += chunk.length;
              if (getTransferUsedBytes() + transferInflightBytes > MAX_TRANSFER_TOTAL_BYTES) {
                fail(Object.assign(new Error('超出 1 GB 暂存总容量上限，上传已中止'), { status: 507 }));
                req.destroy();
                return;
              }
              if (!outStream.write(chunk)) {
                req.pause();
                outStream.once('drain', () => req.resume());
              }
            });

            req.on('end', () => {
              if (!aborted) outStream.end();
            });
            req.on('error', fail);
            outStream.on('error', fail);
            outStream.on('finish', () => {
              if (!aborted) resolve();
            });
          });

          if (written === 0) {
            await fsp.unlink(tmpPath).catch(() => {});
            return sendJson(res, 400, { error: '不能上传空文件' });
          }

          await fsp.rename(tmpPath, finalPath);
          const record = {
            id,
            name: origName,
            storedName,
            ext,
            size: written,
            isImage: SAFE_INLINE_IMG_EXTS.has(ext),
            uploadedAt: Date.now()
          };
          transferMeta.unshift(record);
          await persistTransferMeta();

          const usedBytes = getTransferUsedBytes();
          return sendJson(res, 200, {
            ok: true,
            file: record,
            usedBytes,
            limitBytes: MAX_TRANSFER_TOTAL_BYTES,
            freeBytes: Math.max(0, MAX_TRANSFER_TOTAL_BYTES - usedBytes)
          });
        } catch (err) {
          await fsp.unlink(tmpPath).catch(() => {});
          return sendJson(res, err.status || 500, { error: err.message || '上传失败' });
        } finally {
          transferInflightBytes = Math.max(0, transferInflightBytes - written);
        }
      }

      if (pathname.startsWith('/api/transfer/download/') && req.method === 'GET') {
        const id = decodeURIComponent(pathname.slice('/api/transfer/download/'.length));
        const item = transferMeta.find((f) => f.id === id);
        if (!item) return sendJson(res, 404, { error: '文件不存在或已被删除' });

        const filePath = path.join(TRANSFER_DIR, item.storedName);
        if (!fs.existsSync(filePath)) return sendJson(res, 404, { error: '文件已丢失' });
        const st = await fsp.stat(filePath);
        const inline = urlObj.searchParams.get('inline') === '1' && SAFE_INLINE_IMG_EXTS.has(item.ext);

        const headers = {
          'Content-Type': inline ? mimeFromExt(item.ext) : 'application/octet-stream',
          'Content-Length': st.size,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, max-age=300'
        };
        if (!inline) {
          headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(item.name)}`;
        }
        res.writeHead(200, headers);
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      if (pathname === '/api/transfer/all' && req.method === 'DELETE') {
        const old = transferMeta.slice();
        transferMeta = [];
        await persistTransferMeta();
        for (const item of old) {
          await fsp.unlink(path.join(TRANSFER_DIR, item.storedName)).catch(() => {});
        }
        return sendJson(res, 200, {
          ok: true,
          usedBytes: 0,
          limitBytes: MAX_TRANSFER_TOTAL_BYTES,
          freeBytes: MAX_TRANSFER_TOTAL_BYTES
        });
      }

      if (pathname.startsWith('/api/transfer/') && req.method === 'DELETE') {
        const id = decodeURIComponent(pathname.slice('/api/transfer/'.length));
        const idx = transferMeta.findIndex((f) => f.id === id);
        if (idx === -1) return sendJson(res, 404, { error: '文件不存在' });
        const [removed] = transferMeta.splice(idx, 1);
        await persistTransferMeta();
        await fsp.unlink(path.join(TRANSFER_DIR, removed.storedName)).catch(() => {});
        const usedBytes = getTransferUsedBytes();
        return sendJson(res, 200, {
          ok: true,
          deletedId: id,
          usedBytes,
          limitBytes: MAX_TRANSFER_TOTAL_BYTES,
          freeBytes: Math.max(0, MAX_TRANSFER_TOTAL_BYTES - usedBytes)
        });
      }

      return sendJson(res, 404, { error: 'Unknown transfer endpoint' });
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
        analytics.totals.failedLogins = (analytics.totals.failedLogins || 0) + 1;
        scheduleAnalyticsFlush();
        return sendJson(res, 401, { error: '访问口令错误' });
      }
      loginAttempts.delete(ip);
      recordAuthorizedIp(req, 'login', '口令解锁');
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
      recordAuthorizedIp(req, 'token', '云端相册');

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

    // 校验 Token 状态
    if (pathname === '/api/auth/verify' && req.method === 'GET') {
      const token = extractToken(req, urlObj);
      if (!verifyToken(token)) {
        return sendJson(res, 401, { ok: false, error: '未登录或口令已失效' });
      }
      recordAuthorizedIp(req, 'token', '私密空间');
      return sendJson(res, 200, { ok: true });
    }

    // 私人访问统计 API（强制 Token 鉴权）
    if (pathname.startsWith('/api/analytics/')) {
      const token = extractToken(req, urlObj);
      if (!verifyToken(token)) {
        return sendJson(res, 401, { error: '未登录或口令已失效' });
      }
      recordAuthorizedIp(req, 'token', '访问统计');

      if (pathname === '/api/analytics/summary' && req.method === 'GET') {
        const now = Date.now();
        const todayKey = getBeijingDateKey(now);
        const todayRaw = analytics.daily[todayKey] || { pv: 0, ips: [], visitors: [], pages: {} };

        const last7Days = [];
        for (let i = 6; i >= 0; i--) {
          const k = getBeijingDateKey(now - i * 86400 * 1000);
          const d = analytics.daily[k] || { pv: 0, ips: [], visitors: [] };
          last7Days.push({
            date: k,
            label: k.slice(5),
            pv: d.pv || 0,
            uniqueIps: (d.ips || []).length,
            uniqueVisitors: (d.visitors || []).length
          });
        }

        const pageCounts = {};
        const allVisitors = new Set();
        for (const d of Object.values(analytics.daily)) {
          for (const v of (d.visitors || [])) allVisitors.add(v);
          for (const [pk, cnt] of Object.entries(d.pages || {})) {
            pageCounts[pk] = (pageCounts[pk] || 0) + cnt;
          }
        }

        const topPages = Object.entries(pageCounts)
          .map(([page, count]) => ({ page, label: PAGE_LABELS[page] || page, count }))
          .sort((a, b) => b.count - a.count);

        const topIpsRaw = Object.values(analytics.ipProfiles)
          .map((p) => {
            const favEntry = Object.entries(p.pages || {}).sort((a, b) => b[1] - a[1])[0];
            return {
              ip: p.ip,
              count: p.count,
              firstSeen: p.firstSeen,
              lastSeen: p.lastSeen,
              device: p.device || 'Other',
              isBot: Boolean(p.isBot),
              topPage: favEntry ? (PAGE_LABELS[favEntry[0]] || favEntry[0]) : '商店主页'
            };
          })
          .sort((a, b) => b.lastSeen - a.lastSeen)
          .slice(0, 120);

        const recentRaw = analytics.recent.slice(0, 120);
        const authIpsRaw = Object.values(analytics.authorizedIps || {})
          .map((a) => ({
            ip: a.ip,
            firstAuth: a.firstAuth,
            lastAuth: a.lastAuth,
            loginCount: a.loginCount || 0,
            accessCount: a.accessCount || 0,
            device: a.device || 'Other',
            isBot: Boolean(a.isBot),
            lastMethod: a.lastMethod || '令牌访问',
            lastApp: a.lastApp || '私密空间'
          }))
          .sort((a, b) => (b.lastAuth || 0) - (a.lastAuth || 0))
          .slice(0, 120);

        const myIp = getClientIp(req);
        const geoMap = await resolveIpGeos([
          myIp,
          ...topIpsRaw.map((x) => x.ip),
          ...recentRaw.map((x) => x.ip),
          ...authIpsRaw.map((x) => x.ip)
        ]);

        const topIps = topIpsRaw.map((x) => ({ ...x, geo: geoMap[x.ip] || null }));
        const recent = recentRaw.map((x) => ({ ...x, geo: geoMap[x.ip] || null }));
        const authorizedIps = authIpsRaw.map((x) => ({ ...x, geo: geoMap[x.ip] || null }));

        let storageBytes = 0;
        try {
          const st = await fsp.stat(ANALYTICS_FILE);
          storageBytes = st.size;
        } catch {
          storageBytes = Buffer.byteLength(JSON.stringify(analytics));
        }

        return sendJson(res, 200, {
          ok: true,
          yourIp: myIp,
          yourGeo: geoMap[myIp] || null,
          ignoredIps: analytics.ignoredIps,
          storageBytes,
          today: {
            date: todayKey,
            pv: todayRaw.pv || 0,
            uniqueIps: (todayRaw.ips || []).length,
            uniqueVisitors: (todayRaw.visitors || []).length
          },
          allTime: {
            pv: analytics.totals.pv || 0,
            uniqueIps: Object.keys(analytics.ipProfiles).length,
            uniqueVisitors: allVisitors.size,
            blocked404: analytics.totals.blocked404 || 0,
            authorizedIpCount: Object.keys(analytics.authorizedIps || {}).length,
            failedLogins: analytics.totals.failedLogins || 0
          },
          last7Days,
          topPages,
          authorizedIps,
          topIps,
          recent
        });
      }

      if (pathname === '/api/analytics/ignore-ip' && req.method === 'POST') {
        const raw = await readBodyBuffer(req, 4 * 1024);
        let body = {};
        try { body = JSON.parse(raw.toString('utf8')); } catch {}
        const targetIp = String(body.ip || getClientIp(req)).trim();
        if (!targetIp) return sendJson(res, 400, { error: '无效 IP' });

        if (body.ignore) {
          if (!analytics.ignoredIps.includes(targetIp)) {
            analytics.ignoredIps.push(targetIp);
          }
        } else {
          analytics.ignoredIps = analytics.ignoredIps.filter((x) => x !== targetIp);
        }
        await flushAnalyticsNow();
        return sendJson(res, 200, { ok: true, ignoredIps: analytics.ignoredIps });
      }

      if (pathname === '/api/analytics/reset' && req.method === 'DELETE') {
        const keepIgnored = analytics.ignoredIps.slice();
        analytics = createEmptyAnalytics();
        analytics.ignoredIps = keepIgnored;
        analyticsDirty = true;
        await flushAnalyticsNow();
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 404, { error: 'Unknown analytics endpoint' });
    }

    // 系统资源状态（需鉴权）
    if (pathname === '/api/system/stats' && req.method === 'GET') {
      const token = extractToken(req, urlObj);
      if (!verifyToken(token)) {
        return sendJson(res, 401, { error: '未登录或口令已失效' });
      }
      recordAuthorizedIp(req, 'token', '文件管理');
      const disk = await getDiskStats();
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      return sendJson(res, 200, {
        ok: true,
        hostname: os.hostname(),
        cpus: os.cpus().length,
        load1: Number((os.loadavg()[0] || 0).toFixed(2)),
        uptimeSec: Math.round(os.uptime()),
        mem: {
          total: totalMem,
          used: totalMem - freeMem,
          percent: totalMem > 0 ? Math.round(((totalMem - freeMem) / totalMem) * 100) : 0
        },
        disk,
        photosCount: photosMeta.length
      });
    }

    // 服务器文件管理器 API（全部强制 Token 鉴权）
    if (pathname === '/api/files' || pathname.startsWith('/api/files/')) {
      const token = extractToken(req, urlObj);
      if (!verifyToken(token)) {
        return sendJson(res, 401, { error: '未登录或口令已失效' });
      }
      recordAuthorizedIp(req, 'token', '文件管理');

      if (pathname === '/api/files/list' && req.method === 'GET') {
        const scopeKey = urlObj.searchParams.get('scope') || 'data';
        const reqPath = urlObj.searchParams.get('path') || '/';
        const resolved = resolveScopedPath(scopeKey, reqPath);
        const dirents = await fsp.readdir(resolved.targetAbs, { withFileTypes: true });
        const entries = [];
        for (const d of dirents) {
          const full = path.join(resolved.targetAbs, d.name);
          let size = 0;
          let mtime = 0;
          let isDir = d.isDirectory();
          try {
            const st = await fsp.lstat(full);
            size = st.size || 0;
            mtime = st.mtimeMs || 0;
            if (st.isSymbolicLink()) {
              try {
                const realSt = await fsp.stat(full);
                isDir = realSt.isDirectory();
                size = realSt.size || size;
              } catch {}
            }
          } catch {}
          const ext = path.extname(d.name).toLowerCase();
          entries.push({
            name: d.name,
            isDir,
            size,
            mtime,
            ext,
            kind: isDir ? 'dir' : IMG_EXTS.has(ext) ? 'image' : TEXT_EXTS.has(ext) ? 'text' : 'file'
          });
        }
        entries.sort((a, b) => {
          if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
          return a.name.localeCompare(b.name, 'zh-CN');
        });
        return sendJson(res, 200, {
          ok: true,
          scope: scopeKey,
          writable: resolved.scope.writable,
          path: resolved.relPath,
          entries
        });
      }

      if (pathname === '/api/files/read' && req.method === 'GET') {
        const scopeKey = urlObj.searchParams.get('scope') || 'data';
        const reqPath = urlObj.searchParams.get('path') || '/';
        const resolved = resolveScopedPath(scopeKey, reqPath);
        const st = await fsp.stat(resolved.targetAbs);
        if (st.isDirectory()) return sendJson(res, 400, { error: '不能直接读取文件夹' });
        const maxPreview = 256 * 1024;
        const fh = await fsp.open(resolved.targetAbs, 'r');
        try {
          const readLen = Math.min(st.size, maxPreview);
          const buf = Buffer.alloc(readLen);
          await fh.read(buf, 0, readLen, 0);
          return sendJson(res, 200, {
            ok: true,
            name: path.basename(resolved.targetAbs),
            size: st.size,
            truncated: st.size > maxPreview,
            content: buf.toString('utf8')
          });
        } finally {
          await fh.close();
        }
      }

      if (pathname === '/api/files/download' && req.method === 'GET') {
        const scopeKey = urlObj.searchParams.get('scope') || 'data';
        const reqPath = urlObj.searchParams.get('path') || '/';
        const inline = urlObj.searchParams.get('inline') === '1';
        const resolved = resolveScopedPath(scopeKey, reqPath);
        const st = await fsp.stat(resolved.targetAbs);
        if (st.isDirectory()) return sendJson(res, 400, { error: '不能直接下载文件夹' });
        const fileName = path.basename(resolved.targetAbs);
        const ext = path.extname(fileName).toLowerCase();
        const headers = {
          'Content-Type': mimeFromExt(ext),
          'Content-Length': st.size,
          'Cache-Control': 'private, max-age=300'
        };
        if (!inline) {
          headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`;
        }
        res.writeHead(200, headers);
        fs.createReadStream(resolved.targetAbs).pipe(res);
        return;
      }

      if (pathname === '/api/files/mkdir' && req.method === 'POST') {
        const raw = await readBodyBuffer(req, 8 * 1024);
        let body = {};
        try { body = JSON.parse(raw.toString('utf8')); } catch {}
        const scopeKey = body.scope || 'data';
        const resolvedParent = resolveScopedPath(scopeKey, body.path || '/');
        if (!resolvedParent.scope.writable) {
          return sendJson(res, 403, { error: '当前目录为只读模式，仅允许在「个人数据」区创建' });
        }
        const dirName = sanitizeFilename(body.name || '');
        if (!dirName || dirName === '.' || dirName === '..') {
          return sendJson(res, 400, { error: '文件夹名称无效' });
        }
        const target = path.join(resolvedParent.targetAbs, dirName);
        await fsp.mkdir(target, { recursive: true });
        return sendJson(res, 200, { ok: true, name: dirName });
      }

      if (pathname === '/api/files/upload' && req.method === 'POST') {
        const scopeKey = String(req.headers['x-scope'] || 'data');
        const targetDirHeader = (() => {
          try { return decodeURIComponent(String(req.headers['x-target-dir'] || '/')); } catch { return '/'; }
        })();
        const resolvedDir = resolveScopedPath(scopeKey, targetDirHeader);
        if (!resolvedDir.scope.writable) {
          return sendJson(res, 403, { error: '当前目录为只读模式，仅允许上传到「个人数据」区' });
        }
        const buf = await readBodyBuffer(req, MAX_FILE_UPLOAD_BYTES);
        const fileName = sanitizeFilename(req.headers['x-filename']);
        const targetFile = path.join(resolvedDir.targetAbs, fileName);
        await fsp.writeFile(targetFile, buf);
        return sendJson(res, 200, { ok: true, name: fileName, size: buf.length });
      }

      if (pathname === '/api/files' && req.method === 'DELETE') {
        const scopeKey = urlObj.searchParams.get('scope') || 'data';
        const reqPath = urlObj.searchParams.get('path') || '/';
        const resolved = resolveScopedPath(scopeKey, reqPath);
        if (!resolved.scope.writable) {
          return sendJson(res, 403, { error: '只读目录禁止删除' });
        }
        if (resolved.targetAbs === resolved.rootAbs) {
          return sendJson(res, 400, { error: '不能删除根目录' });
        }
        // 保护相册核心索引、统计文件与暂存区根目录不被误删
        const protectedPaths = new Set([PHOTOS_DIR, THUMBS_DIR, META_FILE, TRANSFER_DIR, ANALYTICS_FILE]);
        if (protectedPaths.has(resolved.targetAbs)) {
          return sendJson(res, 403, { error: '为保护云相册数据，请到「云端相册」中删除照片' });
        }
        await fsp.rm(resolved.targetAbs, { recursive: true, force: true });
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 404, { error: 'Unknown files endpoint' });
    }

    // 电脑相册 API（按目录懒加载 + 分页 + 1.5GB LRU 缩略图缓存 + 并发队列 + 可读写上传沙盒）
    if (pathname.startsWith('/api/pc-album/')) {
      const token = extractToken(req, urlObj);
      if (!verifyToken(token)) {
        return sendJson(res, 401, { error: '未登录或口令已失效' });
      }
      recordAuthorizedIp(req, 'token', '电脑相册');

      if (pathname === '/api/pc-album/status' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          online: isPcOnline(),
          pcName: pcBridge.pcName,
          rootName: pcBridge.rootName,
          lastSeenAt: pcBridge.lastSeenAt
        });
      }

      // 按目录分页列表（毫秒级响应，支持超大规模磁盘）
      if (pathname === '/api/pc-album/dir' && req.method === 'GET') {
        if (!isPcOnline()) {
          return sendJson(res, 200, {
            ok: true,
            online: false,
            pcName: pcBridge.pcName,
            lastSeenAt: pcBridge.lastSeenAt,
            subfolders: [],
            photos: []
          });
        }
        const folderPath = urlObj.searchParams.get('path') || '';
        const page = Math.max(1, Number(urlObj.searchParams.get('page') || 1));
        const pageSize = Math.min(120, Math.max(12, Number(urlObj.searchParams.get('pageSize') || 60)));
        const sort = urlObj.searchParams.get('sort') || 'newest';
        const resp = await callPcAgent({ cmd: 'list_dir', folderPath, page, pageSize, sort }, 25000);
        if (resp.data && resp.data.rootName) pcBridge.rootName = resp.data.rootName;
        return sendJson(res, 200, {
          ok: true,
          online: true,
          ...resp.data
        });
      }

      // 缩略图（1.5GB LRU 热缓存 + 同键去重 + 4 并发队列）
      if (pathname === '/api/pc-album/thumb' && req.method === 'GET') {
        const id = String(urlObj.searchParams.get('id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const relPath = urlObj.searchParams.get('relPath') || '';
        const mtime = String(urlObj.searchParams.get('mtime') || '0').replace(/[^0-9]/g, '');
        if (!id || !relPath) return sendJson(res, 400, { error: '缺少照片参数' });

        const cacheKey = `${id}_${mtime}`;
        const cachePath = path.join(PC_THUMBS_DIR, `${cacheKey}.webp`);
        if (fs.existsSync(cachePath)) {
          const st = await fsp.stat(cachePath);
          const now = new Date();
          fsp.utimes(cachePath, now, st.mtime).catch(() => {});
          res.writeHead(200, {
            'Content-Type': 'image/webp',
            'Content-Length': st.size,
            'Cache-Control': 'private, max-age=604800'
          });
          fs.createReadStream(cachePath).pipe(res);
          return;
        }

        if (!isPcOnline()) {
          return sendJson(res, 503, { error: '本地电脑当前离线' });
        }

        const result = await fetchPcThumbDeduped(cacheKey, relPath, cachePath);
        res.writeHead(200, {
          'Content-Type': result.contentType,
          'Content-Length': result.buf.length,
          'Cache-Control': 'private, max-age=604800'
        });
        res.end(result.buf);
        return;
      }

      // 原图查看 / 下载（流式转发，不永久占用阿里云盘）
      if (pathname === '/api/pc-album/raw' && req.method === 'GET') {
        const relPath = urlObj.searchParams.get('relPath') || '';
        const download = urlObj.searchParams.get('download') === '1';
        if (!relPath) return sendJson(res, 400, { error: '缺少照片路径' });
        if (!isPcOnline()) {
          return sendJson(res, 503, { error: '本地电脑当前离线' });
        }
        const resp = await callPcAgent({ cmd: 'raw', relPath }, 45000);
        const outBuf = resp.binary;
        const filename = sanitizeFilename(resp.filename || path.basename(relPath));
        const headers = {
          'Content-Type': resp.contentType || 'application/octet-stream',
          'Content-Length': outBuf.length,
          'Cache-Control': 'private, max-age=3600'
        };
        if (download) {
          headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`;
        }
        res.writeHead(200, headers);
        res.end(outBuf);
        return;
      }

      // 在选中的父文件夹下新建可读写上传目录（或在其内部新建子文件夹）
      if (pathname === '/api/pc-album/mkdir' && req.method === 'POST') {
        if (!isPcOnline()) return sendJson(res, 503, { error: '本地电脑当前离线' });
        const raw = await readBodyBuffer(req, 8 * 1024);
        let body = {};
        try { body = JSON.parse(raw.toString('utf8')); } catch {}
        const resp = await callPcAgent({
          cmd: 'mkdir',
          parentPath: body.parentPath || '',
          name: body.name || ''
        }, 15000);
        return sendJson(res, 200, { ok: true, folder: resp.folder });
      }

      // 上传手机图片到可读写文件夹（直接经二进制 WebSocket 写入家里电脑硬盘）
      if (pathname === '/api/pc-album/upload' && req.method === 'POST') {
        if (!isPcOnline()) return sendJson(res, 503, { error: '本地电脑当前离线' });
        const folderPath = (() => {
          try { return decodeURIComponent(String(req.headers['x-target-dir'] || '')); } catch { return ''; }
        })();
        const filename = sanitizeFilename(req.headers['x-filename']);
        const buf = await readBodyBuffer(req, MAX_UPLOAD_BYTES);
        if (!buf.length) return sendJson(res, 400, { error: '空文件' });
        const resp = await callPcAgentBinary({ cmd: 'upload', folderPath, filename }, buf, 45000);
        return sendJson(res, 200, { ok: true, photo: resp.photo });
      }

      // 删除（电脑端严格校验仅允许删除新建可读写目录里的内容，原图一律 403）
      if (pathname === '/api/pc-album/item' && req.method === 'DELETE') {
        if (!isPcOnline()) return sendJson(res, 503, { error: '本地电脑当前离线' });
        const relPath = urlObj.searchParams.get('relPath') || '';
        await callPcAgent({ cmd: 'delete', relPath }, 15000);
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 404, { error: 'Unknown pc-album endpoint' });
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

// ===================== WebSocket 多路分发（3D 贪吃蛇联机 + 电脑相册反向桥接） =====================
const snakeWss = new WebSocketServer({ noServer: true });
const pcBridgeWss = new WebSocketServer({ noServer: true, maxPayload: 35 * 1024 * 1024 });

const pcBridge = {
  ws: null,
  pcName: '',
  rootName: '',
  lastSeenAt: 0,
  cachedIndex: null,
  cachedIndexAt: 0,
  pending: new Map()
};

function isPcOnline() {
  return Boolean(pcBridge.ws && pcBridge.ws.readyState === 1);
}

function callPcAgent(payload, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    if (!isPcOnline()) {
      reject(Object.assign(new Error('本地电脑当前离线'), { status: 503 }));
      return;
    }
    const reqId = crypto.randomBytes(6).toString('hex');
    const timer = setTimeout(() => {
      pcBridge.pending.delete(reqId);
      reject(Object.assign(new Error('请求本地电脑超时'), { status: 504 }));
    }, timeoutMs);

    pcBridge.pending.set(reqId, { resolve, reject, timer });
    pcBridge.ws.send(JSON.stringify({ reqId, ...payload }));
  });
}

function callPcAgentBinary(headerPayload, binaryBuf, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    if (!isPcOnline()) {
      reject(Object.assign(new Error('本地电脑当前离线'), { status: 503 }));
      return;
    }
    const reqId = crypto.randomBytes(6).toString('hex');
    const timer = setTimeout(() => {
      pcBridge.pending.delete(reqId);
      reject(Object.assign(new Error('上传到本地电脑超时'), { status: 504 }));
    }, timeoutMs);

    pcBridge.pending.set(reqId, { resolve, reject, timer });
    const headerBuf = Buffer.from(JSON.stringify({ reqId, ...headerPayload }), 'utf8');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(headerBuf.length, 0);
    pcBridge.ws.send(Buffer.concat([lenBuf, headerBuf, binaryBuf]));
  });
}

// 云端 1.5GB 缩略图 LRU 淘汰 + 4 并发队列 + 同 ID 去重
const MAX_PC_THUMB_CACHE_BYTES = 1536 * 1024 * 1024; // 1.5 GB
const inflightPcThumbs = new Map();
const pcThumbQueue = [];
let activePcThumbJobs = 0;
let pcThumbWriteCount = 0;

function runInPcThumbQueue(fn) {
  return new Promise((resolve, reject) => {
    const start = async () => {
      activePcThumbJobs++;
      try {
        resolve(await fn());
      } catch (err) {
        reject(err);
      } finally {
        activePcThumbJobs--;
        if (pcThumbQueue.length > 0) pcThumbQueue.shift()();
      }
    };
    if (activePcThumbJobs < 4) start();
    else pcThumbQueue.push(start);
  });
}

async function pruneCloudPcThumbCache() {
  try {
    const names = await fsp.readdir(PC_THUMBS_DIR);
    const items = [];
    let total = 0;
    for (const n of names) {
      const full = path.join(PC_THUMBS_DIR, n);
      try {
        const st = await fsp.stat(full);
        total += st.size;
        items.push({ full, size: st.size, atime: st.atimeMs || st.mtimeMs });
      } catch {}
    }
    if (total <= MAX_PC_THUMB_CACHE_BYTES) return;
    items.sort((a, b) => a.atime - b.atime);
    const target = MAX_PC_THUMB_CACHE_BYTES * 0.8;
    for (const item of items) {
      if (total <= target) break;
      await fsp.unlink(item.full).catch(() => {});
      total -= item.size;
    }
  } catch (err) {
    console.warn('[pc-thumbs] prune failed:', err.message);
  }
}

function fetchPcThumbDeduped(cacheKey, relPath, cachePath) {
  if (inflightPcThumbs.has(cacheKey)) {
    return inflightPcThumbs.get(cacheKey);
  }
  const promise = runInPcThumbQueue(async () => {
    if (fs.existsSync(cachePath)) {
      return { buf: await fsp.readFile(cachePath), contentType: 'image/webp' };
    }
    const resp = await callPcAgent({ cmd: 'thumb', relPath }, 30000);
    let outBuf = resp.binary;
    let outType = resp.contentType || 'image/webp';
    if (outType !== 'image/webp' && outBuf && outBuf.length > 0) {
      try {
        outBuf = await sharp(outBuf, { failOn: 'none' })
          .rotate()
          .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 76 })
          .toBuffer();
        outType = 'image/webp';
      } catch {}
    }
    if (outType === 'image/webp' && outBuf && outBuf.length > 0) {
      fsp.writeFile(cachePath, outBuf).catch(() => {});
      pcThumbWriteCount++;
      if (pcThumbWriteCount % 50 === 0) pruneCloudPcThumbCache();
    }
    return { buf: outBuf, contentType: outType };
  }).finally(() => {
    inflightPcThumbs.delete(cacheKey);
  });

  inflightPcThumbs.set(cacheKey, promise);
  return promise;
}

pcBridgeWss.on('connection', (ws, req) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const providedSecret = req.headers['x-pc-secret'] || urlObj.searchParams.get('secret') || '';
  if (!PC_BRIDGE_SECRET || !timingSafeEqualStr(providedSecret, PC_BRIDGE_SECRET)) {
    ws.close(4001, 'Unauthorized');
    return;
  }

  if (pcBridge.ws && pcBridge.ws !== ws) {
    try { pcBridge.ws.close(4000, 'Replaced by new connection'); } catch {}
  }

  pcBridge.ws = ws;
  pcBridge.pcName = decodeURIComponent(String(req.headers['x-pc-name'] || urlObj.searchParams.get('name') || '我的电脑'));
  pcBridge.lastSeenAt = Date.now();
  pcBridge.cachedIndex = null;
  console.log(`[pc-bridge] Connected: ${pcBridge.pcName}`);

  const pingInterval = setInterval(() => {
    if (ws.readyState === 1) ws.ping();
  }, 25000);

  ws.on('pong', () => {
    pcBridge.lastSeenAt = Date.now();
  });

  ws.on('message', (raw, isBinary) => {
    pcBridge.lastSeenAt = Date.now();
    try {
      if (isBinary) {
        const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
        if (buf.length < 4) return;
        const headerLen = buf.readUInt32BE(0);
        if (buf.length < 4 + headerLen) return;
        const header = JSON.parse(buf.subarray(4, 4 + headerLen).toString('utf8'));
        const body = buf.subarray(4 + headerLen);
        const pending = pcBridge.pending.get(header.reqId);
        if (!pending) return;
        clearTimeout(pending.timer);
        pcBridge.pending.delete(header.reqId);
        if (!header.ok) {
          pending.reject(Object.assign(new Error(header.error || '电脑读取失败'), { status: header.status || 404 }));
        } else {
          pending.resolve({ ...header, binary: body });
        }
        return;
      }

      const msg = JSON.parse(raw.toString('utf8'));
      if (msg.type === 'hello') {
        if (msg.pcName) pcBridge.pcName = String(msg.pcName);
        if (msg.rootName) pcBridge.rootName = String(msg.rootName);
        return;
      }
      if (msg.reqId && pcBridge.pending.has(msg.reqId)) {
        const pending = pcBridge.pending.get(msg.reqId);
        clearTimeout(pending.timer);
        pcBridge.pending.delete(msg.reqId);
        if (!msg.ok) {
          pending.reject(Object.assign(new Error(msg.error || '电脑处理失败'), { status: msg.status || 500 }));
        } else {
          pending.resolve(msg);
        }
      }
    } catch (err) {
      console.error('[pc-bridge] message parse error:', err);
    }
  });

  ws.on('close', () => {
    clearInterval(pingInterval);
    if (pcBridge.ws === ws) {
      pcBridge.ws = null;
      pcBridge.cachedIndex = null;
      for (const [reqId, p] of pcBridge.pending.entries()) {
        clearTimeout(p.timer);
        p.reject(Object.assign(new Error('本地电脑已断开连接'), { status: 503 }));
        pcBridge.pending.delete(reqId);
      }
      console.log(`[pc-bridge] Disconnected: ${pcBridge.pcName}`);
    }
  });
});

const rooms = new Map();

snakeWss.on('connection', (ws) => {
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

server.on('upgrade', (req, socket, head) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (urlObj.pathname === '/ws/snake3d') {
    snakeWss.handleUpgrade(req, socket, head, (ws) => snakeWss.emit('connection', ws, req));
    return;
  }
  if (urlObj.pathname === '/ws/pc-bridge') {
    pcBridgeWss.handleUpgrade(req, socket, head, (ws) => pcBridgeWss.emit('connection', ws, req));
    return;
  }
  socket.destroy();
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`dihong-hub listening on http://0.0.0.0:${PORT} (static: ${STATIC_DIR}, data: ${DATA_DIR})`);
});
