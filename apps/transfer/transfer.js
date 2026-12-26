const state = {
  files: [],
  usedBytes: 0,
  limitBytes: 1024 * 1024 * 1024,
  freeBytes: 1024 * 1024 * 1024,
  uploading: false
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
  showToast._t = setTimeout(() => els.toast.classList.add('hidden'), 2200);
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
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function iconForExt(ext) {
  const e = String(ext || '').toLowerCase();
  if (['.zip', '.rar', '.7z', '.tar', '.gz'].includes(e)) return '🗜️';
  if (['.mp4', '.mov', '.mkv', '.webm', '.avi'].includes(e)) return '🎬';
  if (['.mp3', '.wav', '.flac', '.m4a', '.aac'].includes(e)) return '🎵';
  if (['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx'].includes(e)) return '📑';
  if (['.txt', '.md', '.json', '.js', '.ts', '.html', '.css', '.py', '.log'].includes(e)) return '📄';
  if (['.apk', '.exe', '.msi', '.dmg'].includes(e)) return '📦';
  return '📎';
}

function renderQuota() {
  const pct = state.limitBytes > 0 ? Math.min(100, Math.round((state.usedBytes / state.limitBytes) * 100)) : 0;
  els.quotaPct.textContent = `${pct}%`;
  els.quotaFill.style.width = `${pct}%`;
  els.quotaFill.className = `quota-fill${pct >= 90 ? ' full' : pct >= 70 ? ' warn' : ''}`;
  els.quotaUsed.textContent = `已用 ${formatBytes(state.usedBytes)}`;
  els.quotaFree.textContent = `剩余 ${formatBytes(state.freeBytes)}`;
  els.navSub.textContent = `已用 ${formatBytes(state.usedBytes)} / 1.00 GB`;
  els.btnClearAll.classList.toggle('hidden', state.files.length === 0);
}

function renderList() {
  renderQuota();
  els.fileCount.textContent = String(state.files.length);

  if (state.files.length === 0) {
    els.fileList.innerHTML = '<div class="empty-box">暂存区目前为空<br>点击上方「选择文件上传」或拖拽文件即可互传（总上限 1 GB）</div>';
    return;
  }

  els.fileList.innerHTML = '';
  state.files.forEach((f) => {
    const dlUrl = `/api/transfer/download/${encodeURIComponent(f.id)}`;
    const inlineUrl = `${dlUrl}?inline=1`;
    const row = document.createElement('div');
    row.className = 'file-row';

    row.innerHTML = `
      <div class="file-thumb">
        ${f.isImage ? `<img src="${inlineUrl}" alt="" loading="lazy">` : iconForExt(f.ext)}
      </div>
      <div class="file-info">
        <div class="file-name">${escapeHtml(f.name)}</div>
        <div class="file-meta">${formatBytes(f.size)} · ${formatDate(f.uploadedAt)}</div>
      </div>
      <div class="file-actions">
        <a class="row-btn" href="${dlUrl}" download="${escapeHtml(f.name)}">下载</a>
        <button class="row-btn danger" type="button" data-del="1">删</button>
      </div>
    `;

    if (f.isImage) {
      const openImg = () => {
        els.imgTitle.textContent = f.name;
        els.imgDl.href = dlUrl;
        els.imgDl.setAttribute('download', f.name);
        els.imgPreview.src = inlineUrl;
        els.imgModal.classList.remove('hidden');
        els.imgModal.setAttribute('aria-hidden', 'false');
      };
      row.querySelector('.file-thumb').addEventListener('click', openImg);
      row.querySelector('.file-info').addEventListener('click', openImg);
    }

    row.querySelector('[data-del]').addEventListener('click', async () => {
      if (!window.confirm(`确定删除暂存文件「${f.name}」？`)) return;
      try {
        const res = await fetch(`/api/transfer/${encodeURIComponent(f.id)}`, { method: 'DELETE' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '删除失败');
        state.files = state.files.filter((x) => x.id !== f.id);
        state.usedBytes = data.usedBytes ?? state.usedBytes;
        state.freeBytes = data.freeBytes ?? state.freeBytes;
        renderList();
        showToast('已删除并释放空间');
      } catch (err) {
        showToast(err.message || '删除失败');
      }
    });

    els.fileList.appendChild(row);
  });
}

async function fetchList(silent = false) {
  try {
    const res = await fetch('/api/transfer/list');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.files = Array.isArray(data.files) ? data.files : [];
    state.usedBytes = data.usedBytes || 0;
    state.limitBytes = data.limitBytes || (1024 * 1024 * 1024);
    state.freeBytes = data.freeBytes ?? Math.max(0, state.limitBytes - state.usedBytes);
    renderList();
  } catch (err) {
    if (!silent) showToast('读取暂存列表失败（请在云服务器地址访问）');
    els.fileList.innerHTML = '<div class="empty-box">无法连接中转站服务，请通过云服务器地址打开本页面。</div>';
  }
}

function uploadSingleFile(file, index, total) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const startTs = Date.now();
    xhr.open('POST', '/api/transfer/upload', true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name || `file_${Date.now()}`));

    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const pct = Math.min(100, Math.round((e.loaded / e.total) * 100));
      const elapsedSec = Math.max(0.2, (Date.now() - startTs) / 1000);
      const speed = e.loaded / elapsedSec;
      els.uploadName.textContent = `(${index + 1}/${total}) ${file.name}`;
      els.uploadPct.textContent = `${pct}%`;
      els.uploadFill.style.width = `${pct}%`;
      els.uploadSpeed.textContent = `${formatBytes(e.loaded)} / ${formatBytes(e.total)} · ${formatBytes(speed)}/s`;
    };

    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && data.ok) {
        resolve(data);
      } else {
        reject(new Error(data.error || `上传失败 (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('网络中断，上传失败'));
    xhr.send(file);
  });
}

async function uploadBatch(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length || state.uploading) return;

  state.uploading = true;
  els.uploadPanel.classList.remove('hidden');
  let okCount = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.size > state.freeBytes) {
      showToast(`「${file.name}」超出剩余空间（剩 ${formatBytes(state.freeBytes)}）`);
      continue;
    }
    try {
      const data = await uploadSingleFile(file, i, files.length);
      if (data.file) state.files.unshift(data.file);
      state.usedBytes = data.usedBytes ?? state.usedBytes;
      state.freeBytes = data.freeBytes ?? state.freeBytes;
      okCount++;
      renderList();
    } catch (err) {
      showToast(err.message || `上传失败：${file.name}`);
      await fetchList(true);
    }
  }

  state.uploading = false;
  setTimeout(() => els.uploadPanel.classList.add('hidden'), 500);
  if (okCount > 0) showToast(`已成功暂存 ${okCount} 个文件`);
}

function init() {
  syncTheme();
  els.navSub = document.getElementById('nav-sub');
  els.quotaPct = document.getElementById('quota-pct');
  els.quotaFill = document.getElementById('quota-fill');
  els.quotaUsed = document.getElementById('quota-used');
  els.quotaFree = document.getElementById('quota-free');
  els.fileInput = document.getElementById('file-input');
  els.dropZone = document.getElementById('drop-zone');
  els.btnClearAll = document.getElementById('btn-clear-all');
  els.uploadPanel = document.getElementById('upload-panel');
  els.uploadName = document.getElementById('upload-name');
  els.uploadPct = document.getElementById('upload-pct');
  els.uploadFill = document.getElementById('upload-fill');
  els.uploadSpeed = document.getElementById('upload-speed');
  els.fileCount = document.getElementById('file-count');
  els.fileList = document.getElementById('file-list');
  els.imgModal = document.getElementById('img-modal');
  els.imgTitle = document.getElementById('img-title');
  els.imgDl = document.getElementById('img-dl');
  els.imgPreview = document.getElementById('img-preview');
  els.toast = document.getElementById('toast');

  document.getElementById('btn-pick').addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', (e) => {
    uploadBatch(e.target.files);
    e.target.value = '';
  });

  document.getElementById('btn-refresh').addEventListener('click', () => {
    fetchList(false);
    showToast('已刷新');
  });

  els.btnClearAll.addEventListener('click', async () => {
    if (!window.confirm('确定清空暂存区内的全部文件？')) return;
    try {
      const res = await fetch('/api/transfer/all', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '清空失败');
      state.files = [];
      state.usedBytes = 0;
      state.freeBytes = data.freeBytes ?? state.limitBytes;
      renderList();
      showToast('已清空暂存区');
    } catch (err) {
      showToast(err.message || '清空失败');
    }
  });

  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.dropZone.classList.add('dragover');
  });
  window.addEventListener('dragleave', () => els.dropZone.classList.remove('dragover'));
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropZone.classList.remove('dragover');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      uploadBatch(e.dataTransfer.files);
    }
  });

  document.getElementById('img-close').addEventListener('click', () => {
    els.imgModal.classList.add('hidden');
    els.imgModal.setAttribute('aria-hidden', 'true');
    els.imgPreview.src = '';
  });

  fetchList(false);
}

document.addEventListener('DOMContentLoaded', init);
