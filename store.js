// 私人应用市场注册表：以后新增应用只需在这里加一条对象并放好对应页面即可
const APPS = [
  {
    id: 'album',
    name: '图片浏览器',
    subtitle: '手机本地相册极速浏览与缩放',
    eyebrow: '实用工具 · 本地隐私',
    heroTitle: '随时浏览你的\n手机相册原图',
    heroBgClass: 'hero-bg-album',
    iconClass: 'icon-album',
    iconSvg: `
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="4" width="18" height="16" rx="3"></rect>
        <circle cx="8.5" cy="9.5" r="1.5"></circle>
        <path d="M21 15l-4.5-4.5a2 2 0 0 0-2.8 0L6 18"></path>
      </svg>
    `,
    heroArtHtml: `
      <div class="art-album-stack">
        <div class="art-photo p1"></div>
        <div class="art-photo p2"></div>
        <div class="art-photo p3"></div>
      </div>
    `,
    category: '工具',
    version: 'v1.0',
    runtime: '纯本地 · 零上传',
    platform: '手机 / PC',
    tags: ['相册', '双指缩放', '纯本地'],
    url: './apps/album/index.html',
    description: '专为移动端优化的轻量本地图片浏览器。直接从手机相册多选或拍照导入，照片仅在当前设备浏览器内存中预览，不上传任何服务器。',
    features: [
      '支持手机相册多选导入、拍照添加与 PC 选整个文件夹',
      '三列网格 / 两列大图 / 详情列表一键切换',
      '沉浸式灯箱：左右滑动切图、双指捏合缩放、双击放大',
      '支持收藏筛选、旋转角度、幻灯片自动播放与图片参数查看'
    ]
  },
  {
    id: 'character',
    name: '人物测试场景',
    subtitle: 'Three.js 3D 角色骨骼动画展示',
    eyebrow: '3D 实验 · THREE.JS',
    heroTitle: '实时 3D 人物\n骨骼蒙皮测试',
    heroBgClass: 'hero-bg-character',
    iconClass: 'icon-character',
    iconSvg: `
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"></path>
        <path d="M12 12l8-4.5"></path>
        <path d="M12 12v9"></path>
        <path d="M12 12L4 7.5"></path>
      </svg>
    `,
    heroArtHtml: `
      <div class="art-3d-stage">
        <div class="art-3d-ring"></div>
        <div class="art-3d-figure">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="5.5" r="2.5"></circle>
            <path d="M12 8.5v6"></path>
            <path d="M8 10.5l4 1.5 4-1.5"></path>
            <path d="M9.5 20l2.5-5.5 2.5 5.5"></path>
          </svg>
        </div>
      </div>
    `,
    category: '3D 场景',
    version: 'v1.1',
    runtime: 'Three.js WebGL',
    platform: '触控 360°',
    tags: ['3D', '骨骼动画', 'GLB'],
    url: './apps/character/index.html',
    description: '基于 Three.js 渲染的 3D 人物骨骼蒙皮（Skinning）动画测试场景，内置 Michelle.glb 模型，支持手机单指旋转视角、双指缩放与动画播放控制。',
    features: [
      '实时加载 GLB 角色模型与骨骼动画（AnimationMixer）',
      '适配手机触控：单指旋转观察、双指捏合缩放',
      '支持随时暂停/继续动画与一键重置镜头视角',
      '左上角一键返回私人应用商店'
    ]
  },
  {
    id: 'screensaver',
    name: '屏保测试',
    subtitle: 'Singularity 黑洞程序化着色器',
    eyebrow: '图形实验 · GLSL SHADER',
    heroTitle: 'Singularity\n黑洞程序化屏保',
    heroBgClass: 'hero-bg-screensaver',
    iconClass: 'icon-screensaver',
    iconSvg: `
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="4.5" fill="rgba(0,0,0,0.65)"></circle>
        <ellipse cx="12" cy="12" rx="10" ry="3.8" transform="rotate(-22 12 12)"></ellipse>
      </svg>
    `,
    heroArtHtml: `
      <div class="art-blackhole">
        <div class="bh-halo"></div>
        <div class="bh-disk"></div>
        <div class="bh-core"></div>
      </div>
    `,
    category: '屏保',
    version: 'v1.0',
    runtime: 'WebGL2 GLSL',
    platform: '全屏 / 常亮',
    tags: ['Shader', '黑洞', '全屏屏保'],
    url: './apps/screensaver/index.html',
    description: '默认全屏沉浸运行的程序化着色器屏保，实时渲染 @XorDev 的经典 Singularity 旋转黑洞吸积盘效果。默认隐藏全部 UI，轻触屏幕可呼出控制栏。',
    features: [
      '默认进入全屏纯净模式，无 UI 遮挡，支持屏幕常亮（Wake Lock）',
      '实时 GPU 渲染 Singularity 黑洞吸积盘，自动兼容 WebGL2 / WebGL1',
      '竖屏手机自动适配完整画幅，不裁切黑洞光环（可切回原始比例）',
      '轻触屏幕可调节速度、省电/高清画质、暂停、全屏与极简屏保时钟'
    ]
  },
  {
    id: 'snake3d',
    name: '地面贪吃蛇 3D',
    subtitle: '滑杆控向 · 三蛇竞技场大乱斗',
    eyebrow: '3D 游戏 · 关卡 01',
    heroTitle: '三蛇同场竞速\n吃光能量果称王',
    heroBgClass: 'hero-bg-snake',
    iconClass: 'icon-snake',
    iconSvg: `
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 17c0-3 2.5-4.5 5.5-4.5S16 11 16 8s-2.2-4-5-4"></path>
        <circle cx="17.5" cy="17.5" r="2" fill="currentColor" stroke="none"></circle>
        <circle cx="9.5" cy="4" r="1.5" fill="currentColor" stroke="none"></circle>
      </svg>
    `,
    heroArtHtml: `
      <div class="art-snake-arena">
        <div class="art-snake-grid"></div>
        <svg class="art-snake-svg" width="144" height="84" viewBox="0 0 144 84" fill="none">
          <path d="M18 62 C36 62, 40 24, 66 24 C90 24, 92 56, 118 46" stroke="#34d399" stroke-width="11" stroke-linecap="round"/>
          <circle cx="118" cy="46" r="8" fill="#38bdf8"/>
          <circle cx="121" cy="43" r="1.8" fill="#ffffff"/>
          <circle cx="121" cy="49" r="1.8" fill="#ffffff"/>
          <path d="M22 22 C44 16, 48 44, 62 56" stroke="#fb7185" stroke-width="7" stroke-linecap="round" opacity="0.88"/>
          <circle cx="102" cy="20" r="5" fill="#facc15"/>
          <circle cx="44" cy="64" r="4" fill="#38bdf8"/>
        </svg>
      </div>
    `,
    category: '3D 游戏',
    version: 'v1.0',
    runtime: 'Three.js 3D',
    platform: '滑杆控向',
    tags: ['3D游戏', '贪吃蛇', 'AI对战'],
    url: './apps/snake3d/index.html',
    description: '基于 Three.js 打造的 3D 地面贪吃蛇竞技场。单个区域关卡内包含你与 2 只 AI 贪吃蛇，通过底部转向滑杆自由走位抢吃食物，撞墙或撞敌即败，吃完所有食物后最长者胜出。',
    features: [
      '专为手机设计的底部转向滑杆，左右滑动丝滑转向，松手自动回中直行',
      '单关卡三蛇同场竞技（玩家 + 赤焰 AI + 紫影 AI）与实时长度排行',
      '固定 45 颗地面能量果（含双倍黄金果），吃完最长获胜，撞墙/撞敌即失败',
      '内置追尾/高空双视角切换与右上角实时迷你雷达小地图'
    ]
  },
  {
    id: 'transfer',
    name: '文件中转站',
    subtitle: '1 GB 公共暂存 · 手机电脑随时互传',
    eyebrow: '实用工具 · 1 GB 限额',
    heroTitle: '手机与电脑\n免登录秒传文件',
    heroBgClass: 'hero-bg-transfer',
    iconClass: 'icon-transfer',
    iconSvg: `
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 16V4"></path>
        <path d="M7 9l5-5 5 5"></path>
        <path d="M4 20h16"></path>
      </svg>
    `,
    heroArtHtml: `
      <div class="art-transfer-box">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="M7 10l5-5 5 5"></path>
          <path d="M12 5v11"></path>
          <path d="M4 19h16"></path>
        </svg>
        <div class="art-transfer-bar"></div>
        <div class="art-transfer-label">1.00 GB 共享暂存</div>
      </div>
    `,
    category: '工具',
    version: 'v1.0',
    runtime: '流式传输 · 1GB',
    platform: '全端免登录',
    tags: ['中转站', '互传文件', '1GB限额'],
    url: './apps/transfer/index.html',
    description: '独立于私人数据的 1 GB 公共文件暂存中转站。支持任何人免登录上传、下载与删除，适合跨设备临时传文档、安装包与图片，严格 1 GB 硬上限绝不爆盘。',
    features: [
      '严格 1 GB 总容量硬上限，实时显示已用与剩余空间进度条',
      '采用流式磁盘写入，上传大文件不占服务器内存',
      '支持任何人免口令上传、下载、图片预览与一键删除释放空间',
      '物理隔离独立目录，强制安全下载头，不影响私人相册与系统文件'
    ]
  },
  {
    id: 'arch-design',
    name: '建筑设计',
    subtitle: '实景环境拍摄 · 房屋概念效果图浏览',
    eyebrow: '建筑灵感 · 概念占位',
    heroTitle: '拍下周边环境\n预见未来理想居所',
    heroBgClass: 'hero-bg-arch',
    iconClass: 'icon-arch',
    iconSvg: `
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 20h18"></path>
        <path d="M5 20V10l7-5 7 5v10"></path>
        <path d="M9 20v-6h6v6"></path>
      </svg>
    `,
    heroArtHtml: `
      <div class="art-arch-stage">
        <svg width="144" height="78" viewBox="0 0 144 78" fill="none">
          <line x1="10" y1="66" x2="134" y2="66" stroke="rgba(253,230,138,0.45)" stroke-width="1.2" stroke-dasharray="3 3"/>
          <path d="M22 66V34L70 16V66" stroke="#fde68a" stroke-width="2" stroke-linejoin="round"/>
          <path d="M70 32H122V66" stroke="#38bdf8" stroke-width="2" stroke-linejoin="round"/>
          <rect x="33" y="40" width="26" height="14" rx="1.5" stroke="#ffffff" stroke-opacity="0.78" fill="rgba(56,189,248,0.2)"/>
          <rect x="81" y="40" width="30" height="26" rx="1.5" stroke="#ffffff" stroke-opacity="0.78" fill="rgba(251,191,36,0.2)"/>
          <circle cx="114" cy="16" r="5" stroke="#fbbf24" stroke-width="1.4" fill="rgba(251,191,36,0.25)"/>
        </svg>
      </div>
    `,
    category: '设计',
    version: 'v0.1 概念版',
    runtime: '实景融合 · 筹备中',
    platform: '拍照 / 方案浏览',
    tags: ['建筑设计', '实景生图', '效果图'],
    url: './apps/arch-design/index.html',
    description: '面向自建房、庭院改造与建筑概念探索的移动端设计工具。通过手机拍摄真实地块与周边自然环境，结合建筑风格、材质与光影偏好生成融合场地环境的房屋外观效果图，并支持多方案对比浏览与收藏。',
    features: [
      '手机实地拍摄地块与周边环境，作为建筑融合生成的真实场地底图',
      '支持现代极简、侘寂原木、新中式合院、山野玻璃屋等多种风格概念',
      '多方案高清效果图沉浸式浏览、实景前后对比与日夜光影切换',
      '支持沉淀个人灵感方案库，方便后续深化设计与沟通落地'
    ]
  },
  {
    id: 'opensource',
    name: '开源发现',
    subtitle: 'HelloGitHub / OpenGithubs / DiscoverHub / 热榜聚合',
    eyebrow: '开源精选 · 每日更新',
    heroTitle: '一站刷遍全网\nGitHub 爆款项目',
    heroBgClass: 'hero-bg-opensource',
    iconClass: 'icon-opensource',
    iconSvg: `
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
      </svg>
    `,
    heroArtHtml: `
      <div class="art-os-cards">
        <div class="art-os-row"><span>HelloGitHub 精选</span><span class="art-os-star">🔥 中文</span></div>
        <div class="art-os-row"><span>OpenGithubs 日/月榜</span><span class="art-os-star">🔺 涨星</span></div>
        <div class="art-os-row"><span>GitHub Trending</span><span class="art-os-star">⭐ 实时</span></div>
      </div>
    `,
    category: '发现',
    version: 'v1.0',
    runtime: '4 源聚合 · 缓存',
    platform: '手机极速刷榜',
    tags: ['GitHub', '开源榜单', '收藏夹'],
    url: './apps/opensource/index.html',
    description: '把 HelloGitHub、OpenGithubs、DiscoverHub 与 GitHub 官方 Trending 四个爆款开源项目榜单聚合到同一个手机页面，经阿里云 30 分钟高速缓存加速，免翻墙流畅刷榜并支持本地收藏。',
    features: [
      '聚合 HelloGitHub、OpenGithubs 日/月榜、DiscoverHub 周刊与 GitHub 官方热榜',
      '阿里云服务端 30 分钟智能缓存，手机刷榜毫秒级响应',
      '支持关键词即时筛选、分页翻看与一键收藏心仪项目',
      '底部提供 4 大原站快捷入口，随时一键直达 GitHub 仓库'
    ]
  }
];

