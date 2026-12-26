/**
 * World Currency Monitor — Zero-Lag Deep Oceanic Telemetry Particle & Aura Globe
 * Engineered with the exact zero-lag architecture of Rupiah Performance:
 * - Pure 2D Canvas Orthographic 3D projection (zero Three.js / zero WebGL GPU switching)
 * - world-atlas countries-110m.json (~3.5k vertices) with precomputed Float32Array 3D unit vectors
 * - Batched Canvas fills (~8 draw calls/frame total instead of ~440)
 * - Offscreen-cached 4-stop sunlit oceanic sphere (#27A3CC -> #136E97 -> #083A58 -> #031727) + Fresnel rim
 * - Pre-baked glowing orb sprites stamped via drawImage() — zero per-particle gradients
 * - Local radiating particle aura + corona sparkles strictly contained inside the Globe Box & Cover
 * - Adaptive LOW_TIER & smart frame pacing (60FPS active drag/fly-to, calm 24FPS idle auto-spin, 0% off-screen)
 * - Full API compatibility with app.js
 */

import {
  USD_ORIGIN,
  NUM_TO_CURR,
  CURRENCY_GEO,
  fmtCoord,
  fmtNum,
  fmtPct,
  spcBucket,
  statusMeta,
  plainStatusSentence
} from './data.js?v=10';

const TOPO_URL = 'https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js';
const ATLAS_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json';

const DEG2RAD = Math.PI / 180;
const IS_EMBEDDED = (() => { try { return window.self !== window.top; } catch (_) { return true; } })();
const PREFERS_REDUCED_MOTION = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const IS_MOBILE = Boolean(
  (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) ||
  (navigator.maxTouchPoints > 1 && window.innerWidth < 1024)
);
const LOW_TIER =
  IS_MOBILE ||
  IS_EMBEDDED ||
  (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4) ||
  (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4) ||
  (navigator.connection && navigator.connection.saveData === true);

const GLOBE_DPR_CAP = IS_EMBEDDED ? 1.0 : LOW_TIER ? 1.0 : 1.15;
const AURA_DPR_CAP = LOW_TIER ? 0.5 : 0.65;
const AURA_COUNT = IS_EMBEDDED ? 14 : LOW_TIER ? 34 : 58;
const CORONA_COUNT = IS_EMBEDDED ? 6 : LOW_TIER ? 10 : 18;
const OCEAN_LIMIT = IS_EMBEDDED ? 16 : LOW_TIER ? 28 : 48;
const ORBIT_LIMIT = IS_EMBEDDED ? 8 : LOW_TIER ? 12 : 18;
const IDLE_FRAME_MS = LOW_TIER ? 32 : 16;
const ACTIVE_FRAME_MS = LOW_TIER ? 20 : 16;

function normalizeLon(lon) {
  let x = lon;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
}

function latLonToUnit(lat, lon) {
  const phi = lat * DEG2RAD;
  const lam = lon * DEG2RAD;
  const cp = Math.cos(phi);
  return [cp * Math.cos(lam), cp * Math.sin(lam), Math.sin(phi)];
}

function encodeRing(coords) {
  const len = coords.length;
  const vecs = new Float32Array(len * 3);
  let sx = 0, sy = 0, sz = 0;
  for (let i = 0; i < len; i++) {
    const [lon, lat] = coords[i];
    const [x, y, z] = latLonToUnit(lat, lon);
    vecs[i * 3] = x;
    vecs[i * 3 + 1] = y;
    vecs[i * 3 + 2] = z;
    sx += x; sy += y; sz += z;
  }
  const mag = Math.hypot(sx, sy, sz) || 1;
  return { vecs, count: len, cx: sx / mag, cy: sy / mag, cz: sz / mag };
}

/** Precompute graticule lines once */
const GRATICULE_LINES = (() => {
  const lines = [];
  for (let lat = -60; lat <= 60; lat += 30) {
    const pts = [];
    for (let lon = -180; lon <= 180; lon += 10) pts.push(latLonToUnit(lat, lon));
    const arr = new Float32Array(pts.length * 3);
    pts.forEach((p, i) => { arr[i * 3] = p[0]; arr[i * 3 + 1] = p[1]; arr[i * 3 + 2] = p[2]; });
    lines.push({ arr, count: pts.length });
  }
  for (let lon = -180; lon < 180; lon += 30) {
    const pts = [];
    for (let lat = -80; lat <= 80; lat += 10) pts.push(latLonToUnit(lat, lon));
    const arr = new Float32Array(pts.length * 3);
    pts.forEach((p, i) => { arr[i * 3] = p[0]; arr[i * 3 + 1] = p[1]; arr[i * 3 + 2] = p[2]; });
    lines.push({ arr, count: pts.length });
  }
  return lines;
})();

const USD_VEC = latLonToUnit(USD_ORIGIN.lat, USD_ORIGIN.lon);
const CURR_VEC_CACHE = new Map();
function getCurrVec(code) {
  if (CURR_VEC_CACHE.has(code)) return CURR_VEC_CACHE.get(code);
  const g = CURRENCY_GEO[code];
  if (!g) return null;
  const v = latLonToUnit(g[0], g[1]);
  CURR_VEC_CACHE.set(code, v);
  return v;
}

const ARC_CACHE = new Map();
function getArcVecs(targetCode) {
  if (ARC_CACHE.has(targetCode)) return ARC_CACHE.get(targetCode);
  const v2 = getCurrVec(targetCode);
  if (!v2) return null;
  const v1 = USD_VEC;
  const dot = Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
  const omega = Math.acos(dot);
  const sinO = Math.sin(omega);
  const steps = 22;
  const arr = new Float32Array((steps + 1) * 4);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let x, y, z;
    if (sinO < 0.001) {
      x = v1[0] * (1 - t) + v2[0] * t;
      y = v1[1] * (1 - t) + v2[1] * t;
      z = v1[2] * (1 - t) + v2[2] * t;
    } else {
      const a = Math.sin((1 - t) * omega) / sinO;
      const b = Math.sin(t * omega) / sinO;
      x = a * v1[0] + b * v2[0];
      y = a * v1[1] + b * v2[1];
      z = a * v1[2] + b * v2[2];
    }
    const len = Math.hypot(x, y, z) || 1;
    arr[i * 4] = x / len;
    arr[i * 4 + 1] = y / len;
    arr[i * 4 + 2] = z / len;
    arr[i * 4 + 3] = Math.sin(t * Math.PI);
  }
  const out = { arr, count: steps + 1 };
  ARC_CACHE.set(targetCode, out);
  return out;
}

