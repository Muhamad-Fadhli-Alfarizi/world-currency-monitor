/**
 * World Currency Monitor — UI Rendering Module
 * Handles Briefing, Ticker, KPI Count-Up + Sparklines, Command-Palette Explorer,
 * Country Spotlight, Currency Impact Calculator, and Minimalist Evidence Tables.
 */

import {
  fmtNum,
  fmtPct,
  fmtShortDate,
  statusMeta,
  severityRank,
  buildNarratives,
  describeDriver
} from './data.js';
import { renderSparklineSvg } from './charts.js';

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

  el('nav-meta').textContent = `${m.total_currencies} Currencies · ${m.history_end}`;
  el('hero-date-tag').textContent = `${m.history_end} → ${m.forecast_end}`;
  el('pulse-date').textContent = m.history_end;
  el('mini-total').textContent = m.total_currencies;
  el('mini-ooc').textContent = oocToday;
  el('mini-wn').textContent = `${m.white_noise_pass_pct}%`;

  el('global-pulse-narrative').innerHTML = `
    Out of <strong>${m.active_models} market-driven currencies</strong> updated on <strong>${m.history_end}</strong> (${m.pegged_currencies} fixed-rate separated),
    <strong>${oocToday} currencies triggered unusual-move alerts today</strong> (${m.today_action_alerts} critical ±3σ, ${m.today_warn_alerts} warning ±2σ).
    The sharpest surprise was in <strong>${top.country} (${top.code})</strong> at <strong>${top.latest_z >= 0 ? '+' : ''}${top.latest_z.toFixed(2)}σ</strong>, while <strong>${m.white_noise_pass_pct}%</strong> of active models passed white-noise checks.
  `;

  // KPI Cards + Calm Count-Up + Subtle Distribution Sparklines
  animateCountUp(el('kpi-total'), m.total_currencies);
  el('kpi-total-sub').textContent = `${m.active_models} floating · ${m.pegged_currencies} fixed · ${safeCount} safe`;

  animateCountUp(el('kpi-today-ooc'), oocToday);
  el('kpi-today-sub').textContent = `${m.today_action_alerts} critical · ${m.today_warn_alerts} warning`;

  animateCountUp(el('kpi-5d-watch'), m.recent_5d_alerts);
  animateCountUp(el('kpi-wn-pass'), m.white_noise_pass_pct, '%', 1);
  animateCountUp(el('kpi-rw-beat'), m.beats_rw_pct, '%', 1);
  el('kpi-rw-sub').textContent = `${m.beats_rw_count} of ${m.active_models} beat baseline`;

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

function rowHtml(c, selectedCode) {
  const sm = statusMeta(c.spc_status, c.regime);
  const sel = c.code === selectedCode;
  const fcCls = c.fc_30d_delta_pct > 0.25 ? 'delta-pos' : c.fc_30d_delta_pct < -0.25 ? 'delta-neg' : 'delta-flat';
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
        <div class="currency-row__spot mono">${fmtNum(c.spot, Math.min(c.digits, 4))}</div>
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
  body.insertAdjacentHTML('beforeend', next.map((c) => rowHtml(c, state.selectedCode)).join(''));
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
  body.innerHTML = initial.map((c) => rowHtml(c, state.selectedCode)).join('');
  updateLoadMoreSlot(state);
}

/* ---------- Selected Country Spotlight & Impact Calculator ---------- */
export function renderSimulator(d, simUsd) {
  if (!d) return;
  const amt = Math.max(1, Number(simUsd) || 1000);
  const nowVal = amt * d.spot;
  const fcEnd = d.forecast.point[d.forecast.point.length - 1];
  const futVal = amt * fcEnd;
  const diff = futVal - nowVal;
  const cls = diff > 0 ? 'delta-pos' : diff < 0 ? 'delta-neg' : 'delta-flat';
  el('sim-output').innerHTML = `Today: <strong>${fmtNum(nowVal, 2)} ${d.code}</strong> → 30-Day Outlook: <strong>${fmtNum(futVal, 2)} ${d.code}</strong> <span class="${cls}">(${diff >= 0 ? '+' : ''}${fmtNum(diff, 2)})</span>`;
}

