/**
 * World Currency Monitor — Main Application Orchestrator
 * Manages Theme (localStorage + prefers-color-scheme), Global State,
 * Globe <-> Explorer <-> Charts <-> Tables Synchronization, and Error/Stale States.
 */

import {
  REGION_ANCHOR,
  fetchSummary,
  fetchCurrencyDetail,
  enrichCurrencies,
  getGeoInfo,
  checkDataFreshness,
  statusMeta
} from './data.js?v=7';
import { createEditorialGlobe } from './globe.js?v=7';
import { createForecastChart, createControlChart } from './charts.js?v=7';
import {
  el,
  renderKpisAndBriefing,
  renderTicker,
  renderExplorerList,
  appendMoreExplorerRows,
  syncExplorerSelection,
  renderSpotlight,
  renderSimulator,
  renderTables
} from './ui.js?v=7';
import { icon } from './icons.js';

const THEME_KEY = 'currency-monitor-theme';

const state = {
  summary: null,
  enriched: [],
  filtered: [],
  selectedCode: 'IDR',
  currentDetail: null,
  guided: true,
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
  globe: null
};

const isDark = () => document.documentElement.dataset.theme === 'dark';

function hydrateIcons() {
  document.querySelectorAll('[data-icon]').forEach((node) => {
    const size = Number(node.dataset.iconSize) || 15;
    node.innerHTML = icon(node.dataset.icon, size);
  });
}

function updateThemeButton() {
  const btn = el('theme-toggle');
  if (!btn) return;
  const dark = isDark();
  btn.innerHTML = icon(dark ? 'sun' : 'moon', 16);
  btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  btn.setAttribute('title', dark ? 'Switch to Light Mode' : 'Switch to Dark Mode');
}

function applyTheme(dark, persist = false) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (persist) {
    try { localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); } catch (_) {}
  }
  updateThemeButton();
  requestAnimationFrame(() => {
    if (state.fcChart) state.fcChart.redraw();
    if (state.spcChart) state.spcChart.redraw();
    if (state.globe) state.globe.setTheme(dark);
  });
}

function updateGlobeHud(code, pauseSpin = false) {
  const geo = state.globe ? state.globe.focusCurrency(code, pauseSpin) : getGeoInfo(code);
  const curr = state.enriched.find((c) => c.code === code);
  el('globe-hud-pair').textContent = code;
  if (geo) {
    el('globe-hud-loc').textContent = `${geo.country} (${geo.city})`;
    el('globe-hud-coords').textContent = `${geo.coordStr} · Hover any country to inspect`;
  }
  const pill = el('globe-hud-status-pill');
  if (curr && pill) {
    const sm = statusMeta(curr.spc_status, curr.regime);
    pill.className = `status-badge ${sm.badgeClass}`;
    pill.innerHTML = `<span class="status-badge__glyph" aria-hidden="true">${sm.glyph}</span>${sm.label}`;
  }
  const spinBtn = el('globe-spin-btn');
  if (spinBtn && state.globe) {
    spinBtn.setAttribute('aria-pressed', String(state.globe.getAutoSpin()));
  }
}

function renderAllCharts(d) {
  if (!d) return;
  if (state.fcChart) {
    state.fcChart.render(d, {
      showCI: state.showCI,
      showRW: state.showRW,
      showFitted: state.showFitted,
      histWindow: state.histWindow
    });
  }
  if (state.spcChart) {
    state.spcChart.render(d, {
      spcUnit: state.spcUnit,
      show3s: state.show3s,
      histWindow: state.histWindow
    });
  }
}

const yieldFrame = () => new Promise((r) => setTimeout(r, 0));

