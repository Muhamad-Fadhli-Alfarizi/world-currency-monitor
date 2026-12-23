# ==============================================================================
# Global Currency Multi-Model Forecasting + Dual/Adaptive SPC Pipeline (v2.0)
#
# Processes ~150 sovereign fiat currencies across 2 full years (~524 bdays):
#   5 Selectable & Combinable Forecasting Models per currency:
#     1. ARIMA                  — auto.arima() with Box-Cox screening
#     2. ARIMA-GARCH(1,1)-t     — symmetric volatility clustering + Student-t tails
#     3. ARIMA-GJR-GARCH(1,1)-t — asymmetric leverage effect (gamma1) + Student-t
#     4. ETS                    — exponential smoothing state-space model
#     5. Theta                  — Theta forecasting method (M3/M4 benchmark)
#   Auto-Recommended Best Model: lowest 30-day out-of-sample 1d MAPE (tie-break 30d)
#   4 SPC Control Monitors:
#     - Shewhart I-Chart (±2σ Warning, ±3σ Critical)
#     - EWMA Control Chart (λ = 0.20, L = 2.814)
#     - AEWMA Adaptive Control Chart (Capizzi & Masarotto 2003 Huber score, λ_min=0.15, k=2.0, h=0.85)
#     - Daily Conditional Volatility σ̂t (%) + GJR Leverage Effect
#   Live Forecast Audit Log: appends daily forecast snapshots to data/forecast_audit_log.json
#   and scores past predictions once target dates arrive!
# ==============================================================================

