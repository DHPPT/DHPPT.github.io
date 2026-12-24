import * as THREE from 'three';

// ===================== 关卡 01 核心参数 =====================
const ARENA_SIZE = 44;
const HALF_ARENA = ARENA_SIZE / 2;
const WALL_HEIGHT = 2.0;
const WALL_THICKNESS = 1.0;

const TOTAL_FOOD_COUNT = 45;
const GOLDEN_FOOD_COUNT = 6;

const INITIAL_SEGMENTS = 6;
const SEG_SPACING = 0.62;
const HEAD_RADIUS = 0.56;
const BODY_RADIUS = 0.44;
const MOVE_SPEED = 7.4;
const MAX_TURN_RATE = 3.1; // rad/s

const SNAKE_PRESETS = [
  {
    id: 'player',
    name: '你（翡翠蛇）',
    isPlayer: true,
    color: 0x10b981,
    accent: 0x38bdf8,
    hex: '#34d399',
    spawnX: 0,
    spawnZ: 12.5,
    spawnYaw: Math.PI // 朝向竞技场中心 (-Z)
  },
  {
    id: 'ai-crimson',
    name: '赤焰 AI',
    isPlayer: false,
    color: 0xf43f5e,
    accent: 0xfb923c,
    hex: '#fb7185',
    spawnX: -11.5,
    spawnZ: -7.5,
    spawnYaw: Math.PI / 3
  },
  {
    id: 'ai-violet',
    name: '紫影 AI',
    isPlayer: false,
    color: 0x8b5cf6,
    accent: 0xfacc15,
    hex: '#a78bfa',
    spawnX: 11.5,
    spawnZ: -7.5,
    spawnYaw: -Math.PI / 3
  }
];

// ===================== DOM 引用 =====================
const canvasWrap = document.getElementById('canvas-wrap');
const foodLeftEl = document.getElementById('food-left');
const leaderboardEl = document.getElementById('leaderboard');
const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');
const eventBannerEl = document.getElementById('event-banner');

const steerTrack = document.getElementById('steer-track');
const steerFill = document.getElementById('steer-fill');
const steerThumb = document.getElementById('steer-thumb');
const steerReadout = document.getElementById('steer-readout');

const startOverlay = document.getElementById('start-overlay');
const resultOverlay = document.getElementById('result-overlay');
const resultBadge = document.getElementById('result-badge');
const resultTitle = document.getElementById('result-title');
const resultReason = document.getElementById('result-reason');
const resultRanks = document.getElementById('result-ranks');

const btnStart = document.getElementById('btn-start');
const btnRetry = document.getElementById('btn-retry');
const btnRestartTop = document.getElementById('btn-restart-top');
const btnCam = document.getElementById('btn-cam');

// ===================== Three.js 场景初始化 =====================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1220);
scene.fog = new THREE.FogExp2(0x0b1220, 0.0115);

const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.1, 160);
camera.position.set(0, 16, 25);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
canvasWrap.appendChild(renderer.domElement);

// 灯光
const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.95);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.35);
dirLight.position.set(16, 28, 14);
scene.add(dirLight);

const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
rimLight.position.set(-18, 14, -20);
scene.add(rimLight);

// ===================== 共享几何体 =====================
const segGeo = new THREE.SphereGeometry(BODY_RADIUS, 16, 12);
const headGeo = new THREE.SphereGeometry(HEAD_RADIUS, 18, 14);
const eyeGeo = new THREE.SphereGeometry(0.14, 10, 8);
const pupilGeo = new THREE.SphereGeometry(0.07, 8, 6);
const foodNormalGeo = new THREE.OctahedronGeometry(0.42, 1);
const foodGoldGeo = new THREE.OctahedronGeometry(0.56, 0);
const particleGeo = new THREE.SphereGeometry(0.16, 6, 6);

const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 });
const pupilMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.1 });

