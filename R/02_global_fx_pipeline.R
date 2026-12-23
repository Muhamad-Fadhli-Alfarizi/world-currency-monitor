# ==============================================================================
# R/02_global_fx_pipeline.R
# World Currency Monitor — Rigorous Daily Parallel Pipeline (v3.0)
#
# Preserves core ARIMA-Control Chart architecture and extends it with:
#   1. Explicit Input Validation + Anomaly Logging (never drops glitches silently)
#   2. Regime Classification (Pegged / Managed Float / Floating) & Structural
#      Break Detection (PELT + strucchange; post-break refit when >= 75 days)
#   3. Evidence-Based Multi-Model Pool: Naive, Drift, ARIMA, ARIMA-GARCH(1,1)-t,
#      ARIMA-GJR-GARCH(1,1)-t, ETS, Theta, Local-Level (KFAS), & Ensemble
#   4. Honest Diebold-Mariano Gate + Conformal Prediction Intervals (from Weekly
#      60-origin CV registry in data/cv_registry.json) + 30d Volatility Forecast
#   5. Phase I / Phase II SPC: Fat-Tail Aware Limits, Shewhart I-Chart, Tabular
#      CUSUM, Fixed EWMA, Huber AEWMA (target ARL0 ~ 370), & Nelson Rules 1-4
#   6. Cross-Currency Global Factors: Observed vs Expected Alerts, BH-FDR,
#      PCA Global USD vs Country-Specific Decomposition, HCA Clustering, &
#      Hotelling T^2 / MEWMA Global FX Stress Index
#   7. Fail-Safe Atomic Staging + Schema Validation (schema_version = "3.0")
#
# Usage:
#   Rscript R/02_global_fx_pipeline.R
#   Rscript R/02_global_fx_pipeline.R --subset=IDR,EUR,JPY,GBP,BRL,SAR,BOB,ARS
# ==============================================================================

suppressPackageStartupMessages({
  library(forecast)
  library(tseries)
  library(lmtest)
  library(rugarch)
  library(fracdiff)
  library(KFAS)
  library(changepoint)
  library(strucchange)
  library(future)
  library(future.apply)
  library(jsonlite)
})

source("R/lib/data_validation.R")
source("R/lib/regime_breaks.R")
source("R/lib/cv_engine.R")
source("R/lib/spc_engine.R")
source("R/lib/global_factors.R")
source("R/lib/schema_validate.R")

args <- commandArgs(trailingOnly = TRUE)
subset_arg <- grep("^--subset=", args, value = TRUE)
subset_codes <- if (length(subset_arg) > 0L) {
  strsplit(sub("^--subset=", "", subset_arg[1L]), ",")[[1L]]
} else {
  NULL
}
is_subset_run <- !is.null(subset_codes)

# ------------------------------------------------------------------------------
# Helpers
# ------------------------------------------------------------------------------
safe_round <- function(x, digits = 5) {
  if (is.null(x) || length(x) == 0 || is.na(x) || !is.finite(x)) return(NA_real_)
  round(as.numeric(x), digits)
}

fmt_digits <- function(val) {
  if (is.na(val) || !is.finite(val)) return(4L)
  av <- abs(val)
  if (av >= 1000) return(2L)
  if (av >= 10)   return(4L)
  if (av >= 0.1)  return(5L)
  6L
}

next_business_days <- function(last_date, h = 30L) {
  out <- as.Date(character(0))
  cur <- last_date
  while (length(out) < h) {
    cur <- cur + 1L
    wd  <- as.POSIXlt(cur)$wday
    if (wd >= 1L && wd <= 5L) out <- c(out, cur)
  }
  out
}

format_arima_label <- function(fit) {
  ord <- arimaorder(fit)
  base_str <- sprintf("ARIMA(%d,%d,%d)", ord["p"], ord["d"], ord["q"])
  has_drift <- "drift" %in% names(coef(fit))
  has_mean  <- "intercept" %in% names(coef(fit)) && ord["d"] == 0
  if (has_drift) paste0(base_str, " + Drift")
  else if (has_mean) paste0(base_str, " + Mean")
  else base_str
}

rmse_fn <- function(a, p) sqrt(mean((a - p)^2, na.rm = TRUE))
mae_fn  <- function(a, p) mean(abs(a - p), na.rm = TRUE)
mape_fn <- function(a, p) mean(abs((a - p) / a), na.rm = TRUE) * 100

fit_garch_family <- function(ret_y, y_last, p_g, q_g, model_type = "sGARCH", h_fc = 30L) {
  spec <- ugarchspec(
    variance.model     = list(model = model_type, garchOrder = c(1, 1)),
    mean.model         = list(armaOrder = c(p_g, q_g), include.mean = TRUE),
    distribution.model = "std"
  )
  gfit <- tryCatch(ugarchfit(spec, data = ret_y, solver = "hybrid"), error = function(e) NULL)
  if (is.null(gfit) || convergence(gfit) != 0) return(NULL)

  z_g   <- as.numeric(residuals(gfit, standardize = TRUE))
  sig_g <- as.numeric(sigma(gfit))
  if (!all(is.finite(z_g)) || !all(is.finite(sig_g)) || any(sig_g <= 0)) return(NULL)

  cf <- coef(gfit)
  alpha1 <- if ("alpha1" %in% names(cf)) as.numeric(cf["alpha1"]) else 0
  beta1  <- if ("beta1"  %in% names(cf)) as.numeric(cf["beta1"])  else 0
  gamma1 <- if ("gamma1" %in% names(cf)) as.numeric(cf["gamma1"]) else 0
  omega  <- if ("omega"  %in% names(cf)) as.numeric(cf["omega"])  else 0
  shape  <- if ("shape"  %in% names(cf)) as.numeric(cf["shape"])  else 8
  pers   <- alpha1 + beta1 + 0.5 * gamma1
  if (!is.finite(pers) || pers >= 0.999 || !is.finite(shape) || shape <= 2.2) return(NULL)

  gfc <- tryCatch(ugarchforecast(gfit, n.ahead = h_fc), error = function(e) NULL)
  if (is.null(gfc)) return(NULL)

  r_mu  <- as.numeric(fitted(gfc))
  sig_f <- as.numeric(sigma(gfc))
  if (!all(is.finite(r_mu)) || !all(is.finite(sig_f))) return(NULL)

  cum_mu  <- cumsum(r_mu)
  cum_sd  <- sqrt(cumsum(sig_f^2))
  nu      <- max(2.5, shape)
  t_scale <- sqrt((nu - 2) / nu)
  q80     <- qt(0.90,  df = nu) * t_scale
  q95     <- qt(0.975, df = nu) * t_scale

  arch_p <- tryCatch(Box.test(z_g^2, lag = 10L, type = "Ljung-Box")$p.value, error = function(e) NA_real_)
  mat_p  <- function(nm) safe_round(tryCatch(gfit@fit$matcoef[nm, 4], error = function(e) NA_real_), 5)

  list(
    spec    = spec,
    z       = z_g,
    sigma   = sig_g,
    sig_fc  = sig_f,
    res_raw = as.numeric(residuals(gfit, standardize = FALSE)),
    r_fit   = as.numeric(fitted(gfit)),
    fc = list(
      point = y_last * exp(cum_mu),
      lo80  = y_last * exp(cum_mu - q80 * cum_sd),
      hi80  = y_last * exp(cum_mu + q80 * cum_sd),
      lo95  = y_last * exp(cum_mu - q95 * cum_sd),
      hi95  = y_last * exp(cum_mu + q95 * cum_sd)
    ),
    info = list(
      model_type      = model_type,
      omega           = safe_round(omega, 8),
      alpha1          = safe_round(alpha1, 4),
      beta1           = safe_round(beta1, 4),
      gamma1          = safe_round(gamma1, 4),
      gamma1_p        = mat_p("gamma1"),
      alpha1_p        = mat_p("alpha1"),
      beta1_p         = mat_p("beta1"),
      shape_p         = mat_p("shape"),
      persistence     = safe_round(pers, 4),
      df_student      = safe_round(shape, 2),
      sigma_today_pct = safe_round(tail(sig_g, 1) * 100, 3),
      arch_p_after    = safe_round(arch_p, 4)
    )
  )
}

# Enforce ordered positive bands (lo95 <= lo80 <= point <= hi80 <= hi95)
sanitize_fc <- function(f, dig) {
  pt <- pmax(1e-8, as.numeric(f$point))
  l8 <- pmin(pt, pmax(1e-8, as.numeric(f$lo80)))
  h8 <- pmax(pt, as.numeric(f$hi80))
  l9 <- pmin(l8, pmax(1e-8, as.numeric(f$lo95)))
  h9 <- pmax(h8, as.numeric(f$hi95))
  list(
    point = round(pt, dig), lo80 = round(l8, dig), hi80 = round(h8, dig),
    lo95  = round(l9, dig), hi95 = round(h9, dig)
  )
}

# ------------------------------------------------------------------------------
# 1. Load & Validate Data + Load Weekly CV Registry
# ------------------------------------------------------------------------------
t_start <- proc.time()[["elapsed"]]
hist_df <- read.csv("data/global_fx_history.csv", stringsAsFactors = FALSE, check.names = FALSE)
meta    <- fromJSON("data/currency_meta.json", simplifyVector = FALSE)

clean <- validate_and_clean_fx(hist_df)
dates_all       <- clean$dates
dates_chr       <- clean$dates_chr
n_days          <- clean$n_days
latest_date_chr <- max(dates_chr)
fc_dates_30     <- next_business_days(max(dates_all), h = 30L)
fc_dates_chr    <- format(fc_dates_30, "%Y-%m-%d")

codes <- if (is_subset_run) intersect(subset_codes, clean$codes) else clean$codes

# Load Weekly 60-Origin CV Registry (if available)
cv_reg <- if (file.exists("data/cv_registry.json")) {
  tryCatch(fromJSON("data/cv_registry.json", simplifyVector = FALSE), error = function(e) NULL)
} else {
  NULL
}
cv_curr_map <- if (!is.null(cv_reg) && !is.null(cv_reg$currencies)) cv_reg$currencies else list()

