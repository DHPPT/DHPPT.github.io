const STORAGE_CLOUD_URL = 'dihong_album_cloud_url';
const STORAGE_CLOUD_TOKEN = 'dihong_album_cloud_token';

const state = {
  apiBase: '',
  token: '',
  panel: 'ips',
  summary: null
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
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ts, withSeconds = false) {
  if (!ts) return '-';
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  const base = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return withSeconds ? `${base}:${pad(d.getSeconds())}` : base;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

function renderSummary(s) {
  state.summary = s;
  els.kpiTodayPv.textContent = String(s.today.pv);
  els.kpiTodayIp.textContent = `独立 IP ${s.today.uniqueIps}`;
  els.kpiTodayUv.textContent = String(s.today.uniqueVisitors);
  els.kpiAllUv.textContent = `累计访客 ${s.allTime.uniqueVisitors}`;
  els.kpiAllIp.textContent = String(s.allTime.uniqueIps);
  els.kpiStorage.textContent = `记录占用 ${formatBytes(s.storageBytes)}`;
  els.kpiAllPv.textContent = String(s.allTime.pv);
  els.kpiBlocked.textContent = `忽略 404 扫描 ${s.allTime.blocked404}`;
  els.navSub.textContent = `今日 ${s.today.pv} 次 · 累计 ${s.allTime.uniqueIps} IP`;

  // 口令已认证 IP 安全审计卡片
  const authList = s.authorizedIps || [];
  const failedLogins = s.allTime.failedLogins || 0;
  els.authIpNote.textContent = `${authList.length} 个 IP · 错误口令 ${failedLogins} 次`;
  if (authList.length === 0) {
    els.authIpsList.innerHTML = '<div class="empty-tip">暂无已认证 IP 记录</div>';
  } else {
    els.authIpsList.innerHTML = authList.map((item) => {
      const geo = item.geo || {};
      const isMe = item.ip === s.yourIp;
      const geoText = [geo.location, geo.isp].filter(Boolean).join(' · ');
      const tagHtml = isMe
        ? '<span class="dev-tag me">我</span>'
        : geo.tag
          ? `<span class="dev-tag ${geo.isCloud || geo.tag === '阿里云' ? 'bot' : ''}">${escapeHtml(geo.tag)}</span>`
          : '';
      return `
      <div class="rec-row">
        <div class="rec-left">
          <div class="rec-main">
            <span class="rec-ip">${escapeHtml(item.ip)}</span>
            <span class="dev-tag ${item.isBot ? 'bot' : ''}">${escapeHtml(item.device)}</span>
            ${tagHtml}
          </div>
          ${geoText ? `<div class="rec-geo">📍 ${escapeHtml(geoText)}</div>` : ''}
          <div class="rec-sub">口令登录 ${item.loginCount} 次 · 私密访问 ${item.accessCount} 次 · 最近：${escapeHtml(item.lastApp)}</div>
        </div>
        <div class="rec-right">
          <div class="rec-count">${item.loginCount > 0 ? '已输口令' : '有效令牌'}</div>
          <div class="rec-time">最近 ${formatTime(item.lastAuth)}</div>
        </div>
      </div>
    `;
    }).join('');
  }

  // 7 天柱状图
  const maxPv = Math.max(1, ...s.last7Days.map((d) => d.pv));
  els.chart7d.innerHTML = s.last7Days.map((d) => {
    const pct = Math.max(4, Math.round((d.pv / maxPv) * 100));
    return `
      <div class="bar-col">
        <span class="bar-num">${d.pv}</span>
        <div class="bar-track">
          <div class="bar-fill" style="height:${d.pv > 0 ? pct : 0}%"></div>
        </div>
        <span class="bar-label">${escapeHtml(d.label)}</span>
      </div>
    `;
  }).join('');

  // 热门应用
  if (!s.topPages || s.topPages.length === 0) {
    els.topPages.innerHTML = '<div class="empty-tip">暂无页面访问记录</div>';
  } else {
    const maxPage = Math.max(1, s.topPages[0].count);
    els.topPages.innerHTML = s.topPages.map((p) => {
      const pct = Math.max(6, Math.round((p.count / maxPage) * 100));
      return `
        <div class="page-row">
          <div class="page-row-top">
            <span class="page-row-name">${escapeHtml(p.label)}</span>
            <span class="page-row-count">${p.count} 次</span>
          </div>
          <div class="page-bar-bg">
            <div class="page-bar-fill" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  // 本机 IP 状态
  const myIgnored = (s.ignoredIps || []).includes(s.yourIp);
  els.yourIpChip.textContent = `当前 ${s.yourIp}`;
  els.btnIgnoreMe.textContent = myIgnored ? '已排除本机 IP（点击恢复）' : '排除我当前 IP';
  els.btnIgnoreMe.classList.toggle('active', myIgnored);

  // IP 榜单
  if (!s.topIps || s.topIps.length === 0) {
    els.panelIps.innerHTML = '<div class="empty-tip">暂无 IP 访问记录</div>';
  } else {
    els.panelIps.innerHTML = s.topIps.map((item) => {
      const geo = item.geo || {};
      const isMe = item.ip === s.yourIp;
      const geoText = [geo.location, geo.isp].filter(Boolean).join(' · ');
      const tagHtml = isMe
        ? '<span class="dev-tag me">我</span>'
        : geo.tag
          ? `<span class="dev-tag ${geo.isCloud || geo.tag === '阿里云' ? 'bot' : ''}">${escapeHtml(geo.tag)}</span>`
          : '';
      return `
      <div class="rec-row">
        <div class="rec-left">
          <div class="rec-main">
            <span class="rec-ip">${escapeHtml(item.ip)}</span>
            <span class="dev-tag ${item.isBot ? 'bot' : ''}">${escapeHtml(item.device)}</span>
            ${tagHtml}
          </div>
          ${geoText ? `<div class="rec-geo">📍 ${escapeHtml(geoText)}</div>` : ''}
          <div class="rec-sub">常看：${escapeHtml(item.topPage)} · 首访 ${formatTime(item.firstSeen)}</div>
        </div>
        <div class="rec-right">
          <div class="rec-count">${item.count} 次</div>
          <div class="rec-time">最近 ${formatTime(item.lastSeen)}</div>
        </div>
      </div>
    `;
    }).join('');
  }

  // 最近访问时间轴
  if (!s.recent || s.recent.length === 0) {
    els.panelRecent.innerHTML = '<div class="empty-tip">暂无最近访问明细</div>';
  } else {
    els.panelRecent.innerHTML = s.recent.map((r) => {
      const geo = r.geo || {};
      const isMe = r.ip === s.yourIp;
      const loc = geo.location || '';
      const tagHtml = isMe
        ? '<span class="dev-tag me">我</span>'
        : geo.tag
          ? `<span class="dev-tag ${geo.isCloud || geo.tag === '阿里云' ? 'bot' : ''}">${escapeHtml(geo.tag)}</span>`
          : '';
      return `
      <div class="rec-row">
        <div class="rec-left">
          <div class="rec-main">
            <span class="rec-ip">${escapeHtml(r.ip)}</span>
            <span class="dev-tag ${r.isBot ? 'bot' : ''}">${escapeHtml(r.device)}</span>
            ${tagHtml}
          </div>
          <div class="rec-sub">${escapeHtml(r.pageLabel || r.page)}${loc ? ` · ${escapeHtml(loc)}` : ''}</div>
        </div>
        <div class="rec-right">
          <div class="rec-time">${formatTime(r.time, true)}</div>
        </div>
      </div>
    `;
    }).join('');
  }
}

async function fetchSummary(silent = false) {
  try {
    const res = await fetch(`${state.apiBase}/api/analytics/summary`, {
      headers: { Authorization: `Bearer ${state.token}` }
    });
    if (res.status === 401) {
      state.token = '';
      localStorage.removeItem(STORAGE_CLOUD_TOKEN);
      showLocked();
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    showUnlocked();
    renderSummary(data);
  } catch (err) {
    if (!silent) showToast('加载统计失败');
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
  els.kpiTodayPv = document.getElementById('kpi-today-pv');
  els.kpiTodayIp = document.getElementById('kpi-today-ip');
  els.kpiTodayUv = document.getElementById('kpi-today-uv');
  els.kpiAllUv = document.getElementById('kpi-all-uv');
  els.kpiAllIp = document.getElementById('kpi-all-ip');
  els.kpiStorage = document.getElementById('kpi-storage');
  els.kpiAllPv = document.getElementById('kpi-all-pv');
  els.kpiBlocked = document.getElementById('kpi-blocked');
  els.authIpNote = document.getElementById('auth-ip-note');
  els.authIpsList = document.getElementById('auth-ips-list');
  els.chart7d = document.getElementById('chart-7d');
  els.topPages = document.getElementById('top-pages');
  els.yourIpChip = document.getElementById('your-ip-chip');
  els.panelIps = document.getElementById('panel-ips');
  els.panelRecent = document.getElementById('panel-recent');
  els.btnIgnoreMe = document.getElementById('btn-toggle-ignore-me');
  els.btnReset = document.getElementById('btn-reset');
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
      await fetchSummary(false);
    } catch (err) {
      els.authErr.textContent = err.message || '验证失败';
      els.authErr.classList.remove('hidden');
    } finally {
      els.authSubmit.disabled = false;
      els.authSubmit.textContent = '解锁';
    }
  });

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.panel = btn.dataset.panel;
      document.querySelectorAll('.seg-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.panel === state.panel)
      );
      els.panelIps.classList.toggle('hidden', state.panel !== 'ips');
      els.panelRecent.classList.toggle('hidden', state.panel !== 'recent');
    });
  });

  els.btnRefresh.addEventListener('click', () => {
    fetchSummary(false);
    showToast('已刷新');
  });

  els.btnIgnoreMe.addEventListener('click', async () => {
    if (!state.summary) return;
    const myIp = state.summary.yourIp;
    const currentlyIgnored = (state.summary.ignoredIps || []).includes(myIp);
    try {
      const res = await fetch(`${state.apiBase}/api/analytics/ignore-ip`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${state.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ ip: myIp, ignore: !currentlyIgnored })
      });
      if (!res.ok) throw new Error();
      showToast(!currentlyIgnored ? `后续将忽略 ${myIp}` : `已恢复统计 ${myIp}`);
      fetchSummary(true);
    } catch {
      showToast('设置失败');
    }
  });

  els.btnReset.addEventListener('click', async () => {
    if (!window.confirm('确定清空所有历史访问统计记录？')) return;
    try {
      const res = await fetch(`${state.apiBase}/api/analytics/reset`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${state.token}` }
      });
      if (!res.ok) throw new Error();
      showToast('已清空统计记录');
      fetchSummary(true);
    } catch {
      showToast('清空失败');
    }
  });

  if (!state.token) {
    showLocked();
    return;
  }

  await fetchSummary(true);
}

document.addEventListener('DOMContentLoaded', init);