// ===================== 搭建关卡 01 竞技场 =====================
function buildArena() {
  // 棋盘纹理地面
  const texCanvas = document.createElement('canvas');
  texCanvas.width = 256;
  texCanvas.height = 256;
  const ctx = texCanvas.getContext('2d');
  ctx.fillStyle = '#132038';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#182844';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillRect(128, 128, 128, 128);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 254, 254);

  const floorTex = new THREE.CanvasTexture(texCanvas);
  floorTex.wrapS = THREE.RepeatWrapping;
  floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(11, 11);
  floorTex.colorSpace = THREE.SRGBColorSpace;

  const floorGeo = new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE);
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.78,
    metalness: 0.12
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  // 中心装饰环
  const centerRingGeo = new THREE.RingGeometry(4.2, 4.5, 48);
  const centerRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.25,
    side: THREE.DoubleSide
  });
  const centerRing = new THREE.Mesh(centerRingGeo, centerRingMat);
  centerRing.rotation.x = -Math.PI / 2;
  centerRing.position.y = 0.02;
  scene.add(centerRing);

  // 四周实体围墙 + 霓虹警示顶条
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.5,
    metalness: 0.35
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.9,
    roughness: 0.2
  });

  const wallConfigs = [
    { w: ARENA_SIZE + WALL_THICKNESS * 2, d: WALL_THICKNESS, x: 0, z: -HALF_ARENA - WALL_THICKNESS / 2 },
    { w: ARENA_SIZE + WALL_THICKNESS * 2, d: WALL_THICKNESS, x: 0, z: HALF_ARENA + WALL_THICKNESS / 2 },
    { w: WALL_THICKNESS, d: ARENA_SIZE, x: -HALF_ARENA - WALL_THICKNESS / 2, z: 0 },
    { w: WALL_THICKNESS, d: ARENA_SIZE, x: HALF_ARENA + WALL_THICKNESS / 2, z: 0 }
  ];

  wallConfigs.forEach((cfg) => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(cfg.w, WALL_HEIGHT, cfg.d), wallMat);
    wall.position.set(cfg.x, WALL_HEIGHT / 2, cfg.z);
    scene.add(wall);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(cfg.w, 0.16, cfg.d * 0.4), trimMat);
    trim.position.set(cfg.x, WALL_HEIGHT + 0.08, cfg.z);
    scene.add(trim);
  });

  // 四角立柱
  const pillarGeo = new THREE.CylinderGeometry(0.85, 0.95, WALL_HEIGHT + 0.9, 12);
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.35,
    metalness: 0.55
  });
  [
    [-HALF_ARENA - 0.5, -HALF_ARENA - 0.5],
    [HALF_ARENA + 0.5, -HALF_ARENA - 0.5],
    [-HALF_ARENA - 0.5, HALF_ARENA + 0.5],
    [HALF_ARENA + 0.5, HALF_ARENA + 0.5]
  ].forEach(([px, pz]) => {
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(px, (WALL_HEIGHT + 0.9) / 2, pz);
    scene.add(pillar);
  });
}

buildArena();

// ===================== 动态实体容器 =====================
const dynamicGroup = new THREE.Group();
scene.add(dynamicGroup);

let snakes = [];
let foods = [];
let particles = [];
let gameState = 'menu'; // 'menu' | 'playing' | 'ended'
let cameraMode = 'chase'; // 'chase' | 'overhead'
let steerInput = 0; // -1 (left) to +1 (right)
let keyLeft = false;
let keyRight = false;
let hudTickAccum = 0;
let eventTimer = null;

const camPosSmooth = new THREE.Vector3(0, 14, 24);
const camLookSmooth = new THREE.Vector3(0, 0.6, 0);

// ===================== 辅助函数 =====================
function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function showEvent(text) {
  eventBannerEl.textContent = text;
  eventBannerEl.classList.remove('hidden');
  clearTimeout(eventTimer);
  eventTimer = setTimeout(() => {
    eventBannerEl.classList.add('hidden');
  }, 2200);
}

const particleMatCache = new Map();

function spawnParticles(x, y, z, colorHex, count = 12) {
  let mat = particleMatCache.get(colorHex);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color: colorHex });
    particleMatCache.set(colorHex, mat);
  }
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(particleGeo, mat);
    mesh.position.set(x, y, z);
    const angle = Math.random() * Math.PI * 2;
    const speed = 2.2 + Math.random() * 4.8;
    dynamicGroup.add(mesh);
    particles.push({
      mesh,
      vx: Math.cos(angle) * speed,
      vy: 2.5 + Math.random() * 4.0,
      vz: Math.sin(angle) * speed,
      life: 0.45 + Math.random() * 0.35,
      maxLife: 0.8
    });
  }
}