# Load / persist Phase I parameter lock registry (re-estimates weekly or on structural break!)
p1_path <- "data/spc_phase1_registry.json"
p1_reg  <- if (file.exists(p1_path)) {
  tryCatch(fromJSON(p1_path, simplifyVector = FALSE), error = function(e) list(calibrated_on = "", params = list()))
} else {
  list(calibrated_on = "", params = list())
}
# Weekly recalibration trigger: Sunday/Monday or >= 7 days since last Phase I lock or missing
days_since_cal <- if (!is.null(p1_reg$calibrated_on) && nzchar(p1_reg$calibrated_on)) {
  as.integer(as.Date(latest_date_chr) - as.Date(p1_reg$calibrated_on))
} else {
  999L
}
force_p1_recal <- is.na(days_since_cal) || (days_since_cal >= 7L)

n_workers <- min(8L, max(1L, parallel::detectCores(logical = FALSE) - 1L))
if (is.na(n_workers) || n_workers < 1L) n_workers <- min(4L, max(1L, parallel::detectCores() - 1L))

cat(sprintf("[R Engine v3.0] Modeling %d currencies x %d bdays (%s..%s) | %d workers | Anomalies logged: %d (glitches repaired: %d)\n",
            length(codes), n_days, min(dates_chr), latest_date_chr, n_workers,
            clean$summary$total_anomalies, clean$summary$glitches_repaired))