const PRIVATE_APPS = [
  {
    id: 'files',
    name: '服务器文件管理器',
    subtitle: '手机浏览云服务器目录、上传与预览',
    iconClass: 'icon-files',
    iconSvg: `
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 7a2 2 0 0 1 2-2h4.2a2 2 0 0 1 1.4.6L12 7h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"></path>
      </svg>
    `,
    category: '私密',
    version: 'v1.0',
    runtime: '加密鉴权',
    platform: '手机资源管理器',
    tags: ['文件管理', '网盘', '系统状态'],
    url: './apps/files/index.html',
    description: '专为手机打造的云服务器资源管理器，支持浏览个人数据区、网站目录与全盘只读浏览，在线预览图片和文本日志，并可随时上传下载文件。',
    features: [
      '「个人数据」区支持上传任意文件（最大 100MB）、新建文件夹、下载与删除',
      '「网站目录」与「全盘 /」严格只读浏览，防止手机误删系统文件',
      '支持图片全屏预览与代码/日志/配置文本在线阅读',
      '顶部实时监控服务器磁盘剩余空间、内存占用与 CPU 负载'
    ]
  },
  {
    id: 'cloud-album',
    name: '云端私人相册',
    subtitle: '直连阿里云 200M 缩略图与原图库',
    iconClass: 'icon-cloud-album',
    iconSvg: `
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"></path>
      </svg>
    `,
    category: '私密',
    version: 'v1.1',
    runtime: 'WebP 缩略图',
    platform: '云端同步',
    tags: ['云相册', '原图备份', '免密直达'],
    url: './apps/album/index.html?mode=cloud',
    description: '已通过加密口令解锁，点击即可免二次登录直达你的阿里云端私人相册，自动生成 480px WebP 缩略图并支持手机批量上传原图。',
    features: [
      '与加密菜单共享登录凭证，解锁后一键免密进入',
      '服务端自动 EXIF 纠偏并生成高速 WebP 缩略图',
      '手机端批量上传原图、云端收藏与删除实时同步',
      '照片保存在独立隔离数据目录，未登录外人完全无法访问'
    ]
  },
  {
    id: 'analytics',
    name: '访问统计',
    subtitle: '独立访客、IP 次数与访问时间记录',
    iconClass: 'icon-analytics',
    iconSvg: `
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="6" y1="20" x2="6" y2="14"></line>
        <line x1="12" y1="20" x2="12" y2="8"></line>
        <line x1="18" y1="20" x2="18" y2="4"></line>
      </svg>
    `,
    category: '私密',
    version: 'v1.0',
    runtime: '极轻量 · <1MB',
    platform: '私密分析',
    tags: ['访问统计', 'IP记录', '趋势图'],
    url: './apps/analytics/index.html',
    description: '超轻量内置商店访问分析工具，仅统计真实页面打开，自动过滤静态资源与恶意 404 扫描。支持查看每日趋势、热门应用、每个 IP 的访问次数与精确时间轴。',
    features: [
      '统计今日/累计访问次数（PV）、独立人数（UV）与独立 IP 数',
      '记录每个 IP 的累计次数、首次与最近访问时间及设备类型',
      '内存计数 + 30 秒节流落盘 + 硬上限封顶，全年占硬盘不足 1 MB',
      '支持一键排除自己当前 IP、自动过滤 404 扫描噪音'
    ]
  }
];

