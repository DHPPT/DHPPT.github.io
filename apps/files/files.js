const STORAGE_CLOUD_URL = 'dihong_album_cloud_url';
const STORAGE_CLOUD_TOKEN = 'dihong_album_cloud_token';

const state = {
  apiBase: '',
  token: '',
  scope: 'data', // 'data' | 'web' | 'root'
  path: '/',
  writable: true,
  entries: []
};

const els = {};

function syncTheme() {
  const saved = localStorage.getItem('private_store_theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved || (prefersDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#000000' : '#f2f2f7');
}

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => els.toast.classList.add('hidden'), 2000);
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function joinPath(base, name) {
  if (!base || base === '/') return `/${name}`;
  return `${base.replace(/\/+$/, '')}/${name}`;
}

function parentPath(p) {
  if (!p || p === '/') return '/';
  const parts = p.replace(/\/+$/, '').split('/').filter(Boolean);
  parts.pop();
  return '/' + parts.join('/');
}

function iconFor(entry) {
  if (entry.isDir) return '📁';
  if (entry.kind === 'image') return '🖼️';
  if (entry.kind === 'text') return '📄';
  if (entry.ext === '.glb' || entry.ext === '.gltf') return '🧊';
  if (entry.ext === '.zip' || entry.ext === '.gz' || entry.ext === '.tar') return '🗜️';
  return '📦';
}

function showLocked() {
  els.authCard.classList.remove('hidden');
  els.mainArea.classList.add('hidden');
  els.btnRefresh.classList.add('hidden');
}

function showUnlocked() {
  els.authCard.classList.add('hidden');
  els.mainArea.classList.remove('hidden');
  els.btnRefresh.classList.remove('hidden');
}

async function fetchStats() {
  try {
    const res = await fetch(`${state.apiBase}/api/system/stats`, {
      headers: { Authorization: `Bearer ${state.token}` }
    });
    if (res.status === 401) return handleUnauthorized();
    if (!res.ok) return;
    const s = await res.json();
    els.statsBar.innerHTML = `
      <div class="stat-card">
        <div class="stat-label">硬盘剩余</div>
        <div class="stat-val">${formatBytes(s.disk?.avail)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">内存占用</div>
        <div class="stat-val">${s.mem?.percent ?? 0}%</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">CPU 负载</div>
        <div class="stat-val">${s.load1 ?? 0}</div>
      </div>
    `;
  } catch {}
}

function handleUnauthorized() {
  state.token = '';
  localStorage.removeItem(STORAGE_CLOUD_TOKEN);
  showLocked();
}

async function loadDir(scope = state.scope, targetPath = state.path) {
  state.scope = scope;
  state.path = targetPath;

  document.querySelectorAll('.scope-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.scope === state.scope)
  );

  els.fileList.innerHTML = '<div class="empty-dir">正在读取目录...</div>';

  try {
    const qs = new URLSearchParams({ scope: state.scope, path: state.path });
    const res = await fetch(`${state.apiBase}/api/files/list?${qs}`, {
      headers: { Authorization: `Bearer ${state.token}` }
    });
    if (res.status === 401) return handleUnauthorized();
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    state.path = data.path || '/';
    state.writable = Boolean(data.writable);
    state.entries = data.entries || [];
    renderDir();
  } catch (err) {
    els.fileList.innerHTML = `<div class="empty-dir">读取失败：${escapeHtml(err.message || '未知错误')}</div>`;
  }
}