// ===================== 贪吃蛇类 =====================
class Snake {
  constructor(preset) {
    this.id = preset.id;
    this.name = preset.name;
    this.isPlayer = preset.isPlayer;
    this.color = preset.color;
    this.accent = preset.accent;
    this.hex = preset.hex;

    this.alive = true;
    this.deathReason = '';
    this.eatenCount = 0;
    this.targetSegments = INITIAL_SEGMENTS;
    this.speed = preset.isPlayer ? MOVE_SPEED : MOVE_SPEED * (0.94 + Math.random() * 0.06);
    this.yaw = preset.spawnYaw; // 0 => +Z, PI => -Z, sin(yaw)=dx, cos(yaw)=dz
    this.x = preset.spawnX;
    this.z = preset.spawnZ;

    this.group = new THREE.Group();
    dynamicGroup.add(this.group);

    this.headMat = new THREE.MeshStandardMaterial({
      color: this.color,
      emissive: this.color,
      emissiveIntensity: 0.22,
      roughness: 0.28,
      metalness: 0.15
    });
    this.bodyMatA = new THREE.MeshStandardMaterial({
      color: this.color,
      roughness: 0.35,
      metalness: 0.1
    });
    this.bodyMatB = new THREE.MeshStandardMaterial({
      color: this.accent,
      roughness: 0.32,
      metalness: 0.15
    });

    // 蛇头 + 双眼
    this.headGroup = new THREE.Group();
    const headMesh = new THREE.Mesh(headGeo, this.headMat);
    headMesh.scale.set(1.0, 0.88, 1.15);
    this.headGroup.add(headMesh);

    [-0.24, 0.24].forEach((ex) => {
      const eye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
      eye.position.set(ex, 0.22, 0.34);
      const pupil = new THREE.Mesh(pupilGeo, pupilMat);
      pupil.position.set(0, 0.02, 0.1);
      eye.add(pupil);
      this.headGroup.add(eye);
    });

    this.headGroup.position.set(this.x, HEAD_RADIUS, this.z);
    this.headGroup.rotation.y = this.yaw;
    this.group.add(this.headGroup);

    // 身体段与轨迹
    this.segments = [];
    this.trail = [];

    const dx = Math.sin(this.yaw);
    const dz = Math.cos(this.yaw);
    const initTrailPoints = INITIAL_SEGMENTS * 6;
    for (let i = 0; i <= initTrailPoints; i++) {
      const dist = i * (SEG_SPACING / 5);
      this.trail.push({
        x: this.x - dx * dist,
        z: this.z - dz * dist
      });
    }

    for (let i = 0; i < INITIAL_SEGMENTS; i++) {
      this.addBodyMesh();
    }
    this.syncBodyMeshes();
  }

  get lengthScore() {
    return this.targetSegments;
  }

  addBodyMesh() {
    const idx = this.segments.length;
    const mat = idx % 3 === 2 ? this.bodyMatB : this.bodyMatA;
    const mesh = new THREE.Mesh(segGeo, mat);
    this.group.add(mesh);
    this.segments.push({ mesh, x: this.x, z: this.z });
  }

  grow(amount) {
    this.eatenCount += 1;
    this.targetSegments += amount;
    while (this.segments.length < this.targetSegments) {
      this.addBodyMesh();
    }
  }

  update(dt, steer) {
    if (!this.alive) return;

    // 滑杆左(-1) => 逆时针增 yaw，右(+1) => 顺时针减 yaw
    const clampedSteer = Math.max(-1, Math.min(1, steer));
    this.yaw = normalizeAngle(this.yaw - clampedSteer * MAX_TURN_RATE * dt);

    const step = this.speed * dt;
    this.x += Math.sin(this.yaw) * step;
    this.z += Math.cos(this.yaw) * step;

    this.headGroup.position.set(this.x, HEAD_RADIUS, this.z);
    this.headGroup.rotation.y = this.yaw;

    // 压入轨迹头部
    const headPt = this.trail[0];
    if (!headPt || Math.hypot(this.x - headPt.x, this.z - headPt.z) >= 0.08) {
      this.trail.unshift({ x: this.x, z: this.z });
    } else {
      headPt.x = this.x;
      headPt.z = this.z;
    }

    this.syncBodyMeshes();
  }