const TAB_TITLES = {
  today: '探索',
  apps: '应用',
  search: '搜索',
  private: '私密'
};

const STORAGE_CLOUD_URL = 'dihong_album_cloud_url';
const STORAGE_CLOUD_TOKEN = 'dihong_album_cloud_token';

let activeCategory = '全部';
let vaultUnlocked = false;

function formatChineseDate() {
  const now = new Date();
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  return `${now.getMonth() + 1}月${now.getDate()}日 ${weekdays[now.getDay()]}`;
}

function createAppRow(app) {
  const row = document.createElement('div');
  row.className = 'app-row';
  row.innerHTML = `
    <div class="app-icon ${app.iconClass}">${app.iconSvg}</div>
    <div class="app-row-info">
      <div class="app-row-name">${app.name}</div>
      <div class="app-row-sub">${app.subtitle}</div>
      <div class="app-row-tags">
        ${app.tags.map((t) => `<span class="mini-tag">${t}</span>`).join('')}
      </div>
    </div>
    <a class="open-pill open-pill-default" href="${app.url}">打开</a>
  `;

  const openLink = row.querySelector('a.open-pill');
  openLink.addEventListener('click', (e) => e.stopPropagation());
  row.addEventListener('click', () => openDetailSheet(app));
  return row;
}

