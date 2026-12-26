const SAVED_KEY = 'dihong_opensource_saved_v1';
const LANG_MODE_KEY = 'dihong_opensource_lang_mode_v1';

const SOURCE_CONFIG = {
  hellogithub: {
    siteUrl: 'https://hellogithub.com',
    subs: [
      { id: 'featured', label: '精选推荐' },
      { id: 'all', label: '最新收录' }
    ]
  },
  opengithubs: {
    siteUrl: 'https://open.itc.cn',
    subs: [
      { id: 'daily', label: 'GitHub 日榜' },
      { id: 'monthly', label: 'GitHub 月榜' }
    ]
  },
  discoverhub: {
    siteUrl: 'https://discoverhub.cn/trend/github/rank',
    subs: [
      { id: 'weekly', label: '每周精选周刊' },
      { id: 'open', label: '社区热门精选' }
    ]
  },
  trending: {
    siteUrl: 'https://github.com/trending',
    subs: [
      { id: 'daily', label: '今日热榜' },
      { id: 'weekly', label: '本周热榜' },
      { id: 'monthly', label: '本月热榜' }
    ]
  }
};

const state = {
  source: 'hellogithub',
  sub: 'featured',
  page: 1,
  hasMore: false,
  loading: false,
  items: [],
  keyword: '',
  langMode: 'zh', // 'zh' | 'bilingual'
  savedMap: {}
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
  showToast._t = setTimeout(() => els.toast.classList.add('hidden'), 1800);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function loadSaved() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SAVED_KEY) || '{}');
    if (parsed && typeof parsed === 'object') state.savedMap = parsed;
  } catch {
    state.savedMap = {};
  }
  updateSavedCount();
}

function saveToStorage() {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(state.savedMap));
  } catch {}
  updateSavedCount();
}

function updateSavedCount() {
  els.savedCount.textContent = String(Object.keys(state.savedMap).length);
}