  syncBodyMeshes() {
    // 沿轨迹按精确弧长采样每一节身体坐标
    let trailIdx = 0;
    let accumDist = 0;
    let segIdx = 0;

    while (segIdx < this.segments.length && trailIdx < this.trail.length - 1) {
      const targetDist = (segIdx + 1) * SEG_SPACING;
      const p0 = this.trail[trailIdx];
      const p1 = this.trail[trailIdx + 1];
      const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);

      if (accumDist + segLen >= targetDist && segLen > 1e-5) {
        const t = (targetDist - accumDist) / segLen;
        const sx = p0.x + (p1.x - p0.x) * t;
        const sz = p0.z + (p1.z - p0.z) * t;
        const seg = this.segments[segIdx];
        seg.x = sx;
        seg.z = sz;
        const tailTaper = segIdx >= this.segments.length - 3
          ? 0.62 + 0.12 * (this.segments.length - segIdx)
          : 1.0;
        seg.mesh.scale.setScalar(tailTaper);
        seg.mesh.position.set(sx, BODY_RADIUS * tailTaper, sz);
        segIdx++;
      } else {
        accumDist += segLen;
        trailIdx++;
      }
    }

    // 剩余未覆盖段贴近尾部
    const lastPt = this.trail[this.trail.length - 1];
    while (segIdx < this.segments.length) {
      const seg = this.segments[segIdx];
      seg.x = lastPt.x;
      seg.z = lastPt.z;
      seg.mesh.position.set(lastPt.x, BODY_RADIUS * 0.7, lastPt.z);
      segIdx++;
    }

    // 裁剪多余旧轨迹节省内存
    const maxTrailLen = Math.max(60, trailIdx + 18);
    if (this.trail.length > maxTrailLen) {
      this.trail.length = maxTrailLen;
    }
  }

  eliminate(reason) {
    if (!this.alive) return;
    this.alive = false;
    this.deathReason = reason;
    spawnParticles(this.x, 0.8, this.z, this.color, 18);
    for (let i = 0; i < this.segments.length; i += 2) {
      const s = this.segments[i];
      spawnParticles(s.x, 0.5, s.z, this.accent, 3);
    }
    this.group.visible = false;
  }
}

// ===================== 食物生成 =====================
function spawnLevelFoods() {
  const normalMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.7,
    roughness: 0.2,
    metalness: 0.25
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xd97706,
    emissiveIntensity: 0.85,
    roughness: 0.18,
    metalness: 0.55
  });

  const margin = 2.6;
  const placed = [];

  for (let i = 0; i < TOTAL_FOOD_COUNT; i++) {
    const isGold = i < GOLDEN_FOOD_COUNT;
    let fx = 0;
    let fz = 0;

    for (let attempt = 0; attempt < 40; attempt++) {
      fx = (Math.random() * 2 - 1) * (HALF_ARENA - margin);
      fz = (Math.random() * 2 - 1) * (HALF_ARENA - margin);

      // 避免紧贴出生点与其他食物重叠
      const nearSpawn = SNAKE_PRESETS.some((p) => Math.hypot(fx - p.spawnX, fz - p.spawnZ) < 3.4);
      const nearFood = placed.some((o) => Math.hypot(fx - o.x, fz - o.z) < 2.2);
      if (!nearSpawn && !nearFood) break;
    }

    const mesh = new THREE.Mesh(isGold ? foodGoldGeo : foodNormalGeo, isGold ? goldMat : normalMat);
    mesh.position.set(fx, isGold ? 0.78 : 0.62, fz);
    dynamicGroup.add(mesh);

    const food = {
      x: fx,
      z: fz,
      value: isGold ? 2 : 1,
      isGold,
      mesh,
      phase: Math.random() * Math.PI * 2,
      eaten: false
    };
    placed.push(food);
    foods.push(food);
  }
}