function renderFeatured() {
  const container = document.getElementById('featured-list');
  container.innerHTML = '';

  APPS.forEach((app) => {
    const card = document.createElement('article');
    card.className = `hero-card ${app.heroBgClass}`;
    card.innerHTML = `
      <div class="hero-top">
        <div class="hero-eyebrow">${app.eyebrow}</div>
        <h2 class="hero-title">${app.heroTitle.replace(/\n/g, '<br>')}</h2>
      </div>
      <div class="hero-art">${app.heroArtHtml}</div>
      <div class="hero-footer">
        <div class="app-icon sm ${app.iconClass}">${app.iconSvg}</div>
        <div class="hero-footer-info">
          <div class="hero-footer-name">${app.name}</div>
          <div class="hero-footer-sub">${app.subtitle}</div>
        </div>
        <a class="open-pill open-pill-light" href="${app.url}">打开</a>
      </div>
    `;

    const openLink = card.querySelector('a.open-pill');
    openLink.addEventListener('click', (e) => e.stopPropagation());
    card.addEventListener('click', () => openDetailSheet(app));
    container.appendChild(card);
  });
}

function renderQuickList() {
  const container = document.getElementById('today-quick-list');
  container.innerHTML = '';
  APPS.forEach((app) => container.appendChild(createAppRow(app)));
}