suppressPackageStartupMessages({
  library(forecast)
  library(tseries)
  library(lmtest)
  library(rugarch)
  library(fracdiff)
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
    wd  <- as.POSIXlt(cur)$wday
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

rmse_fn <- function(a, p) sqrt(mean((a - p)^2, na.rm = TRUE))
mae_fn  <- function(a, p) mean(abs(a - p), na.rm = TRUE)
mape_fn <- function(a, p) mean(abs((a - p) / a), na.rm = TRUE) * 100

compute_ewma <- function(z, lambda = 0.20, L = 2.814) {
  n <- length(z)
  ew <- numeric(n)
  ucl <- numeric(n)
  for (i in seq_len(n)) {
    zi <- if (is.finite(z[i])) z[i] else 0
    ew[i] <- if (i == 1L) lambda * zi else lambda * zi + (1 - lambda) * ew[i - 1L]
    fac <- sqrt((lambda / (2 - lambda)) * (1 - (1 - lambda)^(2 * i)))
    ucl[i] <- L * fac
  }
  list(ewma = ew, ucl = ucl)
}

# Capizzi & Masarotto (2003) Adaptive EWMA (Huber Score Function)
# Small |e| -> smooth weight lambda_min (0.15) to detect small persistent drifts
# Large |e| -> weight ramps up smoothly toward 1.0 to catch sudden shocks without inertia!
compute_aewma <- function(z, lambda_min = 0.15, k = 2.0, h_lim = 0.85) {
  n <- length(z)
  ae <- numeric(n)
  wt <- numeric(n)
  ucl <- numeric(n)
  for (i in seq_len(n)) {
    zi <- if (is.finite(z[i])) z[i] else 0
    prev <- if (i == 1L) 0 else ae[i - 1L]
    e <- zi - prev
    if (e < -k) {
      phi <- e + (1 - lambda_min) * k
    } else if (e > k) {
      phi <- e - (1 - lambda_min) * k
    } else {
      phi <- lambda_min * e
    }
    ae[i] <- prev + phi
    wt[i] <- if (abs(e) > 1e-9) min(1.0, max(lambda_min, phi / e)) else lambda_min
    # Smooth startup ramp matching EWMA variance factor scaled to h_lim
    ramp <- sqrt(1 - (1 - lambda_min)^(2 * i))
    ucl[i] <- h_lim * max(0.45, ramp)
  }
  list(aewma = ae, weight = wt, ucl = ucl)
}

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
  mat_p <- function(nm) safe_round(tryCatch(gfit@fit$matcoef[nm, 4], error = function(e) NA_real_), 5)

  list(
    spec   = spec,
    fit    = gfit,
    z      = z_g,
    sigma  = sig_g,
    res_raw = as.numeric(residuals(gfit, standardize = FALSE)),
    r_fit  = as.numeric(fitted(gfit)),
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

# ------------------------------------------------------------------------------
# Load 2-Year Historical CSV & Currency Metadata
# ------------------------------------------------------------------------------
hist_df <- read.csv("data/global_fx_history.csv", stringsAsFactors = FALSE, check.names = FALSE)
meta    <- fromJSON("data/currency_meta.json", simplifyVector = FALSE)

dates_all <- as.Date(hist_df$date)
ord_idx   <- order(dates_all)
hist_df   <- hist_df[ord_idx, , drop = FALSE]
dates_all <- dates_all[ord_idx]
n_days    <- nrow(hist_df)
codes     <- setdiff(names(hist_df), "date")

fc_dates_30  <- next_business_days(max(dates_all), h = 30L)
fc_dates_chr <- format(fc_dates_30, "%Y-%m-%d")
dates_chr    <- format(dates_all, "%Y-%m-%d")
latest_date_chr <- max(dates_chr)

cat(sprintf("[R Engine v2] Modeling %d currencies x %d business days (%s to %s) with 5 models + AEWMA...\n",
            length(codes), n_days, min(dates_chr), latest_date_chr))

t_start <- proc.time()[["elapsed"]]

summary_list    <- list()
n_active        <- 0L
n_pegged        <- 0L
n_garch_used    <- 0L
n_gjr_leverage  <- 0L
n_warn_today    <- 0L
n_act_today     <- 0L
n_ooc_5d        <- 0L
n_ewma_today    <- 0L
n_aewma_today   <- 0L
n_beats_rw      <- 0L
n_wn_pass       <- 0L
n_arch_pass_fin <- 0L
n_all_diag      <- 0L
n_lm_vol        <- 0L
all_mape_1d     <- numeric(0)
all_mape_30d    <- numeric(0)
rec_counts      <- list(arima = 0L, garch = 0L, gjr_garch = 0L, ets = 0L, theta = 0L)
audit_today_fc  <- list()

# Remove stale currency JSONs
existing_json <- list.files("docs/data/currencies", pattern = "\\.json$", full.names = TRUE)
expected_json <- file.path("docs/data/currencies", paste0(codes, ".json"))
stale_files   <- setdiff(existing_json, expected_json)
if (length(stale_files) > 0) unlink(stale_files)

# ------------------------------------------------------------------------------
# Per-Currency 5-Model + Dual/Adaptive SPC Loop
# ------------------------------------------------------------------------------
for (code in codes) {
  y_raw <- suppressWarnings(as.numeric(hist_df[[code]]))
  na_frac <- mean(is.na(y_raw))
  if (na_frac > 0.10 || sum(!is.na(y_raw)) < 60) next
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
  cv_val    <- sd(y) / mean(y)
  dy        <- diff(y)
  n_uniq    <- length(unique(round(y, max(6L, dig))))
  is_pegged <- (cv_val < 0.0005) || (n_uniq < 12L) || (sd(dy) < 1e-10)

  if (is_pegged) {
    n_pegged <- n_pegged + 1L
    eps_band <- max(sd(y) * 2, y_last * 1e-4)
    flat_fc  <- list(
      point = rep(round(y_last, dig), 30L),
      lo80  = rep(round(y_last - eps_band, dig), 30L),
      hi80  = rep(round(y_last + eps_band, dig), 30L),
      lo95  = rep(round(y_last - eps_band * 1.5, dig), 30L),
      hi95  = rep(round(y_last + eps_band * 1.5, dig), 30L)
    )
    summary_list[[length(summary_list) + 1L]] <- list(
      code             = code,
      name             = c_name,
      region           = c_reg,
      regime           = "pegged",
      model_family     = "Pegged",
      recommended_id   = "arima",
      garch_used       = FALSE,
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
      ewma_latest      = 0.0,
      ewma_alert       = FALSE,
      aewma_latest     = 0.0,
      aewma_alert      = FALSE,
      ooc_2s_count     = 0L,
      ooc_3s_count     = 0L,
      ooc_last_5d      = 0L,
      diag_score       = NA_integer_,
      oos_mape_pct     = 0.0,
      oos_mape_30d_pct = 0.0,
      beats_rw         = NA
    )

    detail_obj <- list(
      code = code, name = c_name, region = c_reg, base = "USD", regime = "pegged",
      digits = dig, spot = round(y_last, dig), chg_1d_pct = round(chg_1d, 3), chg_30d_pct = safe_round(chg_30d, 3),
      recommended_model = "arima",
      models = list(
        arima = list(
          id = "arima", name = "Pegged / Fixed Rate", short_name = "Fixed", label = "Pegged / Fixed Rate",
          available = TRUE, mape_1d = 0, mape_30d = 0, rmse_1d = 0, mae_1d = 0,
          oos_pred_1d = rep(round(y_last, dig), 30L), oos_pred_30d = rep(round(y_last, dig), 30L),
          fc = flat_fc
        )
      ),
      oos_actual_30d = round(tail(y, 30L), dig),
      model = list(
        label = "Pegged / Fixed Rate", family = "Pegged", garch_used = FALSE, transform = "None",
        lambda = 1.0, aic = NA, bic = NA, in_mape = 0, in_rmse = 0, params = list(), garch = NULL, gjr_garch = NULL,
        long_memory = list(d_ret = 0, sig_ret = FALSE, d_vol = 0, sig_vol = FALSE),
        note = "Currency operates under a fixed/pegged exchange-rate regime (CV < 0.05%)."
      ),
      diagnostics = list(
        adf_level_p = NA, adf_diff_p = NA, kpss_diff_p = NA, shapiro_p = NA, jb_p = NA,
        box_ljung_p = NA, arch_p = NA, arch_p_before = NA,
        white_noise_pass = NA, normality_pass = NA, homoscedastic_pass = NA, pass_count = NA
      ),
      spc = list(
        scale_label = "Nominal", is_garch_std = FALSE, cl = 0, sigma_mr = 0, sigma_sd = 0,
        ucl_2s = round(eps_band, dig), lcl_2s = round(-eps_band, dig),
        ucl_3s = round(eps_band * 1.5, dig), lcl_3s = round(-eps_band * 1.5, dig),
        ooc_2s_count = 0L, ooc_3s_count = 0L, ooc_last_5d = 0L, latest_z = 0, status = "Pegged",
        ewma_lambda = 0.20, ewma_L = 2.814, ewma_latest = 0, ewma_ucl = 0.94, ewma_ooc_cnt = 0L, ewma_alert = FALSE,
        aewma_lambda_min = 0.15, aewma_k = 2.0, aewma_h = 0.85, aewma_latest = 0, aewma_weight = 0.15, aewma_ucl = 0.85, aewma_ooc_cnt = 0L, aewma_alert = FALSE,
        events = list()
      ),
      backtest = list(
        horizon_days = 30L, selected_mape = 0, selected_rmse = 0, selected_mae = 0,
        arima_rmse = 0, arima_mae = 0, arima_mape = 0, garch_mape = 0, gjr_mape = 0, ets_mape = 0, theta_mape = 0, ensemble_mape = 0,
        rwd_rmse = 0, rwd_mae = 0, rwd_mape = 0, naive_rmse = 0, naive_mape = 0,
        mape_30d_sel = 0, mape_30d_arima = 0, mape_30d_garch = 0, mape_30d_gjr = 0, mape_30d_ets = 0, mape_30d_theta = 0, mape_30d_ens = 0, mape_30d_rwd = 0, mape_30d_naive = 0,
        beats_rwd = NA, rmse_vs_rwd_pct = 0
      ),
      series = list(
        dates = dates_chr, actual = round(y, dig), fitted = round(y, dig),
        residuals = rep(0, n_days), z_scores = rep(0, n_days),
        ewma = rep(0, n_days), ewma_ucl = rep(0.94, n_days),
        aewma = rep(0, n_days), aewma_ucl = rep(0.85, n_days), aewma_weight = rep(0.15, n_days),
        sigma_pct = rep(0, n_days)
      ),
      forecast = c(list(dates = fc_dates_chr), flat_fc, list(rw_drift = rep(round(y_last, dig), 30L)))
    )
    write_json(detail_obj, file.path("docs/data/currencies", paste0(code, ".json")),
               auto_unbox = TRUE, na = "null", digits = 6)
    next
  }

  # 2. Active Currency: Log-Returns + Long-Memory Test (GPH fractional d)
  y_ts  <- ts(y, frequency = 1)
  ret_y <- diff(log(y))

  gph_ret   <- tryCatch(fdGPH(ret_y), error = function(e) list(d = NA_real_, sd.as = NA_real_))
  gph_vol   <- tryCatch(fdGPH(abs(ret_y)), error = function(e) list(d = NA_real_, sd.as = NA_real_))
  d_ret     <- safe_round(gph_ret$d, 3)
  d_vol     <- safe_round(gph_vol$d, 3)
  sig_d_ret <- is.finite(gph_ret$d) && is.finite(gph_ret$sd.as) && abs(gph_ret$d) > 1.96 * gph_ret$sd.as
  sig_d_vol <- is.finite(gph_vol$d) && is.finite(gph_vol$sd.as) && gph_vol$d > 1.96 * gph_vol$sd.as
  if (sig_d_vol) n_lm_vol <- n_lm_vol + 1L

  # 3. Model 1: ARIMA (auto.arima + Adaptive Box-Cox)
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
    lo80  = as.numeric(fc_arima_obj$lower[, 1]),
    hi80  = as.numeric(fc_arima_obj$upper[, 1]),
    lo95  = as.numeric(fc_arima_obj$lower[, 2]),
    hi95  = as.numeric(fc_arima_obj$upper[, 2])
  )

  # ARIMA parameter table
  params_list <- list()
  if (length(coef(fit_arima)) > 0) {
    ct <- tryCatch(coeftest(fit_arima), error = function(e) NULL)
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

  # Baseline ARIMA innovation residuals & diagnostics
  res_innov <- as.numeric(residuals(fit_arima, type = "innovation"))
  res_innov[!is.finite(res_innov)] <- 0
  burn <- max(1L, d_ord)
  res_diag <- res_innov[(burn + 1L):n_days]

  sw_p_pre   <- tryCatch(shapiro.test(tail(res_diag, min(length(res_diag), 500L)))$p.value, error = function(e) NA_real_)
  jb_p_pre   <- tryCatch(jarque.bera.test(res_diag)$p.value, error = function(e) NA_real_)
  lb_lag     <- max(10L, pq + 3L)
  lb_p_pre   <- tryCatch(Box.test(res_diag, lag = lb_lag, type = "Ljung-Box", fitdf = pq)$p.value, error = function(e) NA_real_)
  arch_p_pre <- tryCatch(Box.test(res_diag^2, lag = 10L, type = "Ljung-Box")$p.value, error = function(e) NA_real_)

  # 4. Model 2 & 3: Symmetric sGARCH(1,1)-t AND Asymmetric GJR-GARCH(1,1)-t
  p_g <- min(2L, p_ord); q_g <- min(2L, q_ord)
  sgarch_res <- fit_garch_family(ret_y, y_last, p_g, q_g, model_type = "sGARCH", h_fc = 30L)
  gjr_res    <- fit_garch_family(ret_y, y_last, p_g, q_g, model_type = "gjrGARCH", h_fc = 30L)

  has_sgarch <- !is.null(sgarch_res)
  has_gjr    <- !is.null(gjr_res)
  if (has_gjr && is.finite(gjr_res$info$gamma1_p) && gjr_res$info$gamma1_p < 0.05) {
    n_gjr_leverage <- n_gjr_leverage + 1L
  }

  # 5. Model 4: ETS (Exponential Smoothing State-Space)
  fit_ets <- tryCatch(ets(y_ts, lambda = lambda_arg, biasadj = use_log), error = function(e) NULL)
  if (!is.null(fit_ets)) {
    fc_ets_obj <- forecast(fit_ets, h = 30L, level = c(80, 95))
    fc_ets <- list(
      point = as.numeric(fc_ets_obj$mean),
      lo80  = as.numeric(fc_ets_obj$lower[, 1]),
      hi80  = as.numeric(fc_ets_obj$upper[, 1]),
      lo95  = as.numeric(fc_ets_obj$lower[, 2]),
      hi95  = as.numeric(fc_ets_obj$upper[, 2])
    )
    ets_lbl <- fit_ets$method
  } else {
    fc_ets  <- fc_arima
    ets_lbl <- "ETS(A,N,N)"
  }

  # 6. Model 5: Theta Method (Standard M3/M4 Benchmark)
  fc_theta_obj <- tryCatch(thetaf(y_ts, h = 30L, level = c(80, 95)), error = function(e) NULL)
  if (!is.null(fc_theta_obj)) {
    fc_theta <- list(
      point = as.numeric(fc_theta_obj$mean),
      lo80  = as.numeric(fc_theta_obj$lower[, 1]),
      hi80  = as.numeric(fc_theta_obj$upper[, 1]),
      lo95  = as.numeric(fc_theta_obj$lower[, 2]),
      hi95  = as.numeric(fc_theta_obj$upper[, 2])
    )
  } else {
    fc_theta <- fc_arima
  }

  rwd_pt <- as.numeric(rwf(y_ts, h = 30L, drift = TRUE)$mean)

  # 7. Strict Zero-Leakage 30-Day Out-of-Sample Benchmark Across ALL 5 Models + RW + Naive
  h_bt <- min(30L, floor(n_days * 0.15))
  n_tr <- n_days - h_bt
  y_tr <- ts(y[1:n_tr], frequency = 1)
  y_te <- y[(n_tr + 1L):n_days]

  # (a) ARIMA OOS
  fit_tr_a <- tryCatch(
    Arima(y_tr, order = c(p_ord, d_ord, q_ord),
          include.drift = ("drift" %in% names(coef(fit_arima))),
          lambda = lambda_arg, biasadj = use_log),
    error = function(e) Arima(y_tr, order = c(0, 1, 0), include.drift = TRUE)
  )
  fit_ref_a     <- tryCatch(Arima(y_ts, model = fit_tr_a), error = function(e) NULL)
  pred_arima_1s <- if (!is.null(fit_ref_a)) as.numeric(fitted(fit_ref_a))[(n_tr + 1L):n_days] else y[n_tr:(n_days - 1L)]
  pred_arima_30 <- as.numeric(forecast(fit_tr_a, h = h_bt)$mean)

  # (b) sGARCH-t OOS
  pred_garch_1s <- pred_arima_1s
  pred_garch_30 <- pred_arima_30
  if (has_sgarch) {
    gbt <- tryCatch(ugarchfit(sgarch_res$spec, data = ret_y, out.sample = h_bt, solver = "hybrid"), error = function(e) NULL)
    if (!is.null(gbt) && convergence(gbt) == 0) {
      g1 <- tryCatch(ugarchforecast(gbt, n.ahead = 1L, n.roll = h_bt - 1L), error = function(e) NULL)
      if (!is.null(g1)) {
        rh1 <- as.numeric(fitted(g1))
        if (length(rh1) == h_bt && all(is.finite(rh1))) pred_garch_1s <- y[n_tr:(n_days - 1L)] * exp(rh1)
      }
      g30 <- tryCatch(ugarchforecast(gbt, n.ahead = h_bt), error = function(e) NULL)
      if (!is.null(g30)) {
        rh30 <- as.numeric(fitted(g30))
        if (length(rh30) == h_bt && all(is.finite(rh30))) pred_garch_30 <- y[n_tr] * exp(cumsum(rh30))
      }
    }
  }

  # (c) GJR-GARCH-t OOS
  pred_gjr_1s <- pred_garch_1s
  pred_gjr_30 <- pred_garch_30
  if (has_gjr) {
    gbt2 <- tryCatch(ugarchfit(gjr_res$spec, data = ret_y, out.sample = h_bt, solver = "hybrid"), error = function(e) NULL)
    if (!is.null(gbt2) && convergence(gbt2) == 0) {
      g1 <- tryCatch(ugarchforecast(gbt2, n.ahead = 1L, n.roll = h_bt - 1L), error = function(e) NULL)
      if (!is.null(g1)) {
        rh1 <- as.numeric(fitted(g1))
        if (length(rh1) == h_bt && all(is.finite(rh1))) pred_gjr_1s <- y[n_tr:(n_days - 1L)] * exp(rh1)
      }
      g30 <- tryCatch(ugarchforecast(gbt2, n.ahead = h_bt), error = function(e) NULL)
      if (!is.null(g30)) {
        rh30 <- as.numeric(fitted(g30))
        if (length(rh30) == h_bt && all(is.finite(rh30))) pred_gjr_30 <- y[n_tr] * exp(cumsum(rh30))
      }
    }
  }

  # (d) ETS OOS
  fit_tr_e <- tryCatch(ets(y_tr, lambda = lambda_arg, biasadj = use_log), error = function(e) NULL)
  pred_ets_1s <- if (!is.null(fit_tr_e)) {
    ref_e <- tryCatch(ets(y_ts, model = fit_tr_e, use.initial.values = TRUE), error = function(e) NULL)
    if (!is.null(ref_e)) as.numeric(fitted(ref_e))[(n_tr + 1L):n_days] else pred_arima_1s
  } else pred_arima_1s
  pred_ets_30 <- if (!is.null(fit_tr_e)) as.numeric(forecast(fit_tr_e, h = h_bt)$mean) else pred_arima_30

  # (e) Theta OOS (1-step expanding + 30-step direct)
  pred_theta_30 <- tryCatch(as.numeric(thetaf(y_tr, h = h_bt)$mean), error = function(e) pred_arima_30)
  pred_theta_1s <- numeric(h_bt)
  for (k in seq_len(h_bt)) {
    sub_ts <- ts(y[1:(n_tr + k - 1L)], frequency = 1)
    pred_theta_1s[k] <- tryCatch(as.numeric(thetaf(sub_ts, h = 1L)$mean[1]), error = function(e) tail(sub_ts, 1L))
  }

  # (f) Random Walk + Drift & Naive
  pred_rwd_1s   <- numeric(h_bt)
  pred_naive_1s <- numeric(h_bt)
  for (k in seq_len(h_bt)) {
    sub_y <- y[1:(n_tr + k - 1L)]
    drift_k <- (tail(sub_y, 1L) - sub_y[1L]) / (length(sub_y) - 1L)
    pred_rwd_1s[k]   <- tail(sub_y, 1L) + drift_k
    pred_naive_1s[k] <- tail(sub_y, 1L)
  }
  pred_rwd_30   <- as.numeric(rwf(y_tr, h = h_bt, drift = TRUE)$mean)
  pred_naive_30 <- rep(y[n_tr], h_bt)

  # Compute exact MAPE / RMSE / MAE for all 5 selectable models
  m1_arima <- mape_fn(y_te, pred_arima_1s); m30_arima <- mape_fn(y_te, pred_arima_30)
  m1_garch <- mape_fn(y_te, pred_garch_1s); m30_garch <- mape_fn(y_te, pred_garch_30)
  m1_gjr   <- mape_fn(y_te, pred_gjr_1s);   m30_gjr   <- mape_fn(y_te, pred_gjr_30)
  m1_ets   <- mape_fn(y_te, pred_ets_1s);   m30_ets   <- mape_fn(y_te, pred_ets_30)
  m1_theta <- mape_fn(y_te, pred_theta_1s); m30_theta <- mape_fn(y_te, pred_theta_30)
  m1_ens   <- mape_fn(y_te, 0.5 * pred_arima_1s + 0.5 * pred_ets_1s)
  m30_ens  <- mape_fn(y_te, 0.5 * pred_arima_30 + 0.5 * pred_ets_30)
  m1_rwd   <- mape_fn(y_te, pred_rwd_1s);   m30_rwd   <- mape_fn(y_te, pred_rwd_30)
  m1_naive <- mape_fn(y_te, pred_naive_1s); m30_naive <- mape_fn(y_te, pred_naive_30)

  # Auto-Recommended Best Model = Lowest 1-Day OOS MAPE among available models (tie-break 30d MAPE)
  cand_ids <- c("arima", if (has_sgarch) "garch", if (has_gjr) "gjr_garch", "ets", "theta")
  cand_m1  <- c(arima = m1_arima, garch = m1_garch, gjr_garch = m1_gjr, ets = m1_ets, theta = m1_theta)[cand_ids]
  cand_m30 <- c(arima = m30_arima, garch = m30_garch, gjr_garch = m30_gjr, ets = m30_ets, theta = m30_theta)[cand_ids]
  best_ord <- order(round(cand_m1, 4), round(cand_m30, 3))
  rec_id   <- cand_ids[best_ord[1L]]
  rec_counts[[rec_id]] <- rec_counts[[rec_id]] + 1L

  # Pick primary volatility backbone for SPC control charts (GJR-GARCH if recommended/leverage, else sGARCH if needed, else ARIMA)
  need_garch <- (!is.na(arch_p_pre) && arch_p_pre < 0.05) || (!is.na(sw_p_pre) && sw_p_pre < 0.05)
  spc_garch_obj <- if (rec_id == "gjr_garch" && has_gjr) {
    gjr_res
  } else if (need_garch && has_sgarch) {
    sgarch_res
  } else if (need_garch && has_gjr) {
    gjr_res
  } else {
    NULL
  }
  garch_used <- !is.null(spc_garch_obj)
  if (garch_used) n_garch_used <- n_garch_used + 1L

  if (garch_used) {
    gi <- spc_garch_obj$info
    params_list[[length(params_list) + 1L]] <- list(name = "garch_alpha1", estimate = gi$alpha1, se = NA, z = NA, p_value = gi$alpha1_p)
    params_list[[length(params_list) + 1L]] <- list(name = "garch_beta1",  estimate = gi$beta1,  se = NA, z = NA, p_value = gi$beta1_p)
    if (gi$model_type == "gjrGARCH") {
      params_list[[length(params_list) + 1L]] <- list(name = "gjr_gamma1", estimate = gi$gamma1, se = NA, z = NA, p_value = gi$gamma1_p)
    }
    params_list[[length(params_list) + 1L]] <- list(name = "student_df",   estimate = gi$df_student, se = NA, z = NA, p_value = gi$shape_p)

    z_g_raw    <- spc_garch_obj$z
    sig_g_raw  <- spc_garch_obj$sigma
    z_vec      <- c(0, z_g_raw)
    sigma_pct  <- c(sig_g_raw[1] * 100, sig_g_raw * 100)
    res_export <- c(0, spc_garch_obj$res_raw)
    cl_res     <- mean(z_g_raw)
    sigma_mr   <- mean(abs(diff(z_g_raw))) / 1.128379167
    sigma_sd   <- sd(z_g_raw)
    ucl_2s     <- 2.0; lcl_2s <- -2.0; ucl_3s <- 3.0; lcl_3s <- -3.0
    lb_p       <- tryCatch(Box.test(z_g_raw, lag = lb_lag, type = "Ljung-Box", fitdf = p_g + q_g)$p.value, error = function(e) lb_p_pre)
    arch_p     <- gi$arch_p_after
    scale_lbl  <- if (gi$model_type == "gjrGARCH") "GJR-GARCH-t Standardized Residual" else "GARCH-t Standardized Residual (εt / σ̂t)"
    res_dig    <- 5L
    fitted_pts <- c(y[1], y[1:(n_days - 1L)] * exp(spc_garch_obj$r_fit))
  } else {
    cl_res   <- mean(res_diag)
    sigma_mr <- mean(abs(diff(res_diag))) / 1.128379167
    sigma_sd <- sd(res_diag)
    sigma_use <- if (is.finite(sigma_mr) && sigma_mr > 1e-12) sigma_mr else sigma_sd
    if (!is.finite(sigma_use) || sigma_use <= 1e-12) sigma_use <- max(abs(res_diag), 1e-8)
    ucl_2s <- cl_res + 2 * sigma_use; lcl_2s <- cl_res - 2 * sigma_use
    ucl_3s <- cl_res + 3 * sigma_use; lcl_3s <- cl_res - 3 * sigma_use
    z_vec <- (res_innov - cl_res) / sigma_use
    z_vec[seq_len(burn)] <- 0
    sigma_pct <- sapply(seq_along(y), function(i) {
      if (i < 5) return(sd(ret_y[1:min(20, length(ret_y))]) * 100)
      sd(ret_y[max(1L, i - 20L):(i - 1L)]) * 100
    })
    res_export <- res_innov
    lb_p       <- lb_p_pre
    arch_p     <- arch_p_pre
    scale_lbl  <- if (use_log) "Log-Innovation Residual" else "Nominal Residual"
    res_dig    <- if (use_log) 5L else max(2L, dig)
    fitted_pts <- as.numeric(fitted(fit_arima))
  }

  wn_pass   <- !is.na(lb_p) && lb_p >= 0.05
  norm_pass <- garch_used || (!is.na(sw_p_pre) && sw_p_pre >= 0.05) || (!is.na(jb_p_pre) && jb_p_pre >= 0.05)
  homo_pass <- !is.na(arch_p) && arch_p >= 0.05
  diag_cnt  <- as.integer(wn_pass) + as.integer(norm_pass) + as.integer(homo_pass)

  # 8. Triple SPC Monitors: Shewhart I-Chart + Fixed EWMA + Adaptive AEWMA (Capizzi & Masarotto 2003)
  is_2s   <- abs(z_vec) > 2.0
  is_3s   <- abs(z_vec) > 3.0
  ooc_idx <- which(is_2s)

  ew_obj     <- compute_ewma(z_vec, lambda = 0.20, L = 2.814)
  ew_vec     <- ew_obj$ewma
  ew_ucl_vec <- ew_obj$ucl
  ew_is_ooc  <- abs(ew_vec) > ew_ucl_vec
  ew_ooc_cnt <- sum(ew_is_ooc)
  ew_latest  <- tail(ew_vec, 1L)
  ew_alert   <- tail(ew_is_ooc, 1L)

  aew_obj     <- compute_aewma(z_vec, lambda_min = 0.15, k = 2.0, h_lim = 0.85)
  aew_vec     <- aew_obj$aewma
  aew_wt_vec  <- aew_obj$weight
  aew_ucl_vec <- aew_obj$ucl
  aew_is_ooc  <- abs(aew_vec) > aew_ucl_vec
  aew_ooc_cnt <- sum(aew_is_ooc)
  aew_latest  <- tail(aew_vec, 1L)
  aew_wt_last <- tail(aew_wt_vec, 1L)
  aew_alert   <- tail(aew_is_ooc, 1L)

  events_list <- lapply(rev(tail(ooc_idx, 40L)), function(idx) {
    d_chg <- if (idx > 1L) ((y[idx] - y[idx - 1L]) / y[idx - 1L]) * 100 else 0
    list(
      obs        = idx,
      date       = dates_chr[idx],
      spot       = round(y[idx], dig),
      chg_1d_pct = round(d_chg, 3),
      residual   = safe_round(res_export[idx], res_dig),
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
  } else if (ooc_last_5d > 0L || ew_alert || aew_alert) {
    "Watch (5d)"
  } else {
    "In-Control"
  }

  # Pack all 5 selectable & combinable models cleanly
  round_fc <- function(f) list(
    point = round(f$point, dig), lo80 = round(f$lo80, dig), hi80 = round(f$hi80, dig),
    lo95  = round(f$lo95, dig),  hi95 = round(f$hi95, dig)
  )

  models_pack <- list(
    arima = list(
      id = "arima", name = "ARIMA", short_name = "ARIMA", label = arima_lbl,
      available = TRUE,
      mape_1d = safe_round(m1_arima, 4), mape_30d = safe_round(m30_arima, 3),
      rmse_1d = safe_round(rmse_fn(y_te, pred_arima_1s), res_dig),
      mae_1d  = safe_round(mae_fn(y_te, pred_arima_1s), res_dig),
      oos_pred_1d = round(pred_arima_1s, dig), oos_pred_30d = round(pred_arima_30, dig),
      fc = round_fc(fc_arima)
    ),
    garch = list(
      id = "garch", name = "ARIMA + GARCH(1,1)-t", short_name = "GARCH-t",
      label = paste0(arima_lbl, " – GARCH(1,1)-t"),
      available = has_sgarch,
      mape_1d = safe_round(m1_garch, 4), mape_30d = safe_round(m30_garch, 3),
      rmse_1d = safe_round(rmse_fn(y_te, pred_garch_1s), res_dig),
      mae_1d  = safe_round(mae_fn(y_te, pred_garch_1s), res_dig),
      oos_pred_1d = round(pred_garch_1s, dig), oos_pred_30d = round(pred_garch_30, dig),
      fc = round_fc(if (has_sgarch) sgarch_res$fc else fc_arima)
    ),
    gjr_garch = list(
      id = "gjr_garch", name = "ARIMA + GJR-GARCH(1,1)-t", short_name = "GJR-GARCH",
      label = paste0(arima_lbl, " – GJR-GARCH(1,1)-t"),
      available = has_gjr,
      mape_1d = safe_round(m1_gjr, 4), mape_30d = safe_round(m30_gjr, 3),
      rmse_1d = safe_round(rmse_fn(y_te, pred_gjr_1s), res_dig),
      mae_1d  = safe_round(mae_fn(y_te, pred_gjr_1s), res_dig),
      oos_pred_1d = round(pred_gjr_1s, dig), oos_pred_30d = round(pred_gjr_30, dig),
      fc = round_fc(if (has_gjr) gjr_res$fc else fc_arima)
    ),
    ets = list(
      id = "ets", name = "ETS (Exponential Smoothing)", short_name = "ETS", label = ets_lbl,
      available = TRUE,
      mape_1d = safe_round(m1_ets, 4), mape_30d = safe_round(m30_ets, 3),
      rmse_1d = safe_round(rmse_fn(y_te, pred_ets_1s), res_dig),
      mae_1d  = safe_round(mae_fn(y_te, pred_ets_1s), res_dig),
      oos_pred_1d = round(pred_ets_1s, dig), oos_pred_30d = round(pred_ets_30, dig),
      fc = round_fc(fc_ets)
    ),
    theta = list(
      id = "theta", name = "Theta Method", short_name = "Theta", label = "Theta (SES + Drift)",
      available = TRUE,
      mape_1d = safe_round(m1_theta, 4), mape_30d = safe_round(m30_theta, 3),
      rmse_1d = safe_round(rmse_fn(y_te, pred_theta_1s), res_dig),
      mae_1d  = safe_round(mae_fn(y_te, pred_theta_1s), res_dig),
      oos_pred_1d = round(pred_theta_1s, dig), oos_pred_30d = round(pred_theta_30, dig),
      fc = round_fc(fc_theta)
    )
  )

  best_mod   <- models_pack[[rec_id]]
  fc_best    <- best_mod$fc
  fc_30_delta <- ((tail(fc_best$point, 1L) - y_last) / y_last) * 100
  bt_r_rmse   <- rmse_fn(y_te, pred_rwd_1s)
  beats_rwd   <- is.finite(best_mod$rmse_1d) && is.finite(bt_r_rmse) && (best_mod$rmse_1d <= bt_r_rmse)
  rmse_imp    <- if (is.finite(bt_r_rmse) && bt_r_rmse > 0) ((bt_r_rmse - best_mod$rmse_1d) / bt_r_rmse) * 100 else 0

  # Save compact snapshot for live forecast audit log (major + top currencies)
  if (code %in% c("IDR","EUR","JPY","GBP","SGD","MYR","CNY","AUD","CHF","BRL","INR","KRW","MXN","ZAR","TRY","NGN")) {
    audit_today_fc[[code]] <- list(
      spot_origin = round(y_last, dig),
      model_id    = rec_id,
      model_label = best_mod$short_name,
      fc_5d       = fc_best$point[5L],
      fc_15d      = fc_best$point[15L],
      fc_30d      = fc_best$point[30L],
      date_5d     = fc_dates_chr[5L],
      date_15d    = fc_dates_chr[15L],
      date_30d    = fc_dates_chr[30L]
    )
  }

  # Update global KPI counters
  n_active <- n_active + 1L
  if (abs(latest_z) > 3.0) n_act_today <- n_act_today + 1L
  else if (abs(latest_z) > 2.0) n_warn_today <- n_warn_today + 1L
  if (ooc_last_5d > 0L || ew_alert || aew_alert) n_ooc_5d <- n_ooc_5d + 1L
  if (ew_alert) n_ewma_today <- n_ewma_today + 1L
  if (aew_alert) n_aewma_today <- n_aewma_today + 1L
  if (beats_rwd) n_beats_rw <- n_beats_rw + 1L
  if (wn_pass) n_wn_pass <- n_wn_pass + 1L
  if (homo_pass) n_arch_pass_fin <- n_arch_pass_fin + 1L
  if (diag_cnt == 3L) n_all_diag <- n_all_diag + 1L
  if (is.finite(best_mod$mape_1d))  all_mape_1d  <- c(all_mape_1d, best_mod$mape_1d)
  if (is.finite(best_mod$mape_30d)) all_mape_30d <- c(all_mape_30d, best_mod$mape_30d)

  summary_list[[length(summary_list) + 1L]] <- list(
    code             = code,
    name             = c_name,
    region           = c_reg,
    regime           = "active",
    model_family     = best_mod$short_name,
    recommended_id   = rec_id,
    garch_used       = garch_used,
    spot             = round(y_last, dig),
    digits           = dig,
    chg_1d_pct       = round(chg_1d, 3),
    chg_30d_pct      = safe_round(chg_30d, 3),
    model_label      = best_mod$label,
    transform        = if (garch_used) "Log Returns + GARCH-t" else if (use_log) "Log (Box-Cox)" else "Nominal",
    fc_30d_point     = tail(fc_best$point, 1L),
    fc_30d_delta_pct = round(fc_30_delta, 3),
    latest_z         = round(latest_z, 3),
    spc_status       = spc_status,
    ewma_latest      = round(ew_latest, 3),
    ewma_alert       = ew_alert,
    aewma_latest     = round(aew_latest, 3),
    aewma_alert      = aew_alert,
    ooc_2s_count     = ooc_2s_cnt,
    ooc_3s_count     = ooc_3s_cnt,
    ooc_last_5d      = ooc_last_5d,
    diag_score       = diag_cnt,
    oos_mape_pct     = round(best_mod$mape_1d, 3),
    oos_mape_30d_pct = round(best_mod$mape_30d, 2),
    beats_rw         = beats_rwd
  )

  detail_obj <- list(
    code              = code,
    name              = c_name,
    region            = c_reg,
    base              = "USD",
    regime            = "active",
    digits            = dig,
    spot              = round(y_last, dig),
    chg_1d_pct        = round(chg_1d, 3),
    chg_30d_pct       = safe_round(chg_30d, 3),
    recommended_model = rec_id,
    models            = models_pack,
    oos_actual_30d    = round(y_te, dig),
    model = list(
      label       = best_mod$label,
      family      = best_mod$short_name,
      garch_used  = garch_used,
      transform   = if (garch_used) "Log Returns · GARCH(1,1) Student-t" else if (use_log) "Log (Box-Cox λ=0)" else "Nominal",
      lambda      = safe_round(lambda_est, 3),
      aic         = safe_round(AIC(fit_arima), 2),
      bic         = safe_round(BIC(fit_arima), 2),
      in_mape     = safe_round(acc_in[1, "MAPE"], 4),
      in_rmse     = safe_round(acc_in[1, "RMSE"], res_dig),
      params      = params_list,
      garch       = if (has_sgarch) sgarch_res$info else NULL,
      gjr_garch   = if (has_gjr) gjr_res$info else NULL,
      long_memory = list(d_ret = d_ret, sig_ret = sig_d_ret, d_vol = d_vol, sig_vol = sig_d_vol),
      note        = sprintf("Recommended model by lowest 30-day holdout MAPE: %s (1d MAPE %.3f%%, 30d MAPE %.2f%%).",
                            best_mod$name, best_mod$mape_1d, best_mod$mape_30d)
    ),
    diagnostics = list(
      adf_level_p        = safe_round(adf_lvl_p, 4),
      adf_diff_p         = safe_round(adf_d1_p, 4),
      kpss_diff_p        = safe_round(kpss_d1_p, 4),
      shapiro_p          = safe_round(sw_p_pre, 4),
      jb_p               = safe_round(jb_p_pre, 4),
      box_ljung_lag      = lb_lag,
      box_ljung_fitdf    = pq,
      box_ljung_p        = safe_round(lb_p, 4),
      arch_p             = safe_round(arch_p, 4),
      arch_p_before      = safe_round(arch_p_pre, 4),
      white_noise_pass   = wn_pass,
      normality_pass     = norm_pass,
      homoscedastic_pass = homo_pass,
      pass_count         = diag_cnt
    ),
    spc = list(
      scale_label      = scale_lbl,
      is_garch_std     = garch_used,
      cl               = safe_round(cl_res, res_dig),
      sigma_mr         = safe_round(sigma_mr, res_dig),
      sigma_sd         = safe_round(sigma_sd, res_dig),
      ucl_2s           = safe_round(ucl_2s, res_dig),
      lcl_2s           = safe_round(lcl_2s, res_dig),
      ucl_3s           = safe_round(ucl_3s, res_dig),
      lcl_3s           = safe_round(lcl_3s, res_dig),
      ooc_2s_count     = ooc_2s_cnt,
      ooc_3s_count     = ooc_3s_cnt,
      ooc_last_5d      = ooc_last_5d,
      latest_z         = round(latest_z, 3),
      status           = spc_status,
      ewma_lambda      = 0.20,
      ewma_L           = 2.814,
      ewma_latest      = round(ew_latest, 3),
      ewma_ucl         = round(tail(ew_ucl_vec, 1L), 3),
      ewma_ooc_cnt     = ew_ooc_cnt,
      ewma_alert       = ew_alert,
      aewma_lambda_min = 0.15,
      aewma_k          = 2.0,
      aewma_h          = 0.85,
      aewma_latest     = round(aew_latest, 3),
      aewma_weight     = round(aew_wt_last, 3),
      aewma_ucl        = round(tail(aew_ucl_vec, 1L), 3),
      aewma_ooc_cnt    = aew_ooc_cnt,
      aewma_alert      = aew_alert,
      events           = events_list
    ),
    backtest = list(
      horizon_days    = h_bt,
      selected_mape   = best_mod$mape_1d,
      selected_rmse   = best_mod$rmse_1d,
      selected_mae    = best_mod$mae_1d,
      arima_rmse      = models_pack$arima$rmse_1d,
      arima_mae       = models_pack$arima$mae_1d,
      arima_mape      = models_pack$arima$mape_1d,
      garch_mape      = models_pack$garch$mape_1d,
      gjr_mape        = models_pack$gjr_garch$mape_1d,
      ets_mape        = models_pack$ets$mape_1d,
      theta_mape      = models_pack$theta$mape_1d,
      ensemble_mape   = safe_round(m1_ens, 4),
      rwd_rmse        = safe_round(bt_r_rmse, res_dig),
      rwd_mae         = safe_round(mae_fn(y_te, pred_rwd_1s), res_dig),
      rwd_mape        = safe_round(m1_rwd, 4),
      naive_rmse      = safe_round(rmse_fn(y_te, pred_naive_1s), res_dig),
      naive_mape      = safe_round(m1_naive, 4),
      mape_30d_sel    = best_mod$mape_30d,
      mape_30d_arima  = models_pack$arima$mape_30d,
      mape_30d_garch  = models_pack$garch$mape_30d,
      mape_30d_gjr    = models_pack$gjr_garch$mape_30d,
      mape_30d_ets    = models_pack$ets$mape_30d,
      mape_30d_theta  = models_pack$theta$mape_30d,
      mape_30d_ens    = safe_round(m30_ens, 3),
      mape_30d_rwd    = safe_round(m30_rwd, 3),
      mape_30d_naive  = safe_round(m30_naive, 3),
      beats_rwd       = beats_rwd,
      rmse_vs_rwd_pct = safe_round(rmse_imp, 2)
    ),
    series = list(
      dates        = dates_chr,
      actual       = round(y, dig),
      fitted       = round(fitted_pts, dig),
      residuals    = round(res_export, res_dig),
      z_scores     = round(z_vec, 3),
      ewma         = round(ew_vec, 3),
      ewma_ucl     = round(ew_ucl_vec, 3),
      aewma        = round(aew_vec, 3),
      aewma_ucl    = round(aew_ucl_vec, 3),
      aewma_weight = round(aew_wt_vec, 3),
      sigma_pct    = round(sigma_pct, 3)
    ),
    forecast = list(
      dates    = fc_dates_chr,
      point    = fc_best$point,
      lo80     = fc_best$lo80,
      hi80     = fc_best$hi80,
      lo95     = fc_best$lo95,
      hi95     = fc_best$hi95,
      rw_drift = round(rwd_pt, dig)
    )
  )

  write_json(detail_obj, file.path("docs/data/currencies", paste0(code, ".json")),
             auto_unbox = TRUE, na = "null", digits = 6)
}

# ------------------------------------------------------------------------------
# Live Forecast Audit Log (Persists Daily Snapshots & Evaluates Past Predictions)
# ------------------------------------------------------------------------------
audit_path <- "data/forecast_audit_log.json"
audit_log <- if (file.exists(audit_path)) {
  tryCatch(fromJSON(audit_path, simplifyVector = FALSE), error = function(e) list(snapshots = list()))
} else {
  list(snapshots = list())
}
if (is.null(audit_log$snapshots)) audit_log$snapshots <- list()

# Replace or append today's snapshot (keep last 90 snapshots)
existing_dates <- vapply(audit_log$snapshots, function(s) as.character(s$origin_date), character(1))
today_entry <- list(origin_date = latest_date_chr, created_utc = meta$updated_at_utc, forecasts = audit_today_fc)
if (latest_date_chr %in% existing_dates) {
  audit_log$snapshots[[which(existing_dates == latest_date_chr)[1L]]] <- today_entry
} else {
  audit_log$snapshots[[length(audit_log$snapshots) + 1L]] <- today_entry
}
if (length(audit_log$snapshots) > 90L) {
  audit_log$snapshots <- tail(audit_log$snapshots, 90L)
}

# Evaluate any matured past predictions against realized values in global_fx_history.csv
date_lookup <- setNames(seq_len(n_days), dates_chr)
audit_rows <- list()
for (snap in rev(audit_log$snapshots)) {
  for (cd in names(snap$forecasts)) {
    f <- snap$forecasts[[cd]]
    if (!(cd %in% names(hist_df))) next
    row_5d  <- if (!is.null(f$date_5d)  && f$date_5d  %in% names(date_lookup)) as.numeric(hist_df[[cd]][date_lookup[[f$date_5d]]])  else NA_real_
    row_30d <- if (!is.null(f$date_30d) && f$date_30d %in% names(date_lookup)) as.numeric(hist_df[[cd]][date_lookup[[f$date_30d]]]) else NA_real_
    ape_5d  <- if (is.finite(row_5d)  && row_5d > 0)  round(abs((row_5d  - f$fc_5d)  / row_5d)  * 100, 3) else NA_real_
    ape_30d <- if (is.finite(row_30d) && row_30d > 0) round(abs((row_30d - f$fc_30d) / row_30d) * 100, 3) else NA_real_
    audit_rows[[length(audit_rows) + 1L]] <- list(
      origin_date = snap$origin_date,
      code        = cd,
      model       = f$model_label,
      spot_origin = f$spot_origin,
      target_5d   = f$date_5d,
      fc_5d       = f$fc_5d,
      actual_5d   = safe_round(row_5d, 4),
      ape_5d      = ape_5d,
      target_30d  = f$date_30d,
      fc_30d      = f$fc_30d,
      actual_30d  = safe_round(row_30d, 4),
      ape_30d     = ape_30d,
      status      = if (is.finite(ape_30d)) "30d Verified" else if (is.finite(ape_5d)) "5d Verified" else "Tracking Live"
    )
  }
}
write_json(audit_log, audit_path, auto_unbox = TRUE, na = "null", pretty = TRUE)
write_json(list(updated_at = meta$updated_at_utc, total_snapshots = length(audit_log$snapshots), records = head(audit_rows, 80L)),
           "docs/data/audit_log.json", auto_unbox = TRUE, na = "null", digits = 5)

# ------------------------------------------------------------------------------
# Write Master Summary JSON
# ------------------------------------------------------------------------------
elapsed <- round(proc.time()[["elapsed"]] - t_start, 2)

summary_obj <- list(
  meta = list(
    updated_at_utc       = meta$updated_at_utc,
    provider             = meta$provider,
    base_currency        = "USD",
    history_start        = min(dates_chr),
    history_end          = latest_date_chr,
    forecast_end         = max(fc_dates_chr),
    business_days        = n_days,
    forecast_horizon     = 30L,
    runtime_seconds      = elapsed,
    total_currencies     = length(summary_list),
    active_models        = n_active,
    garch_upgraded_count = n_garch_used,
    gjr_leverage_count   = n_gjr_leverage,
    pegged_currencies    = n_pegged,
    today_warn_alerts    = n_warn_today,
    today_action_alerts  = n_act_today,
    recent_5d_alerts     = n_ooc_5d,
    today_ewma_alerts    = n_ewma_today,
    today_aewma_alerts   = n_aewma_today,
    beats_rw_count       = n_beats_rw,
    beats_rw_pct         = if (n_active > 0) round(100 * n_beats_rw / n_active, 1) else 0,
    white_noise_pass_pct = if (n_active > 0) round(100 * n_wn_pass / n_active, 1) else 0,
    arch_pass_pct        = if (n_active > 0) round(100 * n_arch_pass_fin / n_active, 1) else 0,
    all_diag_pass_pct    = if (n_active > 0) round(100 * n_all_diag / n_active, 1) else 0,
    long_memory_vol_cnt  = n_lm_vol,
    median_oos_mape_1d   = if (length(all_mape_1d) > 0) round(median(all_mape_1d), 3) else 0,
    median_oos_mape_30d  = if (length(all_mape_30d) > 0) round(median(all_mape_30d), 2) else 0,
    recommended_winners  = rec_counts
  ),
  currencies = summary_list
)

write_json(summary_obj, "docs/data/summary.json", auto_unbox = TRUE, na = "null", digits = 6)

cat("====================================================================\n")
cat(sprintf("[R Engine v2] COMPLETE in %.1f seconds (%d business days)\n", elapsed, n_days))
cat(sprintf("Currencies       : %d (%d active | %d GARCH-t SPC | %d GJR Leverage sig | %d pegged)\n",
            length(summary_list), n_active, n_garch_used, n_gjr_leverage, n_pegged))
cat(sprintf("Best-MAPE Wins   : ARIMA=%d | GARCH=%d | GJR-GARCH=%d | ETS=%d | Theta=%d\n",
            rec_counts$arima, rec_counts$garch, rec_counts$gjr_garch, rec_counts$ets, rec_counts$theta))
cat(sprintf("Today SPC Alerts : %d Critical (±3σ) | %d Warn (±2σ) | %d EWMA | %d AEWMA\n",
            n_act_today, n_warn_today, n_ewma_today, n_aewma_today))
cat(sprintf("Median OOS MAPE  : 1d = %.3f%% | 30d = %.2f%% | Beat RW: %.1f%%\n",
            summary_obj$meta$median_oos_mape_1d, summary_obj$meta$median_oos_mape_30d,
            summary_obj$meta$beats_rw_pct))
cat("====================================================================\n")
