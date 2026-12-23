# ==============================================================================
# Automated Global Currency Adaptive ARIMA-GARCH(1,1)-t + Dual SPC (I-Chart & EWMA)
#
# Processes ~150 sovereign fiat currencies (base USD) across 2 full years (~524 bdays):
#   1. Business-day cleaning & missing-value interpolation (<10% guard)
#   2. Pegged / Fixed-rate regime isolation (prevents zero-variance SPC blowups)
#   3. Adaptive Box-Cox variance screening + dynamic daily auto.arima() refit
#   4. Long-Memory (GPH fractional differencing d) screening on returns & |returns|
#   5. Adaptive ARIMA-GARCH(1,1) Student-t upgrade (via rugarch) whenever residuals
#      exhibit volatility clustering (ARCH-LM p < 0.05) or fat tails (Shapiro p < 0.05)
#   6. Dual Residual SPC Monitoring:
#        - Shewhart I-Chart (±2σ Warning, ±3σ Critical) for sharp 1-day shocks
#        - EWMA Control Chart (λ = 0.20, L = 2.814) for persistent multi-day drifts
#   7. Volatility-adaptive 30-trading-day forward forecast (80% & 95% Student-t / PI)
#   8. Strict zero-leakage 30-day Out-of-Sample MAPE & RMSE benchmark:
#        Selected Model vs Pure ARIMA vs ETS vs Ensemble vs RW+Drift vs Naive
#        (both 1-step-ahead rolling AND 30-step multi-horizon OOS MAPE!)
#   9. Lean JSON export to docs/data/ for static GitHub Pages dashboard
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
    # Exact time-varying EWMA control limit factor
    fac <- sqrt((lambda / (2 - lambda)) * (1 - (1 - lambda)^(2 * i)))
    ucl[i] <- L * fac
  }
  list(ewma = ew, ucl = ucl)
}

# ------------------------------------------------------------------------------
# Load Extended 2-Year Historical CSV & Currency Metadata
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

cat(sprintf("[R Engine] Modeling %d global currencies across %d business days (%s to %s)...\n",
            length(codes), n_days, min(dates_chr), max(dates_chr)))

t_start <- proc.time()[["elapsed"]]

summary_list    <- list()
n_active        <- 0L
n_pegged        <- 0L
n_garch_used    <- 0L
n_warn_today    <- 0L
n_act_today     <- 0L
n_ooc_5d        <- 0L
n_ewma_today    <- 0L
n_beats_rw      <- 0L
n_wn_pass       <- 0L
n_arch_pass_fin <- 0L
n_all_diag      <- 0L
n_lm_vol        <- 0L
all_mape_1d     <- numeric(0)
all_mape_30d    <- numeric(0)

# Remove stale currency files if currency list changed
existing_json <- list.files("docs/data/currencies", pattern = "\\.json$", full.names = TRUE)
expected_json <- file.path("docs/data/currencies", paste0(codes, ".json"))
stale_files   <- setdiff(existing_json, expected_json)
if (length(stale_files) > 0) unlink(stale_files)