// ===================== AI 转向决策 =====================
function computeAISteer(snake) {
  const fx = Math.sin(snake.yaw);
  const fz = Math.cos(snake.yaw);

  let desiredX = 0;
  let desiredZ = 0;

  // 1. 强围墙排斥力
  const wallMargin = 5.4;
  const distLeft = snake.x + HALF_ARENA;
  const distRight = HALF_ARENA - snake.x;
  const distTop = snake.z + HALF_ARENA;
  const distBottom = HALF_ARENA - snake.z;

  if (distLeft < wallMargin) desiredX += Math.pow((wallMargin - distLeft) / wallMargin, 2) * 14;
  if (distRight < wallMargin) desiredX -= Math.pow((wallMargin - distRight) / wallMargin, 2) * 14;
  if (distTop < wallMargin) desiredZ += Math.pow((wallMargin - distTop) / wallMargin, 2) * 14;
  if (distBottom < wallMargin) desiredZ -= Math.pow((wallMargin - distBottom) / wallMargin, 2) * 14;

  // 2. 躲避其他存活蛇的头部与身体
  const avoidRadius = 5.2;
  for (const other of snakes) {
    if (!other.alive || other === snake) continue;

    // 头部躲避
    const hdx = snake.x - other.x;
    const hdz = snake.z - other.z;
    const hDist = Math.hypot(hdx, hdz);
    if (hDist < avoidRadius && hDist > 0.01) {
      const weight = Math.pow((avoidRadius - hDist) / avoidRadius, 2) * 16;
      desiredX += (hdx / hDist) * weight;
      desiredZ += (hdz / hDist) * weight;
    }

    // 身体段躲避
    for (let i = 0; i < other.segments.length; i += 2) {
      const seg = other.segments[i];
      const sdx = snake.x - seg.x;
      const sdz = snake.z - seg.z;
      const sDist = Math.hypot(sdx, sdz);
      if (sDist < avoidRadius && sDist > 0.01) {
        const weight = Math.pow((avoidRadius - sDist) / avoidRadius, 2) * 11;
        desiredX += (sdx / sDist) * weight;
        desiredZ += (sdz / sDist) * weight;
      }
    }
  }

  // 3. 寻找最近的高价值食物
  let bestFood = null;
  let bestScore = Infinity;
  for (const f of foods) {
    if (f.eaten) continue;
    const d = Math.hypot(f.x - snake.x, f.z - snake.z);
    const score = d / (f.isGold ? 1.45 : 1.0);
    if (score < bestScore) {
      bestScore = score;
      bestFood = f;
    }
  }

  if (bestFood) {
    const tdx = bestFood.x - snake.x;
    const tdz = bestFood.z - snake.z;
    const tDist = Math.hypot(tdx, tdz) || 1;
    desiredX += (tdx / tDist) * 3.8;
    desiredZ += (tdz / tDist) * 3.8;
  } else {
    desiredX += fx;
    desiredZ += fz;
  }

  const targetYaw = Math.atan2(desiredX, desiredZ);
  const diff = normalizeAngle(targetYaw - snake.yaw);
  // steer 为负代表左转（增 yaw），steer 为正代表右转（减 yaw）
  return Math.max(-1, Math.min(1, -diff * 1.45));
}

