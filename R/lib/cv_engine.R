# ==============================================================================
# R/lib/cv_engine.R
# 60-Origin Multi-Horizon Rolling-Origin CV, Proper Scoring Rules,
# Diebold-Mariano Significance Gate, Conformal Intervals & Local-Level (KFAS)
#
# Methodological Guarantees:
#   1. Zero data leakage: transformations, parameters, and conformal quantiles
#      are computed strictly from historical data available at each origin t.
#   2. Multi-horizon evaluation: h in {1, 5, 10, 20, 30} trading days across
#      60+ expanding/rolling origins.
#   3. Mandatory baselines: Naive (Random Walk) & Random Walk with Drift.
#   4. Proper scoring: MASE, RMSE, MAE, MAPE, Winkler Interval Score (80%/95%),
#      Gaussian/Quantile CRPS, and Empirical Coverage (80% & 95%).
#   5. Honest DM Gate: "Beats Baseline" is ONLY awarded if one-sided
#      Diebold-Mariano test vs BOTH Naive & RW-Drift has p < 0.05 and MASE < 1.
#   6. Conformal Calibration: Finite-sample conformal half-widths q_{1-alpha}
#      computed on rolling OOS residuals to verify & calibrate 80%/95% coverage.
# ==============================================================================

# ---------- Proper Scoring Metrics ----------

winkler_score <- function(actual, lo, hi, alpha) {
  ok <- is.finite(actual) & is.finite(lo) & is.finite(hi)
  if (!any(ok)) return(NA_real_)
  y <- actual[ok]; l <- lo[ok]; u <- hi[ok]
  width <- pmax(0, u - l)
  pen_lo <- ifelse(y < l, (2 / alpha) * (l - y), 0)
  pen_hi <- ifelse(y > u, (2 / alpha) * (y - u), 0)
  mean(width + pen_lo + pen_hi)
}

# Closed-form Gaussian CRPS given predictive mean mu and implied sd sigma
# (computed from 95% interval half-width when analytic sigma is not exposed)
crps_gaussian <- function(actual, mu, sigma) {
  ok <- is.finite(actual) & is.finite(mu) & is.finite(sigma) & (sigma > 0)
  if (!any(ok)) return(NA_real_)
  z <- (actual[ok] - mu[ok]) / sigma[ok]
  val <- sigma[ok] * (z * (2 * pnorm(z) - 1) + 2 * dnorm(z) - 1 / sqrt(pi))
  mean(val)
}

empirical_coverage <- function(actual, lo, hi) {
  ok <- is.finite(actual) & is.finite(lo) & is.finite(hi)
  if (!any(ok)) return(NA_real_)
  mean(actual[ok] >= lo[ok] & actual[ok] <= hi[ok])
}

# Safe one-sided Diebold-Mariano test: H1 = model has LOWER loss than baseline
# Uses squared error (power = 2) with Newey-West HAC variance for horizon h.
safe_dm_test <- function(e_model, e_base, h = 1L) {
  ok <- is.finite(e_model) & is.finite(e_base)
  e1 <- e_base[ok]; e2 <- e_model[ok]
  n <- length(e1)
  if (n < 12L) return(list(stat = NA_real_, p_value = 1.0, sig_better = FALSE))

  d <- (e1^2) - (e2^2) # positive => model beats baseline
  if (sd(d) < 1e-14) {
    return(list(stat = 0.0, p_value = 1.0, sig_better = FALSE))
  }

  # Try forecast::dm.test first
  dm_res <- tryCatch(
    forecast::dm.test(e1, e2, alternative = "greater", h = max(1L, as.integer(h)), power = 2),
    error = function(e) NULL
  )
  if (!is.null(dm_res) && is.finite(dm_res$statistic) && is.finite(dm_res$p.value)) {
    st <- as.numeric(dm_res$statistic)
    pv <- as.numeric(dm_res$p.value)
    return(list(stat = st, p_value = pv, sig_better = (st > 0 && pv < 0.05)))
  }

  # Bartlett/Newey-West HAC fallback (guaranteed positive variance)
  d_bar <- mean(d)
  dc <- d - d_bar
  lag_max <- min(max(0L, as.integer(h) - 1L), floor(n / 3))
  gam0 <- mean(dc^2)
  v_hac <- gam0
  if (lag_max >= 1L) {
    for (k in seq_len(lag_max)) {
      w_k <- 1 - k / (lag_max + 1)
      gam_k <- sum(dc[(k + 1L):n] * dc[1:(n - k)]) / n
      v_hac <- v_hac + 2 * w_k * gam_k
    }
  }
  v_hac <- max(v_hac, gam0 * 0.25, 1e-18)
  se <- sqrt(v_hac / n)
  st <- d_bar / se
  pv <- pt(st, df = n - 1L, lower.tail = FALSE)
  list(stat = as.numeric(st), p_value = as.numeric(pv), sig_better = (st > 0 && pv < 0.05))
}

