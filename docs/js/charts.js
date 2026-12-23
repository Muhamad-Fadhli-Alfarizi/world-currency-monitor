/**
 * World Currency Monitor — Token-Driven High-DPI Financial Charts & KPI Sparklines
 * Zero external charting library (~1.1MB ECharts eliminated); reads live CSS design tokens
 * for instantaneous Light/Dark theme synchronization and publication-grade typography.
 */

import { fmtNum, fmtShortDate } from './data.js?v=10';

/**
 * Exports any high-DPI chart container canvas as a crisp, theme-matched PNG file.
 */
export function exportChartPng(containerId, filename = 'chart.png') {
  const container = document.getElementById(containerId);
  if (!container) return;
  const src = container.querySelector('canvas');
  if (!src) return;
  const bg = (getComputedStyle(document.documentElement).getPropertyValue('--bg-surface') || '#FFFFFF').trim();
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const octx = out.getContext('2d');
  octx.fillStyle = bg;
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(src, 0, 0);
  const link = document.createElement('a');
  link.download = filename;
  link.href = out.toDataURL('image/png');
  link.click();
}

function readChartTokens() {
  const cs = getComputedStyle(document.documentElement);
  const g = (v, fb) => (cs.getPropertyValue(v) || '').trim() || fb;
  return {
    actual: g('--chart-actual', '#2B2926'),
    actualFillTop: g('--chart-actual-fill-top', 'rgba(43,41,38,0.07)'),
    actualFillBot: g('--chart-actual-fill-bot', 'rgba(43,41,38,0)'),
    forecast: g('--chart-forecast', '#C96442'),
    band80: g('--chart-band-80', 'rgba(201,100,66,0.16)'),
    band95: g('--chart-band-95', 'rgba(201,100,66,0.075)'),
    baseline: g('--chart-baseline', '#6D7D8C'),
    fitted: g('--chart-fitted', 'rgba(91,89,84,0.45)'),
    grid: g('--chart-grid', 'rgba(31,30,29,0.065)'),
    axis: g('--chart-axis', '#6C6A64'),
    crosshair: g('--chart-crosshair', 'rgba(31,30,29,0.24)'),
    spcLine: g('--chart-spc-line', '#3C3A36'),
    zoneSafe: g('--chart-zone-safe', 'rgba(50,99,72,0.055)'),
    zoneWarn: g('--chart-zone-warn', 'rgba(154,102,35,0.065)'),
    zoneCrit: g('--chart-zone-crit', 'rgba(161,61,49,0.055)'),
    divider: g('--chart-divider', 'rgba(31,30,29,0.28)'),
    safe: g('--status-safe', '#326348'),
    warn: g('--status-warn', '#8B591A'),
    crit: g('--status-crit', '#A13D31'),
    surface: g('--bg-surface', '#FFFFFF')
  };
}