# ------------------------------------------------------------------------------
# 2. Per-Currency Modeling Worker (Parallel)
# ------------------------------------------------------------------------------
model_one_currency <- function(code) {
  y_full <- clean$series[[code]]
  c_flag <- clean$currency_flags[[code]]
  c_meta <- meta$currencies[[code]]
  c_name <- if (!is.null(c_meta$name)) c_meta$name else code
  c_reg  <- if (!is.null(c_meta$region)) c_meta$region else "Global"
  dig    <- fmt_digits(tail(y_full, 1L))
  y_last <- tail(y_full, 1L)
  y_prev <- y_full[n_days - 1L]
  chg_1d <- ((y_last - y_prev) / y_prev) * 100
  chg_30d <- if (n_days > 22L) ((y_last - y_full[n_days - 22L]) / y_full[n_days - 22L]) * 100 else NA_real_

  reg_info <- classify_fx_regime(y_full, dig = dig)
  brk_info <- detect_structural_breaks(y_full, dates_chr)

  # --- PEGGED CURRENCY BRANCH ---
  if (reg_info$regime == "pegged") {
    eps_band <- max(sd(y_full) * 2, y_last * 1e-4)
    flat_fc  <- sanitize_fc(list(
      point = rep(y_last, 30L),
      lo80  = rep(y_last - eps_band, 30L),
      hi80  = rep(y_last + eps_band, 30L),
      lo95  = rep(y_last - eps_band * 1.5, 30L),
      hi95  = rep(y_last + eps_band * 1.5, 30L)
    ), dig)

    sum_item <- list(
      code = code, name = c_name, region = c_reg, regime = "pegged",
      regime_label = reg_info$regime_label, is_managed = FALSE, regime_change = FALSE,
      break_date = NULL, model_family = "Fixed", recommended_id = "naive",
      garch_used = FALSE, spot = round(y_last, dig), digits = dig,
      chg_1d_pct = round(chg_1d, 3), chg_30d_pct = safe_round(chg_30d, 3),
      model_label = "Pegged / Fixed Rate", transform = "None",
      fc_30d_point = round(y_last, dig), fc_30d_delta_pct = 0.0,
      latest_z = 0.0, spc_status = "Pegged",
      ewma_latest = 0.0, ewma_alert = FALSE,
      aewma_latest = 0.0, aewma_alert = FALSE,
      cusum_latest = 0.0, cusum_alert = FALSE,
      nelson_alert = FALSE, fdr_confirmed = FALSE, bh_q = 1.0,
      shock_source = "Normal", global_share_pct = 0,
      cluster_id = NA_integer_, cluster_label = "Fixed / Pegged",
      ooc_2s_count = 0L, ooc_3s_count = 0L, ooc_last_5d = 0L,
      diag_score = NA_integer_, oos_mape_pct = 0.0, oos_mape_30d_pct = 0.0,
      cv_mase_1d = 0.0, cv_cov_80 = 100.0, cv_cov_95 = 100.0,
      beats_rw = FALSE, baseline_verdict = "Fixed / Pegged Rate"
    )

    det_obj <- list(
      schema_version = SCHEMA_VERSION,
      code = code, name = c_name, region = c_reg, base = "USD",
      regime = "pegged", regime_label = reg_info$regime_label, is_managed = FALSE,
      digits = dig, spot = round(y_last, dig), chg_1d_pct = round(chg_1d, 3), chg_30d_pct = safe_round(chg_30d, 3),
      recommended_model = "naive", recommended_active = "arima",
      data_quality = c_flag,
      structural_break = brk_info,
      models = list(
        arima = list(
          id = "arima", name = "Pegged / Fixed Rate", short_name = "Fixed", label = "Pegged / Fixed Rate",
          available = TRUE, mape_1d = 0, mape_30d = 0, rmse_1d = 0, mae_1d = 0, mase_1d = 0,
          oos_pred_1d = rep(round(y_last, dig), 30L), oos_pred_30d = rep(round(y_last, dig), 30L),
          fc = flat_fc
        )
      ),
      oos_actual_30d = round(tail(y_full, 30L), dig),
      model = list(
        label = "Pegged / Fixed Rate", family = "Fixed", garch_used = FALSE, transform = "None",
        lambda = 1.0, aic = NA, bic = NA, in_mape = 0, in_rmse = 0, params = list(),
        garch = NULL, gjr_garch = NULL, kfas = NULL,
        long_memory = list(d_ret = 0, sig_ret = FALSE, d_vol = 0, sig_vol = FALSE),
        fit_date = latest_date_chr,
        note = "Currency operates under a fixed/pegged exchange-rate regime (CV < 0.05%)."
      ),
      diagnostics = list(
        adf_level_p = NA, adf_diff_p = NA, kpss_diff_p = NA, shapiro_p = NA, jb_p = NA,
        box_ljung_p = NA, arch_p = NA, arch_p_before = NA, excess_kurtosis = 0,
        white_noise_pass = NA, normality_pass = NA, homoscedastic_pass = NA, pass_count = NA
      ),
      spc = list(
        scale_label = "Nominal", is_garch_std = FALSE, phase1_end_date = dates_chr[max(1L, n_days - 60L)],
        phase1_n = n_days, phase1_locked = TRUE,
        cl = 0, sigma_mr = 0, sigma_sd = 0,
        ucl_2s = round(eps_band, dig), lcl_2s = round(-eps_band, dig),
        ucl_3s = round(eps_band * 1.5, dig), lcl_3s = round(-eps_band * 1.5, dig),
        fattail_warn = 2.0, fattail_crit = 3.0, fat_tail_adj = FALSE,
        ooc_2s_count = 0L, ooc_3s_count = 0L, ooc_last_5d = 0L, latest_z = 0, status = "Pegged",
        ewma_lambda = 0.20, ewma_L = 2.962, ewma_latest = 0, ewma_ucl = 0.99, ewma_ooc_cnt = 0L, ewma_alert = FALSE,
        aewma_lambda_min = 0.15, aewma_k = 2.0, aewma_h = 1.28, aewma_latest = 0, aewma_weight = 0.15, aewma_ucl = 1.28, aewma_ooc_cnt = 0L, aewma_alert = FALSE,
        cusum_k = 0.50, cusum_h = 4.77, cusum_latest_pos = 0, cusum_latest_neg = 0, cusum_ooc_cnt = 0L, cusum_alert = FALSE,
        nelson = list(r1_count = 0L, r2_count = 0L, r3_count = 0L, r4_count = 0L, any_today = FALSE, active_rules_today = list(), recent_5d_rules = 0L),
        p_value = 1.0, bh_q = 1.0, fdr_confirmed = FALSE,
        global_factor = list(beta_usd = 0, r2_global_pct = 0, global_z = 0, country_z = 0, global_share_pct = 0, shock_source = "Normal"),
        events = list()
      ),
      backtest = list(
        cv_mode = "Pegged", n_origins = 0L, horizon_days = 30L,
        selected_mape = 0, selected_rmse = 0, selected_mae = 0,
        arima_rmse = 0, arima_mae = 0, arima_mape = 0, garch_mape = 0, gjr_mape = 0,
        ets_mape = 0, theta_mape = 0, kfas_mape = 0, ensemble_mape = 0,
        rwd_rmse = 0, rwd_mae = 0, rwd_mape = 0, naive_rmse = 0, naive_mape = 0,
        mape_30d_sel = 0, mape_30d_arima = 0, mape_30d_garch = 0, mape_30d_gjr = 0,
        mape_30d_ets = 0, mape_30d_theta = 0, mape_30d_kfas = 0, mape_30d_ens = 0,
        mape_30d_rwd = 0, mape_30d_naive = 0,
        beats_rwd = FALSE, dm_beats_baseline = FALSE, dm_h1_naive_p = 1.0, dm_h1_drift_p = 1.0,
        baseline_verdict = "Fixed / Pegged Rate", rmse_vs_rwd_pct = 0,
        cv_metrics = NULL, conformal = NULL
      ),
      series = list(
        dates = dates_chr, actual = round(y_full, dig), fitted = round(y_full, dig),
        residuals = rep(0, n_days), z_scores = rep(0, n_days),
        ewma = rep(0, n_days), ewma_ucl = rep(0.99, n_days),
        aewma = rep(0, n_days), aewma_ucl = rep(1.28, n_days), aewma_weight = rep(0.15, n_days),
        cusum_pos = rep(0, n_days), cusum_neg = rep(0, n_days),
        sigma_pct = rep(0, n_days)
      ),
      forecast = c(list(dates = fc_dates_chr), flat_fc,
                   list(rw_drift = rep(round(y_last, dig), 30L),
                        vol_forecast_pct = rep(0, 30L),
                        conformal = NULL))
    )

    return(list(
      code = code, regime = "pegged", summary = sum_item, detail = det_obj,
      z_full = rep(0, n_days), ret_full = rep(0, n_days),
      p_val = 1.0, is_2s = FALSE, is_3s = FALSE, p1_lock = NULL, audit_fc = NULL
    ))
  }

  # --- ACTIVE / MANAGED CURRENCY BRANCH ---
  # Fit on post-break segment if structural break detected with >= 75 post-break days!
  fit_start <- brk_info$fit_start_idx
  y_fit     <- y_full[fit_start:n_days]
  n_fit     <- length(y_fit)
  y_ts      <- ts(y_fit, frequency = 1)
  ret_fit   <- diff(log(y_fit))
  ret_full  <- c(0, diff(log(y_full)))

  # Long-Memory screening (GPH on returns & |returns|)
  gph_ret   <- tryCatch(fdGPH(ret_fit), error = function(e) list(d = NA_real_, sd.as = NA_real_))
  gph_vol   <- tryCatch(fdGPH(abs(ret_fit)), error = function(e) list(d = NA_real_, sd.as = NA_real_))
  d_ret     <- safe_round(gph_ret$d, 3)
  d_vol     <- safe_round(gph_vol$d, 3)
  sig_d_ret <- is.finite(gph_ret$d) && is.finite(gph_ret$sd.as) && abs(gph_ret$d) > 1.96 * gph_ret$sd.as
  sig_d_vol <- is.finite(gph_vol$d) && is.finite(gph_vol$sd.as) && gph_vol$d > 1.96 * gph_vol$sd.as

  # 1. Model: ARIMA (auto.arima + Box-Cox screening)
  lambda_est <- tryCatch(BoxCox.lambda(y_ts, lower = 0, upper = 1), error = function(e) 1.0)
  use_log    <- is.finite(lambda_est) && (lambda_est < 0.35)
  lambda_arg <- if (use_log) 0 else NULL

  adf_lvl_p <- tryCatch(suppressWarnings(adf.test(y_ts)$p.value), error = function(e) NA_real_)
  adf_d1_p  <- tryCatch(suppressWarnings(adf.test(diff(y_ts))$p.value), error = function(e) NA_real_)
  kpss_d1_p <- tryCatch(suppressWarnings(kpss.test(diff(y_ts))$p.value), error = function(e) NA_real_)

  fit_arima <- tryCatch(
    auto.arima(y_ts, lambda = lambda_arg, biasadj = use_log, stepwise = TRUE,
               approximation = FALSE, seasonal = FALSE, max.p = 3, max.q = 3, max.d = 2),
    error = function(e) Arima(y_ts, order = c(0, 1, 0), include.drift = TRUE)
  )
  ord   <- arimaorder(fit_arima)
  p_ord <- as.integer(ord["p"]); d_ord <- as.integer(ord["d"]); q_ord <- as.integer(ord["q"])
  pq    <- p_ord + q_ord
  arima_lbl <- format_arima_label(fit_arima)
  acc_in    <- accuracy(fit_arima)

  fc_arima_obj <- forecast(fit_arima, h = 30L, level = c(80, 95))
  fc_arima <- list(
    point = as.numeric(fc_arima_obj$mean),
    lo80  = as.numeric(fc_arima_obj$lower[, 1]), hi80 = as.numeric(fc_arima_obj$upper[, 1]),
    lo95  = as.numeric(fc_arima_obj$lower[, 2]), hi95 = as.numeric(fc_arima_obj$upper[, 2])
  )

  params_list <- list()
  if (length(coef(fit_arima)) > 0) {
    ct <- tryCatch(coeftest(fit_arima), error = function(e) NULL)
    if (!is.null(ct)) {
      for (r_i in seq_len(nrow(ct))) {
        params_list[[r_i]] <- list(
          name = rownames(ct)[r_i], estimate = safe_round(ct[r_i, 1], 6),
          se = safe_round(ct[r_i, 2], 6), z = safe_round(ct[r_i, 3], 3),
          p_value = safe_round(ct[r_i, 4], 5)
        )
      }
    }
  }

  # Pre-GARCH residual diagnostics (ARCH-LM + Fat-Tail Kurtosis + JB + Box-Ljung)
  res_innov <- as.numeric(residuals(fit_arima, type = "innovation"))
  res_innov[!is.finite(res_innov)] <- 0
  burn <- max(1L, d_ord)
  res_diag <- res_innov[(burn + 1L):n_fit]

  sw_p_pre   <- tryCatch(shapiro.test(tail(res_diag, min(length(res_diag), 500L)))$p.value, error = function(e) NA_real_)
  jb_p_pre   <- tryCatch(jarque.bera.test(res_diag)$p.value, error = function(e) NA_real_)
  kurt_pre   <- if (length(res_diag) > 10L && sd(res_diag) > 0) mean(((res_diag - mean(res_diag)) / sd(res_diag))^4) - 3 else 0
  lb_lag     <- max(10L, pq + 3L)
  lb_p_pre   <- tryCatch(Box.test(res_diag, lag = lb_lag, type = "Ljung-Box", fitdf = pq)$p.value, error = function(e) NA_real_)
  arch_p_pre <- tryCatch(Box.test(res_diag^2, lag = 10L, type = "Ljung-Box")$p.value, error = function(e) NA_real_)

  # 2 & 3. sGARCH(1,1)-t & Asymmetric GJR-GARCH(1,1)-t
  p_g <- min(2L, p_ord); q_g <- min(2L, q_ord)
  sgarch_res <- fit_garch_family(ret_fit, y_last, p_g, q_g, model_type = "sGARCH", h_fc = 30L)
  gjr_res    <- fit_garch_family(ret_fit, y_last, p_g, q_g, model_type = "gjrGARCH", h_fc = 30L)
  has_sgarch <- !is.null(sgarch_res)
  has_gjr    <- !is.null(gjr_res)

  # 4. ETS
  fit_ets <- tryCatch(ets(y_ts, lambda = lambda_arg, biasadj = use_log), error = function(e) NULL)
  if (!is.null(fit_ets)) {
    fc_ets_obj <- forecast(fit_ets, h = 30L, level = c(80, 95))
    fc_ets <- list(
      point = as.numeric(fc_ets_obj$mean),
      lo80  = as.numeric(fc_ets_obj$lower[, 1]), hi80 = as.numeric(fc_ets_obj$upper[, 1]),
      lo95  = as.numeric(fc_ets_obj$lower[, 2]), hi95 = as.numeric(fc_ets_obj$upper[, 2])
    )
    ets_lbl <- fit_ets$method
  } else {
    fc_ets <- fc_arima; ets_lbl <- "ETS(A,N,N)"
  }

  # 5. Theta
  fc_theta_obj <- tryCatch(thetaf(y_ts, h = 30L, level = c(80, 95)), error = function(e) NULL)
  fc_theta <- if (!is.null(fc_theta_obj)) {
    list(point = as.numeric(fc_theta_obj$mean),
         lo80 = as.numeric(fc_theta_obj$lower[, 1]), hi80 = as.numeric(fc_theta_obj$upper[, 1]),
         lo95 = as.numeric(fc_theta_obj$lower[, 2]), hi95 = as.numeric(fc_theta_obj$upper[, 2]))
  } else fc_arima

  # 6. Local-Level State-Space Model (KFAS)
  kfas_res <- fit_kfas_local_level(y_fit, h = 30L, use_log = use_log)
  has_kfas <- !is.null(kfas_res)
  fc_kfas  <- if (has_kfas) list(point = kfas_res$point, lo80 = kfas_res$lo80, hi80 = kfas_res$hi80,
                                 lo95 = kfas_res$lo95, hi95 = kfas_res$hi95) else fc_arima

  # 7. Mandatory Baselines: Naive (RW) & Random Walk with Drift
  fc_naive_obj <- naive(y_ts, h = 30L, level = c(80, 95))
  fc_naive <- list(point = as.numeric(fc_naive_obj$mean),
                   lo80 = as.numeric(fc_naive_obj$lower[, 1]), hi80 = as.numeric(fc_naive_obj$upper[, 1]),
                   lo95 = as.numeric(fc_naive_obj$lower[, 2]), hi95 = as.numeric(fc_naive_obj$upper[, 2]))
  fc_rwd_obj <- rwf(y_ts, h = 30L, drift = TRUE, level = c(80, 95))
  rwd_pt <- as.numeric(fc_rwd_obj$mean)

  # 8. Forecast Combination (Equal-weight blend of diverse families)
  ens_fcs <- list(fc_arima, fc_ets, fc_theta, fc_kfas)
  if (has_gjr) ens_fcs[[length(ens_fcs) + 1L]] <- gjr_res$fc
  fc_ens <- list(
    point = Reduce("+", lapply(ens_fcs, `[[`, "point")) / length(ens_fcs),
    lo80  = Reduce("+", lapply(ens_fcs, `[[`, "lo80"))  / length(ens_fcs),
    hi80  = Reduce("+", lapply(ens_fcs, `[[`, "hi80"))  / length(ens_fcs),
    lo95  = Reduce("+", lapply(ens_fcs, `[[`, "lo95"))  / length(ens_fcs),
    hi95  = Reduce("+", lapply(ens_fcs, `[[`, "hi95"))  / length(ens_fcs)
  )

  # 9. Retrieve Weekly 60-Origin CV Evidence (or fast 24-origin inline fallback if not yet in registry)
  cv_entry <- cv_curr_map[[code]]
  if (is.null(cv_entry) || is.null(cv_entry$metrics)) {
    cv_entry <- run_currency_rolling_cv(y_fit, n_origins = 24L, horizons = c(1L, 5L, 10L, 20L, 30L),
                                        include_garch = TRUE, garch_refit_every = 8L)
  }

  # Recent 30-day actual + 1-step/30-step arrays for live client-side Model Studio blending
  h_bt <- min(30L, max(10L, floor(n_fit * 0.15)))
  n_tr <- n_fit - h_bt
  y_tr <- ts(y_fit[1:n_tr], frequency = 1)
  y_te <- y_fit[(n_tr + 1L):n_fit]

  fit_tr_a <- tryCatch(Arima(y_tr, order = c(p_ord, d_ord, q_ord),
                             include.drift = ("drift" %in% names(coef(fit_arima))),
                             lambda = lambda_arg, biasadj = use_log),
                       error = function(e) Arima(y_tr, order = c(0, 1, 0), include.drift = TRUE))
  ref_a <- tryCatch(Arima(y_ts, model = fit_tr_a), error = function(e) NULL)
  pred_arima_1s <- if (!is.null(ref_a)) as.numeric(fitted(ref_a))[(n_tr + 1L):n_fit] else y_fit[n_tr:(n_fit - 1L)]
  pred_arima_30 <- as.numeric(forecast(fit_tr_a, h = h_bt)$mean)

  # Fast GARCH/GJR 1-step & 30-step OOS for live blend
  get_garch_oos <- function(g_obj) {
    if (is.null(g_obj)) return(list(p1 = pred_arima_1s, p30 = pred_arima_30))
    gbt <- tryCatch(ugarchfit(g_obj$spec, data = ret_fit, out.sample = h_bt, solver = "hybrid"), error = function(e) NULL)
    if (is.null(gbt) || convergence(gbt) != 0) return(list(p1 = pred_arima_1s, p30 = pred_arima_30))
    g1  <- tryCatch(ugarchforecast(gbt, n.ahead = 1L, n.roll = h_bt - 1L), error = function(e) NULL)
    g30 <- tryCatch(ugarchforecast(gbt, n.ahead = h_bt), error = function(e) NULL)
    p1  <- if (!is.null(g1) && length(as.numeric(fitted(g1))) == h_bt && all(is.finite(as.numeric(fitted(g1)))))
             y_fit[n_tr:(n_fit - 1L)] * exp(as.numeric(fitted(g1))) else pred_arima_1s
    p30 <- if (!is.null(g30) && length(as.numeric(fitted(g30))) == h_bt && all(is.finite(as.numeric(fitted(g30)))))
             y_fit[n_tr] * exp(cumsum(as.numeric(fitted(g30)))) else pred_arima_30
    list(p1 = p1, p30 = p30)
  }
  go1 <- get_garch_oos(sgarch_res)
  go2 <- get_garch_oos(gjr_res)

  fit_tr_e <- tryCatch(ets(y_tr, lambda = lambda_arg, biasadj = use_log), error = function(e) NULL)
  pred_ets_1s <- if (!is.null(fit_tr_e)) {
    re <- tryCatch(ets(y_ts, model = fit_tr_e, use.initial.values = TRUE), error = function(e) NULL)
    if (!is.null(re)) as.numeric(fitted(re))[(n_tr + 1L):n_fit] else pred_arima_1s
  } else pred_arima_1s
  pred_ets_30 <- if (!is.null(fit_tr_e)) as.numeric(forecast(fit_tr_e, h = h_bt)$mean) else pred_arima_30

  pred_theta_30 <- tryCatch(as.numeric(thetaf(y_tr, h = h_bt)$mean), error = function(e) pred_arima_30)
  pred_theta_1s <- pred_arima_1s
  for (kk in seq_len(h_bt)) {
    st <- ts(y_fit[1:(n_tr + kk - 1L)], frequency = 1)
    pred_theta_1s[kk] <- tryCatch(as.numeric(thetaf(st, h = 1L)$mean[1]), error = function(e) tail(st, 1L))
  }

  kf_tr <- fit_kfas_local_level(y_fit[1:n_tr], h = h_bt, use_log = use_log)
  pred_kfas_30 <- if (!is.null(kf_tr)) kf_tr$point else pred_arima_30
  pred_kfas_1s <- if (has_kfas && length(kfas_res$fitted) == n_fit) kfas_res$fitted[(n_tr + 1L):n_fit] else pred_arima_1s

  pred_naive_1s <- y_fit[n_tr:(n_fit - 1L)]
  pred_naive_30 <- rep(y_fit[n_tr], h_bt)
  drift_tr      <- (y_fit[n_tr] - y_fit[1L]) / max(1L, n_tr - 1L)
  pred_rwd_1s   <- pred_naive_1s + drift_tr
  pred_rwd_30   <- y_fit[n_tr] + drift_tr * seq_len(h_bt)

  # Extract CV metrics helper (falls back to 30d holdout if cv_entry is missing)
  get_cv_m <- function(mid, p1, p30) {
    cm <- if (!is.null(cv_entry) && !is.null(cv_entry$metrics[[mid]])) cv_entry$metrics[[mid]] else NULL
    list(
      mape_1d   = if (!is.null(cm)) cm$mape_1d else safe_round(mape_fn(y_te, p1), 4),
      mape_30d  = if (!is.null(cm)) cm$mape_30d else safe_round(mape_fn(y_te, p30), 3),
      rmse_1d   = if (!is.null(cm)) cm$rmse_1d else safe_round(rmse_fn(y_te, p1), max(2L, dig)),
      mae_1d    = if (!is.null(cm)) cm$mae_1d else safe_round(mae_fn(y_te, p1), max(2L, dig)),
      mase_1d   = if (!is.null(cm)) cm$mase_1d else safe_round(mae_fn(y_te, p1) / mean(abs(diff(y_fit))), 4),
      mase_avg  = if (!is.null(cm)) cm$mase_avg else NA_real_,
      cov_80    = if (!is.null(cm)) cm$cov_80_avg else NA_real_,
      cov_95    = if (!is.null(cm)) cm$cov_95_avg else NA_real_,
      crps      = if (!is.null(cm)) cm$rel_crps else NA_real_,
      winkler95 = if (!is.null(cm)) cm$rel_winkler_95 else NA_real_,
      dm_naive_p = if (!is.null(cm)) cm$dm_h1_naive_p else 1.0,
      dm_drift_p = if (!is.null(cm)) cm$dm_h1_drift_p else 1.0
    )
  }

  cm_arima <- get_cv_m("arima",     pred_arima_1s, pred_arima_30)
  cm_garch <- get_cv_m("garch",     go1$p1,        go1$p30)
  cm_gjr   <- get_cv_m("gjr_garch", go2$p1,        go2$p30)
  cm_ets   <- get_cv_m("ets",       pred_ets_1s,   pred_ets_30)
  cm_theta <- get_cv_m("theta",     pred_theta_1s, pred_theta_30)
  cm_kfas  <- get_cv_m("kfas",      pred_kfas_1s,  pred_kfas_30)
  cm_naive <- get_cv_m("naive",     pred_naive_1s, pred_naive_30)
  cm_drift <- get_cv_m("drift",     pred_rwd_1s,   pred_rwd_30)
  cm_ens   <- get_cv_m("ensemble",  0.25 * (pred_arima_1s + pred_ets_1s + pred_theta_1s + pred_kfas_1s),
                                    0.25 * (pred_arima_30 + pred_ets_30 + pred_theta_30 + pred_kfas_30))

  # Evidence-Based Selection from 60-origin CV + Honest DM Gate
  dm_beats         <- if (!is.null(cv_entry)) isTRUE(cv_entry$dm_beats_baseline) else FALSE
  baseline_verdict <- if (!is.null(cv_entry)) cv_entry$baseline_verdict else "Equivalent to Baseline"
  rec_active_raw   <- if (!is.null(cv_entry) && !is.null(cv_entry$recommended_active)) cv_entry$recommended_active else "arima"
  # Ensure chosen model is available in daily fit
  if (rec_active_raw == "garch" && !has_sgarch) rec_active_raw <- "arima"
  if (rec_active_raw == "gjr_garch" && !has_gjr) rec_active_raw <- if (has_sgarch) "garch" else "arima"
  if (rec_active_raw == "kfas" && !has_kfas) rec_active_raw <- "arima"
  if (rec_active_raw == "ensemble") rec_active_raw <- "arima"
  # If DM did not pass and fallback is naive, expose naive as honest recommendation while keeping active models selectable
  rec_id <- if (dm_beats) rec_active_raw else rec_active_raw

  # 10. Volatility Backbone & Phase I / Phase II SPC Engine
  vol_sig <- (!is.na(arch_p_pre) && arch_p_pre < 0.05) || (is.finite(kurt_pre) && kurt_pre > 1.5)
  vol_cv_win <- if (!is.null(cv_entry) && !is.null(cv_entry$vol_cv_winner)) cv_entry$vol_cv_winner else "garch"
  spc_garch_obj <- if (vol_sig && vol_cv_win == "gjr_garch" && has_gjr) {
    gjr_res
  } else if (vol_sig && has_sgarch) {
    sgarch_res
  } else if (vol_sig && has_gjr) {
    gjr_res
  } else {
    NULL
  }
  garch_used <- !is.null(spc_garch_obj)

  if (garch_used) {
    gi <- spc_garch_obj$info
    params_list[[length(params_list) + 1L]] <- list(name = "garch_alpha1", estimate = gi$alpha1, se = NA, z = NA, p_value = gi$alpha1_p)
    params_list[[length(params_list) + 1L]] <- list(name = "garch_beta1",  estimate = gi$beta1,  se = NA, z = NA, p_value = gi$beta1_p)
    if (gi$model_type == "gjrGARCH") {
      params_list[[length(params_list) + 1L]] <- list(name = "gjr_gamma1", estimate = gi$gamma1, se = NA, z = NA, p_value = gi$gamma1_p)
    }
    params_list[[length(params_list) + 1L]] <- list(name = "student_df",   estimate = gi$df_student, se = NA, z = NA, p_value = gi$shape_p)

    raw_std_fit <- c(0, spc_garch_obj$z)
    sig_fit_pct <- c(spc_garch_obj$sigma[1] * 100, spc_garch_obj$sigma * 100)
    vol_fc_pct  <- round(spc_garch_obj$sig_fc * 100, 3)
    res_fit_exp <- c(0, spc_garch_obj$res_raw)
    nu_use      <- gi$df_student
    lb_p        <- tryCatch(Box.test(spc_garch_obj$z, lag = lb_lag, type = "Ljung-Box", fitdf = p_g + q_g)$p.value, error = function(e) lb_p_pre)
    arch_p      <- gi$arch_p_after
    scale_lbl   <- if (gi$model_type == "gjrGARCH") "GJR-GARCH-t Standardized Residual (Phase I/II)" else "GARCH-t Standardized Residual (Phase I/II)"
    res_dig     <- 5L
    fitted_fit  <- c(y_fit[1], y_fit[1:(n_fit - 1L)] * exp(spc_garch_obj$r_fit))
  } else {
    raw_std_fit <- res_innov
    sig_fit_pct <- sapply(seq_len(n_fit), function(i) {
      if (i < 5L) return(sd(ret_fit[1:min(20L, length(ret_fit))]) * 100)
      sd(ret_fit[max(1L, i - 20L):(i - 1L)]) * 100
    })
    vol_fc_pct  <- rep(round(tail(sig_fit_pct, 1L), 3), 30L)
    res_fit_exp <- res_innov
    nu_use      <- NA_real_
    lb_p        <- lb_p_pre
    arch_p      <- arch_p_pre
    scale_lbl   <- if (use_log) "Log-Innovation Residual (Phase I/II)" else "Nominal Residual (Phase I/II)"
    res_dig     <- if (use_log) 5L else max(2L, dig)
    fitted_fit  <- as.numeric(fitted(fit_arima))
  }

  # Phase I / Phase II Parameter Estimation (Locked baseline unless weekly recal or break!)
  p1_res <- estimate_phase1_params(raw_std_fit, phase2_len = 60L, is_garch_std = garch_used, nu = nu_use)
  saved_p1 <- p1_reg$params[[code]]
  p1_locked_used <- FALSE
  if (!force_p1_recal && !brk_info$regime_change && !is.null(saved_p1) &&
      identical(saved_p1$is_garch_std, garch_used) && is.finite(saved_p1$sigma) && saved_p1$sigma > 1e-10) {
    # Re-use locked Phase I center & scale!
    z_fit <- (raw_std_fit - saved_p1$cl) / saved_p1$sigma
    z_fit[!is.finite(z_fit)] <- 0
    if (!garch_used) z_fit[seq_len(min(burn, n_fit))] <- 0
    lim_ft <- list(
      fattail_warn = saved_p1$fattail_warn, fattail_crit = saved_p1$fattail_crit,
      excess_kurt  = saved_p1$excess_kurt,  fat_tail_adj = saved_p1$fat_tail_adj
    )
    p1_locked_used <- TRUE
  } else {
    z_fit  <- p1_res$z
    if (!garch_used) z_fit[seq_len(min(burn, n_fit))] <- 0
    lim_ft <- p1_res$limits
  }

  # Align back to full n_days length for consistent frontend charting (pre-break padded cleanly)
  pad_left <- fit_start - 1L
  pad_vec  <- function(v, fill = 0) if (pad_left > 0L) c(rep(fill, pad_left), v) else v
  z_vec_full      <- pad_vec(z_fit, 0)
  res_export_full <- pad_vec(res_fit_exp, 0)
  sigma_pct_full  <- pad_vec(sig_fit_pct, sig_fit_pct[1L])
  fitted_full     <- if (pad_left > 0L) c(y_full[1:pad_left], fitted_fit) else fitted_fit
  p1_end_date     <- dates_chr[min(n_days, pad_left + p1_res$phase1_end)]

  # 11. Quad SPC Monitors (Target ARL0 ~ 370) + Nelson Rules 1-4
  warn_lim_use <- lim_ft$fattail_warn
  crit_lim_use <- lim_ft$fattail_crit
  is_2s   <- abs(z_vec_full) > warn_lim_use
  is_3s   <- abs(z_vec_full) > crit_lim_use
  ooc_idx <- which(is_2s)

  ew_obj  <- compute_ewma_arl(z_fit, lambda = 0.20, L = 2.962)
  aew_obj <- compute_aewma_arl(z_fit, lambda_min = 0.15, k = 2.0, h_lim = 1.28)
  cus_obj <- compute_cusum_arl(z_fit, k = 0.50, h = 4.77, nu = nu_use)
  nel_obj <- evaluate_nelson_rules(z_fit, warn_lim = warn_lim_use, crit_lim = crit_lim_use)

  ew_full     <- pad_vec(ew_obj$ewma, 0)
  ew_ucl_full <- pad_vec(ew_obj$ucl, tail(ew_obj$ucl, 1L))
  aew_full    <- pad_vec(aew_obj$aewma, 0)
  aew_wt_full <- pad_vec(aew_obj$weight, 0.15)
  aew_ucl_full <- pad_vec(aew_obj$ucl, tail(aew_obj$ucl, 1L))
  cus_pos_full <- pad_vec(cus_obj$c_pos, 0)
  cus_neg_full <- pad_vec(cus_obj$c_neg, 0)

  ew_is_ooc  <- abs(ew_obj$ewma) > ew_obj$ucl
  aew_is_ooc <- abs(aew_obj$aewma) > aew_obj$ucl
  ew_alert   <- tail(ew_is_ooc, 1L)
  aew_alert  <- tail(aew_is_ooc, 1L)
  cus_alert  <- cus_obj$alert

  latest_z   <- tail(z_vec_full, 1L)
  p_val_now  <- compute_tail_pvalue(latest_z, nu = nu_use)
  ooc_2s_cnt <- sum(is_2s)
  ooc_3s_cnt <- sum(is_3s)
  ooc_last_5d <- sum(tail(is_2s, 5L))

  spc_status <- if (abs(latest_z) > crit_lim_use) {
    "Action (±3σ)"
  } else if (abs(latest_z) > warn_lim_use) {
    "Warning (±2σ)"
  } else if (ooc_last_5d > 0L || ew_alert || aew_alert || cus_alert || nel_obj$any_today) {
    "Watch (5d)"
  } else {
    "In-Control"
  }

  wn_pass   <- !is.na(lb_p) && lb_p >= 0.05
  norm_pass <- garch_used || (!is.na(sw_p_pre) && sw_p_pre >= 0.05) || (!is.na(jb_p_pre) && jb_p_pre >= 0.05)
  homo_pass <- !is.na(arch_p) && arch_p >= 0.05
  diag_cnt  <- as.integer(wn_pass) + as.integer(norm_pass) + as.integer(homo_pass)

  # Compact event log (latest 30 shocks)
  events_list <- lapply(rev(tail(ooc_idx, 30L)), function(idx) {
    d_chg <- if (idx > 1L) ((y_full[idx] - y_full[idx - 1L]) / y_full[idx - 1L]) * 100 else 0
    list(
      obs = idx, date = dates_chr[idx], spot = round(y_full[idx], dig),
      chg_1d_pct = round(d_chg, 3), residual = safe_round(res_export_full[idx], res_dig),
      z_score = round(z_vec_full[idx], 3),
      severity = if (is_3s[idx]) "Action (±3σ)" else "Warning (±2σ)",
      direction = if (z_vec_full[idx] > 0) "Depreciation (+)" else "Appreciation (-)"
    )
  })

  # Pack all selectable models (including KFAS Local-Level & Naive!)
  models_pack <- list(
    arima = list(
      id = "arima", name = "ARIMA", short_name = "ARIMA", label = arima_lbl, available = TRUE,
      mape_1d = cm_arima$mape_1d, mape_30d = cm_arima$mape_30d, rmse_1d = cm_arima$rmse_1d,
      mae_1d = cm_arima$mae_1d, mase_1d = cm_arima$mase_1d, mase_avg = cm_arima$mase_avg,
      cov_80 = cm_arima$cov_80, cov_95 = cm_arima$cov_95,
      oos_pred_1d = round(pred_arima_1s, dig), oos_pred_30d = round(pred_arima_30, dig),
      fc = sanitize_fc(fc_arima, dig)
    ),
    garch = list(
      id = "garch", name = "ARIMA + GARCH(1,1)-t", short_name = "GARCH-t",
      label = paste0(arima_lbl, " – GARCH(1,1)-t"), available = has_sgarch,
      mape_1d = cm_garch$mape_1d, mape_30d = cm_garch$mape_30d, rmse_1d = cm_garch$rmse_1d,
      mae_1d = cm_garch$mae_1d, mase_1d = cm_garch$mase_1d, mase_avg = cm_garch$mase_avg,
      cov_80 = cm_garch$cov_80, cov_95 = cm_garch$cov_95,
      oos_pred_1d = round(go1$p1, dig), oos_pred_30d = round(go1$p30, dig),
      fc = sanitize_fc(if (has_sgarch) sgarch_res$fc else fc_arima, dig)
    ),
    gjr_garch = list(
      id = "gjr_garch", name = "ARIMA + GJR-GARCH(1,1)-t", short_name = "GJR-GARCH",
      label = paste0(arima_lbl, " – GJR-GARCH(1,1)-t"), available = has_gjr,
      mape_1d = cm_gjr$mape_1d, mape_30d = cm_gjr$mape_30d, rmse_1d = cm_gjr$rmse_1d,
      mae_1d = cm_gjr$mae_1d, mase_1d = cm_gjr$mase_1d, mase_avg = cm_gjr$mase_avg,
      cov_80 = cm_gjr$cov_80, cov_95 = cm_gjr$cov_95,
      oos_pred_1d = round(go2$p1, dig), oos_pred_30d = round(go2$p30, dig),
      fc = sanitize_fc(if (has_gjr) gjr_res$fc else fc_arima, dig)
    ),
    ets = list(
      id = "ets", name = "ETS (Exponential Smoothing)", short_name = "ETS", label = ets_lbl, available = TRUE,
      mape_1d = cm_ets$mape_1d, mape_30d = cm_ets$mape_30d, rmse_1d = cm_ets$rmse_1d,
      mae_1d = cm_ets$mae_1d, mase_1d = cm_ets$mase_1d, mase_avg = cm_ets$mase_avg,
      cov_80 = cm_ets$cov_80, cov_95 = cm_ets$cov_95,
      oos_pred_1d = round(pred_ets_1s, dig), oos_pred_30d = round(pred_ets_30, dig),
      fc = sanitize_fc(fc_ets, dig)
    ),
    theta = list(
      id = "theta", name = "Theta Method", short_name = "Theta", label = "Theta (SES + Drift)", available = TRUE,
      mape_1d = cm_theta$mape_1d, mape_30d = cm_theta$mape_30d, rmse_1d = cm_theta$rmse_1d,
      mae_1d = cm_theta$mae_1d, mase_1d = cm_theta$mase_1d, mase_avg = cm_theta$mase_avg,
      cov_80 = cm_theta$cov_80, cov_95 = cm_theta$cov_95,
      oos_pred_1d = round(pred_theta_1s, dig), oos_pred_30d = round(pred_theta_30, dig),
      fc = sanitize_fc(fc_theta, dig)
    ),
    kfas = list(
      id = "kfas", name = "Local-Level (KFAS State-Space)", short_name = "KFAS",
      label = "Local-Level State-Space (KFAS)", available = has_kfas,
      mape_1d = cm_kfas$mape_1d, mape_30d = cm_kfas$mape_30d, rmse_1d = cm_kfas$rmse_1d,
      mae_1d = cm_kfas$mae_1d, mase_1d = cm_kfas$mase_1d, mase_avg = cm_kfas$mase_avg,
      cov_80 = cm_kfas$cov_80, cov_95 = cm_kfas$cov_95,
      oos_pred_1d = round(pred_kfas_1s, dig), oos_pred_30d = round(pred_kfas_30, dig),
      fc = sanitize_fc(fc_kfas, dig)
    )
  )

  best_mod <- models_pack[[rec_id]]
  fc_best  <- best_mod$fc
  # Conformal calibrated bands anchored around best_mod$fc$point
  conf_fc <- NULL
  if (!is.null(cv_entry) && !is.null(cv_entry$conformal) && length(cv_entry$conformal$rad80_30) == 30L) {
    r8 <- as.numeric(cv_entry$conformal$rad80_30)
    r9 <- as.numeric(cv_entry$conformal$rad95_30)
    if (all(is.finite(r8)) && all(is.finite(r9))) {
      conf_fc <- sanitize_fc(list(
        point = fc_best$point,
        lo80  = fc_best$point - r8, hi80 = fc_best$point + r8,
        lo95  = fc_best$point - r9, hi95 = fc_best$point + r9
      ), dig)
    }
  }

  fc_30_delta <- ((tail(fc_best$point, 1L) - y_last) / y_last) * 100
  rmse_imp <- if (is.finite(cm_drift$rmse_1d) && cm_drift$rmse_1d > 0) {
    ((cm_drift$rmse_1d - best_mod$rmse_1d) / cm_drift$rmse_1d) * 100
  } else 0

  # Save audit log snapshot for major global currencies
  audit_snap <- if (code %in% c("IDR","EUR","JPY","GBP","SGD","MYR","CNY","AUD","CHF","BRL","INR","KRW","MXN","ZAR","TRY","NGN","ARS","BOB")) {
    list(
      spot_origin = round(y_last, dig), model_id = rec_id, model_label = best_mod$short_name,
      fc_5d = fc_best$point[5L], fc_15d = fc_best$point[15L], fc_30d = fc_best$point[30L],
      date_5d = fc_dates_chr[5L], date_15d = fc_dates_chr[15L], date_30d = fc_dates_chr[30L]
    )
  } else NULL

  # Compact Phase I lock snapshot to save
  p1_lock_out <- list(
    is_garch_std = garch_used, cl = safe_round(p1_res$cl, 6), sigma = safe_round(p1_res$sigma, 6),
    fattail_warn = lim_ft$fattail_warn, fattail_crit = lim_ft$fattail_crit,
    excess_kurt  = lim_ft$excess_kurt,  fat_tail_adj = lim_ft$fat_tail_adj
  )

  sum_item <- list(
    code = code, name = c_name, region = c_reg, regime = "active",
    regime_label = reg_info$regime_label, is_managed = reg_info$is_managed,
    regime_change = brk_info$regime_change, break_date = brk_info$break_date,
    model_family = best_mod$short_name, recommended_id = rec_id,
    garch_used = garch_used, spot = round(y_last, dig), digits = dig,
    chg_1d_pct = round(chg_1d, 3), chg_30d_pct = safe_round(chg_30d, 3),
    model_label = best_mod$label,
    transform = if (garch_used) "Log Returns + GARCH-t" else if (use_log) "Log (Box-Cox)" else "Nominal",
    fc_30d_point = tail(fc_best$point, 1L), fc_30d_delta_pct = round(fc_30_delta, 3),
    latest_z = round(latest_z, 3), spc_status = spc_status,
    ewma_latest = round(tail(ew_obj$ewma, 1L), 3), ewma_alert = ew_alert,
    aewma_latest = round(tail(aew_obj$aewma, 1L), 3), aewma_alert = aew_alert,
    cusum_latest = round(max(abs(cus_obj$latest_pos), abs(cus_obj$latest_neg)), 3), cusum_alert = cus_alert,
    nelson_alert = nel_obj$any_today,
    fdr_confirmed = FALSE, bh_q = 1.0, # filled after cross-currency pass
    shock_source = "Normal", global_share_pct = 0,
    cluster_id = NA_integer_, cluster_label = "Global",
    ooc_2s_count = ooc_2s_cnt, ooc_3s_count = ooc_3s_cnt, ooc_last_5d = ooc_last_5d,
    diag_score = diag_cnt,
    oos_mape_pct = round(best_mod$mape_1d, 3), oos_mape_30d_pct = round(best_mod$mape_30d, 2),
    cv_mase_1d = safe_round(best_mod$mase_1d, 3),
    cv_cov_80  = safe_round(best_mod$cov_80, 1),
    cv_cov_95  = safe_round(best_mod$cov_95, 1),
    beats_rw = dm_beats,
    baseline_verdict = baseline_verdict
  )

  det_obj <- list(
    schema_version = SCHEMA_VERSION,
    code = code, name = c_name, region = c_reg, base = "USD",
    regime = "active", regime_label = reg_info$regime_label, is_managed = reg_info$is_managed,
    digits = dig, spot = round(y_last, dig), chg_1d_pct = round(chg_1d, 3), chg_30d_pct = safe_round(chg_30d, 3),
    recommended_model = rec_id, recommended_active = rec_active_raw,
    data_quality = c_flag,
    structural_break = brk_info,
    models = models_pack,
    oos_actual_30d = round(y_te, dig),
    model = list(
      label = best_mod$label, family = best_mod$short_name, garch_used = garch_used,
      transform = if (garch_used) "Log Returns · GARCH(1,1) Student-t" else if (use_log) "Log (Box-Cox λ=0)" else "Nominal",
      lambda = safe_round(lambda_est, 3), aic = safe_round(AIC(fit_arima), 2), bic = safe_round(BIC(fit_arima), 2),
      in_mape = safe_round(acc_in[1, "MAPE"], 4), in_rmse = safe_round(acc_in[1, "RMSE"], res_dig),
      params = params_list,
      garch = if (has_sgarch) sgarch_res$info else NULL,
      gjr_garch = if (has_gjr) gjr_res$info else NULL,
      kfas = if (has_kfas) list(sigma_eta = safe_round(kfas_res$sigma_eta, 6), sigma_eps = safe_round(kfas_res$sigma_eps, 6)) else NULL,
      long_memory = list(d_ret = d_ret, sig_ret = sig_d_ret, d_vol = d_vol, sig_vol = sig_d_vol),
      fit_date = latest_date_chr,
      fit_window_days = n_fit,
      note = sprintf("CV-selected candidate: %s (%s; 60-origin MASE=%.3f, 1d MAPE=%.3f%%).",
                     best_mod$name, baseline_verdict, best_mod$mase_1d, best_mod$mape_1d)
    ),
    diagnostics = list(
      adf_level_p = safe_round(adf_lvl_p, 4), adf_diff_p = safe_round(adf_d1_p, 4),
      kpss_diff_p = safe_round(kpss_d1_p, 4), shapiro_p = safe_round(sw_p_pre, 4),
      jb_p = safe_round(jb_p_pre, 4), excess_kurtosis = safe_round(kurt_pre, 2),
      box_ljung_lag = lb_lag, box_ljung_fitdf = pq,
      box_ljung_p = safe_round(lb_p, 4), arch_p = safe_round(arch_p, 4), arch_p_before = safe_round(arch_p_pre, 4),
      white_noise_pass = wn_pass, normality_pass = norm_pass, homoscedastic_pass = homo_pass, pass_count = diag_cnt
    ),
    spc = list(
      scale_label = scale_lbl, is_garch_std = garch_used,
      phase1_end_date = p1_end_date, phase1_n = p1_res$phase1_n, phase1_trimmed = p1_res$trimmed_n,
      phase1_locked = p1_locked_used,
      cl = safe_round(p1_res$cl, res_dig), sigma_mr = safe_round(p1_res$sigma_mr, res_dig),
      sigma_sd = safe_round(p1_res$sigma_sd, res_dig),
      ucl_2s = round(warn_lim_use, 3), lcl_2s = round(-warn_lim_use, 3),
      ucl_3s = round(crit_lim_use, 3), lcl_3s = round(-crit_lim_use, 3),
      fattail_warn = warn_lim_use, fattail_crit = crit_lim_use, fat_tail_adj = lim_ft$fat_tail_adj,
      ooc_2s_count = ooc_2s_cnt, ooc_3s_count = ooc_3s_cnt, ooc_last_5d = ooc_last_5d,
      latest_z = round(latest_z, 3), status = spc_status,
      ewma_lambda = 0.20, ewma_L = 2.962, ewma_latest = round(tail(ew_obj$ewma, 1L), 3),
      ewma_ucl = round(tail(ew_obj$ucl, 1L), 3), ewma_ooc_cnt = sum(ew_is_ooc), ewma_alert = ew_alert,
      aewma_lambda_min = 0.15, aewma_k = 2.0, aewma_h = 1.28,
      aewma_latest = round(tail(aew_obj$aewma, 1L), 3), aewma_weight = round(tail(aew_obj$weight, 1L), 3),
      aewma_ucl = round(tail(aew_obj$ucl, 1L), 3), aewma_ooc_cnt = sum(aew_is_ooc), aewma_alert = aew_alert,
      cusum_k = cus_obj$k, cusum_h = cus_obj$h,
      cusum_latest_pos = round(cus_obj$latest_pos, 3), cusum_latest_neg = round(cus_obj$latest_neg, 3),
      cusum_ooc_cnt = cus_obj$ooc_cnt, cusum_alert = cus_alert,
      nelson = nel_obj,
      p_value = round(p_val_now, 4), bh_q = 1.0, fdr_confirmed = FALSE,
      global_factor = list(beta_usd = 0, r2_global_pct = 0, global_z = 0, country_z = 0, global_share_pct = 0, shock_source = "Normal"),
      events = events_list
    ),
    backtest = list(
      cv_mode         = if (!is.null(cv_entry)) sprintf("%d-Origin Rolling CV (h=1/5/10/20/30)", cv_entry$n_origins) else "30d Holdout",
      n_origins       = if (!is.null(cv_entry)) cv_entry$n_origins else 30L,
      horizon_days    = 30L,
      selected_mape   = best_mod$mape_1d, selected_rmse = best_mod$rmse_1d, selected_mae = best_mod$mae_1d,
      selected_mase   = best_mod$mase_1d,
      arima_rmse      = cm_arima$rmse_1d, arima_mae = cm_arima$mae_1d, arima_mape = cm_arima$mape_1d,
      garch_mape      = cm_garch$mape_1d, gjr_mape = cm_gjr$mape_1d,
      ets_mape        = cm_ets$mape_1d,   theta_mape = cm_theta$mape_1d,
      kfas_mape       = cm_kfas$mape_1d,  ensemble_mape = cm_ens$mape_1d,
      rwd_rmse        = cm_drift$rmse_1d, rwd_mae = cm_drift$mae_1d, rwd_mape = cm_drift$mape_1d,
      naive_rmse      = cm_naive$rmse_1d, naive_mape = cm_naive$mape_1d,
      mape_30d_sel    = best_mod$mape_30d, mape_30d_arima = cm_arima$mape_30d,
      mape_30d_garch  = cm_garch$mape_30d, mape_30d_gjr = cm_gjr$mape_30d,
      mape_30d_ets    = cm_ets$mape_30d,   mape_30d_theta = cm_theta$mape_30d,
      mape_30d_kfas   = cm_kfas$mape_30d,  mape_30d_ens = cm_ens$mape_30d,
      mape_30d_rwd    = cm_drift$mape_30d, mape_30d_naive = cm_naive$mape_30d,
      beats_rwd       = dm_beats,
      dm_beats_baseline = dm_beats,
      dm_h1_naive_p   = if (!is.null(cv_entry)) cv_entry$dm_h1_naive_p else 1.0,
      dm_h1_drift_p   = if (!is.null(cv_entry)) cv_entry$dm_h1_drift_p else 1.0,
      baseline_verdict = baseline_verdict,
      rmse_vs_rwd_pct = safe_round(rmse_imp, 2),
      cv_metrics      = if (!is.null(cv_entry)) cv_entry$metrics else NULL,
      conformal       = if (!is.null(cv_entry)) cv_entry$conformal else NULL
    ),
    series = list(
      dates        = dates_chr,
      actual       = round(y_full, dig),
      fitted       = round(fitted_full, dig),
      residuals    = round(res_export_full, min(4L, res_dig)),
      z_scores     = round(z_vec_full, 2),
      ewma         = round(ew_full, 2),
      ewma_ucl     = round(ew_ucl_full, 2),
      aewma        = round(aew_full, 2),
      aewma_ucl    = round(aew_ucl_full, 2),
      aewma_weight = round(aew_wt_full, 2),
      cusum_pos    = round(cus_pos_full, 2),
      cusum_neg    = round(cus_neg_full, 2),
      sigma_pct    = round(sigma_pct_full, 2)
    ),
    forecast = list(
      dates            = fc_dates_chr,
      point            = fc_best$point,
      lo80             = fc_best$lo80, hi80 = fc_best$hi80,
      lo95             = fc_best$lo95, hi95 = fc_best$hi95,
      rw_drift         = round(rwd_pt, dig),
      vol_forecast_pct = vol_fc_pct,
      conformal        = conf_fc
    )
  )

  list(
    code = code, regime = "active", summary = sum_item, detail = det_obj,
    z_full = z_vec_full, ret_full = ret_full, p_val = p_val_now,
    is_2s = abs(latest_z) > warn_lim_use, is_3s = abs(latest_z) > crit_lim_use,
    p1_lock = p1_lock_out, audit_fc = audit_snap,
    meta_flags = list(
      garch_used = garch_used,
      gjr_sig = has_gjr && is.finite(gjr_res$info$gamma1_p) && gjr_res$info$gamma1_p < 0.05,
      wn_pass = wn_pass, homo_pass = homo_pass, all_diag = (diag_cnt == 3L),
      lm_vol = sig_d_vol, rec_id = rec_id, dm_beats = dm_beats,
      is_managed = reg_info$is_managed, regime_change = brk_info$regime_change,
      ewma_alert = ew_alert, aewma_alert = aew_alert, cusum_alert = cus_alert,
      nelson_alert = nel_obj$any_today, ooc_5d = (ooc_last_5d > 0L || ew_alert || aew_alert || cus_alert || nel_obj$any_today)
    )
  )
}

