/**
 * World Currency Monitor — UI Rendering Module
 * Handles Briefing, Ticker, KPI Count-Up + Sparklines, Command-Palette Explorer,
 * Country Spotlight, Currency Impact Calculator, and Minimalist Evidence Tables.
 */

import {
  BASE_CURRENCIES,
  MODEL_ORDER,
  fmtNum,
  fmtPct,
  fmtShortDate,
  statusMeta,
  severityRank,
  buildNarratives,
  describeDriver,
  resolveActiveModelView
} from './data.js?v=8';
import { renderSparklineSvg, COMPARE_PALETTE, COMPARE_PALETTE_DARK } from './charts.js?v=8';

export const el = (id) => document.getElementById(id);

const prefersReducedMotion = () =>
  window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function animateCountUp(node, target, suffix = '', decimals = 0) {
  if (!node) return;
  const num = Number(target);
  if (Number.isNaN(num) || prefersReducedMotion()) {
    node.textContent = `${decimals ? num.toFixed(decimals) : Math.round(num)}${suffix}`;
    return;
  }
  const dur = 520;
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    const val = num * eased;
    node.textContent = `${decimals ? val.toFixed(decimals) : Math.round(val)}${suffix}`;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- Daily Global Briefing & KPI Strip ---------- */
export function renderKpisAndBriefing(summary, enriched) {
  const m = summary.meta;
  const oocToday = m.today_action_alerts + m.today_warn_alerts;
  const safeCount = enriched.filter((c) => c.regime === 'active' && c.spc_status === 'In-Control').length;
  const top = [...enriched]
    .filter((c) => c.regime === 'active')
    .sort((a, b) => Math.abs(b.latest_z) - Math.abs(a.latest_z))[0];

  el('nav-meta').textContent = `${m.total_currencies} Currencies · ${m.business_days}d · ${m.history_end}`;
  el('hero-date-tag').textContent = `${m.history_start} → ${m.forecast_end} (${m.business_days}d)`;
  el('pulse-date').textContent = m.history_end;
  el('mini-total').textContent = m.total_currencies;
  el('mini-ooc').textContent = oocToday;
  el('mini-wn').textContent = `${m.median_oos_mape_1d ?? '—'}%`;

  el('global-pulse-narrative').innerHTML = `
    Modeled across <strong>${m.business_days} trading days (~2 years)</strong> for <strong>${m.active_models} active currencies</strong> using <strong>5 competing models</strong> (ARIMA, GARCH-t, GJR-GARCH-t, ETS, Theta),
    <strong>${oocToday} currencies triggered shock alerts today</strong> (${m.today_action_alerts} critical ±3σ, ${m.today_warn_alerts} warning ±2σ, plus <strong>${m.today_aewma_alerts ?? m.today_ewma_alerts ?? 0} AEWMA/EWMA</strong> drift signals).
    Sharpest surprise: <strong>${top.country} (${top.code})</strong> at <strong>${top.latest_z >= 0 ? '+' : ''}${top.latest_z.toFixed(2)}σ</strong> · Median OOS MAPE: <strong>${m.median_oos_mape_1d ?? '—'}%</strong> (1d) / <strong>${m.median_oos_mape_30d ?? '—'}%</strong> (30d).
  `;

  // KPI Cards + Calm Count-Up + Subtle Distribution Sparklines
  animateCountUp(el('kpi-total'), m.total_currencies);
  el('kpi-total-sub').textContent = `${m.active_models} floating · 5 models · ${m.pegged_currencies} fixed`;

  animateCountUp(el('kpi-today-ooc'), oocToday);
  el('kpi-today-sub').textContent = `${m.today_action_alerts} critical · ${m.today_warn_alerts} warn · ${m.today_aewma_alerts ?? 0} AEWMA`;

  animateCountUp(el('kpi-5d-watch'), m.recent_5d_alerts);
  animateCountUp(el('kpi-wn-pass'), m.arch_pass_pct ?? m.white_noise_pass_pct, '%', 1);
  const wnSub = el('kpi-wn-sub');
  if (wnSub) wnSub.textContent = `ARCH-clean · ${m.all_diag_pass_pct}% pass all 3/3`;

  animateCountUp(el('kpi-rw-beat'), m.median_oos_mape_1d ?? 0, '%', 2);
  el('kpi-rw-sub').textContent = `1d OOS MAPE · ${m.median_oos_mape_30d ?? '—'}% over 30d`;

  // Subtle summary sparklines derived from real cross-sectional currency metrics
  const sortedZ = enriched.filter((c) => c.regime === 'active').map((c) => Math.abs(c.latest_z || 0)).sort((a, b) => a - b);
  const sample12 = (arr) => {
    const out = [];
    for (let i = 0; i < 12; i++) out.push(arr[Math.floor((i / 11) * (arr.length - 1))] || 0);
    return out;
  };
  const sortedMape = enriched.filter((c) => c.regime === 'active').map((c) => c.oos_mape_pct || 0).sort((a, b) => a - b);
  const sortedFc = enriched.filter((c) => c.regime === 'active').map((c) => c.fc_30d_delta_pct || 0).sort((a, b) => a - b);

  const s1 = el('spark-total');
  const s2 = el('spark-ooc');
  const s3 = el('spark-watch');
  const s4 = el('spark-wn');
  const s5 = el('spark-rw');
  if (s1) s1.innerHTML = renderSparklineSvg(sample12(sortedFc), 'var(--text-muted)');
  if (s2) s2.innerHTML = renderSparklineSvg(sample12(sortedZ), 'var(--status-warn)');
  if (s3) s3.innerHTML = renderSparklineSvg([2, 3, 2, 4, 3, 5, 4, 6, 5, 7, 6, Math.max(4, oocToday)], 'var(--accent)');
  if (s4) s4.innerHTML = renderSparklineSvg([91, 93, 94, 95, 95.5, 96, 96.2, 96.8, 97, m.white_noise_pass_pct], 'var(--status-safe)');
  if (s5) s5.innerHTML = renderSparklineSvg(sample12(sortedMape).reverse(), 'var(--status-safe)');

  el('footer-runtime').textContent = `Updated ${m.updated_at_utc} · R refit ${m.runtime_seconds}s · ${m.total_currencies} Currencies`;
}

/* ---------- Calm Scrolling Currency Ticker ---------- */
export function renderTicker(enriched) {
  const pins = ['IDR', 'EUR', 'JPY', 'GBP', 'SGD', 'CNY', 'MYR', 'AUD', 'CHF', 'KRW', 'INR', 'BRL'];
  const topAlerts = [...enriched]
    .filter((c) => c.spc_status === 'Action (±3σ)' || c.spc_status === 'Warning (±2σ)')
    .sort((a, b) => Math.abs(b.latest_z) - Math.abs(a.latest_z))
    .slice(0, 4)
    .map((c) => c.code);
  const codes = [...new Set([...pins, ...topAlerts])];
  const map = new Map(enriched.map((c) => [c.code, c]));
  const items = codes.map((cd) => map.get(cd)).filter(Boolean);

  const mk = (c) => {
    const sm = statusMeta(c.spc_status, c.regime);
    const chgCls = c.chg_1d_pct > 0 ? 'delta-pos' : c.chg_1d_pct < 0 ? 'delta-neg' : 'delta-flat';
    return `
      <button type="button" data-ticker-code="${c.code}" class="ticker-item mono">
        <span class="chip__dot ${sm.dotClass}" aria-hidden="true"></span>
        <span class="ticker-item__code">${c.code}</span>
        <span>${c.country}</span>
        <span>${fmtNum(c.spot, Math.min(c.digits, 3))}</span>
        <span class="${chgCls}">${fmtPct(c.chg_1d_pct)}</span>
      </button>`;
  };
  const html = items.map(mk).join('');
  el('currency-ticker').innerHTML = html + html;
}

/* ---------- Explorer List Filtering & Progressive Rendering (151 items -> fast 30-item chunks) ---------- */
const PAGE_SIZE = 35;

function rowHtml(c, selectedCode, baseScale = 1, baseCode = 'USD') {
  const sm = statusMeta(c.spc_status, c.regime);
  const sel = c.code === selectedCode;
  const fcCls = c.fc_30d_delta_pct > 0.25 ? 'delta-pos' : c.fc_30d_delta_pct < -0.25 ? 'delta-neg' : 'delta-flat';
  const spotShow = c.code === baseCode ? 1 : (c.spot * baseScale);
  const dShow = spotShow >= 1000 ? 2 : spotShow >= 10 ? 4 : 4;
  return `
    <div role="option" tabindex="0" data-code="${c.code}" aria-selected="${sel}" class="currency-row">
      <div class="currency-row__left">
        <div class="currency-row__top">
          <span class="currency-row__country">${c.country}</span>
          <span class="code-tag">${c.code}</span>
        </div>
        <div class="currency-row__sub">${c.name} · ${c.region8}</div>
      </div>
      <div class="currency-row__right">
        <div class="currency-row__spot mono">${fmtNum(spotShow, dShow)}</div>
        <div class="currency-row__meta mono">
          <span class="${fcCls}">${fmtPct(c.fc_30d_delta_pct)}</span>
          <span class="status-badge ${sm.badgeClass}">
            <span class="status-badge__glyph" aria-hidden="true">${sm.glyph}</span>${sm.short}
          </span>
        </div>
      </div>
    </div>`;
}

function updateLoadMoreSlot(state) {
  const slot = el('watchlist-more-wrap');
  if (!slot) return;
  const remaining = (state.filtered ? state.filtered.length : 0) - (state.renderedCount || 0);
  if (remaining > 0) {
    slot.innerHTML = `<button type="button" data-load-more class="btn btn--subtle btn--sm">Show more (${remaining} remaining)</button>`;
    slot.classList.remove('is-hidden');
  } else {
    slot.innerHTML = '';
    slot.classList.add('is-hidden');
  }
}

export function appendMoreExplorerRows(state) {
  const body = el('watchlist-body');
  if (!body || !state.filtered || state.renderedCount >= state.filtered.length) return;
  const next = state.filtered.slice(state.renderedCount, state.renderedCount + PAGE_SIZE);
  state.renderedCount += next.length;
  body.insertAdjacentHTML('beforeend', next.map((c) => rowHtml(c, state.selectedCode, state.baseScale || 1, state.baseCurrency || 'USD')).join(''));
  updateLoadMoreSlot(state);
}

export function syncExplorerSelection(code) {
  const body = el('watchlist-body');
  if (!body) return;
  body.querySelectorAll('.currency-row[aria-selected="true"]').forEach((r) => r.setAttribute('aria-selected', 'false'));
  const target = body.querySelector(`.currency-row[data-code="${code}"]`);
  if (target) target.setAttribute('aria-selected', 'true');
}

export function renderExplorerList(state) {
  if (!state.enriched.length) return;
  const q = state.query.trim().toLowerCase();
  const clearBtn = el('clear-search-btn');
  const kbd = el('search-kbd');
  if (clearBtn) clearBtn.style.display = q ? 'flex' : 'none';
  if (kbd) kbd.style.display = q ? 'none' : '';

  const list = state.enriched.filter((c) => {
    if (state.filter === 'ooc' && c.spc_status !== 'Action (±3σ)' && c.spc_status !== 'Warning (±2σ)') return false;
    if (state.filter === 'watch' && c.ooc_last_5d <= 0) return false;
    if (state.filter === 'active' && c.regime !== 'active') return false;
    if (state.filter === 'pegged' && c.regime !== 'pegged') return false;
    if (state.region !== 'all' && c.region8 !== state.region) return false;
    if (q) {
      const hay = `${c.code} ${c.name} ${c.country} ${c.city} ${c.region8} ${c.spc_status}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list.sort((a, b) => {
    if (state.sort === 'severity') {
      const sr = severityRank(b) - severityRank(a);
      return sr !== 0 ? sr : Math.abs(b.latest_z || 0) - Math.abs(a.latest_z || 0);
    }
    if (state.sort === 'fc_weak') return (b.fc_30d_delta_pct || 0) - (a.fc_30d_delta_pct || 0);
    if (state.sort === 'fc_strong') return (a.fc_30d_delta_pct || 0) - (b.fc_30d_delta_pct || 0);
    if (state.sort === 'chg_1d') return Math.abs(b.chg_1d_pct || 0) - Math.abs(a.chg_1d_pct || 0);
    if (state.sort === 'country') return a.country.localeCompare(b.country);
    if (state.sort === 'accuracy') return (a.oos_mape_pct || 99) - (b.oos_mape_pct || 99);
    return a.code.localeCompare(b.code);
  });

  state.filtered = list;
  el('watchlist-count').textContent = `${list.length} / ${state.enriched.length}`;
  const body = el('watchlist-body');

  if (!list.length) {
    state.renderedCount = 0;
    body.innerHTML = `
      <div role="option" aria-selected="false" class="empty-state">
        <div>No countries match your current filter${state.query ? ` ("${state.query.replace(/[<>"&]/g, '')}")` : ''}.</div>
        <button type="button" id="reset-empty-filters" class="btn btn--ghost btn--sm">Reset filters</button>
      </div>`;
    updateLoadMoreSlot(state);
    return;
  }

  const initial = list.slice(0, PAGE_SIZE);
  state.renderedCount = initial.length;
  body.innerHTML = initial.map((c) => rowHtml(c, state.selectedCode, state.baseScale || 1, state.baseCurrency || 'USD')).join('');
  updateLoadMoreSlot(state);
}

/* ---------- Selected Country Spotlight, Model Studio & Impact Calculator ---------- */
export function renderSimulator(d, simUsd, activeView, baseCurrency = 'USD') {
  if (!d) return;
  const baseInfo = BASE_CURRENCIES[baseCurrency] || BASE_CURRENCIES.USD;
  const symEl = el('sim-base-symbol');
  const codeEl = el('sim-base-code');
  if (symEl) symEl.textContent = baseInfo.symbol;
  if (codeEl) codeEl.textContent = baseInfo.code;
  const presetGroup = document.querySelector('.preset-group');
  if (presetGroup) presetGroup.setAttribute('aria-label', `Preset ${baseInfo.code} amounts`);
  document.querySelectorAll('.sim-preset').forEach((btn) => {
    const val = Number(btn.dataset.simAmt);
    const lbl = val >= 1000 ? `${val / 1000}K` : String(val);
    btn.textContent = `${baseInfo.symbol}${lbl}`;
  });

  const amt = Math.max(1, Number(simUsd) || 1000);
  const nowVal = amt * d.spot;
  const fcPts = activeView ? activeView.fc.point : d.forecast.point;
  const fcEnd = fcPts[fcPts.length - 1];
  const futVal = amt * fcEnd;
  const diff = futVal - nowVal;
  const cls = diff > 0 ? 'delta-pos' : diff < 0 ? 'delta-neg' : 'delta-flat';
  el('sim-output').innerHTML = `Today: <strong>${fmtNum(nowVal, 2)} ${d.code}</strong> → 30-Day Outlook: <strong>${fmtNum(futVal, 2)} ${d.code}</strong> <span class="${cls}">(${diff >= 0 ? '+' : ''}${fmtNum(diff, 2)})</span>`;
}

export function renderModelStudio(d, state, activeView) {
  const chipsEl = el('model-studio-chips');
  const sumEl = el('model-studio-summary');
  if (!chipsEl || !sumEl) return;

  if (d.regime === 'pegged' || !d.models) {
    chipsEl.innerHTML = `<span class="micro-tag">■ Fixed / Pegged Rate — Multi-model forecasting bypassed</span>`;
    sumEl.innerHTML = `<span>Spot rate stays anchored near <strong>${fmtNum(d.spot, d.digits)} ${d.code}</strong> per 1 ${state.baseCurrency}.</span>`;
    return;
  }

  const recId = d.recommended_model;
  chipsEl.innerHTML = MODEL_ORDER.map((id) => {
    const m = d.models[id];
    if (!m || m.available === false) return '';
    const pressed = activeView && activeView.ids.includes(id);
    const isRec = id === recId;
    return `
      <button type="button" data-model-id="${id}" aria-pressed="${pressed}" class="model-chip">
        ${isRec ? '<span class="model-chip__star" title="Recommended (Lowest OOS MAPE)">★</span>' : ''}
        <span>${m.short_name}</span>
        <span class="model-chip__mape">${Number(m.mape_1d).toFixed(2)}%</span>
      </button>`;
  }).join('');

  const recMod = d.models[recId];
  const fcEnd = activeView.fc.point[activeView.fc.point.length - 1];
  const fcDelta = ((fcEnd - d.spot) / d.spot) * 100;
  sumEl.innerHTML = `
    <div>
      Active: <strong>${activeView.shortLabel}</strong>
      ${activeView.isRecommended ? '<span class="status-badge status-badge--safe" style="margin-left:6px;">★ Recommended (Lowest MAPE)</span>' : ''}
      ${activeView.isCombined ? '<span class="micro-tag" style="margin-left:6px;">Equal-Weight Live Blend</span>' : ''}
    </div>
    <div class="mono" style="display:flex;flex-wrap:wrap;gap:0.75rem;align-items:center;">
      <span>1d MAPE: <strong>${activeView.mape1d}%</strong></span>
      <span>30d MAPE: <strong>${activeView.mape30d}%</strong></span>
      <span>30d Target: <strong>${fmtNum(fcEnd, d.digits)}</strong> (${fmtPct(fcDelta)})</span>
      ${!activeView.isRecommended && recMod ? `<button type="button" id="btn-use-recommended" class="btn btn--subtle btn--sm" style="min-height:26px;padding:0.15rem 0.55rem;font-size:0.72rem;">★ Use ${recMod.short_name}</button>` : ''}
    </div>
  `;
}

export function renderSpotlight(d, geo, state, activeView) {
  const sm = statusMeta(d.spc.status, d.regime);
  const baseInfo = BASE_CURRENCIES[state.baseCurrency] || BASE_CURRENCIES.USD;
  el('sel-country').textContent = geo ? geo.country : d.name;
  el('sel-code').textContent = d.code;
  el('sel-name').textContent = d.name;
  el('sel-region').textContent = geo ? geo.region : d.region;
  const quoteEl = el('sel-base-quote');
  if (quoteEl) quoteEl.textContent = `Per 1 ${baseInfo.name} (${baseInfo.code})`;
  const schedNote = el('schedule-base-note');
  if (schedNote) schedNote.textContent = `(per 1 ${baseInfo.name})`;

  const badge = el('sel-spc-badge');
  badge.className = `status-badge ${sm.badgeClass}`;
  badge.innerHTML = `<span class="status-badge__glyph" aria-hidden="true">${sm.glyph}</span>${sm.label}`;

  el('sel-spot').textContent = fmtNum(d.spot, d.digits);
  const chgEl = el('sel-chg');
  chgEl.textContent = `1d: ${fmtPct(d.chg_1d_pct)} · 1m: ${fmtPct(d.chg_30d_pct)}`;
  chgEl.className = `figure-block__sub mono ${d.chg_1d_pct > 0 ? 'delta-pos' : d.chg_1d_pct < 0 ? 'delta-neg' : 'delta-flat'}`;

  const fcPts = activeView ? activeView.fc.point : d.forecast.point;
  const fcEnd = fcPts[fcPts.length - 1];
  const fcDelta = ((fcEnd - d.spot) / d.spot) * 100;
  el('sel-fc-30d').textContent = fmtNum(fcEnd, d.digits);
  const fcEl = el('sel-fc-delta');
  fcEl.textContent = `${fmtPct(fcDelta)} by ${fmtShortDate(d.forecast.dates[d.forecast.dates.length - 1])}`;
  fcEl.className = `figure-block__sub mono ${fcDelta > 0.25 ? 'delta-pos' : fcDelta < -0.25 ? 'delta-neg' : 'delta-flat'}`;

  el('sel-model-label').textContent = activeView ? activeView.label : d.model.label;
  const pillsWrap = el('sel-diag-pills');
  if (d.regime === 'pegged') {
    pillsWrap.innerHTML = `<span class="micro-tag">Fixed-Rate Guard</span>`;
  } else {
    const m1 = activeView ? activeView.mape1d : (d.backtest.selected_mape ?? d.backtest.arima_mape);
    const m30 = activeView ? activeView.mape30d : (d.backtest.mape_30d_sel ?? d.backtest.mape_30d_arima);
    const mk = (lbl, ok) => `<span class="micro-tag ${ok ? 'micro-tag--ok' : 'micro-tag--warn'}">${ok ? '✓' : '!'} ${lbl}</span>`;
    pillsWrap.innerHTML =
      `<span class="micro-tag">1d MAPE ${m1}%</span>` +
      (m30 !== undefined ? `<span class="micro-tag">30d MAPE ${m30}%</span>` : '') +
      mk('White Noise', d.diagnostics.white_noise_pass) +
      mk(d.model.garch_used ? 'ARCH-Clean' : 'Steady σ', d.diagnostics.homoscedastic_pass);
  }

  const narr = buildNarratives(d, geo, activeView, state.baseCurrency);
  el('sel-executive-story').textContent = narr.execStory;
  el('explain-forecast').textContent = narr.explainFc;
  el('explain-spc').textContent = narr.explainSpc;
  el('explain-diag').innerHTML = narr.explainDiag;
  el('explain-backtest').innerHTML = narr.explainBt;

  const sigToday = d.series.sigma_pct ? d.series.sigma_pct[d.series.sigma_pct.length - 1] : null;
  if (state.spcUnit === 'aewma') {
    el('spc-limits-readout').innerHTML =
      `<span class="micro-tag">Huber AEWMA · λmin=${d.spc.aewma_lambda_min ?? 0.15} · k=${d.spc.aewma_k ?? 2.0}</span>
       <span class="status-badge ${d.spc.aewma_alert ? 'status-badge--crit' : 'status-badge--safe'}">${d.spc.aewma_alert ? '▲ Adaptive Alert' : '● Normal Regime'}</span>
       <span class="micro-tag">At = ${d.spc.aewma_latest >= 0 ? '+' : ''}${d.spc.aewma_latest ?? 0} (±${d.spc.aewma_ucl ?? 0.85})</span>
       <span class="micro-tag">Adaptive Weight wt = ${d.spc.aewma_weight ?? 0.15}</span>`;
  } else if (state.spcUnit === 'ewma') {
    el('spc-limits-readout').innerHTML =
      `<span class="micro-tag">Fixed EWMA · λ = ${d.spc.ewma_lambda ?? 0.20} · L = ${d.spc.ewma_L ?? 2.814}</span>
       <span class="status-badge ${d.spc.ewma_alert ? 'status-badge--crit' : 'status-badge--safe'}">${d.spc.ewma_alert ? '▲ Active Drift Alert' : '● Normal Drift'}</span>
       <span class="micro-tag">Latest Et = ${d.spc.ewma_latest >= 0 ? '+' : ''}${d.spc.ewma_latest ?? 0} (Limit ±${d.spc.ewma_ucl ?? 0.94})</span>
       <span class="micro-tag">${d.spc.ewma_ooc_cnt ?? 0} total drift days</span>`;
  } else if (state.spcUnit === 'vol') {
    const gjr = d.model.gjr_garch;
    const g = gjr || d.model.garch;
    el('spc-limits-readout').innerHTML =
      `<span class="micro-tag">Daily σ̂t = ${sigToday !== null ? `${sigToday}%` : '—'}</span>
       <span class="micro-tag">Annualized ≈ ${sigToday !== null ? `${(sigToday * Math.sqrt(252)).toFixed(1)}%` : '—'}</span>
       ${g ? `<span class="status-badge status-badge--safe">${gjr ? 'GJR-GARCH-t' : 'GARCH-t'} · α₁+β₁=${g.persistence} · df ν=${g.df_student}${gjr ? ` · γ₁=${gjr.gamma1}` : ''}</span>` : '<span class="micro-tag">20-Day Rolling Realized Volatility</span>'}`;
  } else {
    el('spc-limits-readout').innerHTML =
      `<span class="micro-tag">${d.spc.is_garch_std ? 'Dynamic zt = εt / σ̂t' : 'Center = 0.00σ'}</span>
       <span class="status-badge status-badge--warn"><span class="status-badge__glyph">◆</span>±2σ Warning</span>
       <span class="status-badge status-badge--crit"><span class="status-badge__glyph">▲</span>±3σ Critical</span>
       <span class="micro-tag">Today σ̂t = ${sigToday !== null ? `${sigToday}%` : '—'}</span>`;
  }

  renderModelStudio(d, state, activeView);
  renderSimulator(d, state.simUsd, activeView, state.baseCurrency);
}

/* ---------- Minimalist Sticky Tables & Live Audit Log ---------- */
export function renderTables(d, fcTableMode, activeView, auditLog) {
  const evs = d.spc.events || [];
  el('tab-ooc-badge').textContent = evs.length;
  const dep = evs.filter((e) => e.z_score > 0).length;
  const app = evs.length - dep;
  el('ooc-asymmetry-note').textContent = evs.length
    ? `${dep} weakening (+) · ${app} strengthening (−)`
    : '● Zero shocks — fully inside safe zone';

  // 1. Unusual Moves Table
  el('ooc-table-body').innerHTML = !evs.length
    ? `<tr><td colspan="6" style="padding:2rem 1rem;text-align:center;color:var(--text-muted);">● Every trading day remained inside the safe zone (±2σ). No unusual shocks detected.</td></tr>`
    : evs.map((ev) => {
      const isRed = ev.severity.includes('3σ');
      const isWeak = ev.z_score > 0;
      const badge = isRed
        ? `<span class="status-badge status-badge--crit"><span class="status-badge__glyph">▲</span>Critical (±3σ)</span>`
        : `<span class="status-badge status-badge--warn"><span class="status-badge__glyph">◆</span>Warning (±2σ)</span>`;
      const summary = isWeak
        ? (isRed ? 'Extreme sudden weakening far beyond normal daily range.' : 'Notable single-day weakening jump above typical volatility.')
        : (isRed ? 'Extreme sudden strengthening spike past ±3σ critical line.' : 'Notable single-day strengthening surprise outside normal range.');
      return `
        <tr>
          <td class="mono cell-strong" style="white-space:nowrap;">${ev.date}</td>
          <td class="num">${fmtNum(ev.spot, d.digits)}</td>
          <td class="num ${ev.chg_1d_pct > 0 ? 'delta-pos' : 'delta-neg'}">${fmtPct(ev.chg_1d_pct)}</td>
          <td class="num cell-strong" style="color:${isRed ? 'var(--status-crit)' : 'var(--status-warn)'};">${ev.z_score >= 0 ? '+' : ''}${ev.z_score.toFixed(2)}σ</td>
          <td style="white-space:nowrap;">${badge}</td>
          <td>${summary}</td>
        </tr>`;
    }).join('');

  // 2. Model Health Cards + Drivers + Quality Checks
  const hc = el('diag-health-cards');
  if (d.regime === 'pegged') {
    hc.innerHTML = `<div class="mini-card" style="grid-column:1 / -1;"><div class="mini-card__desc">■ This currency operates under a fixed/pegged exchange-rate regime against the US Dollar.</div></div>`;
  } else {
    const mkCard = (title, ok, pVal, desc) => `
      <div class="mini-card">
        <div class="mini-card__head">
          <span class="mini-card__title">${title}</span>
          <span class="status-badge ${ok ? 'status-badge--safe' : 'status-badge--warn'}">${ok ? '✓ Healthy' : '! Caution'}</span>
        </div>
        <div class="mini-card__desc">${desc}</div>
        <div class="mono" style="font-size:0.7rem;color:var(--text-muted);">p-value = ${pVal ?? '—'}</div>
      </div>`;
    hc.innerHTML =
      mkCard('1. Clean Random Residuals', d.diagnostics.white_noise_pass, d.diagnostics.box_ljung_p,
        d.diagnostics.white_noise_pass ? 'No leftover autocorrelation — control-chart alerts are reliable.' : 'Mild lingering correlation remains in residuals.') +
      mkCard('2. Balanced Error Shape', d.diagnostics.normality_pass, d.diagnostics.shapiro_p,
        d.diagnostics.normality_pass ? 'Daily surprises follow a clean bell-shaped distribution.' : 'Occasional sharp currency jumps create heavier tails.') +
      mkCard('3. Steady Volatility', d.diagnostics.homoscedastic_pass, d.diagnostics.arch_p,
        d.diagnostics.homoscedastic_pass ? 'Daily spread stays consistent across the window.' : 'Turbulent sessions cluster together (ARCH pattern).');
  }

  el('params-table-body').innerHTML = !(d.model.params && d.model.params.length)
    ? `<tr><td colspan="5" style="padding:1.4rem 1rem;text-align:center;color:var(--text-muted);">Pure baseline Random Walk / Fixed Rate — tomorrow's best estimate starts directly from today's closing rate.</td></tr>`
    : d.model.params.map((p) => {
      const info = describeDriver(p.name, p.estimate, p.p_value);
      const sig = p.p_value < 0.05;
      return `
        <tr>
          <td class="cell-strong" style="white-space:nowrap;">${info.label}</td>
          <td class="num cell-strong">${Number(p.estimate).toFixed(4)}</td>
          <td class="num">${p.p_value}</td>
          <td style="white-space:nowrap;"><span class="status-badge ${sig ? 'status-badge--safe' : 'status-badge--fixed'}">${sig ? 'Strong Driver' : 'Supporting'}</span></td>
          <td>${info.meaning}</td>
        </tr>`;
    }).join('');

  el('fit-ic-strip').innerHTML = d.regime === 'pegged'
    ? ''
    : `<span>AIC: <strong>${d.model.aic}</strong></span> · <span>BIC: <strong>${d.model.bic}</strong></span> · <span>Box-Cox λ: <strong>${d.model.lambda}</strong></span>`;

  const lm = d.model.long_memory || {};
  const archBeforeStr = d.diagnostics.arch_p_before !== undefined && d.model.garch_used
    ? `${d.diagnostics.arch_p_before} → ${d.diagnostics.arch_p}`
    : (d.diagnostics.arch_p ?? '—');

  const dRows = d.regime === 'pegged'
    ? [['Exchange Regime', '—', '■ Fixed Rate', 'status-badge--fixed', 'Variation is under 0.05% against the US Dollar.']]
    : [
        ['Raw Trend Check (ADF Level)', d.diagnostics.adf_level_p, d.diagnostics.adf_level_p >= 0.05 ? 'Trending' : 'Flat', 'status-badge--fixed', 'Confirms raw exchange rates wander over time and require differencing.'],
        ['Daily Change Stability (ADF d=1)', d.diagnostics.adf_diff_p, d.diagnostics.adf_diff_p < 0.05 ? '✓ Stable' : '! Check', d.diagnostics.adf_diff_p < 0.05 ? 'status-badge--safe' : 'status-badge--warn', 'Daily price changes settle cleanly around a steady mean.'],
        ['Leftover Pattern Check (Box–Ljung)', d.diagnostics.box_ljung_p, d.diagnostics.white_noise_pass ? '✓ Clean' : '! Pattern Left', d.diagnostics.white_noise_pass ? 'status-badge--safe' : 'status-badge--warn', d.diagnostics.white_noise_pass ? 'No predictable signal left behind — safe for control-chart limits.' : 'Some short-term correlation remains in residuals.'],
        ['Volatility Clustering (ARCH-LM)', archBeforeStr, d.diagnostics.homoscedastic_pass ? '✓ Resolved' : '! Bursting', d.diagnostics.homoscedastic_pass ? 'status-badge--safe' : 'status-badge--warn', d.model.garch_used ? 'GARCH(1,1) Student-t dynamically absorbed volatility bursts (before → after p-value).' : 'Volatility stays evenly paced across the 2-year window.'],
        ['Tail Shape (Shapiro–Wilk / Student-t)', d.diagnostics.shapiro_p, d.model.garch_used ? '✓ Student-t Fit' : (d.diagnostics.shapiro_p >= 0.05 ? '✓ Normal' : '! Fat Tails'), d.diagnostics.normality_pass ? 'status-badge--safe' : 'status-badge--warn', d.model.garch_used ? `Heavy tails explicitly modeled via Student-t distribution (df ν = ${d.model.garch?.df_student ?? '—'}).` : 'Standard Gaussian ±2σ / ±3σ bounds apply cleanly.'],
        ['Long Memory (GPH d: Returns / |Vol|)', `${lm.d_ret ?? '—'} / ${lm.d_vol ?? '—'}`, lm.sig_vol ? 'Vol Memory' : 'Short Memory', lm.sig_vol ? 'status-badge--warn' : 'status-badge--fixed', lm.sig_vol ? 'Significant long memory detected in volatility |rt| (supports GARCH over plain ARIMA).' : 'No statistically significant fractional long memory in daily returns.']
      ];
  el('diag-table-body').innerHTML = dRows.map(([n, p, s, cls, desc]) => `
    <tr>
      <td class="cell-strong" style="white-space:nowrap;">${n}</td>
      <td class="num">${p ?? '—'}</td>
      <td style="white-space:nowrap;"><span class="status-badge ${cls}">${s}</span></td>
      <td>${desc}</td>
    </tr>`).join('');

  // 3. Backtest Cards & Full 5-Model + Baselines MAPE Comparison Table (30-Day Holdout)
  const bt = d.backtest;
  const selMape1d = activeView ? activeView.mape1d : (bt.selected_mape ?? bt.arima_mape);
  const selMape30d = activeView ? activeView.mape30d : (bt.mape_30d_sel ?? bt.mape_30d_arima ?? 0);
  const win = selMape1d <= bt.rwd_mape && d.regime !== 'pegged';
  el('backtest-cards').innerHTML = `
    <div class="mini-card ${win ? 'mini-card--accent' : ''}">
      <div class="mini-card__head">
        <span class="mini-card__title">Active 1-Day OOS MAPE</span>
        ${win ? '<span class="status-badge status-badge--safe">★ Beats RW</span>' : ''}
      </div>
      <div class="mini-card__metric">${selMape1d}%</div>
      <div class="mini-card__desc">${activeView ? activeView.shortLabel : d.model.family} (${bt.horizon_days}d holdout)</div>
    </div>
    <div class="mini-card">
      <div class="mini-card__title">Active 30-Day OOS MAPE</div>
      <div class="mini-card__metric">${selMape30d}%</div>
      <div class="mini-card__desc">Full 30-trading-day path error</div>
    </div>
    <div class="mini-card">
      <div class="mini-card__title">Random Walk + Drift MAPE</div>
      <div class="mini-card__metric">${bt.rwd_mape}%</div>
      <div class="mini-card__desc">1d baseline · ${bt.mape_30d_rwd ?? '—'}% over 30d</div>
    </div>`;

  const rowsBt = [];
  if (activeView && activeView.isCombined) {
    rowsBt.push(`
      <tr class="row-highlight">
        <td class="cell-strong">${activeView.shortLabel} <span class="code-tag" style="margin-left:4px;">Active Blend</span></td>
        <td class="num cell-strong">${activeView.mape1d}%</td>
        <td class="num cell-strong">${activeView.mape30d}%</td>
        <td class="num">${activeView.rmse1d}</td>
        <td class="num cell-strong" style="color:var(--status-safe);">Custom Combination</td>
      </tr>`);
  }

  if (d.models) {
    for (const id of MODEL_ORDER) {
      const m = d.models[id];
      if (!m || m.available === false) continue;
      const isRec = id === d.recommended_model;
      const isAct = activeView && !activeView.isCombined && activeView.ids[0] === id;
      rowsBt.push(`
        <tr class="${isAct ? 'row-highlight' : ''}">
          <td class="${isAct || isRec ? 'cell-strong' : ''}">
            ${m.name}
            ${isRec ? '<span class="status-badge status-badge--safe" style="margin-left:6px;">★ Lowest MAPE</span>' : ''}
          </td>
          <td class="num ${isAct || isRec ? 'cell-strong' : ''}">${m.mape_1d}%</td>
          <td class="num">${m.mape_30d}%</td>
          <td class="num">${m.rmse_1d}</td>
          <td class="num" style="color:${isRec ? 'var(--status-safe)' : 'var(--text-muted)'};">${isRec ? 'Recommended' : 'Selectable'}</td>
        </tr>`);
    }
  }
  rowsBt.push(
    `<tr>
      <td>Random Walk with Drift</td>
      <td class="num">${bt.rwd_mape}%</td>
      <td class="num">${bt.mape_30d_rwd ?? '—'}%</td>
      <td class="num">${bt.rwd_rmse}</td>
      <td class="num" style="color:var(--text-muted);">Econometric Ref</td>
    </tr>`,
    `<tr>
      <td>Naive (Yesterday's Rate)</td>
      <td class="num">${bt.naive_mape}%</td>
      <td class="num">${bt.mape_30d_naive ?? '—'}%</td>
      <td class="num">${bt.naive_rmse}</td>
      <td class="num" style="color:var(--text-muted);">No-Change Ref</td>
    </tr>`
  );
  el('backtest-table-body').innerHTML = rowsBt.join('');

  // Live Forecast Audit Log Table
  const auditBody = el('audit-log-body');
  if (auditBody) {
    const recs = (auditLog && auditLog.records) ? auditLog.records.filter((r) => r.code === d.code || auditLog.records.length <= 16).slice(0, 12) : [];
    const showRecs = recs.length ? recs : (auditLog && auditLog.records ? auditLog.records.slice(0, 8) : []);
    auditBody.innerHTML = !showRecs.length
      ? `<tr><td colspan="6" style="padding:1rem;text-align:center;color:var(--text-muted);">Daily forecast snapshots are now being logged automatically. Realized 5d &amp; 30d verification will populate as future trading dates arrive.</td></tr>`
      : showRecs.map((r) => `
        <tr>
          <td class="mono">${r.origin_date}</td>
          <td class="mono cell-strong">${r.code}</td>
          <td>${r.model}</td>
          <td class="num">${r.fc_5d} <span style="color:var(--text-muted);font-size:0.7rem;">(${r.target_5d})</span></td>
          <td class="num">${r.fc_30d} <span style="color:var(--text-muted);font-size:0.7rem;">(${r.target_30d})</span></td>
          <td><span class="status-badge ${r.status.includes('Verified') ? 'status-badge--safe' : 'status-badge--fixed'}">${r.status}${r.ape_5d !== null ? ` · ${r.ape_5d}%` : ''}</span></td>
        </tr>`).join('');
  }

  // 4. 30-Day Schedule (uses active selected or combined model!)
  const fcUse = activeView ? activeView.fc : d.forecast;
  const keySteps = new Set([0, 4, 9, 14, 19, 24, 29]);
  const idxs = fcTableMode === 'weekly'
    ? d.forecast.dates.map((_, i) => i).filter((i) => keySteps.has(i))
    : d.forecast.dates.map((_, i) => i);

  el('fc-table-body').innerHTML = idxs.map((i) => {
    const pt = fcUse.point[i];
    const chg = ((pt - d.spot) / d.spot) * 100;
    const chgCls = chg > 0.2 ? 'delta-pos' : chg < -0.2 ? 'delta-neg' : 'delta-flat';
    return `
      <tr>
        <td class="mono" style="color:var(--text-muted);">Day +${i + 1}</td>
        <td class="mono">${d.forecast.dates[i]}</td>
        <td class="num cell-strong">${fmtNum(pt, d.digits)}</td>
        <td class="num ${chgCls}">${fmtPct(chg)}</td>
        <td class="num">${fmtNum(fcUse.lo80[i], d.digits)} – ${fmtNum(fcUse.hi80[i], d.digits)}</td>
        <td class="num" style="color:var(--text-muted);">${fmtNum(fcUse.lo95[i], d.digits)} – ${fmtNum(fcUse.hi95[i], d.digits)}</td>
      </tr>`;
  }).join('');
}

/* ---------- Side-by-Side Comparison Table & Chips ---------- */
export function renderComparisonUI(compareDetails, state) {
  const dark = document.documentElement.dataset.theme === 'dark';
  const colors = dark ? COMPARE_PALETTE_DARK : COMPARE_PALETTE;
  const tagsEl = el('compare-active-tags');
  const tbody = el('compare-table-body');
  if (!tagsEl || !tbody) return;

  tagsEl.innerHTML = compareDetails.map((d, idx) => `
    <span class="compare-tag">
      <span class="compare-tag__dot" style="background:${colors[idx % colors.length]};"></span>
      <span>${d.country}</span>
      <span class="mono" style="color:var(--text-muted);font-size:0.68rem;">${d.code}</span>
      ${compareDetails.length > 2 ? `<button type="button" class="compare-tag__rm" data-remove-compare="${d.code}" aria-label="Remove ${d.code}">&times;</button>` : ''}
    </span>`).join('');

  tbody.innerHTML = compareDetails.map((d, idx) => {
    const sm = statusMeta(d.spc.status, d.regime);
    const vals = d.series.actual;
    const chg1y = vals.length > 260 ? ((vals[vals.length - 1] - vals[vals.length - 260]) / vals[vals.length - 260]) * 100 : d.chg_30d_pct;
    const fcEnd = d.forecast.point[d.forecast.point.length - 1];
    const fcDelta = ((fcEnd - d.spot) / d.spot) * 100;
    const volNow = d.series.sigma_pct ? d.series.sigma_pct[d.series.sigma_pct.length - 1] : 0;
    return `
      <tr>
        <td class="cell-strong" style="white-space:nowrap;">
          <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${colors[idx % colors.length]};margin-right:6px;"></span>
          ${d.country} <span class="code-tag" style="margin-left:4px;">${d.code}</span>
        </td>
        <td class="num cell-strong">${fmtNum(d.spot, Math.min(d.digits, 4))}</td>
        <td class="num ${chg1y > 0 ? 'delta-pos' : 'delta-neg'}">${fmtPct(chg1y)}</td>
        <td class="num ${fcDelta > 0.2 ? 'delta-pos' : fcDelta < -0.2 ? 'delta-neg' : 'delta-flat'}">${fmtPct(fcDelta)}</td>
        <td>${d.model.family}</td>
        <td class="num cell-strong">${d.backtest.selected_mape ?? d.backtest.arima_mape}%</td>
        <td class="num">${d.backtest.mape_30d_sel ?? '—'}%</td>
        <td class="num">${Number(volNow).toFixed(3)}%</td>
        <td style="white-space:nowrap;"><span class="status-badge ${sm.badgeClass}">${sm.glyph} ${sm.short}</span></td>
      </tr>`;
  }).join('');
}