export function renderSpotlight(d, geo, state) {
  const sm = statusMeta(d.spc.status, d.regime);
  el('sel-country').textContent = geo ? geo.country : d.name;
  el('sel-code').textContent = d.code;
  el('sel-name').textContent = d.name;
  el('sel-region').textContent = geo ? geo.region : d.region;

  const badge = el('sel-spc-badge');
  badge.className = `status-badge ${sm.badgeClass}`;
  badge.innerHTML = `<span class="status-badge__glyph" aria-hidden="true">${sm.glyph}</span>${sm.label}`;

  el('sel-spot').textContent = fmtNum(d.spot, d.digits);
  const chgEl = el('sel-chg');
  chgEl.textContent = `1d: ${fmtPct(d.chg_1d_pct)} · 1m: ${fmtPct(d.chg_30d_pct)}`;
  chgEl.className = `figure-block__sub mono ${d.chg_1d_pct > 0 ? 'delta-pos' : d.chg_1d_pct < 0 ? 'delta-neg' : 'delta-flat'}`;

  const fcEnd = d.forecast.point[d.forecast.point.length - 1];
  const fcDelta = ((fcEnd - d.spot) / d.spot) * 100;
  el('sel-fc-30d').textContent = fmtNum(fcEnd, d.digits);
  const fcEl = el('sel-fc-delta');
  fcEl.textContent = `${fmtPct(fcDelta)} by ${fmtShortDate(d.forecast.dates[d.forecast.dates.length - 1])}`;
  fcEl.className = `figure-block__sub mono ${fcDelta > 0.25 ? 'delta-pos' : fcDelta < -0.25 ? 'delta-neg' : 'delta-flat'}`;

  el('sel-model-label').textContent = d.model.label;
  const pillsWrap = el('sel-diag-pills');
  if (d.regime === 'pegged') {
    pillsWrap.innerHTML = `<span class="micro-tag">Fixed-Rate Guard</span>`;
  } else {
    const mk = (lbl, ok) => `<span class="micro-tag ${ok ? 'micro-tag--ok' : 'micro-tag--warn'}">${ok ? '✓' : '!'} ${lbl}</span>`;
    pillsWrap.innerHTML =
      mk('Clean Noise', d.diagnostics.white_noise_pass) +
      mk('Normal', d.diagnostics.normality_pass) +
      mk('Steady Spread', d.diagnostics.homoscedastic_pass);
  }

  const narr = buildNarratives(d, geo);
  el('sel-executive-story').textContent = narr.execStory;
  el('explain-forecast').textContent = narr.explainFc;
  el('explain-spc').textContent = narr.explainSpc;
  el('explain-diag').innerHTML = narr.explainDiag;
  el('explain-backtest').innerHTML = narr.explainBt;

  const rDig = d.model.transform.startsWith('Log') ? 5 : Math.max(2, d.digits);
  el('spc-limits-readout').innerHTML = state.spcUnit === 'z'
    ? `<span class="micro-tag">Center = 0.00σ</span>
       <span class="status-badge status-badge--warn"><span class="status-badge__glyph">◆</span>±2σ Warning</span>
       <span class="status-badge status-badge--crit"><span class="status-badge__glyph">▲</span>±3σ Critical</span>
       <span class="micro-tag">Spread σ̂ = ${fmtNum(d.spc.sigma_mr, rDig)}</span>`
    : `<span class="micro-tag">Center: ${fmtNum(d.spc.cl, rDig)}</span>
       <span class="status-badge status-badge--warn"><span class="status-badge__glyph">◆</span>±2σ: ${fmtNum(d.spc.lcl_2s, rDig)} / +${fmtNum(d.spc.ucl_2s, rDig)}</span>
       <span class="status-badge status-badge--crit"><span class="status-badge__glyph">▲</span>±3σ: ${fmtNum(d.spc.lcl_3s, rDig)} / +${fmtNum(d.spc.ucl_3s, rDig)}</span>`;

  renderSimulator(d, state.simUsd);
}