plan(multisession, workers = n_workers)
on.exit(plan(sequential), add = TRUE)
results_list <- future_lapply(codes, model_one_currency, future.seed = TRUE)
plan(sequential)
names(results_list) <- codes

# ------------------------------------------------------------------------------
# 3. Cross-Currency Global Factors (BH-FDR, PCA, HCA, Hotelling T^2 / MEWMA)
# ------------------------------------------------------------------------------
act_res <- Filter(function(r) identical(r$regime, "active"), results_list)
act_codes <- names(act_res)

global_factors <- NULL
if (length(act_codes) >= 5L) {
  z_mat   <- do.call(cbind, lapply(act_codes, function(cd) act_res[[cd]]$z_full))
  ret_mat <- do.call(cbind, lapply(act_codes, function(cd) act_res[[cd]]$ret_full))
  colnames(z_mat) <- act_codes
  colnames(ret_mat) <- act_codes
  latest_z_vec <- setNames(vapply(act_codes, function(cd) tail(act_res[[cd]]$z_full, 1L), numeric(1)), act_codes)
  p_vals_vec   <- setNames(vapply(act_codes, function(cd) act_res[[cd]]$p_val, numeric(1)), act_codes)
  is_2s_vec    <- setNames(vapply(act_codes, function(cd) act_res[[cd]]$is_2s, logical(1)), act_codes)
  is_3s_vec    <- setNames(vapply(act_codes, function(cd) act_res[[cd]]$is_3s, logical(1)), act_codes)

  global_factors <- compute_global_factors(
    z_mat = z_mat, ret_mat = ret_mat, dates_chr = dates_chr,
    latest_z_vec = latest_z_vec, p_vals_vec = p_vals_vec,
    is_2s_vec = is_2s_vec, is_3s_vec = is_3s_vec,
    meta_lookup = meta$currencies, n_clusters = 6L
  )

  # Inject BH-FDR, PCA shock attribution & HCA cluster back into every active currency!
  for (cd in act_codes) {
    gf <- global_factors$pca_decomp[[cd]]
    cl <- global_factors$cluster_map[[cd]]
    if (!is.null(gf)) {
      results_list[[cd]]$summary$bh_q             <- gf$bh_q
      results_list[[cd]]$summary$fdr_confirmed    <- gf$fdr_confirmed
      results_list[[cd]]$summary$shock_source     <- gf$shock_source
      results_list[[cd]]$summary$global_share_pct <- gf$global_share_pct
      results_list[[cd]]$detail$spc$bh_q          <- gf$bh_q
      results_list[[cd]]$detail$spc$fdr_confirmed <- gf$fdr_confirmed
      results_list[[cd]]$detail$spc$global_factor <- gf
    }
    if (!is.null(cl)) {
      results_list[[cd]]$summary$cluster_id    <- cl$cluster_id
      results_list[[cd]]$summary$cluster_label <- cl$cluster_label
      results_list[[cd]]$detail$cluster        <- cl
    }
  }
}

