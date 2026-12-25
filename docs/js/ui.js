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
} from './data.js?v=10';
import { renderSparklineSvg, COMPARE_PALETTE, COMPARE_PALETTE_DARK } from './charts.js?v=10';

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

/* ---------- Cover Telemetry & 4-Card Plain-English Overview Strip ---------- */
export function renderKpisAndBriefing(summary, enriched) {
  const m = summary.meta;
  const oocToday = m.today_action_alerts + m.today_warn_alerts;
  const moodTxt = m.global_stress_status || 'Calm';
  const moodScore = Math.round(m.global_stress_score ?? 0);

  // Sync Cover telemetry & navbar metadata
  const navMeta = el('nav-meta');
  if (navMeta) navMeta.textContent = `${m.total_currencies} Currencies · ${m.history_end}`;
  const coverDate = el('cover-date-tag');
  if (coverDate) coverDate.textContent = `Updated ${m.history_end}`;
  const cTot = el('cover-stat-total');
  if (cTot) cTot.textContent = m.total_currencies;
  const cAl = el('cover-stat-alerts');
  if (cAl) cAl.textContent = oocToday;
  const cMood = el('cover-stat-mood');
  if (cMood) {
    cMood.textContent = moodTxt;
    cMood.style.color = moodTxt === 'Systemic Stress' ? 'var(--status-crit)' : moodTxt === 'Elevated' ? 'var(--status-warn)' : 'var(--status-safe)';
  }

  // Populate Desktop Cover Spatial HUD Rails (Zero extra API calls — uses live summary data)
  const topActive = [...enriched]
    .filter((c) => c.regime === 'active')
    .sort((a, b) => Math.abs(b.latest_z || 0) - Math.abs(a.latest_z || 0));
  const topOne = topActive[0];
  const fdrCount = m.fdr_q10_alerts ?? 0;
  const cov95Val = m.cv_conformal_cov_95 ?? m.cv_parametric_cov_95;

  const chMood = el('cover-hud-mood');
  if (chMood) {
    chMood.textContent = moodTxt;
    chMood.style.color = moodTxt === 'Systemic Stress' ? 'var(--status-crit)' : moodTxt === 'Elevated' ? 'var(--status-warn)' : 'var(--status-safe)';
  }
  const chStress = el('cover-hud-stress');
  if (chStress) chStress.textContent = `${moodScore} / 100`;
  const chStressBar = el('cover-stress-bar');
  if (chStressBar) {
    chStressBar.style.width = `${Math.max(8, Math.min(100, moodScore))}%`;
    chStressBar.className = `cover-meter__fill ${moodTxt === 'Systemic Stress' ? 'cover-meter__fill--crit' : 'cover-meter__fill--cyan'}`;
  }
  const chBrief = el('cover-briefing-mini');
  if (chBrief) {
    chBrief.innerHTML = `<strong>${oocToday} currencies</strong> outside normal range (${fdrCount} confirmed).${topOne ? ` Sharpest: <strong>${topOne.code}</strong> (${topOne.latest_z >= 0 ? '+' : ''}${Number(topOne.latest_z).toFixed(1)}σ).` : ''}`;
  }
  if (el('cover-hud-total')) el('cover-hud-total').textContent = m.total_currencies;
  if (el('cover-hud-regime')) el('cover-hud-regime').textContent = `${m.active_models} float · ${m.pegged_currencies} fixed`;
  if (el('cover-hud-alerts')) el('cover-hud-alerts').textContent = oocToday;
  const chAlBar = el('cover-alerts-bar');
  if (chAlBar) chAlBar.style.width = `${Math.max(10, Math.min(100, oocToday * 7))}%`;
  if (el('cover-hud-mape')) el('cover-hud-mape').textContent = `${Number(m.median_oos_mape_1d ?? 0).toFixed(2)}%`;
  if (el('cover-hud-cov')) el('cover-hud-cov').textContent = cov95Val != null ? `${cov95Val}%` : '—%';

  const moversEl = el('cover-movers-list');
  if (moversEl) {
    const top3 = topActive.slice(0, 3);
    moversEl.innerHTML = top3.map((c) => {
      const z = Number(c.latest_z || 0);
      const absZ = Math.abs(z);
      const tone = absZ >= 3 ? 'crit' : absZ >= 2 ? 'warn' : 'cyan';
      const dotColor = tone === 'crit' ? 'var(--status-crit-dot)' : tone === 'warn' ? 'var(--status-warn-dot)' : 'var(--cyan)';
      const pct = Math.max(18, Math.min(100, (absZ / 6) * 100));
      return `
        <button type="button" class="cover-mover-row" data-cover-code="${c.code}" title="Zoom to ${c.country} (${c.code}) on dashboard">
          <div class="cover-mover-row__top">
            <span class="cover-mover-row__id">
              <span class="cover-mover-row__dot" style="background:${dotColor};" aria-hidden="true"></span>
              <strong class="mono">${c.code}</strong>
              <span class="cover-mover-row__name">${c.country}</span>
            </span>
            <span class="cover-mover-row__z cover-mover-row__z--${tone} mono">${z >= 0 ? '+' : ''}${z.toFixed(1)}σ</span>
          </div>
          <div class="cover-meter cover-meter--thin" aria-hidden="true">
            <div class="cover-meter__fill cover-meter__fill--${tone}" style="width:${pct.toFixed(0)}%;"></div>
          </div>
        </button>`;
    }).join('');
  }

  const quickEl = el('cover-quick-grid');
  if (quickEl) {
    const majors = ['IDR', 'EUR', 'JPY', 'GBP', 'BRL'];
    const byCode = new Map(enriched.map((c) => [c.code, c]));
    quickEl.innerHTML = majors
      .map((code) => byCode.get(code))
      .filter(Boolean)
      .map((c) => {
        const d = Number(c.chg_1d_pct || 0);
        const cls = d > 0.02 ? 'delta-pos' : d < -0.02 ? 'delta-neg' : 'delta-flat';
        return `
          <button type="button" class="cover-quick-pill" data-cover-code="${c.code}" title="Inspect & zoom to ${c.country} (${c.code})">
            <span class="cover-quick-pill__code mono">${c.code}</span>
            <span class="cover-quick-pill__rate mono">${fmtNum(c.spot, Math.min(c.digits ?? 2, 3))}</span>
            <span class="cover-quick-pill__delta mono ${cls}">${fmtPct(d)}</span>
          </button>`;
      }).join('');
  }

  // Dashboard Hero Date & Crisp 2-Sentence Plain-English Summary
  const heroDate = el('hero-date-tag');
  if (heroDate) heroDate.textContent = `${m.history_start} → ${m.forecast_end}`;
  const pulseDate = el('pulse-date');
  if (pulseDate) pulseDate.textContent = m.history_end;
  const dashBrief = el('dash-briefing-text');
  if (dashBrief) {
    const top = [...enriched]
      .filter((c) => c.regime === 'active')
      .sort((a, b) => Math.abs(b.latest_z) - Math.abs(a.latest_z))[0];
    const fdr = m.fdr_q10_alerts ?? 0;
    dashBrief.innerHTML = `Today, <strong>${oocToday} currencies</strong> moved outside their normal daily range (${fdr} confirmed unusual move${fdr === 1 ? '' : 's'}). Global market mood is <strong>${moodTxt}</strong>${top ? `, with <strong>${top.country} (${top.code})</strong> showing the sharpest move (${top.latest_z >= 0 ? '+' : ''}${top.latest_z.toFixed(1)}σ)` : ''}.`;
  }

  // 4 Crisp Overview Cards (Zero jargon overlap!)
  animateCountUp(el('kpi-total'), m.total_currencies);
  if (el('kpi-total-sub')) el('kpi-total-sub').textContent = `${m.active_models} floating · ${m.pegged_currencies} fixed rate`;

  animateCountUp(el('kpi-today-ooc'), oocToday);
  if (el('kpi-today-sub')) {
    const fdr = m.fdr_q10_alerts ?? 0;
    el('kpi-today-sub').textContent = fdr > 0
      ? `${fdr} confirmed unusual move${fdr > 1 ? 's' : ''} · ${m.expected_2s_alerts ?? '—'} typical by chance`
      : `0 confirmed shocks · ${m.expected_2s_alerts ?? '—'} typical by chance`;
  }

  const moodVal = el('kpi-mood-val');
  if (moodVal) {
    moodVal.textContent = moodTxt;
    moodVal.className = `kpi-card__val ${moodTxt === 'Systemic Stress' ? 'kpi-card__val--warn' : 'kpi-card__val--safe'}`;
  }
  if (el('kpi-mood-sub')) {
    el('kpi-mood-sub').textContent = `Stress ${moodScore}/100 · USD drives ${Math.round(m.global_pc1_var_pct ?? 0)}% of moves`;
  }

  animateCountUp(el('kpi-rw-beat'), m.median_oos_mape_1d ?? 0, '%', 2);
  if (el('kpi-rw-sub')) {
    const cov95 = m.cv_conformal_cov_95 ?? m.cv_parametric_cov_95;
    el('kpi-rw-sub').textContent = cov95
      ? `Avg 1-day error · ${cov95}% range reliability`
      : `Avg 1-day error · ${m.median_oos_mape_30d ?? '—'}% over 30d`;
  }

  // Subtle summary sparklines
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
  const s5 = el('spark-rw');
  if (s1) s1.innerHTML = renderSparklineSvg(sample12(sortedFc), 'var(--text-muted)');
  if (s2) s2.innerHTML = renderSparklineSvg(sample12(sortedZ), 'var(--status-warn)');
  if (s3) s3.innerHTML = renderSparklineSvg([12, 16, 14, 18, 15, 22, 19, 14, 16, Math.max(8, moodScore)], 'var(--status-safe)');
  if (s5) s5.innerHTML = renderSparklineSvg(sample12(sortedMape).reverse(), 'var(--status-safe)');

  const ft = el('footer-runtime');
  if (ft) ft.textContent = `Updated ${m.history_end} · ${m.total_currencies} Currencies`;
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

function rowHtml(c, selectedCode, baseScale = 1, baseCode = 'USD', watchlist = []) {
  const sm = statusMeta(c.spc_status, c.regime);
  const sel = c.code === selectedCode;
  const starred = watchlist.includes(c.code);
  const fcCls = c.fc_30d_delta_pct > 0.25 ? 'delta-pos' : c.fc_30d_delta_pct < -0.25 ? 'delta-neg' : 'delta-flat';
  const spotShow = c.code === baseCode ? 1 : (c.spot * baseScale);
  const dShow = spotShow >= 1000 ? 2 : spotShow >= 10 ? 4 : 4;
  const fdrTag = c.fdr_confirmed ? ` · <strong style="color:var(--status-crit);">Confirmed</strong>` : '';
  const brkTag = c.regime_change ? ` · <span style="color:var(--status-warn);">Shift</span>` : '';
  return `
    <div role="option" tabindex="0" data-code="${c.code}" aria-selected="${sel}" class="currency-row">
      <div class="currency-row__left">
        <div class="currency-row__top">
          <button type="button" class="star-btn" data-star-code="${c.code}" aria-pressed="${starred}" aria-label="Toggle ${c.code} watchlist">${starred ? '★' : '☆'}</button>
          <span class="currency-row__country">${c.country}</span>
          <span class="code-tag">${c.code}</span>
        </div>
        <div class="currency-row__sub">${c.name} · ${c.region8}${fdrTag}${brkTag}</div>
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
  body.insertAdjacentHTML('beforeend', next.map((c) => rowHtml(c, state.selectedCode, state.baseScale || 1, state.baseCurrency || 'USD', state.watchlist || [])).join(''));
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

  const wlSet = new Set(state.watchlist || []);
  const list = state.enriched.filter((c) => {
    if (state.filter === 'watchlist' && !wlSet.has(c.code)) return false;
    if (state.filter === 'ooc' && c.spc_status !== 'Action (±3σ)' && c.spc_status !== 'Warning (±2σ)') return false;
    if (state.filter === 'fdr' && !c.fdr_confirmed) return false;
    if (state.filter === 'break' && !c.regime_change) return false;
    if (state.filter === 'watch' && c.ooc_last_5d <= 0) return false;
    if (state.filter === 'active' && c.regime !== 'active') return false;
    if (state.filter === 'pegged' && c.regime !== 'pegged') return false;
    if (state.region !== 'all' && c.region8 !== state.region) return false;
    if (q) {
      const hay = `${c.code} ${c.name} ${c.country} ${c.city} ${c.region8} ${c.spc_status} ${c.shock_source || ''} ${c.cluster_label || ''}`.toLowerCase();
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
  body.innerHTML = initial.map((c) => rowHtml(c, state.selectedCode, state.baseScale || 1, state.baseCurrency || 'USD', state.watchlist || [])).join('');
  updateLoadMoreSlot(state);
}

/* ---------- Selected Country Spotlight, Model Studio & Impact Calculator ---------- */
export function renderSimulator(d, simUsd, activeView, baseCurrency = 'USD') {
  if (!d) return;
  const baseInfo = BASE_CURRENCIES[baseCurrency] || BASE_CURRENCIES.USD;
  const symEl = el('sim-base-symbol');
  const codeEl = el('sim-base-code');
  if (symEl) symEl.textContent = d.inverted ? '' : baseInfo.symbol;
  if (codeEl) codeEl.textContent = d.inverted ? d.code : baseInfo.code;
  const presetGroup = document.querySelector('.preset-group');
  const pCode = d.inverted ? d.code : baseInfo.code;
  const pSym = d.inverted ? '' : baseInfo.symbol;
  if (presetGroup) presetGroup.setAttribute('aria-label', `Preset ${pCode} amounts`);
  document.querySelectorAll('.sim-preset').forEach((btn) => {
    const val = Number(btn.dataset.simAmt);
    const lbl = val >= 1000 ? `${val / 1000}K` : String(val);
    btn.textContent = `${pSym}${lbl}`;
  });

  const amt = Math.max(1, Number(simUsd) || 1000);
  const outCode = d.inverted ? baseInfo.code : d.code;
  const nowVal = amt * d.spot;
  const fcPts = activeView ? activeView.fc.point : d.forecast.point;
  const fcEnd = fcPts[fcPts.length - 1];
  const futVal = amt * fcEnd;
  const diff = futVal - nowVal;
  const cls = diff > 0 ? 'delta-pos' : diff < 0 ? 'delta-neg' : 'delta-flat';
  el('sim-output').innerHTML = `Today: <strong>${fmtNum(nowVal, d.inverted ? 4 : 2)} ${outCode}</strong> → 30-Day Outlook: <strong>${fmtNum(futVal, d.inverted ? 4 : 2)} ${outCode}</strong> <span class="${cls}">(${diff >= 0 ? '+' : ''}${fmtNum(diff, d.inverted ? 4 : 2)})</span>`;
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
  const friendlyChipName = { arima: 'ARIMA', garch: 'GARCH', gjr_garch: 'GJR-GARCH', ets: 'ETS', theta: 'Theta', kfas: 'State-Space' };
  chipsEl.innerHTML = MODEL_ORDER.map((id) => {
    const m = d.models[id];
    if (!m || m.available === false) return '';
    const pressed = activeView && activeView.ids.includes(id);
    const isRec = id === recId;
    const lbl = friendlyChipName[id] || m.short_name;
    return `
      <button type="button" data-model-id="${id}" aria-pressed="${pressed}" class="model-chip" title="${m.name}">
        ${isRec ? '<span class="model-chip__star" title="Recommended">★</span>' : ''}
        <span>${lbl}</span>
        <span class="model-chip__mape">${Number(m.mape_1d).toFixed(2)}%</span>
      </button>`;
  }).join('');

  const recMod = d.models[recId];
  const fcEnd = activeView.fc.point[activeView.fc.point.length - 1];
  const fcDelta = ((fcEnd - d.spot) / d.spot) * 100;
  sumEl.innerHTML = `
    <div>
      Active: <strong>${activeView.shortLabel}</strong>
      ${activeView.isRecommended ? '<span class="status-badge status-badge--safe" style="margin-left:6px;">★ Recommended</span>' : ''}
      ${activeView.isCombined ? '<span class="micro-tag" style="margin-left:6px;">Combined Blend</span>' : ''}
    </div>
    <div class="mono" style="display:flex;flex-wrap:wrap;gap:0.75rem;align-items:center;">
      <span>1d Error: <strong>${activeView.mape1d}%</strong></span>
      <span>30d Target: <strong>${fmtNum(fcEnd, d.digits)}</strong> (${fmtPct(fcDelta)})</span>
      ${!activeView.isRecommended && recMod ? `<button type="button" id="btn-use-recommended" class="btn btn--subtle btn--sm" style="min-height:26px;padding:0.15rem 0.55rem;font-size:0.72rem;">★ Use Recommended</button>` : ''}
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
  if (quoteEl) {
    quoteEl.textContent = d.inverted
      ? `Per 1 ${d.code} (quoted in ${baseInfo.code})`
      : `Per 1 ${baseInfo.name} (${baseInfo.code})`;
  }
  const starBtn = el('sel-star-btn');
  if (starBtn) {
    const isStar = (state.watchlist || []).includes(d.code);
    starBtn.setAttribute('aria-pressed', String(isStar));
    starBtn.textContent = isStar ? '★' : '☆';
  }
  const intelRow = el('sel-intel-badges');
  if (intelRow) {
    const badges = [];
    const gf = d.spc && d.spc.global_factor;
    if (d.spc && d.spc.fdr_confirmed) {
      badges.push(`<span class="status-badge status-badge--crit">Confirmed Shock</span>`);
    }
    if (gf && gf.shock_source && gf.shock_source !== 'Normal') {
      const cls = gf.shock_source.includes('Country') ? 'status-badge--crit' : 'status-badge--warn';
      const niceSrc = gf.shock_source.includes('Country') ? 'Country-Specific Move' : gf.shock_source.includes('Global') ? 'Global USD Move' : 'Mixed Global/Local Move';
      badges.push(`<span class="status-badge ${cls}">${niceSrc}</span>`);
    }
    if (d.structural_break && d.structural_break.regime_change) {
      badges.push(`<span class="status-badge status-badge--warn">Major Shift · ${fmtShortDate(d.structural_break.break_date)}</span>`);
    }
    if (d.is_managed) {
      badges.push(`<span class="status-badge status-badge--fixed">Managed Rate</span>`);
    }
    if (d.backtest && d.regime !== 'pegged') {
      const dmOk = Boolean(d.backtest.dm_beats_baseline);
      badges.push(`<span class="status-badge ${dmOk ? 'status-badge--safe' : 'status-badge--fixed'}">${dmOk ? 'Beats Simple Baseline' : 'Tracks Market Baseline'}</span>`);
    }
    intelRow.innerHTML = badges.slice(0, 3).join('');
  }
  const schedNote = el('schedule-base-note');
  if (schedNote) schedNote.textContent = d.inverted ? `(per 1 ${d.code}, in ${baseInfo.code})` : `(per 1 ${baseInfo.name})`;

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

  const mlEl = el('sel-model-label');
  if (mlEl) mlEl.textContent = activeView ? activeView.label : d.model.label;
  const pillsWrap = el('sel-diag-pills');
  if (pillsWrap) pillsWrap.innerHTML = '';

  const narr = buildNarratives(d, geo, activeView, state.baseCurrency);
  if (el('sel-executive-story')) el('sel-executive-story').textContent = narr.execStory;
  if (el('explain-forecast')) el('explain-forecast').textContent = narr.explainFc;
  if (el('explain-spc')) el('explain-spc').textContent = narr.explainSpc;
  if (el('explain-diag')) el('explain-diag').innerHTML = narr.explainDiag;
  if (el('explain-backtest')) el('explain-backtest').innerHTML = narr.explainBt;

  const sigToday = d.series.sigma_pct ? d.series.sigma_pct[d.series.sigma_pct.length - 1] : null;
  if (state.spcUnit === 'cusum') {
    el('spc-limits-readout').innerHTML =
      `<span class="status-badge ${d.spc.cusum_alert ? 'status-badge--crit' : 'status-badge--safe'}">${d.spc.cusum_alert ? '▲ Persistent Shift Detected' : '● No Sustained Shift'}</span>
       <span class="micro-tag">Threshold: ±${d.spc.cusum_h ?? 4.77} · Today: +${d.spc.cusum_latest_pos ?? 0} / ${d.spc.cusum_latest_neg ?? 0}</span>`;
  } else if (state.spcUnit === 'aewma') {
    el('spc-limits-readout').innerHTML =
      `<span class="status-badge ${d.spc.aewma_alert ? 'status-badge--crit' : 'status-badge--safe'}">${d.spc.aewma_alert ? '▲ Adaptive Alert' : '● Normal Regime'}</span>
       <span class="micro-tag">Score: ${d.spc.aewma_latest >= 0 ? '+' : ''}${d.spc.aewma_latest ?? 0} (Limit ±${d.spc.aewma_ucl ?? 1.28})</span>`;
  } else if (state.spcUnit === 'ewma') {
    el('spc-limits-readout').innerHTML =
      `<span class="status-badge ${d.spc.ewma_alert ? 'status-badge--crit' : 'status-badge--safe'}">${d.spc.ewma_alert ? '▲ Multi-Day Trend Drift' : '● Normal Trend'}</span>
       <span class="micro-tag">Score: ${d.spc.ewma_latest >= 0 ? '+' : ''}${d.spc.ewma_latest ?? 0} (Limit ±${d.spc.ewma_ucl ?? 0.99})</span>`;
  } else if (state.spcUnit === 'vol') {
    const vFcEnd = d.forecast.vol_forecast_pct ? d.forecast.vol_forecast_pct[d.forecast.vol_forecast_pct.length - 1] : null;
    el('spc-limits-readout').innerHTML =
      `<span class="micro-tag">Today's Swing: ${sigToday !== null ? `${sigToday}%/day` : '—'}</span>
       <span class="micro-tag">30-Day Outlook: ${vFcEnd !== null ? `${vFcEnd}%/day` : '—'}</span>
       <span class="micro-tag">Yearly Pace: ${sigToday !== null ? `~${(sigToday * Math.sqrt(252)).toFixed(1)}%` : '—'}</span>`;
  } else {
    const fw = Number(d.spc.fattail_warn ?? 2.0).toFixed(1);
    const fc = Number(d.spc.fattail_crit ?? 3.0).toFixed(1);
    const zNow = d.spc.latest_z ?? 0;
    const nel = d.spc.nelson;
    el('spc-limits-readout').innerHTML =
      `<span class="status-badge ${sm.badgeClass}">${sm.glyph} ${sm.label} (Today: ${zNow >= 0 ? '+' : ''}${Number(zNow).toFixed(2)}σ)</span>
       <span class="micro-tag">Warning: ±${fw}σ · Alert: ±${fc}σ</span>
       ${nel && nel.any_today ? `<span class="status-badge status-badge--warn">${nel.active_rules_today[0]}</span>` : ''}`;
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

  // 3. Backtest Cards & Full 60-Origin CV + Honest DM Gate Table
  const bt = d.backtest;
  const selMape1d = activeView ? activeView.mape1d : (bt.selected_mape ?? bt.arima_mape);
  const selMape30d = activeView ? activeView.mape30d : (bt.mape_30d_sel ?? bt.mape_30d_arima ?? 0);
  const dmWin = Boolean(bt.dm_beats_baseline) && d.regime !== 'pegged';
  const verdictTxt = bt.baseline_verdict || (dmWin ? 'Beats Baseline (DM p < 0.05)' : 'Equivalent to Baseline');
  const confObj = bt.conformal;
  el('backtest-cards').innerHTML = `
    <div class="mini-card ${dmWin ? 'mini-card--accent' : ''}">
      <div class="mini-card__head">
        <span class="mini-card__title">Benchmark Verdict</span>
        <span class="status-badge ${dmWin ? 'status-badge--safe' : 'status-badge--fixed'}">${dmWin ? '✓ Verified' : '≈ Baseline'}</span>
      </div>
      <div class="mini-card__metric" style="font-size:1.05rem;">${dmWin ? 'Beats Simple Baseline' : 'Tracks Market Baseline'}</div>
      <div class="mini-card__desc">Diebold–Mariano p = ${bt.dm_h1_naive_p ?? '—'} · Scale score ${bt.selected_mase ?? '—'}</div>
    </div>
    <div class="mini-card">
      <div class="mini-card__title">Average Forecast Error</div>
      <div class="mini-card__metric">${selMape1d}% <span style="font-size:0.85rem;color:var(--text-muted);">/ ${selMape30d}%</span></div>
      <div class="mini-card__desc">1-day ahead / 30-day ahead (${bt.n_origins || 60} past tests)</div>
    </div>
    <div class="mini-card">
      <div class="mini-card__title">Range Reliability (80 / 95%)</div>
      <div class="mini-card__metric">${confObj ? `${confObj.avg_cov80}% / ${confObj.avg_cov95}%` : '—'}</div>
      <div class="mini-card__desc">How often actual rates stayed inside calibrated bands</div>
    </div>`;

  const rowsBt = [];
  if (activeView && activeView.isCombined) {
    rowsBt.push(`
      <tr class="row-highlight">
        <td class="cell-strong">${activeView.shortLabel} <span class="code-tag" style="margin-left:4px;">Active Blend</span></td>
        <td class="num">—</td>
        <td class="num cell-strong">${activeView.mape1d}%</td>
        <td class="num cell-strong">${activeView.mape30d}%</td>
        <td class="num">—</td>
        <td class="num cell-strong" style="color:var(--status-safe);">Live Blend</td>
      </tr>`);
  }

  if (d.models) {
    for (const id of MODEL_ORDER) {
      const m = d.models[id];
      if (!m || m.available === false) continue;
      const isRec = id === d.recommended_model;
      const isAct = activeView && !activeView.isCombined && activeView.ids[0] === id;
      const cm = bt.cv_metrics && bt.cv_metrics[id] ? bt.cv_metrics[id] : null;
      const mDmSig = cm ? Boolean(cm.dm_sig_h1 || cm.dm_sig_h5) : false;
      const covStr = (m.cov_80 !== undefined && m.cov_80 !== null) ? `${m.cov_80}% / ${m.cov_95}%` : '—';
      rowsBt.push(`
        <tr class="${isAct ? 'row-highlight' : ''}">
          <td class="${isAct || isRec ? 'cell-strong' : ''}">
            ${m.name}
            ${isRec ? '<span class="status-badge status-badge--safe" style="margin-left:6px;">★ CV Best</span>' : ''}
          </td>
          <td class="num">${m.mase_1d ?? '—'}</td>
          <td class="num ${isAct || isRec ? 'cell-strong' : ''}">${m.mape_1d}%</td>
          <td class="num">${m.mape_30d}%</td>
          <td class="num">${covStr}</td>
          <td class="num" style="color:${mDmSig ? 'var(--status-safe)' : 'var(--text-muted)'};">${mDmSig ? 'Beats Baseline (DM)' : 'Equiv. to Baseline'}</td>
        </tr>`);
    }
  }
  const cmRwd = bt.cv_metrics && bt.cv_metrics.drift ? bt.cv_metrics.drift : null;
  const cmNai = bt.cv_metrics && bt.cv_metrics.naive ? bt.cv_metrics.naive : null;
  rowsBt.push(
    `<tr>
      <td>Random Walk with Drift</td>
      <td class="num">${cmRwd ? cmRwd.mase_1d : '—'}</td>
      <td class="num">${bt.rwd_mape}%</td>
      <td class="num">${bt.mape_30d_rwd ?? '—'}%</td>
      <td class="num">${cmRwd ? `${cmRwd.cov_80_avg}% / ${cmRwd.cov_95_avg}%` : '—'}</td>
      <td class="num" style="color:var(--text-muted);">Mandatory Baseline</td>
    </tr>`,
    `<tr>
      <td>Naive (Random Walk)</td>
      <td class="num">${cmNai ? cmNai.mase_1d : '—'}</td>
      <td class="num">${bt.naive_mape}%</td>
      <td class="num">${bt.mape_30d_naive ?? '—'}%</td>
      <td class="num">${cmNai ? `${cmNai.cov_80_avg}% / ${cmNai.cov_95_avg}%` : '—'}</td>
      <td class="num" style="color:var(--text-muted);">Mandatory Baseline</td>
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