function setupHiDpiCanvas(canvas, container) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(240, container.clientWidth || 600);
  const h = Math.max(200, container.clientHeight || 300);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function niceTicks(minVal, maxVal, count = 5) {
  const span = maxVal - minVal || 1;
  const rawStep = span / Math.max(1, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const nice = norm <= 1.2 ? 1 : norm <= 2.4 ? 2 : norm <= 3.5 ? 2.5 : norm <= 6 ? 5 : 10;
  const step = nice * mag;
  const lo = Math.floor(minVal / step) * step;
  const hi = Math.ceil(maxVal / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step * 0.001; v += step) {
    ticks.push(Number(v.toFixed(8)));
  }
  return { lo, hi, ticks };
}

function positionTooltip(tooltipEl, container, px, py) {
  const cw = container.clientWidth || 400;
  const ch = container.clientHeight || 300;
  const tw = tooltipEl.offsetWidth || 200;
  const th = tooltipEl.offsetHeight || 96;
  const left = px + 14 + tw > cw ? Math.max(6, px - tw - 14) : px + 14;
  const top = Math.max(6, Math.min(ch - th - 6, py - th * 0.45));
  tooltipEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
}

/* ==========================================================================
   1. 30-TRADING-DAY CURRENCY FORECAST CHART
   ========================================================================== */
export function createForecastChart(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return null;

  container.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.className = 'chart-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '30-trading-day currency forecast chart');
  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip mono';
  container.appendChild(canvas);
  container.appendChild(tooltip);

  let current = null;
  let hoverIdx = -1;
  let layout = null;

  function draw() {
    if (!current) return;
    const { d, opts } = current;
    const t = readChartTokens();
    const { ctx, w, h } = setupHiDpiCanvas(canvas, container);

    const nHist = d.series.dates.length;
    const winN = opts.histWindow === '60' ? 60
      : opts.histWindow === '180' ? 180
      : opts.histWindow === '260' ? 260
      : nHist;
    const startIdx = Math.max(0, nHist - winN);

    const hDates = d.series.dates.slice(startIdx);
    const hVals = d.series.actual.slice(startIdx);
    const hFit = d.series.fitted.slice(startIdx);
    const fDates = d.forecast.dates;
    const allDates = [...hDates, ...fDates];
    const totalN = allDates.length;

    const allNums = [...hVals, ...d.forecast.point];
    if (opts.showCI) allNums.push(...d.forecast.lo95, ...d.forecast.hi95);
    if (opts.showRW) allNums.push(...d.forecast.rw_drift);
    if (opts.showFitted) allNums.push(...hFit);

    let minY = Math.min(...allNums);
    let maxY = Math.max(...allNums);
    const padY = (maxY - minY) * 0.08 || Math.abs(maxY) * 0.01 || 0.1;
    const { lo, hi, ticks } = niceTicks(minY - padY, maxY + padY, 5);

    const sampleLbl = fmtNum(hi, Math.min(d.digits, 3));
    const padL = Math.max(54, Math.min(82, sampleLbl.length * 6.8 + 14));
    const padR = 16;
    const padT = 26;
    const padB = 30;
    const plotW = Math.max(80, w - padL - padR);
    const plotH = Math.max(80, h - padT - padB);

    const xAt = (i) => padL + (i / Math.max(1, totalN - 1)) * plotW;
    const yAt = (v) => padT + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * plotH;

    layout = { hDates, hVals, hFit, fDates, allDates, totalN, padL, padR, padT, padB, plotW, plotH, xAt, yAt, d, opts };

    // Horizontal subtle gridlines + Y labels
    ctx.font = '10.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const tv of ticks) {
      const y = Math.round(yAt(tv)) + 0.5;
      if (y < padT - 4 || y > padT + plotH + 4) continue;
      ctx.strokeStyle = t.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();

      ctx.fillStyle = t.axis;
      ctx.fillText(fmtNum(tv, Math.min(d.digits, 3)), padL - 8, y);
    }

    // X axis labels (evenly spaced, never colliding)
    const maxLabels = Math.max(3, Math.floor(plotW / 76));
    const stepX = Math.max(1, Math.ceil((totalN - 1) / (maxLabels - 1)));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = t.axis;
    for (let i = 0; i < totalN; i += stepX) {
      const x = xAt(i);
      ctx.fillText(fmtShortDate(allDates[i]), x, padT + plotH + 10);
    }

    const splitIdx = hDates.length - 1;
    const splitX = xAt(splitIdx);
    const lastActual = hVals[splitIdx];

    // 95% and 80% Confidence Bands (Parametric OR Conformal calibrated polygons)
    if (opts.showCI && fDates.length) {
      const bandSrc = (opts.intervalMode === 'conformal' && d.forecast.conformal)
        ? d.forecast.conformal
        : d.forecast;
      const drawBand = (loArr, hiArr, fillCol) => {
        ctx.beginPath();
        ctx.moveTo(splitX, yAt(lastActual));
        for (let i = 0; i < hiArr.length; i++) ctx.lineTo(xAt(hDates.length + i), yAt(hiArr[i]));
        for (let i = loArr.length - 1; i >= 0; i--) ctx.lineTo(xAt(hDates.length + i), yAt(loArr[i]));
        ctx.closePath();
        ctx.fillStyle = fillCol;
        ctx.fill();
      };
      drawBand(bandSrc.lo95, bandSrc.hi95, t.band95);
      drawBand(bandSrc.lo80, bandSrc.hi80, t.band80);
    }

    // Optional Structural Break vertical marker (if break date lies within displayed window)
    if (d.structural_break && d.structural_break.regime_change && d.structural_break.break_date) {
      const bIdx = hDates.indexOf(d.structural_break.break_date);
      if (bIdx > 2 && bIdx < hDates.length - 1) {
        const bx = Math.round(xAt(bIdx)) + 0.5;
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = t.crit;
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(bx, padT);
        ctx.lineTo(bx, padT + plotH);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = t.crit;
        ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('BREAK', Math.min(w - padR - 42, bx + 4), padT + 3);
      }
    }

    // Historical area subtle fill + solid crisp line
    if (hVals.length > 1) {
      const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      grad.addColorStop(0, t.actualFillTop);
      grad.addColorStop(1, t.actualFillBot);
      ctx.beginPath();
      ctx.moveTo(xAt(0), yAt(hVals[0]));
      for (let i = 1; i < hVals.length; i++) ctx.lineTo(xAt(i), yAt(hVals[i]));
      ctx.lineTo(xAt(splitIdx), padT + plotH);
      ctx.lineTo(xAt(0), padT + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(xAt(0), yAt(hVals[0]));
      for (let i = 1; i < hVals.length; i++) ctx.lineTo(xAt(i), yAt(hVals[i]));
      ctx.strokeStyle = t.actual;
      ctx.lineWidth = 1.9;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Optional Model Fit (dotted subtle)
    if (opts.showFitted && hFit.length > 1) {
      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(xAt(0), yAt(hFit[0]));
      for (let i = 1; i < hFit.length; i++) ctx.lineTo(xAt(i), yAt(hFit[i]));
      ctx.strokeStyle = t.fitted;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.restore();
    }

    // Vertical Forecast Origin Divider
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = t.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(splitX) + 0.5, padT);
    ctx.lineTo(Math.round(splitX) + 0.5, padT + plotH);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = t.axis;
    ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('FORECAST →', Math.min(w - padR - 68, splitX + 6), padT - 6);

    // Optional Simple Baseline (Random Walk with Drift)
    if (opts.showRW && d.forecast.rw_drift.length) {
      ctx.save();
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(splitX, yAt(lastActual));
      for (let i = 0; i < d.forecast.rw_drift.length; i++) {
        ctx.lineTo(xAt(hDates.length + i), yAt(d.forecast.rw_drift[i]));
      }
      ctx.strokeStyle = t.baseline;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // 30-Day Terracotta Dashed Projection
    if (d.forecast.point.length) {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(splitX, yAt(lastActual));
      for (let i = 0; i < d.forecast.point.length; i++) {
        ctx.lineTo(xAt(hDates.length + i), yAt(d.forecast.point[i]));
      }
      ctx.strokeStyle = t.forecast;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Active Hover Crosshair & Focus Point
    if (hoverIdx >= 0 && hoverIdx < totalN) {
      const cx = xAt(hoverIdx);
      const val = hoverIdx < hDates.length ? hVals[hoverIdx] : d.forecast.point[hoverIdx - hDates.length];
      const cy = yAt(val);
      ctx.save();
      ctx.strokeStyle = t.crosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + plotH);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = hoverIdx < hDates.length ? t.actual : t.forecast;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = t.surface;
      ctx.stroke();
    }
  }

  function onPointer(e) {
    if (!layout) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    if (mx < layout.padL - 8 || mx > rect.width - layout.padR + 8) {
      clearHover();
      return;
    }
    const frac = Math.max(0, Math.min(1, (mx - layout.padL) / Math.max(1, layout.plotW)));
    const idx = Math.round(frac * (layout.totalN - 1));
    if (idx !== hoverIdx) {
      hoverIdx = idx;
      draw();
    }
    const { d, opts, hDates, hVals, hFit, allDates } = layout;
    let html = `<div class="chart-tooltip__date">${allDates[idx]}</div>`;
    if (idx < hDates.length) {
      html += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Actual</span><span class="chart-tooltip__v">${fmtNum(hVals[idx], d.digits)} ${d.code}</span></div>`;
      if (opts.showFitted) {
        html += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Model Fit</span><span class="chart-tooltip__v">${fmtNum(hFit[idx], d.digits)}</span></div>`;
      }
    } else {
      const f = idx - hDates.length;
      html += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Projected</span><span class="chart-tooltip__v" style="color:var(--accent-text)">${fmtNum(d.forecast.point[f], d.digits)} ${d.code}</span></div>`;
      html += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">80% Band</span><span>${fmtNum(d.forecast.lo80[f], d.digits)} – ${fmtNum(d.forecast.hi80[f], d.digits)}</span></div>`;
      html += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">95% Band</span><span>${fmtNum(d.forecast.lo95[f], d.digits)} – ${fmtNum(d.forecast.hi95[f], d.digits)}</span></div>`;
      if (opts.showRW) {
        html += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Baseline</span><span>${fmtNum(d.forecast.rw_drift[f], d.digits)}</span></div>`;
      }
    }
    tooltip.innerHTML = html;
    tooltip.classList.add('is-visible');
    positionTooltip(tooltip, container, mx, my);
  }

  function clearHover() {
    if (hoverIdx !== -1) {
      hoverIdx = -1;
      draw();
    }
    tooltip.classList.remove('is-visible');
  }

  canvas.addEventListener('pointermove', onPointer);
  canvas.addEventListener('pointerdown', onPointer);
  canvas.addEventListener('pointerleave', clearHover);

  const ro = new ResizeObserver(() => requestAnimationFrame(draw));
  ro.observe(container);

  return {
    render(d, opts) {
      current = { d, opts };
      hoverIdx = -1;
      tooltip.classList.remove('is-visible');
      canvas.setAttribute(
        'aria-label',
        `${d.name} (${d.code}) 30-day ARIMA forecast chart: current rate ${fmtNum(d.spot, d.digits)}, projected ${fmtNum(d.forecast.point[d.forecast.point.length - 1], d.digits)}.`
      );
      draw();
    },
    redraw() { draw(); },
    destroy() { ro.disconnect(); }
  };
}

/* ==========================================================================
   2. DUAL SPC CONTROL CHART (Shewhart I-Chart | EWMA Drift | GARCH Volatility)
   ========================================================================== */
export function createControlChart(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return null;

  container.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.className = 'chart-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Daily shock, EWMA drift, and volatility control chart');
  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip mono';
  container.appendChild(canvas);
  container.appendChild(tooltip);

  let current = null;
  let hoverIdx = -1;
  let layout = null;

  function draw() {
    if (!current) return;
    const { d, opts } = current;
    const t = readChartTokens();
    const { ctx, w, h } = setupHiDpiCanvas(canvas, container);

    const mode = opts.spcUnit || 'z'; // 'z' | 'ewma' | 'aewma' | 'vol'
    const nAll = d.series.dates.length;
    const winN = opts.histWindow === '60' ? 60
      : opts.histWindow === '180' ? 180
      : opts.histWindow === '260' ? 260
      : nAll;
    const startIdx = Math.max(0, nAll - winN);

    const dates = d.series.dates.slice(startIdx);
    const actualSlice = d.series.actual.slice(startIdx);
    const zArr = d.series.z_scores.slice(startIdx);
    const ewArr = (d.series.ewma || d.series.z_scores.map(() => 0)).slice(startIdx);
    const ewUclArr = (d.series.ewma_ucl || d.series.z_scores.map(() => 0.94)).slice(startIdx);
    const aewArr = (d.series.aewma || ewArr).slice(startIdx);
    const aewUclArr = (d.series.aewma_ucl || d.series.z_scores.map(() => 1.28)).slice(startIdx);
    const aewWtArr = (d.series.aewma_weight || d.series.z_scores.map(() => 0.15)).slice(startIdx);
    const cusPosArr = (d.series.cusum_pos || d.series.z_scores.map(() => 0)).slice(startIdx);
    const cusNegArr = (d.series.cusum_neg || d.series.z_scores.map(() => 0)).slice(startIdx);
    const volArr = (d.series.sigma_pct || d.series.z_scores.map(() => 0)).slice(startIdx);
    const resArr = d.series.residuals.slice(startIdx);
    const totalN = dates.length;
    const p1Date = d.spc && d.spc.phase1_end_date ? d.spc.phase1_end_date : null;
    const p1Idx = p1Date ? dates.indexOf(p1Date) : -1;

    const padL = 52;
    const padR = 46;
    const padT = 18;
    const padB = 30;
    const plotW = Math.max(80, w - padL - padR);
    const plotH = Math.max(80, h - padT - padB);
    const xAt = (i) => padL + (i / Math.max(1, totalN - 1)) * plotW;

    const drawPhaseDivider = () => {
      if (p1Idx <= 2 || p1Idx >= totalN - 2) return;
      const px = Math.round(xAt(p1Idx)) + 0.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = t.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, padT);
      ctx.lineTo(px, padT + plotH);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = t.axis;
      ctx.font = '600 8.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('PHASE II →', Math.min(padL + plotW - 58, px + 4), padT + 2);
    };

    if (mode === 'cusum') {
      const hLim = Number(d.spc.cusum_h) || 4.77;
      const maxC = Math.max(
        hLim * 1.25,
        cusPosArr.reduce((m, v) => Math.max(m, Math.abs(v || 0)), 0) * 1.15,
        cusNegArr.reduce((m, v) => Math.max(m, Math.abs(v || 0)), 0) * 1.15,
        5.5
      );
      const yMax = Math.ceil(maxC);
      const yAt = (v) => padT + (1 - (v + yMax) / (2 * yMax)) * plotH;
      layout = { d, mode, dates, actualSlice, zArr, ewArr, ewUclArr, aewArr, aewUclArr, aewWtArr, cusPosArr, cusNegArr, hLim, volArr, resArr, padL, padR, padT, padB, plotW, plotH, totalN, xAt, yAt };

      ctx.fillStyle = t.zoneSafe;
      ctx.fillRect(padL, yAt(hLim), plotW, yAt(-hLim) - yAt(hLim));
      drawPhaseDivider();

      const ySteps = [-yMax, -yMax / 2, 0, yMax / 2, yMax];
      ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
      for (const v of ySteps) {
        const y = Math.round(yAt(v)) + 0.5;
        ctx.strokeStyle = t.grid; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
        ctx.fillStyle = t.axis;
        ctx.fillText(v.toFixed(1), padL - 7, y);
      }
      const maxLabels = Math.max(3, Math.floor(plotW / 76));
      const stepX = Math.max(1, Math.ceil((totalN - 1) / (maxLabels - 1)));
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = t.axis;
      for (let i = 0; i < totalN; i += stepX) ctx.fillText(fmtShortDate(dates[i]), xAt(i), padT + plotH + 10);

      const drawL = (val, col, dash, lbl) => {
        const y = Math.round(yAt(val)) + 0.5;
        ctx.save(); ctx.setLineDash(dash); ctx.strokeStyle = col; ctx.lineWidth = 1.15;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke(); ctx.restore();
        ctx.fillStyle = col; ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(lbl, padL + plotW + 5, y);
      };
      drawL(0, t.safe, [], '0');
      drawL(hLim, t.crit, [5, 4], `+h`);
      drawL(-hLim, t.crit, [5, 4], `-h`);

      // Upper CUSUM (C+) and Lower CUSUM (C-)
      ctx.beginPath();
      for (let i = 0; i < totalN; i++) (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, xAt(i), yAt(cusPosArr[i]));
      ctx.strokeStyle = t.forecast; ctx.lineWidth = 1.75; ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < totalN; i++) (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, xAt(i), yAt(cusNegArr[i]));
      ctx.strokeStyle = t.actual; ctx.lineWidth = 1.75; ctx.stroke();

      for (let i = 0; i < totalN; i++) {
        if (cusPosArr[i] > hLim) {
          ctx.beginPath(); ctx.arc(xAt(i), yAt(cusPosArr[i]), 3.6, 0, Math.PI * 2);
          ctx.fillStyle = t.crit; ctx.fill();
        }
        if (Math.abs(cusNegArr[i]) > hLim) {
          ctx.beginPath(); ctx.arc(xAt(i), yAt(cusNegArr[i]), 3.6, 0, Math.PI * 2);
          ctx.fillStyle = t.crit; ctx.fill();
        }
      }
      if (hoverIdx >= 0 && hoverIdx < totalN) {
        const cx = xAt(hoverIdx);
        ctx.save(); ctx.strokeStyle = t.crosshair; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + plotH); ctx.stroke(); ctx.restore();
      }
      return;
    }

    if (mode === 'vol') {
      const maxV = Math.max(...volArr, 0.05) * 1.15;
      const { lo, hi, ticks } = niceTicks(0, maxV, 5);
      const yAt = (v) => padT + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * plotH;
      layout = { d, mode, dates, actualSlice, zArr, ewArr, ewUclArr, volArr, resArr, padL, padR, padT, padB, plotW, plotH, totalN, xAt, yAt };

      ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      for (const tv of ticks) {
        const y = Math.round(yAt(tv)) + 0.5;
        if (y < padT - 4 || y > padT + plotH + 4) continue;
        ctx.strokeStyle = t.grid; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
        ctx.fillStyle = t.axis;
        ctx.fillText(`${tv.toFixed(2)}%`, padL - 7, y);
      }

      const maxLabels = Math.max(3, Math.floor(plotW / 76));
      const stepX = Math.max(1, Math.ceil((totalN - 1) / (maxLabels - 1)));
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = t.axis;
      for (let i = 0; i < totalN; i += stepX) ctx.fillText(fmtShortDate(dates[i]), xAt(i), padT + plotH + 10);

      // Soft volatility area + ochre curve
      if (volArr.length > 1) {
        const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        grad.addColorStop(0, t.band80);
        grad.addColorStop(1, 'rgba(194,116,42,0)');
        ctx.beginPath();
        ctx.moveTo(xAt(0), yAt(volArr[0]));
        for (let i = 1; i < totalN; i++) ctx.lineTo(xAt(i), yAt(volArr[i]));
        ctx.lineTo(xAt(totalN - 1), padT + plotH);
        ctx.lineTo(xAt(0), padT + plotH);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(xAt(0), yAt(volArr[0]));
        for (let i = 1; i < totalN; i++) ctx.lineTo(xAt(i), yAt(volArr[i]));
        ctx.strokeStyle = t.forecast;
        ctx.lineWidth = 1.8;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      if (hoverIdx >= 0 && hoverIdx < totalN) {
        const cx = xAt(hoverIdx), cy = yAt(volArr[hoverIdx]);
        ctx.save(); ctx.strokeStyle = t.crosshair; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + plotH); ctx.stroke(); ctx.restore();
        ctx.beginPath(); ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = t.forecast; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = t.surface; ctx.stroke();
      }
      return;
    }

    if (mode === 'ewma' || mode === 'aewma') {
      const isAdaptive = mode === 'aewma';
      const lineArr = isAdaptive ? aewArr : ewArr;
      const limArr = isAdaptive ? aewUclArr : ewUclArr;
      const uclEnd = limArr[limArr.length - 1] || (isAdaptive ? 0.85 : 0.94);
      const maxVal = lineArr.reduce((m, v) => Math.max(m, Math.abs(v || 0)), 0);
      const maxAbs = Math.max(uclEnd * 1.35, maxVal * 1.18, 1.2);
      const yMax = Math.ceil(maxAbs * 4) / 4;
      const yAt = (v) => padT + (1 - (v + yMax) / (2 * yMax)) * plotH;
      layout = { d, mode, dates, actualSlice, zArr, ewArr, ewUclArr, aewArr, aewUclArr, aewWtArr, volArr, resArr, padL, padR, padT, padB, plotW, plotH, totalN, xAt, yAt };

      ctx.beginPath();
      ctx.moveTo(xAt(0), yAt(limArr[0]));
      for (let i = 1; i < totalN; i++) ctx.lineTo(xAt(i), yAt(limArr[i]));
      for (let i = totalN - 1; i >= 0; i--) ctx.lineTo(xAt(i), yAt(-limArr[i]));
      ctx.closePath();
      ctx.fillStyle = t.zoneSafe;
      ctx.fill();

      const ySteps = [-yMax, -yMax / 2, 0, yMax / 2, yMax];
      ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
      for (const v of ySteps) {
        const y = Math.round(yAt(v)) + 0.5;
        ctx.strokeStyle = t.grid; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
        ctx.fillStyle = t.axis;
        ctx.fillText(v.toFixed(2), padL - 7, y);
      }

      const maxLabels = Math.max(3, Math.floor(plotW / 76));
      const stepX = Math.max(1, Math.ceil((totalN - 1) / (maxLabels - 1)));
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = t.axis;
      for (let i = 0; i < totalN; i += stepX) ctx.fillText(fmtShortDate(dates[i]), xAt(i), padT + plotH + 10);

      const yCL = Math.round(yAt(0)) + 0.5;
      ctx.strokeStyle = t.safe; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(padL, yCL); ctx.lineTo(padL + plotW, yCL); ctx.stroke();
      ctx.fillStyle = t.safe; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('CL', padL + plotW + 6, yCL);

      ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = t.warn; ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = 0; i < totalN; i++) (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, xAt(i), yAt(limArr[i]));
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < totalN; i++) (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, xAt(i), yAt(-limArr[i]));
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = t.warn; ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(isAdaptive ? '+h' : '+UCL', padL + plotW + 5, yAt(uclEnd));
      ctx.fillText(isAdaptive ? '-h' : '-LCL', padL + plotW + 5, yAt(-uclEnd));

      ctx.beginPath();
      for (let i = 0; i < totalN; i++) (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, xAt(i), yAt(lineArr[i]));
      ctx.strokeStyle = isAdaptive ? t.actual : t.spcLine; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.stroke();

      for (let i = 0; i < totalN; i++) {
        if (Math.abs(lineArr[i]) <= limArr[i]) continue;
        const cx = xAt(i), cy = yAt(lineArr[i]);
        ctx.beginPath(); ctx.arc(cx, cy, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = t.crit; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = t.surface; ctx.stroke();
      }

      if (hoverIdx >= 0 && hoverIdx < totalN) {
        const cx = xAt(hoverIdx), cy = yAt(lineArr[hoverIdx]);
        ctx.save(); ctx.strokeStyle = t.crosshair; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + plotH); ctx.stroke(); ctx.restore();
        ctx.beginPath(); ctx.arc(cx, cy, 4.4, 0, Math.PI * 2);
        ctx.fillStyle = Math.abs(lineArr[hoverIdx]) > limArr[hoverIdx] ? t.crit : t.spcLine;
        ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = t.surface; ctx.stroke();
      }
      return;
    }

    // Default mode: 'z' (Shewhart Residual I-Chart with Fat-Tail Aware & Phase I/II Limits)
    const vals = zArr;
    const cl = 0;
    const u2 = Number(d.spc.fattail_warn) || 2;
    const l2 = -u2;
    const u3 = Number(d.spc.fattail_crit) || 3;
    const l3 = -u3;
    const maxAbs = Math.max(opts.show3s ? u3 : u2, vals.reduce((m, v) => Math.max(m, Math.abs(v || 0)), 0)) * 1.15 || 3.5;
    const pow10 = Math.pow(10, Math.floor(Math.log10(maxAbs)));
    const yMax = Math.ceil(maxAbs / (pow10 / 2)) * (pow10 / 2);
    const yAt = (v) => padT + (1 - (v + yMax) / (2 * yMax)) * plotH;

    layout = { d, mode, dates, actualSlice, zArr, ewArr, ewUclArr, aewArr, aewUclArr, aewWtArr, cusPosArr, cusNegArr, volArr, resArr, u2, u3, padL, padR, padT, padB, plotW, plotH, totalN, xAt, yAt };

    const clampY = (y) => Math.max(padT, Math.min(padT + plotH, y));
    const yU2 = clampY(yAt(u2)), yL2 = clampY(yAt(l2)), yU3 = clampY(yAt(u3)), yL3 = clampY(yAt(l3));

    ctx.fillStyle = t.zoneSafe;
    ctx.fillRect(padL, yU2, plotW, yL2 - yU2);
    if (opts.show3s) {
      ctx.fillStyle = t.zoneWarn;
      ctx.fillRect(padL, yU3, plotW, yU2 - yU3);
      ctx.fillRect(padL, yL2, plotW, yL3 - yL2);
      ctx.fillStyle = t.zoneCrit;
      ctx.fillRect(padL, padT, plotW, yU3 - padT);
      ctx.fillRect(padL, yL3, plotW, padT + plotH - yL3);
    }
    drawPhaseDivider();

    const ySteps = [-yMax, -yMax / 2, 0, yMax / 2, yMax];
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    for (const v of ySteps) {
      const y = Math.round(yAt(v)) + 0.5;
      ctx.strokeStyle = t.grid; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
      ctx.fillStyle = t.axis;
      ctx.fillText(`${Number(v.toFixed(1))}σ`, padL - 7, y);
    }

    const maxLabels = Math.max(3, Math.floor(plotW / 76));
    const stepX = Math.max(1, Math.ceil((totalN - 1) / (maxLabels - 1)));
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = t.axis;
    for (let i = 0; i < totalN; i += stepX) ctx.fillText(fmtShortDate(dates[i]), xAt(i), padT + plotH + 10);

    const drawLimit = (val, color, dash, label) => {
      const y = Math.round(yAt(val)) + 0.5;
      if (y < padT - 2 || y > padT + plotH + 2) return;
      ctx.save(); ctx.setLineDash(dash); ctx.strokeStyle = color; ctx.lineWidth = 1.15;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke(); ctx.restore();
      ctx.fillStyle = color; ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(label, padL + plotW + 6, y);
    };

    drawLimit(cl, t.safe, [], 'CL');
    drawLimit(u2, t.warn, [5, 4], `+${u2.toFixed(1)}σ`);
    drawLimit(l2, t.warn, [5, 4], `-${u2.toFixed(1)}σ`);
    if (opts.show3s) {
      drawLimit(u3, t.crit, [2, 3], `+${u3.toFixed(1)}σ`);
      drawLimit(l3, t.crit, [2, 3], `-${u3.toFixed(1)}σ`);
    }

    if (vals.length > 1) {
      ctx.beginPath();
      ctx.moveTo(xAt(0), yAt(vals[0]));
      for (let i = 1; i < vals.length; i++) ctx.lineTo(xAt(i), yAt(vals[i]));
      ctx.strokeStyle = t.spcLine; ctx.lineWidth = 1.45; ctx.lineJoin = 'round'; ctx.stroke();
    }

    for (let i = 0; i < vals.length; i++) {
      const az = Math.abs(zArr[i]);
      if (az <= u2) continue;
      const cx = xAt(i), cy = yAt(vals[i]);
      ctx.save(); ctx.lineWidth = 1.3; ctx.strokeStyle = t.surface;
      if (az > u3) {
        const r = 5.4;
        ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy + r * 0.85); ctx.lineTo(cx - r, cy + r * 0.85); ctx.closePath();
        ctx.fillStyle = t.crit; ctx.fill(); ctx.stroke();
      } else {
        const r = 4.5;
        ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath();
        ctx.fillStyle = t.warn; ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }

    if (hoverIdx >= 0 && hoverIdx < totalN) {
      const cx = xAt(hoverIdx), cy = yAt(vals[hoverIdx]);
      ctx.save(); ctx.strokeStyle = t.crosshair; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + plotH); ctx.stroke(); ctx.restore();
      const az = Math.abs(zArr[hoverIdx]);
      ctx.beginPath(); ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = az > 3 ? t.crit : az > 2 ? t.warn : t.spcLine;
      ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = t.surface; ctx.stroke();
    }
  }

  function onPointer(e) {
    if (!layout) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    if (mx < layout.padL - 8 || mx > rect.width - layout.padR + 8) {
      clearHover();
      return;
    }
    const frac = Math.max(0, Math.min(1, (mx - layout.padL) / Math.max(1, layout.plotW)));
    const idx = Math.round(frac * (layout.totalN - 1));
    if (idx !== hoverIdx) {
      hoverIdx = idx;
      draw();
    }
    const { d, mode, dates, actualSlice, zArr, ewArr, ewUclArr, aewArr, aewUclArr, aewWtArr, volArr } = layout;
    const z = Number(zArr[idx]);
    const ew = Number(ewArr[idx]);
    const ucl = Number(ewUclArr[idx]);
    const vol = Number(volArr[idx]);
    let rowsHtml = `<div class="chart-tooltip__date">${dates[idx]}</div>`;
    rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Rate</span><span class="chart-tooltip__v">${fmtNum(actualSlice[idx], d.digits)} ${d.code}</span></div>`;
    if (mode === 'vol') {
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Daily σ̂t</span><span class="chart-tooltip__v" style="color:var(--accent-warm)">${vol.toFixed(3)}%</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Annualized</span><span>${(vol * Math.sqrt(252)).toFixed(1)}%</span></div>`;
    } else if (mode === 'aewma') {
      const ae = Number(aewArr[idx]);
      const alim = Number(aewUclArr[idx]);
      const wt = Number(aewWtArr[idx]);
      const sev = Math.abs(ae) > alim ? '▲ Adaptive Alert' : '● Normal Regime';
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">AEWMA (At)</span><span class="chart-tooltip__v">${ae >= 0 ? '+' : ''}${ae.toFixed(3)}</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Weight wt</span><span>${wt.toFixed(2)} (Huber)</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Limit (±h)</span><span>±${alim.toFixed(3)}</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Status</span><span>${sev}</span></div>`;
    } else if (mode === 'cusum') {
      const cp = Number(layout.cusPosArr[idx]);
      const cn = Number(layout.cusNegArr[idx]);
      const hl = Number(layout.hLim) || 4.77;
      const sev = (cp > hl || Math.abs(cn) > hl) ? '▲ Mean Shift Alert' : '● In-Control';
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">CUSUM C+</span><span class="chart-tooltip__v">+${cp.toFixed(2)}</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">CUSUM C−</span><span class="chart-tooltip__v">${cn.toFixed(2)}</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Limit (±h)</span><span>±${hl.toFixed(2)}</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Status</span><span>${sev}</span></div>`;
    } else if (mode === 'ewma') {
      const ewSev = Math.abs(ew) > ucl ? '▲ Persistent Drift' : '● Normal Trend';
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">EWMA (Et)</span><span class="chart-tooltip__v">${ew >= 0 ? '+' : ''}${ew.toFixed(3)}</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Limit (±UCL)</span><span>±${ucl.toFixed(3)}</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Status</span><span>${ewSev}</span></div>`;
    } else {
      const sev = Math.abs(z) > 3 ? '▲ Critical (±3σ)' : Math.abs(z) > 2 ? '◆ Warning (±2σ)' : '● Safe Zone';
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Shock (zt)</span><span class="chart-tooltip__v">${z >= 0 ? '+' : ''}${z.toFixed(2)}σ</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Status</span><span>${sev}</span></div>`;
      rowsHtml += `<div class="chart-tooltip__row"><span class="chart-tooltip__k">Daily σ̂t</span><span>${vol.toFixed(3)}%</span></div>`;
    }
    tooltip.innerHTML = rowsHtml;
    tooltip.classList.add('is-visible');
    positionTooltip(tooltip, container, mx, my);
  }

  function clearHover() {
    if (hoverIdx !== -1) { hoverIdx = -1; draw(); }
    tooltip.classList.remove('is-visible');
  }

  canvas.addEventListener('pointermove', onPointer);
  canvas.addEventListener('pointerdown', onPointer);
  canvas.addEventListener('pointerleave', clearHover);

  const ro = new ResizeObserver(() => requestAnimationFrame(draw));
  ro.observe(container);

  return {
    render(d, opts) {
      current = { d, opts };
      hoverIdx = -1;
      tooltip.classList.remove('is-visible');
      canvas.setAttribute(
        'aria-label',
        `${d.name} (${d.code}) dual SPC control chart: latest shock ${d.spc.latest_z} sigma, EWMA ${d.spc.ewma_latest ?? 0}.`
      );
      draw();
    },
    redraw() { draw(); },
    destroy() { ro.disconnect(); }
  };
}

/* ==========================================================================
   3. SIDE-BY-SIDE NORMALIZED MULTI-CURRENCY COMPARISON CHART (Base = 100)
   ========================================================================== */
export const COMPARE_PALETTE = ['#14534B', '#C2742A', '#3B8A9E', '#A53A33'];
export const COMPARE_PALETTE_DARK = ['#55BAA9', '#E6AA5F', '#78C2D4', '#E5877E'];

export function createComparisonChart(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return null;

  container.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.className = 'chart-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Side-by-side normalized currency comparison chart');
  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip mono';
  container.appendChild(canvas);
  container.appendChild(tooltip);

  let current = null;
  let hoverIdx = -1;
  let layout = null;

  function draw() {
    if (!current || !current.items.length) return;
    const { items, windowSize } = current;
    const t = readChartTokens();
    const dark = document.documentElement.dataset.theme === 'dark';
    const colors = dark ? COMPARE_PALETTE_DARK : COMPARE_PALETTE;
    const { ctx, w, h } = setupHiDpiCanvas(canvas, container);

    const nAll = items[0].dates.length;
    const winN = windowSize === '60' ? 60 : windowSize === '180' ? 180 : windowSize === '260' ? 260 : nAll;
    const startIdx = Math.max(0, nAll - winN);
    const dates = items[0].dates.slice(startIdx);
    const totalN = dates.length;

    const normSeries = items.map((it, idx) => {
      const sl = it.values.slice(startIdx);
      const base = Number(sl[0]) || 1;
      return {
        code: it.code,
        country: it.country,
        color: colors[idx % colors.length],
        vals: sl.map((v) => (v / base) * 100)
      };
    });

    const allVals = normSeries.flatMap((s) => s.vals);
    const minY = Math.min(100, ...allVals);
    const maxY = Math.max(100, ...allVals);
    const padY = (maxY - minY) * 0.1 || 1;
    const { lo, hi, ticks } = niceTicks(minY - padY, maxY + padY, 5);

    const padL = 52;
    const padR = 20;
    const padT = 18;
    const padB = 30;
    const plotW = Math.max(80, w - padL - padR);
    const plotH = Math.max(80, h - padT - padB);
    const xAt = (i) => padL + (i / Math.max(1, totalN - 1)) * plotW;
    const yAt = (v) => padT + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * plotH;
    layout = { dates, normSeries, totalN, padL, padR, padT, padB, plotW, plotH, xAt, yAt };

    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    for (const tv of ticks) {
      const y = Math.round(yAt(tv)) + 0.5;
      if (y < padT - 4 || y > padT + plotH + 4) continue;
      ctx.strokeStyle = tv === 100 ? t.divider : t.grid;
      ctx.lineWidth = tv === 100 ? 1.1 : 1;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
      ctx.fillStyle = t.axis;
      ctx.fillText(tv.toFixed(1), padL - 7, y);
    }

    const maxLabels = Math.max(3, Math.floor(plotW / 76));
    const stepX = Math.max(1, Math.ceil((totalN - 1) / (maxLabels - 1)));
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = t.axis;
    for (let i = 0; i < totalN; i += stepX) ctx.fillText(fmtShortDate(dates[i]), xAt(i), padT + plotH + 10);

    for (const s of normSeries) {
      ctx.beginPath();
      for (let i = 0; i < totalN; i++) (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, xAt(i), yAt(s.vals[i]));
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.0;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    if (hoverIdx >= 0 && hoverIdx < totalN) {
      const cx = xAt(hoverIdx);
      ctx.save(); ctx.strokeStyle = t.crosshair; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + plotH); ctx.stroke(); ctx.restore();
      for (const s of normSeries) {
        ctx.beginPath();
        ctx.arc(cx, yAt(s.vals[hoverIdx]), 4, 0, Math.PI * 2);
        ctx.fillStyle = s.color; ctx.fill();
        ctx.lineWidth = 1.6; ctx.strokeStyle = t.surface; ctx.stroke();
      }
    }
  }

  function onPointer(e) {
    if (!layout) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    if (mx < layout.padL - 8 || mx > rect.width - layout.padR + 8) { clearHover(); return; }
    const frac = Math.max(0, Math.min(1, (mx - layout.padL) / Math.max(1, layout.plotW)));
    const idx = Math.round(frac * (layout.totalN - 1));
    if (idx !== hoverIdx) { hoverIdx = idx; draw(); }
    let html = `<div class="chart-tooltip__date">${layout.dates[idx]} (Base=100)</div>`;
    for (const s of layout.normSeries) {
      const delta = s.vals[idx] - 100;
      html += `<div class="chart-tooltip__row"><span style="color:${s.color};font-weight:700;">● ${s.code}</span><span class="chart-tooltip__v">${s.vals[idx].toFixed(2)} (${delta >= 0 ? '+' : ''}${delta.toFixed(2)}%)</span></div>`;
    }
    tooltip.innerHTML = html;
    tooltip.classList.add('is-visible');
    positionTooltip(tooltip, container, mx, my);
  }

  function clearHover() {
    if (hoverIdx !== -1) { hoverIdx = -1; draw(); }
    tooltip.classList.remove('is-visible');
  }

  canvas.addEventListener('pointermove', onPointer);
  canvas.addEventListener('pointerdown', onPointer);
  canvas.addEventListener('pointerleave', clearHover);
  const ro = new ResizeObserver(() => requestAnimationFrame(draw));
  ro.observe(container);

  return {
    render(items, windowSize = '180') {
      current = { items, windowSize };
      hoverIdx = -1;
      tooltip.classList.remove('is-visible');
      draw();
    },
    redraw() { draw(); },
    destroy() { ro.disconnect(); }
  };
}

/* ==========================================================================
   4. EMPIRICAL COVERAGE CHART (80% & 95% Parametric vs Conformal across Horizons)
   ========================================================================== */
export function createCoverageChart(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return null;

  container.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.className = 'chart-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Empirical 80% and 95% prediction interval coverage chart');
  container.appendChild(canvas);

  let currentData = null;

  function draw() {
    if (!currentData || !currentData.length) return;
    const t = readChartTokens();
    const { ctx, w, h } = setupHiDpiCanvas(canvas, container);

    const padL = 42, padR = 18, padT = 20, padB = 34;
    const plotW = Math.max(80, w - padL - padR);
    const plotH = Math.max(70, h - padT - padB);
    const yAt = (v) => padT + (1 - Math.max(0, Math.min(100, v)) / 100) * plotH;

    // Gridlines 0..100%
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const tv of [0, 25, 50, 80, 95, 100]) {
      const y = Math.round(yAt(tv)) + 0.5;
      ctx.save();
      if (tv === 80 || tv === 95) {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = tv === 95 ? t.safe : t.forecast;
        ctx.lineWidth = 1.1;
      } else {
        ctx.strokeStyle = t.grid;
        ctx.lineWidth = 1;
      }
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = (tv === 80 || tv === 95) ? t.actual : t.axis;
      ctx.fillText(`${tv}%`, padL - 6, y);
    }

    const n = currentData.length;
    const grpW = plotW / Math.max(1, n);
    const barW = Math.min(16, Math.max(6, (grpW - 18) / 4));

    currentData.forEach((row, idx) => {
      const cx = padL + (idx + 0.5) * grpW;
      const bars = [
        { val: row.parametric_80, col: t.band80, stroke: t.forecast, off: -1.5 * barW - 2 },
        { val: row.conformal_80,  col: t.forecast, stroke: t.forecast, off: -0.5 * barW - 1 },
        { val: row.parametric_95, col: 'rgba(24,94,83,0.28)', stroke: t.safe, off: 0.5 * barW + 1 },
        { val: row.conformal_95,  col: t.safe, stroke: t.safe, off: 1.5 * barW + 2 }
      ];
      bars.forEach((b) => {
        if (!Number.isFinite(b.val)) return;
        const top = yAt(b.val);
        const bh = Math.max(1, padT + plotH - top);
        ctx.fillStyle = b.col;
        ctx.fillRect(cx + b.off - barW / 2, top, barW, bh);
        ctx.strokeStyle = b.stroke;
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + b.off - barW / 2 + 0.5, top + 0.5, barW - 1, Math.max(0, bh - 1));
      });
      ctx.fillStyle = t.axis;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`h=${row.h}d`, cx, padT + plotH + 9);
    });
  }

  const ro = new ResizeObserver(() => requestAnimationFrame(draw));
  ro.observe(container);
  return {
    render(rows) { currentData = rows; draw(); },
    redraw() { draw(); },
    destroy() { ro.disconnect(); }
  };
}

/* ==========================================================================
   5. MINI INLINE SVG SPARKLINE FOR KPI CARDS
   ========================================================================== */
export function renderSparklineSvg(values, colorVar = 'var(--accent)') {
  if (!values || values.length < 2) return '';
  const w = 62;
  const h = 24;
  const pad = 2;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  return `
    <svg class="kpi-spark" viewBox="0 0 ${w} ${h}" fill="none" aria-hidden="true">
      <polyline points="${pts}" stroke="${colorVar}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `;
}