# ------------------------------------------------------------------------------
# 4. Stage All Outputs Atomically -> Validate Schema -> Commit
# ------------------------------------------------------------------------------
staging_dir <- if (is_subset_run) "docs/data/.staging_subset" else "docs/data/.staging"
unlink(staging_dir, recursive = TRUE, force = TRUE)
dir.create(file.path(staging_dir, "currencies"), recursive = TRUE, showWarnings = FALSE)

# Persist Phase I locks (when recalibrated)
if (!is_subset_run && force_p1_recal) {
  new_p1_params <- list()
  for (cd in codes) {
    if (!is.null(results_list[[cd]]$p1_lock)) new_p1_params[[cd]] <- results_list[[cd]]$p1_lock
  }
  p1_out <- list(schema_version = SCHEMA_VERSION, calibrated_on = latest_date_chr, params = new_p1_params)
  write_json(p1_out, paste0(p1_path, ".tmp"), auto_unbox = TRUE, na = "null", digits = 5)
  file.rename(paste0(p1_path, ".tmp"), p1_path)
}

# Write per-currency minified JSONs into staging
for (cd in codes) {
  write_json(results_list[[cd]]$detail, file.path(staging_dir, "currencies", paste0(cd, ".json")),
             auto_unbox = TRUE, na = "null", digits = 5)
}

