# Out-of-Control Signal Detection in IDR/USD Exchange Rate Forecasting

**An Integrated ARIMA–Control Chart (SPC) Early-Warning Framework**

[![R](https://img.shields.io/badge/R-4.5%2B-14534B?style=flat-square&logo=r&logoColor=white)](https://www.r-project.org/)
[![Live Dashboard](https://img.shields.io/badge/Live%20Dashboard-150%20Currencies%20%C2%B7%205%20Models-14534B?style=flat-square&logo=githubpages&logoColor=F5F6F2)](https://muhamad-fadhli-alfarizi.github.io/idr-usd-arima-control-chart/)
[![Conference](https://img.shields.io/badge/Seminar%20Nasional%20Statistika%20XIV-2026-C2742A?style=flat-square)](http://prosiding.statistics.unpad.ac.id)
[![License: MIT](https://img.shields.io/badge/License-MIT-3B9C8D?style=flat-square)](./LICENSE)

> **Live Interactive Global Dashboard:** [muhamad-fadhli-alfarizi.github.io/idr-usd-arima-control-chart](https://muhamad-fadhli-alfarizi.github.io/idr-usd-arima-control-chart/)
> Automatically refits **5 competing econometric & forecasting models** (`ARIMA`, `ARIMA+GARCH(1,1)-t`, `ARIMA+GJR-GARCH(1,1)-t`, `ETS`, `Theta`) plus **3 SPC early-warning monitors** (`I-Chart`, `EWMA`, and Capizzi–Masarotto Huber `AEWMA`) across **150 sovereign currencies × 2 full years (524 trading days)** every day via GitHub Actions, projecting **30 trading days ahead** with interactive single/combined model selection, cross-rate base switching (`USD | EUR | IDR | JPY | GBP`), side-by-side comparison, and a live forecast audit log.

This repository implements and extends the statistical modeling pipeline from *"Deteksi Sinyal Out-of-Control pada Peramalan Nilai Tukar Melalui Pendekatan ARIMA-Control Chart"* (Seminar Nasional Statistika XIV, 2026 — Department of Statistics, Universitas Padjadjaran).

Rather than treating exchange-rate forecasting and statistical process control (SPC) in isolation, this project integrates **Box–Jenkins ARIMA forecasting** with an **Individual Control Chart (I-Chart) on white-noise residuals** (Alwan & Roberts, 1988; Montgomery & Mastrangelo, 1991) to build a statistically valid anomaly detection system for daily IDR/USD movements.

---

## Key Results at a Glance

| Dimension | Verified Result |
| :--- | :--- |
| **Dataset Scope** | 148 daily IDR/USD observations (`2026-01-01` – `2026-05-28`), range Rp 16,699.50 – Rp 17,834.75 |
| **Selected Model** | `ARIMA(0,1,3) with Drift` (`AIC = 1500.88`, `BIC = 1515.83`, significant drift `+Rp 7.70/day`, `p = 0.0033`) |
| **Residual Diagnostics** | **12/12 checks passed**: Normal (KS `p = 0.40`, Shapiro-Wilk `p = 0.13`, JB `p = 0.48`), White Noise (Box-Ljung `fitdf = 3`, `p > 0.56`), Homoscedastic (`e²` Box-Ljung `p > 0.12`) |
| **SPC Anomaly Detection** | **9 out-of-control early-warning signals** (`±2σ`: `LCL = -76.96`, `UCL = +77.20` IDR); **0 breaches** at Shewhart `±3σ` (`-115.50 / +115.74` IDR) |
| **Regime Asymmetry Finding** | All **5 signals in Jan–Mar** were sharp appreciation shocks (`-77` to `-102` IDR); all **4 signals in Apr–May** were sudden depreciation shocks (`+87` to `+102` IDR) |
| **Out-of-Sample Validation** | 1-step-ahead rolling origin (`30 days`): **MAPE = 0.20% (`RMSE = Rp 48.16`)**, outperforming Random Walk with Drift (`RMSE = Rp 51.20`, `-6.0%` error) and Naive RW (`RMSE = Rp 52.88`, `-8.9%` error) |

---

## 1. Problem & Methodological Motivation

Monitoring daily IDR/USD exchange rates carries two complementary modeling failure modes when standard tools are used alone:

1. **ARIMA alone forecasts expectations, not process stability.** It produces point forecasts and widening prediction bands, but cannot classify whether a sudden daily jump is routine *common-cause variation* or an external *special-cause shock* (e.g., policy surprises, global risk-off flows, geopolitical events).
2. **A naive Shewhart I-Chart on raw exchange rates is statistically invalid.** Control charts assume i.i.d. observations, whereas daily FX rates exhibit strong serial correlation and non-stationary drift—producing distorted limits and false alarms driven purely by trend.

Following **Alwan & Roberts (1988)**, fitting an ARIMA model that fully absorbs serial correlation and drift produces white-noise residuals $e_t \sim \text{i.i.d. } N(0, \sigma_e^2)$ that satisfy SPC assumptions.

![Naive I-Chart vs ARIMA Residual I-Chart](outputs/figures/02_naive_vs_residual_ichart.png)

---

## 2. Data & Stationarity Verification

The series contains **148 daily IDR/USD observations** from **January 1 to May 28, 2026** (zero missing values):
- **Mean:** Rp 17,044.01 | **Median:** Rp 16,940.29 | **Std. Dev.:** Rp 288.36 | **Skewness:** +1.18 (*right-skewed*, driven by sustained depreciation from mid-April through May)
- **Variance Stationarity:** `BoxCox.lambda(idr) = 1.0000` — variance is stable on the nominal scale; no log or power transformation is required.
- **Mean Stationarity:**
  - **Level ($Y_t$):** ADF `DF = 0.1044` (`p = 0.99`), KPSS `2.5032` (`p = 0.01`) → **Non-stationary**.
  - **First Difference ($\Delta Y_t$):** ADF `DF = -5.7259` (`p = 0.01`), KPSS `0.4014` (`p = 0.0766`) → **Stationary at $d = 1$**.

![IDR/USD Level vs First Difference](outputs/figures/01_series_and_stationarity.png)

---

## 3. Box–Jenkins Model Selection & Residual Diagnostics

Ten candidate ARIMA structures with $d = 1$ were benchmarked by AIC, AICc, and BIC. Both full-sample and training-only `auto.arima(..., d = 1)` independently converged on **`ARIMA(0,1,3) with Drift`**:

| Rank | Model | AIC | AICc | BIC | In-Sample RMSE | In-Sample MAE | In-Sample MAPE |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **1** | **ARIMA(0,1,3) with Drift** | **1500.88** | **1501.31** | **1515.83** | **38.41** | **28.99** | **0.1698%** |
| 2 | ARIMA(2,1,1) | 1505.88 | 1506.16 | 1517.84 | 39.34 | 29.79 | 0.1743% |
| 3 | ARIMA(2,1,2) | 1506.83 | 1507.25 | 1521.78 | 39.20 | 29.95 | 0.1753% |
| 4 | ARIMA(1,1,2) | 1507.75 | 1508.03 | 1519.71 | 39.59 | 29.96 | 0.1754% |
| 5 | ARIMA(0,1,2) | 1508.03 | 1508.19 | 1517.00 | 39.91 | 30.34 | 0.1776% |

### Parameter Estimates

$$\Delta Y_t = 7.7020 + \varepsilon_t + 0.0149\,\varepsilon_{t-1} - 0.3282\,\varepsilon_{t-2} + 0.1373\,\varepsilon_{t-3}$$

| Parameter | Estimate | Std. Error | $z$-value | $p$-value | Interpretation |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `drift` ($c$) | **+7.7020** | 2.6233 | 2.9360 | **0.0033** | Statistically significant baseline depreciation of ~Rp 7.70/day |
| `ma2` ($\theta_2$) | **-0.3282** | 0.0796 | -4.1239 | **3.73e-05** | Significant 2-day counter-correction to prior market shocks |
| `ma1` ($\theta_1$) | +0.0149 | 0.0816 | 0.1825 | 0.8552 | Retained by AIC to preserve global residual neutrality |
| `ma3` ($\theta_3$) | +0.1373 | 0.0910 | 1.5095 | 0.1312 | Retained by AIC to absorb 3-day shock decay |

### Residual Diagnostic Checks (Paper + Extended Rigor)

To guarantee that the residual stream meets SPC requirements, all three core assumptions were verified—extending the paper's KS and unadjusted Box–Ljung tests with **Shapiro–Wilk**, **Jarque–Bera**, and **degrees-of-freedom adjusted Box–Ljung (`fitdf = 3`)**:

| Assumption | Test | Statistic | df | $p$-value | Status |
| :--- | :--- | :---: | :---: | :---: | :---: |
| Normality | Kolmogorov–Smirnov (Paper) | 0.0734 | — | 0.4034 | Pass |
| Normality | Shapiro–Wilk (Extension) | 0.9857 | — | 0.1304 | Pass |
| Normality | Jarque–Bera (Extension) | 1.4809 | 2 | 0.4769 | Pass |
| White Noise | Box–Ljung Lag 6 (`fitdf = 3`) | 2.0357 | 3 | 0.5650 | Pass |
| White Noise | Box–Ljung Lag 12 (`fitdf = 3`) | 5.2654 | 9 | 0.8106 | Pass |
| White Noise | Box–Ljung Lag 24 (`fitdf = 3`) | 15.6103 | 21 | 0.7911 | Pass |
| Homoscedasticity | Box–Ljung on $e_t^2$ (Lag 6 / 12 / 24) | 2.98 / 17.66 / 29.14 | 6 / 12 / 24 | 0.81 / 0.13 / 0.21 | Pass (No ARCH) |

---

## 4. Residual Individual Control Chart (I-Chart) & Date-Mapped Anomalies

Because daily financial series react quickly to macroeconomic surprises, the study monitors ARIMA residuals with **dual thresholds**:
- **Early Warning Limits (`±2σ`, paper spec):** `LCL = -76.96` IDR | `CL = +0.12` IDR | `UCL = +77.20` IDR → **9 signals detected**
- **Shewhart Action Limits (`±3σ`, portfolio extension):** `LCL = -115.50` IDR | `UCL = +115.74` IDR (and `qcc` Moving-Range $\overline{MR}/d_2$: `-112.11 / +112.34` IDR) → **0 extreme breaches**

![ARIMA Residual I-Chart Dual Limits](outputs/figures/03_residual_ichart_dual_limits.png)

### Key Insight: Directional Regime Shift Across the 9 Out-of-Control Dates

Although 9 breaches out of 148 observations (6.1%) sits close to the theoretical $\pm 2\sigma$ false-alarm expectation (~4.55%, or 6.7 points), mapping each signal to its exact calendar date reveals a sharp **directional regime shift**:

| Obs # | Date | IDR/USD Rate | Daily $\Delta Y_t$ | ARIMA Residual | $z$-Score | Signal Direction |
| :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| 22 | `2026-01-22` | Rp 16,850.22 | -70.21 | **-93.82** | -2.44 | Appreciation Shock (−) |
| 54 | `2026-02-23` | Rp 16,816.45 | -83.11 | **-88.11** | -2.29 | Appreciation Shock (−) |
| 56 | `2026-02-25` | Rp 16,778.12 | -48.12 | **-84.86** | -2.21 | Appreciation Shock (−) |
| 69 | `2026-03-10` | Rp 16,838.39 | -94.22 | **-101.80** | -2.64 | Appreciation Shock (−) |
| 84 | `2026-03-25` | Rp 16,853.91 | -66.00 | **-76.98** | -2.00 | Appreciation Shock (−) |
| 119 | `2026-04-29` | Rp 17,374.69 | +116.51 | **+99.19** | +2.57 | Depreciation Shock (+) |
| 132 | `2026-05-12` | Rp 17,526.51 | +103.20 | **+99.24** | +2.57 | Depreciation Shock (+) |
| 138 | `2026-05-18` | Rp 17,690.36 | +116.53 | **+87.41** | +2.27 | Depreciation Shock (+) |
| 146 | `2026-05-26` | Rp 17,832.72 | +109.76 | **+101.77** | +2.64 | Depreciation Shock (+) |

Every early-warning breach in Q1 (`Jan 22 – Mar 25`) was a sudden Rupiah strengthening shock, whereas every breach from late April through May (`Apr 29 – May 26`) was a sudden depreciation spike exceeding +Rp 103–117 in a single day.

---

## 5. 30-Day Forecast & Out-of-Sample Backtest

### 30-Day Forward Projection (`2026-05-29` – `2026-06-27`)

Driven by the statistically significant daily drift (`+Rp 7.70/day`), `ARIMA(0,1,3) with Drift` projects continued gradual depreciation from **Rp 17,819** (May 28) across the **Rp 18,000 psychological threshold** toward **Rp 18,063** by Day 30 (`95% PI: Rp 17,714 – Rp 18,413`).

![30-Day IDR/USD Forecast](outputs/figures/04_forecast_30day.png)

### Portfolio Extension: Strict Out-of-Sample Holdout & Rolling Backtest

In-sample `MAPE = 0.17%` measures historical fit, not predictive generalization. To evaluate true out-of-sample performance without data leakage, the series was split chronologically into **Train (Days 1–118: Jan 1 – Apr 28)** and **Test (Days 119–148: Apr 29 – May 28, $h = 30$)**, benchmarked against Random Walk with Drift and Naive Random Walk:

| Evaluation Mode | Model | OOS RMSE (IDR) | OOS MAE (IDR) | OOS MAPE (%) |
| :--- | :--- | :---: | :---: | :---: |
| **1-Day-Ahead Rolling (30 steps)** | **ARIMA(0,1,3) with Drift** | **48.16** | **35.78** | **0.2041%** |
| 1-Day-Ahead Rolling (30 steps) | Random Walk with Drift | 51.20 | 39.99 | 0.2280% |
| 1-Day-Ahead Rolling (30 steps) | Naive Random Walk | 52.88 | 40.43 | 0.2305% |
| **30-Day Multi-Step Holdout** | Random Walk with Drift | **243.15** | **202.28** | **1.1462%** |
| 30-Day Multi-Step Holdout | ARIMA(0,1,3) with Drift (Train-fit) | 249.91 | 209.96 | 1.1899% |
| 30-Day Multi-Step Holdout | Naive Random Walk | 326.31 | 276.30 | 1.5661% |

![Out-of-Sample 30-Day Backtest](outputs/figures/05_oos_backtest.png)

**Honest Modeling Takeaway:**
- Under **daily 1-step-ahead monitoring** (how FX risk desks actually operate), `ARIMA(0,1,3) with Drift` reduces OOS RMSE by **6.0%** over Random Walk with Drift and **8.9%** over Naive Random Walk.
- Under **30-day unrefreshed multi-step forecasting**, error rises to ~`1.19%` MAPE precisely because **4 of the 9 positive depreciation shocks** landed inside the May holdout window—underscoring why pairing ARIMA with daily SPC residual monitoring is far safer than relying on static multi-week forecasts alone.

---

## 6. Global Daily Surveillance Dashboard Extension v2.0 (150 Currencies · 2 Years · 5 Models + AEWMA)

Beyond the core IDR/USD conference paper, this repository powers a **zero-server, auto-updating World Currency Monitor** hosted on GitHub Pages (`docs/`):

- **Daily Automation (`.github/workflows/daily-fx-update.yml`):** Runs automatically at `02:00 UTC` every day to pull the latest global exchange-rate snapshot via `fawazahmed0/currency-api` (jsDelivr CDN + Cloudflare fallback) across **~2 full years (`524` business days, Mon–Fri)** to eliminate weekend carry-forward distortion. An optional **XE.com Commercial Currency Data API adapter** is built into `scripts/fetch_global_fx.py` and activates automatically if `XE_ACCOUNT_ID` and `XE_API_KEY` secrets are configured.
- **Multi-Model Econometric & Adaptive SPC Engine (`R/02_global_fx_pipeline.R`):**
  - **5 Selectable & Combinable Forecasting Models:** Fits `ARIMA`, `ARIMA+GARCH(1,1) Student-t`, `ARIMA+GJR-GARCH(1,1) Student-t` (asymmetric leverage $\gamma_1$), `ETS` (Exponential Smoothing), and `Theta` for every active floating currency (`141` active + `9` pegged regimes). Evaluates every model on a strict zero-leakage **30-day out-of-sample holdout** (`1d` rolling & `30d` multi-horizon MAPE) and automatically marks the **★ Recommended (Lowest OOS MAPE)** model per currency—while letting users switch single models or combine 2+ models live in the browser with exact recalculated blend MAPE.
  - **Adaptive Volatility & Long-Memory Diagnostics:** Screens volatility persistence via Geweke–Porter-Hudak (`fdGPH`) on returns and $|r_t|$; upgrades ARCH-clustered series to Student-$t$ GARCH/GJR-GARCH so `85.1%` pass ARCH-LM diagnostics and `86.5%` beat Random Walk benchmarks out-of-sample (median `0.266%` 1d OOS MAPE, `0.95%` 30d OOS MAPE).
  - **4-Mode SPC Surveillance (`I-Chart`, `EWMA`, `AEWMA`, `Volatility %`):** Monitors dynamically standardized innovations $z_t = \varepsilon_t / \hat{\sigma}_t$ with Shewhart `±2σ` / `±3σ` limits, fixed-weight `EWMA` ($\lambda = 0.20$), and **Capizzi & Masarotto (2003) Huber-score Adaptive EWMA (`AEWMA`)** ($\lambda_{\min} = 0.15, k = 2.0, h = 0.85$) to catch both slow persistent drifts and sudden regime jumps.
  - **Live Forecast Audit Log (`data/forecast_audit_log.json` → `docs/data/audit_log.json`):** Records daily 5-day and 30-day forecast snapshots for major global currencies and automatically grades forecast accuracy as target dates arrive.
- **Calm Editorial Interactive UI (`docs/`):** Modular vanilla ES-module architecture (`css/tokens.css`, `css/components.css`, `js/data.js`, `js/globe.js`, `js/charts.js`, `js/ui.js`, `js/app.js`) with a lazy-loaded **Three.js 3D Globe** (with live Base + Selected country labels and 2D SVG fallback), custom high-DPI Canvas financial charts (zero heavy charting bundles), **Cross-Rate Base Switcher** (`USD | EUR | IDR | JPY | GBP`), **Side-by-Side Currency Comparison (`Base = 100`)**, instant `/` search, and Light/Dark portfolio-harmonized themes.

---

## 7. Repository Structure & Reproducibility

```text
idr-usd-arima-control-chart/
├── .github/workflows/
│   └── daily-fx-update.yml                 # Daily 02:00 UTC cron: fetch -> R refit -> commit -> Pages
├── scripts/
│   └── fetch_global_fx.py                  # Daily global FX ingestion (151 ISO fiat + optional XE API)
├── data/
│   ├── idr-usd.csv                         # Paper dataset: 148 daily IDR/USD obs (Jan 1 – May 28, 2026)
│   ├── global_fx_history.csv               # Rolling 2-year (524 business-day) global currency history
│   ├── forecast_audit_log.json             # Persistent daily forecast verification ledger
│   └── currency_meta.json                  # ISO-4217 names, regions, & ingestion metadata
├── R/
│   ├── 01_arima_control_chart.R            # Paper reproduction + IDR/USD extensions & 300-DPI figures
│   └── 02_global_fx_pipeline.R             # 150-currency 5-model + GJR-GARCH + AEWMA engine -> JSON
├── docs/                                   # GitHub Pages root (Live Dashboard)
│   ├── index.html                          # Modular World Currency Monitor App Shell
│   ├── css/                                # tokens.css & components.css (Light/Dark design tokens)
│   ├── js/                                 # data.js, globe.js (Three.js), charts.js, ui.js, app.js
│   └── data/
│       ├── summary.json                    # Global KPIs, model-win counts & 150-currency watchlist
│       ├── audit_log.json                  # Live forecast audit ledger served to dashboard
│       └── currencies/<CODE>.json          # Per-currency 2y series, 5 models, AEWMA/EWMA & diagnostics
├── outputs/
│   ├── figures/                            # 5 publication-grade 300-DPI PNG charts (paper study)
│   └── tables/                             # 7 reproducible CSV tables (paper study)
├── LICENSE
└── README.md
```

### How to Reproduce

1. Ensure **R (≥ 4.2)** and **Python 3.10+** are installed, with the following CRAN packages:
   ```r
   install.packages(c("forecast", "tseries", "lmtest", "rugarch", "fracdiff", "ggplot2", "scales", "qcc", "jsonlite"))
   ```
2. Reproduce the **IDR/USD paper study & 300-DPI figures**:
   ```bash
   git clone https://github.com/Muhamad-Fadhli-Alfarizi/idr-usd-arima-control-chart.git
   cd idr-usd-arima-control-chart
   Rscript R/01_arima_control_chart.R
   ```
3. Refresh the **150-currency global dashboard data** locally and preview:
   ```bash
   python scripts/fetch_global_fx.py
   Rscript R/02_global_fx_pipeline.R
   python -m http.server 8000 --directory docs
   ```

---

## Citation

> Alfarizi, M. F., & Fadani, R. I. (2026). *Deteksi Sinyal Out-of-Control pada Peramalan Nilai Tukar Melalui Pendekatan ARIMA-Control Chart*. Seminar Nasional Statistika XIV (2026), Departemen Statistika FMIPA Universitas Padjadjaran.

---

## Author

**Muhamad Fadhli Alfarizi** — Statistics Undergraduate, Universitas Padjadjaran
[Portfolio](https://muhamad-fadhli-alfarizi.github.io) · [GitHub](https://github.com/Muhamad-Fadhli-Alfarizi) · [LinkedIn](https://www.linkedin.com/in/fadhlialfarizi)