// ===================== 碰撞与胜负判定 =====================
function checkCollisionsAndRules() {
  const player = snakes[0];

  // 1. 吃食物判定
  let remainingFood = 0;
  for (const food of foods) {
    if (food.eaten) continue;
    let picked = false;
    for (const s of snakes) {
      if (!s.alive) continue;
      if (Math.hypot(s.x - food.x, s.z - food.z) < HEAD_RADIUS + 0.55) {
        food.eaten = true;
        food.mesh.visible = false;
        s.grow(food.value);
        spawnParticles(food.x, 0.7, food.z, food.isGold ? 0xfacc15 : 0x38bdf8, food.isGold ? 14 : 8);
        picked = true;
        break;
      }
    }
    if (!picked) remainingFood++;
  }
  foodLeftEl.textContent = String(remainingFood);

  // 2. 围墙与敌蛇碰撞判定（同帧收集再统一淘汰，保证头碰头公平）
  const eliminations = [];

  for (const s of snakes) {
    if (!s.alive) continue;

    // 撞墙
    if (Math.abs(s.x) >= HALF_ARENA - HEAD_RADIUS || Math.abs(s.z) >= HALF_ARENA - HEAD_RADIUS) {
      eliminations.push({ snake: s, reason: '撞击了竞技场围墙' });
      continue;
    }

    // 撞击其他贪吃蛇（头部或身体）
    let hitEnemy = null;
    for (const other of snakes) {
      if (!other.alive || other === s) continue;

      if (Math.hypot(s.x - other.x, s.z - other.z) < HEAD_RADIUS * 1.78) {
        hitEnemy = other;
        break;
      }

      for (const seg of other.segments) {
        if (Math.hypot(s.x - seg.x, s.z - seg.z) < HEAD_RADIUS + BODY_RADIUS * 0.78) {
          hitEnemy = other;
          break;
        }
      }
      if (hitEnemy) break;
    }

    if (hitEnemy) {
      eliminations.push({ snake: s, reason: `撞击了对手「${hitEnemy.name}」` });
    }
  }

  for (const item of eliminations) {
    item.snake.eliminate(item.reason);
    if (!item.snake.isPlayer) {
      showEvent(`${item.snake.name} 已出局！`);
    }
  }

  // 3. 玩家阵亡 -> 立刻失败
  if (!player.alive) {
    endGame(false, player.deathReason);
    return;
  }

  // 4. 对手全部出局 -> 玩家直接获胜
  const aliveAI = snakes.filter((s) => !s.isPlayer && s.alive);
  if (aliveAI.length === 0) {
    endGame(true, '两名对手均已出局，你是场上最后存活的赢家！');
    return;
  }

  // 5. 全部食物吃完 -> 比拼存活蛇的长度
  if (remainingFood === 0) {
    const aliveSnakes = snakes.filter((s) => s.alive);
    const maxLen = Math.max(...aliveSnakes.map((s) => s.lengthScore));
    const playerWon = player.lengthScore >= maxLen;
    if (playerWon) {
      endGame(true, `全部食物已吃光！你以 ${player.lengthScore} 节长度夺得第一名！`);
    } else {
      const winner = aliveSnakes.slice().sort((a, b) => b.lengthScore - a.lengthScore)[0];
      endGame(false, `食物已全部吃完，「${winner.name}」以 ${winner.lengthScore} 节超过你的 ${player.lengthScore} 节。`);
    }
  }
}

function endGame(isWin, reason) {
  gameState = 'ended';
  resetSliderUI();
  updateLeaderboard();

  resultBadge.textContent = isWin ? '关卡胜利' : '挑战失败';
  resultBadge.className = `modal-badge ${isWin ? 'win' : 'lose'}`;
  resultTitle.textContent = isWin ? '🏆 你赢了！' : '💥 判定失败';
  resultReason.textContent = reason;

  const sorted = snakes.slice().sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    return b.lengthScore - a.lengthScore;
  });

  resultRanks.innerHTML = sorted.map((s, idx) => `
    <div class="rank-item ${s.isPlayer ? 'is-player' : ''}">
      <div class="rank-left">
        <span>#${idx + 1}</span>
        <span class="lb-swatch" style="background:${s.hex}"></span>
        <span>${s.name}</span>
      </div>
      <div class="rank-right">
        长度 ${s.lengthScore} · ${s.alive ? '存活' : '已出局'}
      </div>
    </div>
  `).join('');

  resultOverlay.classList.remove('hidden');
}

// ===================== 重置并开始关卡 =====================
function resetLevel(autoPlay = true) {
  while (dynamicGroup.children.length > 0) {
    dynamicGroup.remove(dynamicGroup.children[0]);
  }
  snakes = SNAKE_PRESETS.map((p) => new Snake(p));
  foods = [];
  particles = [];
  spawnLevelFoods();

  foodLeftEl.textContent = String(foods.length);
  updateLeaderboard();
  resetSliderUI();

  // 初始化镜头直接对准玩家身后
  const p = snakes[0];
  camPosSmooth.set(p.x - Math.sin(p.yaw) * 11, 10.5, p.z - Math.cos(p.yaw) * 11);
  camLookSmooth.set(p.x + Math.sin(p.yaw) * 4, 0.6, p.z + Math.cos(p.yaw) * 4);

  startOverlay.classList.add('hidden');
  resultOverlay.classList.add('hidden');
  eventBannerEl.classList.add('hidden');
  gameState = autoPlay ? 'playing' : 'menu';
  if (autoPlay) showEvent('关卡 01 开始！抢吃能量果成为最长贪吃蛇');
}