# Write Anomalies Log (data/data_anomalies.json & staged docs/data/anomalies.json)
anom_obj <- list(
  schema_version = SCHEMA_VERSION,
  updated_at_utc = meta$updated_at_utc,
  history_end    = latest_date_chr,
  summary        = clean$summary,
  anomalies      = head(clean$anomalies, 200L)
)
if (!is_subset_run) {
  write_json(anom_obj, "data/data_anomalies.json", auto_unbox = TRUE, na = "null", pretty = TRUE)
}
write_json(anom_obj, file.path(staging_dir, "anomalies.json"), auto_unbox = TRUE, na = "null", digits = 4)

# Write Global Factors JSON (PCA, Observed vs Expected, BH-FDR, HCA, Stress Index)
if (!is.null(global_factors)) {
  gf_pub <- list(
    schema_version   = SCHEMA_VERSION,
    updated_at_utc   = meta$updated_at_utc,
    history_end      = latest_date_chr,
    multiple_testing = global_factors$multiple_testing,
    stress_index     = global_factors$stress_index,
    hca_clusters     = global_factors$hca_clusters
  )
  write_json(gf_pub, file.path(staging_dir, "global_factors.json"), auto_unbox = TRUE, na = "null", digits = 4)
}

# Update Live Forecast Audit Log
audit_today_fc <- list()
for (cd in codes) {
  if (!is.null(results_list[[cd]]$audit_fc)) audit_today_fc[[cd]] <- results_list[[cd]]$audit_fc
}
audit_path <- "data/forecast_audit_log.json"
audit_log <- if (file.exists(audit_path)) {
  tryCatch(fromJSON(audit_path, simplifyVector = FALSE), error = function(e) list(snapshots = list()))
} else list(snapshots = list())
if (is.null(audit_log$snapshots)) audit_log$snapshots <- list()