function renderCategoryPills() {
  const container = document.getElementById('category-pills');
  const categories = ['全部', ...Array.from(new Set(APPS.map((a) => a.category)))];
  container.innerHTML = '';

  categories.forEach((cat) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-pill ${cat === activeCategory ? 'active' : ''}`;
    btn.textContent = cat;
    btn.addEventListener('click', () => {
      activeCategory = cat;
      renderCategoryPills();
      renderAppsFullList();
    });
    container.appendChild(btn);
  });
}

function renderAppsFullList() {
  const container = document.getElementById('apps-full-list');
  container.innerHTML = '';
  const filtered = activeCategory === '全部'
    ? APPS
    : APPS.filter((a) => a.category === activeCategory);

  filtered.forEach((app) => container.appendChild(createAppRow(app)));
}

function renderSearchResults(keyword) {
  const container = document.getElementById('search-results');
  const q = (keyword || '').trim().toLowerCase();
  const matched = !q
    ? APPS
    : APPS.filter((app) => {
        const hay = `${app.name} ${app.subtitle} ${app.category} ${app.description} ${app.tags.join(' ')}`.toLowerCase();
        return hay.includes(q);
      });

  container.innerHTML = '';
  if (matched.length === 0) {
    const emptyEl = document.createElement('div');
    emptyEl.className = 'empty-search';
    emptyEl.textContent = `没有找到与「${keyword.trim()}」相关的应用`;
    container.appendChild(emptyEl);
    return;
  }
  matched.forEach((app) => container.appendChild(createAppRow(app)));
}

function switchTab(tabName) {
  document.querySelectorAll('.store-main').forEach((el) => {
    el.classList.toggle('active', el.id === `view-${tabName}`);
  });
  document.querySelectorAll('.tab-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.getElementById('header-title').textContent = TAB_TITLES[tabName] || '探索';
  if (tabName === 'private') {
    refreshVaultState();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function getVaultApiBase() {
  const saved = localStorage.getItem(STORAGE_CLOUD_URL);
  return (saved || window.location.origin).replace(/\/+$/, '');
}

function formatGb(bytes) {
  if (!bytes || bytes <= 0) return '0 GB';
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function renderPrivateApps() {
  const container = document.getElementById('private-apps-list');
  if (!container) return;
  container.innerHTML = '';
  PRIVATE_APPS.forEach((app) => container.appendChild(createAppRow(app)));
}

async function loadVaultStats(token) {
  const bar = document.getElementById('vault-server-bar');
  if (!bar) return;
  try {
    const res = await fetch(`${getVaultApiBase()}/api/system/stats`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) throw new Error();
    const s = await res.json();
    bar.innerHTML = `
      <div class="status-tile">
        <div class="status-tile-label">硬盘剩余</div>
        <div class="status-tile-val">${formatGb(s.disk?.avail)}</div>
      </div>
      <div class="status-tile">
        <div class="status-tile-label">内存占用</div>
        <div class="status-tile-val">${s.mem?.percent ?? 0}%</div>
      </div>
      <div class="status-tile">
        <div class="status-tile-label">云端照片</div>
        <div class="status-tile-val">${s.photosCount ?? 0} 张</div>
      </div>
    `;
    bar.classList.remove('hidden');
  } catch {
    bar.classList.add('hidden');
  }
}

function updateVaultUI(unlocked) {
  vaultUnlocked = unlocked;
  const lockedEl = document.getElementById('private-locked');
  const unlockedEl = document.getElementById('private-unlocked');
  if (!lockedEl || !unlockedEl) return;
  lockedEl.classList.toggle('hidden', unlocked);
  unlockedEl.classList.toggle('hidden', !unlocked);
  if (unlocked) {
    renderPrivateApps();
  }
}

async function refreshVaultState() {
  const token = localStorage.getItem(STORAGE_CLOUD_TOKEN) || '';
  if (!token) {
    updateVaultUI(false);
    return;
  }
  try {
    const res = await fetch(`${getVaultApiBase()}/api/auth/verify`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) {
      localStorage.removeItem(STORAGE_CLOUD_TOKEN);
      updateVaultUI(false);
      return;
    }
    updateVaultUI(true);
    loadVaultStats(token);
  } catch {
    updateVaultUI(false);
  }
}

function initVault() {
  const form = document.getElementById('vault-form');
  const passInput = document.getElementById('vault-password');
  const errEl = document.getElementById('vault-error');
  const submitBtn = document.getElementById('vault-submit');
  const lockBtn = document.getElementById('btn-vault-lock');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.classList.add('hidden');
    submitBtn.disabled = true;
    submitBtn.textContent = '正在验证...';
    try {
      const base = getVaultApiBase();
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passInput.value })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        throw new Error(data.error || '口令验证失败');
      }
      localStorage.setItem(STORAGE_CLOUD_URL, base);
      localStorage.setItem(STORAGE_CLOUD_TOKEN, data.token);
      passInput.value = '';
      updateVaultUI(true);
      loadVaultStats(data.token);
    } catch (err) {
      errEl.textContent = err.message || '无法连接验证接口';
      errEl.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '解锁';
    }
  });

  if (lockBtn) {
    lockBtn.addEventListener('click', () => {
      localStorage.removeItem(STORAGE_CLOUD_TOKEN);
      updateVaultUI(false);
    });
  }
}

function openDetailSheet(app) {
  const backdrop = document.getElementById('detail-backdrop');
  const content = document.getElementById('detail-content');
  content.innerHTML = `
    <div class="detail-header">
      <div class="app-icon lg ${app.iconClass}">${app.iconSvg}</div>
      <div>
        <h3 class="detail-title">${app.name}</h3>
        <p class="detail-subtitle">${app.subtitle}</p>
      </div>
    </div>
    <div class="detail-stats">
      <div>
        <div class="stat-label">分类</div>
        <div class="stat-value">${app.category}</div>
      </div>
      <div>
        <div class="stat-label">运行方式</div>
        <div class="stat-value">${app.runtime}</div>
      </div>
      <div>
        <div class="stat-label">适配</div>
        <div class="stat-value">${app.platform}</div>
      </div>
    </div>
    <p class="detail-desc">${app.description}</p>
    <ul class="feature-list">
      ${app.features.map((f) => `<li><span class="feature-dot">•</span><span>${f}</span></li>`).join('')}
    </ul>
    <a class="open-pill open-pill-primary" href="${app.url}">打开应用</a>
  `;
  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');
}

function closeDetailSheet() {
  const backdrop = document.getElementById('detail-backdrop');
  backdrop.classList.add('hidden');
  backdrop.setAttribute('aria-hidden', 'true');
}

function initTheme() {
  const saved = localStorage.getItem('private_store_theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved || (prefersDark ? 'dark' : 'light');
  applyTheme(theme);

  document.getElementById('theme-toggle').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    localStorage.setItem('private_store_theme', next);
    applyTheme(next);
  });
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? '#000000' : '#f2f2f7');
  }
  const icon = document.getElementById('theme-icon');
  if (icon) {
    icon.textContent = theme === 'dark' ? '☀' : '☾';
  }
}

function init() {
  document.getElementById('header-date').textContent = formatChineseDate();
  initTheme();
  renderFeatured();
  renderQuickList();
  renderCategoryPills();
  renderAppsFullList();
  renderSearchResults('');

  document.querySelectorAll('.tab-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('[data-switch-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.switchTab));
  });

  const searchInput = document.getElementById('search-input');
  const searchClear = document.getElementById('search-clear');
  searchInput.addEventListener('input', () => {
    const val = searchInput.value;
    searchClear.classList.toggle('hidden', val.length === 0);
    renderSearchResults(val);
  });
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    searchClear.classList.add('hidden');
    renderSearchResults('');
    searchInput.focus();
  });

  const backdrop = document.getElementById('detail-backdrop');
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeDetailSheet();
  });

  initVault();
}

document.addEventListener('DOMContentLoaded', init);