function renderSubPills() {
  if (state.source === 'saved') {
    els.subPills.innerHTML = '<span class="sub-pill active">我收藏的开源项目</span>';
    els.origSiteLink.classList.add('hidden');
    return;
  }

  const cfg = SOURCE_CONFIG[state.source];
  els.origSiteLink.classList.remove('hidden');
  els.origSiteLink.href = cfg.siteUrl;
  els.subPills.innerHTML = '';

  cfg.subs.forEach((s) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sub-pill ${s.id === state.sub ? 'active' : ''}`;
    btn.textContent = s.label;
    btn.addEventListener('click', () => {
      if (state.sub === s.id) return;
      state.sub = s.id;
      renderSubPills();
      fetchFeed(1, false, false);
    });
    els.subPills.appendChild(btn);
  });
}

function renderList() {
  const rawList = state.source === 'saved'
    ? Object.values(state.savedMap).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))
    : state.items;

  const q = state.keyword.trim().toLowerCase();
  const list = !q
    ? rawList
    : rawList.filter((it) => {
        const hay = `${it.fullName} ${it.title} ${it.summary} ${it.summaryZh || ''} ${it.lang} ${it.sourceLabel}`.toLowerCase();
        return hay.includes(q);
      });

  els.loadMoreWrap.classList.toggle('hidden', state.source === 'saved' || !state.hasMore || Boolean(q));

  if (list.length === 0) {
    els.repoList.innerHTML = state.source === 'saved'
      ? '<div class="state-box">还没有收藏任何开源项目<br>在各个榜单卡片右上角点 ☆ 即可收藏备选。</div>'
      : '<div class="state-box">暂无匹配的开源项目</div>';
    return;
  }

  els.repoList.innerHTML = '';
  list.forEach((item, idx) => {
    const isSaved = Boolean(state.savedMap[item.fullName]);
    const showDistinctTitle = item.title && item.title !== item.fullName;
    const primarySummary = item.summaryZh || item.summary || '';
    const showOrigEn = state.langMode === 'bilingual' && item.autoTranslated && item.summary && item.summary !== primarySummary;
    const card = document.createElement('article');
    card.className = 'repo-card';

    card.innerHTML = `
      <div class="repo-top">
        <div class="repo-head-left">
          <div class="repo-rank-row">
            <span class="rank-badge ${(item.rank || idx + 1) <= 3 ? 'top3' : ''}">#${item.rank || idx + 1}</span>
            <a class="repo-fullname" href="${escapeHtml(item.repoUrl)}" target="_blank" rel="noopener">${escapeHtml(item.fullName)}</a>
          </div>
          ${showDistinctTitle ? `<h3 class="repo-title">${escapeHtml(item.title)}</h3>` : ''}
        </div>
        <button class="fav-btn ${isSaved ? 'saved' : ''}" type="button" aria-label="收藏">${isSaved ? '★' : '☆'}</button>
      </div>
      ${primarySummary ? `<p class="repo-summary">${item.autoTranslated ? '<span class="tr-badge">译</span>' : ''}${escapeHtml(primarySummary)}</p>` : ''}
      ${showOrigEn ? `<p class="repo-summary-orig">${escapeHtml(item.summary)}</p>` : ''}
      <div class="repo-footer">
        <div class="repo-meta">
          ${item.lang ? `<span class="lang-chip"><span class="lang-dot" style="background:${escapeHtml(item.langColor || '#3b82f6')}"></span>${escapeHtml(item.lang)}</span>` : ''}
          ${item.stars ? `<span>${escapeHtml(item.stars)}</span>` : ''}
          ${item.delta ? `<span class="delta-chip">${escapeHtml(item.delta)}</span>` : ''}
        </div>
        <div class="repo-actions">
          ${item.detailUrl && item.detailUrl !== item.repoUrl ? `<a class="act-link" href="${escapeHtml(item.detailUrl)}" target="_blank" rel="noopener">详情</a>` : ''}
          <a class="act-link primary" href="${escapeHtml(item.repoUrl)}" target="_blank" rel="noopener">GitHub ↗</a>
        </div>
      </div>
    `;

    card.querySelector('.fav-btn').addEventListener('click', () => {
      if (state.savedMap[item.fullName]) {
        delete state.savedMap[item.fullName];
        showToast('已取消收藏');
      } else {
        state.savedMap[item.fullName] = { ...item, savedAt: Date.now() };
        showToast('已加入收藏夹');
      }
      saveToStorage();
      renderList();
    });

    els.repoList.appendChild(card);
  });
}

async function fetchFeed(page = 1, append = false, forceRefresh = false) {
  if (state.source === 'saved') {
    els.navSub.textContent = `已收藏 ${Object.keys(state.savedMap).length} 个项目`;
    renderList();
    return;
  }
  if (state.loading) return;
  state.loading = true;

  if (!append) {
    els.repoList.innerHTML = '<div class="state-box">正在从源站拉取最新开源榜单...</div>';
    els.loadMoreWrap.classList.add('hidden');
  } else {
    els.btnLoadMore.disabled = true;
    els.btnLoadMore.textContent = '正在加载...';
  }

  try {
    const qs = new URLSearchParams({
      source: state.source,
      sub: state.sub,
      page: String(page)
    });
    if (forceRefresh) qs.set('refresh', '1');

    const res = await fetch(`/api/opensource/feed?${qs}`);
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);

    state.page = data.page || page;
    state.hasMore = Boolean(data.hasMore);
    const incoming = Array.isArray(data.items) ? data.items : [];
    state.items = append ? state.items.concat(incoming) : incoming;

    if (data.siteUrl) els.origSiteLink.href = data.siteUrl;
    els.navSub.textContent = `${data.issueTitle || state.source} · ${state.items.length} 个项目${data.fromCache ? '（高速缓存）' : ''}`;
    renderList();
  } catch (err) {
    if (!append) {
      els.repoList.innerHTML = `<div class="state-box">拉取失败：${escapeHtml(err.message || '网络波动')}<br>可点击右上角「刷新」重试，或直接点底部原站链接访问。</div>`;
    } else {
      showToast('加载下一页失败');
    }
  } finally {
    state.loading = false;
    els.btnLoadMore.disabled = false;
    els.btnLoadMore.textContent = '加载下一页项目';
  }
}

function init() {
  syncTheme();
  els.navSub = document.getElementById('nav-sub');
  els.savedCount = document.getElementById('saved-count');
  els.subPills = document.getElementById('sub-pills');
  els.btnLangMode = document.getElementById('btn-lang-mode');
  els.origSiteLink = document.getElementById('orig-site-link');
  els.filterInput = document.getElementById('filter-input');
  els.filterClear = document.getElementById('filter-clear');
  els.repoList = document.getElementById('repo-list');
  els.loadMoreWrap = document.getElementById('load-more-wrap');
  els.btnLoadMore = document.getElementById('btn-load-more');
  els.toast = document.getElementById('toast');

  const savedLang = localStorage.getItem(LANG_MODE_KEY);
  state.langMode = savedLang === 'bilingual' ? 'bilingual' : 'zh';
  const syncLangBtn = () => {
    els.btnLangMode.textContent = state.langMode === 'bilingual' ? '双语' : '中文';
    els.btnLangMode.classList.toggle('bilingual', state.langMode === 'bilingual');
  };
  syncLangBtn();
  els.btnLangMode.addEventListener('click', () => {
    state.langMode = state.langMode === 'bilingual' ? 'zh' : 'bilingual';
    localStorage.setItem(LANG_MODE_KEY, state.langMode);
    syncLangBtn();
    showToast(state.langMode === 'bilingual' ? '已切换：中英双语对照' : '已切换：优先显示中文');
    renderList();
  });

  loadSaved();

  document.querySelectorAll('.src-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.source;
      if (state.source === next) return;
      state.source = next;
      state.page = 1;
      state.items = [];
      document.querySelectorAll('.src-tab').forEach((b) =>
        b.classList.toggle('active', b.dataset.source === state.source)
      );
      if (next !== 'saved') {
        state.sub = SOURCE_CONFIG[next].subs[0].id;
      }
      renderSubPills();
      fetchFeed(1, false, false);
    });
  });

  document.getElementById('btn-refresh').addEventListener('click', () => {
    if (state.source === 'saved') {
      renderList();
      return;
    }
    fetchFeed(1, false, true);
    showToast('正在强制刷新最新榜单...');
  });

  els.btnLoadMore.addEventListener('click', () => {
    fetchFeed(state.page + 1, true, false);
  });

  els.filterInput.addEventListener('input', () => {
    state.keyword = els.filterInput.value;
    els.filterClear.classList.toggle('hidden', state.keyword.length === 0);
    renderList();
  });

  els.filterClear.addEventListener('click', () => {
    state.keyword = '';
    els.filterInput.value = '';
    els.filterClear.classList.add('hidden');
    renderList();
  });

  renderSubPills();
  fetchFeed(1, false, false);
}

document.addEventListener('DOMContentLoaded', init);
