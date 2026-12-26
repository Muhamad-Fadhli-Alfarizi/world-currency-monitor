/**
 * World Currency Monitor — Main Application Orchestrator (v2.0)
 * Manages 5-Model Studio (Single + Live Combination), Base Currency Cross-Rates,
 * Triple/Adaptive SPC (I-Chart, EWMA, AEWMA, Volatility), Side-by-Side Comparison,
 * Live Forecast Audit Log, and Theme Persistence.
 */

import {
  REGION_ANCHOR,
  fetchSummary,
  fetchCurrencyDetail,
  fetchAuditLog,
  fetchGlobalFactors,
  fetchCvSummary,
  loadWatchlist,
  saveWatchlist,
  enrichCurrencies,
  getGeoInfo,
  checkDataFreshness,
  statusMeta,
  resolveActiveModelView,
  convertDetailToBase,
  invertDetailQuote
} from './data.js?v=10';
import { createEditorialGlobe } from './globe.js?v=26';
import { createForecastChart, createControlChart, createComparisonChart, createCoverageChart, exportChartPng } from './charts.js?v=18';
import {
  el,
  renderKpisAndBriefing,
  renderTicker,
  renderExplorerList,
  appendMoreExplorerRows,
  syncExplorerSelection,
  renderSpotlight,
  renderSimulator,
  renderTables,
  renderComparisonUI
} from './ui.js?v=26';
import { icon } from './icons.js';

const state = {
  summary: null,
  auditLog: null,
  globalFactors: null,
  cvSummary: null,
  watchlist: loadWatchlist(),
  enriched: [],
  filtered: [],
  selectedCode: 'IDR',
  rawDetail: null,
  currentDetail: null,
  baseCurrency: 'USD',
  baseDetail: null,
  baseScale: 1,
  invertQuote: false,
  intervalMode: 'parametric',
  modelCombineMode: false,
  selectedModels: [],
  activeView: null,
  compareCodes: ['IDR', 'MYR', 'SGD', 'JPY'],
  compareWindow: '180',
  coverOpen: true,
  guided: false,
  filter: 'all',
  region: 'all',
  sort: 'severity',
  query: '',
  showCI: true,
  showRW: true,
  showFitted: false,
  histWindow: '180',
  spcUnit: 'z',
  show3s: true,
  simUsd: 1000,
  activeTab: 'ooc',
  fcTableMode: 'weekly',
  globeLayer: 'spc',
  globeSpcFilter: 'all',
  fcChart: null,
  spcChart: null,
  cmpChart: null,
  covChart: null,
  globe: null
};

const yieldFrame = () => new Promise((r) => setTimeout(r, 0));

function hydrateIcons() {
  document.querySelectorAll('[data-icon]').forEach((node) => {
    const size = Number(node.dataset.iconSize) || 15;
    node.innerHTML = icon(node.dataset.icon, size);
  });
}

function mountGlobeTo(slotId) {
  const slot = el(slotId);
  const canvasWrap = el('currency-globe-canvas');
  if (slot && canvasWrap && canvasWrap.parentElement !== slot) {
    slot.appendChild(canvasWrap);
  }
  if (state.globe) {
    state.globe.resize();
  }
}

const prefersReducedMotion = () =>
  window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let isViewTransitioning = false;

let coverVideoCtrl = null;

function initCoverVideo() {
  const a = el('bgVideoA');
  const b = el('bgVideoB');
  if (!a || !b) return null;

  if (prefersReducedMotion()) {
    a.removeAttribute('autoplay');
    a.pause();
    b.pause();
    try { a.currentTime = 0; } catch (_) {}
    return { pauseAll() {}, resumeActive() {} };
  }

  const FADE = 0.9;
  let cur = a;
  let nxt = b;
  let swapping = false;

  const play = (v) => {
    const p = v.play();
    if (p && p.catch) p.catch(() => {});
  };
  play(a);

  const tick = () => {
    if (!state.coverOpen || swapping || !cur.duration) return;
    if (cur.duration - cur.currentTime > FADE) return;
    swapping = true;
    const out = cur;
    nxt.currentTime = 0;
    play(nxt);
    nxt.classList.add('is-active');
    out.classList.remove('is-active');
    cur = nxt;
    nxt = out;
    setTimeout(() => {
      out.pause();
      out.currentTime = 0;
      swapping = false;
    }, FADE * 1000 + 100);
  };

  a.addEventListener('timeupdate', tick);
  b.addEventListener('timeupdate', tick);

  return {
    pauseAll() {
      a.pause();
      b.pause();
    },
    resumeActive() {
      play(cur);
    }
  };
}

