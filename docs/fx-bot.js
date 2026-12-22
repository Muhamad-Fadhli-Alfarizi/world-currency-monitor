/**
 * FX-Bot — Hybrid AI + Local Data Assistant for Global FX Pulse
 * Architecture (inspired by BiOT):
 *   1. Primary : Cloudflare Worker Serverless Proxy (Gemini 2.5 Flash -> Groq Llama 3.3 failover)
 *                grounded with compact live 151-currency JSON context + active selected currency.
 *   2. Fallback: Instant client-side fuzzy & rule engine reading live summary.json + detail JSONs,
 *                supporting slang/Indonesian/English currency aliases, 2-currency comparisons,
 *                ASEAN/regional summaries, today's OOC anomalies, 30d extremes, and ARIMA-SPC Q&A.
 */
(function () {
  // Paste your deployed Cloudflare Worker URL here after deploying worker/fx-bot-worker.js
  // Example: 'https://fx-pulse-bot.<your-subdomain>.workers.dev'
  const WORKER_URL = '';

  const botState = {
    open: false,
    thinking: false,
    history: [],        // [{ role: 'user'|'assistant', text: '...' }]
    replyCache: new Map(),
    contextCache: null,
    lastProvider: 'local' // 'gemini' | 'groq' | 'local'
  };

  // Common Indonesian & English currency aliases/slang -> ISO-4217 code
  const ALIASES = {
    indo: 'IDR', indonesia: 'IDR', rupiah: 'IDR', rp: 'IDR', idr: 'IDR',
    malay: 'MYR', malaysia: 'MYR', ringgit: 'MYR', myr: 'MYR',
    singapura: 'SGD', singapore: 'SGD', sgd: 'SGD',
    jepang: 'JPY', japan: 'JPY', yen: 'JPY', jpy: 'JPY',
    eropa: 'EUR', europe: 'EUR', euro: 'EUR', eur: 'EUR',
    inggris: 'GBP', uk: 'GBP', british: 'GBP', pound: 'GBP', poundsterling: 'GBP', gbp: 'GBP',
    china: 'CNY', cina: 'CNY', tiongkok: 'CNY', yuan: 'CNY', renminbi: 'CNY', rmb: 'CNY', cny: 'CNY',
    korea: 'KRW', korsel: 'KRW', won: 'KRW', krw: 'KRW',
    thailand: 'THB', thai: 'THB', baht: 'THB', thb: 'THB',
    vietnam: 'VND', dong: 'VND', vnd: 'VND',
    filipina: 'PHP', philippines: 'PHP', peso: 'PHP', php: 'PHP',
    australia: 'AUD', aussie: 'AUD', aud: 'AUD',
    selandia: 'NZD', kiwi: 'NZD', nzd: 'NZD',
    swiss: 'CHF', franc: 'CHF', chf: 'CHF',
    kanada: 'CAD', canada: 'CAD', cad: 'CAD',
    india: 'INR', rupee: 'INR', inr: 'INR',
    turki: 'TRY', turkey: 'TRY', lira: 'TRY', try: 'TRY',
    saudi: 'SAR', arab: 'SAR', riyal: 'SAR', sar: 'SAR',
    uae: 'AED', emirat: 'AED', dubai: 'AED', dirham: 'AED', aed: 'AED',
    qatar: 'QAR', qar: 'QAR',
    hongkong: 'HKD', hkd: 'HKD',
    taiwan: 'TWD', twd: 'TWD',
    rusia: 'RUB', russia: 'RUB', ruble: 'RUB', rub: 'RUB',
    brasil: 'BRL', brazil: 'BRL', real: 'BRL', brl: 'BRL',
    meksiko: 'MXN', mexico: 'MXN', mxn: 'MXN',
    argentina: 'ARS', ars: 'ARS',
    nigeria: 'NGN', naira: 'NGN', ngn: 'NGN',
    afsel: 'ZAR', rand: 'ZAR', zar: 'ZAR',
    mesir: 'EGP', egypt: 'EGP', egp: 'EGP',
    maladewa: 'MVR', maldives: 'MVR', mvr: 'MVR',
    brunei: 'BND', bnd: 'BND',
    kamboja: 'KHR', cambodia: 'KHR', khr: 'KHR',
    laos: 'LAK', lak: 'LAK',
    myanmar: 'MMK', mmk: 'MMK'
  };

  const ASEAN_CODES = ['IDR', 'MYR', 'SGD', 'THB', 'PHP', 'VND', 'BND', 'KHR', 'LAK', 'MMK'];

  const UI_COPY = {
    id: {
      launcher: 'Tanya FX-Bot',
      title: 'FX-Bot, asisten data Global FX Pulse',
      welcome: 'Tanyakan apa saja soal 151 mata uang dunia, proyeksi 30 hari, sinyal anomali SPC, perbandingan kurs, atau metode ARIMA–Control Chart pada dashboard ini.',
      placeholder: 'Contoh: Rupiah gimana? atau Bandingkan IDR dan JPY',
      send: 'Kirim',
      thinking: 'Menyusun jawaban...',
      chips: [
        'Rupiah gimana?',
        'Anomali hari ini apa aja?',
        'Bandingkan IDR dan JPY',
        'Mata uang ASEAN',
        'Kenapa pakai residual I-Chart?'
      ],
      footGemini: 'Dijawab AI (Gemini) berdasarkan data live 151 mata uang.',
      footGroq: 'Dijawab AI (Groq) berdasarkan data live 151 mata uang.',
      footLocal: 'Mode Lokal (tanpa AI eksternal): dihitung langsung dari data live 151 mata uang.'
    },
    en: {
      launcher: 'Ask FX-Bot',
      title: 'FX-Bot, Global FX Pulse data assistant',
      welcome: 'Ask anything about the 151 world currencies, 30-day forecasts, SPC out-of-control alerts, currency comparisons, or the ARIMA–Control Chart methodology.',
      placeholder: 'Example: How is IDR doing? or Compare EUR and JPY',
      send: 'Send',
      thinking: 'Writing answer...',
      chips: [
        'How is IDR doing?',
        "Today's OOC anomalies",
        'Compare IDR and JPY',
        'ASEAN currencies',
        'Why use residual I-Chart?'
      ],
      footGemini: 'Answered by AI (Gemini) grounded on live 151-currency data.',
      footGroq: 'Answered by AI (Groq) grounded on live 151-currency data.',
      footLocal: 'Local mode (no external AI): computed directly from live 151-currency data.'
    }
  };

  function api() {
    return window.FX_PULSE_API || null;
  }

  function getLang() {
    const a = api();
    return a && a.getLang ? a.getLang() : 'id';
  }

  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s±+\-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function fmt(v, d = 2) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
    return Number(v).toLocaleString('en-US', { minimumFractionDigits: Math.min(d, 4), maximumFractionDigits: d });
  }

  function pct(v) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
    const n = Number(v);
    return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  }

  /* ---------- Build Compact Grounding Context for LLM Worker ---------- */
  function buildGroundingContext() {
    const a = api();
    const summary = a ? a.getSummary() : null;
    if (!summary) return '';
    if (botState.contextCache) return botState.contextCache;

    const m = summary.meta;
    const header = [
      `DASHBOARD: Global FX Pulse (ARIMA + Residual SPC I-Chart), author Muhamad Fadhli Alfarizi (Universitas Padjadjaran), extended from Seminar Nasional Statistika XIV (2026).`,
      `DATA: ${m.total_currencies} sovereign fiat currencies (base USD), ${m.active_models} floating ARIMA-SPC models, ${m.pegged_currencies} pegged/fixed (CV < 0.05%).`,
      `WINDOW: ${m.history_start} to ${m.history_end} (${m.business_days} Mon-Fri business days). Forecast horizon: 30 trading days to ${m.forecast_end}.`,
      `GLOBAL KPIS: Latest day OOC alerts = ${m.today_action_alerts + m.today_warn_alerts} (${m.today_action_alerts} Action ±3σ, ${m.today_warn_alerts} Warning ±2σ); 5-day watch = ${m.recent_5d_alerts}; White-noise pass (Box-Ljung fitdf) = ${m.white_noise_pass_pct}%; Beat Random Walk+Drift on 14d rolling OOS = ${m.beats_rw_pct}% (${m.beats_rw_count}/${m.active_models}).`,
      `METHOD: Auto Box-Cox (log+biasadj when lambda<0.35), daily auto.arima(), Moving-Range sigma (MR-bar/1.128) on innovation residuals, dual limits ±2σ Warning & ±3σ Action.`,
      `TABLE (CODE|Name|Region|Spot|1d%|30dFcst|30d%|Model|LatestZ|Status|OOC2s|OOS_MAPE%):`
    ];

    const rows = summary.currencies.map((c) =>
      `${c.code}|${c.name}|${c.region}|${c.spot}|${c.chg_1d_pct}|${c.fc_30d_point}|${c.fc_30d_delta_pct}|${c.model_label}|${c.latest_z}|${c.spc_status}|${c.ooc_2s_count}|${c.oos_mape_pct}`
    );

    botState.contextCache = [...header, ...rows].join('\n');
    return botState.contextCache;
  }

  /* ---------- Currency Detection (Aliases + Exact ISO + Name Match) ---------- */
  function extractCurrencies(q, summary) {
    const tokens = norm(q).split(' ').filter(Boolean);
    const byCode = new Map(summary.currencies.map((c) => [c.code, c]));
    const found = [];
    const seen = new Set();

    const add = (code) => {
      if (byCode.has(code) && !seen.has(code)) {
        seen.add(code);
        found.push(byCode.get(code));
      }
    };

    // 1. Check tokens against aliases and exact 3-letter ISO codes
    for (const tk of tokens) {
      if (ALIASES[tk]) add(ALIASES[tk]);
      const up = tk.toUpperCase();
      if (up.length === 3 && byCode.has(up)) add(up);
    }

    // 2. Substring match on full currency name if still empty
    if (!found.length) {
      const nq = norm(q);
      for (const c of summary.currencies) {
        const nm = norm(c.name);
        if (nm.length >= 4 && nq.includes(nm)) add(c.code);
      }
    }

    return found;
  }

  /* ---------- Resilient Client-Side Local Data & Method Engine ---------- */
  function answerLocal(question) {
    const lang = getLang();
    const id = lang === 'id';
    const a = api();
    const summary = a ? a.getSummary() : null;
    const detail = a ? a.getSelectedDetail() : null;
    if (!summary) {
      return {
        text: id ? 'Data dashboard masih dimuat. Coba lagi sebentar ya.' : 'Dashboard data is still loading. Please try again in a moment.',
        codes: []
      };
    }

    const q = norm(question);
    const m = summary.meta;
    const matched = extractCurrencies(question, summary);

    // 1. Methodology Q&A
    if (/(residual|i chart|ichart|peta kendali|spc|control chart|kenapa|why|mengapa)/.test(q) && /(residual|i chart|ichart|spc|control|peta|autokorelasi|autocorrel|2|3|sigma)/.test(q)) {
      return {
        text: id
          ? `Mengapa memakai Residual I-Chart (bukan kurs mentah)?\n\nKurs harian bersifat non-stasioner dan memiliki autokorelasi kuat, sehingga menerapkan Control Chart langsung ke data mentah melanggar asumsi i.i.d. dan membanjiri alarm palsu.\n\nMengikuti kerangka Alwan & Roberts (1988), model ARIMA menyerap tren dan autokorelasi lebih dulu sehingga menyisakan residual white noise (saat ini ${m.white_noise_pass_pct}% model aktif lolos uji Box–Ljung). Residual bersih inilah yang dipantau dengan estimator Moving-Range (σ̂ = MR̄ / 1,128):\n• ±2σ = Peringatan Dini (Early Warning)\n• ±3σ = Batas Aksi Shewhart (kejutan struktural ekstrem).`
          : `Why monitor ARIMA residuals instead of raw FX rates?\n\nRaw exchange rates are non-stationary and strongly autocorrelated, which violates Shewhart SPC's i.i.d. assumption and triggers trend-driven false alarms.\n\nFollowing Alwan & Roberts (1988), ARIMA absorbs predictable drift and autocorrelation first, leaving white-noise innovation residuals (${m.white_noise_pass_pct}% of active models pass Box–Ljung fitdf). Those residuals are charted using Moving-Range sigma (σ̂ = MR̄ / 1.128):\n• ±2σ = Early Warning limit\n• ±3σ = Shewhart Action limit (extreme external shock).`,
        codes: []
      };
    }

    if (/(arima|box cox|boxcox|random walk|backtest|metode|method|cara kerja|how does|paper|sns)/.test(q) && matched.length === 0) {
      return {
        text: id
          ? `Cara kerja sistem Global FX Pulse:\n\n1. Update harian (02:00 UTC via GitHub Actions) menarik 151 mata uang fiat dunia khusus hari bursa (Senin–Jumat) agar bebas artefak datar akhir pekan.\n2. Mata uang kurs tetap/pegged (CV < 0,05%, saat ini ${m.pegged_currencies} mata uang) dipisahkan otomatis.\n3. Untuk ${m.active_models} mata uang mengambang, R menguji Box–Cox (otomatis log-transform jika λ < 0,35), memilih orde terbaik dengan auto.arima(), memproyeksikan 30 hari bursa ke depan, lalu memvalidasi akurasi 1-step rolling 14 hari melawan Random Walk with Drift (saat ini ${m.beats_rw_pct}% model mengungguli RW+Drift).\n\nDasar risetnya berasal dari paper Alfarizi & Fadani (2026), Seminar Nasional Statistika XIV, Universitas Padjadjaran.`
          : `How Global FX Pulse works:\n\n1. A daily GitHub Actions cron (02:00 UTC) ingests 151 sovereign fiat currencies on Mon–Fri business days (avoiding weekend flat-line artifacts).\n2. Fixed/pegged regimes (CV < 0.05%, currently ${m.pegged_currencies} currencies) are isolated automatically.\n3. Across ${m.active_models} floating currencies, R runs adaptive Box–Cox screening (log + biasadj when λ < 0.35), refits auto.arima() daily, forecasts 30 trading days ahead, and benchmarks 14-day 1-step rolling OOS accuracy against Random Walk with Drift (${m.beats_rw_pct}% currently beat RW+Drift).\n\nRooted in Alfarizi & Fadani (2026), Seminar Nasional Statistika XIV, Universitas Padjadjaran.`,
        codes: []
      };
    }

    // 2. Compare 2+ currencies
    if (matched.length >= 2) {
      const [c1, c2] = matched;
      const lines = id ? [
        `Perbandingan ${c1.code} (${c1.name}) vs ${c2.code} (${c2.name}) per ${m.history_end}:`,
        `\n• ${c1.code}: Spot ${fmt(c1.spot, c1.digits)}/USD (1h ${pct(c1.chg_1d_pct)}) | Model ${c1.model_label} | Proyeksi 30h: ${fmt(c1.fc_30d_point, c1.digits)} (${pct(c1.fc_30d_delta_pct)}) | SPC: ${c1.spc_status} (z = ${c1.latest_z >= 0 ? '+' : ''}${c1.latest_z}σ, ${c1.ooc_2s_count} kejutan ±2σ) | OOS MAPE: ${c1.oos_mape_pct}%`,
        `• ${c2.code}: Spot ${fmt(c2.spot, c2.digits)}/USD (1h ${pct(c2.chg_1d_pct)}) | Model ${c2.model_label} | Proyeksi 30h: ${fmt(c2.fc_30d_point, c2.digits)} (${pct(c2.fc_30d_delta_pct)}) | SPC: ${c2.spc_status} (z = ${c2.latest_z >= 0 ? '+' : ''}${c2.latest_z}σ, ${c2.ooc_2s_count} kejutan ±2σ) | OOS MAPE: ${c2.oos_mape_pct}%`,
        `\nKesimpulan singkat: ${Math.abs(c1.latest_z) > Math.abs(c2.latest_z) ? c1.code : c2.code} menunjukkan deviasi harian lebih besar hari ini, sedangkan dari tren 30 hari ${c1.fc_30d_delta_pct > c2.fc_30d_delta_pct ? c1.code : c2.code} diproyeksikan mengalami tekanan depresiasi lebih tinggi terhadap USD.`
      ] : [
        `Comparison: ${c1.code} (${c1.name}) vs ${c2.code} (${c2.name}) as of ${m.history_end}:`,
        `\n• ${c1.code}: Spot ${fmt(c1.spot, c1.digits)}/USD (1d ${pct(c1.chg_1d_pct)}) | ${c1.model_label} | 30d Forecast: ${fmt(c1.fc_30d_point, c1.digits)} (${pct(c1.fc_30d_delta_pct)}) | SPC: ${c1.spc_status} (z = ${c1.latest_z >= 0 ? '+' : ''}${c1.latest_z}σ) | OOS MAPE: ${c1.oos_mape_pct}%`,
        `• ${c2.code}: Spot ${fmt(c2.spot, c2.digits)}/USD (1d ${pct(c2.chg_1d_pct)}) | ${c2.model_label} | 30d Forecast: ${fmt(c2.fc_30d_point, c2.digits)} (${pct(c2.fc_30d_delta_pct)}) | SPC: ${c2.spc_status} (z = ${c2.latest_z >= 0 ? '+' : ''}${c2.latest_z}σ) | OOS MAPE: ${c2.oos_mape_pct}%`,
        `\nTakeaway: ${Math.abs(c1.latest_z) > Math.abs(c2.latest_z) ? c1.code : c2.code} shows the sharper residual surprise today, while ${c1.fc_30d_delta_pct > c2.fc_30d_delta_pct ? c1.code : c2.code} carries stronger projected 30-day depreciation pressure vs. USD.`
      ];
      return { text: lines.join('\n'), codes: [c1.code, c2.code] };
    }

    // 3. Today's OOC anomalies / alerts
    if (/(anomali|anomaly|anomalies|ooc|out of control|alert|kejutan|shock|ekstrem|extreme|3 sigma|2 sigma)/.test(q) && matched.length === 0) {
      const oocList = summary.currencies
        .filter((c) => c.spc_status === 'Action (±3σ)' || c.spc_status === 'Warning (±2σ)')
        .sort((x, y) => Math.abs(y.latest_z) - Math.abs(x.latest_z));
      const top = oocList.slice(0, 8);
      const rows = top.map((c, i) => `${i + 1}. ${c.code} (${c.name}) — z = ${c.latest_z >= 0 ? '+' : ''}${c.latest_z.toFixed(2)}σ [${c.spc_status}], 1d ${pct(c.chg_1d_pct)}, 30d fcst ${pct(c.fc_30d_delta_pct)}`).join('\n');
      return {
        text: id
          ? `Anomali SPC pada tanggal terbaru (${m.history_end}): total ${oocList.length} mata uang (${m.today_action_alerts} level Action ±3σ, ${m.today_warn_alerts} Warning ±2σ).\n\nTeratas berdasarkan |z-score|:\n${rows}\n\nKlik kode mata uang di bawah untuk langsung membuka grafik Forecast & I-Chart-nya.`
          : `SPC Out-of-Control alerts on ${m.history_end}: ${oocList.length} currencies total (${m.today_action_alerts} Action ±3σ, ${m.today_warn_alerts} Warning ±2σ).\n\nTop alerts by |z-score|:\n${rows}\n\nClick any code below to inspect its Forecast & Residual I-Chart.`,
        codes: top.slice(0, 5).map((c) => c.code)
      };
    }

    // 4. ASEAN summary
    if (/\basean\b/.test(q)) {
      const map = new Map(summary.currencies.map((c) => [c.code, c]));
      const asean = ASEAN_CODES.map((cd) => map.get(cd)).filter(Boolean);
      const rows = asean.map((c) => `• ${c.code} (${c.name}): ${fmt(c.spot, c.digits)} | 30d ${pct(c.fc_30d_delta_pct)} | ${c.spc_status} (z=${c.latest_z >= 0 ? '+' : ''}${c.latest_z})`).join('\n');
      return {
        text: id
          ? `Ringkasan mata uang ASEAN per ${m.history_end} (base USD):\n\n${rows}\n\nCatatan: Nilai 30d positif (+) berarti proyeksi pelemahan terhadap USD, negatif (−) berarti penguatan.`
          : `ASEAN currency snapshot as of ${m.history_end} (per 1 USD):\n\n${rows}\n\nNote: Positive 30d Δ% indicates projected depreciation against USD; negative indicates appreciation.`,
        codes: ['IDR', 'SGD', 'MYR', 'THB']
      };
    }

    // 5. Pegged currencies
    if (/(pegged|tetap|fixed|patok)/.test(q)) {
      const pegs = summary.currencies.filter((c) => c.regime === 'pegged');
      return {
        text: id
          ? `Terdapat ${pegs.length} mata uang yang terdeteksi otomatis sebagai Pegged / Kurs Tetap terhadap USD (CV < 0,05%):\n\n${pegs.map((c) => `${c.code} (${c.name}: ${fmt(c.spot, c.digits)})`).join(', ')}.\n\nPeta kendali SPC otomatis dilewati pada kelompok ini agar varians mendekati nol tidak menghasilkan alarm palsu.`
          : `${pegs.length} currencies are automatically isolated as Pegged / Fixed against USD (CV < 0.05%):\n\n${pegs.map((c) => `${c.code} (${c.name}: ${fmt(c.spot, c.digits)})`).join(', ')}.\n\nSPC residual charting is bypassed on these series to prevent zero-variance false alarms.`,
        codes: pegs.slice(0, 4).map((c) => c.code)
      };
    }

    // 6. Top depreciation / appreciation 30d forecasts
    if (/(lemah|depresiasi|weak|depreciat|naik paling|tertinggi|terkuat|menguat|appreciat|strongest)/.test(q) && matched.length === 0) {
      const wantStrong = /(kuat|menguat|appreciat|strongest|turun)/.test(q);
      const active = summary.currencies.filter((c) => c.regime === 'active');
      active.sort((x, y) => wantStrong ? (x.fc_30d_delta_pct - y.fc_30d_delta_pct) : (y.fc_30d_delta_pct - x.fc_30d_delta_pct));
      const top5 = active.slice(0, 5);
      const rows = top5.map((c, i) => `${i + 1}. ${c.code} (${c.name}): Spot ${fmt(c.spot, c.digits)} → 30d ${fmt(c.fc_30d_point, c.digits)} (${pct(c.fc_30d_delta_pct)}, ${c.model_label})`).join('\n');
      return {
        text: id
          ? `5 mata uang dengan proyeksi ${wantStrong ? 'penguatan (apresiasi)' : 'pelemahan (depresiasi)'} terbesar dalam 30 hari bursa ke depan:\n\n${rows}`
          : `Top 5 currencies by projected 30-trading-day ${wantStrong ? 'appreciation' : 'depreciation'} vs. USD:\n\n${rows}`,
        codes: top5.map((c) => c.code)
      };
    }

    // 7. Single currency query (or fallback to currently selected currency if user asks "ini gimana?" / "current")
    let target = matched[0] || null;
    if (!target && /(ini|sekarang|current|selected|active|dipilih|ringkas|summary|jelaskan|explain)/.test(q) && detail) {
      target = summary.currencies.find((c) => c.code === detail.code) || null;
    }

    if (target) {
      const dirId = target.fc_30d_delta_pct > 0.25 ? 'melemah bertahap' : target.fc_30d_delta_pct < -0.25 ? 'menguat bertahap' : 'relatif stabil';
      const dirEn = target.fc_30d_delta_pct > 0.25 ? 'gradually depreciate' : target.fc_30d_delta_pct < -0.25 ? 'gradually appreciate' : 'stay relatively flat';
      return {
        text: id
          ? `${target.code} — ${target.name} (${target.region})\n\n• Kurs spot (${m.history_end}): ${fmt(target.spot, target.digits)} per USD (1h: ${pct(target.chg_1d_pct)}, 1 bulan: ${pct(target.chg_30d_pct)})\n• Model aktif hari ini: ${target.model_label} (${target.transform})\n• Proyeksi 30 hari bursa (s.d. ${m.forecast_end}): diperkirakan ${dirId} menuju ${fmt(target.fc_30d_point, target.digits)} (${pct(target.fc_30d_delta_pct)})\n• Status SPC I-Chart: ${target.spc_status} (z-score terbaru: ${target.latest_z >= 0 ? '+' : ''}${target.latest_z}σ; total ${target.ooc_2s_count} kejutan ±2σ dan ${target.ooc_3s_count} batas aksi ±3σ dalam 6 bulan)\n• Uji OOS 14 hari: MAPE ${target.oos_mape_pct}% (${target.beats_rw ? 'mengungguli Random Walk+Drift' : 'mendekati Random Walk+Drift'}).`
          : `${target.code} — ${target.name} (${target.region})\n\n• Latest spot (${m.history_end}): ${fmt(target.spot, target.digits)} per USD (1d: ${pct(target.chg_1d_pct)}, 1m: ${pct(target.chg_30d_pct)})\n• Active model today: ${target.model_label} (${target.transform})\n• 30-trading-day forecast (to ${m.forecast_end}): projected to ${dirEn} toward ${fmt(target.fc_30d_point, target.digits)} (${pct(target.fc_30d_delta_pct)})\n• SPC I-Chart status: ${target.spc_status} (latest z-score: ${target.latest_z >= 0 ? '+' : ''}${target.latest_z}σ; ${target.ooc_2s_count} ±2σ shocks, ${target.ooc_3s_count} ±3σ breaches over 6 months)\n• 14-day OOS backtest: ${target.oos_mape_pct}% MAPE (${target.beats_rw ? 'beats Random Walk+Drift' : 'tracks near Random Walk+Drift'}).`,
        codes: [target.code]
      };
    }

    // 8. Global overview fallback
    return {
      text: id
        ? `Ringkasan Global FX Pulse (${m.history_end}):\n• ${m.total_currencies} mata uang dipantau (${m.active_models} model ARIMA–SPC aktif, ${m.pegged_currencies} pegged).\n• ${m.today_action_alerts + m.today_warn_alerts} sinyal anomali hari ini (${m.today_action_alerts} ±3σ, ${m.today_warn_alerts} ±2σ), dan ${m.recent_5d_alerts} mata uang masuk pantauan 5 hari.\n• ${m.white_noise_pass_pct}% lolos white noise; ${m.beats_rw_pct}% mengungguli Random Walk+Drift.\n\nCoba tanya spesifik seperti: "Rupiah gimana?", "Bandingkan EUR dan JPY", "Anomali hari ini", "Mata uang ASEAN", atau "Kenapa pakai residual I-Chart?"`
        : `Global FX Pulse overview (${m.history_end}):\n• ${m.total_currencies} currencies monitored (${m.active_models} active ARIMA–SPC models, ${m.pegged_currencies} pegged).\n• ${m.today_action_alerts + m.today_warn_alerts} OOC alerts today (${m.today_action_alerts} ±3σ, ${m.today_warn_alerts} ±2σ); ${m.recent_5d_alerts} on 5-day watch.\n• ${m.white_noise_pass_pct}% white-noise pass rate; ${m.beats_rw_pct}% beat Random Walk+Drift OOS.\n\nTry asking: "How is IDR doing?", "Compare EUR and JPY", "Today's OOC anomalies", "ASEAN currencies", or "Why use residual I-Chart?"`,
      codes: ['IDR', 'EUR', 'JPY']
    };
  }

  /* ---------- Ask Pipeline (Cloudflare Worker Gemini/Groq -> Local Fallback) ---------- */
  async function askBot(question) {
    const lang = getLang();
    const a = api();
    const sel = a && a.getSelectedDetail ? a.getSelectedDetail() : null;
    const selCode = sel ? sel.code : 'IDR';
    const cacheKey = `${lang}|${selCode}|${norm(question)}`;

    if (botState.replyCache.has(cacheKey)) {
      return botState.replyCache.get(cacheKey);
    }

    // Try Cloudflare Worker Serverless Proxy first (if configured)
    if (WORKER_URL) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15000);
        const res = await fetch(WORKER_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            question,
            lang,
            selected: selCode,
            context: buildGroundingContext(),
            history: botState.history.slice(-4)
          })
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          if (data && data.reply) {
            const summary = a ? a.getSummary() : null;
            const codes = summary ? extractCurrencies(question + ' ' + data.reply, summary).slice(0, 4).map((c) => c.code) : [];
            const out = { text: data.reply, provider: data.provider || 'gemini', codes };
            botState.replyCache.set(cacheKey, out);
            return out;
          }
        }
      } catch (err) {
        console.warn('[FX-Bot] Worker unreachable, falling back to local engine:', err.message);
      }
    }

    // Seamless client-side fallback
    const local = answerLocal(question);
    const out = { text: local.text, provider: 'local', codes: local.codes || [] };
    botState.replyCache.set(cacheKey, out);
    return out;
  }

  /* ---------- Mount Floating Pill & Dialog UI ---------- */
  function injectStyles() {
    const style = document.createElement('style');
    style.textContent = `
      #fx-bot-launcher {
        position: fixed; right: 18px; bottom: 18px; z-index: 60;
        display: inline-flex; align-items: center; gap: 10px;
        min-height: 48px; padding: 6px 16px 6px 8px; border-radius: 9999px;
        background: #14534B; color: #F5F6F2;
        border: 1.5px solid rgba(85, 186, 169, 0.45);
        box-shadow: 0 10px 28px rgba(10, 22, 20, 0.28);
        font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
        font-size: 13px; font-weight: 700; cursor: pointer;
        transition: transform 160ms ease, box-shadow 160ms ease, background-color 160ms ease;
      }
      #fx-bot-launcher:hover { transform: translateY(-2px); background: #10423B; box-shadow: 0 14px 32px rgba(10, 22, 20, 0.34); }
      html.dark #fx-bot-launcher { background: #55BAA9; color: #0A1614; border-color: rgba(245, 246, 242, 0.25); }
      html.dark #fx-bot-launcher:hover { background: #6BC9B9; }

      #fx-bot-dialog {
        position: fixed; right: 18px; bottom: 76px; z-index: 65;
        width: min(420px, calc(100vw - 24px));
        max-height: min(620px, calc(100vh - 104px));
        border-radius: 20px; overflow: hidden;
        display: flex; flex-direction: column;
        background: #F5F6F2; color: #0A1614;
        border: 1px solid rgba(20, 83, 75, 0.22);
        box-shadow: 0 22px 54px rgba(10, 22, 20, 0.24);
        transition: opacity 180ms ease, transform 180ms ease;
      }
      html.dark #fx-bot-dialog {
        background: #0F221F; color: #F5F6F2;
        border-color: rgba(85, 186, 169, 0.28);
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
      }
      #fx-bot-dialog.hidden { display: none; }

      .fx-msg-bot {
        background: #FFFFFF; border: 1px solid rgba(20, 83, 75, 0.14);
        border-radius: 14px 14px 14px 4px; padding: 10px 13px;
        font-size: 12.5px; line-height: 1.55; white-space: pre-wrap;
      }
      html.dark .fx-msg-bot {
        background: #16302B; border-color: rgba(85, 186, 169, 0.20);
      }
      .fx-msg-user {
        background: #14534B; color: #F5F6F2;
        border-radius: 14px 14px 4px 14px; padding: 9px 13px;
        font-size: 12.5px; line-height: 1.5; white-space: pre-wrap;
        margin-left: auto; max-width: 86%;
      }
      html.dark .fx-msg-user { background: #55BAA9; color: #0A1614; font-weight: 500; }
    `;
    document.head.appendChild(style);
  }

  function mountWidget() {
    injectStyles();

    const launcher = document.createElement('button');
    launcher.id = 'fx-bot-launcher';
    launcher.type = 'button';
    launcher.setAttribute('aria-haspopup', 'dialog');
    launcher.setAttribute('aria-expanded', 'false');
    launcher.innerHTML = `
      <span class="w-8 h-8 rounded-full bg-alabaster/15 dark:bg-pine-950/15 flex items-center justify-center shrink-0">
        <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          <path d="M8 10h8"></path><path d="M8 13h5"></path>
        </svg>
      </span>
      <span id="fx-bot-launcher-label">Tanya FX-Bot</span>
      <span class="w-2 h-2 rounded-full bg-ochre-300 dark:bg-pine-950"></span>
    `;

    const dialog = document.createElement('section');
    dialog.id = 'fx-bot-dialog';
    dialog.className = 'hidden';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', 'FX-Bot AI Assistant');
    dialog.innerHTML = `
      <!-- Header -->
      <div class="px-4 py-3 flex items-center justify-between gap-2 border-b border-pine/15 dark:border-verdigris/20 bg-white/90 dark:bg-pine-950/80">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="w-8 h-8 rounded-full bg-pine dark:bg-verdigris text-alabaster dark:text-pine-950 flex items-center justify-center font-mono-tabular font-bold text-xs shrink-0">FX</span>
          <div class="min-w-0">
            <div id="fx-bot-title" class="font-display font-bold text-xs sm:text-sm leading-tight truncate">FX-Bot, asisten data Global FX Pulse</div>
            <div class="font-mono-tabular text-[10px] text-pine-900/55 dark:text-mist/55">151 Currencies · ARIMA + SPC</div>
          </div>
        </div>
        <button id="fx-bot-close" type="button" aria-label="Close FX-Bot"
                class="w-7 h-7 rounded-lg flex items-center justify-center text-pine-900/65 dark:text-mist/65 hover:bg-mist dark:hover:bg-pine-800 cursor-pointer text-base font-bold">&times;</button>
      </div>

      <!-- Messages Stream -->
      <div id="fx-bot-messages" class="flex-1 overflow-y-auto thin-scroll p-3.5 space-y-3 min-h-[260px]"></div>

      <!-- Suggested Starter Chips -->
      <div id="fx-bot-chips" class="px-3.5 pb-2 flex flex-wrap gap-1.5"></div>

      <!-- Input Form -->
      <form id="fx-bot-form" class="p-3 pt-2 border-t border-pine/15 dark:border-verdigris/20 bg-white/85 dark:bg-pine-950/75 space-y-2">
        <div class="flex items-center gap-2">
          <input id="fx-bot-input" type="text" autocomplete="off"
                 class="flex-1 px-3 py-2 rounded-xl text-xs bg-alabaster dark:bg-pine-900 border border-pine/20 dark:border-verdigris/25 text-pine-950 dark:text-alabaster placeholder:text-pine-900/45 dark:placeholder:text-mist/45" />
          <button id="fx-bot-send" type="submit"
                  class="px-3.5 py-2 rounded-xl text-xs font-bold bg-pine hover:bg-pine-700 dark:bg-verdigris dark:hover:bg-alabaster text-alabaster dark:text-pine-950 transition cursor-pointer shrink-0">Kirim</button>
        </div>
        <div id="fx-bot-footer" class="font-mono-tabular text-[10px] text-pine-900/55 dark:text-mist/55"></div>
      </form>
    `;

    document.body.appendChild(launcher);
    document.body.appendChild(dialog);

    const msgBox = document.getElementById('fx-bot-messages');
    const chipsBox = document.getElementById('fx-bot-chips');
    const inputEl = document.getElementById('fx-bot-input');
    const sendBtn = document.getElementById('fx-bot-send');

    function updateFooter() {
      const c = UI_COPY[getLang()];
      const f = document.getElementById('fx-bot-footer');
      if (botState.lastProvider === 'gemini') f.textContent = c.footGemini;
      else if (botState.lastProvider === 'groq') f.textContent = c.footGroq;
      else f.textContent = c.footLocal;
    }

    function syncCopy() {
      const c = UI_COPY[getLang()];
      document.getElementById('fx-bot-launcher-label').textContent = c.launcher;
      document.getElementById('fx-bot-title').textContent = c.title;
      inputEl.placeholder = c.placeholder;
      sendBtn.textContent = c.send;
      updateFooter();

      // Update starter chips
      chipsBox.innerHTML = c.chips.map((q) => `
        <button type="button" data-chip="${q.replace(/"/g, '&quot;')}"
                class="px-2.5 py-1 rounded-full text-[11px] font-medium border border-pine/20 dark:border-verdigris/25 bg-white/90 dark:bg-pine-900 hover:border-ochre dark:hover:border-ochre-300 text-pine-950 dark:text-alabaster transition cursor-pointer">${q}</button>
      `).join('');

      // If no user messages yet, refresh welcome bubble language cleanly
      if (botState.history.length === 0) {
        msgBox.innerHTML = '';
        appendBotBubble(c.welcome, []);
      }
    }

    function appendUserBubble(text) {
      const wrap = document.createElement('div');
      wrap.className = 'flex flex-col items-end gap-1';
      wrap.innerHTML = `<span class="font-mono-tabular text-[10px] text-pine-900/50 dark:text-mist/50">${getLang() === 'id' ? 'Kamu' : 'You'}</span><div class="fx-msg-user"></div>`;
      wrap.querySelector('.fx-msg-user').textContent = text;
      msgBox.appendChild(wrap);
      msgBox.scrollTop = msgBox.scrollHeight;
    }

    function appendBotBubble(text, codes = []) {
      const wrap = document.createElement('div');
      wrap.className = 'flex flex-col items-start gap-1 max-w-[94%]';
      wrap.innerHTML = `<span class="font-mono-tabular text-[10px] text-pine dark:text-verdigris font-semibold">FX-Bot</span><div class="fx-msg-bot"></div>`;
      const body = wrap.querySelector('.fx-msg-bot');
      body.textContent = text;

      if (codes && codes.length) {
        const bar = document.createElement('div');
        bar.className = 'flex flex-wrap gap-1.5 pt-1';
        codes.forEach((cd) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'px-2 py-0.5 rounded-md text-[10px] font-mono-tabular font-bold bg-pine/10 dark:bg-verdigris/15 text-pine dark:text-verdigris border border-pine/20 dark:border-verdigris/25 hover:border-ochre cursor-pointer transition';
          b.textContent = `${getLang() === 'id' ? 'Lihat' : 'Inspect'} ${cd} →`;
          b.addEventListener('click', () => {
            const a = api();
            if (a && a.selectCurrency) a.selectCurrency(cd, true);
          });
          bar.appendChild(b);
        });
        wrap.appendChild(bar);
      }

      msgBox.appendChild(wrap);
      msgBox.scrollTop = msgBox.scrollHeight;
      return body;
    }

    async function handleSend(text) {
      const q = String(text || '').trim();
      if (!q || botState.thinking) return;
      botState.thinking = true;
      inputEl.value = '';
      appendUserBubble(q);
      botState.history.push({ role: 'user', text: q });

      const thinkingBubble = appendBotBubble(UI_COPY[getLang()].thinking, []);
      thinkingBubble.style.opacity = '0.7';

      const reply = await askBot(q);
      botState.lastProvider = reply.provider || 'local';
      updateFooter();

      // Replace thinking bubble cleanly with final grounded reply + jump buttons
      thinkingBubble.parentElement.remove();
      appendBotBubble(reply.text, reply.codes);
      botState.history.push({ role: 'assistant', text: reply.text });
      botState.thinking = false;
    }

    function toggleDialog(forceOpen) {
      botState.open = typeof forceOpen === 'boolean' ? forceOpen : !botState.open;
      dialog.classList.toggle('hidden', !botState.open);
      launcher.setAttribute('aria-expanded', String(botState.open));
      if (botState.open) setTimeout(() => inputEl.focus(), 60);
    }

    launcher.addEventListener('click', () => toggleDialog());
    document.getElementById('fx-bot-close').addEventListener('click', () => toggleDialog(false));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && botState.open) toggleDialog(false);
    });

    chipsBox.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-chip]');
      if (btn) handleSend(btn.dataset.chip);
    });

    document.getElementById('fx-bot-form').addEventListener('submit', (e) => {
      e.preventDefault();
      handleSend(inputEl.value);
    });

    // Expose language sync hook so clicking ID/EN in header updates FX-Bot live
    window.FX_BOT_SYNC_LANG = syncCopy;
    syncCopy();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountWidget);
  } else {
    mountWidget();
  }
})();