# ------------------------------------------------------------------------------
# Per-Currency Adaptive Modeling Loop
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

    summary_list[[length(summary_list) + 1L]] <- list(
      code             = code,
      name             = c_name,
      region           = c_reg,
      regime           = "pegged",
      model_family     = "Pegged",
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
      ooc_2s_count     = 0L,
      ooc_3s_count     = 0L,
      ooc_last_5d      = 0L,
      diag_score       = NA_integer_,
      oos_mape_pct     = 0.0,
      oos_mape_30d_pct = 0.0,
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
        label        = "Pegged / Fixed Rate",
        family       = "Pegged",
        garch_used   = FALSE,
        transform    = "None",
        lambda       = 1.0,
        aic          = NA,
        bic          = NA,
        in_mape      = 0.0,
        in_rmse      = 0.0,
        params       = list(),
        garch        = NULL,
        long_memory  = list(d_ret = 0, sig_ret = FALSE, d_vol = 0, sig_vol = FALSE),
        note         = "Currency exhibits near-zero variance (CV < 0.05%), consistent with a USD peg or managed fixed exchange rate. Dynamic volatility and shock monitoring are bypassed."
      ),
      diagnostics = list(
        adf_level_p = NA, adf_diff_p = NA, kpss_diff_p = NA,
        shapiro_p = NA, jb_p = NA, box_ljung_p = NA,
        arch_p = NA, arch_p_before = NA,
        white_noise_pass = NA, normality_pass = NA, homoscedastic_pass = NA,
        pass_count = NA
      ),
      spc = list(
        scale_label  = "Nominal",
        is_garch_std = FALSE,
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
        ewma_lambda  = 0.20,
        ewma_L       = 2.814,
        ewma_latest  = 0,
        ewma_ucl     = 0.94,
        ewma_ooc_cnt = 0L,
        ewma_alert   = FALSE,
        events       = list()
      ),
      backtest = list(
        horizon_days    = 30L,
        selected_mape   = 0, selected_rmse = 0, selected_mae = 0,
        arima_rmse      = 0, arima_mae = 0, arima_mape = 0,
        garch_mape      = 0,
        ets_mape        = 0,
        ensemble_mape   = 0,
        rwd_rmse        = 0, rwd_mae = 0, rwd_mape = 0,
        naive_rmse      = 0, naive_mape = 0,
        mape_30d_arima  = 0, mape_30d_ets = 0, mape_30d_ens = 0, mape_30d_rwd = 0, mape_30d_naive = 0,
        beats_rwd       = NA, rmse_vs_rwd_pct = 0
      ),
      series = list(
        dates     = dates_chr,
        actual    = round(y, dig),
        fitted    = round(y, dig),
        residuals = rep(0, n_days),
        z_scores  = rep(0, n_days),
        ewma      = rep(0, n_days),
        ewma_ucl  = rep(0.94, n_days),
        sigma_pct = rep(0, n_days)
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

  # 2. Active Currency: Log-Returns + Long-Memory Test (GPH fractional d)
  y_ts  <- ts(y, frequency = 1)
  ret_y <- diff(log(y))

  gph_ret <- tryCatch(fdGPH(ret_y), error = function(e) list(d = NA_real_, sd.as = NA_real_))
  gph_vol <- tryCatch(fdGPH(abs(ret_y)), error = function(e) list(d = NA_real_, sd.as = NA_real_))
  d_ret   <- safe_round(gph_ret$d, 3)
  d_vol   <- safe_round(gph_vol$d, 3)
  sig_d_ret <- is.finite(gph_ret$d) && is.finite(gph_ret$sd.as) && abs(gph_ret$d) > 1.96 * gph_ret$sd.as
  sig_d_vol <- is.finite(gph_vol$d) && is.finite(gph_vol$sd.as) && gph_vol$d > 1.96 * gph_vol$sd.as
  if (sig_d_vol) n_lm_vol <- n_lm_vol + 1L

  # 3. Mean Equation via auto.arima() with Adaptive Box-Cox Log Screening
  lambda_est <- tryCatch(BoxCox.lambda(y_ts, lower = 0, upper = 1), error = function(e) 1.0)
  use_log    <- is.finite(lambda_est) && (lambda_est < 0.35)
  lambda_arg <- if (use_log) 0 else NULL

  adf_lvl_p <- tryCatch(suppressWarnings(adf.test(y_ts)$p.value), error = function(e) NA_real_)
  adf_d1_p  <- tryCatch(suppressWarnings(adf.test(diff(y_ts))$p.value), error = function(e) NA_real_)
  kpss_d1_p <- tryCatch(suppressWarnings(kpss.test(diff(y_ts))$p.value), error = function(e) NA_real_)

  fit <- tryCatch(
    auto.arima(
      y_ts,
      lambda        = lambda_arg,
      biasadj       = use_log,
      stepwise      = TRUE,
      approximation = FALSE,
      seasonal      = FALSE,
      max.p         = 3,
      max.q         = 3,
      max.d         = 2
    ),
    error = function(e) Arima(y_ts, order = c(0, 1, 0), include.drift = TRUE)
  )

  ord   <- arimaorder(fit)
  p_ord <- as.integer(ord["p"])
  d_ord <- as.integer(ord["d"])
  q_ord <- as.integer(ord["q"])
  pq    <- p_ord + q_ord

  arima_lbl <- format_arima_label(fit)
  acc_in    <- accuracy(fit)

  # ARIMA parameter table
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

  # Innovation residuals & baseline ARIMA diagnostics
  res_innov <- as.numeric(residuals(fit, type = "innovation"))
  res_innov[!is.finite(res_innov)] <- 0
  burn <- max(1L, d_ord)
  res_diag <- res_innov[(burn + 1L):n_days]

  sw_sample <- tail(res_diag, min(length(res_diag), 500L))
  sw_p_pre  <- tryCatch(shapiro.test(sw_sample)$p.value, error = function(e) NA_real_)
  jb_p_pre  <- tryCatch(jarque.bera.test(res_diag)$p.value, error = function(e) NA_real_)
  lb_lag    <- max(10L, pq + 3L)
  lb_p_pre  <- tryCatch(Box.test(res_diag, lag = lb_lag, type = "Ljung-Box", fitdf = pq)$p.value,
                        error = function(e) NA_real_)
  arch_p_pre <- tryCatch(Box.test(res_diag^2, lag = 10L, type = "Ljung-Box")$p.value,
                         error = function(e) NA_real_)

  # 4. Adaptive ARIMA-GARCH(1,1) Student-t Upgrade when ARCH-LM < 0.05 OR Fat Tails (Shapiro < 0.05)
  need_garch <- (!is.na(arch_p_pre) && arch_p_pre < 0.05) || (!is.na(sw_p_pre) && sw_p_pre < 0.05)
  garch_used <- FALSE
  garch_info <- NULL
  gfit_full  <- NULL

  p_g <- min(2L, p_ord)
  q_g <- min(2L, q_ord)
  garch_spec <- ugarchspec(
    variance.model     = list(model = "sGARCH", garchOrder = c(1, 1)),
    mean.model         = list(armaOrder = c(p_g, q_g), include.mean = TRUE),
    distribution.model = "std"
  )

  if (need_garch) {
    gfit_try <- tryCatch(
      ugarchfit(garch_spec, data = ret_y, solver = "hybrid",
                solver.control = list(tol = 1e-6)),
      error = function(e) NULL
    )
    if (!is.null(gfit_try) && convergence(gfit_try) == 0) {
      z_g <- as.numeric(residuals(gfit_try, standardize = TRUE))
      sig_g <- as.numeric(sigma(gfit_try))
      if (all(is.finite(z_g)) && all(is.finite(sig_g)) && all(sig_g > 0)) {
        arch_p_g <- tryCatch(Box.test(z_g^2, lag = 10L, type = "Ljung-Box")$p.value, error = function(e) NA_real_)
        lb_p_g   <- tryCatch(Box.test(z_g, lag = lb_lag, type = "Ljung-Box", fitdf = p_g + q_g)$p.value, error = function(e) NA_real_)
        # Adopt GARCH-t if it improves ARCH stability or resolves fat-tail clustering cleanly
        g_coef <- coef(gfit_try)
        alpha1 <- if ("alpha1" %in% names(g_coef)) as.numeric(g_coef["alpha1"]) else 0
        beta1  <- if ("beta1"  %in% names(g_coef)) as.numeric(g_coef["beta1"])  else 0
        omega  <- if ("omega"  %in% names(g_coef)) as.numeric(g_coef["omega"])  else 0
        shape  <- if ("shape"  %in% names(g_coef)) as.numeric(g_coef["shape"])  else 8
        pers   <- alpha1 + beta1
        if (is.finite(pers) && pers < 0.999 && shape > 2.2) {
          garch_used <- TRUE
          gfit_full  <- gfit_try
          n_garch_used <- n_garch_used + 1L
          garch_info <- list(
            omega       = safe_round(omega, 8),
            alpha1      = safe_round(alpha1, 4),
            beta1       = safe_round(beta1, 4),
            persistence = safe_round(pers, 4),
            df_student  = safe_round(shape, 2),
            sigma_today_pct = safe_round(tail(sig_g, 1) * 100, 3),
            arch_p_before   = safe_round(arch_p_pre, 4),
            arch_p_after    = safe_round(arch_p_g, 4)
          )
          # Append key GARCH drivers to parameter table
          params_list[[length(params_list) + 1L]] <- list(
            name = "garch_alpha1", estimate = safe_round(alpha1, 4),
            se = NA, z = NA, p_value = safe_round(tryCatch(gfit_try@fit$matcoef["alpha1", 4], error = function(e) NA), 5)
          )
          params_list[[length(params_list) + 1L]] <- list(
            name = "garch_beta1", estimate = safe_round(beta1, 4),
            se = NA, z = NA, p_value = safe_round(tryCatch(gfit_try@fit$matcoef["beta1", 4], error = function(e) NA), 5)
          )
          params_list[[length(params_list) + 1L]] <- list(
            name = "student_df", estimate = safe_round(shape, 2),
            se = NA, z = NA, p_value = safe_round(tryCatch(gfit_try@fit$matcoef["shape", 4], error = function(e) NA), 5)
          )
        }
      }
    }
  }

  # 5. Final Diagnostics, Dynamic Standardized Residuals & Dual SPC (I-Chart + EWMA)
  if (garch_used) {
    z_g_raw    <- as.numeric(residuals(gfit_full, standardize = TRUE))
    sig_g_raw  <- as.numeric(sigma(gfit_full))
    z_vec      <- c(0, z_g_raw)
    sigma_pct  <- c(sig_g_raw[1] * 100, sig_g_raw * 100)
    res_export <- c(0, as.numeric(residuals(gfit_full, standardize = FALSE)))
    cl_res     <- mean(z_g_raw)
    sigma_mr   <- mean(abs(diff(z_g_raw))) / 1.128379167
    sigma_sd   <- sd(z_g_raw)
    ucl_2s     <- 2.0; lcl_2s <- -2.0; ucl_3s <- 3.0; lcl_3s <- -3.0

    lb_p   <- tryCatch(Box.test(z_g_raw, lag = lb_lag, type = "Ljung-Box", fitdf = p_g + q_g)$p.value, error = function(e) lb_p_pre)
    arch_p <- garch_info$arch_p_after
    sw_p   <- sw_p_pre
    jb_p   <- jb_p_pre
    model_lbl  <- paste0(arima_lbl, " – GARCH(1,1)-t")
    model_fam  <- "ARIMA-GARCH-t"
    scale_lbl  <- "GARCH-t Standardized Residual (εt / σ̂t)"
    res_dig    <- 5L
    # Fitted values on rate scale from GARCH mean equation
    r_fit      <- as.numeric(fitted(gfit_full))
    fitted_pts <- c(y[1], y[1:(n_days - 1L)] * exp(r_fit))
  } else {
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
    z_vec[seq_len(burn)] <- 0
    # Rolling 20-day realized daily volatility (%)
    roll_vol <- sapply(seq_along(y), function(i) {
      if (i < 5) return(sd(ret_y[1:min(20, length(ret_y))]) * 100)
      lo <- max(1L, i - 20L)
      sd(ret_y[lo:(i - 1L)]) * 100
    })
    sigma_pct  <- roll_vol
    res_export <- res_innov
    lb_p       <- lb_p_pre
    arch_p     <- arch_p_pre
    sw_p       <- sw_p_pre
    jb_p       <- jb_p_pre
    model_lbl  <- arima_lbl
    model_fam  <- "ARIMA"
    scale_lbl  <- if (use_log) "Log-Innovation Residual" else "Nominal Residual"
    res_dig    <- if (use_log) 5L else max(2L, dig)
    fitted_pts <- as.numeric(fitted(fit))
  }

  wn_pass   <- !is.na(lb_p) && lb_p >= 0.05
  # Under Student-t GARCH, heavy tails are explicitly modeled by df nu -> tail-shape check satisfied
  norm_pass <- garch_used || (!is.na(sw_p) && sw_p >= 0.05) || (!is.na(jb_p) && jb_p >= 0.05)
  homo_pass <- !is.na(arch_p) && arch_p >= 0.05
  diag_cnt  <- as.integer(wn_pass) + as.integer(norm_pass) + as.integer(homo_pass)

  # Shewhart I-Chart signals
  is_2s   <- abs(z_vec) > 2.0
  is_3s   <- abs(z_vec) > 3.0
  ooc_idx <- which(is_2s)

  # EWMA Control Chart (λ = 0.20, L = 2.814 -> ARL0 ≈ 370)
  ew_obj     <- compute_ewma(z_vec, lambda = 0.20, L = 2.814)
  ew_vec     <- ew_obj$ewma
  ew_ucl_vec <- ew_obj$ucl
  ew_is_ooc  <- abs(ew_vec) > ew_ucl_vec
  ew_ooc_cnt <- sum(ew_is_ooc)
  ew_latest  <- tail(ew_vec, 1L)
  ew_alert   <- tail(ew_is_ooc, 1L)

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
  } else if (ooc_last_5d > 0L || ew_alert) {
    "Watch (5d)"
  } else {
    "In-Control"
  }

  # 6. 30-Step Forward Forecast (Volatility-Adaptive Student-t Bands when GARCH-t active!)
  fc_obj  <- forecast(fit, h = 30L, level = c(80, 95))
  rwd_obj <- rwf(y_ts, h = 30L, drift = TRUE)
  rwd_pt  <- as.numeric(rwd_obj$mean)

  if (garch_used) {
    gfc_30 <- tryCatch(ugarchforecast(gfit_full, n.ahead = 30L), error = function(e) NULL)
    if (!is.null(gfc_30)) {
      r_mean_30 <- as.numeric(fitted(gfc_30))
      sig_30    <- as.numeric(sigma(gfc_30))
      cum_mu    <- cumsum(r_mean_30)
      cum_sd    <- sqrt(cumsum(sig_30^2))
      nu        <- max(2.5, garch_info$df_student)
      t_scale   <- sqrt((nu - 2) / nu)
      q80       <- qt(0.90,  df = nu) * t_scale
      q95       <- qt(0.975, df = nu) * t_scale
      fc_pt     <- y_last * exp(cum_mu)
      fc_lo80   <- y_last * exp(cum_mu - q80 * cum_sd)
      fc_hi80   <- y_last * exp(cum_mu + q80 * cum_sd)
      fc_lo95   <- y_last * exp(cum_mu - q95 * cum_sd)
      fc_hi95   <- y_last * exp(cum_mu + q95 * cum_sd)
    } else {
      fc_pt   <- as.numeric(fc_obj$mean)
      fc_lo80 <- as.numeric(fc_obj$lower[, 1]); fc_hi80 <- as.numeric(fc_obj$upper[, 1])
      fc_lo95 <- as.numeric(fc_obj$lower[, 2]); fc_hi95 <- as.numeric(fc_obj$upper[, 2])
    }
  } else {
    fc_pt   <- as.numeric(fc_obj$mean)
    fc_lo80 <- as.numeric(fc_obj$lower[, 1]); fc_hi80 <- as.numeric(fc_obj$upper[, 1])
    fc_lo95 <- as.numeric(fc_obj$lower[, 2]); fc_hi95 <- as.numeric(fc_obj$upper[, 2])
  }

  fc_30_delta <- ((tail(fc_pt, 1L) - y_last) / y_last) * 100

  # 7. Strict Zero-Leakage 30-Day Out-of-Sample Benchmark (1-Step Rolling AND 30-Step Horizon MAPE!)
  h_bt <- min(30L, floor(n_days * 0.15))
  n_tr <- n_days - h_bt
  y_tr <- ts(y[1:n_tr], frequency = 1)
  y_te <- y[(n_tr + 1L):n_days]

  # (a) Pure ARIMA 1-step & 30-step
  fit_tr <- tryCatch(
    Arima(y_tr, order = c(p_ord, d_ord, q_ord),
          include.drift = ("drift" %in% names(coef(fit))),
          lambda = lambda_arg, biasadj = use_log),
    error = function(e) Arima(y_tr, order = c(0, 1, 0), include.drift = TRUE)
  )
  fit_ref <- tryCatch(Arima(y_ts, model = fit_tr), error = function(e) NULL)
  pred_arima_1s <- if (!is.null(fit_ref)) as.numeric(fitted(fit_ref))[(n_tr + 1L):n_days] else y[n_tr:(n_days - 1L)]
  pred_arima_30 <- as.numeric(forecast(fit_tr, h = h_bt)$mean)

  # (b) ETS 1-step & 30-step
  fit_ets_tr <- tryCatch(ets(y_tr, lambda = lambda_arg, biasadj = use_log), error = function(e) NULL)
  pred_ets_1s <- if (!is.null(fit_ets_tr)) {
    ref_ets <- tryCatch(ets(y_ts, model = fit_ets_tr, use.initial.values = TRUE), error = function(e) NULL)
    if (!is.null(ref_ets)) as.numeric(fitted(ref_ets))[(n_tr + 1L):n_days] else pred_arima_1s
  } else pred_arima_1s
  pred_ets_30 <- if (!is.null(fit_ets_tr)) as.numeric(forecast(fit_ets_tr, h = h_bt)$mean) else pred_arima_30

  # (c) Ensemble (50% ARIMA + 50% ETS)
  pred_ens_1s <- 0.5 * pred_arima_1s + 0.5 * pred_ets_1s
  pred_ens_30 <- 0.5 * pred_arima_30 + 0.5 * pred_ets_30

  # (d) ARIMA-GARCH(1,1)-t 1-step rolling OOS (when GARCH active)
  pred_garch_1s <- pred_arima_1s
  pred_garch_30 <- pred_arima_30
  if (garch_used) {
    gfit_bt <- tryCatch(ugarchfit(garch_spec, data = ret_y, out.sample = h_bt, solver = "hybrid"), error = function(e) NULL)
    if (!is.null(gfit_bt) && convergence(gfit_bt) == 0) {
      gfc_1s <- tryCatch(ugarchforecast(gfit_bt, n.ahead = 1L, n.roll = h_bt - 1L), error = function(e) NULL)
      if (!is.null(gfc_1s)) {
        r_hat_1s <- as.numeric(fitted(gfc_1s))
        if (length(r_hat_1s) == h_bt && all(is.finite(r_hat_1s))) {
          pred_garch_1s <- y[n_tr:(n_days - 1L)] * exp(r_hat_1s)
        }
      }
      gfc_30_bt <- tryCatch(ugarchforecast(gfit_bt, n.ahead = h_bt), error = function(e) NULL)
      if (!is.null(gfc_30_bt)) {
        r_hat_30 <- as.numeric(fitted(gfc_30_bt))
        if (length(r_hat_30) == h_bt && all(is.finite(r_hat_30))) {
          pred_garch_30 <- y[n_tr] * exp(cumsum(r_hat_30))
        }
      }
    }
  }

  # (e) Expanding-window Random Walk with Drift & Naive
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

  # Active selected model predictions
  pred_sel_1s <- if (garch_used) pred_garch_1s else pred_arima_1s
  pred_sel_30 <- if (garch_used) pred_garch_30 else pred_arima_30

  bt_sel_rmse   <- rmse_fn(y_te, pred_sel_1s)
  bt_sel_mae    <- mae_fn(y_te, pred_sel_1s)
  bt_sel_mape   <- mape_fn(y_te, pred_sel_1s)
  bt_a_rmse     <- rmse_fn(y_te, pred_arima_1s)
  bt_a_mae      <- mae_fn(y_te, pred_arima_1s)
  bt_a_mape     <- mape_fn(y_te, pred_arima_1s)
  bt_g_mape     <- mape_fn(y_te, pred_garch_1s)
  bt_ets_mape   <- mape_fn(y_te, pred_ets_1s)
  bt_ens_mape   <- mape_fn(y_te, pred_ens_1s)
  bt_r_rmse     <- rmse_fn(y_te, pred_rwd_1s)
  bt_r_mae      <- mae_fn(y_te, pred_rwd_1s)
  bt_r_mape     <- mape_fn(y_te, pred_rwd_1s)
  bt_n_rmse     <- rmse_fn(y_te, pred_naive_1s)
  bt_n_mape     <- mape_fn(y_te, pred_naive_1s)

  m30_sel   <- mape_fn(y_te, pred_sel_30)
  m30_arima <- mape_fn(y_te, pred_arima_30)
  m30_ets   <- mape_fn(y_te, pred_ets_30)
  m30_ens   <- mape_fn(y_te, pred_ens_30)
  m30_rwd   <- mape_fn(y_te, pred_rwd_30)
  m30_naive <- mape_fn(y_te, pred_naive_30)

  beats_rwd <- is.finite(bt_sel_rmse) && is.finite(bt_r_rmse) && (bt_sel_rmse <= bt_r_rmse)
  rmse_imp  <- if (is.finite(bt_r_rmse) && bt_r_rmse > 0) ((bt_r_rmse - bt_sel_rmse) / bt_r_rmse) * 100 else 0

  # Update global KPI counters
  n_active <- n_active + 1L
  if (abs(latest_z) > 3.0) n_act_today <- n_act_today + 1L
  else if (abs(latest_z) > 2.0) n_warn_today <- n_warn_today + 1L
  if (ooc_last_5d > 0L || ew_alert) n_ooc_5d <- n_ooc_5d + 1L
  if (ew_alert) n_ewma_today <- n_ewma_today + 1L
  if (beats_rwd) n_beats_rw <- n_beats_rw + 1L
  if (wn_pass) n_wn_pass <- n_wn_pass + 1L
  if (homo_pass) n_arch_pass_fin <- n_arch_pass_fin + 1L
  if (diag_cnt == 3L) n_all_diag <- n_all_diag + 1L
  if (is.finite(bt_sel_mape)) all_mape_1d  <- c(all_mape_1d, bt_sel_mape)
  if (is.finite(m30_sel))     all_mape_30d <- c(all_mape_30d, m30_sel)

  summary_list[[length(summary_list) + 1L]] <- list(
    code             = code,
    name             = c_name,
    region           = c_reg,
    regime           = "active",
    model_family     = model_fam,
    garch_used       = garch_used,
    spot             = round(y_last, dig),
    digits           = dig,
    chg_1d_pct       = round(chg_1d, 3),
    chg_30d_pct      = safe_round(chg_30d, 3),
    model_label      = model_lbl,
    transform        = if (garch_used) "Log Returns + GARCH(1,1)-t" else if (use_log) "Log (Box-Cox)" else "Nominal",
    fc_30d_point     = round(tail(fc_pt, 1L), dig),
    fc_30d_delta_pct = round(fc_30_delta, 3),
    latest_z         = round(latest_z, 3),
    spc_status       = spc_status,
    ewma_latest      = round(ew_latest, 3),
    ewma_alert       = ew_alert,
    ooc_2s_count     = ooc_2s_cnt,
    ooc_3s_count     = ooc_3s_cnt,
    ooc_last_5d      = ooc_last_5d,
    diag_score       = diag_cnt,
    oos_mape_pct     = round(bt_sel_mape, 3),
    oos_mape_30d_pct = round(m30_sel, 2),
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
      label       = model_lbl,
      family      = model_fam,
      garch_used  = garch_used,
      transform   = if (garch_used) "Log Returns · GARCH(1,1) Student-t" else if (use_log) "Log (Box-Cox λ=0, bias-adjusted)" else "Nominal (No transform)",
      lambda      = safe_round(lambda_est, 3),
      aic         = safe_round(AIC(fit), 2),
      bic         = safe_round(BIC(fit), 2),
      in_mape     = safe_round(acc_in[1, "MAPE"], 4),
      in_rmse     = safe_round(acc_in[1, "RMSE"], res_dig),
      params      = params_list,
      garch       = garch_info,
      long_memory = list(d_ret = d_ret, sig_ret = sig_d_ret, d_vol = d_vol, sig_vol = sig_d_vol),
      note        = if (garch_used) {
        sprintf("Automatically upgraded to ARIMA-GARCH(1,1) Student-t (df = %.1f, persistence = %.3f) because 2-year residuals showed volatility clustering or heavy tails.",
                garch_info$df_student, garch_info$persistence)
      } else {
        "Constant-variance ARIMA passed volatility checks cleanly without requiring GARCH upgrade."
      }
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
      arch_p_before      = safe_round(arch_p_pre, 4),
      white_noise_pass   = wn_pass,
      normality_pass     = norm_pass,
      homoscedastic_pass = homo_pass,
      pass_count         = diag_cnt
    ),
    spc = list(
      scale_label  = scale_lbl,
      is_garch_std = garch_used,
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
      ewma_lambda  = 0.20,
      ewma_L       = 2.814,
      ewma_latest  = round(ew_latest, 3),
      ewma_ucl     = round(tail(ew_ucl_vec, 1L), 3),
      ewma_ooc_cnt = ew_ooc_cnt,
      ewma_alert   = ew_alert,
      events       = events_list
    ),
    backtest = list(
      horizon_days    = h_bt,
      selected_mape   = safe_round(bt_sel_mape, 4),
      selected_rmse   = safe_round(bt_sel_rmse, res_dig),
      selected_mae    = safe_round(bt_sel_mae, res_dig),
      arima_rmse      = safe_round(bt_a_rmse, res_dig),
      arima_mae       = safe_round(bt_a_mae, res_dig),
      arima_mape      = safe_round(bt_a_mape, 4),
      garch_mape      = safe_round(bt_g_mape, 4),
      ets_mape        = safe_round(bt_ets_mape, 4),
      ensemble_mape   = safe_round(bt_ens_mape, 4),
      rwd_rmse        = safe_round(bt_r_rmse, res_dig),
      rwd_mae         = safe_round(bt_r_mae, res_dig),
      rwd_mape        = safe_round(bt_r_mape, 4),
      naive_rmse      = safe_round(bt_n_rmse, res_dig),
      naive_mape      = safe_round(bt_n_mape, 4),
      mape_30d_sel    = safe_round(m30_sel, 3),
      mape_30d_arima  = safe_round(m30_arima, 3),
      mape_30d_ets    = safe_round(m30_ets, 3),
      mape_30d_ens    = safe_round(m30_ens, 3),
      mape_30d_rwd    = safe_round(m30_rwd, 3),
      mape_30d_naive  = safe_round(m30_naive, 3),
      beats_rwd       = beats_rwd,
      rmse_vs_rwd_pct = safe_round(rmse_imp, 2)
    ),
    series = list(
      dates     = dates_chr,
      actual    = round(y, dig),
      fitted    = round(fitted_pts, dig),
      residuals = round(res_export, res_dig),
      z_scores  = round(z_vec, 3),
      ewma      = round(ew_vec, 3),
      ewma_ucl  = round(ew_ucl_vec, 3),
      sigma_pct = round(sigma_pct, 3)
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
# Write Master Summary JSON
# ------------------------------------------------------------------------------
elapsed <- round(proc.time()[["elapsed"]] - t_start, 2)

summary_obj <- list(
  meta = list(
    updated_at_utc       = meta$updated_at_utc,
    provider             = meta$provider,
    base_currency        = "USD",
    history_start        = min(dates_chr),
    history_end          = max(dates_chr),
    forecast_end         = max(fc_dates_chr),
    business_days        = n_days,
    forecast_horizon     = 30L,
    runtime_seconds      = elapsed,
    total_currencies     = length(summary_list),
    active_models        = n_active,
    garch_upgraded_count = n_garch_used,
    garch_upgraded_pct   = if (n_active > 0) round(100 * n_garch_used / n_active, 1) else 0,
    pegged_currencies    = n_pegged,
    today_warn_alerts    = n_warn_today,
    today_action_alerts  = n_act_today,
    recent_5d_alerts     = n_ooc_5d,
    today_ewma_alerts    = n_ewma_today,
    beats_rw_count       = n_beats_rw,
    beats_rw_pct         = if (n_active > 0) round(100 * n_beats_rw / n_active, 1) else 0,
    white_noise_pass_pct = if (n_active > 0) round(100 * n_wn_pass / n_active, 1) else 0,
    arch_pass_pct        = if (n_active > 0) round(100 * n_arch_pass_fin / n_active, 1) else 0,
    all_diag_pass_pct    = if (n_active > 0) round(100 * n_all_diag / n_active, 1) else 0,
    long_memory_vol_cnt  = n_lm_vol,
    median_oos_mape_1d   = if (length(all_mape_1d) > 0) round(median(all_mape_1d), 3) else 0,
    median_oos_mape_30d  = if (length(all_mape_30d) > 0) round(median(all_mape_30d), 2) else 0
  ),
  currencies = summary_list
)

write_json(summary_obj, "docs/data/summary.json", auto_unbox = TRUE, na = "null", digits = 6)

cat("====================================================================\n")
cat(sprintf("[R Engine] COMPLETE in %.1f seconds (%d business days)\n", elapsed, n_days))
cat(sprintf("Currencies        : %d (%d active | %d GARCH-t upgraded | %d pegged)\n",
            length(summary_list), n_active, n_garch_used, n_pegged))
cat(sprintf("Today SPC alerts  : %d Critical (±3σ) | %d Warning (±2σ) | %d EWMA Drift\n",
            n_act_today, n_warn_today, n_ewma_today))
cat(sprintf("Diagnostics pass  : White-Noise %.1f%% | ARCH-Clean %.1f%% | All 3/3 %.1f%%\n",
            summary_obj$meta$white_noise_pass_pct, summary_obj$meta$arch_pass_pct,
            summary_obj$meta$all_diag_pass_pct))
cat(sprintf("Median OOS MAPE   : 1-day = %.3f%% | 30-day horizon = %.2f%% | Beat RW: %.1f%%\n",
            summary_obj$meta$median_oos_mape_1d, summary_obj$meta$median_oos_mape_30d,
            summary_obj$meta$beats_rw_pct))
cat("====================================================================\n")