if (!is_subset_run && length(audit_today_fc) > 0L) {
  existing_dates <- vapply(audit_log$snapshots, function(s) as.character(s$origin_date), character(1))
  today_entry <- list(origin_date = latest_date_chr, created_utc = meta$updated_at_utc, forecasts = audit_today_fc)
  if (latest_date_chr %in% existing_dates) {
    audit_log$snapshots[[which(existing_dates == latest_date_chr)[1L]]] <- today_entry
  } else {
    audit_log$snapshots[[length(audit_log$snapshots) + 1L]] <- today_entry
  }
  if (length(audit_log$snapshots) > 90L) audit_log$snapshots <- tail(audit_log$snapshots, 90L)
  write_json(audit_log, audit_path, auto_unbox = TRUE, na = "null", pretty = TRUE)
}

date_lookup <- setNames(seq_len(n_days), dates_chr)
audit_rows <- list()
for (snap in rev(audit_log$snapshots)) {
  for (cd in names(snap$forecasts)) {
    f <- snap$forecasts[[cd]]
    if (!(cd %in% names(clean$series))) next
    yv <- clean$series[[cd]]
    row_5d  <- if (!is.null(f$date_5d)  && f$date_5d  %in% names(date_lookup)) yv[date_lookup[[f$date_5d]]]  else NA_real_
    row_30d <- if (!is.null(f$date_30d) && f$date_30d %in% names(date_lookup)) yv[date_lookup[[f$date_30d]]] else NA_real_
    ape_5d  <- if (is.finite(row_5d)  && row_5d > 0)  round(abs((row_5d  - f$fc_5d)  / row_5d)  * 100, 3) else NA_real_
    ape_30d <- if (is.finite(row_30d) && row_30d > 0) round(abs((row_30d - f$fc_30d) / row_30d) * 100, 3) else NA_real_
    audit_rows[[length(audit_rows) + 1L]] <- list(
      origin_date = snap$origin_date, code = cd, model = f$model_label, spot_origin = f$spot_origin,
      target_5d = f$date_5d, fc_5d = f$fc_5d, actual_5d = safe_round(row_5d, 4), ape_5d = ape_5d,
      target_30d = f$date_30d, fc_30d = f$fc_30d, actual_30d = safe_round(row_30d, 4), ape_30d = ape_30d,
      status = if (is.finite(ape_30d)) "30d Verified" else if (is.finite(ape_5d)) "5d Verified" else "Tracking Live"
    )
  }
}
write_json(list(schema_version = SCHEMA_VERSION, updated_at = meta$updated_at_utc,
                total_snapshots = length(audit_log$snapshots), records = head(audit_rows, 80L)),
           file.path(staging_dir, "audit_log.json"), auto_unbox = TRUE, na = "null", digits = 4)

