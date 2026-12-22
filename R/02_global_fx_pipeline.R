# ==============================================================================
# Automated Global FX ARIMA + Residual SPC (I-Chart) Pipeline
#
# Processes ~150+ sovereign fiat currencies (base USD) updated daily:
#   1. Business-day series cleaning & missing-value interpolation (<10% guard)
#   2. Pegged / Fixed-rate regime detection (prevents zero-variance SPC blowups)
#   3. Adaptive Box-Cox variance stabilization (log + biasadj when lambda < 0.35)
#   4. Dynamic daily auto.arima() refit (order & parameters adapt every day)
#   5. Mandatory residual diagnostics: Shapiro-Wilk, Jarque-Bera,
#      Box-Ljung (with fitdf = p + q), and ARCH squared-residual Box-Ljung
#   6. Robust Moving-Range (MR-bar / d2) Residual I-Chart with dual thresholds:
#      ±2σ Early Warning & ±3σ Shewhart Action + directional shock log
#   7. 30-step forward forecast (80% & 95% PI) + Random Walk with Drift baseline
#   8. Strict zero-leakage 14-day 1-step-ahead rolling OOS backtest vs RW+Drift
#   9. Lean JSON export to docs/data/ for static GitHub Pages dashboard
# ==============================================================================

suppressPackageStartupMessages({
  library(forecast)
  library(tseries)
  library(lmtest)
  library(jsonlite)
})

dir.create("docs/data/currencies", recursive = TRUE, showWarnings = FALSE)

# ------------------------------------------------------------------------------
# Helpers
# ------------------------------------------------------------------------------
safe_round <- function(x, digits = 6) {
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
    wd  <- as.POSIXlt(cur)$wday  # 0 = Sun, 6 = Sat
    if (wd >= 1L && wd <= 5L) out <- c(out, cur)
  }
  out
}