async function selectCurrency(code, scrollToDesk = false, pauseSpin = false) {
  state.selectedCode = code;
  if (!state.renderedCount) renderExplorerList(state);
  else syncExplorerSelection(code);
  if (window.location.hash !== `#${code}`) {
    history.replaceState(null, '', `#${code}`);
  }
  document.querySelectorAll('.hero-coin').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.quickCode === code));
  });
  updateGlobeHud(code, pauseSpin);

  const errBox = el('detail-error-banner');
  if (errBox) errBox.classList.add('is-hidden');

  try {
    const detail = await fetchCurrencyDetail(code);
    state.currentDetail = detail;
    const geo = getGeoInfo(detail.code);
    renderSpotlight(detail, geo, state);
    await yieldFrame();
    if (state.fcChart) {
      state.fcChart.render(detail, {
        showCI: state.showCI,
        showRW: state.showRW,
        showFitted: state.showFitted,
        histWindow: state.histWindow
      });
    }
    await yieldFrame();
    if (state.spcChart) {
      state.spcChart.render(detail, {
        spcUnit: state.spcUnit,
        show3s: state.show3s,
        histWindow: state.histWindow
      });
    }
    await yieldFrame();
    renderTables(detail, state.fcTableMode);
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

function setStatusFilter(f) {
  state.filter = f;
  document.querySelectorAll('[data-filter]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.filter === f));
  });
  renderExplorerList(state);
}