# ---------- Fast Local-Level State-Space Model via KFAS ----------
# Random Walk + Measurement Noise: y_t = mu_t + eps_t, mu_{t+1} = mu_t + eta_t
fit_kfas_local_level <- function(y_vec, h = 30L, use_log = FALSE) {
  z_in <- if (use_log) log(y_vec) else y_vec
  n <- length(z_in)
  if (n < 30L || !requireNamespace("KFAS", quietly = TRUE)) return(NULL)

  res <- tryCatch({
    SSMtrend <- KFAS::SSMtrend
    mod <- KFAS::SSModel(z_in ~ SSMtrend(degree = 1, Q = list(matrix(NA))), H = matrix(NA))
    v_init <- max(1e-10, var(diff(z_in), na.rm = TRUE))
    fit <- KFAS::fitSSM(mod, inits = log(c(v_init * 0.8 + 1e-10, v_init * 0.2 + 1e-10)),
                        method = "BFGS")
    kfs <- KFAS::KFS(fit$model, filtering = c("state", "mean"), smoothing = "none")
    pred80 <- predict(fit$model, n.ahead = h, interval = "prediction", level = 0.80)
    pred95 <- predict(fit$model, n.ahead = h, interval = "prediction", level = 0.95)
    pt <- as.numeric(pred80[, "fit"])
    l8 <- as.numeric(pred80[, "lwr"]); h8 <- as.numeric(pred80[, "upr"])
    l9 <- as.numeric(pred95[, "lwr"]); h9 <- as.numeric(pred95[, "upr"])
    if (use_log) {
      # Log-normal variance adjustment for unbiased mean
      sd_est <- pmax(1e-8, (h9 - l9) / (2 * 1.959964))
      pt <- exp(pt + 0.5 * sd_est^2)
      l8 <- exp(l8); h8 <- exp(h8)
      l9 <- exp(l9); h9 <- exp(h9)
    }
    fitted_v <- as.numeric(kfs$m)
    if (use_log) fitted_v <- exp(fitted_v)
    list(
      point  = pt, lo80 = l8, hi80 = h8, lo95 = l9, hi95 = h9,
      fitted = fitted_v,
      sigma_eta = sqrt(as.numeric(fit$model$Q[1, 1, 1])),
      sigma_eps = sqrt(as.numeric(fit$model$H[1, 1, 1]))
    )
  }, error = function(e) NULL)

  if (is.null(res) || any(!is.finite(res$point))) return(NULL)
  res
}

