/**
 * World Currency Monitor — Token-Driven High-DPI Financial Charts & KPI Sparklines
 * Zero external charting library (~1.1MB ECharts eliminated); reads live CSS design tokens
 * for instantaneous Light/Dark theme synchronization and publication-grade typography.
 */

import { fmtNum, fmtShortDate } from './data.js';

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
    const winN = opts.histWindow === '30' ? 30 : opts.histWindow === '60' ? 60 : nHist;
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

    // 95% and 80% Confidence Bands (clean polygons)
    if (opts.showCI && fDates.length) {
      const drawBand = (loArr, hiArr, fillCol) => {
        ctx.beginPath();
        ctx.moveTo(splitX, yAt(lastActual));
        for (let i = 0; i < hiArr.length; i++) ctx.lineTo(xAt(hDates.length + i), yAt(hiArr[i]));
        for (let i = loArr.length - 1; i >= 0; i--) ctx.lineTo(xAt(hDates.length + i), yAt(loArr[i]));
        ctx.closePath();
        ctx.fillStyle = fillCol;
        ctx.fill();
      };
      drawBand(d.forecast.lo95, d.forecast.hi95, t.band95);
      drawBand(d.forecast.lo80, d.forecast.hi80, t.band80);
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
   2. DAILY SHOCK & STABILITY CONTROL CHART (SPC RESIDUAL I-CHART)
   ========================================================================== */
export function createControlChart(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return null;

  container.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.className = 'chart-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Daily shock and stability control chart');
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

    const useZ = opts.spcUnit === 'z';
    const dates = d.series.dates;
    const vals = useZ ? d.series.z_scores : d.series.residuals;
    const zArr = d.series.z_scores;
    const cl = useZ ? 0 : d.spc.cl;
    const u2 = useZ ? 2 : d.spc.ucl_2s;
    const l2 = useZ ? -2 : d.spc.lcl_2s;
    const u3 = useZ ? 3 : d.spc.ucl_3s;
    const l3 = useZ ? -3 : d.spc.lcl_3s;
    const rDig = useZ ? 1 : (d.model.transform.startsWith('Log') ? 5 : Math.max(2, d.digits));

    const maxAbs = Math.max(
      opts.show3s ? Math.abs(u3) : Math.abs(u2),
      ...vals.map((v) => Math.abs(v || 0))
    ) * 1.18 || 3.5;
    const pow10 = Math.pow(10, Math.floor(Math.log10(maxAbs)));
    const yMax = Math.ceil(maxAbs / (pow10 / 2)) * (pow10 / 2);

    const padL = useZ ? 46 : 64;
    const padR = 40;
    const padT = 18;
    const padB = 30;
    const plotW = Math.max(80, w - padL - padR);
    const plotH = Math.max(80, h - padT - padB);
    const totalN = dates.length;

    const xAt = (i) => padL + (i / Math.max(1, totalN - 1)) * plotW;
    const yAt = (v) => padT + (1 - (v + yMax) / (2 * yMax)) * plotH;

    layout = { d, opts, useZ, dates, vals, zArr, padL, padR, padT, padB, plotW, plotH, totalN, xAt, yAt };

    // Soft Background SPC Zones (Safe, Warning, Critical)
    const clampY = (y) => Math.max(padT, Math.min(padT + plotH, y));
    const yU2 = clampY(yAt(u2));
    const yL2 = clampY(yAt(l2));
    const yU3 = clampY(yAt(u3));
    const yL3 = clampY(yAt(l3));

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

    // Subtle Y Gridlines & Labels
    const ySteps = [-yMax, -yMax / 2, 0, yMax / 2, yMax];
    ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const v of ySteps) {
      const y = Math.round(yAt(v)) + 0.5;
      ctx.strokeStyle = t.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();

      ctx.fillStyle = t.axis;
      const lbl = useZ ? `${Number(v.toFixed(1))}σ` : fmtNum(v, Math.min(rDig, 4));
      ctx.fillText(lbl, padL - 7, y);
    }

    // X Axis Labels
    const maxLabels = Math.max(3, Math.floor(plotW / 76));
    const stepX = Math.max(1, Math.ceil((totalN - 1) / (maxLabels - 1)));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = t.axis;
    for (let i = 0; i < totalN; i += stepX) {
      ctx.fillText(fmtShortDate(dates[i]), xAt(i), padT + plotH + 10);
    }

    // Control Limit Reference Lines + Direct Right Labels
    const drawLimit = (val, color, dash, label) => {
      const y = Math.round(yAt(val)) + 0.5;
      if (y < padT - 2 || y > padT + plotH + 2) return;
      ctx.save();
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = color;
      ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, padL + plotW + 6, y);
    };

    drawLimit(cl, t.safe, [], 'CL');
    drawLimit(u2, t.warn, [5, 4], '+2σ');
    drawLimit(l2, t.warn, [5, 4], '-2σ');
    if (opts.show3s) {
      drawLimit(u3, t.crit, [2, 3], '+3σ');
      drawLimit(l3, t.crit, [2, 3], '-3σ');
    }

    // Residual / Z-Score Series Line
    if (vals.length > 1) {
      ctx.beginPath();
      ctx.moveTo(xAt(0), yAt(vals[0]));
      for (let i = 1; i < vals.length; i++) ctx.lineTo(xAt(i), yAt(vals[i]));
      ctx.strokeStyle = t.spcLine;
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    // Out-of-Control Markers (Distinct Shapes: Diamond ±2σ, Triangle ±3σ)
    for (let i = 0; i < vals.length; i++) {
      const az = Math.abs(zArr[i]);
      if (az <= 2) continue;
      const cx = xAt(i);
      const cy = yAt(vals[i]);
      ctx.save();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = t.surface;
      if (az > 3) {
        // Triangle for Critical (±3σ)
        const r = 5.6;
        ctx.beginPath();
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx + r, cy + r * 0.85);
        ctx.lineTo(cx - r, cy + r * 0.85);
        ctx.closePath();
        ctx.fillStyle = t.crit;
        ctx.fill();
        ctx.stroke();
      } else {
        // Diamond for Warning (±2σ)
        const r = 4.8;
        ctx.beginPath();
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx + r, cy);
        ctx.lineTo(cx, cy + r);
        ctx.lineTo(cx - r, cy);
        ctx.closePath();
        ctx.fillStyle = t.warn;
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Active Crosshair & Focus Dot
    if (hoverIdx >= 0 && hoverIdx < totalN) {
      const cx = xAt(hoverIdx);
      const cy = yAt(vals[hoverIdx]);
      ctx.save();
      ctx.strokeStyle = t.crosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + plotH);
      ctx.stroke();
      ctx.restore();

      const az = Math.abs(zArr[hoverIdx]);
      ctx.beginPath();
      ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = az > 3 ? t.crit : az > 2 ? t.warn : t.spcLine;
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
    const { d, dates, zArr } = layout;
    const z = Number(zArr[idx]);
    const sev = Math.abs(z) > 3 ? '▲ Critical (±3σ)' : Math.abs(z) > 2 ? '◆ Warning (±2σ)' : '● Safe Zone';
    tooltip.innerHTML = `
      <div class="chart-tooltip__date">${dates[idx]}</div>
      <div class="chart-tooltip__row"><span class="chart-tooltip__k">Rate</span><span class="chart-tooltip__v">${fmtNum(d.series.actual[idx], d.digits)} ${d.code}</span></div>
      <div class="chart-tooltip__row"><span class="chart-tooltip__k">Shock</span><span class="chart-tooltip__v">${z >= 0 ? '+' : ''}${z.toFixed(2)}σ</span></div>
      <div class="chart-tooltip__row"><span class="chart-tooltip__k">Status</span><span>${sev}</span></div>
      <div class="chart-tooltip__row"><span class="chart-tooltip__k">Raw Error</span><span>${d.series.residuals[idx] >= 0 ? '+' : ''}${d.series.residuals[idx]}</span></div>
    `;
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
        `${d.name} (${d.code}) residual control chart: latest surprise ${d.spc.latest_z} sigma, ${d.spc.events.length} out-of-control events recorded.`
      );
      draw();
    },
    redraw() { draw(); },
    destroy() { ro.disconnect(); }
  };
}

/* ==========================================================================
   3. MINI INLINE SVG SPARKLINE FOR KPI CARDS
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