function enterDashboard(targetCode = null, filterMode = null, scrollToDesk = false, sectionId = null) {
  if (!state.coverOpen || isViewTransitioning) {
    if (filterMode) setStatusFilter(filterMode);
    if (targetCode) selectCurrency(targetCode, scrollToDesk, false, true);
    if (sectionId) {
      const sec = el(sectionId);
      if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return;
  }

  const covMenu = el('cover-menu');
  const covBurger = el('cover-burger');
  if (covMenu) covMenu.classList.remove('open');
  if (covBurger) covBurger.setAttribute('aria-expanded', 'false');

  const cov = el('observatory-cover');
  const scrollTarget = () => {
    if (sectionId) {
      const sec = el(sectionId);
      if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (targetCode && scrollToDesk) {
      const desk = el('explorer-section');
      if (desk) desk.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const finishEnter = () => {
    state.coverOpen = false;
    if (coverVideoCtrl) coverVideoCtrl.pauseAll();
    document.body.classList.remove('is-cover-open');
    if (cov) {
      cov.classList.remove('is-leaving', 'is-entering');
      cov.classList.add('is-hidden');
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (filterMode) setStatusFilter(filterMode);
    if (targetCode) selectCurrency(targetCode, false, false, true);
    requestAnimationFrame(() => {
      if (state.globe) {
        state.globe.resize();
        if (targetCode) state.globe.focusCurrency(targetCode, false, true);
      }
      if (state.fcChart) state.fcChart.redraw();
      if (state.spcChart) state.spcChart.redraw();
      if (state.cmpChart) state.cmpChart.redraw();
      if (state.covChart) state.covChart.redraw();
      scrollTarget();
    });
  };

  if (prefersReducedMotion() || !cov) {
    finishEnter();
    return;
  }

  isViewTransitioning = true;
  state.coverOpen = false;

  document.body.classList.remove('is-cover-open');
  document.body.classList.add('is-entering-dashboard');
  cov.classList.remove('is-entering');
  cov.classList.add('is-leaving');
  window.scrollTo({ top: 0, behavior: 'instant' });

  if (filterMode) setStatusFilter(filterMode);
  if (targetCode) selectCurrency(targetCode, false, false, false);

  requestAnimationFrame(() => {
    if (state.globe) {
      state.globe.resize();
      if (targetCode) state.globe.focusCurrency(targetCode, false, true);
    }
    if (state.fcChart) state.fcChart.redraw();
    if (state.spcChart) state.spcChart.redraw();
    if (state.cmpChart) state.cmpChart.redraw();
    if (state.covChart) state.covChart.redraw();
  });

  setTimeout(() => {
    if (coverVideoCtrl) coverVideoCtrl.pauseAll();
    cov.classList.remove('is-leaving');
    cov.classList.add('is-hidden');
    scrollTarget();
  }, 430);

  setTimeout(() => {
    document.body.classList.remove('is-entering-dashboard');
    isViewTransitioning = false;
  }, 760);
}

function openCover() {
  if (state.coverOpen || isViewTransitioning) return;

  const cov = el('observatory-cover');
  if (coverVideoCtrl) coverVideoCtrl.resumeActive();

  if (prefersReducedMotion() || !cov) {
    state.coverOpen = true;
    document.body.classList.add('is-cover-open');
    if (cov) cov.classList.remove('is-hidden', 'is-leaving', 'is-entering');
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }

  isViewTransitioning = true;
  state.coverOpen = true;
  cov.classList.remove('is-hidden', 'is-leaving');
  cov.classList.add('is-entering');

  setTimeout(() => {
    document.body.classList.add('is-cover-open');
    cov.classList.remove('is-entering');
    window.scrollTo({ top: 0, behavior: 'instant' });
    isViewTransitioning = false;
  }, 460);
}

function updateGlobeHud(code, pauseSpin = false, zoomIn = false) {
  const geo = state.globe ? state.globe.focusCurrency(code, pauseSpin, zoomIn) : getGeoInfo(code);
  const curr = state.enriched.find((c) => c.code === code);
  const pairEl = el('globe-hud-pair');
  if (pairEl) pairEl.textContent = code;
  if (geo) {
    const locEl = el('globe-hud-loc');
    const cEl = el('globe-hud-coords');
    if (locEl) locEl.textContent = `${geo.country} (${geo.city})`;
    if (cEl) cEl.textContent = `${geo.coordStr} · Drag to spin · Click country`;
  }
  const pill = el('globe-hud-status-pill');
  if (curr && pill) {
    const sm = statusMeta(curr.spc_status, curr.regime);
    pill.className = `status-badge ${sm.badgeClass}`;
    pill.innerHTML = `<span class="status-badge__glyph" aria-hidden="true">${sm.glyph}</span>${sm.label}`;
  }
  if (state.globe) {
    const spinning = String(state.globe.getAutoSpin());
    document.querySelectorAll('.globe-spin-btn').forEach((b) => b.setAttribute('aria-pressed', spinning));
  }
}

function renderActiveCurrencyView() {
  if (!state.rawDetail) return;
  const converted = convertDetailToBase(state.rawDetail, state.baseCurrency, state.baseDetail);
  const d = state.invertQuote ? invertDetailQuote(converted.detail) : converted.detail;
  state.currentDetail = d;

  const activeView = resolveActiveModelView(d, state.selectedModels);
  state.activeView = activeView;
  if (activeView) state.selectedModels = activeView.ids;

  // Build effective detail object where forecast points reflect selected/combined model
  const chartDetail = activeView ? {
    ...d,
    forecast: {
      ...d.forecast,
      point: activeView.fc.point,
      lo80:  activeView.fc.lo80,
      hi80:  activeView.fc.hi80,
      lo95:  activeView.fc.lo95,
      hi95:  activeView.fc.hi95
    }
  } : d;

  const geo = getGeoInfo(d.code);
  renderSpotlight(chartDetail, geo, state, activeView);
  if (state.fcChart) {
    state.fcChart.render(chartDetail, {
      showCI: state.showCI,
      showRW: state.showRW,
      showFitted: state.showFitted,
      histWindow: state.histWindow,
      intervalMode: state.intervalMode
    });
  }
  if (state.spcChart) {
    state.spcChart.render(chartDetail, {
      spcUnit: state.spcUnit,
      show3s: state.show3s,
      histWindow: state.histWindow
    });
  }
  renderTables(chartDetail, state.fcTableMode, activeView, state.auditLog);
  renderCoveragePanel(chartDetail);
}

function renderCoveragePanel(d) {
  if (!state.covChart) return;
  const horizons = [1, 5, 10, 20, 30];
  let rows = null;
  const bt = d && d.backtest;
  const rec = d && (d.recommended_active || d.recommended_model || 'arima');
  const cm = bt && bt.cv_metrics && bt.cv_metrics[rec] ? bt.cv_metrics[rec].by_horizon : null;
  const conf = bt && bt.conformal;
  if (cm && conf && Array.isArray(conf.cov80_oos)) {
    rows = horizons.map((h, i) => {
      const hk = `h${h}`;
      const bh = cm[hk] || {};
      return {
        h,
        parametric_80: Number(bh.cov_80 ?? 80),
        parametric_95: Number(bh.cov_95 ?? 95),
        conformal_80: Number(conf.cov80_oos[i] ?? 80),
        conformal_95: Number(conf.cov95_oos[i] ?? 95)
      };
    });
  } else if (state.cvSummary && state.cvSummary.summary && state.cvSummary.summary.coverage_by_h) {
    rows = horizons.map((h) => state.cvSummary.summary.coverage_by_h[`h${h}`]).filter(Boolean);
  }
  if (rows && rows.length) state.covChart.render(rows);
}

function renderHcaClusters() {
  const grid = el('hca-cluster-grid');
  if (!grid || !state.globalFactors || !state.globalFactors.hca_clusters) return;
  const clusters = state.globalFactors.hca_clusters;
  grid.innerHTML = clusters.map((cl) => {
    const anchors = (cl.anchors || []).slice(0, 4);
    const membersPreview = (cl.members || []).slice(0, 10).join(', ') + ((cl.members || []).length > 10 ? ` +${cl.members.length - 10}` : '');
    return `
      <button type="button" class="card cluster-card" data-cluster-anchors="${anchors.join(',')}">
        <div class="cluster-card__head">
          <span class="cluster-card__title">${cl.label}</span>
          <span class="code-tag">${cl.size} curr</span>
        </div>
        <div class="mono" style="font-size:0.7rem;color:var(--accent-text);">Avg corr ρ = ${cl.avg_correlation} · Anchors: ${anchors.join(', ')}</div>
        <div class="cluster-card__members">${membersPreview}</div>
      </button>`;
  }).join('');
}

function toggleWatchlist(code) {
  const has = state.watchlist.includes(code);
  state.watchlist = has ? state.watchlist.filter((c) => c !== code) : [...state.watchlist, code];
  saveWatchlist(state.watchlist);
  renderExplorerList(state);
  const starBtn = el('sel-star-btn');
  if (starBtn && state.selectedCode === code) {
    const nowStar = state.watchlist.includes(code);
    starBtn.setAttribute('aria-pressed', String(nowStar));
    starBtn.textContent = nowStar ? '★' : '☆';
  }
}

async function setBaseCurrency(baseCode) {
  state.baseCurrency = baseCode;
  document.querySelectorAll('.base-btn').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.baseCode === baseCode));
  });
  if (baseCode === 'USD') {
    state.baseDetail = null;
    state.baseScale = 1;
  } else {
    try {
      const bd = await fetchCurrencyDetail(baseCode);
      state.baseDetail = bd;
      state.baseScale = 1 / (Number(bd.spot) || 1);
    } catch (_) {
      state.baseDetail = null;
      state.baseScale = 1;
      state.baseCurrency = 'USD';
    }
  }
  renderExplorerList(state);
  renderActiveCurrencyView();
  refreshComparison();
}

async function selectCurrency(code, scrollToDesk = false, pauseSpin = false, zoomIn = true) {
  state.selectedCode = code;
  if (!state.renderedCount) renderExplorerList(state);
  else syncExplorerSelection(code);
  if (window.location.hash !== `#${code}`) {
    history.replaceState(null, '', `#${code}`);
  }
  document.querySelectorAll('.hero-coin').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.quickCode === code));
  });
  updateGlobeHud(code, pauseSpin, zoomIn);

  const errBox = el('detail-error-banner');
  if (errBox) errBox.classList.add('is-hidden');

  try {
    const detail = await fetchCurrencyDetail(code);
    state.rawDetail = detail;
    // Reset to auto-recommended lowest-MAPE model when switching countries (unless combine mode active)
    if (!state.modelCombineMode) {
      state.selectedModels = [detail.recommended_model || 'arima'];
    }
    await yieldFrame();
    renderActiveCurrencyView();
    if (scrollToDesk) {
      el('currency-desk').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  } catch (err) {
    console.error('Failed to load currency detail:', err);
    if (errBox) {
      errBox.classList.remove('is-hidden');
      el('detail-error-msg').textContent = `Could not load detailed forecast for ${code}. Please retry.`;
    }
  }
}