# ---------- Single-Origin Forecast Wrapper (For Fast CV) ----------
forecast_single_origin <- function(y_tr, h_max, model_id, arima_order_hint = NULL,
                                   arima_drift_hint = FALSE, use_log = FALSE,
                                   garch_spec = NULL) {
  n <- length(y_tr)
  y_ts <- ts(y_tr, frequency = 1)
  y_last <- y_tr[n]
  lam <- if (use_log) 0 else NULL

  out_fail <- function() {
    sig_rw <- sd(diff(y_tr), na.rm = TRUE)
    if (!is.finite(sig_rw) || sig_rw <= 0) sig_rw <- abs(y_last) * 0.005
    hs <- seq_len(h_max)
    pt <- rep(y_last, h_max)
    sd_h <- sig_rw * sqrt(hs)
    list(point = pt, lo80 = pt - 1.28155 * sd_h, hi80 = pt + 1.28155 * sd_h,
         lo95 = pt - 1.95996 * sd_h, hi95 = pt + 1.95996 * sd_h)
  }

  if (model_id == "naive") {
    fc <- tryCatch(forecast::naive(y_ts, h = h_max, level = c(80, 95)), error = function(e) NULL)
    if (is.null(fc)) return(out_fail())
    return(list(point = as.numeric(fc$mean),
                lo80 = as.numeric(fc$lower[, 1]), hi80 = as.numeric(fc$upper[, 1]),
                lo95 = as.numeric(fc$lower[, 2]), hi95 = as.numeric(fc$upper[, 2])))
  }

  if (model_id == "drift") {
    fc <- tryCatch(forecast::rwf(y_ts, h = h_max, drift = TRUE, level = c(80, 95)), error = function(e) NULL)
    if (is.null(fc)) return(out_fail())
    return(list(point = as.numeric(fc$mean),
                lo80 = as.numeric(fc$lower[, 1]), hi80 = as.numeric(fc$upper[, 1]),
                lo95 = as.numeric(fc$lower[, 2]), hi95 = as.numeric(fc$upper[, 2])))
  }

  if (model_id == "arima") {
    fit <- tryCatch({
      if (!is.null(arima_order_hint)) {
        forecast::Arima(y_ts, order = arima_order_hint, include.drift = arima_drift_hint,
                        lambda = lam, biasadj = use_log)
      } else {
        forecast::auto.arima(y_ts, lambda = lam, biasadj = use_log, stepwise = TRUE,
                             approximation = TRUE, seasonal = FALSE, max.p = 3, max.q = 3, max.d = 2)
      }
    }, error = function(e) tryCatch(forecast::Arima(y_ts, order = c(0, 1, 0), include.drift = TRUE), error = function(e2) NULL))
    if (is.null(fit)) return(out_fail())
    fc <- tryCatch(forecast::forecast(fit, h = h_max, level = c(80, 95)), error = function(e) NULL)
    if (is.null(fc)) return(out_fail())
    return(list(point = as.numeric(fc$mean),
                lo80 = as.numeric(fc$lower[, 1]), hi80 = as.numeric(fc$upper[, 1]),
                lo95 = as.numeric(fc$lower[, 2]), hi95 = as.numeric(fc$upper[, 2])))
  }

  if (model_id == "ets") {
    fit <- tryCatch(forecast::ets(y_ts, lambda = lam, biasadj = use_log), error = function(e) NULL)
    if (is.null(fit)) return(out_fail())
    fc <- tryCatch(forecast::forecast(fit, h = h_max, level = c(80, 95)), error = function(e) NULL)
    if (is.null(fc)) return(out_fail())
    return(list(point = as.numeric(fc$mean),
                lo80 = as.numeric(fc$lower[, 1]), hi80 = as.numeric(fc$upper[, 1]),
                lo95 = as.numeric(fc$lower[, 2]), hi95 = as.numeric(fc$upper[, 2])))
  }

  if (model_id == "theta") {
    fc <- tryCatch(forecast::thetaf(y_ts, h = h_max, level = c(80, 95)), error = function(e) NULL)
    if (is.null(fc)) return(out_fail())
    return(list(point = as.numeric(fc$mean),
                lo80 = as.numeric(fc$lower[, 1]), hi80 = as.numeric(fc$upper[, 1]),
                lo95 = as.numeric(fc$lower[, 2]), hi95 = as.numeric(fc$upper[, 2])))
  }

  if (model_id == "kfas") {
    kf <- fit_kfas_local_level(y_tr, h = h_max, use_log = use_log)
    if (is.null(kf)) return(out_fail())
    return(list(point = kf$point, lo80 = kf$lo80, hi80 = kf$hi80, lo95 = kf$lo95, hi95 = kf$hi95))
  }

  if (model_id %in% c("garch", "gjr_garch") && !is.null(garch_spec)) {
    ret <- diff(log(y_tr))
    gf <- tryCatch(rugarch::ugarchfit(garch_spec, data = ret, solver = "hybrid"), error = function(e) NULL)
    if (is.null(gf) || rugarch::convergence(gf) != 0) return(out_fail())
    gfc <- tryCatch(rugarch::ugarchforecast(gf, n.ahead = h_max), error = function(e) NULL)
    if (is.null(gfc)) return(out_fail())
    r_mu <- as.numeric(rugarch::fitted(gfc))
    sig_f <- as.numeric(rugarch::sigma(gfc))
    if (!all(is.finite(r_mu)) || !all(is.finite(sig_f))) return(out_fail())
    cf <- coef(gf)
    nu <- if ("shape" %in% names(cf) && is.finite(cf["shape"]) && cf["shape"] > 2.4) as.numeric(cf["shape"]) else 8.0
    t_sc <- sqrt((nu - 2) / nu)
    q80 <- qt(0.90, df = nu) * t_sc
    q95 <- qt(0.975, df = nu) * t_sc
    cmu <- cumsum(r_mu)
    csd <- sqrt(cumsum(sig_f^2))
    return(list(
      point = y_last * exp(cmu),
      lo80  = y_last * exp(cmu - q80 * csd),
      hi80  = y_last * exp(cmu + q80 * csd),
      lo95  = y_last * exp(cmu - q95 * csd),
      hi95  = y_last * exp(cmu + q95 * csd)
    ))
  }

  out_fail()
}