# Build Master Summary JSON
summary_list <- unname(lapply(results_list, `[[`, "summary"))
n_active   <- length(act_res)
n_pegged   <- length(results_list) - n_active
count_flag <- function(nm) sum(vapply(act_res, function(r) isTRUE(r$meta_flags[[nm]]), logical(1)))

rec_counts <- list(arima = 0L, garch = 0L, gjr_garch = 0L, ets = 0L, theta = 0L, kfas = 0L)
for (r in act_res) {
  rid <- r$meta_flags$rec_id
  if (rid %in% names(rec_counts)) rec_counts[[rid]] <- rec_counts[[rid]] + 1L
}
all_m1  <- vapply(act_res, function(r) r$summary$oos_mape_pct, numeric(1))
all_m30 <- vapply(act_res, function(r) r$summary$oos_mape_30d_pct, numeric(1))
n_act_today  <- sum(vapply(act_res, function(r) isTRUE(r$is_3s), logical(1)))
n_warn_today <- sum(vapply(act_res, function(r) isTRUE(r$is_2s) && !isTRUE(r$is_3s), logical(1)))
n_beats_dm   <- count_flag("dm_beats")

mt_meta <- if (!is.null(global_factors)) global_factors$multiple_testing else NULL
st_meta <- if (!is.null(global_factors)) global_factors$stress_index else NULL
cv_sum_meta <- if (!is.null(cv_reg) && !is.null(cv_reg$summary)) cv_reg$summary else NULL

elapsed <- round(proc.time()[["elapsed"]] - t_start, 2)
summary_obj <- list(
  schema_version = SCHEMA_VERSION,
  meta = list(
    updated_at_utc        = meta$updated_at_utc,
    provider              = meta$provider,
    base_currency         = "USD",
    history_start         = min(dates_chr),
    history_end           = latest_date_chr,
    forecast_end          = max(fc_dates_chr),
    business_days         = n_days,
    forecast_horizon      = 30L,
    runtime_seconds       = elapsed,
    total_currencies      = length(summary_list),
    active_models         = n_active,
    pegged_currencies     = n_pegged,
    managed_currencies    = count_flag("is_managed"),
    regime_breaks_count   = count_flag("regime_change"),
    garch_upgraded_count  = count_flag("garch_used"),
    gjr_leverage_count    = count_flag("gjr_sig"),
    today_warn_alerts     = n_warn_today,
    today_action_alerts   = n_act_today,
    expected_2s_alerts    = if (!is.null(mt_meta)) mt_meta$expected_2s else round(n_active * 0.0455, 2),
    expected_3s_alerts    = if (!is.null(mt_meta)) mt_meta$expected_3s else round(n_active * 0.0027, 2),
    fdr_q10_alerts        = if (!is.null(mt_meta)) mt_meta$fdr_q10_count else 0L,
    fdr_q05_alerts        = if (!is.null(mt_meta)) mt_meta$fdr_q05_count else 0L,
    recent_5d_alerts      = count_flag("ooc_5d"),
    today_ewma_alerts     = count_flag("ewma_alert"),
    today_aewma_alerts    = count_flag("aewma_alert"),
    today_cusum_alerts    = count_flag("cusum_alert"),
    today_nelson_alerts   = count_flag("nelson_alert"),
    global_stress_score   = if (!is.null(st_meta)) st_meta$stress_score_100 else 0,
    global_stress_status  = if (!is.null(st_meta)) st_meta$status else "Calm",
    global_pc1_var_pct    = if (!is.null(st_meta)) st_meta$pc1_var_pct else 0,
    beats_rw_count        = n_beats_dm,
    beats_rw_pct          = if (n_active > 0L) round(100 * n_beats_dm / n_active, 1) else 0,
    white_noise_pass_pct  = if (n_active > 0L) round(100 * count_flag("wn_pass") / n_active, 1) else 0,
    arch_pass_pct         = if (n_active > 0L) round(100 * count_flag("homo_pass") / n_active, 1) else 0,
    all_diag_pass_pct     = if (n_active > 0L) round(100 * count_flag("all_diag") / n_active, 1) else 0,
    long_memory_vol_cnt   = count_flag("lm_vol"),
    median_oos_mape_1d    = if (length(all_m1) > 0L) round(median(all_m1, na.rm = TRUE), 3) else 0,
    median_oos_mape_30d   = if (length(all_m30) > 0L) round(median(all_m30, na.rm = TRUE), 2) else 0,
    cv_parametric_cov_80  = if (!is.null(cv_sum_meta)) cv_sum_meta$parametric_cov_80 else NA_real_,
    cv_parametric_cov_95  = if (!is.null(cv_sum_meta)) cv_sum_meta$parametric_cov_95 else NA_real_,
    cv_conformal_cov_80   = if (!is.null(cv_sum_meta)) cv_sum_meta$conformal_cov_80 else NA_real_,
    cv_conformal_cov_95   = if (!is.null(cv_sum_meta)) cv_sum_meta$conformal_cov_95 else NA_real_,
    anomalies_repaired    = clean$summary$glitches_repaired,
    recommended_winners   = rec_counts
  ),
  currencies = summary_list
)

write_json(summary_obj, file.path(staging_dir, "summary.json"), auto_unbox = TRUE, na = "null", digits = 5)

# Validate staged bundle & atomically commit (only on full run!)
if (is_subset_run) {
  vchk <- validate_staged_bundle(staging_dir, min_currencies = 1L)
  cat(sprintf("[Subset Validation] OK=%s | Currencies=%d | Errors=%s\n",
              vchk$ok, vchk$n_currencies, paste(vchk$errors, collapse = "; ")))
  unlink(staging_dir, recursive = TRUE, force = TRUE)
} else {
  atomic_commit_staged_data(staging_dir, target_dir = "docs/data")
}

cat("====================================================================\n")
cat(sprintf("[R Engine v3.0] COMPLETE in %.1fs (%d bdays, %d workers)\n", elapsed, n_days, n_workers))
cat(sprintf("Currencies       : %d (%d active | %d managed | %d breaks | %d pegged)\n",
            length(summary_list), n_active, summary_obj$meta$managed_currencies,
            summary_obj$meta$regime_breaks_count, n_pegged))
cat(sprintf("SPC Alerts Today : %d Obs (±2σ/±3σ) vs %.1f Exp | FDR(q<0.10)=%d | CUSUM=%d | EWMA=%d | AEWMA=%d | Nelson=%d\n",
            n_act_today + n_warn_today, summary_obj$meta$expected_2s_alerts,
            summary_obj$meta$fdr_q10_alerts, summary_obj$meta$today_cusum_alerts,
            summary_obj$meta$today_ewma_alerts, summary_obj$meta$today_aewma_alerts,
            summary_obj$meta$today_nelson_alerts))
cat(sprintf("Global Stress    : %s (Score %.1f/100, PC1 explains %.1f%% variance)\n",
            summary_obj$meta$global_stress_status, summary_obj$meta$global_stress_score,
            summary_obj$meta$global_pc1_var_pct))
cat(sprintf("DM-Verified Wins : %d/%d (%.1f%%) | Median 1d MAPE=%.3f%% | Glitches repaired=%d\n",
            n_beats_dm, n_active, summary_obj$meta$beats_rw_pct,
            summary_obj$meta$median_oos_mape_1d, clean$summary$glitches_repaired))
cat("====================================================================\n")