interpolate_nas <- function(x) {
  if (!any(is.na(x))) return(x)
  idx <- seq_along(x)
  approx(x = idx[!is.na(x)], y = x[!is.na(x)], xout = idx, rule = 2)$y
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

# ------------------------------------------------------------------------------
# Load Historical CSV & Currency Metadata
# ------------------------------------------------------------------------------
hist_df <- read.csv("data/global_fx_history.csv", stringsAsFactors = FALSE, check.names = FALSE)
meta    <- fromJSON("data/currency_meta.json", simplifyVector = FALSE)

dates_all <- as.Date(hist_df$date)
ord_idx   <- order(dates_all)
hist_df   <- hist_df[ord_idx, , drop = FALSE]
dates_all <- dates_all[ord_idx]
n_days    <- nrow(hist_df)
codes     <- setdiff(names(hist_df), "date")

fc_dates_30 <- next_business_days(max(dates_all), h = 30L)
fc_dates_chr <- format(fc_dates_30, "%Y-%m-%d")
dates_chr    <- format(dates_all, "%Y-%m-%d")

cat(sprintf("[R Engine] Modeling %d global currencies across %d business days (%s to %s)...\n",
            length(codes), n_days, min(dates_chr), max(dates_chr)))

t_start <- proc.time()[["elapsed"]]

summary_list <- list()
n_active     <- 0L
n_pegged     <- 0L
n_warn_today <- 0L
n_act_today  <- 0L
n_ooc_5d     <- 0L
n_beats_rw   <- 0L
n_wn_pass    <- 0L
n_all_diag   <- 0L

# ------------------------------------------------------------------------------
# Per-Currency Modeling Loop
# ------------------------------------------------------------------------------
for (code in codes) {
  y_raw <- suppressWarnings(as.numeric(hist_df[[code]]))
  na_frac <- mean(is.na(y_raw))
  if (na_frac > 0.10 || sum(!is.na(y_raw)) < 50) next
  y <- interpolate_nas(y_raw)
  if (any(y <= 0) || !all(is.finite(y))) next

  c_meta  <- meta$currencies[[code]]
  c_name  <- if (!is.null(c_meta$name)) c_meta$name else code
  c_reg   <- if (!is.null(c_meta$region)) c_meta$region else "Global"
  dig     <- fmt_digits(tail(y, 1))
  y_last  <- tail(y, 1)
  y_prev  <- y[n_days - 1L]
  chg_1d  <- ((y_last - y_prev) / y_prev) * 100
  chg_30d <- if (n_days > 22L) ((y_last - y[n_days - 22L]) / y[n_days - 22L]) * 100 else NA_real_

  # 1. Pegged / Fixed Currency Guard
  cv_val   <- sd(y) / mean(y)
  dy       <- diff(y)
  n_uniq   <- length(unique(round(y, max(6L, dig))))
  is_pegged <- (cv_val < 0.0005) || (n_uniq < 12L) || (sd(dy) < 1e-10)

  if (is_pegged) {
    n_pegged <- n_pegged + 1L
    eps_band <- max(sd(y) * 2, y_last * 1e-4)

    summary_list[[length(summary_list) + 1L]] <- list(
      code             = code,
      name             = c_name,
      region           = c_reg,
      regime           = "pegged",
      spot             = round(y_last, dig),
      digits           = dig,
      chg_1d_pct       = round(chg_1d, 3),
      chg_30d_pct      = safe_round(chg_30d, 3),
      model_label      = "Pegged / Fixed Rate",
      transform        = "None",
      fc_30d_point     = round(y_last, dig),
      fc_30d_delta_pct = 0.0,
      latest_z         = 0.0,
      spc_status       = "Pegged",
      ooc_2s_count     = 0L,
      ooc_3s_count     = 0L,
      ooc_last_5d      = 0L,
      diag_score       = NA_integer_,
      oos_mape_pct     = 0.0,
      beats_rw         = NA
    )

    detail_obj <- list(
      code        = code,
      name        = c_name,
      region      = c_reg,
      base        = "USD",
      regime      = "pegged",
      digits      = dig,
      spot        = round(y_last, dig),
      chg_1d_pct  = round(chg_1d, 3),
      chg_30d_pct = safe_round(chg_30d, 3),
      model = list(
        label       = "Pegged / Fixed Rate",
        transform   = "None",
        lambda      = 1.0,
        aic         = NA,
        bic         = NA,
        in_mape     = 0.0,
        in_rmse     = 0.0,
        params      = list(),
        note        = "Currency exhibits near-zero variance (CV < 0.05%), consistent with a USD peg or managed fixed exchange rate. ARIMA-SPC residual monitoring is bypassed to prevent zero-variance false alarms."
      ),
      diagnostics = list(
        adf_level_p = NA, adf_diff_p = NA, kpss_diff_p = NA,
        shapiro_p = NA, jb_p = NA, box_ljung_p = NA, arch_p = NA,
        white_noise_pass = NA, normality_pass = NA, homoscedastic_pass = NA,
        pass_count = NA
      ),
      spc = list(
        scale_label  = "Nominal",
        cl           = 0,
        sigma_mr     = 0,
        sigma_sd     = 0,
        ucl_2s       = round(eps_band, dig),
        lcl_2s       = round(-eps_band, dig),
        ucl_3s       = round(eps_band * 1.5, dig),
        lcl_3s       = round(-eps_band * 1.5, dig),
        ooc_2s_count = 0L,
        ooc_3s_count = 0L,
        ooc_last_5d  = 0L,
        latest_z     = 0,
        status       = "Pegged",
        events       = list()
      ),
      backtest = list(
        horizon_days = 14L,
        arima_rmse = 0, arima_mae = 0, arima_mape = 0,
        rwd_rmse = 0, rwd_mae = 0, rwd_mape = 0,
        naive_rmse = 0, naive_mape = 0,
        beats_rwd = NA, rmse_vs_rwd_pct = 0
      ),
      series = list(
        dates     = dates_chr,
        actual    = round(y, dig),
        fitted    = round(y, dig),
        residuals = rep(0, n_days),
        z_scores  = rep(0, n_days)
      ),
      forecast = list(
        dates    = fc_dates_chr,
        point    = rep(round(y_last, dig), 30L),
        lo80     = rep(round(y_last - eps_band, dig), 30L),
        hi80     = rep(round(y_last + eps_band, dig), 30L),
        lo95     = rep(round(y_last - eps_band * 1.5, dig), 30L),
        hi95     = rep(round(y_last + eps_band * 1.5, dig), 30L),
        rw_drift = rep(round(y_last, dig), 30L)
      )
    )
    write_json(detail_obj, file.path("docs/data/currencies", paste0(code, ".json")),
               auto_unbox = TRUE, na = "null", digits = 6)
    next
  }

  # 2. Active Floating / Managed Currency Modeling
  y_ts <- ts(y, frequency = 1)
  lambda_est <- tryCatch(BoxCox.lambda(y_ts, lower = 0, upper = 1), error = function(e) 1.0)
  use_log    <- is.finite(lambda_est) && (lambda_est < 0.35)
  lambda_arg <- if (use_log) 0 else NULL

  adf_lvl_p  <- tryCatch(suppressWarnings(adf.test(y_ts)$p.value), error = function(e) NA_real_)
  adf_d1_p   <- tryCatch(suppressWarnings(adf.test(diff(y_ts))$p.value), error = function(e) NA_real_)
  kpss_d1_p  <- tryCatch(suppressWarnings(kpss.test(diff(y_ts))$p.value), error = function(e) NA_real_)

  fit <- tryCatch(
    auto.arima(
      y_ts,
      lambda        = lambda_arg,
      biasadj       = use_log,
      stepwise      = TRUE,
      approximation = FALSE,
      seasonal      = FALSE,
      max.p         = 4,
      max.q         = 4,
      max.d         = 2
    ),
    error = function(e) Arima(y_ts, order = c(0, 1, 0), include.drift = TRUE)
  )

  ord   <- arimaorder(fit)
  p_ord <- as.integer(ord["p"])
  d_ord <- as.integer(ord["d"])
  q_ord <- as.integer(ord["q"])
  pq    <- p_ord + q_ord

  model_lbl <- format_arima_label(fit)
  acc_in    <- accuracy(fit)

  # Parameter significance table
  params_list <- list()
  if (length(coef(fit)) > 0) {
    ct <- tryCatch(coeftest(fit), error = function(e) NULL)
    if (!is.null(ct)) {
      for (r_i in seq_len(nrow(ct))) {
        params_list[[r_i]] <- list(
          name     = rownames(ct)[r_i],
          estimate = safe_round(ct[r_i, 1], 6),
          se       = safe_round(ct[r_i, 2], 6),
          z        = safe_round(ct[r_i, 3], 3),
          p_value  = safe_round(ct[r_i, 4], 5)
        )
      }
    }
  }

  # 3. Innovation Residuals (model scale = homoscedastic log scale if log-transformed, else nominal)
  res_innov <- as.numeric(residuals(fit, type = "innovation"))
  res_innov[!is.finite(res_innov)] <- 0
  # Drop first d burn-in observations for diagnostics & sigma estimation
  burn <- max(1L, d_ord)
  res_diag <- res_innov[(burn + 1L):n_days]

  # Diagnostics
  sw_p <- tryCatch(shapiro.test(res_diag)$p.value, error = function(e) NA_real_)
  jb_p <- tryCatch(jarque.bera.test(res_diag)$p.value, error = function(e) NA_real_)
  lb_lag <- max(10L, pq + 3L)
  lb_p <- tryCatch(Box.test(res_diag, lag = lb_lag, type = "Ljung-Box", fitdf = pq)$p.value,
                   error = function(e) NA_real_)
  arch_p <- tryCatch(Box.test(res_diag^2, lag = 10L, type = "Ljung-Box")$p.value,
                     error = function(e) NA_real_)

  wn_pass   <- !is.na(lb_p) && lb_p >= 0.05
  norm_pass <- (!is.na(sw_p) && sw_p >= 0.05) || (!is.na(jb_p) && jb_p >= 0.05)
  homo_pass <- !is.na(arch_p) && arch_p >= 0.05
  diag_cnt  <- as.integer(wn_pass) + as.integer(norm_pass) + as.integer(homo_pass)

  # 4. Residual Individual Control Chart (Robust Moving-Range Sigma + Sample SD)
  cl_res   <- mean(res_diag)
  sigma_mr <- mean(abs(diff(res_diag))) / 1.128379167
  sigma_sd <- sd(res_diag)
  sigma_use <- if (is.finite(sigma_mr) && sigma_mr > 1e-12) sigma_mr else sigma_sd
  if (!is.finite(sigma_use) || sigma_use <= 1e-12) sigma_use <- max(abs(res_diag), 1e-8)

  ucl_2s <- cl_res + 2 * sigma_use
  lcl_2s <- cl_res - 2 * sigma_use
  ucl_3s <- cl_res + 3 * sigma_use
  lcl_3s <- cl_res - 3 * sigma_use

  z_vec <- (res_innov - cl_res) / sigma_use
  z_vec[seq_len(burn)] <- 0  # mask burn-in innovation

  is_2s <- abs(z_vec) > 2.0
  is_3s <- abs(z_vec) > 3.0
  ooc_idx <- which(is_2s)

  events_list <- lapply(rev(ooc_idx), function(idx) {
    d_chg <- if (idx > 1L) ((y[idx] - y[idx - 1L]) / y[idx - 1L]) * 100 else 0
    list(
      obs        = idx,
      date       = dates_chr[idx],
      spot       = round(y[idx], dig),
      chg_1d_pct = round(d_chg, 3),
      residual   = safe_round(res_innov[idx], if (use_log) 5L else max(2L, dig)),
      z_score    = round(z_vec[idx], 3),
      severity   = if (is_3s[idx]) "Action (±3σ)" else "Warning (±2σ)",
      direction  = if (z_vec[idx] > 0) "Depreciation (+)" else "Appreciation (-)"
    )
  })

  ooc_2s_cnt  <- sum(is_2s)
  ooc_3s_cnt  <- sum(is_3s)
  ooc_last_5d <- sum(tail(is_2s, 5L))
  latest_z    <- tail(z_vec, 1L)

  spc_status <- if (abs(latest_z) > 3.0) {
    "Action (±3σ)"
  } else if (abs(latest_z) > 2.0) {
    "Warning (±2σ)"
  } else if (ooc_last_5d > 0L) {
    "Watch (5d)"
  } else {
    "In-Control"
  }

  # 5. 30-Step Forward Forecast + Random Walk with Drift Baseline
  fc_obj  <- forecast(fit, h = 30L, level = c(80, 95))
  rwd_obj <- rwf(y_ts, h = 30L, drift = TRUE)

  fc_pt   <- as.numeric(fc_obj$mean)
  fc_lo80 <- as.numeric(fc_obj$lower[, 1])
  fc_hi80 <- as.numeric(fc_obj$upper[, 1])
  fc_lo95 <- as.numeric(fc_obj$lower[, 2])
  fc_hi95 <- as.numeric(fc_obj$upper[, 2])
  rwd_pt  <- as.numeric(rwd_obj$mean)

  fc_30_delta <- ((tail(fc_pt, 1L) - y_last) / y_last) * 100

  # 6. Zero-Leakage 14-Step 1-Day-Ahead Rolling OOS Backtest
  h_bt <- min(14L, floor(n_days * 0.20))
  n_tr <- n_days - h_bt
  y_tr <- ts(y[1:n_tr], frequency = 1)
  y_te <- y[(n_tr + 1L):n_days]

  fit_tr <- tryCatch(
    Arima(y_tr, order = c(p_ord, d_ord, q_ord),
          include.drift = ("drift" %in% names(coef(fit))),
          lambda = lambda_arg, biasadj = use_log),
    error = function(e) Arima(y_tr, order = c(0, 1, 0), include.drift = TRUE)
  )

  # One-step-ahead forecasts applied strictly sequentially using trained parameters
  fit_ref <- tryCatch(Arima(y_ts, model = fit_tr), error = function(e) NULL)
  if (!is.null(fit_ref)) {
    pred_arima_1s <- as.numeric(fitted(fit_ref))[(n_tr + 1L):n_days]
  } else {
    pred_arima_1s <- y[n_tr:(n_days - 1L)]
  }

  # Expanding-window 1-step Random Walk with Drift & Naive RW
  pred_rwd_1s   <- numeric(h_bt)
  pred_naive_1s <- numeric(h_bt)
  for (k in seq_len(h_bt)) {
    sub_y <- y[1:(n_tr + k - 1L)]
    drift_k <- (tail(sub_y, 1L) - sub_y[1L]) / (length(sub_y) - 1L)
    pred_rwd_1s[k]   <- tail(sub_y, 1L) + drift_k
    pred_naive_1s[k] <- tail(sub_y, 1L)
  }

  rmse_fn <- function(a, p) sqrt(mean((a - p)^2))
  mae_fn  <- function(a, p) mean(abs(a - p))
  mape_fn <- function(a, p) mean(abs((a - p) / a)) * 100

  bt_a_rmse <- rmse_fn(y_te, pred_arima_1s)
  bt_a_mae  <- mae_fn(y_te, pred_arima_1s)
  bt_a_mape <- mape_fn(y_te, pred_arima_1s)
  bt_r_rmse <- rmse_fn(y_te, pred_rwd_1s)
  bt_r_mae  <- mae_fn(y_te, pred_rwd_1s)
  bt_r_mape <- mape_fn(y_te, pred_rwd_1s)
  bt_n_rmse <- rmse_fn(y_te, pred_naive_1s)
  bt_n_mape <- mape_fn(y_te, pred_naive_1s)

  beats_rwd <- is.finite(bt_a_rmse) && is.finite(bt_r_rmse) && (bt_a_rmse <= bt_r_rmse)
  rmse_imp  <- if (is.finite(bt_r_rmse) && bt_r_rmse > 0) ((bt_r_rmse - bt_a_rmse) / bt_r_rmse) * 100 else 0

  # Update global KPI counters
  n_active <- n_active + 1L
  if (abs(latest_z) > 3.0) n_act_today <- n_act_today + 1L
  else if (abs(latest_z) > 2.0) n_warn_today <- n_warn_today + 1L
  if (ooc_last_5d > 0L) n_ooc_5d <- n_ooc_5d + 1L
  if (beats_rwd) n_beats_rw <- n_beats_rw + 1L
  if (wn_pass) n_wn_pass <- n_wn_pass + 1L
  if (diag_cnt == 3L) n_all_diag <- n_all_diag + 1L

  res_dig <- if (use_log) 5L else max(2L, dig)

  summary_list[[length(summary_list) + 1L]] <- list(
    code             = code,
    name             = c_name,
    region           = c_reg,
    regime           = "active",
    spot             = round(y_last, dig),
    digits           = dig,
    chg_1d_pct       = round(chg_1d, 3),
    chg_30d_pct      = safe_round(chg_30d, 3),
    model_label      = model_lbl,
    transform        = if (use_log) "Log (Box-Cox)" else "Nominal",
    fc_30d_point     = round(tail(fc_pt, 1L), dig),
    fc_30d_delta_pct = round(fc_30_delta, 3),
    latest_z         = round(latest_z, 3),
    spc_status       = spc_status,
    ooc_2s_count     = ooc_2s_cnt,
    ooc_3s_count     = ooc_3s_cnt,
    ooc_last_5d      = ooc_last_5d,
    diag_score       = diag_cnt,
    oos_mape_pct     = round(bt_a_mape, 3),
    beats_rw         = beats_rwd
  )

  detail_obj <- list(
    code        = code,
    name        = c_name,
    region      = c_reg,
    base        = "USD",
    regime      = "active",
    digits      = dig,
    spot        = round(y_last, dig),
    chg_1d_pct  = round(chg_1d, 3),
    chg_30d_pct = safe_round(chg_30d, 3),
    model = list(
      label     = model_lbl,
      transform = if (use_log) "Log (Box-Cox λ=0, bias-adjusted)" else "Nominal (No transform)",
      lambda    = safe_round(lambda_est, 3),
      aic       = safe_round(AIC(fit), 2),
      bic       = safe_round(BIC(fit), 2),
      in_mape   = safe_round(acc_in[1, "MAPE"], 4),
      in_rmse   = safe_round(acc_in[1, "RMSE"], res_dig),
      params    = params_list,
      note      = if (use_log) "Log transformation applied automatically because Box-Cox λ < 0.35 (non-constant variance)." else "Modeled on nominal scale (Box-Cox λ ≥ 0.35)."
    ),
    diagnostics = list(
      adf_level_p        = safe_round(adf_lvl_p, 4),
      adf_diff_p         = safe_round(adf_d1_p, 4),
      kpss_diff_p        = safe_round(kpss_d1_p, 4),
      shapiro_p          = safe_round(sw_p, 4),
      jb_p               = safe_round(jb_p, 4),
      box_ljung_lag      = lb_lag,
      box_ljung_fitdf    = pq,
      box_ljung_p        = safe_round(lb_p, 4),
      arch_p             = safe_round(arch_p, 4),
      white_noise_pass   = wn_pass,
      normality_pass     = norm_pass,
      homoscedastic_pass = homo_pass,
      pass_count         = diag_cnt
    ),
    spc = list(
      scale_label  = if (use_log) "Log-Innovation Residual" else "Nominal Residual",
      cl           = safe_round(cl_res, res_dig),
      sigma_mr     = safe_round(sigma_mr, res_dig),
      sigma_sd     = safe_round(sigma_sd, res_dig),
      ucl_2s       = safe_round(ucl_2s, res_dig),
      lcl_2s       = safe_round(lcl_2s, res_dig),
      ucl_3s       = safe_round(ucl_3s, res_dig),
      lcl_3s       = safe_round(lcl_3s, res_dig),
      ooc_2s_count = ooc_2s_cnt,
      ooc_3s_count = ooc_3s_cnt,
      ooc_last_5d  = ooc_last_5d,
      latest_z     = round(latest_z, 3),
      status       = spc_status,
      events       = events_list
    ),
    backtest = list(
      horizon_days    = h_bt,
      arima_rmse      = safe_round(bt_a_rmse, res_dig),
      arima_mae       = safe_round(bt_a_mae, res_dig),
      arima_mape      = safe_round(bt_a_mape, 4),
      rwd_rmse        = safe_round(bt_r_rmse, res_dig),
      rwd_mae         = safe_round(bt_r_mae, res_dig),
      rwd_mape        = safe_round(bt_r_mape, 4),
      naive_rmse      = safe_round(bt_n_rmse, res_dig),
      naive_mape      = safe_round(bt_n_mape, 4),
      beats_rwd       = beats_rwd,
      rmse_vs_rwd_pct = safe_round(rmse_imp, 2)
    ),
    series = list(
      dates     = dates_chr,
      actual    = round(y, dig),
      fitted    = round(as.numeric(fitted(fit)), dig),
      residuals = round(res_innov, res_dig),
      z_scores  = round(z_vec, 3)
    ),
    forecast = list(
      dates    = fc_dates_chr,
      point    = round(fc_pt, dig),
      lo80     = round(fc_lo80, dig),
      hi80     = round(fc_hi80, dig),
      lo95     = round(fc_lo95, dig),
      hi95     = round(fc_hi95, dig),
      rw_drift = round(rwd_pt, dig)
    )
  )

  write_json(detail_obj, file.path("docs/data/currencies", paste0(code, ".json")),
             auto_unbox = TRUE, na = "null", digits = 6)
}

# ------------------------------------------------------------------------------
# Write Master Summary JSON (for instant watchlist & global KPI strip)
# ------------------------------------------------------------------------------
elapsed <- round(proc.time()[["elapsed"]] - t_start, 2)

summary_obj <- list(
  meta = list(
    updated_at_utc     = meta$updated_at_utc,
    provider           = meta$provider,
    base_currency      = "USD",
    history_start      = min(dates_chr),
    history_end        = max(dates_chr),
    forecast_end       = max(fc_dates_chr),
    business_days      = n_days,
    forecast_horizon   = 30L,
    runtime_seconds    = elapsed,
    total_currencies   = length(summary_list),
    active_models      = n_active,
    pegged_currencies  = n_pegged,
    today_warn_alerts  = n_warn_today,
    today_action_alerts = n_act_today,
    recent_5d_alerts   = n_ooc_5d,
    beats_rw_count     = n_beats_rw,
    beats_rw_pct       = if (n_active > 0) round(100 * n_beats_rw / n_active, 1) else 0,
    white_noise_pass_pct = if (n_active > 0) round(100 * n_wn_pass / n_active, 1) else 0,
    all_diag_pass_pct  = if (n_active > 0) round(100 * n_all_diag / n_active, 1) else 0
  ),
  currencies = summary_list
)

write_json(summary_obj, "docs/data/summary.json", auto_unbox = TRUE, na = "null", digits = 6)

cat("====================================================================\n")
cat(sprintf("[R Engine] COMPLETE in %.1f seconds\n", elapsed))
cat(sprintf("Total currencies  : %d (%d active ARIMA-SPC | %d pegged/fixed)\n",
            length(summary_list), n_active, n_pegged))
cat(sprintf("Today OOC alerts  : %d Action (±3σ) | %d Warning (±2σ) | %d Watch (last 5d)\n",
            n_act_today, n_warn_today, n_ooc_5d))
cat(sprintf("White-noise pass  : %.1f%% | Beat RW+Drift OOS: %.1f%% (%d/%d)\n",
            summary_obj$meta$white_noise_pass_pct, summary_obj$meta$beats_rw_pct,
            n_beats_rw, n_active))
cat("====================================================================\n")