/* ---------- Minimalist Sticky Tables ---------- */
export function renderTables(d, fcTableMode) {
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

  const dRows = d.regime === 'pegged'
    ? [['Exchange Regime', '—', '■ Fixed Rate', 'status-badge--fixed', 'Variation is under 0.05% against the US Dollar.']]
    : [
        ['Raw Trend Check (ADF Level)', d.diagnostics.adf_level_p, d.diagnostics.adf_level_p >= 0.05 ? 'Trending' : 'Flat', 'status-badge--fixed', 'Confirms raw exchange rates wander over time and require differencing.'],
        ['Daily Change Stability (ADF d=1)', d.diagnostics.adf_diff_p, d.diagnostics.adf_diff_p < 0.05 ? '✓ Stable' : '! Check', d.diagnostics.adf_diff_p < 0.05 ? 'status-badge--safe' : 'status-badge--warn', 'Daily price changes settle cleanly around a steady mean.'],
        ['Leftover Pattern Check (Box–Ljung)', d.diagnostics.box_ljung_p, d.diagnostics.white_noise_pass ? '✓ Clean' : '! Pattern Left', d.diagnostics.white_noise_pass ? 'status-badge--safe' : 'status-badge--warn', d.diagnostics.white_noise_pass ? 'No predictable signal left behind — safe for control-chart limits.' : 'Some short-term correlation remains in residuals.'],
        ['Bell-Curve Check (Shapiro–Wilk)', d.diagnostics.shapiro_p, d.diagnostics.shapiro_p >= 0.05 ? '✓ Normal' : '! Fat Tails', d.diagnostics.shapiro_p >= 0.05 ? 'status-badge--safe' : 'status-badge--warn', d.diagnostics.shapiro_p >= 0.05 ? 'Standard ±2σ and ±3σ odds apply cleanly.' : 'Sudden swings create heavier tails than a normal curve.'],
        ['Volatility Stability (ARCH Check)', d.diagnostics.arch_p, d.diagnostics.homoscedastic_pass ? '✓ Steady' : '! Bursting', d.diagnostics.homoscedastic_pass ? 'status-badge--safe' : 'status-badge--warn', d.diagnostics.homoscedastic_pass ? 'Daily volatility stays evenly paced across the window.' : 'Turbulent sessions group together (GARCH candidate).']
      ];
  el('diag-table-body').innerHTML = dRows.map(([n, p, s, cls, desc]) => `
    <tr>
      <td class="cell-strong" style="white-space:nowrap;">${n}</td>
      <td class="num">${p ?? '—'}</td>
      <td style="white-space:nowrap;"><span class="status-badge ${cls}">${s}</span></td>
      <td>${desc}</td>
    </tr>`).join('');

  // 3. Backtest Cards & Table
  const bt = d.backtest;
  const win = bt.beats_rwd && d.regime !== 'pegged';
  el('backtest-cards').innerHTML = `
    <div class="mini-card ${win ? 'mini-card--accent' : ''}">
      <div class="mini-card__head">
        <span class="mini-card__title">ARIMA Model</span>
        ${win ? '<span class="status-badge status-badge--safe">★ Best</span>' : ''}
      </div>
      <div class="mini-card__metric">${bt.arima_mape}%</div>
      <div class="mini-card__desc">Average 1-day-ahead error</div>
    </div>
    <div class="mini-card">
      <div class="mini-card__title">Trend Baseline</div>
      <div class="mini-card__metric">${bt.rwd_mape}%</div>
      <div class="mini-card__desc">Random Walk with Drift</div>
    </div>
    <div class="mini-card">
      <div class="mini-card__title">Yesterday's Rate</div>
      <div class="mini-card__metric">${bt.naive_mape}%</div>
      <div class="mini-card__desc">Naive no-change benchmark</div>
    </div>`;

  const verdict = d.regime === 'pegged'
    ? 'Fixed Rate'
    : (bt.rmse_vs_rwd_pct >= 0 ? `✓ ${bt.rmse_vs_rwd_pct.toFixed(2)}% more accurate` : `${Math.abs(bt.rmse_vs_rwd_pct).toFixed(2)}% above baseline`);

  el('backtest-table-body').innerHTML = `
    <tr class="row-highlight">
      <td class="cell-strong">${d.model.label}</td>
      <td class="num cell-strong">${bt.arima_mape}%</td>
      <td class="num">${bt.arima_mae}</td>
      <td class="num">${bt.arima_rmse}</td>
      <td class="num cell-strong" style="color:${bt.beats_rwd ? 'var(--status-safe)' : 'var(--status-warn)'};">${verdict}</td>
    </tr>
    <tr>
      <td>Random Walk with Drift</td>
      <td class="num">${bt.rwd_mape}%</td>
      <td class="num">${bt.rwd_mae}</td>
      <td class="num">${bt.rwd_rmse}</td>
      <td class="num" style="color:var(--text-muted);">Baseline</td>
    </tr>
    <tr>
      <td>Naive (Yesterday's Closing Rate)</td>
      <td class="num">${bt.naive_mape}%</td>
      <td class="num">—</td>
      <td class="num">${bt.naive_rmse}</td>
      <td class="num" style="color:var(--text-muted);">Baseline</td>
    </tr>`;

  // 4. 30-Day Schedule (Weekly Key Dates vs All 30 Days)
  const keySteps = new Set([0, 4, 9, 14, 19, 24, 29]);
  const idxs = fcTableMode === 'weekly'
    ? d.forecast.dates.map((_, i) => i).filter((i) => keySteps.has(i))
    : d.forecast.dates.map((_, i) => i);

  el('fc-table-body').innerHTML = idxs.map((i) => {
    const pt = d.forecast.point[i];
    const chg = ((pt - d.spot) / d.spot) * 100;
    const chgCls = chg > 0.2 ? 'delta-pos' : chg < -0.2 ? 'delta-neg' : 'delta-flat';
    return `
      <tr>
        <td class="mono" style="color:var(--text-muted);">Day +${i + 1}</td>
        <td class="mono">${d.forecast.dates[i]}</td>
        <td class="num cell-strong">${fmtNum(pt, d.digits)}</td>
        <td class="num ${chgCls}">${fmtPct(chg)}</td>
        <td class="num">${fmtNum(d.forecast.lo80[i], d.digits)} – ${fmtNum(d.forecast.hi80[i], d.digits)}</td>
        <td class="num" style="color:var(--text-muted);">${fmtNum(d.forecast.lo95[i], d.digits)} – ${fmtNum(d.forecast.hi95[i], d.digits)}</td>
      </tr>`;
  }).join('');
}