/** Pre-baked glowing orb sprites (zero per-particle gradients!) */
function makeOrbSprite(innerHex, midRgba) {
  const s = 18;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0.5, s / 2, s / 2, s / 2);
  grad.addColorStop(0, innerHex);
  grad.addColorStop(0.35, midRgba);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return c;
}

function makeAuraSprite(coreHex, midRgba) {
  const s = 24;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0.4, s / 2, s / 2, s / 2);
  grad.addColorStop(0, coreHex);
  grad.addColorStop(0.24, midRgba);
  grad.addColorStop(0.58, midRgba.replace(/[\d.]+\)$/, '0.14)'));
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return c;
}

const ORBS = [
  makeOrbSprite('#FBEEF3', 'rgba(220, 148, 169, 0.74)'),
  makeOrbSprite('#FFFFFF', 'rgba(238, 235, 248, 0.66)'),
  makeOrbSprite('#EEEBF8', 'rgba(138, 129, 202, 0.72)')
];

const AURA_ORBS = [
  makeAuraSprite('#FBEEF3', 'rgba(220, 148, 169, 0.86)'),
  makeAuraSprite('#FFFFFF', 'rgba(238, 235, 248, 0.78)'),
  makeAuraSprite('#EEEBF8', 'rgba(138, 129, 202, 0.84)')
];

const OCEAN_PARTICLES = Array.from({ length: 72 }, (_, i) => {
  const s1 = Math.sin(i * 12.9898 + 1.1) * 43758.5453;
  const s2 = Math.sin((i + 77) * 78.233 + 0.7) * 19453.123;
  const s3 = Math.sin((i + 19) * 37.719) * 29481.41;
  const r1 = s1 - Math.floor(s1);
  const r2 = s2 - Math.floor(s2);
  const r3 = s3 - Math.floor(s3);
  const phi = (r1 - 0.5) * 136 * DEG2RAD;
  return {
    cosPhi: Math.cos(phi),
    sinPhi: Math.sin(phi),
    lon0: (r2 - 0.5) * Math.PI * 2,
    speed: 0.045 + r3 * 0.095,
    size: 4 + (i % 4) * 2.0,
    tone: i % 9 === 0 ? 1 : i % 13 === 0 ? 2 : 0
  };
});

const ORBIT_PARTICLES = Array.from({ length: 24 }, (_, i) => {
  const s1 = Math.sin(i * 91.7 + 2.3) * 15731.3;
  const r1 = s1 - Math.floor(s1);
  return {
    angle0: (i / 24) * Math.PI * 2 + r1 * 0.4,
    radiusFactor: 0.90 + (i % 5) * 0.022,
    speed: (i % 2 === 0 ? 1 : -1) * (0.04 + (i % 4) * 0.015),
    size: 3.5 + (i % 3) * 2.1,
    tone: i % 4 === 0 ? 1 : 0
  };
});

function createAuraParticle(i, randomLife = false) {
  const s1 = Math.sin(i * 19.31 + 0.7) * 43758.5453;
  const s2 = Math.sin(i * 47.73 + 2.1) * 29481.41;
  const s3 = Math.sin(i * 83.17 + 1.3) * 15731.3;
  const r1 = s1 - Math.floor(s1);
  const r2 = s2 - Math.floor(s2);
  const r3 = s3 - Math.floor(s3);
  return {
    angle: (i / AURA_COUNT) * Math.PI * 2 + (r1 - 0.5) * 0.30,
    life: randomLife ? r2 : 0,
    rate: 0.14 + r3 * 0.20,
    distFactor: 0.30 + r1 * 0.68,
    swirl: (i % 2 === 0 ? 1 : -1) * (0.06 + r2 * 0.14),
    size: 5.5 + r3 * 9.0,
    tone: i % 7 === 0 ? 1 : i % 11 === 0 ? 2 : 0,
    baseAlpha: 0.54 + r2 * 0.40
  };
}

const CORONA_PARTICLES = Array.from({ length: CORONA_COUNT }, (_, i) => {
  const s1 = Math.sin(i * 31.7 + 4.2) * 19453.12;
  const r1 = s1 - Math.floor(s1);
  return {
    angle0: (i / CORONA_COUNT) * Math.PI * 2 + r1 * 0.22,
    speed: (i % 2 === 0 ? 1 : -1) * (0.055 + r1 * 0.065),
    radiusOffset: 1.03 + (i % 5) * 0.032,
    pulseRate: 1.1 + r1 * 1.4,
    pulsePhase: r1 * Math.PI * 2,
    size: 6.5 + (i % 4) * 2.8,
    tone: i % 4 === 0 ? 1 : 0
  };
});

let sharedAtlasPromise = null;
function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-globe-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve();
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', reject, { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.dataset.globeSrc = src;
    s.addEventListener('load', () => { s.dataset.loaded = '1'; resolve(); }, { once: true });
    s.addEventListener('error', reject, { once: true });
    document.head.appendChild(s);
  });
}

function loadWorldFeatures() {
  if (sharedAtlasPromise) return sharedAtlasPromise;
  sharedAtlasPromise = Promise.all([
    window.topojson ? Promise.resolve() : loadScriptOnce(TOPO_URL),
    fetch(ATLAS_URL).then((r) => (r.ok ? r.json() : null))
  ])
    .then(([, topo]) => {
      if (!topo || !window.topojson || !topo.objects || !topo.objects.countries) return [];
      const feats = window.topojson.feature(topo, topo.objects.countries).features;
      const encoded = [];
      for (let i = 0; i < feats.length; i++) {
        const f = feats[i];
        if (!f || !f.geometry) continue;
        const idStr = String(f.id || '').padStart(3, '0');
        const code = NUM_TO_CURR[idStr] || null;
        const rings = [];
        if (f.geometry.type === 'Polygon') {
          for (const r of f.geometry.coordinates) if (r.length > 2) rings.push(encodeRing(r));
        } else if (f.geometry.type === 'MultiPolygon') {
          for (const poly of f.geometry.coordinates) {
            for (const r of poly) if (r.length > 2) rings.push(encodeRing(r));
          }
        }
        if (rings.length) encoded.push({ code, rings });
      }
      return encoded;
    })
    .catch(() => []);
  return sharedAtlasPromise;
}

