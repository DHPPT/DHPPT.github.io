const LAYOUTS = ['grid-3', 'grid-2', 'list'];
const LAYOUT_LABELS = { 'grid-3': '三列', 'grid-2': '大图', list: '列表' };
const SORTS = ['newest', 'size', 'name'];
const SORT_LABELS = { newest: '最新', size: '体积↓', name: '名称' };

const state = {
  photos: [],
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
  }, 1900);
}

function syncTheme() {
  const saved = localStorage.getItem('private_store_theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved || (prefersDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#000000' : '#f2f2f7');
}

function getVisiblePhotos() {
  let list = state.filter === 'favorite'
    ? state.photos.filter((p) => p.favorite)
    : state.photos.slice();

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

async function importFileList(fileList) {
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
        name: file.name || `照片_${state.photos.length + idx + 1}`,
        size: file.size || 0,
        sizeText: formatBytes(file.size || 0),
        format: String(ext).toUpperCase(),
        width: dims.width,
        height: dims.height,
        dimText: dims.width && dims.height ? `${dims.width} × ${dims.height}` : '未知尺寸',
        lastModified: file.lastModified || now,
        dateText: formatDate(file.lastModified || now),
        addedAt: now + idx,
        url,
        favorite: false
      };
    })
  );

  state.photos = [...created, ...state.photos];
  renderAll();
  showToast(`已导入 ${created.length} 张图片`);
}

function renderAll() {
  const total = state.photos.length;
  const favCount = state.photos.filter((p) => p.favorite).length;
  const totalSize = state.photos.reduce((s, p) => s + p.size, 0);

  els.navStats.textContent = total > 0
    ? `${total} 张照片 · ${formatBytes(totalSize)}`
    : '0 张照片';

  els.clearBtn.classList.toggle('hidden', total === 0);
  els.toolbar.classList.toggle('hidden', total === 0);
  els.countAll.textContent = String(total);
  els.countFav.textContent = String(favCount);
  els.btnSort.textContent = SORT_LABELS[state.sort];
  els.btnLayout.textContent = LAYOUT_LABELS[state.layout];

  const visible = getVisiblePhotos();
  els.emptyState.classList.toggle('hidden', total > 0);
  els.emptyFav.classList.toggle('hidden', !(total > 0 && visible.length === 0));

  els.gallery.className = `gallery ${state.layout}`;
  els.gallery.innerHTML = '';

  visible.forEach((photo, idx) => {
    if (state.layout === 'list') {
      const item = document.createElement('div');
      item.className = 'photo-list-item';
      item.innerHTML = `
        <img class="photo-list-thumb" src="${photo.url}" alt="" loading="lazy">
        <div class="photo-list-info">
          <div class="photo-list-name">${escapeHtml(photo.name)}</div>
          <div class="photo-list-sub">${photo.dimText} · ${photo.sizeText} · ${photo.format}</div>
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
      <img src="${photo.url}" alt="" loading="lazy">
      ${photo.favorite ? '<div class="tile-fav">★</div>' : ''}
      ${state.layout === 'grid-2' ? `<div class="tile-meta"><span>${photo.dimText}</span><span>${photo.sizeText}</span></div>` : ''}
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

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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

  els.lbImg.src = photo.url;
  els.lbCounter.textContent = `${state.lightboxIndex + 1} / ${visible.length}`;
  els.lbFilename.textContent = photo.name;

  els.lbFavIcon.textContent = photo.favorite ? '★' : '☆';
  els.lbFavIcon.style.color = photo.favorite ? '#facc15' : '#ffffff';
  els.lbFavLabel.textContent = photo.favorite ? '已收藏' : '收藏';

  els.infoName.textContent = photo.name;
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
  let mode = 'none'; // 'drag' | 'pinch'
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
      const nextScale = Math.min(5, Math.max(1, startScale * (dist / (startDist || 1))));
      state.scale = nextScale;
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

    // 双击缩放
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

  // 桌面端滚轮缩放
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

function init() {
  syncTheme();

  els.navStats = document.getElementById('nav-stats');
  els.clearBtn = document.getElementById('clear-btn');
  els.inputAlbum = document.getElementById('input-album');
  els.inputCamera = document.getElementById('input-camera');
  els.inputFolder = document.getElementById('input-folder');
  els.toolbar = document.getElementById('toolbar');
  els.countAll = document.getElementById('count-all');
  els.countFav = document.getElementById('count-fav');
  els.btnSort = document.getElementById('btn-sort');
  els.btnLayout = document.getElementById('btn-layout');
  els.emptyState = document.getElementById('empty-state');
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
  els.infoName = document.getElementById('info-name');
  els.infoDim = document.getElementById('info-dim');
  els.infoSize = document.getElementById('info-size');
  els.infoDate = document.getElementById('info-date');
  els.toast = document.getElementById('toast');

  document.getElementById('btn-album').addEventListener('click', () => els.inputAlbum.click());
  document.getElementById('btn-camera').addEventListener('click', () => els.inputCamera.click());
  document.getElementById('btn-folder').addEventListener('click', () => els.inputFolder.click());

  [els.inputAlbum, els.inputCamera, els.inputFolder].forEach((input) => {
    input.addEventListener('change', (e) => {
      importFileList(e.target.files);
      e.target.value = '';
    });
  });

  // 桌面端拖拽图片导入
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      importFileList(e.dataTransfer.files);
    }
  });

  els.clearBtn.addEventListener('click', () => {
    if (!window.confirm('确定清空当前浏览器中的图片列表？（不会删除手机原图）')) return;
    state.photos.forEach((p) => URL.revokeObjectURL(p.url));
    state.photos = [];
    closeLightbox();
    renderAll();
    showToast('已清空列表');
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

  document.getElementById('lb-fav').addEventListener('click', () => {
    const visible = getVisiblePhotos();
    const current = visible[state.lightboxIndex];
    if (!current) return;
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

  document.getElementById('lb-delete').addEventListener('click', () => {
    const visible = getVisiblePhotos();
    const current = visible[state.lightboxIndex];
    if (!current) return;
    URL.revokeObjectURL(current.url);
    state.photos = state.photos.filter((p) => p.id !== current.id);
    renderAll();
    showToast('已从列表移出');
  });

  window.addEventListener('keydown', (e) => {
    if (!state.lightboxOpen) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') { stopSlideshow(); stepPhoto(-1); }
    else if (e.key === 'ArrowRight') { stopSlideshow(); stepPhoto(1); }
  });

  window.addEventListener('beforeunload', () => {
    state.photos.forEach((p) => URL.revokeObjectURL(p.url));
  });

  setupLightboxGestures();
  renderAll();
}

document.addEventListener('DOMContentLoaded', init);