async function refreshComparison() {
  if (!state.enriched.length || !state.cmpChart) return;
  const validCodes = state.compareCodes.filter((cd) => state.enriched.some((c) => c.code === cd));
  if (!validCodes.length) return;
  try {
    const details = await Promise.all(validCodes.map((cd) => fetchCurrencyDetail(cd)));
    const convertedList = details.map((raw) => {
      const conv = convertDetailToBase(raw, state.baseCurrency, state.baseDetail).detail;
      const geo = getGeoInfo(conv.code);
      return { ...conv, country: geo ? geo.country : conv.name };
    });
    renderComparisonUI(convertedList, state);
    state.cmpChart.render(
      convertedList.map((d) => ({
        code: d.code,
        country: d.country,
        dates: d.series.dates,
        values: d.series.actual
      })),
      state.compareWindow
    );
  } catch (err) {
    console.error('Comparison load error:', err);
  }
}

function populateCompareDropdown() {
  const sel = el('compare-add-select');
  if (!sel || !state.enriched.length) return;
  const sorted = [...state.enriched].sort((a, b) => a.country.localeCompare(b.country));
  sel.innerHTML = `<option value="">+ Add country...</option>` +
    sorted.map((c) => `<option value="${c.code}">${c.country} (${c.code})</option>`).join('');
}