function readGlobeTokens() {
  const cs = getComputedStyle(document.documentElement);
  const g = (v, fb) => (cs.getPropertyValue(v) || '').trim() || fb;
  return {
    ocean0: g('--globe-ocean-0', '#4A2B66'),
    ocean1: g('--globe-ocean-1', '#23173B'),
    ocean2: g('--globe-ocean-2', '#110C22'),
    ocean3: g('--globe-ocean-3', '#05070B'),
    grid: g('--globe-grid', 'rgba(214, 170, 224, 0.13)'),
    unmapped: g('--globe-land-unmapped', 'rgba(182, 111, 194, 0.19)'),
    dim: g('--globe-land-dim', 'rgba(156, 157, 161, 0.16)'),
    border: g('--globe-border', 'rgba(238, 235, 248, 0.22)'),
    usd: g('--globe-usd', 'rgba(236, 223, 241, 0.80)'),
    safe: g('--globe-safe', 'rgba(148, 154, 232, 0.56)'),
    warn: g('--globe-warn', 'rgba(235, 186, 148, 0.76)'),
    crit: g('--globe-crit', 'rgba(242, 114, 154, 0.88)'),
    fixed: g('--globe-fixed', 'rgba(148, 144, 170, 0.38)'),
    selected: g('--globe-selected', '#FFFFFF'),
    hover: g('--globe-hover', '#F5D6E8')
  };
}

function bucketNodeColor(bucket) {
  if (bucket === 'red') return '#F77EA3';
  if (bucket === 'orange') return '#F2C49B';
  if (bucket === 'pegged') return '#9E9AB3';
  return '#A5B0FF';
}

function forecastFill(delta) {
  const d = Number(delta) || 0;
  if (d >= 1.5) return 'rgba(242, 114, 154, 0.84)';
  if (d >= 0.3) return 'rgba(235, 186, 148, 0.74)';
  if (d <= -0.3) return 'rgba(148, 154, 232, 0.62)';
  return 'rgba(182, 111, 194, 0.24)';
}