function renderDir() {
  els.breadcrumb.textContent = state.path;
  els.btnUp.disabled = state.path === '/';
  els.rwBadge.textContent = state.writable ? '可读写' : '只读';
  els.rwBadge.classList.toggle('ro', !state.writable);
  els.writeBar.classList.toggle('hidden', !state.writable);
  els.navSub.textContent = `${state.entries.length} 个项目`;

  if (state.entries.length === 0) {
    els.fileList.innerHTML = '<div class="empty-dir">当前文件夹为空</div>';
    return;
  }

  els.fileList.innerHTML = '';
  state.entries.forEach((entry) => {
    const fullPath = joinPath(state.path, entry.name);
    const row = document.createElement('div');
    row.className = 'file-row';

    const dlUrl = `${state.apiBase}/api/files/download?scope=${encodeURIComponent(state.scope)}&path=${encodeURIComponent(fullPath)}&token=${encodeURIComponent(state.token)}`;

    row.innerHTML = `
      <div class="file-icon">${iconFor(entry)}</div>
      <div class="file-info">
        <div class="file-name">${escapeHtml(entry.name)}</div>
        <div class="file-meta">${entry.isDir ? '文件夹' : formatBytes(entry.size)}${entry.mtime ? ` · ${formatDate(entry.mtime)}` : ''}</div>
      </div>
      <div class="file-actions">
        ${!entry.isDir ? `<a class="mini-btn" href="${dlUrl}" target="_blank" rel="noopener">下载</a>` : ''}
        ${state.writable ? '<button class="mini-btn danger" type="button" data-del="1">删</button>' : ''}
      </div>
    `;

    row.querySelectorAll('a.mini-btn').forEach((a) => {
      a.addEventListener('click', (e) => e.stopPropagation());
    });

    const delBtn = row.querySelector('[data-del]');
    if (delBtn) {
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!window.confirm(`确定删除「${entry.name}」？`)) return;
        try {
          const qs = new URLSearchParams({ scope: state.scope, path: fullPath });
          const res = await fetch(`${state.apiBase}/api/files?${qs}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${state.token}` }
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || '删除失败');
          showToast('已删除');
          loadDir();
          fetchStats();
        } catch (err) {
          showToast(err.message || '删除失败');
        }
      });
    }

    row.addEventListener('click', () => {
      if (entry.isDir) {
        loadDir(state.scope, fullPath);
      } else {
        openPreview(entry, fullPath, dlUrl);
      }
    });

    els.fileList.appendChild(row);
  });
}

async function openPreview(entry, fullPath, dlUrl) {
  els.previewTitle.textContent = entry.name;
  els.previewDownload.href = dlUrl;
  els.previewBody.innerHTML = '<div class="empty-dir">加载中...</div>';
  els.previewModal.classList.remove('hidden');
  els.previewModal.setAttribute('aria-hidden', 'false');

  if (entry.kind === 'image') {
    const inlineUrl = `${dlUrl}&inline=1`;
    els.previewBody.innerHTML = `<img class="preview-img" src="${inlineUrl}" alt="">`;
    return;
  }

  if (entry.kind === 'text' || entry.size <= 128 * 1024) {
    try {
      const qs = new URLSearchParams({ scope: state.scope, path: fullPath });
      const res = await fetch(`${state.apiBase}/api/files/read?${qs}`, {
        headers: { Authorization: `Bearer ${state.token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '无法读取');
      const pre = document.createElement('pre');
      pre.className = 'preview-code';
      pre.textContent = data.content + (data.truncated ? '\n\n...（文件较大，仅预览前 256KB，请点右上角下载查看全文）' : '');
      els.previewBody.innerHTML = '';
      els.previewBody.appendChild(pre);
      return;
    } catch {}
  }

  els.previewBody.innerHTML = `<div class="empty-dir">该文件类型（${escapeHtml(entry.ext || '二进制')}，${formatBytes(entry.size)}）暂不支持直接预览，请点右上角「下载」。</div>`;
}

function closePreview() {
  els.previewModal.classList.add('hidden');
  els.previewModal.setAttribute('aria-hidden', 'true');
  els.previewBody.innerHTML = '';
}

async function uploadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  els.uploadBox.classList.remove('hidden');
  let okCount = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const pct = Math.round((i / files.length) * 100);
    els.uploadText.textContent = `正在上传 ${i + 1} / ${files.length}：${file.name}`;
    els.uploadPct.textContent = `${pct}%`;
    els.uploadFill.style.width = `${pct}%`;

    try {
      const res = await fetch(`${state.apiBase}/api/files/upload`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${state.token}`,
          'Content-Type': 'application/octet-stream',
          'X-Scope': state.scope,
          'X-Target-Dir': encodeURIComponent(state.path),
          'X-Filename': encodeURIComponent(file.name)
        },
        body: file
      });
      if (!res.ok) throw new Error();
      okCount++;
    } catch {
      showToast(`上传失败：${file.name}`);
    }
  }

  els.uploadPct.textContent = '100%';
  els.uploadFill.style.width = '100%';
  setTimeout(() => els.uploadBox.classList.add('hidden'), 500);
  if (okCount > 0) {
    showToast(`已上传 ${okCount} 个文件`);
    loadDir();
    fetchStats();
  }
}

