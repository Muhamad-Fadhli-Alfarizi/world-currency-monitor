/**
 * World Currency Monitor — Calm Editorial 3D Globe + 2D SVG Fallback
 * - Lazy-loads Three.js + TopoJSON + world-atlas after first paint (keeps LCP fast)
 * - Reads live CSS design tokens for seamless Light/Dark sync (matte paper/charcoal aesthetic)
 * - Soft Hemisphere + directional studio lighting, low-intensity warm Fresnel rim, zero neon/bloom
 * - Auto-rotates calmly, pauses on hover/drag, resumes smoothly after idle
 * - Bounded zoom (+ / - buttons & Ctrl+Wheel so page scroll is never hijacked)
 * - Pauses rAF automatically when off-screen (IntersectionObserver) or tab hidden (visibilitychange)
 * - Automatic 2D SVG World Map fallback if WebGL is unavailable or context is lost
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

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.min.js';
const TOPO_URL = 'https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js';
const ATLAS_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json';

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-lazy-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve();
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', reject, { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.dataset.lazySrc = src;
    s.addEventListener('load', () => { s.dataset.loaded = '1'; resolve(); }, { once: true });
    s.addEventListener('error', reject, { once: true });
    document.head.appendChild(s);
  });
}

function readGlobeTokens() {
  const cs = getComputedStyle(document.documentElement);
  const g = (v, fb) => (cs.getPropertyValue(v) || '').trim() || fb;
  return {
    oceanTop: g('--globe-ocean-top', '#E9E5DB'),
    oceanMid: g('--globe-ocean-mid', '#EFECE3'),
    oceanBot: g('--globe-ocean-bot', '#E6E1D6'),
    grid: g('--globe-grid', 'rgba(31, 30, 29, 0.055)'),
    unmapped: g('--globe-land-unmapped', '#DDD8CC'),
    dim: g('--globe-land-dim', '#E2DED3'),
    border: g('--globe-border', 'rgba(31, 30, 29, 0.16)'),
    usd: g('--globe-usd', '#4A7D74'),
    usdStroke: g('--globe-usd-stroke', '#F5F6F2'),
    safe: g('--globe-safe', '#9DB8A5'),
    warn: g('--globe-warn', '#D7B47F'),
    crit: g('--globe-crit', '#CE897E'),
    fixed: g('--globe-fixed', '#B5BFC7'),
    selected: g('--globe-selected', '#C96442'),
    selectedStroke: g('--globe-selected-stroke', '#FAF9F5'),
    hover: g('--globe-hover', '#7EA38C'),
    hoverStroke: g('--globe-hover-stroke', '#1F1E1D'),
    rim: g('--globe-rim', '#D7CFC0'),
    arc: g('--globe-arc', '#B3502F')
  };
}

function latLonToVec3(THREE, lat, lon, r) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta)
  );
}

function targetAnglesFor(lat, lon) {
  return {
    rx: Math.max(-1.05, Math.min(1.05, (lat * Math.PI) / 180)),
    ry: -((lon + 90) * Math.PI) / 180
  };
}

function shortestAngleDelta(current, target) {
  const twoPi = Math.PI * 2;
  let d = (target - current) % twoPi;
  if (d > Math.PI) d -= twoPi;
  if (d < -Math.PI) d += twoPi;
  return d;
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (_) {
    return false;
  }
}

export function createEditorialGlobe(containerId, options = {}) {
  const container = document.getElementById(containerId);
  if (!container) return null;

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const isEmbedded = (() => { try { return window.self !== window.top; } catch (_) { return true; } })();

  const state = {
    mode: 'loading', // 'loading' | 'webgl' | 'svg'
    dark: document.documentElement.dataset.theme === 'dark',
    autoSpin: !prefersReducedMotion && !isEmbedded,
    spinSpeed: 0,
    idleTimer: null,
    inView: true,
    tabVisible: !document.hidden,
    layerMode: 'spc',
    spcFilter: 'all',
    dragging: false,
    pointerMoved: false,
    lastX: 0,
    lastY: 0,
    velX: 0,
    velY: 0,
    flying: false,
    targetRx: 0,
    targetRy: 0,
    zoomZ: 3.55,
    targetZoomZ: 3.55,
    currencies: [],
    currMap: new Map(),
    selectedCode: 'IDR',
    hoveredCode: null,
    tappedCode: null,
    worldFeatures: null,
    idToCode: [],
    pickPixels: null,
    arcDot: null,
    arcCurve: null,
    arcT: 0
  };

  // Show serene editorial sphere SVG preview while Three.js + atlas lazy-load (zero layout shift)
  container.innerHTML = `
    <div class="globe-contact-shadow" aria-hidden="true"></div>
    <div id="globe-loading-ring" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;">
      <svg width="260" height="260" viewBox="0 0 260 260" fill="none" aria-hidden="true" style="max-width:74%;height:auto;opacity:0.88;">
        <circle cx="130" cy="130" r="108" fill="var(--globe-ocean-mid)" stroke="var(--border-subtle)" stroke-width="1.2"/>
        <ellipse cx="130" cy="130" rx="108" ry="38" stroke="var(--border-subtle)" stroke-width="1" stroke-dasharray="3 5"/>
        <ellipse cx="130" cy="130" rx="44" ry="108" stroke="var(--border-subtle)" stroke-width="1" stroke-dasharray="3 5"/>
        <path d="M58 118 Q130 68 186 138" stroke="var(--globe-arc)" stroke-width="1.8" stroke-linecap="round" opacity="0.55"/>
        <circle cx="186" cy="138" r="4.5" fill="var(--globe-selected)"/>
      </svg>
    </div>
  `;

  // Floating On-Globe Comparison Labels (United States USD Base + Selected Country & Live Condition)
  const pinLayer = document.createElement('div');
  pinLayer.className = 'globe-pin-layer';
  pinLayer.setAttribute('aria-hidden', 'true');
  const usdLabelEl = document.createElement('div');
  usdLabelEl.className = 'globe-float-label globe-float-label--usd';
  usdLabelEl.innerHTML = `
    <span class="globe-float-label__dot" style="background:var(--accent);"></span>
    <span class="globe-float-label__name">United States</span>
    <span class="globe-float-label__code">USD · Base</span>
  `;
  const selLabelEl = document.createElement('div');
  selLabelEl.className = 'globe-float-label globe-float-label--selected';
  pinLayer.appendChild(usdLabelEl);
  pinLayer.appendChild(selLabelEl);
  container.appendChild(pinLayer);

  // Thin-glass Hover / Tap Tooltip Card
  const tooltip = document.createElement('div');
  tooltip.className = 'globe-tooltip';
  tooltip.setAttribute('role', 'status');
  tooltip.setAttribute('aria-live', 'polite');
  container.appendChild(tooltip);

  // Subtle Zoom Buttons (+ / -)
  const zoomWrap = document.createElement('div');
  zoomWrap.className = 'globe-zoom-stack';
  zoomWrap.innerHTML = `
    <button type="button" class="globe-zoom-btn" data-zoom="in" aria-label="Zoom in globe">+</button>
    <button type="button" class="globe-zoom-btn" data-zoom="out" aria-label="Zoom out globe">&minus;</button>
  `;
  container.appendChild(zoomWrap);

  let renderer = null;
  let scene = null;
  let camera = null;
  let globeGroup = null;
  let earthMesh = null;
  let globeTexture = null;
  let texCanvas = null;
  let texCtx = null;
  let baseCanvas = null;
  let baseCtx = null;
  let baseDirty = true;
  let atmoMat = null;
  let arcGroup = null;
  let rafId = null;
  let resizeRaf = null;
  let svgRoot = null;

  const PICK_W = 512;
  const PICK_H = 256;
  const pickCanvas = document.createElement('canvas');
  pickCanvas.width = PICK_W;
  pickCanvas.height = PICK_H;
  const pickCtx = pickCanvas.getContext('2d', { willReadFrequently: true });

  function getCountryFill(code, isSelected, isHovered, t) {
    const c = code ? state.currMap.get(code) : null;
    if (code === 'USD') return { fill: t.usd, stroke: t.usdStroke || t.border, lw: 1.6 };
    if (!c) return { fill: t.unmapped, stroke: t.border, lw: 0.7 };
    if (isSelected) return { fill: t.selected, stroke: t.selectedStroke, lw: 2.6 };
    if (isHovered) return { fill: t.hover, stroke: t.hoverStroke, lw: 1.9 };

    const bucket = spcBucket(c);
    if (state.spcFilter !== 'all' && bucket !== state.spcFilter) {
      return { fill: t.dim, stroke: t.border, lw: 0.55 };
    }

    if (state.layerMode === 'forecast') {
      if (c.regime === 'pegged') return { fill: t.fixed, stroke: t.border, lw: 0.75 };
      const d = c.fc_30d_delta_pct || 0;
      if (d >= 1.5) return { fill: t.crit, stroke: t.border, lw: 0.9 };
      if (d >= 0.3) return { fill: t.warn, stroke: t.border, lw: 0.85 };
      if (d <= -0.3) return { fill: t.safe, stroke: t.border, lw: 0.85 };
      return { fill: t.unmapped, stroke: t.border, lw: 0.75 };
    }

    if (bucket === 'red') return { fill: t.crit, stroke: t.border, lw: 1.0 };
    if (bucket === 'orange') return { fill: t.warn, stroke: t.border, lw: 0.9 };
    if (bucket === 'pegged') return { fill: t.fixed, stroke: t.border, lw: 0.75 };
    return { fill: t.safe, stroke: t.border, lw: 0.8 };
  }

  function renderTooltip(code, x, y, interactive = false) {
    const c = state.currMap.get(code);
    const g = CURRENCY_GEO[code];
    if (!c || !g) {
      hideTooltip();
      return;
    }
    const sm = statusMeta(c.spc_status, c.regime);
    const chgCls = c.chg_1d_pct > 0 ? 'delta-pos' : c.chg_1d_pct < 0 ? 'delta-neg' : 'delta-flat';
    tooltip.classList.toggle('globe-tooltip--interactive', interactive);
    tooltip.innerHTML = `
      <div class="globe-tooltip__head">
        <span class="globe-tooltip__country">${g[3]}</span>
        <span class="status-badge ${sm.badgeClass}">
          <span class="status-badge__glyph" aria-hidden="true">${sm.glyph}</span>${sm.short}
        </span>
      </div>
      <div class="globe-tooltip__sub">${c.name} (${c.code}) · ${g[4]}</div>
      <div class="globe-tooltip__grid mono">
        <div>
          <div class="globe-tooltip__k">Rate (per 1 USD)</div>
          <div class="globe-tooltip__v">${fmtNum(c.spot, Math.min(c.digits, 4))}</div>
        </div>
        <div>
          <div class="globe-tooltip__k">Today · 30d Outlook</div>
          <div class="globe-tooltip__v"><span class="${chgCls}">${fmtPct(c.chg_1d_pct)}</span> · ${fmtPct(c.fc_30d_delta_pct)}</div>
        </div>
      </div>
      <div class="globe-tooltip__note">${plainStatusSentence(c)}</div>
      ${interactive
        ? `<button type="button" class="globe-tooltip__cta" data-open-code="${c.code}">Open in dashboard →</button>`
        : `<div class="globe-tooltip__cta">Click country to open in dashboard →</div>`}
    `;
    tooltip.classList.add('is-visible');

    // Flip tooltip cleanly ABOVE cursor when hovering lower half of globe so bottom line never clips
    const w = container.clientWidth || 320;
    const h = container.clientHeight || 320;
    const cardW = tooltip.offsetWidth || 248;
    const cardH = tooltip.offsetHeight || 192;
    const leftPos = x + 16 + cardW > w - 8 ? Math.max(8, x - cardW - 14) : Math.max(8, x + 16);
    const preferredTop = y > h * 0.52 ? (y - cardH - 14) : (y - 24);
    const topPos = Math.max(8, Math.min(h - cardH - 10, preferredTop));
    tooltip.style.left = `${Math.round(leftPos)}px`;
    tooltip.style.top = `${Math.round(topPos)}px`;
  }

  function hideTooltip() {
    tooltip.classList.remove('is-visible', 'globe-tooltip--interactive');
    state.tappedCode = null;
  }

  tooltip.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-code]');
    if (btn && typeof options.onSelectCurrency === 'function') {
      const cd = btn.dataset.openCode;
      hideTooltip();
      options.onSelectCurrency(cd, true);
    }
  });

  function scheduleIdleResume() {
    if (state.idleTimer) clearTimeout(state.idleTimer);
    if (prefersReducedMotion || !state.autoSpin) return;
    state.idleTimer = setTimeout(() => {
      state.spinSpeed = 0;
    }, 4500);
  }

  /* ---------- Offscreen RGB Picking Buffer ---------- */
  function tracePolygonPath(ctx, geom, w, h) {
    const drawRing = (ring) => {
      if (!ring || ring.length < 2) return;
      ctx.beginPath();
      let prevLon = null;
      for (let i = 0; i < ring.length; i++) {
        const [lon, lat] = ring[i];
        const x = ((lon + 180) / 360) * w;
        const y = ((90 - lat) / 180) * h;
        if (i === 0 || (prevLon !== null && Math.abs(lon - prevLon) > 180)) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        prevLon = lon;
      }
      ctx.closePath();
      ctx.fill();
    };
    if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates) drawRing(ring);
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        for (const ring of poly) drawRing(ring);
      }
    }
  }

  function buildPickBuffer() {
    if (!state.worldFeatures) return;
    pickCtx.fillStyle = '#000000';
    pickCtx.fillRect(0, 0, PICK_W, PICK_H);
    const codeToId = new Map();
    state.idToCode = [null];
    for (const feat of state.worldFeatures) {
      if (!feat.geometry) continue;
      const idStr = String(feat.id || '').padStart(3, '0');
      const code = NUM_TO_CURR[idStr];
      if (!code || code === 'USD') continue;
      if (!codeToId.has(code)) {
        codeToId.set(code, state.idToCode.length);
        state.idToCode.push(code);
      }
      const idx = codeToId.get(code);
      pickCtx.fillStyle = `rgb(${idx & 255},${(idx >> 8) & 255},0)`;
      tracePolygonPath(pickCtx, feat.geometry, PICK_W, PICK_H);
    }
    state.pickPixels = pickCtx.getImageData(0, 0, PICK_W, PICK_H).data;
  }

  function lookupCodeAtUV(u, v) {
    if (!state.pickPixels) return null;
    const px = Math.max(0, Math.min(PICK_W - 1, Math.floor(u * PICK_W)));
    const py = Math.max(0, Math.min(PICK_H - 1, Math.floor((1 - v) * PICK_H)));
    const off = (py * PICK_W + px) * 4;
    if (state.pickPixels[off + 2] > 2) return null;
    const idx = state.pickPixels[off] + (state.pickPixels[off + 1] << 8);
    return idx > 0 && idx < state.idToCode.length ? state.idToCode[idx] : null;
  }

  /* ---------- WebGL Texture Painting (Cached Base Layer + Instant Hover Overlay) ---------- */
  function paintPolygonTo(ctx, geom, style, w, h, texScale) {
    ctx.fillStyle = style.fill;
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = Math.max(0.7, style.lw * (texScale * 0.62));
    ctx.lineJoin = 'round';
    const drawRing = (ring) => {
      if (!ring || ring.length < 2) return;
      ctx.beginPath();
      let prevLon = null;
      for (let i = 0; i < ring.length; i++) {
        const [lon, lat] = ring[i];
        const x = ((lon + 180) / 360) * w;
        const y = ((90 - lat) / 180) * h;
        if (i === 0 || (prevLon !== null && Math.abs(lon - prevLon) > 180)) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        prevLon = lon;
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    if (geom.type === 'Polygon') {
      for (const r of geom.coordinates) drawRing(r);
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) for (const r of poly) drawRing(r);
    }
  }

  function rebuildBaseMap(t) {
    if (!baseCtx || !baseCanvas) return;
    const w = baseCanvas.width;
    const h = baseCanvas.height;
    const texScale = w / 1024;

    const grad = baseCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, t.oceanTop);
    grad.addColorStop(0.5, t.oceanMid);
    grad.addColorStop(1, t.oceanBot);
    baseCtx.fillStyle = grad;
    baseCtx.fillRect(0, 0, w, h);

    // Whisper-soft cartographic graticule
    baseCtx.strokeStyle = t.grid;
    baseCtx.lineWidth = Math.max(0.75, texScale * 0.52);
    for (let lon = -180; lon <= 180; lon += 20) {
      const x = ((lon + 180) / 360) * w;
      baseCtx.beginPath(); baseCtx.moveTo(x, 0); baseCtx.lineTo(x, h); baseCtx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 20) {
      const y = ((90 - lat) / 180) * h;
      baseCtx.beginPath(); baseCtx.moveTo(0, y); baseCtx.lineTo(w, y); baseCtx.stroke();
    }

    if (state.worldFeatures) {
      for (const feat of state.worldFeatures) {
        if (!feat.geometry) continue;
        const idStr = String(feat.id || '').padStart(3, '0');
        const code = NUM_TO_CURR[idStr] || null;
        paintPolygonTo(baseCtx, feat.geometry, getCountryFill(code, false, false, t), w, h, texScale);
      }
    }
    baseDirty = false;
  }

  function drawWorldTexture(forceBase = false) {
    if (state.mode === 'svg') {
      renderSvgFallback();
      return;
    }
    if (!texCtx || !globeTexture) return;
    const t = readGlobeTokens();
    const w = texCanvas.width;
    const h = texCanvas.height;
    const texScale = w / 1024;

    if (forceBase || baseDirty) {
      rebuildBaseMap(t);
    }

    // Blit cached FHD base map in <1ms, then paint only hovered/selected country on top
    texCtx.drawImage(baseCanvas, 0, 0);

    if (state.worldFeatures && (state.hoveredCode || state.selectedCode)) {
      const hoveredQ = [];
      const selectedQ = [];
      for (const feat of state.worldFeatures) {
        if (!feat.geometry) continue;
        const idStr = String(feat.id || '').padStart(3, '0');
        const code = NUM_TO_CURR[idStr] || null;
        if (code && code === state.selectedCode) selectedQ.push({ feat, code });
        else if (code && code === state.hoveredCode) hoveredQ.push({ feat, code });
      }
      for (const it of hoveredQ) paintPolygonTo(texCtx, it.feat.geometry, getCountryFill(it.code, false, true, t), w, h, texScale);
      for (const it of selectedQ) paintPolygonTo(texCtx, it.feat.geometry, getCountryFill(it.code, true, false, t), w, h, texScale);
    }

    if (atmoMat) {
      atmoMat.uniforms.uColor.value.set(t.rim);
      atmoMat.uniforms.uIntensity.value = state.dark ? 0.34 : 0.28;
    }

    globeTexture.needsUpdate = true;
    renderOneFrame();
  }

  function buildArc(code) {
    if (state.mode !== 'webgl' || !arcGroup || !window.THREE) return;
    const THREE = window.THREE;
    while (arcGroup.children.length) {
      const ch = arcGroup.children.pop();
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    }
    state.arcDot = null;
    state.arcCurve = null;

    const g = CURRENCY_GEO[code];
    if (!g) return;
    const R = 1.0;
    const pStart = latLonToVec3(THREE, USD_ORIGIN.lat, USD_ORIGIN.lon, R + 0.008);
    const pEnd = latLonToVec3(THREE, g[0], g[1], R + 0.008);
    const dist = pStart.distanceTo(pEnd);
    if (dist < 0.06) return;

    const mid = pStart.clone().add(pEnd).multiplyScalar(0.5);
    const arcAlt = R + 0.12 + Math.min(0.32, dist * 0.19);
    mid.normalize().multiplyScalar(arcAlt);
    const c1 = pStart.clone().lerp(mid, 0.65).normalize().multiplyScalar(R + (arcAlt - R) * 0.88);
    const c2 = pEnd.clone().lerp(mid, 0.65).normalize().multiplyScalar(R + (arcAlt - R) * 0.88);
    const curve = new THREE.CubicBezierCurve3(pStart, c1, c2, pEnd);
    const t = readGlobeTokens();

    arcGroup.add(new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(curve.getPoints(64)),
      new THREE.LineBasicMaterial({ color: new THREE.Color(t.arc), transparent: true, opacity: 0.68 })
    ));

    const pulse = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 10, 10),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(t.arc) })
    );
    arcGroup.add(pulse);
    state.arcCurve = curve;
    state.arcDot = pulse;
    state.arcT = 0;
  }

  function updateSelectedLabelContent() {
    const code = state.selectedCode;
    const g = CURRENCY_GEO[code];
    const c = state.currMap.get(code);
    if (!g) {
      selLabelEl.style.opacity = '0';
      return;
    }
    const sm = c ? statusMeta(c.spc_status, c.regime) : statusMeta('In-Control', 'active');
    const condLabel = sm.label;
    selLabelEl.innerHTML = `
      <span class="globe-float-label__dot" style="background:var(--accent-warm);"></span>
      <span class="globe-float-label__name">${g[3]}</span>
      <span class="globe-float-label__code">${code}</span>
      <span class="globe-float-label__cond ${sm.badgeClass}">${sm.glyph} ${condLabel}</span>
    `;
  }

  function projectAndPlaceLabels3D() {
    if (state.mode !== 'webgl' || !camera || !globeGroup || !window.THREE) return;
    const THREE = window.THREE;
    const w = container.clientWidth || 520;
    const h = container.clientHeight || 390;
    globeGroup.updateMatrixWorld(true);

    const projectGeo = (lat, lon) => {
      const localPos = latLonToVec3(THREE, lat, lon, 1.018);
      const worldPos = localPos.clone().applyMatrix4(globeGroup.matrixWorld);
      const normal = worldPos.clone().normalize();
      const camDir = camera.position.clone().sub(worldPos).normalize();
      const facing = normal.dot(camDir);
      const ndc = worldPos.clone().project(camera);
      const sx = (ndc.x * 0.5 + 0.5) * w;
      const sy = (-ndc.y * 0.5 + 0.5) * h;
      return { sx, sy, facing };
    };

    const gSel = CURRENCY_GEO[state.selectedCode];
    const pUsd = projectGeo(USD_ORIGIN.lat, USD_ORIGIN.lon);
    const pSel = gSel ? projectGeo(gSel[0], gSel[1]) : null;

    let usdYOff = -26;
    let selYOff = -26;

    // Smart anti-overlap offset when US & selected country are close on the front hemisphere
    if (pSel && pUsd.facing > 0.08 && pSel.facing > 0.08) {
      const dx = Math.abs(pUsd.sx - pSel.sx);
      const dy = Math.abs(pUsd.sy - pSel.sy);
      if (dx < 155 && dy < 44) {
        if (pUsd.sy <= pSel.sy) { usdYOff = -36; selYOff = 14; }
        else { selYOff = -36; usdYOff = 14; }
      }
    }

    const place = (elNode, proj, yOff, keepOnRim) => {
      if (!proj) {
        elNode.style.opacity = '0';
        return;
      }
      const lw = elNode.offsetWidth || 160;
      const lh = elNode.offsetHeight || 28;
      if (proj.facing > 0.05) {
        elNode.dataset.farSide = '0';
        const x = Math.max(8, Math.min(w - lw - 8, proj.sx - lw / 2));
        const y = Math.max(8, Math.min(h - lh - 8, proj.sy + yOff));
        elNode.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
        elNode.style.opacity = '1';
      } else if (keepOnRim) {
        // Anchor cleanly outside the globe's horizon rim (never sitting on top of another country!)
        elNode.dataset.farSide = '1';
        const cx = w * 0.5;
        const cy = h * 0.5;
        let dx = proj.sx - cx;
        let dy = proj.sy - cy;
        const len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        const rimR = Math.min(w, h) * 0.455;
        const rx = cx + dx * rimR;
        const ry = cy + dy * rimR;
        const x = Math.max(10, Math.min(w - lw - 10, rx - lw / 2));
        const y = Math.max(10, Math.min(h - lh - 10, ry - lh / 2));
        elNode.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
        elNode.style.opacity = '0.88';
      } else {
        elNode.style.opacity = '0';
      }
    };

    place(usdLabelEl, pUsd, usdYOff, true);
    place(selLabelEl, pSel, selYOff, true);
  }

  function placeLabelsSvg() {
    const w = container.clientWidth || 520;
    const h = container.clientHeight || 340;
    const placeEq = (elNode, lat, lon, yOff) => {
      const px = ((lon + 180) / 360) * w;
      const py = ((90 - lat) / 180) * h;
      const lw = elNode.offsetWidth || 150;
      const lh = elNode.offsetHeight || 28;
      const x = Math.max(8, Math.min(w - lw - 8, px - lw / 2));
      const y = Math.max(8, Math.min(h - lh - 8, py + yOff));
      elNode.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      elNode.style.opacity = '1';
    };
    placeEq(usdLabelEl, USD_ORIGIN.lat, USD_ORIGIN.lon, -26);
    const gSel = CURRENCY_GEO[state.selectedCode];
    if (gSel) placeEq(selLabelEl, gSel[0], gSel[1], -26);
  }

  function renderOneFrame() {
    if (renderer && scene && camera) {
      renderer.render(scene, camera);
      projectAndPlaceLabels3D();
    }
  }

  function startLoop() {
    if (rafId || state.mode !== 'webgl') return;
    const tick = () => {
      if (!state.inView || !state.tabVisible || state.mode !== 'webgl') {
        rafId = null;
        return;
      }
      rafId = requestAnimationFrame(tick);

      // Smooth zoom damping
      if (camera && Math.abs(state.targetZoomZ - state.zoomZ) > 0.001) {
        state.zoomZ += (state.targetZoomZ - state.zoomZ) * 0.14;
        camera.position.z = state.zoomZ;
      }

      if (state.flying) {
        const dY = shortestAngleDelta(globeGroup.rotation.y, state.targetRy);
        const dX = state.targetRx - globeGroup.rotation.x;
        globeGroup.rotation.y += dY * 0.11;
        globeGroup.rotation.x += dX * 0.11;
        if (Math.abs(dY) < 0.002 && Math.abs(dX) < 0.002) {
          globeGroup.rotation.y = state.targetRy;
          globeGroup.rotation.x = state.targetRx;
          state.flying = false;
        }
      } else if (!state.dragging) {
        if (Math.abs(state.velY) > 0.00018 || Math.abs(state.velX) > 0.00018) {
          globeGroup.rotation.y += state.velY;
          globeGroup.rotation.x = Math.max(-1.05, Math.min(1.05, globeGroup.rotation.x + state.velX));
          state.velY *= 0.91;
          state.velX *= 0.91;
        } else if (state.autoSpin && !state.hoveredCode && !state.tappedCode && !prefersReducedMotion) {
          // Gentle eased ramp-up into calm rotation
          state.spinSpeed += (0.00115 - state.spinSpeed) * 0.04;
          globeGroup.rotation.y += state.spinSpeed;
        } else {
          state.spinSpeed *= 0.85;
        }
      }

      if (state.arcDot && state.arcCurve && !prefersReducedMotion) {
        state.arcT = (state.arcT + 0.0065) % 1;
        state.arcDot.position.copy(state.arcCurve.getPoint(state.arcT));
      }

      renderer.render(scene, camera);
      projectAndPlaceLabels3D();
    };
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  /* ---------- 2D Editorial SVG Fallback (Zero WebGL Required) ---------- */
  function projectRingSvg(ring, w, h) {
    if (!ring || ring.length < 2) return '';
    let d = '';
    let prevLon = null;
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const x = (((lon + 180) / 360) * w).toFixed(1);
      const y = (((90 - lat) / 180) * h).toFixed(1);
      if (i === 0 || (prevLon !== null && Math.abs(lon - prevLon) > 180)) d += `M${x},${y}`;
      else d += `L${x},${y}`;
      prevLon = lon;
    }
    return `${d}Z`;
  }

  function renderSvgFallback() {
    state.mode = 'svg';
    stopLoop();
    const loader = container.querySelector('#globe-loading-ring');
    if (loader) loader.remove();
    zoomWrap.classList.add('is-hidden');

    const t = readGlobeTokens();
    const W = 720;
    const H = 360;
    if (!svgRoot) {
      svgRoot = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgRoot.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svgRoot.setAttribute('class', 'globe-svg-fallback');
      svgRoot.setAttribute('role', 'img');
      svgRoot.setAttribute('aria-label', '2D world currency stability map');
      container.insertBefore(svgRoot, tooltip);

      const badge = document.createElement('div');
      badge.className = 'globe-svg-badge mono';
      badge.textContent = '2D Map View';
      container.appendChild(badge);
    }

    let paths = `<rect width="${W}" height="${H}" rx="12" fill="${t.oceanMid}"/>`;
    if (state.worldFeatures) {
      for (const feat of state.worldFeatures) {
        if (!feat.geometry) continue;
        const idStr = String(feat.id || '').padStart(3, '0');
        const code = NUM_TO_CURR[idStr] || null;
        const style = getCountryFill(code, code === state.selectedCode, code === state.hoveredCode, t);
        let dStr = '';
        if (feat.geometry.type === 'Polygon') {
          for (const r of feat.geometry.coordinates) dStr += projectRingSvg(r, W, H);
        } else if (feat.geometry.type === 'MultiPolygon') {
          for (const poly of feat.geometry.coordinates) for (const r of poly) dStr += projectRingSvg(r, W, H);
        }
        const clickable = code && state.currMap.has(code);
        paths += `<path d="${dStr}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="${Math.max(0.45, style.lw * 0.45)}" ${clickable ? `data-svg-code="${code}" style="cursor:pointer"` : ''}/>`;
      }
    }
    svgRoot.innerHTML = paths;
    updateSelectedLabelContent();
    placeLabelsSvg();

    svgRoot.onmousemove = (e) => {
      const target = e.target.closest('[data-svg-code]');
      const rect = container.getBoundingClientRect();
      if (target) {
        const code = target.dataset.svgCode;
        if (code !== state.hoveredCode) {
          state.hoveredCode = code;
          renderSvgFallback();
        }
        renderTooltip(code, e.clientX - rect.left, e.clientY - rect.top, false);
      } else if (state.hoveredCode) {
        state.hoveredCode = null;
        renderSvgFallback();
        hideTooltip();
      }
    };
    svgRoot.onmouseleave = () => {
      if (state.hoveredCode) {
        state.hoveredCode = null;
        renderSvgFallback();
      }
      hideTooltip();
    };
    svgRoot.onclick = (e) => {
      const target = e.target.closest('[data-svg-code]');
      if (target && typeof options.onSelectCurrency === 'function') {
        options.onSelectCurrency(target.dataset.svgCode, true);
      }
    };
  }

  /* ---------- WebGL Initialization ---------- */
  function initWebGL() {
    const THREE = window.THREE;
    if (!THREE || !hasWebGL()) {
      renderSvgFallback();
      return;
    }

    try {
      const R = 1.0;
      const width = container.clientWidth || 520;
      const height = container.clientHeight || 390;

      scene = new THREE.Scene();
      // Slightly wider FOV on compact screens so sphere never clips top/bottom
      const isNarrow = width < 420;
      state.zoomZ = isNarrow ? 3.85 : 3.55;
      state.targetZoomZ = state.zoomZ;

      camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 50);
      camera.position.set(0, 0, state.zoomZ);

      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'default'
      });
      const targetDpr = (w) => {
        if (isEmbedded) return 1;
        const cap = w > 720 ? 1.25 : 1.5;
        return Math.min(window.devicePixelRatio || 1, cap);
      };
      renderer.setPixelRatio(targetDpr(width));
      renderer.setSize(width, height, false);
      renderer.outputEncoding = THREE.sRGBEncoding;

      const loader = container.querySelector('#globe-loading-ring');
      if (loader) loader.remove();

      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.cursor = 'grab';
      renderer.domElement.style.position = 'relative';
      renderer.domElement.style.zIndex = '2';
      container.insertBefore(renderer.domElement, tooltip);

      renderer.domElement.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        renderSvgFallback();
      });

      // Calm Studio Lighting (soft Hemisphere + subtle key + gentle warm rim — zero harsh specular!)
      const hemi = new THREE.HemisphereLight(0xfdfbf6, 0x8f8a7e, 0.92);
      scene.add(hemi);
      const keyLight = new THREE.DirectionalLight(0xfffcf5, 0.38);
      keyLight.position.set(3.2, 2.6, 4.8);
      scene.add(keyLight);
      const rimLight = new THREE.DirectionalLight(0xe5d6c5, 0.22);
      rimLight.position.set(-4.0, -1.8, -2.6);
      scene.add(rimLight);

      globeGroup = new THREE.Group();
      globeGroup.rotation.order = 'XYZ';
      scene.add(globeGroup);

      // Crisp FHD texture (2048x1024; 1024x512 in embedded portfolio preview) — 4x lighter VRAM than 4K
      const texW = isEmbedded ? 1024 : 2048;
      const texH = texW / 2;

      baseCanvas = document.createElement('canvas');
      baseCanvas.width = texW;
      baseCanvas.height = texH;
      baseCtx = baseCanvas.getContext('2d');
      baseDirty = true;

      texCanvas = document.createElement('canvas');
      texCanvas.width = texW;
      texCanvas.height = texH;
      texCtx = texCanvas.getContext('2d');
      globeTexture = new THREE.CanvasTexture(texCanvas);
      globeTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      globeTexture.minFilter = THREE.LinearFilter;
      globeTexture.magFilter = THREE.LinearFilter;
      globeTexture.generateMipmaps = false;
      globeTexture.encoding = THREE.sRGBEncoding;

      // Matte paper-stone globe material (no plastic glare)
      const sphereMat = new THREE.MeshStandardMaterial({
        map: globeTexture,
        roughness: 0.92,
        metalness: 0.02
      });
      earthMesh = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 48), sphereMat);
      globeGroup.add(earthMesh);

      // Subtle Warm Fresnel Rim Atmosphere (low intensity, calm editorial feel)
      atmoMat = new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uColor: { value: new THREE.Color(readGlobeTokens().rim) },
          uIntensity: { value: state.dark ? 0.34 : 0.28 }
        },
        vertexShader: `
          varying vec3 vNormal;
          void main() {
            vNormal = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uIntensity;
          varying vec3 vNormal;
          void main() {
            float rim = pow(0.68 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.6);
            gl_FragColor = vec4(uColor, clamp(rim * uIntensity, 0.0, 0.42));
          }
        `
      });
      scene.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.045, 48, 36), atmoMat));

      arcGroup = new THREE.Group();
      globeGroup.add(arcGroup);

      // Pointer & Raycast Interaction
      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();

      const raycastCountry = (e) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObject(earthMesh, false);
        if (!hits.length || !hits[0].uv) {
          return { code: null, x: e.clientX - rect.left, y: e.clientY - rect.top };
        }
        return {
          code: lookupCodeAtUV(hits[0].uv.x, hits[0].uv.y),
          x: e.clientX - rect.left,
          y: e.clientY - rect.top
        };
      };

      renderer.domElement.addEventListener('pointerdown', (e) => {
        state.dragging = true;
        state.pointerMoved = false;
        state.flying = false;
        state.spinSpeed = 0;
        state.lastX = e.clientX;
        state.lastY = e.clientY;
        state.velX = 0;
        state.velY = 0;
        renderer.domElement.style.cursor = 'grabbing';
        renderer.domElement.setPointerCapture(e.pointerId);
      });

      renderer.domElement.addEventListener('pointermove', (e) => {
        if (state.dragging) {
          const dx = e.clientX - state.lastX;
          const dy = e.clientY - state.lastY;
          if (Math.abs(dx) > 2 || Math.abs(dy) > 2) state.pointerMoved = true;
          state.lastX = e.clientX;
          state.lastY = e.clientY;
          state.velY = dx * 0.0048;
          state.velX = dy * 0.0048;
          globeGroup.rotation.y += state.velY;
          globeGroup.rotation.x = Math.max(-1.05, Math.min(1.05, globeGroup.rotation.x + state.velX));
          hideTooltip();
          return;
        }
        if (e.pointerType === 'touch') return;
        const { code, x, y } = raycastCountry(e);
        if (code !== state.hoveredCode) {
          state.hoveredCode = code;
          drawWorldTexture();
        }
        if (code && state.currMap.has(code)) {
          renderer.domElement.style.cursor = 'pointer';
          renderTooltip(code, x, y, false);
        } else {
          renderer.domElement.style.cursor = 'grab';
          hideTooltip();
        }
      });

      renderer.domElement.addEventListener('pointerup', (e) => {
        state.dragging = false;
        renderer.domElement.style.cursor = 'grab';
        scheduleIdleResume();
        if (!state.pointerMoved) {
          const { code, x, y } = raycastCountry(e);
          if (code && state.currMap.has(code)) {
            if (isCoarsePointer || e.pointerType === 'touch') {
              // Mobile UX: first tap previews country tooltip, second tap opens charts
              if (state.tappedCode === code) {
                hideTooltip();
                if (typeof options.onSelectCurrency === 'function') options.onSelectCurrency(code, true);
              } else {
                state.tappedCode = code;
                state.hoveredCode = code;
                drawWorldTexture();
                renderTooltip(code, x, y, true);
              }
            } else if (typeof options.onSelectCurrency === 'function') {
              options.onSelectCurrency(code, true);
            }
          } else {
            hideTooltip();
          }
        }
      });

      renderer.domElement.addEventListener('pointerleave', () => {
        if (state.hoveredCode !== null && !state.tappedCode) {
          state.hoveredCode = null;
          drawWorldTexture();
        }
        if (!state.tappedCode) hideTooltip();
        scheduleIdleResume();
      });

      // Bounded zoom only when holding Ctrl/Meta (never hijacks normal page scrolling)
      renderer.domElement.addEventListener('wheel', (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        state.targetZoomZ = Math.max(2.75, Math.min(4.25, state.targetZoomZ + e.deltaY * 0.0022));
      }, { passive: false });

      zoomWrap.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-zoom]');
        if (!btn) return;
        const delta = btn.dataset.zoom === 'in' ? -0.35 : 0.35;
        state.targetZoomZ = Math.max(2.75, Math.min(4.25, state.targetZoomZ + delta));
      });

      state.mode = 'webgl';
      const initGeo = CURRENCY_GEO[state.selectedCode] || CURRENCY_GEO.IDR;
      const initAng = targetAnglesFor(initGeo[0], initGeo[1]);
      globeGroup.rotation.set(initAng.rx, initAng.ry, 0);
      updateSelectedLabelContent();
      drawWorldTexture();
      buildArc(state.selectedCode);
      startLoop();
    } catch (_) {
      renderSvgFallback();
    }
  }

  // Responsive ResizeObserver (fixes any stale-width blank canvas on breakpoint/theme change)
  const ro = new ResizeObserver(() => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      if (state.mode !== 'webgl' || !renderer || !camera) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      renderOneFrame();
    });
  });
  ro.observe(container);

  // Pause rendering when scrolled off-screen
  const io = new IntersectionObserver((entries) => {
    state.inView = Boolean(entries[0] && entries[0].isIntersecting);
    if (state.inView && state.tabVisible && state.mode === 'webgl') startLoop();
    else stopLoop();
  }, { threshold: 0.05 });
  io.observe(container);

  // Pause rendering when tab is backgrounded
  const onVisibility = () => {
    state.tabVisible = !document.hidden;
    if (state.inView && state.tabVisible && state.mode === 'webgl') startLoop();
    else stopLoop();
  };
  document.addEventListener('visibilitychange', onVisibility);

  // Defer 3D WebGL asset loading until after window load + user interaction or calm idle
  // (keeps First Paint & Total Blocking Time ultra-fast while upgrading seamlessly to 3D!)
  let assetsBooted = false;
  const triggerBootAssets = () => {
    if (assetsBooted) return;
    assetsBooted = true;
    ['pointermove', 'pointerdown', 'keydown', 'scroll'].forEach((ev) => {
      window.removeEventListener(ev, triggerBootAssets, { passive: true });
    });
    bootAssets();
  };

  const yieldMain = () => new Promise((r) => setTimeout(r, 0));

  const bootAssets = async () => {
    try {
      const needWebGL = hasWebGL();
      const jobs = [
        loadScriptOnce(TOPO_URL),
        fetch(ATLAS_URL).then((r) => (r.ok ? r.json() : null))
      ];
      if (needWebGL) jobs.unshift(loadScriptOnce(THREE_URL));
      const results = await Promise.all(jobs);
      const topo = results[results.length - 1];

      if (topo && window.topojson && topo.objects && topo.objects.countries) {
        await yieldMain();
        state.worldFeatures = window.topojson.feature(topo, topo.objects.countries).features;
        await yieldMain();
        buildPickBuffer();
      }
      await yieldMain();
      if (needWebGL && window.THREE) {
        initWebGL();
      } else {
        renderSvgFallback();
      }
    } catch (_) {
      renderSvgFallback();
    }
  };

  ['pointermove', 'pointerdown', 'keydown', 'scroll'].forEach((ev) => {
    window.addEventListener(ev, triggerBootAssets, { passive: true, once: true });
  });
  const scheduleIdleBoot = () => setTimeout(triggerBootAssets, 120);
  if (document.readyState === 'complete') scheduleIdleBoot();
  else window.addEventListener('load', scheduleIdleBoot, { once: true });

  return {
    setCurrencies(list) {
      state.currencies = list || [];
      state.currMap = new Map(state.currencies.map((c) => [c.code, c]));
      updateSelectedLabelContent();
      drawWorldTexture(true);
      buildArc(state.selectedCode);
    },
    focusCurrency(code, pauseSpin = false) {
      state.selectedCode = code;
      state.hoveredCode = null;
      hideTooltip();
      updateSelectedLabelContent();
      drawWorldTexture();
      buildArc(code);
      const g = CURRENCY_GEO[code];
      if (g && state.mode === 'webgl') {
        const ang = targetAnglesFor(g[0], g[1]);
        state.targetRx = ang.rx;
        state.targetRy = ang.ry;
        state.flying = true;
        state.spinSpeed = 0;
        if (pauseSpin) state.autoSpin = false;
        else scheduleIdleResume();
      }
      return g ? { lat: g[0], lon: g[1], city: g[2], country: g[3], region: g[4], coordStr: fmtCoord(g[0], g[1]) } : null;
    },
    setLayerMode(mode) {
      state.layerMode = mode === 'forecast' ? 'forecast' : 'spc';
      drawWorldTexture(true);
    },
    setSpcFilter(bucket) {
      state.spcFilter = bucket || 'all';
      drawWorldTexture(true);
    },
    setAutoSpin(flag) {
      state.autoSpin = Boolean(flag);
      state.spinSpeed = 0;
      if (state.autoSpin) state.flying = false;
    },
    getAutoSpin() {
      return state.autoSpin;
    },
    setTheme(isDarkMode) {
      state.dark = Boolean(isDarkMode);
      // Re-read CSS tokens on next animation frame after data-theme updates
      requestAnimationFrame(() => {
        if (renderer && camera) {
          const w = container.clientWidth;
          const h = container.clientHeight;
          if (w && h) {
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setPixelRatio(isEmbedded ? 1 : Math.min(window.devicePixelRatio || 1, w > 720 ? 1.25 : 1.5));
            renderer.setSize(w, h, false);
          }
        }
        drawWorldTexture(true);
        buildArc(state.selectedCode);
      });
    },
    resize() {
      requestAnimationFrame(() => {
        if (renderer && camera) {
          const w = container.clientWidth;
          const h = container.clientHeight;
          if (w && h) {
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setPixelRatio(isEmbedded ? 1 : Math.min(window.devicePixelRatio || 1, w > 720 ? 1.25 : 1.5));
            renderer.setSize(w, h, false);
            renderOneFrame();
          }
        }
      });
    },
    getGeo(code) {
      const g = CURRENCY_GEO[code];
      return g ? { lat: g[0], lon: g[1], city: g[2], country: g[3], region: g[4], coordStr: fmtCoord(g[0], g[1]) } : null;
    },
    destroy() {
      stopLoop();
      if (state.idleTimer) clearTimeout(state.idleTimer);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      if (renderer) renderer.dispose();
    }
  };
}