function setStatusFilter(f) {
  state.filter = f;
  document.querySelectorAll('[data-filter]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.filter === f));
  });
  renderExplorerList(state);
}

function wireEvents() {
  window.addEventListener('scroll', () => {
    const h = document.documentElement;
    const pct = Math.min(100, (h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight)) * 100);
    el('scroll-progress').style.width = `${pct}%`;
  }, { passive: true });

  // Sellix Cover Entry, Nav Links, Sharpest Mover & Responsive Burger Menu
  const enterBtn = el('enter-dashboard-btn');
  if (enterBtn) enterBtn.addEventListener('click', () => enterDashboard());
  const navEnterBtn = el('cover-nav-enter-btn');
  if (navEnterBtn) navEnterBtn.addEventListener('click', () => enterDashboard());
  const menuEnterBtn = el('cover-menu-enter-btn');
  if (menuEnterBtn) menuEnterBtn.addEventListener('click', () => enterDashboard());
  const statusBtn = el('cover-status-btn');
  if (statusBtn) statusBtn.addEventListener('click', () => enterDashboard());
  const logoBtn = el('cover-logo-btn');
  if (logoBtn) logoBtn.addEventListener('click', (e) => { e.preventDefault(); enterDashboard(); });

  const openCoverBtn = el('open-cover-btn');
  if (openCoverBtn) openCoverBtn.addEventListener('click', () => openCover());
  const coverAlertBtn = el('cover-top-alert-btn');
  if (coverAlertBtn) {
    coverAlertBtn.addEventListener('click', () => {
      const top = [...state.enriched].filter((c) => c.regime === 'active').sort((a, b) => Math.abs(b.latest_z) - Math.abs(a.latest_z))[0];
      enterDashboard(top ? top.code : null, 'ooc');
    });
  }
  const sharpestBtn = el('cover-sharpest-btn');
  if (sharpestBtn) {
    sharpestBtn.addEventListener('click', () => {
      const cd = sharpestBtn.dataset.coverCode;
      if (cd) enterDashboard(cd, null, false);
      else enterDashboard();
    });
  }
  document.querySelectorAll('[data-cover-nav]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      enterDashboard(null, null, false, link.dataset.coverNav);
    });
  });

  // Sellix Burger Menu
  const burger = el('cover-burger');
  const menu = el('cover-menu');
  if (burger && menu) {
    const setMenu = (open) => {
      menu.classList.toggle('open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    burger.addEventListener('click', (e) => {
      e.stopPropagation();
      setMenu(!menu.classList.contains('open'));
    });
    menu.addEventListener('click', (e) => {
      if (e.target.closest('a')) setMenu(false);
    });
    document.addEventListener('click', (e) => {
      if (menu.classList.contains('open') && !menu.contains(e.target) && !burger.contains(e.target)) setMenu(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu.classList.contains('open')) {
        setMenu(false);
        burger.focus();
      }
    });
  }

  el('guide-toggle').addEventListener('click', (e) => {
    state.guided = !state.guided;
    e.currentTarget.setAttribute('aria-checked', String(state.guided));
    document.querySelectorAll('.guided-box').forEach((box) => box.classList.toggle('is-hidden', !state.guided));
  });

  // Base Currency Cross-Rate Switcher
  document.querySelectorAll('.base-btn').forEach((btn) => {
    btn.addEventListener('click', () => setBaseCurrency(btn.dataset.baseCode));
  });

  // Model Studio: Single vs Combine + Model Chip Toggles + Use Recommended
  document.querySelectorAll('.model-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.modelCombineMode = btn.dataset.modelMode === 'combine';
      document.querySelectorAll('.model-mode-btn').forEach((b) => {
        b.setAttribute('aria-pressed', String((b.dataset.modelMode === 'combine') === state.modelCombineMode));
      });
      if (!state.modelCombineMode && state.selectedModels.length > 1) {
        state.selectedModels = [state.selectedModels[0]];
        renderActiveCurrencyView();
      }
    });
  });

  el('model-studio-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-model-id]');
    if (!btn) return;
    const id = btn.dataset.modelId;
    if (state.modelCombineMode) {
      const has = state.selectedModels.includes(id);
      if (has && state.selectedModels.length > 1) {
        state.selectedModels = state.selectedModels.filter((x) => x !== id);
      } else if (!has) {
        state.selectedModels = [...state.selectedModels, id];
      }
    } else {
      state.selectedModels = [id];
    }
    renderActiveCurrencyView();
  });

  el('model-studio-summary').addEventListener('click', (e) => {
    if (e.target.closest('#btn-use-recommended') && state.rawDetail) {
      state.modelCombineMode = false;
      document.querySelectorAll('.model-mode-btn').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.modelMode === 'single'));
      });
      state.selectedModels = [state.rawDetail.recommended_model || 'arima'];
      renderActiveCurrencyView();
    }
  });

  // Search + Clear + `/` Shortcut
  const search = el('search-input');
  search.addEventListener('input', (e) => { state.query = e.target.value; renderExplorerList(state); });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) { state.query = ''; search.value = ''; renderExplorerList(state); }
  });
  el('clear-search-btn').addEventListener('click', () => { state.query = ''; search.value = ''; renderExplorerList(state); search.focus(); });
  document.addEventListener('keydown', (e) => {
    const act = document.activeElement;
    const typing = act && (act.tagName === 'INPUT' || act.tagName === 'TEXTAREA' || act.tagName === 'SELECT');
    if (e.key === '/' && !typing) { e.preventDefault(); search.focus(); }
  });

  el('region-select').addEventListener('change', (e) => {
    state.region = e.target.value;
    renderExplorerList(state);
    if (state.globe && REGION_ANCHOR[state.region]) state.globe.focusCurrency(REGION_ANCHOR[state.region], false);
  });
  el('sort-select').addEventListener('change', (e) => { state.sort = e.target.value; renderExplorerList(state); });

  document.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => setStatusFilter(b.dataset.filter)));
  const kpiOoc = el('kpi-btn-ooc');
  if (kpiOoc) kpiOoc.addEventListener('click', () => { setStatusFilter('ooc'); el('currency-desk').scrollIntoView({ behavior: 'smooth' }); });
  const kpiMood = el('kpi-btn-mood');
  if (kpiMood) kpiMood.addEventListener('click', () => { setStatusFilter('fdr'); el('currency-desk').scrollIntoView({ behavior: 'smooth' }); });

  // Watchlist star button on Spotlight + Quote Direction Invert toggle
  const selStar = el('sel-star-btn');
  if (selStar) selStar.addEventListener('click', () => toggleWatchlist(state.selectedCode));
  const invBtn = el('quote-invert-btn');
  if (invBtn) {
    invBtn.addEventListener('click', () => {
      state.invertQuote = !state.invertQuote;
      invBtn.setAttribute('aria-pressed', String(state.invertQuote));
      renderActiveCurrencyView();
    });
  }

  // Conformal vs Parametric Interval Mode + PNG Exports
  document.querySelectorAll('.ci-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.intervalMode = btn.dataset.ciMode;
      document.querySelectorAll('.ci-mode-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ciMode === state.intervalMode)));
      renderActiveCurrencyView();
    });
  });
  const dlFc = el('download-fc-png');
  if (dlFc) dlFc.addEventListener('click', () => exportChartPng('chart-forecast', `${state.selectedCode}-30d-forecast.png`));
  const dlSpc = el('download-spc-png');
  if (dlSpc) dlSpc.addEventListener('click', () => exportChartPng('chart-spc', `${state.selectedCode}-${state.spcUnit}-spc.png`));
  const dlCmp = el('download-cmp-png');
  if (dlCmp) dlCmp.addEventListener('click', () => exportChartPng('chart-compare', `currency-comparison-${state.compareCodes.join('-')}.png`));

  // HCA Cluster click -> load anchors directly into Side-by-Side Comparison!
  const hcaGrid = el('hca-cluster-grid');
  if (hcaGrid) {
    hcaGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-cluster-anchors]');
      if (!card) return;
      const list = card.dataset.clusterAnchors.split(',').filter(Boolean).slice(0, 4);
      if (list.length >= 2) {
        state.compareCodes = list;
        refreshComparison();
        el('compare-desk').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  document.querySelectorAll('.globe-layer-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.globeLayer = btn.dataset.globeLayer;
      document.querySelectorAll('.globe-layer-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.globeLayer === state.globeLayer)));
      if (state.globe) state.globe.setLayerMode(state.globeLayer);
    });
  });

  document.querySelectorAll('.globe-spc-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.globeSpcFilter = btn.dataset.globeSpc;
      document.querySelectorAll('.globe-spc-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.globeSpc === state.globeSpcFilter)));
      if (state.globe) state.globe.setSpcFilter(state.globeSpcFilter);
      if (state.enriched.length && (state.globeSpcFilter === 'red' || state.globeSpcFilter === 'orange')) {
        const target = [...state.enriched]
          .filter((c) => state.globeSpcFilter === 'red' ? c.spc_status === 'Action (±3σ)' : (c.spc_status === 'Warning (±2σ)' || c.spc_status === 'Watch (5d)'))
          .sort((a, b) => Math.abs(b.latest_z) - Math.abs(a.latest_z))[0];
        if (target) selectCurrency(target.code, false, false);
      }
    });
  });

  const refBtn = el('globe-refocus-btn');
  if (refBtn) {
    refBtn.addEventListener('click', () => {
      if (state.globe && typeof state.globe.resetView === 'function') {
        state.globe.resetView();
      } else {
        updateGlobeHud(state.selectedCode, false, false);
      }
    });
  }
  document.querySelectorAll('.globe-spin-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.globe) return;
      const next = !state.globe.getAutoSpin();
      state.globe.setAutoSpin(next);
      document.querySelectorAll('.globe-spin-btn').forEach((b) => b.setAttribute('aria-pressed', String(next)));
    });
  });

  document.querySelectorAll('.hero-coin').forEach((btn) => btn.addEventListener('click', () => selectCurrency(btn.dataset.quickCode, false, false)));
  el('currency-ticker').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ticker-code]');
    if (btn) selectCurrency(btn.dataset.tickerCode, true, false);
  });
  const jumpTopBtn = el('btn-jump-top-alert');
  if (jumpTopBtn) {
    jumpTopBtn.addEventListener('click', () => {
      const top = [...state.enriched].filter((c) => c.regime === 'active').sort((a, b) => Math.abs(b.latest_z) - Math.abs(a.latest_z))[0];
      if (top) { setStatusFilter('ooc'); selectCurrency(top.code, true, false); }
    });
  }

  const wl = el('watchlist-body');
  wl.addEventListener('scroll', () => {
    if (wl.scrollTop + wl.clientHeight >= wl.scrollHeight - 120) appendMoreExplorerRows(state);
  }, { passive: true });
  const moreWrap = el('watchlist-more-wrap');
  if (moreWrap) moreWrap.addEventListener('click', (e) => { if (e.target.closest('[data-load-more]')) appendMoreExplorerRows(state); });
  wl.addEventListener('click', (e) => {
    if (e.target.closest('#reset-empty-filters')) {
      state.query = ''; state.filter = 'all'; state.region = 'all';
      el('search-input').value = ''; el('region-select').value = 'all';
      setStatusFilter('all'); return;
    }
    const star = e.target.closest('[data-star-code]');
    if (star) { e.stopPropagation(); toggleWatchlist(star.dataset.starCode); return; }
    const r = e.target.closest('[data-code]');
    if (r) selectCurrency(r.dataset.code, false, false);
  });
  wl.addEventListener('keydown', (e) => {
    const r = e.target.closest('[data-code]');
    if (!r) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectCurrency(r.dataset.code, false, false); }
    else if (e.key === 'ArrowDown' && r.nextElementSibling?.dataset.code) { e.preventDefault(); r.nextElementSibling.focus(); }
    else if (e.key === 'ArrowUp' && r.previousElementSibling?.dataset.code) { e.preventDefault(); r.previousElementSibling.focus(); }
  });

  // Impact Calculator
  el('sim-usd-input').addEventListener('input', (e) => {
    state.simUsd = Number(e.target.value) || 1;
    renderSimulator(state.currentDetail, state.simUsd, state.activeView, state.baseCurrency);
  });
  document.querySelectorAll('.sim-preset').forEach((b) => {
    b.addEventListener('click', () => {
      state.simUsd = Number(b.dataset.simAmt);
      el('sim-usd-input').value = state.simUsd;
      renderSimulator(state.currentDetail, state.simUsd, state.activeView, state.baseCurrency);
    });
  });

  // Forecast & Control Chart Controls
  el('toggle-ci').addEventListener('click', (e) => { state.showCI = !state.showCI; e.currentTarget.setAttribute('aria-pressed', String(state.showCI)); renderActiveCurrencyView(); });
  el('toggle-rw').addEventListener('click', (e) => { state.showRW = !state.showRW; e.currentTarget.setAttribute('aria-pressed', String(state.showRW)); renderActiveCurrencyView(); });
  el('toggle-fitted').addEventListener('click', (e) => { state.showFitted = !state.showFitted; e.currentTarget.setAttribute('aria-pressed', String(state.showFitted)); renderActiveCurrencyView(); });
  document.querySelectorAll('.win-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.histWindow = btn.dataset.window;
      document.querySelectorAll('.win-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.window === state.histWindow)));
      renderActiveCurrencyView();
    });
  });
  document.querySelectorAll('.spc-unit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.spcUnit = btn.dataset.spcUnit;
      document.querySelectorAll('.spc-unit-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.spcUnit === state.spcUnit)));
      const t3 = el('toggle-3s');
      if (t3) t3.classList.toggle('is-hidden', state.spcUnit !== 'z');
      renderActiveCurrencyView();
    });
  });
  el('toggle-3s').addEventListener('click', (e) => { state.show3s = !state.show3s; e.currentTarget.setAttribute('aria-pressed', String(state.show3s)); renderActiveCurrencyView(); });

  // Comparison Controls
  el('compare-active-tags').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove-compare]');
    if (!rm || state.compareCodes.length <= 2) return;
    state.compareCodes = state.compareCodes.filter((c) => c !== rm.dataset.removeCompare);
    refreshComparison();
  });
  el('compare-add-select').addEventListener('change', (e) => {
    const cd = e.target.value;
    e.target.value = '';
    if (!cd || state.compareCodes.includes(cd)) return;
    state.compareCodes = [...state.compareCodes.slice(0, 3), cd];
    refreshComparison();
  });
  document.querySelectorAll('[data-compare-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.compareCodes = btn.dataset.comparePreset.split(',');
      refreshComparison();
    });
  });
  document.querySelectorAll('.cmp-win-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.compareWindow = btn.dataset.cmpWin;
      document.querySelectorAll('.cmp-win-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cmpWin === state.compareWindow)));
      refreshComparison();
    });
  });

  // Underline Evidence Tabs
  const tabs = Array.from(document.querySelectorAll('[data-tab]'));
  const activateTab = (t) => {
    state.activeTab = t;
    tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    ['ooc', 'diag', 'backtest', 'forecast-tbl'].forEach((p) => {
      const node = el(`panel-${p}`);
      if (node) node.classList.toggle('is-hidden', p !== t);
    });
    if (t === 'backtest' && state.covChart) {
      requestAnimationFrame(() => state.covChart.redraw());
    }
  };
  tabs.forEach((btn, idx) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); const n = tabs[(idx + 1) % tabs.length]; n.focus(); activateTab(n.dataset.tab); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); const p = tabs[(idx - 1 + tabs.length) % tabs.length]; p.focus(); activateTab(p.dataset.tab); }
    });
  });

  document.querySelectorAll('.fc-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.fcTableMode = btn.dataset.fcMode;
      document.querySelectorAll('.fc-mode-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.fcMode === state.fcTableMode)));
      renderActiveCurrencyView();
    });
  });

  el('copy-fc-csv').addEventListener('click', async () => {
    const d = state.currentDetail;
    const av = state.activeView;
    if (!d) return;
    const fc = av ? av.fc : d.forecast;
    const rows = [
      `day,date,model,base,projected_rate,lo80,hi80,lo95,hi95,baseline`,
      ...d.forecast.dates.map((dt, i) => [
        i + 1, dt, `"${av ? av.shortLabel : d.model.label}"`, state.baseCurrency,
        fc.point[i], fc.lo80[i], fc.hi80[i], fc.lo95[i], fc.hi95[i], d.forecast.rw_drift[i]
      ].join(','))
    ];
    try {
      await navigator.clipboard.writeText(rows.join('\n'));
      const lbl = el('copy-fc-csv').querySelector('.copy-label');
      if (lbl) lbl.textContent = 'Copied!';
      setTimeout(() => { if (lbl) lbl.textContent = 'Copy CSV'; }, 1600);
    } catch (_) {}
  });

  const retryGlobal = el('retry-global-btn');
  if (retryGlobal) retryGlobal.addEventListener('click', () => loadAll());
  const retryDetail = el('retry-detail-btn');
  if (retryDetail) retryDetail.addEventListener('click', () => selectCurrency(state.selectedCode, false, false));
}

