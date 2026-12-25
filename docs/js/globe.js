/**
 * World Currency Monitor — Deep Oceanic Telemetry Lens Globe (Canvas 2D)
 * Unified visual architecture matching Rupiah SDR Observatory:
 * - Zero Three.js dependency (lazy-loads only TopoJSON + world-atlas)
 * - Luminous radial ocean lens, bathymetric rings, rotating cyan radar sweep,
 *   shimmering stream particles, real country polygons, elevated glowing
 *   geodesic arcs with animated telemetry pulses, and metallic-amber + cyan bezel collar
 * - Full API compatibility with app.js (setCurrencies, focusCurrency, setLayerMode,
 *   setSpcFilter, setAutoSpin, getAutoSpin, setTheme, resize, getGeo, destroy)
 * - Optimized embed mode: 110m atlas first, DPR capped at 1, autoSpin off by default,
 *   and on-demand rAF loop that drops to 0% CPU when settled.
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
const ATLAS_URL_50M = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json';
const ATLAS_URL_110M = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json';

const IS_EMBEDDED = (() => {
  try { return window.self !== window.top; } catch (_) { return true; }
})();
const PREFERS_REDUCED_MOTION = Boolean(
  window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

const DEG2RAD = Math.PI / 180;
const toRad = (deg) => deg * DEG2RAD;

function normalizeLon(lon) {
  let x = lon;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
}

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

let sharedAtlasPromise = null;
function loadWorldFeatures() {
  if (sharedAtlasPromise) return sharedAtlasPromise;
  sharedAtlasPromise = (async () => {
    await loadScriptOnce(TOPO_URL);
    const primary = IS_EMBEDDED ? ATLAS_URL_110M : ATLAS_URL_50M;
    const fallback = IS_EMBEDDED ? ATLAS_URL_50M : ATLAS_URL_110M;
    let resp = await fetch(primary).catch(() => null);
    if (!resp || !resp.ok) resp = await fetch(fallback);
    if (!resp.ok) throw new Error(`Atlas HTTP ${resp.status}`);
    const topo = await resp.json();
    const fc = window.topojson.feature(topo, topo.objects.countries);
    return fc.features.map((f) => {
      const id = String(f.id ?? '').padStart(3, '0');
      const code = NUM_TO_CURR[id] || null;
      const geom = f.geometry;
      let rings = [];
      if (geom && geom.type === 'Polygon') {
        rings = [geom.coordinates[0]];
      } else if (geom && geom.type === 'MultiPolygon') {
        rings = geom.coordinates.map((p) => p[0]);
      }
      return { id, code, rings };
    });
  })().catch(() => null);
  return sharedAtlasPromise;
}

function orthoProject(lat, lon, lat0, lon0, radius, cx, cy) {
  const phi = toRad(lat);
  const lam = toRad(lon);
  const phi0 = toRad(lat0);
  const lam0 = toRad(lon0);
  const dLam = lam - lam0;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const cosPhi0 = Math.cos(phi0);
  const sinPhi0 = Math.sin(phi0);
  const cosDLam = Math.cos(dLam);
  const cosC = sinPhi0 * sinPhi + cosPhi0 * cosPhi * cosDLam;
  return {
    x: cx + radius * cosPhi * Math.sin(dLam),
    y: cy - radius * (cosPhi0 * sinPhi - sinPhi0 * cosPhi * cosDLam),
    visible: cosC >= 0,
    depth: cosC
  };
}

function greatCirclePoints(lat1, lon1, lat2, lon2, steps = 32) {
  const p1 = toRad(lat1), l1 = toRad(lon1);
  const p2 = toRad(lat2), l2 = toRad(lon2);
  const v1 = [Math.cos(p1) * Math.cos(l1), Math.cos(p1) * Math.sin(l1), Math.sin(p1)];
  const v2 = [Math.cos(p2) * Math.cos(l2), Math.cos(p2) * Math.sin(l2), Math.sin(p2)];
  const dot = Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
  const omega = Math.acos(dot);
  const sinO = Math.sin(omega);
  const out = [];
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
    out.push({
      lat: Math.asin(z / len) / DEG2RAD,
      lon: Math.atan2(y / len, x / len) / DEG2RAD,
      t
    });
  }
  return out;
}

const STREAM_PARTICLES = Array.from({ length: 120 }, (_, i) => {
  const s1 = Math.sin(i * 12.9898) * 43758.5453;
  const r1 = s1 - Math.floor(s1);
  const s2 = Math.sin((i + 77) * 78.233) * 19453.123;
  const r2 = s2 - Math.floor(s2);
  return {
    lat: (r1 - 0.5) * 130,
    lon: (r2 - 0.5) * 360,
    speed: 0.03 + (i % 7) * 0.008,
    alpha: 0.14 + (i % 5) * 0.04,
    size: 0.8 + (i % 3) * 0.4
  };
});

export function createEditorialGlobe(containerId, options = {}) {
  const container = document.getElementById(containerId);
  if (!container) return null;

  const isCoarsePointer = Boolean(
    window.matchMedia && window.matchMedia('(pointer: coarse)').matches
  );

  // Clean container & set up canvas + tooltip + zoom controls
  container.innerHTML = '';

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'Interactive oceanic globe tracking 150 world currencies against USD');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.cursor = 'grab';
  canvas.style.position = 'relative';
  canvas.style.zIndex = '2';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  const tooltip = document.createElement('div');
  tooltip.className = 'globe-tooltip';
  tooltip.setAttribute('role', 'status');
  tooltip.setAttribute('aria-live', 'polite');
  container.appendChild(tooltip);

  const zoomWrap = document.createElement('div');
  zoomWrap.className = 'globe-zoom-stack';
  zoomWrap.innerHTML = `
    <button type="button" class="globe-zoom-btn" data-zoom="in" aria-label="Zoom in globe">+</button>
    <button type="button" class="globe-zoom-btn" data-zoom="out" aria-label="Zoom out globe">−</button>
  `;
  container.appendChild(zoomWrap);

  const ctx = canvas.getContext('2d');

  const state = {
    currencies: [],
    currMap: new Map(),
    selectedCode: 'IDR',
    hoveredCode: null,
    tappedCode: null,
    layerMode: 'spc', // 'spc' | 'forecast'
    spcFilter: 'all', // 'all' | 'safe' | 'orange' | 'red' | 'pegged'
    autoSpin: !PREFERS_REDUCED_MOTION && !IS_EMBEDDED,
    camLat: 4,
    camLon: 98,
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
    features: null,
    screenNodes: [],
    inView: true,
    tabVisible: !document.hidden,
    destroyed: false,
    rafId: null,
    lastTs: performance.now(),
    width: 360,
    height: 360,
    dpr: IS_EMBEDDED ? 1 : Math.min(window.devicePixelRatio || 1, 2)
  };

  const isCoverMounted = () => Boolean(container.closest('#cover-globe-mount'));

  function bucketColor(bucket, alpha) {
    if (bucket === 'red') return `rgba(255, 116, 102, ${alpha})`;
    if (bucket === 'orange') return `rgba(245, 185, 113, ${alpha})`;
    if (bucket === 'pegged') return `rgba(94, 124, 143, ${alpha})`;
    return `rgba(94, 234, 212, ${alpha})`;
  }

  function bucketNodeColor(bucket) {
    if (bucket === 'red') return '#FF7466';
    if (bucket === 'orange') return '#F5B971';
    if (bucket === 'pegged') return '#7A99AB';
    return '#5EEAD4';
  }

  function forecastColor(deltaPct, alpha) {
    const d = Number(deltaPct) || 0;
    if (d <= -1.0) return `rgba(94, 234, 212, ${alpha})`;
    if (d < 0.25) return `rgba(107, 224, 255, ${alpha})`;
    if (d < 1.5) return `rgba(245, 185, 113, ${alpha})`;
    return `rgba(255, 116, 102, ${alpha})`;
  }

  function polygonFill(code) {
    if (!code) return 'rgba(13, 62, 88, 0.42)';
    if (code === state.selectedCode) return 'rgba(155, 238, 255, 0.72)';
    if (code === state.hoveredCode) return 'rgba(107, 224, 255, 0.56)';
    if (code === 'USD') return 'rgba(107, 224, 255, 0.46)';
    const c = state.currMap.get(code);
    if (!c) return 'rgba(13, 62, 88, 0.36)';

    const b = spcBucket(c);
    if (state.spcFilter !== 'all' && b !== state.spcFilter) {
      return 'rgba(11, 46, 68, 0.24)';
    }
    if (state.layerMode === 'forecast') {
      return forecastColor(c.fc_30d_delta_pct, 0.46);
    }
    if (b === 'red') return 'rgba(255, 116, 102, 0.58)';
    if (b === 'orange') return 'rgba(245, 185, 113, 0.44)';
    if (b === 'pegged') return 'rgba(94, 124, 143, 0.34)';
    return 'rgba(94, 234, 212, 0.30)';
  }

  function getArcTargets() {
    const out = [];
    const seen = new Set();
    const pushCode = (code) => {
      if (!code || seen.has(code) || !CURRENCY_GEO[code]) return;
      seen.add(code);
      out.push(code);
    };

    pushCode(state.selectedCode);
    ['IDR', 'EUR', 'JPY', 'GBP'].forEach(pushCode);

    const topAlerts = [...state.currencies]
      .filter((c) => c.regime === 'active' && (c.spc_status === 'Action (±3σ)' || c.spc_status === 'Warning (±2σ)'))
      .sort((a, b) => Math.abs(b.latest_z || 0) - Math.abs(a.latest_z || 0))
      .slice(0, 3);
    topAlerts.forEach((c) => pushCode(c.code));
    return out;
  }

  function hideTooltip() {
    tooltip.classList.remove('is-visible', 'globe-tooltip--interactive');
    state.tappedCode = null;
  }

  function renderTooltip(code, mx, my, interactive) {
    const c = state.currMap.get(code);
    const geo = CURRENCY_GEO[code];
    if (!c || !geo) {
      hideTooltip();
      return;
    }
    const meta = statusMeta(c.spc_status, c.regime);
    const spotStr = fmtNum(c.spot, c.digits || 4);
    const fcStr = fmtPct(c.fc_30d_delta_pct, true);
    const deltaCls = Number(c.fc_30d_delta_pct) > 0.25 ? 'delta-pos' : Number(c.fc_30d_delta_pct) < -0.25 ? 'delta-neg' : 'delta-flat';
    const note = plainStatusSentence(c);

    tooltip.innerHTML = `
      <div class="globe-tooltip__head">
        <div>
          <div class="globe-tooltip__country">${geo[3]}</div>
          <div class="globe-tooltip__sub">${geo[2]} · <span class="mono">${code}</span></div>
        </div>
        <span class="status-badge ${meta.badgeClass}">
          <span class="status-badge__glyph" aria-hidden="true">${meta.glyph}</span>${meta.short}
        </span>
      </div>
      <div class="globe-tooltip__grid">
        <div>
          <div class="globe-tooltip__k">Spot (vs USD)</div>
          <div class="globe-tooltip__v mono">${spotStr}</div>
        </div>
        <div>
          <div class="globe-tooltip__k">30d Outlook</div>
          <div class="globe-tooltip__v mono ${deltaCls}">${fcStr}</div>
        </div>
      </div>
      <div class="globe-tooltip__note">${note}</div>
      ${interactive ? '<div class="globe-tooltip__note" style="margin-top:0.35rem;color:var(--accent-text);font-weight:600;">Tap again to open full charts →</div>' : ''}
    `;

    const cw = state.width || 360;
    const ch = state.height || 360;
    const tw = 248;
    const th = 148;
    const left = Math.max(12, Math.min(cw - tw - 12, mx + 14));
    const top = Math.max(12, Math.min(ch - th - 12, my - 18));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
    tooltip.classList.toggle('globe-tooltip--interactive', Boolean(interactive));
    tooltip.classList.add('is-visible');
  }

  function pickNode(mx, my) {
    let bestCode = null;
    let bestDist = 16;
    for (let i = state.screenNodes.length - 1; i >= 0; i--) {
      const n = state.screenNodes[i];
      const d = Math.hypot(mx - n.x, my - n.y);
      if (d < Math.max(n.r + 6, 11) && d < bestDist) {
        bestDist = d;
        bestCode = n.code;
      }
    }
    return bestCode;
  }

  function renderFrame() {
    if (!ctx || state.destroyed) return;
    const w = state.width;
    const h = state.height;
    const cx = w / 2;
    const cy = h / 2;
    const cover = isCoverMounted();
    const baseR = Math.min(w, h) * (cover ? 0.455 : 0.44);
    const radius = baseR * state.zoom;

    ctx.save();
    ctx.scale(state.dpr, state.dpr);
    ctx.clearRect(0, 0, w, h);

    // Outer ambient oceanic glow behind the collar ring
    const halo = ctx.createRadialGradient(cx, cy, baseR * 0.78, cx, cy, baseR * 1.18);
    halo.addColorStop(0, 'rgba(44, 174, 224, 0.24)');
    halo.addColorStop(0.55, 'rgba(12, 74, 104, 0.14)');
    halo.addColorStop(1, 'rgba(3, 11, 18, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 1.18, 0, Math.PI * 2);
    ctx.fill();

    // Subtle rotating outer dashed HUD ring (matches Rupiah SDR Observatory)
    if (!cover) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(state.phase * 0.08);
      ctx.setLineDash([4, 9]);
      ctx.strokeStyle = 'rgba(140, 224, 250, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, baseR * 1.075, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.rotate(-state.phase * 0.14);
      ctx.strokeStyle = 'rgba(212, 166, 106, 0.36)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 4; i++) {
        const a0 = i * (Math.PI / 2) + 0.18;
        ctx.beginPath();
        ctx.arc(0, 0, baseR * 1.045, a0, a0 + 0.56);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Metallic-amber & cyan conic collar ring bezel
    const bezelR = baseR + (cover ? 3.5 : 5);
    let bezelStroke = 'rgba(107, 224, 255, 0.45)';
    if (typeof ctx.createConicGradient === 'function') {
      const cg = ctx.createConicGradient(0.4, cx, cy);
      cg.addColorStop(0.00, 'rgba(212, 166, 106, 0.72)');
      cg.addColorStop(0.18, 'rgba(107, 224, 255, 0.38)');
      cg.addColorStop(0.35, 'rgba(255, 255, 255, 0.28)');
      cg.addColorStop(0.54, 'rgba(212, 166, 106, 0.64)');
      cg.addColorStop(0.76, 'rgba(56, 189, 248, 0.32)');
      cg.addColorStop(1.00, 'rgba(212, 166, 106, 0.72)');
      bezelStroke = cg;
    }
    ctx.strokeStyle = bezelStroke;
    ctx.lineWidth = cover ? 3 : 4.5;
    ctx.beginPath();
    ctx.arc(cx, cy, bezelR, 0, Math.PI * 2);
    ctx.stroke();

    // Clip inside circular oceanic lens
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx.clip();

    // Deep luminous ocean base gradient (matches Rupiah SDR Observatory)
    const oceanGrad = ctx.createRadialGradient(
      cx - baseR * 0.22,
      cy - baseR * 0.24,
      baseR * 0.08,
      cx,
      cy,
      baseR * 1.1
    );
    oceanGrad.addColorStop(0, '#27a3cc');
    oceanGrad.addColorStop(0.32, '#136e97');
    oceanGrad.addColorStop(0.68, '#083a58');
    oceanGrad.addColorStop(1, '#031727');
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, 0, w, h);

    // Concentric bathymetric rings
    ctx.strokeStyle = 'rgba(165, 243, 252, 0.08)';
    ctx.lineWidth = 1;
    for (let f = 0.28; f <= 0.88; f += 0.2) {
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * f, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Gentle rotating cyan radar sweep arc
    const sweepAngle = (state.phase * 0.42) % (Math.PI * 2);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(sweepAngle);
    const sweepGrad = ctx.createLinearGradient(0, 0, baseR, 0);
    sweepGrad.addColorStop(0, 'rgba(140, 238, 255, 0.0)');
    sweepGrad.addColorStop(0.7, 'rgba(140, 238, 255, 0.08)');
    sweepGrad.addColorStop(1, 'rgba(140, 238, 255, 0.16)');
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, baseR, -0.42, 0);
    ctx.closePath();
    ctx.fillStyle = sweepGrad;
    ctx.fill();
    ctx.restore();

    // Shimmering latitude ocean stream particles
    for (let i = 0; i < STREAM_PARTICLES.length; i++) {
      const p = STREAM_PARTICLES[i];
      const lon = normalizeLon(p.lon + state.phase * p.speed * 18);
      const pr = orthoProject(p.lat, lon, state.camLat, state.camLon, radius, cx, cy);
      if (!pr.visible) continue;
      ctx.fillStyle = `rgba(186, 242, 255, ${p.alpha * (0.35 + pr.depth * 0.65)})`;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // Spherical latitude / longitude graticule
    ctx.strokeStyle = 'rgba(170, 236, 255, 0.11)';
    ctx.lineWidth = 0.7;
    for (let lat = -60; lat <= 60; lat += 30) {
      ctx.beginPath();
      let started = false;
      for (let lon = -180; lon <= 180; lon += 6) {
        const pr = orthoProject(lat, lon, state.camLat, state.camLon, radius, cx, cy);
        if (pr.visible) {
          if (!started) { ctx.moveTo(pr.x, pr.y); started = true; }
          else ctx.lineTo(pr.x, pr.y);
        } else {
          started = false;
        }
      }
      ctx.stroke();
    }
    for (let lon = -180; lon < 180; lon += 30) {
      ctx.beginPath();
      let started = false;
      for (let lat = -85; lat <= 85; lat += 5) {
        const pr = orthoProject(lat, lon, state.camLat, state.camLon, radius, cx, cy);
        if (pr.visible) {
          if (!started) { ctx.moveTo(pr.x, pr.y); started = true; }
          else ctx.lineTo(pr.x, pr.y);
        } else {
          started = false;
        }
      }
      ctx.stroke();
    }

    // Real TopoJSON country polygons
    if (state.features) {
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = 'rgba(198, 244, 255, 0.24)';
      for (let i = 0; i < state.features.length; i++) {
        const feat = state.features[i];
        ctx.fillStyle = polygonFill(feat.code);
        for (let r = 0; r < feat.rings.length; r++) {
          const ring = feat.rings[r];
          let visibleCount = 0;
          ctx.beginPath();
          let started = false;
          for (let k = 0; k < ring.length; k++) {
            const [lon, lat] = ring[k];
            const pr = orthoProject(lat, lon, state.camLat, state.camLon, radius, cx, cy);
            if (pr.visible) {
              visibleCount++;
              if (!started) { ctx.moveTo(pr.x, pr.y); started = true; }
              else ctx.lineTo(pr.x, pr.y);
            } else {
              if (started) ctx.lineTo(pr.x, pr.y);
              started = false;
            }
          }
          if (visibleCount > 1) {
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
        }
      }
    }

    // Elevated glowing geodesic arcs from USD_ORIGIN to selected, major, and top-alert currencies
    const arcTargets = getArcTargets();
    arcTargets.forEach((code, idx) => {
      const geo = CURRENCY_GEO[code];
      if (!geo) return;
      const c = state.currMap.get(code);
      const bucket = c ? spcBucket(c) : 'safe';
      const isSelected = code === state.selectedCode;
      const isCrit = bucket === 'red';
      const pts = greatCirclePoints(USD_ORIGIN.lat, USD_ORIGIN.lon, geo[0], geo[1], 32);

      ctx.beginPath();
      let started = false;
      for (const pt of pts) {
        const lift = 1 + Math.sin(pt.t * Math.PI) * (isSelected ? 0.14 : 0.085);
        const pr = orthoProject(pt.lat, pt.lon, state.camLat, state.camLon, radius * lift, cx, cy);
        if (pr.depth > -0.15) {
          if (!started) { ctx.moveTo(pr.x, pr.y); started = true; }
          else ctx.lineTo(pr.x, pr.y);
        } else {
          started = false;
        }
      }
      ctx.strokeStyle = isSelected
        ? 'rgba(255, 255, 255, 0.92)'
        : isCrit
          ? 'rgba(255, 134, 116, 0.62)'
          : 'rgba(130, 232, 255, 0.45)';
      ctx.lineWidth = isSelected ? 1.85 : 1.05;
      ctx.stroke();

      // Animated telemetry pulse traveling along the arc
      const pulseT = (state.phase * 0.34 + idx * 0.19) % 1;
      const ppt = pts[Math.min(pts.length - 1, Math.floor(pulseT * pts.length))];
      const lift = 1 + Math.sin(ppt.t * Math.PI) * (isSelected ? 0.14 : 0.085);
      const ppr = orthoProject(ppt.lat, ppt.lon, state.camLat, state.camLon, radius * lift, cx, cy);
      if (ppr.depth > 0.02) {
        ctx.fillStyle = isCrit ? '#FF9F94' : '#C8F6FF';
        ctx.beginPath();
        ctx.arc(ppr.x, ppr.y, isSelected ? 2.6 : 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // 150 Currency Beacon Nodes (plus USD anchor)
    state.screenNodes = [];
    const drawNode = (code, lat, lon, c, isUsdAnchor = false) => {
      const pr = orthoProject(lat, lon, state.camLat, state.camLon, radius, cx, cy);
      if (!pr.visible) return;
      const bucket = isUsdAnchor ? 'usd' : spcBucket(c);
      const isSelected = code === state.selectedCode;
      const isHovered = code === state.hoveredCode;
      const isMajor = code === 'IDR' || code === 'EUR' || code === 'JPY' || code === 'GBP';
      const isFocal = isUsdAnchor || isSelected || isHovered || isMajor || bucket === 'red';

      let r = isFocal ? 3.8 : 2.2;
      if (isUsdAnchor || isSelected || isHovered) r = Math.max(r, 5.2);

      let alpha = 0.46 + pr.depth * 0.54;
      if (state.spcFilter !== 'all' && !isUsdAnchor && !isSelected && bucket !== state.spcFilter) {
        alpha *= 0.22;
      }

      // Pulsing ring on selected & USD anchor
      if (isSelected || isUsdAnchor) {
        const pulse = (state.phase * 0.85 + (isUsdAnchor ? 0.45 : 0)) % 1;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, r + pulse * 14, 0, Math.PI * 2);
        ctx.strokeStyle = isUsdAnchor
          ? `rgba(107, 224, 255, ${(1 - pulse) * 0.78})`
          : bucket === 'red'
            ? `rgba(255, 116, 102, ${(1 - pulse) * 0.82})`
            : `rgba(155, 238, 255, ${(1 - pulse) * 0.76})`;
        ctx.lineWidth = 1.45;
        ctx.stroke();
      }

      ctx.globalAlpha = alpha;
      ctx.fillStyle = isUsdAnchor
        ? '#6BE0FF'
        : isSelected
          ? '#FFFFFF'
          : state.layerMode === 'forecast' && c
            ? forecastColor(c.fc_30d_delta_pct, 1)
            : bucketNodeColor(bucket);
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, r, 0, Math.PI * 2);
      ctx.fill();

      if (isFocal) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = isSelected || isUsdAnchor ? 1.5 : 0.9;
        ctx.stroke();
      }

      // Clean inline dark-glass label pills (hidden on Cover for uncluttered horizon)
      const showLabel = !cover && (isSelected || isHovered || isUsdAnchor || (code === 'IDR' && pr.depth > 0.2));
      if (showLabel) {
        ctx.globalAlpha = 0.96;
        ctx.font = '700 9.5px "JetBrains Mono", monospace';
        const deltaText = isUsdAnchor
          ? 'BASE'
          : c && state.layerMode === 'forecast'
            ? fmtPct(c.fc_30d_delta_pct, true)
            : c && c.regime === 'pegged'
              ? 'FIXED'
              : c && Number.isFinite(Number(c.latest_z))
                ? `${Number(c.latest_z) >= 0 ? '+' : ''}${Number(c.latest_z).toFixed(2)}σ`
                : '';
        const tag = deltaText ? `${code} ${deltaText}` : code;
        const tw = ctx.measureText(tag).width;
        const lx = pr.x + r + 6;
        const ly = pr.y + 3;
        ctx.fillStyle = 'rgba(3, 16, 26, 0.80)';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(lx - 4, ly - 10, tw + 8, 14, 5);
        } else {
          ctx.rect(lx - 4, ly - 10, tw + 8, 14);
        }
        ctx.fill();
        ctx.fillStyle = bucket === 'red' && !isUsdAnchor ? '#FFB3AA' : '#E6F9FF';
        ctx.fillText(tag, lx, ly);
      }

      ctx.globalAlpha = 1;
      if (!isUsdAnchor) {
        state.screenNodes.push({ code, x: pr.x, y: pr.y, r, depth: pr.depth });
      }
    };

    for (const c of state.currencies) {
      const geo = CURRENCY_GEO[c.code];
      if (!geo) continue;
      drawNode(c.code, geo[0], geo[1], c, false);
    }
    drawNode('USD', USD_ORIGIN.lat, USD_ORIGIN.lon, null, true);

    // Specular glass lens highlight & soft inner Fresnel rim
    const rimGrad = ctx.createRadialGradient(
      cx - baseR * 0.25,
      cy - baseR * 0.28,
      baseR * 0.55,
      cx,
      cy,
      baseR
    );
    rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.04)');
    rimGrad.addColorStop(0.75, 'rgba(0, 0, 0, 0)');
    rimGrad.addColorStop(0.95, 'rgba(130, 232, 255, 0.26)');
    rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0.52)');
    ctx.fillStyle = rimGrad;
    ctx.fillRect(0, 0, w, h);

    ctx.restore();
    ctx.restore();
  }

  function resize() {
    const rect = container.getBoundingClientRect();
    const w = Math.max(180, Math.round(rect.width || container.clientWidth || 360));
    const h = Math.max(180, Math.round(rect.height || container.clientHeight || 360));
    state.width = w;
    state.height = h;
    state.dpr = IS_EMBEDDED ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * state.dpr;
    canvas.height = h * state.dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    renderFrame();
  }

  function loop(ts) {
    if (state.destroyed || !state.tabVisible || !state.inView) {
      state.rafId = null;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (ts - state.lastTs) / 1000));
    state.lastTs = ts;
    state.phase += dt;

    if (state.idleTimer > 0) state.idleTimer -= dt;

    // Smooth zoom interpolation
    state.zoom += (state.targetZoom - state.zoom) * Math.min(1, dt * 8);

    // Smooth fly-to camera
    if (state.targetLat !== null && state.targetLon !== null && !state.dragging) {
      const dLon = normalizeLon(state.targetLon - state.camLon);
      const dLat = state.targetLat - state.camLat;
      state.camLon = normalizeLon(state.camLon + dLon * Math.min(1, dt * 4.8));
      state.camLat += dLat * Math.min(1, dt * 4.8);
      if (Math.hypot(dLon, dLat) < 0.25) {
        state.targetLat = null;
        state.targetLon = null;
      }
    } else if (!state.dragging) {
      if (Math.hypot(state.velLon, state.velLat) > 0.01) {
        state.camLon = normalizeLon(state.camLon + state.velLon);
        state.camLat = Math.max(-72, Math.min(72, state.camLat + state.velLat));
        state.velLon *= 0.9;
        state.velLat *= 0.9;
      } else if (state.autoSpin && state.idleTimer <= 0) {
        state.camLon = normalizeLon(state.camLon + dt * 4.2);
      }
    }

    renderFrame();

    const zoomMoving = Math.abs(state.targetZoom - state.zoom) > 0.002;
    const flyMoving = state.targetLat !== null && state.targetLon !== null && !state.dragging;
    const velMoving = !state.dragging && Math.hypot(state.velLon, state.velLat) > 0.01;
    if (state.autoSpin || state.dragging || zoomMoving || flyMoving || velMoving) {
      state.rafId = requestAnimationFrame(loop);
    } else {
      state.zoom = state.targetZoom;
      state.velLon = 0;
      state.velLat = 0;
      state.rafId = null;
    }
  }

  function ensureLoop() {
    if (state.rafId || state.destroyed || !state.tabVisible || !state.inView) return;
    state.lastTs = performance.now();
    state.rafId = requestAnimationFrame(loop);
  }

  function flyTo(lat, lon) {
    state.targetLat = Math.max(-68, Math.min(68, lat));
    state.targetLon = normalizeLon(lon);
    state.idleTimer = 4.5;
    ensureLoop();
  }

  // Pointer Events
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
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (state.dragging) {
      const dx = e.clientX - state.lastX;
      const dy = e.clientY - state.lastY;
      if (Math.hypot(dx, dy) > 2) state.pointerMoved = true;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      const sens = 0.28 / state.zoom;
      state.camLon = normalizeLon(state.camLon - dx * sens);
      state.camLat = Math.max(-72, Math.min(72, state.camLat + dy * sens));
      state.velLon = -dx * sens * 0.7;
      state.velLat = dy * sens * 0.7;
      state.idleTimer = 3.2;
      hideTooltip();
      ensureLoop();
      return;
    }
    if (e.pointerType === 'touch') return;
    const hit = pickNode(mx, my);
    if (hit !== state.hoveredCode) {
      state.hoveredCode = hit;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      if (!state.rafId) renderFrame();
    }
    if (hit && state.currMap.has(hit)) {
      renderTooltip(hit, mx, my, false);
    } else {
      hideTooltip();
    }
  };

  const onPointerUp = (e) => {
    if (!state.dragging) return;
    state.dragging = false;
    canvas.style.cursor = 'grab';
    canvas.releasePointerCapture?.(e.pointerId);
    if (!state.pointerMoved) {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const hit = pickNode(mx, my);
      if (hit && state.currMap.has(hit)) {
        if (isCoarsePointer || e.pointerType === 'touch') {
          if (state.tappedCode === hit) {
            hideTooltip();
            if (typeof options.onSelectCurrency === 'function') options.onSelectCurrency(hit, true);
          } else {
            state.tappedCode = hit;
            state.hoveredCode = hit;
            if (!state.rafId) renderFrame();
            renderTooltip(hit, mx, my, true);
          }
        } else if (typeof options.onSelectCurrency === 'function') {
          options.onSelectCurrency(hit, true);
        }
      } else {
        hideTooltip();
      }
    }
  };

  const onPointerLeave = () => {
    if (state.hoveredCode !== null && !state.tappedCode) {
      state.hoveredCode = null;
      if (!state.rafId) renderFrame();
    }
    if (!state.tappedCode) hideTooltip();
  };

  const onWheel = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    state.targetZoom = Math.max(0.88, Math.min(1.65, state.targetZoom + (e.deltaY < 0 ? 0.16 : -0.16)));
    state.idleTimer = 3.0;
    ensureLoop();
  };

  const onZoomClick = (e) => {
    const btn = e.target.closest('[data-zoom]');
    if (!btn) return;
    const delta = btn.dataset.zoom === 'in' ? 0.18 : -0.18;
    state.targetZoom = Math.max(0.88, Math.min(1.65, state.targetZoom + delta));
    state.idleTimer = 3.0;
    ensureLoop();
  };

  const onVisibility = () => {
    state.tabVisible = !document.hidden;
    if (state.tabVisible && state.inView && (state.autoSpin || state.dragging || state.targetLat !== null)) {
      ensureLoop();
    } else if (!state.tabVisible && state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  zoomWrap.addEventListener('click', onZoomClick);
  document.addEventListener('visibilitychange', onVisibility);

  const ro = new ResizeObserver(() => resize());
  ro.observe(container);

  const io = new IntersectionObserver(
    (entries) => {
      state.inView = entries.some((en) => en.isIntersecting);
      if (state.inView && state.tabVisible && (state.autoSpin || state.dragging || state.targetLat !== null)) {
        ensureLoop();
      } else if (!state.inView && state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
    },
    { threshold: 0.05 }
  );
  io.observe(container);

  resize();
  loadWorldFeatures().then((feats) => {
    if (!state.destroyed && feats) {
      state.features = feats;
      renderFrame();
    }
  });
  if (state.autoSpin) ensureLoop();

  return {
    setCurrencies(list) {
      state.currencies = list || [];
      state.currMap = new Map(state.currencies.map((c) => [c.code, c]));
      renderFrame();
    },
    focusCurrency(code, pauseSpin = false) {
      state.selectedCode = code;
      state.hoveredCode = null;
      hideTooltip();
      if (pauseSpin) state.autoSpin = false;
      const g = CURRENCY_GEO[code];
      if (g) {
        flyTo(g[0], g[1]);
        renderFrame();
        return { lat: g[0], lon: g[1], city: g[2], country: g[3], region: g[4], coordStr: fmtCoord(g[0], g[1]) };
      }
      renderFrame();
      return null;
    },
    setLayerMode(mode) {
      state.layerMode = mode === 'forecast' ? 'forecast' : 'spc';
      renderFrame();
    },
    setSpcFilter(bucket) {
      state.spcFilter = bucket || 'all';
      renderFrame();
    },
    setAutoSpin(flag) {
      state.autoSpin = Boolean(flag);
      if (state.autoSpin) ensureLoop();
      else renderFrame();
    },
    getAutoSpin() {
      return state.autoSpin;
    },
    setTheme() {
      // Single unified Deep Oceanic Telemetry theme (no light/dark toggle)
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
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      zoomWrap.removeEventListener('click', onZoomClick);
      document.removeEventListener('visibilitychange', onVisibility);
      ro.disconnect();
      io.disconnect();
      container.innerHTML = '';
    }
  };
}