async function init() {
  syncTheme();
  els.navSub = document.getElementById('nav-sub');
  els.btnRefresh = document.getElementById('btn-refresh');
  els.authCard = document.getElementById('auth-card');
  els.authForm = document.getElementById('auth-form');
  els.authPass = document.getElementById('auth-pass');
  els.authErr = document.getElementById('auth-err');
  els.authSubmit = document.getElementById('auth-submit');
  els.mainArea = document.getElementById('main-area');
  els.statsBar = document.getElementById('stats-bar');
  els.btnUp = document.getElementById('btn-up');
  els.breadcrumb = document.getElementById('breadcrumb');
  els.rwBadge = document.getElementById('rw-badge');
  els.writeBar = document.getElementById('write-bar');
  els.fileUploadInput = document.getElementById('file-upload-input');
  els.uploadBox = document.getElementById('upload-box');
  els.uploadText = document.getElementById('upload-text');
  els.uploadPct = document.getElementById('upload-pct');
  els.uploadFill = document.getElementById('upload-fill');
  els.fileList = document.getElementById('file-list');
  els.previewModal = document.getElementById('preview-modal');
  els.previewTitle = document.getElementById('preview-title');
  els.previewDownload = document.getElementById('preview-download');
  els.previewBody = document.getElementById('preview-body');
  els.toast = document.getElementById('toast');

  state.apiBase = (localStorage.getItem(STORAGE_CLOUD_URL) || window.location.origin).replace(/\/+$/, '');
  state.token = localStorage.getItem(STORAGE_CLOUD_TOKEN) || '';

  els.authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.authErr.classList.add('hidden');
    els.authSubmit.disabled = true;
    els.authSubmit.textContent = '验证中...';
    try {
      const res = await fetch(`${state.apiBase}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: els.authPass.value })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) throw new Error(data.error || '口令错误');
      state.token = data.token;
      localStorage.setItem(STORAGE_CLOUD_URL, state.apiBase);
      localStorage.setItem(STORAGE_CLOUD_TOKEN, data.token);
      els.authPass.value = '';
      showUnlocked();
      fetchStats();
      loadDir('data', '/');
    } catch (err) {
      els.authErr.textContent = err.message || '验证失败';
      els.authErr.classList.remove('hidden');
    } finally {
      els.authSubmit.disabled = false;
      els.authSubmit.textContent = '解锁进入';
    }
  });

  document.querySelectorAll('.scope-btn').forEach((btn) => {
    btn.addEventListener('click', () => loadDir(btn.dataset.scope, '/'));
  });

  els.btnUp.addEventListener('click', () => {
    if (state.path !== '/') loadDir(state.scope, parentPath(state.path));
  });

  els.btnRefresh.addEventListener('click', () => {
    fetchStats();
    loadDir();
    showToast('已刷新');
  });

  document.getElementById('btn-upload').addEventListener('click', () => els.fileUploadInput.click());
  els.fileUploadInput.addEventListener('change', (e) => {
    uploadFiles(e.target.files);
    e.target.value = '';
  });

  document.getElementById('btn-mkdir').addEventListener('click', async () => {
    const name = window.prompt('输入新建文件夹名称：');
    if (!name || !name.trim()) return;
    try {
      const res = await fetch(`${state.apiBase}/api/files/mkdir`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${state.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ scope: state.scope, path: state.path, name: name.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '创建失败');
      showToast('文件夹已创建');
      loadDir();
    } catch (err) {
      showToast(err.message || '创建失败');
    }
  });

  document.getElementById('preview-close').addEventListener('click', closePreview);

  if (!state.token) {
    showLocked();
    return;
  }

  try {
    const res = await fetch(`${state.apiBase}/api/auth/verify`, {
      headers: { Authorization: `Bearer ${state.token}` }
    });
    if (!res.ok) {
      handleUnauthorized();
      return;
    }
    showUnlocked();
    fetchStats();
    loadDir('data', '/');
  } catch {
    showLocked();
  }
}

document.addEventListener('DOMContentLoaded', init);