function wireEvents() {
  // Subtle reading progress bar
  window.addEventListener('scroll', () => {
    const h = document.documentElement;
    const pct = Math.min(100, (h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight)) * 100);
    el('scroll-progress').style.width = `${pct}%`;
  }, { passive: true });

  // Theme Toggle + live OS preference sync (when user hasn't manually overridden)
  el('theme-toggle').addEventListener('click', () => applyTheme(!isDark(), true));
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', (e) => {
    try {
      if (!localStorage.getItem(THEME_KEY)) applyTheme(e.matches, false);
    } catch (_) {}
  });

  // Plain-English Guides Toggle
  el('guide-toggle').addEventListener('click', (e) => {
    state.guided = !state.guided;
    e.currentTarget.setAttribute('aria-checked', String(state.guided));
    document.querySelectorAll('.guided-box').forEach((box) => {
      box.classList.toggle('is-hidden', !state.guided);
    });
  });

  // Command-Palette Search + Clear + `/` Shortcut + Escape
  const search = el('search-input');
  search.addEventListener('input', (e) => {
    state.query = e.target.value;
    renderExplorerList(state);
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) {
      state.query = '';
      search.value = '';
      renderExplorerList(state);
    }
  });
  el('clear-search-btn').addEventListener('click', () => {
    state.query = '';
    search.value = '';
    renderExplorerList(state);
    search.focus();
  });
  document.addEventListener('keydown', (e) => {
    const act = document.activeElement;
    const typing = act && (act.tagName === 'INPUT' || act.tagName === 'TEXTAREA' || act.tagName === 'SELECT');
    if (e.key === '/' && !typing) {
      e.preventDefault();
      search.focus();
    }
  });

  // Region & Sort Dropdowns
  el('region-select').addEventListener('change', (e) => {
    state.region = e.target.value;
    renderExplorerList(state);
    if (state.globe && REGION_ANCHOR[state.region]) {
      state.globe.focusCurrency(REGION_ANCHOR[state.region], false);
    }
  });
  el('sort-select').addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderExplorerList(state);
  });

  // Status Filter Chips & KPI Card Shortcuts
  document.querySelectorAll('[data-filter]').forEach((b) => {
    b.addEventListener('click', () => setStatusFilter(b.dataset.filter));
  });
  el('kpi-btn-ooc').addEventListener('click', () => {
    setStatusFilter('ooc');
    el('currency-desk').scrollIntoView({ behavior: 'smooth' });
  });
  el('mini-btn-ooc').addEventListener('click', () => {
    setStatusFilter('ooc');
    el('currency-desk').scrollIntoView({ behavior: 'smooth' });
  });
  el('kpi-btn-watch').addEventListener('click', () => {
    setStatusFilter('watch');
    el('currency-desk').scrollIntoView({ behavior: 'smooth' });
  });

  // Globe Controls
  document.querySelectorAll('.globe-layer-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.globeLayer = btn.dataset.globeLayer;
      document.querySelectorAll('.globe-layer-btn').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.globeLayer === state.globeLayer));
      });
      if (state.globe) state.globe.setLayerMode(state.globeLayer);
    });
  });

  document.querySelectorAll('.globe-spc-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.globeSpcFilter = btn.dataset.globeSpc;
      document.querySelectorAll('.globe-spc-btn').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.globeSpc === state.globeSpcFilter));
      });
      if (state.globe) state.globe.setSpcFilter(state.globeSpcFilter);
      if (state.enriched.length && (state.globeSpcFilter === 'red' || state.globeSpcFilter === 'orange')) {
        const target = [...state.enriched]
          .filter((c) => state.globeSpcFilter === 'red'
            ? c.spc_status === 'Action (±3σ)'
            : (c.spc_status === 'Warning (±2σ)' || c.spc_status === 'Watch (5d)'))
          .sort((a, b) => Math.abs(b.latest_z) - Math.abs(a.latest_z))[0];
        if (target) selectCurrency(target.code, false, false);
      }
    });
  });

  el('globe-refocus-btn').addEventListener('click', () => updateGlobeHud(state.selectedCode, false));
  el('globe-spin-btn').addEventListener('click', () => {
    if (!state.globe) return;
    const next = !state.globe.getAutoSpin();
    state.globe.setAutoSpin(next);
    el('globe-spin-btn').setAttribute('aria-pressed', String(next));
  });

  // Major Currency Anchors, Ticker & Biggest Shock CTA
  document.querySelectorAll('.hero-coin').forEach((btn) => {
    btn.addEventListener('click', () => selectCurrency(btn.dataset.quickCode, false, false));
  });
  el('currency-ticker').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ticker-code]');
    if (btn) selectCurrency(btn.dataset.tickerCode, true, false);
  });
  el('btn-jump-top-alert').addEventListener('click', () => {
    const top = [...state.enriched]
      .filter((c) => c.regime === 'active')
      .sort((a, b) => Math.abs(b.latest_z) - Math.abs(a.latest_z))[0];
    if (top) {
      setStatusFilter('ooc');
      selectCurrency(top.code, true, false);
    }
  });

  // Watchlist Selection + Progressive Scroll Append + Full Keyboard Arrow Navigation
  const wl = el('watchlist-body');
  wl.addEventListener('scroll', () => {
    if (wl.scrollTop + wl.clientHeight >= wl.scrollHeight - 120) {
      appendMoreExplorerRows(state);
    }
  }, { passive: true });
  const moreWrap = el('watchlist-more-wrap');
  if (moreWrap) {
    moreWrap.addEventListener('click', (e) => {
      if (e.target.closest('[data-load-more]')) appendMoreExplorerRows(state);
    });
  }
  wl.addEventListener('click', (e) => {
    if (e.target.closest('#reset-empty-filters')) {
      state.query = '';
      state.filter = 'all';
      state.region = 'all';
      el('search-input').value = '';
      el('region-select').value = 'all';
      setStatusFilter('all');
      return;
    }
    const r = e.target.closest('[data-code]');
    if (r) selectCurrency(r.dataset.code, false, false);
  });
  wl.addEventListener('keydown', (e) => {
    const r = e.target.closest('[data-code]');
    if (!r) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectCurrency(r.dataset.code, false, false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = r.nextElementSibling;
      if (next && next.dataset.code) next.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = r.previousElementSibling;
      if (prev && prev.dataset.code) prev.focus();
    }
  });

  // Currency Impact Calculator
  el('sim-usd-input').addEventListener('input', (e) => {
    state.simUsd = Number(e.target.value) || 1;
    renderSimulator(state.currentDetail, state.simUsd);
  });
  document.querySelectorAll('.sim-preset').forEach((b) => {
    b.addEventListener('click', () => {
      state.simUsd = Number(b.dataset.simAmt);
      el('sim-usd-input').value = state.simUsd;
      renderSimulator(state.currentDetail, state.simUsd);
    });
  });

  // Forecast & Control Chart Controls
  el('toggle-ci').addEventListener('click', (e) => {
    state.showCI = !state.showCI;
    e.currentTarget.setAttribute('aria-pressed', String(state.showCI));
    renderAllCharts(state.currentDetail);
  });
  el('toggle-rw').addEventListener('click', (e) => {
    state.showRW = !state.showRW;
    e.currentTarget.setAttribute('aria-pressed', String(state.showRW));
    renderAllCharts(state.currentDetail);
  });
  el('toggle-fitted').addEventListener('click', (e) => {
    state.showFitted = !state.showFitted;
    e.currentTarget.setAttribute('aria-pressed', String(state.showFitted));
    renderAllCharts(state.currentDetail);
  });
  document.querySelectorAll('.win-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.histWindow = btn.dataset.window;
      document.querySelectorAll('.win-btn').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.window === state.histWindow));
      });
      renderAllCharts(state.currentDetail);
    });
  });
  document.querySelectorAll('.spc-unit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.spcUnit = btn.dataset.spcUnit;
      document.querySelectorAll('.spc-unit-btn').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.spcUnit === state.spcUnit));
      });
      const toggle3s = el('toggle-3s');
      if (toggle3s) toggle3s.classList.toggle('is-hidden', state.spcUnit !== 'z');
      if (state.currentDetail) {
        renderSpotlight(state.currentDetail, getGeoInfo(state.currentDetail.code), state);
        renderAllCharts(state.currentDetail);
      }
    });
  });
  el('toggle-3s').addEventListener('click', (e) => {
    state.show3s = !state.show3s;
    e.currentTarget.setAttribute('aria-pressed', String(state.show3s));
    renderAllCharts(state.currentDetail);
  });

  // Underline Evidence Tabs (with ArrowLeft / ArrowRight APG keyboard support)
  const tabs = Array.from(document.querySelectorAll('[data-tab]'));
  const activateTab = (t) => {
    state.activeTab = t;
    tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    ['ooc', 'diag', 'backtest', 'forecast-tbl', 'method'].forEach((p) => {
      el(`panel-${p}`).classList.toggle('is-hidden', p !== t);
    });
  };
  tabs.forEach((btn, idx) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const next = tabs[(idx + 1) % tabs.length];
        next.focus();
        activateTab(next.dataset.tab);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
        prev.focus();
        activateTab(prev.dataset.tab);
      }
    });
  });

  // Forecast Schedule Density
  document.querySelectorAll('.fc-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.fcTableMode = btn.dataset.fcMode;
      document.querySelectorAll('.fc-mode-btn').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.fcMode === state.fcTableMode));
      });
      if (state.currentDetail) renderTables(state.currentDetail, state.fcTableMode);
    });
  });

  // Copy CSV
  el('copy-fc-csv').addEventListener('click', async () => {
    const d = state.currentDetail;
    if (!d) return;
    const rows = [
      'day,date,projected_rate,lo80,hi80,lo95,hi95,baseline',
      ...d.forecast.dates.map((dt, i) => [
        i + 1, dt, d.forecast.point[i], d.forecast.lo80[i], d.forecast.hi80[i],
        d.forecast.lo95[i], d.forecast.hi95[i], d.forecast.rw_drift[i]
      ].join(','))
    ];
    try {
      await navigator.clipboard.writeText(rows.join('\n'));
      const btn = el('copy-fc-csv');
      const lbl = btn.querySelector('.copy-label');
      if (lbl) lbl.textContent = 'Copied!';
      setTimeout(() => { if (lbl) lbl.textContent = 'Copy CSV'; }, 1600);
    } catch (_) {}
  });

  // Retry buttons for Error States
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
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        io.unobserve(entry.target);
      }
    }
  }, { threshold: 0.08 });
  nodes.forEach((n) => io.observe(n));
}

