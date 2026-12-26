const LAYOUTS = ['grid-3', 'grid-2', 'list'];
const LAYOUT_LABELS = { 'grid-3': '三列', 'grid-2': '大图', list: '列表' };
const SORTS = ['newest', 'size', 'name'];
const SORT_LABELS = { newest: '最新', size: '体积↓', name: '名称' };

const STORAGE_CLOUD_URL = 'dihong_album_cloud_url';
const STORAGE_CLOUD_TOKEN = 'dihong_album_cloud_token';

const state = {
  source: 'local', // 'local' | 'cloud' | 'pc'
  localPhotos: [],
  cloudPhotos: [],
  pcOnline: false,
  pcName: '我的电脑',
  pcRootName: '全部目录',
  pcLastSeenAt: 0,
  pcFolders: [],
  pcPhotos: [],
  pcCurrentFolder: '', // '' 表示根目录
  pcIncludeSubfolders: false,
  cloudUrl: '',
  cloudToken: '',
  cloudAuthenticated: false,
  cloudLoading: false,
  filter: 'all',
  sort: 'newest',
  layout: 'grid-3',
  lightboxOpen: false,
  lightboxIndex: 0,
  showInfo: false,
  scale: 1,
  tx: 0,
  ty: 0,
  rotation: 0,
  slideshowTimer: null
};

const els = {};

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(ts) {
  if (!ts) return '未知时间';
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 2100);
}

function syncTheme() {
  const saved = localStorage.getItem('private_store_theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved || (prefersDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#000000' : '#f2f2f7');
}

function normalizeUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getPcPhotosInCurrentFolder() {
  const cur = state.pcCurrentFolder;
  if (state.pcIncludeSubfolders) {
    if (!cur) return state.pcPhotos;
    const prefix = `${cur}/`;
    return state.pcPhotos.filter((p) => p.folderPath === cur || p.folderPath.startsWith(prefix));
  }
  return state.pcPhotos.filter((p) => p.folderPath === cur);
}

function getPcDirectSubfolders() {
  const cur = state.pcCurrentFolder;
  return state.pcFolders.filter((f) => f.path !== '' && f.parentPath === cur);
}

function getActivePhotos() {
  if (state.source === 'cloud') return state.cloudPhotos;
  if (state.source === 'pc') return getPcPhotosInCurrentFolder();
  return state.localPhotos;
}

function getVisiblePhotos() {
  const photos = getActivePhotos();
  let list = (state.source !== 'pc' && state.filter === 'favorite')
    ? photos.filter((p) => p.favorite)
    : photos.slice();

  if (state.sort === 'size') {
    list.sort((a, b) => b.size - a.size);
  } else if (state.sort === 'name') {
    list.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  } else {
    list.sort((a, b) => b.addedAt - a.addedAt);
  }
  return list;
}

function readDimensions(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = url;
  });
}