function wireScrollReveal() {
  const nodes = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    nodes.forEach((n) => n.classList.add('is-visible'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) { entry.target.classList.add('is-visible'); io.unobserve(entry.target); }
    }
  }, { threshold: 0.08 });
  nodes.forEach((n) => io.observe(n));
}

async function loadAll() {
  const errGlobal = el('global-error-banner');
  if (errGlobal) errGlobal.classList.add('is-hidden');

  try {
    const [data, audit, gFactors, cvSum] = await Promise.all([
      fetchSummary(),
      fetchAuditLog(),
      fetchGlobalFactors(),
      fetchCvSummary()
    ]);
    state.summary = data;
    state.auditLog = audit;
    state.globalFactors = gFactors;
    state.cvSummary = cvSum;
    state.enriched = enrichCurrencies(data.currencies);

    const freshness = checkDataFreshness(data.meta.updated_at_utc);
    const staleBanner = el('stale-data-banner');
    if (staleBanner && freshness.isStale) {
      el('stale-data-text').textContent = freshness.text;
      staleBanner.classList.remove('is-hidden');
    }

    renderKpisAndBriefing(data, state.enriched);
    await yieldFrame();
    renderTicker(state.enriched);
    await yieldFrame();
    renderExplorerList(state);
    populateCompareDropdown();
    await yieldFrame();

    if (!state.globe) {
      state.globe = createEditorialGlobe('currency-globe-canvas', {
        onSelectCurrency: (code, openDesk) => {
          if (openDesk && state.coverOpen) {
            enterDashboard(code, null, true);
          } else {
            selectCurrency(code, Boolean(openDesk), false);
          }
        }
      });
    }
    if (state.globe) {
      state.globe.setCurrencies(data.currencies);
      const spinning = String(state.globe.getAutoSpin());
      document.querySelectorAll('.globe-spin-btn').forEach((b) => b.setAttribute('aria-pressed', spinning));
    }

    const hash = (window.location.hash || '').replace('#', '').toUpperCase();
    const valid = new Set(data.currencies.map((c) => c.code));
    const initial = valid.has(hash) ? hash : (valid.has('IDR') ? 'IDR' : data.currencies[0].code);
    await selectCurrency(initial, false, false, false);
    await yieldFrame();
    renderHcaClusters();
    refreshComparison();
  } catch (err) {
    console.error('Bootstrap error:', err);
    if (errGlobal) errGlobal.classList.remove('is-hidden');
    const cMood = el('cover-stat-mood');
    if (cMood) cMood.textContent = 'Offline';
  }
}

function boot() {
  hydrateIcons();
  coverVideoCtrl = initCoverVideo();
  state.fcChart = createForecastChart('chart-forecast');
  state.spcChart = createControlChart('chart-spc');
  state.cmpChart = createComparisonChart('chart-compare');
  state.covChart = createCoverageChart('chart-coverage');
  wireEvents();
  wireScrollReveal();
  loadAll();
}

boot();