async function loadAll() {
  const errGlobal = el('global-error-banner');
  if (errGlobal) errGlobal.classList.add('is-hidden');

  try {
    const data = await fetchSummary();
    state.summary = data;
    state.enriched = enrichCurrencies(data.currencies);

    // Check Stale Data (> 72h)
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
    await yieldFrame();

    if (!state.globe) {
      state.globe = createEditorialGlobe('currency-globe-canvas', {
        onSelectCurrency: (code, scrollToDesk) => selectCurrency(code, Boolean(scrollToDesk), false)
      });
    }
    if (state.globe) state.globe.setCurrencies(data.currencies);

    const hash = (window.location.hash || '').replace('#', '').toUpperCase();
    const valid = new Set(data.currencies.map((c) => c.code));
    const initial = valid.has(hash) ? hash : (valid.has('IDR') ? 'IDR' : data.currencies[0].code);
    await selectCurrency(initial, false, false);
  } catch (err) {
    console.error('Bootstrap error:', err);
    if (errGlobal) errGlobal.classList.remove('is-hidden');
    el('global-pulse-narrative').textContent = 'Unable to load daily currency data right now.';
  }
}

function boot() {
  hydrateIcons();
  updateThemeButton();
  state.fcChart = createForecastChart('chart-forecast');
  state.spcChart = createControlChart('chart-spc');
  wireEvents();
  wireScrollReveal();
  loadAll();
}

boot();