// ===================== 本地导入 =====================
async function importLocalFiles(fileList) {
  const imageFiles = Array.from(fileList || []).filter((f) =>
    (f.type && f.type.startsWith('image/')) ||
    /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif|svg)$/i.test(f.name)
  );

  if (imageFiles.length === 0) {
    showToast('未检测到图片文件');
    return;
  }

  const now = Date.now();
  const created = await Promise.all(
    imageFiles.map(async (file, idx) => {
      const url = URL.createObjectURL(file);
      const dims = await readDimensions(url);
      const ext = (file.type && file.type.split('/')[1]) || file.name.split('.').pop() || 'IMAGE';
      return {
        id: `${now}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
        name: file.name || `照片_${state.localPhotos.length + idx + 1}`,
        size: file.size || 0,
        sizeText: formatBytes(file.size || 0),
        format: String(ext).toUpperCase(),
        width: dims.width,
        height: dims.height,
        dimText: dims.width && dims.height ? `${dims.width} × ${dims.height}` : '未知尺寸',
        lastModified: file.lastModified || now,
        dateText: formatDate(file.lastModified || now),
        addedAt: now + idx,
        thumbUrl: url,
        fullUrl: url,
        favorite: false
      };
    })
  );

  state.localPhotos = [...created, ...state.localPhotos];
  renderAll();
  showToast(`已导入 ${created.length} 张本地图片`);
}

// ===================== 云端与电脑相册 API =====================
function mapCloudPhoto(p) {
  const base = normalizeUrl(state.cloudUrl);
  const q = `?token=${encodeURIComponent(state.cloudToken)}`;
  return {
    id: p.id,
    name: p.name,
    size: p.size || 0,
    sizeText: formatBytes(p.size || 0),
    format: p.format || 'IMAGE',
    width: p.width || 0,
    height: p.height || 0,
    dimText: p.width && p.height ? `${p.width} × ${p.height}` : '未知尺寸',
    lastModified: p.lastModified || p.uploadedAt || Date.now(),
    dateText: formatDate(p.uploadedAt || p.lastModified),
    addedAt: p.uploadedAt || Date.now(),
    thumbUrl: `${base}/api/album/thumb/${encodeURIComponent(p.id)}${q}`,
    fullUrl: `${base}/api/album/raw/${encodeURIComponent(p.id)}${q}`,
    favorite: Boolean(p.favorite)
  };
}

function mapPcPhoto(p) {
  const base = normalizeUrl(state.cloudUrl);
  const q = `?token=${encodeURIComponent(state.cloudToken)}`;
  return {
    id: p.id,
    name: p.name,
    folderPath: p.folderPath || '',
    relPath: p.relPath || p.name,
    size: p.size || 0,
    sizeText: formatBytes(p.size || 0),
    format: p.format || 'IMAGE',
    width: 0,
    height: 0,
    dimText: p.folderPath || state.pcRootName || '根目录',
    lastModified: p.mtime || Date.now(),
    dateText: formatDate(p.mtime),
    addedAt: p.mtime || Date.now(),
    thumbUrl: `${base}/api/pc-album/thumb/${encodeURIComponent(p.id)}${q}`,
    fullUrl: `${base}/api/pc-album/raw/${encodeURIComponent(p.id)}${q}`,
    favorite: false
  };
}

async function fetchCloudList(silent = false) {
  if (!state.cloudUrl || !state.cloudToken) {
    state.cloudAuthenticated = false;
    renderAll();
    return false;
  }

  state.cloudLoading = true;
  if (!silent && state.source === 'cloud') els.navStats.textContent = '正在同步云端相册...';

  try {
    const res = await fetch(`${normalizeUrl(state.cloudUrl)}/api/album/list`, {
      headers: { Authorization: `Bearer ${state.cloudToken}` }
    });
    if (res.status === 401) {
      state.cloudAuthenticated = false;
      state.cloudToken = '';
      localStorage.removeItem(STORAGE_CLOUD_TOKEN);
      renderAll();
      return false;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.cloudPhotos = (data.photos || []).map(mapCloudPhoto);
    state.cloudAuthenticated = true;
    renderAll();
    return true;
  } catch (err) {
    console.warn('Cloud sync failed:', err);
    if (!silent) showToast('连接云相册失败，请检查网络或地址');
    renderAll();
    return false;
  } finally {
    state.cloudLoading = false;
  }
}

async function fetchPcIndex(forceRefresh = false, silent = false) {
  if (!state.cloudUrl || !state.cloudToken) {
    state.cloudAuthenticated = false;
    renderAll();
    return false;
  }

  if (!silent && state.source === 'pc') {
    els.navStats.textContent = '正在扫描电脑文件夹...';
  }

  try {
    const qs = forceRefresh ? '?refresh=1' : '';
    const res = await fetch(`${normalizeUrl(state.cloudUrl)}/api/pc-album/index${qs}`, {
      headers: { Authorization: `Bearer ${state.cloudToken}` }
    });
    if (res.status === 401) {
      state.cloudAuthenticated = false;
      state.cloudToken = '';
      localStorage.removeItem(STORAGE_CLOUD_TOKEN);
      renderAll();
      return false;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.cloudAuthenticated = true;
    state.pcOnline = Boolean(data.online);
    state.pcName = data.pcName || '我的电脑';
    state.pcRootName = data.rootName || '全部目录';
    state.pcLastSeenAt = data.lastSeenAt || 0;
    state.pcFolders = Array.isArray(data.folders) ? data.folders : [];
    state.pcPhotos = Array.isArray(data.photos) ? data.photos.map(mapPcPhoto) : [];

    // 若当前路径已不存在则回根目录
    if (state.pcCurrentFolder && !state.pcFolders.some((f) => f.path === state.pcCurrentFolder)) {
      state.pcCurrentFolder = '';
    }
    renderAll();
    return true;
  } catch (err) {
    console.warn('PC album sync failed:', err);
    if (!silent) showToast('读取电脑相册失败');
    renderAll();
    return false;
  }
}

async function loginCloud(url, password) {
  const cleanUrl = normalizeUrl(url);
  els.cloudLoginError.classList.add('hidden');

  if (window.location.protocol === 'https:' && cleanUrl.startsWith('http://')) {
    els.cloudLoginError.textContent = '当前页面是 HTTPS，浏览器会拦截明文 HTTP 接口。请直接访问服务器地址或配置 HTTPS 域名。';
    els.cloudLoginError.classList.remove('hidden');
    return;
  }

  els.btnCloudConnect.disabled = true;
  els.btnCloudConnect.textContent = '正在验证...';

  try {
    const res = await fetch(`${cleanUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) {
      throw new Error(data.error || `连接失败 (${res.status})`);
    }
    state.cloudUrl = cleanUrl;
    state.cloudToken = data.token;
    state.cloudAuthenticated = true;
    localStorage.setItem(STORAGE_CLOUD_URL, cleanUrl);
    localStorage.setItem(STORAGE_CLOUD_TOKEN, data.token);
    els.cloudPassInput.value = '';
    if (state.source === 'pc') {
      await fetchPcIndex(false, false);
    } else {
      await fetchCloudList(false);
    }
    showToast('已连接');
  } catch (err) {
    els.cloudLoginError.textContent = err.message || '无法连接到服务器，请确认地址与端口';
    els.cloudLoginError.classList.remove('hidden');
  } finally {
    els.btnCloudConnect.disabled = false;
    els.btnCloudConnect.textContent = '连接并解锁云相册';
  }
}

async function uploadCloudFiles(fileList) {
  const imageFiles = Array.from(fileList || []).filter((f) =>
    (f.type && f.type.startsWith('image/')) ||
    /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif)$/i.test(f.name)
  );
  if (imageFiles.length === 0) {
    showToast('未检测到图片文件');
    return;
  }

  els.uploadProgress.classList.remove('hidden');
  let uploaded = 0;
  let failed = 0;

  for (let i = 0; i < imageFiles.length; i++) {
    const file = imageFiles[i];
    const pct = Math.round((i / imageFiles.length) * 100);
    els.uploadStatusText.textContent = `正在上传 ${i + 1} / ${imageFiles.length}：${file.name}`;
    els.uploadPct.textContent = `${pct}%`;
    els.uploadBar.style.width = `${pct}%`;

    try {
      const res = await fetch(`${normalizeUrl(state.cloudUrl)}/api/album/upload`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${state.cloudToken}`,
          'Content-Type': file.type || 'application/octet-stream',
          'X-Filename': encodeURIComponent(file.name || `photo_${Date.now()}.jpg`),
          'X-Last-Modified': String(file.lastModified || Date.now())
        },
        body: file
      });
      if (res.status === 401) {
        state.cloudAuthenticated = false;
        localStorage.removeItem(STORAGE_CLOUD_TOKEN);
        showToast('登录已过期，请重新输入口令');
        break;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.photo) {
        state.cloudPhotos.unshift(mapCloudPhoto(data.photo));
        uploaded++;
      }
    } catch (err) {
      console.error('Upload error:', err);
      failed++;
    }
  }

  els.uploadPct.textContent = '100%';
  els.uploadBar.style.width = '100%';
  setTimeout(() => els.uploadProgress.classList.add('hidden'), 500);
  renderAll();

  if (failed > 0) {
    showToast(`上传完成：成功 ${uploaded} 张，失败 ${failed} 张`);
  } else if (uploaded > 0) {
    showToast(`已上传 ${uploaded} 张到云端`);
  }
}

async function detectSameOriginBackend() {
  try {
    const res = await fetch(`${window.location.origin}/api/health`);
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data && data.ok && data.service === 'dihong-hub');
  } catch {
    return false;
  }
}

// ===================== 电脑相册文件夹分类渲染 =====================
function renderPcBrowser() {
  const cur = state.pcCurrentFolder;
  els.pcBtnUp.disabled = cur === '';
  els.pcBtnRecursive.textContent = state.pcIncludeSubfolders ? '含子目录' : '仅本层';
  els.pcBtnRecursive.classList.toggle('active', state.pcIncludeSubfolders);

  // 面包屑
  const parts = cur ? cur.split('/') : [];
  els.pcBreadcrumb.innerHTML = '';

  const rootBtn = document.createElement('button');
  rootBtn.type = 'button';
  rootBtn.className = `crumb-btn ${parts.length === 0 ? 'current' : ''}`;
  rootBtn.textContent = state.pcRootName || '全部目录';
  rootBtn.addEventListener('click', () => {
    state.pcCurrentFolder = '';
    renderAll();
  });
  els.pcBreadcrumb.appendChild(rootBtn);

  let acc = '';
  parts.forEach((seg, idx) => {
    const sep = document.createElement('span');
    sep.className = 'crumb-sep';
    sep.textContent = '›';
    els.pcBreadcrumb.appendChild(sep);

    acc = acc ? `${acc}/${seg}` : seg;
    const target = acc;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `crumb-btn ${idx === parts.length - 1 ? 'current' : ''}`;
    btn.textContent = seg;
    btn.addEventListener('click', () => {
      state.pcCurrentFolder = target;
      renderAll();
    });
    els.pcBreadcrumb.appendChild(btn);
  });

  // 子文件夹分类卡片
  const subfolders = getPcDirectSubfolders();
  if (subfolders.length === 0) {
    els.pcFoldersGrid.classList.add('hidden');
    els.pcFoldersGrid.innerHTML = '';
    return;
  }

  els.pcFoldersGrid.classList.remove('hidden');
  els.pcFoldersGrid.innerHTML = '';
  const base = normalizeUrl(state.cloudUrl);
  const q = `?token=${encodeURIComponent(state.cloudToken)}`;

  subfolders.forEach((folder) => {
    const card = document.createElement('div');
    card.className = 'folder-card';
    const coverSrc = folder.coverId
      ? `${base}/api/pc-album/thumb/${encodeURIComponent(folder.coverId)}${q}`
      : '';
    card.innerHTML = `
      <div class="folder-cover">
        ${coverSrc ? `<img src="${coverSrc}" alt="" loading="lazy">` : ''}
        <span class="folder-count-pill">${folder.totalCount} 张</span>
      </div>
      <div class="folder-info">
        <span>📁</span>
        <span class="folder-name">${escapeHtml(folder.name)}</span>
      </div>
    `;
    card.addEventListener('click', () => {
      state.pcCurrentFolder = folder.path;
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    els.pcFoldersGrid.appendChild(card);
  });
}

// ===================== 主渲染 =====================
function renderAll() {
  const isCloud = state.source === 'cloud';
  const isPc = state.source === 'pc';
  const isRemote = isCloud || isPc;
  const needLogin = isRemote && !state.cloudAuthenticated;
  const pcOffline = isPc && state.cloudAuthenticated && !state.pcOnline;

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.source === state.source);
  });

  els.btnCloudSettings.classList.toggle('hidden', !isRemote || !state.cloudAuthenticated);
  els.cloudLoginCard.classList.toggle('hidden', !needLogin);
  els.pcOfflineCard.classList.toggle('hidden', !pcOffline);
  els.importBar.classList.toggle('hidden', needLogin || isPc);
  els.pcBrowser.classList.toggle('hidden', !(isPc && state.cloudAuthenticated && state.pcOnline));

  els.btnAlbum.textContent = isCloud ? '上传手机照片到云端' : '从手机相册选择图片';
  els.btnCamera.textContent = isCloud ? '拍传' : '拍照';
  els.lbDeleteLabel.textContent = isCloud ? '删除' : '移出';
  document.getElementById('lb-fav').classList.toggle('hidden', isPc);
  document.getElementById('lb-delete').classList.toggle('hidden', isPc);
  document.querySelector('.seg-control').classList.toggle('hidden', isPc);

  if (needLogin) {
    els.navStats.textContent = '未解锁';
    els.navRightBtn.classList.add('hidden');
    els.toolbar.classList.add('hidden');
    els.emptyState.classList.add('hidden');
    els.emptyFav.classList.add('hidden');
    els.gallery.innerHTML = '';
    return;
  }

  if (pcOffline) {
    els.navStats.textContent = '电脑当前离线';
    els.navRightBtn.textContent = '刷新';
    els.navRightBtn.className = 'nav-action accent';
    els.navRightBtn.classList.remove('hidden');
    els.pcOfflineDesc.textContent = state.pcLastSeenAt
      ? `上次在线：${formatDate(state.pcLastSeenAt)}。请在开机后的电脑上运行 pc-agent，上线后即可按原文件夹结构浏览照片。`
      : '请在开机后的本地电脑上运行 pc-agent 桥接程序，上线后即可按原文件夹结构浏览电脑里的全部照片。';
    els.toolbar.classList.add('hidden');
    els.emptyState.classList.add('hidden');
    els.emptyFav.classList.add('hidden');
    els.gallery.innerHTML = '';
    return;
  }

  if (isPc) {
    renderPcBrowser();
  }

  const photos = getActivePhotos();
  const total = photos.length;
  const favCount = photos.filter((p) => p.favorite).length;
  const totalSize = photos.reduce((s, p) => s + p.size, 0);

  if (isPc) {
    els.navStats.textContent = `${state.pcName} · 共 ${state.pcPhotos.length} 张 · ${Math.max(0, state.pcFolders.length - 1)} 文件夹`;
  } else {
    els.navStats.textContent = total > 0
      ? `${isCloud ? '云端' : '本地'} ${total} 张 · ${formatBytes(totalSize)}`
      : `${isCloud ? '云端' : '本地'} 0 张照片`;
  }

  if (isRemote) {
    els.navRightBtn.textContent = '刷新';
    els.navRightBtn.className = 'nav-action accent';
    els.navRightBtn.classList.remove('hidden');
  } else {
    els.navRightBtn.textContent = '清空';
    els.navRightBtn.className = 'nav-action';
    els.navRightBtn.classList.toggle('hidden', total === 0);
  }

  els.toolbar.classList.toggle('hidden', total === 0);
  els.countAll.textContent = String(total);
  els.countFav.textContent = String(favCount);
  els.btnSort.textContent = SORT_LABELS[state.sort];
  els.btnLayout.textContent = LAYOUT_LABELS[state.layout];

  const visible = getVisiblePhotos();
  const hasSubfolders = isPc && getPcDirectSubfolders().length > 0;

  if (isPc) {
    els.emptyTitle.textContent = hasSubfolders ? '' : '当前文件夹暂无图片';
    els.emptyDesc.textContent = '请点击上方子文件夹进入，或点击「仅本层」切换为「含子目录」查看全部图片。';
    els.emptyPrivacy.textContent = `只读连接自：${state.pcName} / ${state.pcRootName}`;
  } else if (isCloud) {
    els.emptyTitle.textContent = '云端相册还是空的';
    els.emptyDesc.textContent = '点击上方「上传手机照片到云端」，服务器会自动生成 WebP 缩略图，任何设备登录口令即可随时秒开。';
    els.emptyPrivacy.textContent = `已连接私人服务器：${state.cloudUrl}`;
  } else {
    els.emptyTitle.textContent = '还没有导入照片';
    els.emptyDesc.textContent = '点击上方「从手机相册选择图片」，可一次多选手机照片进行高速本地预览、双指缩放与幻灯片播放。';
    els.emptyPrivacy.textContent = '所有图片仅在你的手机浏览器本地读取，绝不上传至任何服务器。';
  }

  els.emptyState.classList.toggle('hidden', total > 0 || hasSubfolders);
  els.emptyFav.classList.toggle('hidden', !(!isPc && total > 0 && visible.length === 0));

  els.gallery.className = `gallery ${state.layout}`;
  els.gallery.innerHTML = '';

  visible.forEach((photo, idx) => {
    if (state.layout === 'list') {
      const item = document.createElement('div');
      item.className = 'photo-list-item';
      item.innerHTML = `
        <img class="photo-list-thumb" src="${photo.thumbUrl}" alt="" loading="lazy">
        <div class="photo-list-info">
          <div class="photo-list-name">${escapeHtml(photo.name)}</div>
          <div class="photo-list-sub">${escapeHtml(photo.dimText)} · ${photo.sizeText} · ${photo.format}</div>
          <div class="photo-list-sub">${photo.dateText}</div>
        </div>
        <div class="photo-list-star">${photo.favorite ? '★' : ''}</div>
      `;
      item.addEventListener('click', () => openLightbox(idx));
      els.gallery.appendChild(item);
      return;
    }

    const tile = document.createElement('div');
    tile.className = 'photo-tile';
    tile.innerHTML = `
      <img src="${photo.thumbUrl}" alt="" loading="lazy">
      ${photo.favorite ? '<div class="tile-fav">★</div>' : ''}
      ${state.layout === 'grid-2' ? `<div class="tile-meta"><span>${escapeHtml(photo.dimText)}</span><span>${photo.sizeText}</span></div>` : ''}
    `;
    tile.addEventListener('click', () => openLightbox(idx));
    els.gallery.appendChild(tile);
  });

  if (state.lightboxOpen) {
    if (visible.length === 0) {
      closeLightbox();
    } else {
      if (state.lightboxIndex >= visible.length) {
        state.lightboxIndex = visible.length - 1;
      }
      renderLightboxPhoto();
    }
  }
}

// ===================== 灯箱交互 =====================
function applyTransform(animate = false) {
  els.lbImg.style.transition = animate ? 'transform 0.2s ease' : 'none';
  els.lbImg.style.transform = `translate3d(${state.tx}px, ${state.ty}px, 0) scale(${state.scale}) rotate(${state.rotation}deg)`;
  if (state.scale > 1.02) {
    els.lbZoomPill.textContent = `${state.scale.toFixed(1)}×`;
    els.lbZoomPill.classList.remove('hidden');
  } else {
    els.lbZoomPill.classList.add('hidden');
  }
}

function resetTransform(animate = false) {
  state.scale = 1;
  state.tx = 0;
  state.ty = 0;
  state.rotation = 0;
  applyTransform(animate);
}

function openLightbox(index) {
  state.lightboxOpen = true;
  state.lightboxIndex = index;
  state.showInfo = false;
  els.lbInfoDrawer.classList.add('hidden');
  els.lightbox.classList.remove('hidden');
  els.lightbox.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  resetTransform(false);
  renderLightboxPhoto();
}

function closeLightbox() {
  stopSlideshow();
  state.lightboxOpen = false;
  els.lightbox.classList.add('hidden');
  els.lightbox.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

function renderLightboxPhoto() {
  const visible = getVisiblePhotos();
  const photo = visible[state.lightboxIndex];
  if (!photo) return;

  els.lbImg.src = photo.fullUrl;
  els.lbCounter.textContent = `${state.lightboxIndex + 1} / ${visible.length}`;
  els.lbFilename.textContent = photo.relPath || photo.name;

  els.lbFavIcon.textContent = photo.favorite ? '★' : '☆';
  els.lbFavIcon.style.color = photo.favorite ? '#facc15' : '#ffffff';
  els.lbFavLabel.textContent = photo.favorite ? '已收藏' : '收藏';

  els.infoName.textContent = photo.relPath || photo.name;
  els.infoDim.textContent = photo.dimText;
  els.infoSize.textContent = `${photo.sizeText} · ${photo.format}`;
  els.infoDate.textContent = photo.dateText;

  els.lbPrev.classList.toggle('hidden', visible.length <= 1);
  els.lbNext.classList.toggle('hidden', visible.length <= 1);
}

function stepPhoto(delta) {
  const visible = getVisiblePhotos();
  if (visible.length <= 1) return;
  state.lightboxIndex = (state.lightboxIndex + delta + visible.length) % visible.length;
  resetTransform(false);
  renderLightboxPhoto();
}

function startSlideshow() {
  const visible = getVisiblePhotos();
  if (visible.length <= 1) {
    showToast('至少需要 2 张照片才能播放幻灯片');
    return;
  }
  stopSlideshow();
  els.lbSlideshow.textContent = '暂停';
  state.slideshowTimer = setInterval(() => {
    stepPhoto(1);
  }, 3000);
}

function stopSlideshow() {
  if (state.slideshowTimer) {
    clearInterval(state.slideshowTimer);
    state.slideshowTimer = null;
  }
  if (els.lbSlideshow) els.lbSlideshow.textContent = '播放';
}

function setupLightboxGestures() {
  let mode = 'none';
  let startX = 0;
  let startY = 0;
  let startTx = 0;
  let startTy = 0;
  let startDist = 0;
  let startScale = 1;
  let lastTapTime = 0;
  let moved = false;

  const getDistance = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

  els.lbStage.addEventListener('touchstart', (e) => {
    if (e.target.closest('button')) return;
    stopSlideshow();
    moved = false;

    if (e.touches.length === 2) {
      mode = 'pinch';
      startDist = getDistance(e.touches[0], e.touches[1]);
      startScale = state.scale;
    } else if (e.touches.length === 1) {
      mode = 'drag';
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startTx = state.tx;
      startTy = state.ty;
    }
  }, { passive: true });

  els.lbStage.addEventListener('touchmove', (e) => {
    if (mode === 'pinch' && e.touches.length === 2) {
      e.preventDefault();
      moved = true;
      const dist = getDistance(e.touches[0], e.touches[1]);
      state.scale = Math.min(5, Math.max(1, startScale * (dist / (startDist || 1))));
      if (state.scale <= 1.01) {
        state.tx = 0;
        state.ty = 0;
      }
      applyTransform(false);
    } else if (mode === 'drag' && e.touches.length === 1) {
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;

      if (state.scale > 1.02) {
        e.preventDefault();
        state.tx = startTx + dx;
        state.ty = startTy + dy;
        applyTransform(false);
      } else if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        e.preventDefault();
        state.tx = dx * 0.45;
        applyTransform(false);
      }
    }
  }, { passive: false });

  els.lbStage.addEventListener('touchend', (e) => {
    if (e.target.closest('button')) return;

    if (mode === 'drag' && state.scale <= 1.02) {
      if (Math.abs(state.tx) > 55) {
        const dir = state.tx < 0 ? 1 : -1;
        state.tx = 0;
        stepPhoto(dir);
      } else {
        state.tx = 0;
        applyTransform(true);
      }
    }

    if (!moved && e.touches.length === 0) {
      const now = Date.now();
      if (now - lastTapTime < 280) {
        if (state.scale > 1.1) {
          state.scale = 1;
          state.tx = 0;
          state.ty = 0;
        } else {
          state.scale = 2.4;
        }
        applyTransform(true);
        lastTapTime = 0;
      } else {
        lastTapTime = now;
      }
    }

    if (e.touches.length === 0) {
      mode = 'none';
    }
  });

  els.lbStage.addEventListener('wheel', (e) => {
    if (!state.lightboxOpen) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    state.scale = Math.min(5, Math.max(1, state.scale * factor));
    if (state.scale <= 1.02) {
      state.scale = 1;
      state.tx = 0;
      state.ty = 0;
    }
    applyTransform(false);
  }, { passive: false });
}

async function init() {
  syncTheme();

  els.navStats = document.getElementById('nav-stats');
  els.navRightBtn = document.getElementById('nav-right-btn');
  els.btnCloudSettings = document.getElementById('btn-cloud-settings');
  els.importBar = document.getElementById('import-bar');
  els.btnAlbum = document.getElementById('btn-album');
  els.btnCamera = document.getElementById('btn-camera');
  els.btnFolder = document.getElementById('btn-folder');
  els.inputAlbum = document.getElementById('input-album');
  els.inputCamera = document.getElementById('input-camera');
  els.inputFolder = document.getElementById('input-folder');
  els.uploadProgress = document.getElementById('upload-progress');
  els.uploadStatusText = document.getElementById('upload-status-text');
  els.uploadPct = document.getElementById('upload-pct');
  els.uploadBar = document.getElementById('upload-bar');
  els.cloudLoginCard = document.getElementById('cloud-login-card');
  els.cloudLoginForm = document.getElementById('cloud-login-form');
  els.cloudUrlInput = document.getElementById('cloud-url-input');
  els.cloudPassInput = document.getElementById('cloud-pass-input');
  els.cloudLoginError = document.getElementById('cloud-login-error');
  els.btnCloudConnect = document.getElementById('btn-cloud-connect');
  els.pcOfflineCard = document.getElementById('pc-offline-card');
  els.pcOfflineDesc = document.getElementById('pc-offline-desc');
  els.pcBrowser = document.getElementById('pc-browser');
  els.pcBtnUp = document.getElementById('pc-btn-up');
  els.pcBreadcrumb = document.getElementById('pc-breadcrumb');
  els.pcBtnRecursive = document.getElementById('pc-btn-recursive');
  els.pcFoldersGrid = document.getElementById('pc-folders-grid');
  els.toolbar = document.getElementById('toolbar');
  els.countAll = document.getElementById('count-all');
  els.countFav = document.getElementById('count-fav');
  els.btnSort = document.getElementById('btn-sort');
  els.btnLayout = document.getElementById('btn-layout');
  els.emptyState = document.getElementById('empty-state');
  els.emptyTitle = document.getElementById('empty-title');
  els.emptyDesc = document.getElementById('empty-desc');
  els.emptyPrivacy = document.getElementById('empty-privacy');
  els.emptyFav = document.getElementById('empty-fav');
  els.gallery = document.getElementById('gallery');
  els.lightbox = document.getElementById('lightbox');
  els.lbStage = document.getElementById('lb-stage');
  els.lbImg = document.getElementById('lb-img');
  els.lbCounter = document.getElementById('lb-counter');
  els.lbFilename = document.getElementById('lb-filename');
  els.lbPrev = document.getElementById('lb-prev');
  els.lbNext = document.getElementById('lb-next');
  els.lbZoomPill = document.getElementById('lb-zoom-pill');
  els.lbSlideshow = document.getElementById('lb-slideshow');
  els.lbInfoDrawer = document.getElementById('lb-info-drawer');
  els.lbFavIcon = document.getElementById('lb-fav-icon');
  els.lbFavLabel = document.getElementById('lb-fav-label');
  els.lbDeleteLabel = document.getElementById('lb-delete-label');
  els.infoName = document.getElementById('info-name');
  els.infoDim = document.getElementById('info-dim');
  els.infoSize = document.getElementById('info-size');
  els.infoDate = document.getElementById('info-date');
  els.toast = document.getElementById('toast');

  state.cloudUrl = localStorage.getItem(STORAGE_CLOUD_URL) || '';
  state.cloudToken = localStorage.getItem(STORAGE_CLOUD_TOKEN) || '';

  const urlParams = new URLSearchParams(window.location.search);
  const requestedMode = urlParams.get('mode');
  const sameOriginHasApi = await detectSameOriginBackend();
  if (sameOriginHasApi) {
    if (!state.cloudUrl) state.cloudUrl = window.location.origin;
    els.cloudUrlInput.value = state.cloudUrl;
    if (requestedMode === 'local' || requestedMode === 'cloud' || requestedMode === 'pc') {
      state.source = requestedMode;
    } else {
      state.source = 'cloud';
    }
    if (state.cloudToken) {
      if (state.source === 'pc') await fetchPcIndex(false, true);
      else await fetchCloudList(true);
    }
  } else {
    els.cloudUrlInput.value = state.cloudUrl || 'https://photo.dihong.wang';
    if (requestedMode === 'cloud' || requestedMode === 'pc') state.source = requestedMode;
  }

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.source = btn.dataset.source;
      closeLightbox();
      renderAll();
      if (state.source === 'cloud' && state.cloudToken) {
        fetchCloudList(false);
      } else if (state.source === 'pc' && state.cloudToken) {
        fetchPcIndex(false, false);
      }
    });
  });

  document.getElementById('btn-pc-retry').addEventListener('click', () => {
    fetchPcIndex(true, false);
  });

  els.pcBtnUp.addEventListener('click', () => {
    if (!state.pcCurrentFolder) return;
    const parts = state.pcCurrentFolder.split('/');
    parts.pop();
    state.pcCurrentFolder = parts.join('/');
    renderAll();
  });

  els.pcBtnRecursive.addEventListener('click', () => {
    state.pcIncludeSubfolders = !state.pcIncludeSubfolders;
    renderAll();
  });

  els.btnCloudSettings.addEventListener('click', () => {
    if (!window.confirm('退出当前远程登录并重新配置服务器地址/口令？')) return;
    state.cloudAuthenticated = false;
    state.cloudToken = '';
    state.cloudPhotos = [];
    state.pcPhotos = [];
    state.pcFolders = [];
    localStorage.removeItem(STORAGE_CLOUD_TOKEN);
    els.cloudUrlInput.value = state.cloudUrl || window.location.origin;
    renderAll();
  });

  els.cloudLoginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    loginCloud(els.cloudUrlInput.value, els.cloudPassInput.value);
  });

  els.btnAlbum.addEventListener('click', () => els.inputAlbum.click());
  els.btnCamera.addEventListener('click', () => els.inputCamera.click());
  els.btnFolder.addEventListener('click', () => els.inputFolder.click());

  [els.inputAlbum, els.inputCamera, els.inputFolder].forEach((input) => {
    input.addEventListener('change', (e) => {
      if (state.source === 'cloud') {
        uploadCloudFiles(e.target.files);
      } else if (state.source === 'local') {
        importLocalFiles(e.target.files);
      }
      e.target.value = '';
    });
  });

  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      if (state.source === 'cloud' && state.cloudAuthenticated) {
        uploadCloudFiles(e.dataTransfer.files);
      } else if (state.source === 'local') {
        importLocalFiles(e.dataTransfer.files);
      }
    }
  });

  els.navRightBtn.addEventListener('click', () => {
    if (state.source === 'cloud') {
      fetchCloudList(false);
      showToast('正在刷新云端列表...');
      return;
    }
    if (state.source === 'pc') {
      fetchPcIndex(true, false);
      showToast('正在重新扫描电脑目录...');
      return;
    }
    if (!window.confirm('确定清空当前浏览器中的本地图片列表？（不会删除手机原图）')) return;
    state.localPhotos.forEach((p) => URL.revokeObjectURL(p.fullUrl));
    state.localPhotos = [];
    closeLightbox();
    renderAll();
    showToast('已清空本地列表');
  });

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter;
      document.querySelectorAll('.seg-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.filter === state.filter)
      );
      renderAll();
    });
  });

  els.btnSort.addEventListener('click', () => {
    state.sort = SORTS[(SORTS.indexOf(state.sort) + 1) % SORTS.length];
    renderAll();
  });

  els.btnLayout.addEventListener('click', () => {
    state.layout = LAYOUTS[(LAYOUTS.indexOf(state.layout) + 1) % LAYOUTS.length];
    renderAll();
  });

  document.getElementById('lb-close').addEventListener('click', closeLightbox);
  els.lbPrev.addEventListener('click', () => { stopSlideshow(); stepPhoto(-1); });
  els.lbNext.addEventListener('click', () => { stopSlideshow(); stepPhoto(1); });

  els.lbSlideshow.addEventListener('click', () => {
    if (state.slideshowTimer) stopSlideshow();
    else startSlideshow();
  });

  document.getElementById('lb-fav').addEventListener('click', async () => {
    if (state.source === 'pc') return;
    const visible = getVisiblePhotos();
    const current = visible[state.lightboxIndex];
    if (!current) return;

    if (state.source === 'cloud') {
      try {
        const res = await fetch(`${normalizeUrl(state.cloudUrl)}/api/album/favorite/${encodeURIComponent(current.id)}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${state.cloudToken}` }
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        current.favorite = Boolean(data.favorite);
        renderAll();
      } catch {
        showToast('同步收藏状态失败');
      }
      return;
    }

    current.favorite = !current.favorite;
    renderAll();
  });

  document.getElementById('lb-rotate').addEventListener('click', () => {
    state.rotation = (state.rotation + 90) % 360;
    applyTransform(true);
  });

  document.getElementById('lb-reset-zoom').addEventListener('click', () => {
    resetTransform(true);
  });

  document.getElementById('lb-info').addEventListener('click', () => {
    state.showInfo = !state.showInfo;
    els.lbInfoDrawer.classList.toggle('hidden', !state.showInfo);
  });

  document.getElementById('lb-delete').addEventListener('click', async () => {
    if (state.source === 'pc') return;
    const visible = getVisiblePhotos();
    const current = visible[state.lightboxIndex];
    if (!current) return;

    if (state.source === 'cloud') {
      if (!window.confirm('确定从云服务器永久删除这张照片？')) return;
      try {
        const res = await fetch(`${normalizeUrl(state.cloudUrl)}/api/album/${encodeURIComponent(current.id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${state.cloudToken}` }
        });
        if (!res.ok) throw new Error();
        state.cloudPhotos = state.cloudPhotos.filter((p) => p.id !== current.id);
        renderAll();
        showToast('已从云端删除');
      } catch {
        showToast('删除失败');
      }
      return;
    }

    URL.revokeObjectURL(current.fullUrl);
    state.localPhotos = state.localPhotos.filter((p) => p.id !== current.id);
    renderAll();
    showToast('已从本地列表移出');
  });

  window.addEventListener('keydown', (e) => {
    if (!state.lightboxOpen) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') { stopSlideshow(); stepPhoto(-1); }
    else if (e.key === 'ArrowRight') { stopSlideshow(); stepPhoto(1); }
  });

  window.addEventListener('beforeunload', () => {
    state.localPhotos.forEach((p) => URL.revokeObjectURL(p.fullUrl));
  });

  setupLightboxGestures();
  renderAll();
}

document.addEventListener('DOMContentLoaded', init);