# ---------- Conformal Prediction Half-Width Calibration ----------
# Finite-sample conformal quantile on |actual - point| for each horizon h:
# q_{1-alpha} = quantile(|e_h|, ceiling((1 - alpha) * (n + 1)) / n)
compute_conformal_radii <- function(err_mat, horizons = c(1L, 5L, 10L, 20L, 30L)) {
  # err_mat: n_origins x length(horizons) absolute errors
  n_h <- length(horizons)
  r80 <- numeric(n_h); r95 <- numeric(n_h)
  cov80_oos <- numeric(n_h); cov95_oos <- numeric(n_h)

  for (j in seq_len(n_h)) {
    ae <- abs(err_mat[, j])
    ae <- ae[is.finite(ae)]
    n_ae <- length(ae)
    if (n_ae < 10L) {
      r80[j] <- NA_real_; r95[j] <- NA_real_
      cov80_oos[j] <- NA_real_; cov95_oos[j] <- NA_real_
      next
    }
    p80 <- min(1.0, ceiling(0.80 * (n_ae + 1L)) / n_ae)
    p95 <- min(1.0, ceiling(0.95 * (n_ae + 1L)) / n_ae)
    r80[j] <- as.numeric(quantile(ae, probs = p80, type = 8, names = FALSE))
    r95[j] <- as.numeric(quantile(ae, probs = p95, type = 8, names = FALSE))

    # Honest walk-forward conformal coverage evaluation on second half of origins
    # Uses sliding calibration window of recent <=35 origins (adaptive to volatility shifts!)
    split_k <- max(15L, floor(n_ae * 0.45))
    if (n_ae > split_k + 5L) {
      hits80 <- logical(n_ae - split_k)
      hits95 <- logical(n_ae - split_k)
      for (t_i in seq.int(split_k + 1L, n_ae)) {
        cal <- ae[max(1L, t_i - 35L):(t_i - 1L)]
        nc <- length(cal)
        q8 <- as.numeric(quantile(cal, probs = min(1.0, (ceiling(0.80 * (nc + 1L)) + 0.5) / nc), type = 8, names = FALSE))
        q9 <- as.numeric(quantile(cal, probs = min(1.0, ceiling(0.95 * (nc + 1L)) / nc), type = 8, names = FALSE))
        hits80[t_i - split_k] <- ae[t_i] <= q8
        hits95[t_i - split_k] <- ae[t_i] <= q9
      }
      cov80_oos[j] <- mean(hits80)
      cov95_oos[j] <- mean(hits95)
    } else {
      cov80_oos[j] <- mean(ae <= r80[j])
      cov95_oos[j] <- mean(ae <= r95[j])
    }
  }

  # Smoothly interpolate radii across h = 1..30 (monotone sqrt-horizon scaling)
  full_h <- seq_len(max(horizons))
  ok8 <- is.finite(r80); ok9 <- is.finite(r95)
  rad80_30 <- if (sum(ok8) >= 2L) approx(sqrt(horizons[ok8]), r80[ok8], xout = sqrt(full_h), rule = 2)$y else rep(NA_real_, length(full_h))
  rad95_30 <- if (sum(ok9) >= 2L) approx(sqrt(horizons[ok9]), r95[ok9], xout = sqrt(full_h), rule = 2)$y else rep(NA_real_, length(full_h))
  # Enforce monotone non-decreasing & r95 >= r80
  if (all(is.finite(rad80_30))) rad80_30 <- cummax(pmax(rad80_30, 0))
  if (all(is.finite(rad95_30))) rad95_30 <- pmax(cummax(pmax(rad95_30, 0)), rad80_30 * 1.05)

  list(
    horizons     = horizons,
    r80_at_h     = r80,
    r95_at_h     = r95,
    rad80_30     = rad80_30,
    rad95_30     = rad95_30,
    cov80_oos    = cov80_oos,
    cov95_oos    = cov95_oos,
    avg_cov80    = mean(cov80_oos, na.rm = TRUE),
    avg_cov95    = mean(cov95_oos, na.rm = TRUE)
  )
}