// ===================== HUD & 小地图渲染 =====================
function updateLeaderboard() {
  const sorted = snakes.slice().sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    return b.lengthScore - a.lengthScore;
  });

  leaderboardEl.innerHTML = sorted.map((s, idx) => `
    <div class="lb-row ${s.alive ? '' : 'dead'}">
      <span class="lb-name">
        <span>${idx === 0 && s.alive ? '👑' : `${idx + 1}.`}</span>
        <span class="lb-swatch" style="background:${s.hex}"></span>
        <span>${s.isPlayer ? '你' : s.name}</span>
      </span>
      <span class="lb-len">${s.lengthScore}</span>
    </div>
  `).join('');
}

function drawMinimap() {
  const w = minimapCanvas.width;
  const h = minimapCanvas.height;
  minimapCtx.clearRect(0, 0, w, h);

  // 背景与边框
  minimapCtx.fillStyle = 'rgba(11, 18, 32, 0.85)';
  minimapCtx.fillRect(0, 0, w, h);

  const toX = (wx) => ((wx + HALF_ARENA) / ARENA_SIZE) * (w - 10) + 5;
  const toY = (wz) => ((wz + HALF_ARENA) / ARENA_SIZE) * (h - 10) + 5;

  // 食物点
  for (const f of foods) {
    if (f.eaten) continue;
    minimapCtx.fillStyle = f.isGold ? '#facc15' : 'rgba(56, 189, 248, 0.8)';
    minimapCtx.beginPath();
    minimapCtx.arc(toX(f.x), toY(f.z), f.isGold ? 2.4 : 1.5, 0, Math.PI * 2);
    minimapCtx.fill();
  }

  // 三只蛇轨迹与头
  for (const s of snakes) {
    if (!s.alive) continue;
    minimapCtx.strokeStyle = s.hex;
    minimapCtx.lineWidth = s.isPlayer ? 2.8 : 2.2;
    minimapCtx.beginPath();
    minimapCtx.moveTo(toX(s.x), toY(s.z));
    for (let i = 0; i < s.segments.length; i += 2) {
      minimapCtx.lineTo(toX(s.segments[i].x), toY(s.segments[i].z));
    }
    minimapCtx.stroke();

    minimapCtx.fillStyle = s.isPlayer ? '#ffffff' : s.hex;
    minimapCtx.beginPath();
    minimapCtx.arc(toX(s.x), toY(s.z), s.isPlayer ? 3.4 : 2.6, 0, Math.PI * 2);
    minimapCtx.fill();
  }
}

// ===================== 转向滑杆交互 =====================
function updateSliderUI(val) {
  const clamped = Math.max(-1, Math.min(1, val));
  steerInput = clamped;

  const pct = (clamped + 1) * 50; // 0% .. 100%
  const thumbHalfPct = 22 / Math.max(1, steerTrack.clientWidth) * 100;
  const visualPct = Math.max(thumbHalfPct, Math.min(100 - thumbHalfPct, pct));
  steerThumb.style.left = `${visualPct}%`;

  if (clamped >= 0) {
    steerFill.style.left = '50%';
    steerFill.style.width = `${Math.max(0, visualPct - 50)}%`;
  } else {
    steerFill.style.left = `${visualPct}%`;
    steerFill.style.width = `${Math.max(0, 50 - visualPct)}%`;
  }

  steerTrack.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
  if (Math.abs(clamped) < 0.08) {
    steerReadout.textContent = '直行';
  } else if (clamped < 0) {
    steerReadout.textContent = `左转 ${Math.round(Math.abs(clamped) * 100)}%`;
  } else {
    steerReadout.textContent = `右转 ${Math.round(clamped * 100)}%`;
  }
}

function resetSliderUI() {
  updateSliderUI(0);
}

let activePointerId = null;

function steerFromClientX(clientX) {
  const rect = steerTrack.getBoundingClientRect();
  const usableHalf = Math.max(1, rect.width / 2 - 22);
  const offset = clientX - (rect.left + rect.width / 2);
  updateSliderUI(offset / usableHalf);
}

steerTrack.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  activePointerId = e.pointerId;
  if (steerTrack.setPointerCapture) {
    try { steerTrack.setPointerCapture(e.pointerId); } catch {}
  }
  steerFromClientX(e.clientX);
});

steerTrack.addEventListener('pointermove', (e) => {
  if (activePointerId !== e.pointerId) return;
  e.preventDefault();
  steerFromClientX(e.clientX);
});