export function createEditorialGlobe(containerId, options = {}) {
  const container = document.getElementById(containerId);
  if (!container) return null;

  const state = {
    destroyed: false,
    dark: document.documentElement.dataset.theme !== 'light',
    autoSpin: !PREFERS_REDUCED_MOTION && !IS_EMBEDDED,
    inView: true,
    tabVisible: !document.hidden,
    externalVisible: true,
    layerMode: 'spc',
    spcFilter: 'all',
    currencies: [],
    currMap: new Map(),
    selectedCode: 'IDR',
    hoveredCode: null,
    camLat: -4,
    camLon: 108,
    targetLat: null,
    targetLon: null,
    velLat: 0,
    velLon: 0,
    zoom: 1.0,
    targetZoom: 1.0,
    dragging: false,
    pointerMoved: false,
    lastX: 0,
    lastY: 0,
    idleTimer: 0,
    phase: 0,
    width: 360,
    height: 360,
    dpr: 1,
    auraW: 360,
    auraH: 360,
    auraDpr: 0.8,
    worldFeatures: null,
    fillBuckets: null,
    screenNodes: [],
    rafId: null,
    lastTs: performance.now(),
    lastDrawTs: 0,
    auraSkip: false,
    scrollPauseUntil: 0,
    auraParticles: Array.from({ length: AURA_COUNT }, (_, i) => createAuraParticle(i, true))
  };

  container.innerHTML = '';

  // 1. Local Aura Canvas (Strictly inside Globe Box & Cover — clipped by parent overflow:hidden!)
  const auraCanvas = document.createElement('canvas');
  auraCanvas.className = 'globe-aura-canvas-local';
  auraCanvas.setAttribute('aria-hidden', 'true');
  container.appendChild(auraCanvas);
  const auraCtx = auraCanvas.getContext('2d');

  // 2. Main Interactive 2D Canvas Globe (absolutely positioned to prevent ResizeObserver height loops!)
  const canvas = document.createElement('canvas');
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.zIndex = '2';
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.cursor = 'grab';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  // Offscreen static ocean + Fresnel rim caches (rebuilt ONLY on resize or theme change)
  const oceanCache = document.createElement('canvas');
  const rimCache = document.createElement('canvas');

  // Floating On-Globe Comparison Labels (Hidden on Cover via CSS, shown in Full Dashboard)
  const pinLayer = document.createElement('div');
  pinLayer.className = 'globe-pin-layer';
  pinLayer.setAttribute('aria-hidden', 'true');
  const usdLabelEl = document.createElement('div');
  usdLabelEl.className = 'globe-float-label globe-float-label--usd';
  usdLabelEl.innerHTML = `
    <span class="globe-float-label__dot" style="background:var(--cyan);"></span>
    <span class="globe-float-label__name">United States</span>
    <span class="globe-float-label__code">USD · Base</span>
  `;
  const selLabelEl = document.createElement('div');
  selLabelEl.className = 'globe-float-label globe-float-label--selected';
  pinLayer.appendChild(usdLabelEl);
  pinLayer.appendChild(selLabelEl);
  container.appendChild(pinLayer);

  // Zoom Controls (+ / -)
  const zoomWrap = document.createElement('div');
  zoomWrap.className = 'globe-zoom-stack';
  zoomWrap.innerHTML = `
    <button type="button" class="globe-zoom-btn" data-zoom="in" aria-label="Zoom in globe" title="Zoom in">+</button>
    <button type="button" class="globe-zoom-btn" data-zoom="out" aria-label="Zoom out globe" title="Zoom out">−</button>
  `;
  container.appendChild(zoomWrap);

  // Frosted Glass Hover Tooltip
  const tooltip = document.createElement('div');
  tooltip.className = 'globe-tooltip';
  tooltip.setAttribute('role', 'status');
  tooltip.setAttribute('aria-live', 'polite');
  container.appendChild(tooltip);

  function isCoverSlot() {
    return Boolean(container.closest('#cover-globe-mount'));
  }

  function updateSelectedLabelContent() {
    const code = state.selectedCode;
    const g = CURRENCY_GEO[code];
    const curr = state.currMap.get(code);
    if (!g) { selLabelEl.style.opacity = '0'; return; }
    const sm = curr ? statusMeta(curr.spc_status, curr.regime) : { label: 'Tracked', badgeClass: 'status-badge--safe', glyph: '●' };
    selLabelEl.innerHTML = `
      <span class="globe-float-label__dot" style="background:var(--accent-warm);"></span>
      <span class="globe-float-label__name">${g[3]}</span>
      <span class="globe-float-label__code">${code}</span>
      <span class="status-badge ${sm.badgeClass}" style="padding:0.08rem 0.42rem;font-size:0.62rem;">${sm.glyph} ${sm.label}</span>
    `;
  }

  function showTooltip(code, px, py) {
    const c = state.currMap.get(code);
    if (!c) { tooltip.classList.remove('is-visible'); return; }
    const g = CURRENCY_GEO[code];
    const sm = statusMeta(c.spc_status, c.regime);
    const country = g ? g[3] : (c.name || code);
    tooltip.innerHTML = `
      <div class="globe-tooltip__head">
        <div>
          <div class="globe-tooltip__title">${country} (${code})</div>
          <div class="globe-tooltip__sub">${g ? g[2] : (c.region || 'Global')}</div>
        </div>
        <span class="status-badge ${sm.badgeClass}">${sm.glyph} ${sm.label}</span>
      </div>
      <div class="globe-tooltip__grid">
        <div><span>1 USD Rate</span><strong class="mono">${fmtNum(c.spot)}</strong></div>
        <div><span>1-Day Move</span><strong class="mono">${fmtPct(c.chg_1d_pct)}</strong></div>
      </div>
      <div class="globe-tooltip__note">${plainStatusSentence(c)}</div>
    `;
    const cw = container.clientWidth || 360;
    const ch = container.clientHeight || 360;
    const tx = Math.max(10, Math.min(cw - 260, px + 14));
    const ty = Math.max(10, Math.min(ch - 140, py - 18));
    tooltip.style.left = `${tx}px`;
    tooltip.style.top = `${ty}px`;
    tooltip.classList.add('is-visible');
  }

  function hideTooltip() {
    tooltip.classList.remove('is-visible');
  }

  function buildStaticCaches() {
    const w = state.width;
    const h = state.height;
    const cx = w / 2;
    const cy = h / 2;
    const baseR = Math.min(w, h) * 0.485;
    const cw = Math.round(w * state.dpr);
    const ch = Math.round(h * state.dpr);
    const t = readGlobeTokens();

    // 1. Cached sunlit 4-stop oceanic sphere + bathymetry depth rings
    oceanCache.width = cw;
    oceanCache.height = ch;
    const octx = oceanCache.getContext('2d');
    octx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    octx.clearRect(0, 0, w, h);
    octx.beginPath();
    octx.arc(cx, cy, baseR, 0, Math.PI * 2);
    octx.clip();

    const grad = octx.createRadialGradient(
      cx - baseR * 0.22, cy - baseR * 0.26, baseR * 0.04,
      cx, cy, baseR * 1.06
    );
    grad.addColorStop(0, '#6E3E78');
    grad.addColorStop(0.24, t.ocean0);
    grad.addColorStop(0.54, t.ocean1);
    grad.addColorStop(0.84, t.ocean2);
    grad.addColorStop(1, t.ocean3);
    octx.fillStyle = grad;
    octx.fillRect(0, 0, w, h);

    // Subtle concentric depth rings (Vaultra mauve)
    octx.strokeStyle = 'rgba(214, 170, 224, 0.09)';
    octx.lineWidth = 1;
    for (let f = 0.26; f <= 0.88; f += 0.16) {
      octx.beginPath();
      octx.arc(cx, cy, baseR * f, 0, Math.PI * 2);
      octx.stroke();
    }

    // 2. Cached specular glass Fresnel rim (Vaultra luminous rose-mauve-white halo)
    rimCache.width = cw;
    rimCache.height = ch;
    const rctx = rimCache.getContext('2d');
    rctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    rctx.clearRect(0, 0, w, h);
    rctx.beginPath();
    rctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    rctx.clip();
    const rim = rctx.createRadialGradient(
      cx - baseR * 0.22, cy - baseR * 0.28, baseR * 0.48,
      cx, cy, baseR
    );
    rim.addColorStop(0, 'rgba(251, 238, 243, 0.09)');
    rim.addColorStop(0.60, 'rgba(0, 0, 0, 0)');
    rim.addColorStop(0.84, 'rgba(220, 148, 169, 0.20)');
    rim.addColorStop(0.93, 'rgba(214, 170, 224, 0.44)');
    rim.addColorStop(1, 'rgba(251, 238, 243, 0.74)');
    rctx.fillStyle = rim;
    rctx.fillRect(0, 0, w, h);
  }

  function rebuildFillBuckets() {
    if (!state.worldFeatures) return;
    const t = readGlobeTokens();
    const map = new Map();
    const addRing = (fill, ring) => {
      let arr = map.get(fill);
      if (!arr) { arr = []; map.set(fill, arr); }
      arr.push(ring);
    };

    for (let i = 0; i < state.worldFeatures.length; i++) {
      const feat = state.worldFeatures[i];
      const code = feat.code;
      const c = code ? state.currMap.get(code) : null;
      let fill = t.unmapped;
      if (code === 'USD') {
        fill = t.usd;
      } else if (code && code === state.selectedCode) {
        fill = t.selected;
      } else if (code && code === state.hoveredCode) {
        fill = t.hover;
      } else if (c) {
        const b = spcBucket(c);
        if (state.spcFilter !== 'all' && b !== state.spcFilter) {
          fill = t.dim;
        } else if (state.layerMode === 'forecast') {
          fill = c.regime === 'pegged' ? t.fixed : forecastFill(c.fc_30d_delta_pct);
        } else if (b === 'red') {
          fill = t.crit;
        } else if (b === 'orange') {
          fill = t.warn;
        } else if (b === 'pegged') {
          fill = t.fixed;
        } else {
          fill = t.safe;
        }
      }
      for (let r = 0; r < feat.rings.length; r++) {
        addRing(fill, feat.rings[r]);
      }
    }
    state.fillBuckets = Array.from(map.entries());
  }

  function getArcTargets() {
    const out = [];
    if (state.selectedCode && state.selectedCode !== 'USD') out.push(state.selectedCode);
    for (const maj of ['IDR', 'EUR', 'JPY', 'GBP', 'BRL']) {
      if (!out.includes(maj) && state.currMap.has(maj)) out.push(maj);
      if (out.length >= 5) break;
    }
    return out;
  }

  function renderAura(dt) {
    if (!auraCtx || state.auraW < 10 || state.auraH < 10) return;
    const w = state.auraW;
    const h = state.auraH;
    const cx = w / 2;
    const cy = h / 2;
    const baseR = Math.min(state.width, state.height) * 0.485;

    auraCtx.setTransform(state.auraDpr, 0, 0, state.auraDpr, 0, 0);
    auraCtx.clearRect(0, 0, w, h);

    // 0. Soft ambient Vaultra rose-mauve atmospheric glow behind globe
    const glowGrad = auraCtx.createRadialGradient(cx, cy, baseR * 0.68, cx, cy, baseR * 1.38);
    glowGrad.addColorStop(0, 'rgba(182, 111, 194, 0.18)');
    glowGrad.addColorStop(0.52, 'rgba(138, 129, 202, 0.08)');
    glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    auraCtx.fillStyle = glowGrad;
    auraCtx.fillRect(0, 0, w, h);

    // 1. Twinkling corona particles orbiting just outside the rim (static halo glow is handled in 0%-CPU CSS!)
    for (let i = 0; i < CORONA_PARTICLES.length; i++) {
      const cp = CORONA_PARTICLES[i];
      const ang = cp.angle0 + state.phase * cp.speed;
      const rr = baseR * cp.radiusOffset;
      const px = cx + Math.cos(ang) * rr;
      const py = cy + Math.sin(ang) * rr;
      const pulse = 0.45 + 0.55 * Math.sin(state.phase * cp.pulseRate + cp.pulsePhase);
      const sz = cp.size * (0.75 + pulse * 0.35);
      auraCtx.globalAlpha = 0.35 + pulse * 0.55;
      auraCtx.drawImage(AURA_ORBS[cp.tone], px - sz / 2, py - sz / 2, sz, sz);
    }

    // 3. Radiating aura particles drifting gently outward from the globe rim
    const hasCrit = state.currencies.some((c) => spcBucket(c) === 'red');
    for (let i = 0; i < state.auraParticles.length; i++) {
      const p = state.auraParticles[i];
      if (!PREFERS_REDUCED_MOTION) {
        p.life += dt * p.rate;
        if (p.life >= 1) {
          state.auraParticles[i] = createAuraParticle(i, false);
          continue;
        }
      }
      const easeOut = 1 - Math.pow(1 - p.life, 1.55);
      const dist = baseR * 0.98 + easeOut * baseR * p.distFactor;
      const ang = p.angle + p.swirl * p.life;
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      if (px < -16 || px > w + 16 || py < -16 || py > h + 16) continue;
      const fade = Math.sin(p.life * Math.PI);
      const alpha = fade * Math.sqrt(fade) * p.baseAlpha;
      if (alpha < 0.02) continue;
      const sz = p.size * (0.65 + (1 - p.life) * 0.45);
      const spriteIdx = p.tone === 2 && !hasCrit ? 0 : p.tone;
      auraCtx.globalAlpha = alpha;
      auraCtx.drawImage(AURA_ORBS[spriteIdx], px - sz / 2, py - sz / 2, sz, sz);
    }
    auraCtx.globalAlpha = 1;
  }

  function placeFloatLabel(elNode, vec, fx, fy, fz, rx, ry, ux, uy, uz, cx, cy, radius, w, h) {
    if (!vec || isCoverSlot()) {
      elNode.style.opacity = '0';
      return;
    }
    const depth = vec[0] * fx + vec[1] * fy + vec[2] * fz;
    if (depth < 0.06) {
      elNode.style.opacity = '0';
      return;
    }
    const sx = cx + radius * (vec[0] * rx + vec[1] * ry);
    const sy = cy - radius * (vec[0] * ux + vec[1] * uy + vec[2] * uz);
    const lx = Math.max(8, Math.min(w - 150, sx - 24));
    const ly = Math.max(8, Math.min(h - 34, sy - 28));
    elNode.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
    elNode.style.opacity = String(Math.min(1, 0.35 + depth * 0.95));
  }

  function renderFrame() {
    const w = state.width;
    const h = state.height;
    const cx = w / 2;
    const cy = h / 2;
    const baseR = Math.min(w, h) * 0.485;
    const radius = baseR * state.zoom;

    const p0 = state.camLat * DEG2RAD;
    const l0 = state.camLon * DEG2RAD;
    const sp0 = Math.sin(p0), cp0 = Math.cos(p0);
    const sl0 = Math.sin(l0), cl0 = Math.cos(l0);
    const fx = cp0 * cl0, fy = cp0 * sl0, fz = sp0;
    const rx = -sl0, ry = cl0;
    const ux = -sp0 * cl0, uy = -sp0 * sl0, uz = cp0;

    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 1. Cached 4-stop sunlit oceanic sphere
    ctx.drawImage(oceanCache, 0, 0, w, h);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx.clip();

    // 2. Graticule (1 batched stroke)
    ctx.strokeStyle = 'rgba(214, 170, 224, 0.11)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let g = 0; g < GRATICULE_LINES.length; g++) {
      const { arr, count } = GRATICULE_LINES[g];
      let started = false;
      for (let i = 0; i < count; i++) {
        const vx = arr[i * 3], vy = arr[i * 3 + 1], vz = arr[i * 3 + 2];
        if (vx * fx + vy * fy + vz * fz >= 0) {
          const sx = cx + radius * (vx * rx + vy * ry);
          const sy = cy - radius * (vx * ux + vy * uy + vz * uz);
          if (!started) { ctx.moveTo(sx, sy); started = true; } else ctx.lineTo(sx, sy);
        } else {
          started = false;
        }
      }
    }
    ctx.stroke();

    // 3. Single-pass batched country fills (~8 draw calls total!) with horizon limb clamping so landmasses NEVER vanish
    if (state.fillBuckets) {
      ctx.strokeStyle = 'rgba(235, 230, 255, 0.24)';
      ctx.lineWidth = 0.55;
      for (let b = 0; b < state.fillBuckets.length; b++) {
        const [fillStyle, rings] = state.fillBuckets[b];
        ctx.fillStyle = fillStyle;
        ctx.beginPath();
        let anyFilled = false;
        for (let r = 0; r < rings.length; r++) {
          const ring = rings[r];
          // Only fast-cull small back-hemisphere rings; large continents (Russia/Canada/USA/etc.) always test vertices
          if (ring.count < 24 && ring.cx * fx + ring.cy * fy + ring.cz * fz < -0.58) continue;
          const vecs = ring.vecs;
          let frontCount = 0;
          for (let k = 0; k < ring.count; k++) {
            const vx = vecs[k * 3], vy = vecs[k * 3 + 1], vz = vecs[k * 3 + 2];
            if (vx * fx + vy * fy + vz * fz > -0.02) {
              frontCount++;
              break;
            }
          }
          if (frontCount === 0) continue;

          // Project every vertex; back-side vertices clamp smoothly onto the sphere's circular horizon limb
          for (let k = 0; k < ring.count; k++) {
            const vx = vecs[k * 3], vy = vecs[k * 3 + 1], vz = vecs[k * 3 + 2];
            const depth = vx * fx + vy * fy + vz * fz;
            let px = vx * rx + vy * ry;
            let py = vx * ux + vy * uy + vz * uz;
            if (depth < 0) {
              const mag = Math.hypot(px, py) || 1;
              px /= mag;
              py /= mag;
            }
            const sx = cx + radius * px;
            const sy = cy - radius * py;
            if (k === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.closePath();
          anyFilled = true;
        }
        if (anyFilled) {
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    // 4. Swirling internal ocean particles (ultra-fast pre-baked sprite stamps)
    for (let i = 0; i < OCEAN_LIMIT; i++) {
      const p = OCEAN_PARTICLES[i];
      const lam = p.lon0 + state.phase * p.speed;
      const px = p.cosPhi * Math.cos(lam);
      const py = p.cosPhi * Math.sin(lam);
      const pz = p.sinPhi;
      const depth = px * fx + py * fy + pz * fz;
      if (depth < 0.04) continue;
      const sx = cx + radius * (px * rx + py * ry);
      const sy = cy - radius * (px * ux + py * uy + pz * uz);
      const sz = p.size * (0.7 + depth * 0.45);
      ctx.drawImage(ORBS[p.tone], sx - sz / 2, sy - sz / 2, sz, sz);
    }

    // 5. Outer orbital sparkles inside the lens rim
    for (let i = 0; i < ORBIT_LIMIT; i++) {
      const o = ORBIT_PARTICLES[i];
      const ang = o.angle0 + state.phase * o.speed;
      const rr = baseR * o.radiusFactor;
      const sx = cx + rr * Math.cos(ang);
      const sy = cy + rr * Math.sin(ang);
      ctx.drawImage(ORBS[o.tone], sx - o.size / 2, sy - o.size / 2, o.size, o.size);
    }

    // 6. Precomputed geodesic arcs + luminous traveling comets from USD
    const arcTargets = getArcTargets();
    for (let a = 0; a < arcTargets.length; a++) {
      const code = arcTargets[a];
      const arc = getArcVecs(code);
      if (!arc) continue;
      const c = state.currMap.get(code);
      const isAct = code === state.selectedCode;
      const isCrit = c && spcBucket(c) === 'red';
      const { arr, count } = arc;
      const liftAmp = isAct ? 0.14 : 0.088;

      ctx.beginPath();
      let started = false;
      for (let i = 0; i < count; i++) {
        const vx = arr[i * 4], vy = arr[i * 4 + 1], vz = arr[i * 4 + 2], lf = arr[i * 4 + 3];
        if (vx * fx + vy * fy + vz * fz > -0.14) {
          const rad = radius * (1 + lf * liftAmp);
          const sx = cx + rad * (vx * rx + vy * ry);
          const sy = cy - rad * (vx * ux + vy * uy + vz * uz);
          if (!started) { ctx.moveTo(sx, sy); started = true; } else ctx.lineTo(sx, sy);
        } else {
          started = false;
        }
      }
      ctx.strokeStyle = isAct
        ? 'rgba(255, 255, 255, 0.94)'
        : isCrit
          ? 'rgba(247, 126, 163, 0.78)'
          : 'rgba(214, 170, 224, 0.44)';
      ctx.lineWidth = isAct ? 1.8 : 1.0;
      ctx.stroke();

      // Traveling comet sprite
      const tPos = (state.phase * 0.30 + a * 0.21) % 1;
      const idx = Math.min(count - 1, Math.floor(tPos * count));
      const cvx = arr[idx * 4], cvy = arr[idx * 4 + 1], cvz = arr[idx * 4 + 2], clf = arr[idx * 4 + 3];
      if (cvx * fx + cvy * fy + cvz * fz > 0.02) {
        const rad = radius * (1 + clf * liftAmp);
        const sx = cx + rad * (cvx * rx + cvy * ry);
        const sy = cy - rad * (cvx * ux + cvy * uy + cvz * uz);
        const cSz = isAct ? 11 : 7.5;
        ctx.drawImage(isCrit ? ORBS[2] : ORBS[0], sx - cSz / 2, sy - cSz / 2, cSz, cSz);
      }
    }

    // 7. Interactive Currency Beacon Nodes (for crisp hover/click targeting)
    state.screenNodes = [];
    const cover = isCoverSlot();
    for (let i = 0; i < state.currencies.length; i++) {
      const c = state.currencies[i];
      const v = getCurrVec(c.code);
      if (!v) continue;
      const depth = v[0] * fx + v[1] * fy + v[2] * fz;
      if (depth < 0.04) continue;
      const sx = cx + radius * (v[0] * rx + v[1] * ry);
      const sy = cy - radius * (v[0] * ux + v[1] * uy + v[2] * uz);
      const b = spcBucket(c);
      const isSel = c.code === state.selectedCode;
      const isHov = c.code === state.hoveredCode;
      const isFocal = isSel || isHov || b === 'red' || c.code === 'IDR' || c.code === 'EUR' || c.code === 'JPY' || c.code === 'GBP';
      if (cover && !isFocal) continue;
      const r = isSel || isHov ? 4.8 : isFocal ? 3.2 : 1.9;
      let alpha = 0.45 + depth * 0.55;
      if (state.spcFilter !== 'all' && !isSel && b !== state.spcFilter) alpha *= 0.22;

      if (isSel && !cover) {
        const pulse = (state.phase * 0.85) % 1;
        ctx.beginPath();
        ctx.arc(sx, sy, r + pulse * 13, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(220, 148, 169, ${(1 - pulse) * 0.84})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      ctx.globalAlpha = alpha;
      ctx.fillStyle = isSel ? '#FFFFFF' : bucketNodeColor(b);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();

      if (isFocal) {
        ctx.strokeStyle = 'rgba(244, 251, 255, 0.90)';
        ctx.lineWidth = isSel ? 1.4 : 0.8;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      state.screenNodes.push({ code: c.code, x: sx, y: sy, r });
    }

    // 8. Cached specular glass Fresnel rim overlay
    ctx.drawImage(rimCache, 0, 0, w, h);
    ctx.restore();

    // Update floating comparison pills (Dashboard only — skip DOM writes on Cover for 60fps)
    if (!cover) {
      placeFloatLabel(usdLabelEl, USD_VEC, fx, fy, fz, rx, ry, ux, uy, uz, cx, cy, radius, w, h);
      placeFloatLabel(selLabelEl, getCurrVec(state.selectedCode), fx, fy, fz, rx, ry, ux, uy, uz, cx, cy, radius, w, h);
    }
  }

  function resize() {
    const rect = container.getBoundingClientRect();
    const w = Math.round(container.clientWidth || rect.width || 0);
    const h = Math.round(container.clientHeight || rect.height || 0);
    if (w < 80 || h < 80) return;

    const cap = w > 640 ? 1.0 : GLOBE_DPR_CAP;
    const nextDpr = Math.min(window.devicePixelRatio || 1, cap);
    if (state.sizedOnce && w === state.width && h === state.height && nextDpr === state.dpr) {
      return;
    }
    state.sizedOnce = true;
    state.width = w;
    state.height = h;
    if (isCoverSlot()) {
      state.zoom = 1.0;
      state.targetZoom = 1.0;
    }
    state.dpr = nextDpr;
    canvas.width = Math.round(w * state.dpr);
    canvas.height = Math.round(h * state.dpr);

    state.auraW = w + 96;
    state.auraH = h + 96;
    const maxDim = Math.max(state.auraW, state.auraH);
    const maxCap = IS_EMBEDDED ? 480 : 768;
    state.auraDpr = Math.min(window.devicePixelRatio || 1, AURA_DPR_CAP, maxCap / maxDim);
    auraCanvas.width = Math.max(1, Math.round(state.auraW * state.auraDpr));
    auraCanvas.height = Math.max(1, Math.round(state.auraH * state.auraDpr));

    buildStaticCaches();
    renderFrame();
    renderAura(0);
  }

  function pickNode(mx, my) {
    let best = null;
    let bestSq = 256;
    for (let i = state.screenNodes.length - 1; i >= 0; i--) {
      const n = state.screenNodes[i];
      const dx = mx - n.x;
      const dy = my - n.y;
      const dSq = dx * dx + dy * dy;
      const lim = Math.max(n.r + 7, 12);
      if (dSq < lim * lim && dSq < bestSq) {
        bestSq = dSq;
        best = n.code;
      }
    }
    return best;
  }

  function loop(ts) {
    if (state.destroyed || !state.tabVisible || !state.inView || !state.externalVisible) {
      state.rafId = null;
      return;
    }

    if (IS_MOBILE && ts < state.scrollPauseUntil) {
      state.lastTs = ts;
      state.rafId = requestAnimationFrame(loop);
      return;
    }

    const active =
      state.dragging ||
      state.targetLat !== null ||
      Math.hypot(state.velLon, state.velLat) > 0.02 ||
      Math.abs(state.targetZoom - state.zoom) > 0.005;

    const minInterval = active ? ACTIVE_FRAME_MS : IDLE_FRAME_MS;
    if (ts - state.lastDrawTs < minInterval) {
      state.rafId = requestAnimationFrame(loop);
      return;
    }
    state.lastDrawTs = ts;

    const dt = Math.min(0.06, Math.max(0.001, (ts - state.lastTs) / 1000));
    state.lastTs = ts;
    state.phase += dt;
    if (state.idleTimer > 0) state.idleTimer -= dt;

    state.zoom += (state.targetZoom - state.zoom) * Math.min(1, dt * 8);

    if (state.targetLat !== null && state.targetLon !== null && !state.dragging) {
      const dLon = normalizeLon(state.targetLon - state.camLon);
      const dLat = state.targetLat - state.camLat;
      state.camLon = normalizeLon(state.camLon + dLon * Math.min(1, dt * 5.0));
      state.camLat += dLat * Math.min(1, dt * 5.0);
      if (dLon * dLon + dLat * dLat < 0.12) {
        state.targetLat = null;
        state.targetLon = null;
      }
    } else if (!state.dragging) {
      if (state.velLon * state.velLon + state.velLat * state.velLat > 0.0005) {
        state.camLon = normalizeLon(state.camLon + state.velLon);
        state.camLat = Math.max(-72, Math.min(72, state.camLat + state.velLat));
        state.velLon *= 0.9;
        state.velLat *= 0.9;
      } else if (state.autoSpin && state.idleTimer <= 0) {
        state.camLon = normalizeLon(state.camLon + dt * 3.4);
      }
    }

    renderFrame();
    if ((state.auraSkip = !state.auraSkip)) {
      renderAura(dt * 2);
    }

    const moving =
      state.autoSpin ||
      state.dragging ||
      state.targetLat !== null ||
      Math.abs(state.targetZoom - state.zoom) > 0.004 ||
      Math.hypot(state.velLon, state.velLat) > 0.01;

    if (moving || !IS_EMBEDDED) {
      state.rafId = requestAnimationFrame(loop);
    } else {
      state.rafId = null;
    }
  }

  function ensureLoop() {
    if (!state.rafId && !state.destroyed && state.tabVisible && state.inView && state.externalVisible) {
      state.lastTs = performance.now();
      state.rafId = requestAnimationFrame(loop);
    }
  }

  function flyTo(lat, lon) {
    state.targetLat = Math.max(-68, Math.min(68, lat));
    state.targetLon = normalizeLon(lon);
    state.idleTimer = 4.5;
    ensureLoop();
  }

  // Pointer Interaction
  const onPointerDown = (e) => {
    state.dragging = true;
    state.pointerMoved = false;
    state.targetLat = null;
    state.targetLon = null;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    state.velLat = 0;
    state.velLon = 0;
    canvas.style.cursor = 'grabbing';
    canvas.setPointerCapture?.(e.pointerId);
    ensureLoop();
  };

  const onPointerMove = (e) => {
    const rect = canvas.getBoundingClientRect();
    if (state.dragging) {
      const dx = e.clientX - state.lastX;
      const dy = e.clientY - state.lastY;
      if (dx * dx + dy * dy > 4) state.pointerMoved = true;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      const sens = 0.28 / state.zoom;
      state.camLon = normalizeLon(state.camLon - dx * sens);
      state.camLat = Math.max(-72, Math.min(72, state.camLat + dy * sens));
      state.velLon = -dx * sens * 0.6;
      state.velLat = dy * sens * 0.6;
      state.idleTimer = 3.2;
      hideTooltip();
      return;
    }
    if (e.pointerType === 'touch') return;
    const mx = ((e.clientX - rect.left) / (rect.width || state.width)) * state.width;
    const my = ((e.clientY - rect.top) / (rect.height || state.height)) * state.height;
    const hit = pickNode(mx, my);
    if (hit !== state.hoveredCode) {
      state.hoveredCode = hit;
      rebuildFillBuckets();
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      renderFrame();
    }
    if (hit) showTooltip(hit, e.clientX - rect.left, e.clientY - rect.top);
    else hideTooltip();
  };

  const onPointerUp = (e) => {
    if (!state.dragging) return;
    state.dragging = false;
    canvas.style.cursor = 'grab';
    canvas.releasePointerCapture?.(e.pointerId);
    if (!state.pointerMoved) {
      const rect = canvas.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / (rect.width || state.width)) * state.width;
      const my = ((e.clientY - rect.top) / (rect.height || state.height)) * state.height;
      const hit = pickNode(mx, my);
      if (hit && typeof options.onSelectCurrency === 'function') {
        options.onSelectCurrency(hit, true);
      }
    }
  };

  const onPointerLeave = () => {
    if (state.hoveredCode) {
      state.hoveredCode = null;
      rebuildFillBuckets();
      renderFrame();
    }
    hideTooltip();
  };

  const onWheel = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const maxZ = IS_MOBILE ? 1.35 : 1.65;
    state.targetZoom = Math.max(0.82, Math.min(maxZ, state.targetZoom + (e.deltaY < 0 ? 0.12 : -0.12)));
    state.idleTimer = 2.8;
    ensureLoop();
  };

  zoomWrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-zoom]');
    if (!btn) return;
    const maxZ = IS_MOBILE ? 1.35 : 1.65;
    state.targetZoom = Math.max(0.82, Math.min(maxZ, state.targetZoom + (btn.dataset.zoom === 'in' ? 0.18 : -0.18)));
    state.idleTimer = 2.8;
    ensureLoop();
  });

  const onVisibility = () => {
    state.tabVisible = !document.hidden;
    if (state.tabVisible && state.inView && state.externalVisible) ensureLoop();
  };

  const onMessage = (ev) => {
    const d = ev.data;
    if (!d || d.type !== 'portfolio-embed-visibility') return;
    state.externalVisible = Boolean(d.visible);
    if (state.externalVisible && state.tabVisible && state.inView) {
      renderFrame();
      renderAura(0);
      ensureLoop();
    } else if (!state.externalVisible && state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
  };

  const onScroll = () => {
    if (IS_MOBILE) state.scrollPauseUntil = performance.now() + 200;
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('message', onMessage);
  window.addEventListener('scroll', onScroll, { passive: true });

  const ro = new ResizeObserver(() => resize());
  ro.observe(container);

  const io = new IntersectionObserver(
    (entries) => {
      state.inView = entries.some((en) => en.isIntersecting);
      if (state.inView) ensureLoop();
    },
    { threshold: 0.04 }
  );
  io.observe(container);

  // Initial size & lazy world-atlas boot
  resize();
  loadWorldFeatures().then((feats) => {
    if (state.destroyed) return;
    state.worldFeatures = feats;
    rebuildFillBuckets();
    renderFrame();
    renderAura(0);
    ensureLoop();
  });

  return {
    setCurrencies(list) {
      state.currencies = list || [];
      state.currMap = new Map(state.currencies.map((c) => [c.code, c]));
      updateSelectedLabelContent();
      rebuildFillBuckets();
      renderFrame();
      ensureLoop();
    },
    focusCurrency(code, pauseSpin = false, zoomIn = false) {
      state.selectedCode = code;
      state.hoveredCode = null;
      hideTooltip();
      updateSelectedLabelContent();
      rebuildFillBuckets();
      const g = CURRENCY_GEO[code];
      if (g) {
        if (pauseSpin) state.autoSpin = false;
        flyTo(g[0], g[1]);
        if (zoomIn && !isCoverSlot()) {
          state.targetZoom = IS_MOBILE ? 1.26 : 1.44;
        }
      } else {
        renderFrame();
      }
      return g ? { lat: g[0], lon: g[1], city: g[2], country: g[3], region: g[4], coordStr: fmtCoord(g[0], g[1]) } : null;
    },
    resetView() {
      state.targetZoom = 1.0;
      state.idleTimer = 3.0;
      const g = CURRENCY_GEO[state.selectedCode];
      if (g) flyTo(g[0], g[1]);
      else flyTo(6, 100);
      ensureLoop();
    },
    setLayerMode(mode) {
      state.layerMode = mode === 'forecast' ? 'forecast' : 'spc';
      rebuildFillBuckets();
      renderFrame();
    },
    setSpcFilter(bucket) {
      state.spcFilter = bucket || 'all';
      rebuildFillBuckets();
      renderFrame();
    },
    setAutoSpin(flag) {
      state.autoSpin = Boolean(flag);
      if (state.autoSpin) {
        state.targetLat = null;
        state.targetLon = null;
        state.idleTimer = 0;
        ensureLoop();
      }
    },
    getAutoSpin() {
      return state.autoSpin;
    },
    setTheme(isDarkMode) {
      state.dark = Boolean(isDarkMode);
      requestAnimationFrame(() => {
        buildStaticCaches();
        rebuildFillBuckets();
        renderFrame();
        renderAura(0);
      });
    },
    resize() {
      requestAnimationFrame(() => resize());
    },
    getGeo(code) {
      const g = CURRENCY_GEO[code];
      return g ? { lat: g[0], lon: g[1], city: g[2], country: g[3], region: g[4], coordStr: fmtCoord(g[0], g[1]) } : null;
    },
    destroy() {
      state.destroyed = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      ro.disconnect();
      io.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('message', onMessage);
      window.removeEventListener('scroll', onScroll);
    }
  };
}