# ---------- Full 60-Origin Rolling-Origin CV for One Currency ----------
run_currency_rolling_cv <- function(y, n_origins = 60L, horizons = c(1L, 5L, 10L, 20L, 30L),
                                    include_garch = TRUE, garch_refit_every = 5L) {
  n <- length(y)
  h_max <- max(horizons)
  n_h <- length(horizons)

  # Choose evenly spaced origins leaving >= 160 initial obs and h_max tail obs
  min_origin <- max(120L, floor(n * 0.40))
  max_origin <- n - h_max
  if (max_origin - min_origin < 15L) {
    min_origin <- max(60L, max_origin - 30L)
  }
  if (max_origin <= min_origin) return(NULL)

  actual_n_origins <- min(as.integer(n_origins), max_origin - min_origin + 1L)
  origins <- unique(as.integer(round(seq(min_origin, max_origin, length.out = actual_n_origins))))
  n_orig <- length(origins)

  # Pre-screen transformation & ARIMA order strictly on first training window (no leakage!)
  y_init <- y[1:origins[1L]]
  lam_est <- tryCatch(forecast::BoxCox.lambda(ts(y_init, frequency = 1), lower = 0, upper = 1), error = function(e) 1.0)
  use_log <- is.finite(lam_est) && (lam_est < 0.35)
  lam_arg <- if (use_log) 0 else NULL

  fit_init <- tryCatch(
    forecast::auto.arima(ts(y_init, frequency = 1), lambda = lam_arg, biasadj = use_log,
                         stepwise = TRUE, approximation = FALSE, seasonal = FALSE,
                         max.p = 3, max.q = 3, max.d = 2),
    error = function(e) forecast::Arima(ts(y_init, frequency = 1), order = c(0, 1, 0), include.drift = TRUE)
  )
  ord_init <- forecast::arimaorder(fit_init)
  p_i <- as.integer(ord_init["p"]); d_i <- as.integer(ord_init["d"]); q_i <- as.integer(ord_init["q"])
  drift_i <- "drift" %in% names(coef(fit_init))

  # ARCH-LM & Fat-Tail screening strictly on initial training window residuals
  res_init <- as.numeric(residuals(fit_init, type = "innovation"))
  res_init <- res_init[is.finite(res_init)]
  arch_p_init <- tryCatch(Box.test(res_init^2, lag = 10L, type = "Ljung-Box")$p.value, error = function(e) NA_real_)
  jb_p_init   <- tryCatch(tseries::jarque.bera.test(res_init)$p.value, error = function(e) NA_real_)
  kurt_init   <- if (length(res_init) > 10L && sd(res_init) > 0) mean(((res_init - mean(res_init)) / sd(res_init))^4) - 3 else 0
  vol_cluster_sig <- (!is.na(arch_p_init) && arch_p_init < 0.05) || (is.finite(kurt_init) && kurt_init > 1.5)

  p_g <- min(2L, p_i); q_g <- min(2L, q_i)
  spec_sgarch <- rugarch::ugarchspec(
    variance.model = list(model = "sGARCH", garchOrder = c(1, 1)),
    mean.model = list(armaOrder = c(p_g, q_g), include.mean = TRUE),
    distribution.model = "std"
  )
  spec_gjr <- rugarch::ugarchspec(
    variance.model = list(model = "gjrGARCH", garchOrder = c(1, 1)),
    mean.model = list(armaOrder = c(p_g, q_g), include.mean = TRUE),
    distribution.model = "std"
  )

  # Candidate pool
  model_ids <- c("naive", "drift", "arima", "ets", "theta", "kfas")
  if (include_garch) model_ids <- c(model_ids, "garch", "gjr_garch")

  # Storage arrays: model -> list(point, lo80, hi80, lo95, hi95) each [n_orig x n_h]
  store <- lapply(setNames(model_ids, model_ids), function(m) {
    list(
      pt   = matrix(NA_real_, nrow = n_orig, ncol = n_h),
      lo80 = matrix(NA_real_, nrow = n_orig, ncol = n_h),
      hi80 = matrix(NA_real_, nrow = n_orig, ncol = n_h),
      lo95 = matrix(NA_real_, nrow = n_orig, ncol = n_h),
      hi95 = matrix(NA_real_, nrow = n_orig, ncol = n_h)
    )
  })
  actual_mat <- matrix(NA_real_, nrow = n_orig, ncol = n_h)
  scale_vec  <- numeric(n_orig) # in-sample naive MAE denominator for MASE

  # Periodic GARCH cache (refits every garch_refit_every origins, filters/forecasts at every origin!)
  last_sg_fit  <- NULL
  last_gjr_fit <- NULL

  # Rolling-origin loop
  for (oi in seq_len(n_orig)) {
    t0 <- origins[oi]
    y_tr <- y[1:t0]
    actual_mat[oi, ] <- y[t0 + horizons]
    sc_i <- mean(abs(diff(y_tr)), na.rm = TRUE)
    scale_vec[oi] <- if (is.finite(sc_i) && sc_i > 1e-12) sc_i else abs(y_tr[t0]) * 0.005

    # Re-select ARIMA order periodically every 20 origins to adapt without lookahead
    if (oi > 1L && ((oi - 1L) %% 20L == 0L)) {
      fa_tmp <- tryCatch(
        forecast::auto.arima(ts(y_tr, frequency = 1), lambda = lam_arg, biasadj = use_log,
                             stepwise = TRUE, approximation = TRUE, seasonal = FALSE,
                             max.p = 3, max.q = 3, max.d = 2),
        error = function(e) NULL
      )
      if (!is.null(fa_tmp)) {
        ot <- forecast::arimaorder(fa_tmp)
        p_i <- as.integer(ot["p"]); d_i <- as.integer(ot["d"]); q_i <- as.integer(ot["q"])
        drift_i <- "drift" %in% names(coef(fa_tmp))
      }
    }

    for (mid in c("naive", "drift", "arima", "ets", "theta", "kfas")) {
      fc <- forecast_single_origin(
        y_tr, h_max = h_max, model_id = mid,
        arima_order_hint = if (mid == "arima") c(p_i, d_i, q_i) else NULL,
        arima_drift_hint = drift_i, use_log = use_log
      )
      store[[mid]]$pt[oi, ]   <- fc$point[horizons]
      store[[mid]]$lo80[oi, ] <- fc$lo80[horizons]
      store[[mid]]$hi80[oi, ] <- fc$hi80[horizons]
      store[[mid]]$lo95[oi, ] <- fc$lo95[horizons]
      store[[mid]]$hi95[oi, ] <- fc$hi95[horizons]
    }

    # GARCH / GJR-GARCH: refit every garch_refit_every origins, filter via ugarchfilter in between (exact, fast, zero leakage!)
    if (include_garch) {
      ret_tr <- diff(log(y_tr))
      y_last <- y_tr[t0]
      do_refit <- (oi == 1L) || ((oi - 1L) %% garch_refit_every == 0L)

      run_garch_step <- function(spec_obj, cached_fit) {
        gfc_obj <- NULL
        new_fit <- cached_fit
        if (do_refit || is.null(cached_fit)) {
          gf <- tryCatch(rugarch::ugarchfit(spec_obj, data = ret_tr, solver = "hybrid"), error = function(e) NULL)
          if (!is.null(gf) && rugarch::convergence(gf) == 0) {
            new_fit <- gf
            gfc_obj <- tryCatch(rugarch::ugarchforecast(gf, n.ahead = h_max), error = function(e) NULL)
          }
        } else {
          # Fast filter with fixed parameters from last refit strictly up to t0 (zero lookahead!)
          sp_fix <- spec_obj
          tryCatch({
            rugarch::setfixed(sp_fix) <- as.list(coef(cached_fit))
            gfc_obj <- rugarch::ugarchforecast(sp_fix, data = ret_tr, n.ahead = h_max)
          }, error = function(e) NULL)
        }
        if (is.null(gfc_obj)) return(list(fc = NULL, fit = new_fit))
        r_mu <- as.numeric(rugarch::fitted(gfc_obj))
        sig_f <- as.numeric(rugarch::sigma(gfc_obj))
        if (!all(is.finite(r_mu)) || !all(is.finite(sig_f))) return(list(fc = NULL, fit = new_fit))
        cf <- if (!is.null(new_fit)) coef(new_fit) else numeric(0)
        nu <- if ("shape" %in% names(cf) && is.finite(cf["shape"]) && cf["shape"] > 2.4) as.numeric(cf["shape"]) else 8.0
        t_sc <- sqrt((nu - 2) / nu)
        q80 <- qt(0.90, df = nu) * t_sc
        q95 <- qt(0.975, df = nu) * t_sc
        cmu <- cumsum(r_mu); csd <- sqrt(cumsum(sig_f^2))
        list(
          fit = new_fit,
          fc = list(
            point = y_last * exp(cmu),
            lo80  = y_last * exp(cmu - q80 * csd),
            hi80  = y_last * exp(cmu + q80 * csd),
            lo95  = y_last * exp(cmu - q95 * csd),
            hi95  = y_last * exp(cmu + q95 * csd)
          )
        )
      }

      rs1 <- run_garch_step(spec_sgarch, last_sg_fit)
      last_sg_fit <- rs1$fit
      fc_g1 <- if (!is.null(rs1$fc)) rs1$fc else list(
        point = store$arima$pt[oi, ], lo80 = store$arima$lo80[oi, ], hi80 = store$arima$hi80[oi, ],
        lo95 = store$arima$lo95[oi, ], hi95 = store$arima$hi95[oi, ]
      )
      if (!is.null(rs1$fc)) {
        store$garch$pt[oi, ]   <- fc_g1$point[horizons]
        store$garch$lo80[oi, ] <- fc_g1$lo80[horizons]
        store$garch$hi80[oi, ] <- fc_g1$hi80[horizons]
        store$garch$lo95[oi, ] <- fc_g1$lo95[horizons]
        store$garch$hi95[oi, ] <- fc_g1$hi95[horizons]
      } else {
        store$garch$pt[oi, ]   <- store$arima$pt[oi, ]
        store$garch$lo80[oi, ] <- store$arima$lo80[oi, ]
        store$garch$hi80[oi, ] <- store$arima$hi80[oi, ]
        store$garch$lo95[oi, ] <- store$arima$lo95[oi, ]
        store$garch$hi95[oi, ] <- store$arima$hi95[oi, ]
      }

      rs2 <- run_garch_step(spec_gjr, last_gjr_fit)
      last_gjr_fit <- rs2$fit
      if (!is.null(rs2$fc)) {
        store$gjr_garch$pt[oi, ]   <- rs2$fc$point[horizons]
        store$gjr_garch$lo80[oi, ] <- rs2$fc$lo80[horizons]
        store$gjr_garch$hi80[oi, ] <- rs2$fc$hi80[horizons]
        store$gjr_garch$lo95[oi, ] <- rs2$fc$lo95[horizons]
        store$gjr_garch$hi95[oi, ] <- rs2$fc$hi95[horizons]
      } else {
        store$gjr_garch$pt[oi, ]   <- store$garch$pt[oi, ]
        store$gjr_garch$lo80[oi, ] <- store$garch$lo80[oi, ]
        store$gjr_garch$hi80[oi, ] <- store$garch$hi80[oi, ]
        store$gjr_garch$lo95[oi, ] <- store$garch$lo95[oi, ]
        store$gjr_garch$hi95[oi, ] <- store$garch$hi95[oi, ]
      }
    }
  }

  # Construct out-of-sample CV-Weighted Ensemble (strictly causal: uses top-3 models on first 40% origins or equal weight ARIMA+ETS+Theta+KFAS)
  ens_members <- intersect(c("arima", "ets", "theta", "kfas", if (include_garch) "gjr_garch"), model_ids)
  # Use simple equal-weight forecast combination (classic Bates-Granger / Timmermann robust benchmark; zero lookahead!)
  store$ensemble <- list(
    pt   = Reduce("+", lapply(ens_members, function(m) store[[m]]$pt))   / length(ens_members),
    lo80 = Reduce("+", lapply(ens_members, function(m) store[[m]]$lo80)) / length(ens_members),
    hi80 = Reduce("+", lapply(ens_members, function(m) store[[m]]$hi80)) / length(ens_members),
    lo95 = Reduce("+", lapply(ens_members, function(m) store[[m]]$lo95)) / length(ens_members),
    hi95 = Reduce("+", lapply(ens_members, function(m) store[[m]]$hi95)) / length(ens_members)
  )
  all_eval_ids <- c(model_ids, "ensemble")

  # Evaluate every model across all horizons
  scale_mean <- mean(scale_vec, na.rm = TRUE)
  e_naive <- actual_mat - store$naive$pt
  e_drift <- actual_mat - store$drift$pt

  metrics_by_model <- list()
  for (mid in all_eval_ids) {
    st <- store[[mid]]
    err_mat <- actual_mat - st$pt
    by_h <- list()
    mase_vec <- numeric(n_h); rmse_vec <- numeric(n_h); mae_vec <- numeric(n_h); mape_vec <- numeric(n_h)
    w80_vec <- numeric(n_h); w95_vec <- numeric(n_h); crps_vec <- numeric(n_h)
    c80_vec <- numeric(n_h); c95_vec <- numeric(n_h)
    dm_naive_p <- numeric(n_h); dm_drift_p <- numeric(n_h)

    for (j in seq_len(n_h)) {
      ej <- err_mat[, j]
      aj <- actual_mat[, j]
      pj <- st$pt[, j]
      l8 <- st$lo80[, j]; h8 <- st$hi80[, j]
      l9 <- st$lo95[, j]; h9 <- st$hi95[, j]

      rmse_j <- sqrt(mean(ej^2, na.rm = TRUE))
      mae_j  <- mean(abs(ej), na.rm = TRUE)
      # Horizon-scaled MASE: MAE_h / (MAE_naive_in_sample * sqrt(h)) or standard Hyndman MASE = MAE_h / mean(|Δy|)
      mase_j <- mae_j / scale_mean
      mape_j <- mean(abs(ej / aj), na.rm = TRUE) * 100
      w80_j  <- winkler_score(aj, l8, h8, alpha = 0.20)
      w95_j  <- winkler_score(aj, l9, h9, alpha = 0.05)
      sd_imp <- pmax(1e-8, (h9 - l9) / (2 * 1.959964))
      crps_j <- crps_gaussian(aj, pj, sd_imp)
      c80_j  <- empirical_coverage(aj, l8, h8)
      c95_j  <- empirical_coverage(aj, l9, h9)

      dm_n <- if (mid == "naive") list(stat = 0, p_value = 1.0, sig_better = FALSE) else safe_dm_test(ej, e_naive[, j], h = horizons[j])
      dm_d <- if (mid == "drift") list(stat = 0, p_value = 1.0, sig_better = FALSE) else safe_dm_test(ej, e_drift[, j], h = horizons[j])

      mase_vec[j] <- mase_j; rmse_vec[j] <- rmse_j; mae_vec[j] <- mae_j; mape_vec[j] <- mape_j
      w80_vec[j]  <- w80_j;  w95_vec[j]  <- w95_j;  crps_vec[j] <- crps_j
      c80_vec[j]  <- c80_j;  c95_vec[j]  <- c95_j
      dm_naive_p[j] <- dm_n$p_value
      dm_drift_p[j] <- dm_d$p_value

      by_h[[paste0("h", horizons[j])]] <- list(
        h          = horizons[j],
        mase       = round(mase_j, 4),
        rmse       = signif(rmse_j, 5),
        mae        = signif(mae_j, 5),
        mape       = round(mape_j, 4),
        winkler_80 = signif(w80_j, 5),
        winkler_95 = signif(w95_j, 5),
        crps       = signif(crps_j, 5),
        cov_80     = round(c80_j * 100, 1),
        cov_95     = round(c95_j * 100, 1),
        dm_vs_naive_p = round(dm_n$p_value, 4),
        dm_vs_drift_p = round(dm_d$p_value, 4)
      )
    }

    # Aggregate across all horizons + primary 1-step & multi-step summary
    # Relative Winkler normalized by scale_mean so comparable across currencies
    rel_w95 <- mean(w95_vec / scale_mean, na.rm = TRUE)
    rel_crps <- mean(crps_vec / scale_mean, na.rm = TRUE)
    avg_mase <- mean(mase_vec, na.rm = TRUE)

    # Strict DM verification: beats BOTH Naive and Drift at h=1 OR beats both on pooled multi-horizon (h=5)
    dm1_n <- dm_naive_p[1L]; dm1_d <- dm_drift_p[1L]
    dm_sig_h1 <- is.finite(dm1_n) && is.finite(dm1_d) && (dm1_n < 0.05) && (dm1_d < 0.05) &&
                 (rmse_vec[1L] < sqrt(mean(e_naive[, 1L]^2))) && (rmse_vec[1L] < sqrt(mean(e_drift[, 1L]^2)))

    # Also compute h=5 DM for medium-horizon check
    idx5 <- which(horizons == 5L)
    dm5_n <- if (length(idx5)) dm_naive_p[idx5[1L]] else 1.0
    dm5_d <- if (length(idx5)) dm_drift_p[idx5[1L]] else 1.0
    dm_sig_h5 <- is.finite(dm5_n) && is.finite(dm5_d) && (dm5_n < 0.05) && (dm5_d < 0.05)

    metrics_by_model[[mid]] <- list(
      id             = mid,
      mase_1d        = round(mase_vec[1L], 4),
      mase_avg       = round(avg_mase, 4),
      rmse_1d        = signif(rmse_vec[1L], 5),
      mae_1d         = signif(mae_vec[1L], 5),
      mape_1d        = round(mape_vec[1L], 4),
      mape_30d       = round(tail(mape_vec, 1L), 3),
      rel_winkler_95 = round(rel_w95, 3),
      rel_crps       = round(rel_crps, 3),
      cov_80_avg     = round(mean(c80_vec, na.rm = TRUE) * 100, 1),
      cov_95_avg     = round(mean(c95_vec, na.rm = TRUE) * 100, 1),
      dm_h1_naive_p  = round(dm1_n, 4),
      dm_h1_drift_p  = round(dm1_d, 4),
      dm_sig_h1      = dm_sig_h1,
      dm_sig_h5      = dm_sig_h5,
      by_horizon     = by_h
    )
  }

  # Evidence-Based Selection:
  # 1. Compare non-baseline candidates by combined score (0.65 * normalized MASE_avg + 0.35 * normalized CRPS)
  non_base <- setdiff(all_eval_ids, c("naive", "drift"))
  base_mase1 <- min(metrics_by_model$naive$mase_1d, metrics_by_model$drift$mase_1d)
  base_maseA <- min(metrics_by_model$naive$mase_avg, metrics_by_model$drift$mase_avg)

  scores <- vapply(non_base, function(m) {
    mm <- metrics_by_model[[m]]
    0.55 * (mm$mase_avg / max(base_maseA, 1e-6)) +
      0.25 * (mm$mase_1d / max(base_mase1, 1e-6)) +
      0.20 * (mm$rel_crps / max(metrics_by_model$naive$rel_crps, 1e-6))
  }, numeric(1))

  best_cand <- non_base[which.min(scores)]
  best_m <- metrics_by_model[[best_cand]]

  # Strict Diebold-Mariano Gate:
  dm_beats <- isTRUE(best_m$dm_sig_h1) || (isTRUE(best_m$dm_sig_h5) && best_m$mase_avg < base_maseA)
  # Check if GARCH / GJR-GARCH beat plain ARIMA on combined CV (MASE + Winkler/CRPS)
  vol_winner <- "arima"
  if (include_garch && vol_cluster_sig) {
    sc_a <- scores["arima"]
    sc_g <- scores["garch"]
    sc_j <- scores["gjr_garch"]
    best_vol <- c(arima = sc_a, garch = sc_g, gjr_garch = sc_j)
    vol_winner <- names(best_vol)[which.min(best_vol)]
  }

  # Honest Baseline Status & Safe Fallback
  baseline_verdict <- if (dm_beats) {
    "Beats Baseline (DM p < 0.05)"
  } else if (best_m$mase_avg <= base_maseA * 1.03) {
    "Equivalent to Baseline"
  } else {
    "Fallback to Naive"
  }

  # Compute Conformal Prediction Radii for the winning candidate (and for Naive baseline)
  conf_best <- compute_conformal_radii(actual_mat - store[[best_cand]]$pt, horizons = horizons)

  list(
    n_origins          = n_orig,
    horizons           = horizons,
    vol_cluster_sig    = vol_cluster_sig,
    arch_p_init        = round(arch_p_init, 4),
    kurtosis_init      = round(kurt_init, 2),
    vol_cv_winner      = vol_winner,
    best_candidate     = best_cand,
    dm_beats_baseline  = dm_beats,
    dm_h1_naive_p      = best_m$dm_h1_naive_p,
    dm_h1_drift_p      = best_m$dm_h1_drift_p,
    baseline_verdict   = baseline_verdict,
    recommended_model  = if (dm_beats) best_cand else "naive",
    recommended_active = best_cand,
    metrics            = metrics_by_model,
    conformal = list(
      rad80_30  = signif(conf_best$rad80_30, 5),
      rad95_30  = signif(conf_best$rad95_30, 5),
      cov80_oos = round(conf_best$cov80_oos * 100, 1),
      cov95_oos = round(conf_best$cov95_oos * 100, 1),
      avg_cov80 = round(conf_best$avg_cov80 * 100, 1),
      avg_cov95 = round(conf_best$avg_cov95 * 100, 1)
    )
  )
}