function releaseSteer(e) {
  if (activePointerId !== e.pointerId) return;
  activePointerId = null;
  resetSliderUI();
}

steerTrack.addEventListener('pointerup', releaseSteer);
steerTrack.addEventListener('pointercancel', releaseSteer);

// 兼容桌面键盘
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keyLeft = true;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keyRight = true;
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keyLeft = false;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keyRight = false;
});

// 按钮事件
btnStart.addEventListener('click', () => resetLevel(true));
btnRetry.addEventListener('click', () => resetLevel(true));
btnRestartTop.addEventListener('click', () => resetLevel(true));

btnCam.addEventListener('click', () => {
  cameraMode = cameraMode === 'chase' ? 'overhead' : 'chase';
  btnCam.textContent = cameraMode === 'chase' ? '追尾' : '高空';
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ===================== 主循环 =====================
let lastTime = performance.now();

function updateCamera(dt, timeSec) {
  const player = snakes[0];
  if (!player) return;

  if (gameState === 'menu') {
    const orbitAngle = timeSec * 0.22;
    camera.position.set(Math.sin(orbitAngle) * 26, 20, Math.cos(orbitAngle) * 26);
    camera.lookAt(0, 0.5, 0);
    return;
  }

  const targetPos = new THREE.Vector3();
  const targetLook = new THREE.Vector3();

  if (cameraMode === 'chase') {
    const backDist = 11.2;
    const height = 10.6;
    targetPos.set(
      player.x - Math.sin(player.yaw) * backDist,
      height,
      player.z - Math.cos(player.yaw) * backDist
    );
    targetLook.set(
      player.x + Math.sin(player.yaw) * 4.5,
      0.6,
      player.z + Math.cos(player.yaw) * 4.5
    );
  } else {
    targetPos.set(player.x * 0.45, 29, player.z * 0.45 + 16);
    targetLook.set(player.x * 0.5, 0, player.z * 0.5);
  }

  const lerpFactor = 1 - Math.exp(-6.5 * dt);
  camPosSmooth.lerp(targetPos, lerpFactor);
  camLookSmooth.lerp(targetLook, lerpFactor);
  camera.position.copy(camPosSmooth);
  camera.lookAt(camLookSmooth);
}

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  const timeSec = now * 0.001;

  // 键盘回退转向
  if (activePointerId === null && (keyLeft || keyRight)) {
    const kbSteer = (keyRight ? 1 : 0) - (keyLeft ? 1 : 0);
    updateSliderUI(kbSteer * 0.85);
  } else if (activePointerId === null && steerInput !== 0 && !keyLeft && !keyRight) {
    resetSliderUI();
  }

  // 食物动画
  for (const f of foods) {
    if (f.eaten) continue;
    f.mesh.rotation.y = timeSec * (f.isGold ? 2.4 : 1.5) + f.phase;
    f.mesh.position.y = (f.isGold ? 0.78 : 0.62) + Math.sin(timeSec * 3.0 + f.phase) * 0.12;
  }

  // 粒子更新
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life -= dt;
    if (pt.life <= 0) {
      dynamicGroup.remove(pt.mesh);
      particles.splice(i, 1);
      continue;
    }
    pt.vy -= 12 * dt;
    pt.mesh.position.x += pt.vx * dt;
    pt.mesh.position.y = Math.max(0.1, pt.mesh.position.y + pt.vy * dt);
    pt.mesh.position.z += pt.vz * dt;
    pt.mesh.scale.setScalar(Math.max(0.05, pt.life / pt.maxLife));
  }

  // 游玩状态更新蛇与规则
  if (gameState === 'playing') {
    for (const s of snakes) {
      if (!s.alive) continue;
      const steer = s.isPlayer ? steerInput : computeAISteer(s);
      s.update(dt, steer);
    }

    checkCollisionsAndRules();

    hudTickAccum += dt;
    if (hudTickAccum >= 0.12) {
      hudTickAccum = 0;
      updateLeaderboard();
      drawMinimap();
    }
  } else {
    drawMinimap();
  }

  updateCamera(dt, timeSec);
  renderer.render(scene, camera);
}

// 初始化预览场景（背景展示竞技场与三只蛇，等待点击开始）
resetLevel(false);
startOverlay.classList.remove('hidden');
requestAnimationFrame(animate);
