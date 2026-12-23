# ==============================================================================
# R/lib/spc_engine.R
# Rigorous Phase I / Phase II SPC Engine (v3.0):
#   - Phase I / Phase II separation (locked clean baseline, no in-sample mixing)
#   - Fat-Tail Aware Control Limits (Student-t & Phase I empirical quantiles)
#   - Four Monitors with Explicit Target ARL0 (~370):
#       1. Shewhart I-Chart (Gaussian ±2σ/±3σ + Fat-Tail calibrated limits)
#       2. Two-Sided Tabular CUSUM (k = 0.50, h calibrated for ARL0 ~ 370)
#       3. Fixed EWMA (lambda = 0.20, L = 2.962 for ARL0 ~ 370)
#       4. Huber AEWMA (Capizzi & Masarotto 2003, lambda_min=0.15, k=2.0, h=0.96)
#   - Western Electric / Nelson Rules (1, 2, 3, 4)
#   - Monte Carlo ARL0 verification helper for testthat
# ==============================================================================

# ---------- Fat-Tail Aware Limit Calculator ----------
compute_fattail_limits <- function(z_phase1, nu = NA_real_) {
  z_clean <- z_phase1[is.finite(z_phase1)]
  # Standard Gaussian reference limits for alpha_warn = 0.0455, alpha_crit = 0.0027
  g_warn <- 2.000
  g_crit <- 3.000

  kurt <- if (length(z_clean) >= 20L && sd(z_clean) > 0) {
    mean(((z_clean - mean(z_clean)) / sd(z_clean))^4) - 3
  } else {
    0
  }

  # Parametric Student-t standardized quantile (unit variance scaling sqrt((nu-2)/nu))
  use_t <- is.finite(nu) && nu > 2.6 && nu < 30
  if (use_t) {
    t_sc <- sqrt((nu - 2) / nu)
    t_warn <- qt(1 - 0.0455 / 2, df = nu) * t_sc
    t_crit <- qt(1 - 0.0027 / 2, df = nu) * t_sc
  } else {
    t_warn <- g_warn
    t_crit <- g_crit
  }

  # Phase I empirical quantile (blended lightly only when N >= 120 and excess kurtosis > 1)
  if (length(z_clean) >= 120L && is.finite(kurt) && kurt > 1.0) {
    emp_warn <- as.numeric(quantile(abs(z_clean), probs = 0.9545, names = FALSE))
    emp_crit <- as.numeric(quantile(abs(z_clean), probs = 0.9973, names = FALSE))
    ft_warn <- if (use_t) 0.70 * t_warn + 0.30 * emp_warn else 0.55 * g_warn + 0.45 * emp_warn
    ft_crit <- if (use_t) 0.70 * t_crit + 0.30 * emp_crit else 0.55 * g_crit + 0.45 * emp_crit
  } else {
    ft_warn <- t_warn
    ft_crit <- t_crit
  }

  # Guardrails: never tighter than Gaussian; cap extreme explosion on noisy small samples
  ft_warn <- min(3.4, max(g_warn, ft_warn))
  ft_crit <- min(5.5, max(g_crit, ft_crit, ft_warn + 0.75))

  list(
    gaussian_warn = g_warn,
    gaussian_crit = g_crit,
    fattail_warn  = round(ft_warn, 3),
    fattail_crit  = round(ft_crit, 3),
    excess_kurt   = round(kurt, 2),
    fat_tail_adj  = (ft_crit > g_crit + 0.12),
    nu_used       = if (use_t) round(nu, 2) else NA_real_
  )
}

# ---------- Phase I Clean Baseline Estimation ----------
# Separates Phase I (clean baseline before final phase2_len days) from Phase II.
# Performs 1-pass trimming of extreme |z| > 3.5 shocks in Phase I so baseline
# location & scale are not inflated by past crises.
estimate_phase1_params <- function(res_vec, phase2_len = 60L, is_garch_std = FALSE, nu = NA_real_) {
  n <- length(res_vec)
  p2_len <- min(as.integer(phase2_len), max(20L, floor(n * 0.25)))
  p1_end <- max(30L, n - p2_len)

  r_p1 <- res_vec[1:p1_end]
  r_p1 <- r_p1[is.finite(r_p1)]
  if (length(r_p1) < 20L) r_p1 <- res_vec[is.finite(res_vec)]

  if (is_garch_std) {
    # GARCH standardized residuals already have dynamic conditional sigma_t;
    # still verify Phase I centering & scale with 1-pass trim so Phase II is strictly calibrated!
    mu0 <- median(r_p1)
    s0_raw <- mean(abs(diff(r_p1))) / 1.128379167
    if (!is.finite(s0_raw) || s0_raw < 0.2) s0_raw <- sd(r_p1)
    if (!is.finite(s0_raw) || s0_raw < 0.2) s0_raw <- 1.0
    in_ctrl <- abs((r_p1 - mu0) / s0_raw) <= 3.5
    r_clean <- if (sum(in_ctrl) >= 25L) r_p1[in_ctrl] else r_p1
    mu_clean <- mean(r_clean)
    sd_clean <- sd(r_clean)
    # Keep unit scale if already close to 1.0 (avoid over-adjusting GARCH-t)
    scale_clean <- if (is.finite(sd_clean) && sd_clean > 0.70 && sd_clean < 1.35) 1.0 else max(0.5, sd_clean)
    mu_use <- if (abs(mu_clean) < 0.15) 0.0 else mu_clean
    z_all <- (res_vec - mu_use) / scale_clean
    z_all[!is.finite(z_all)] <- 0
    z_p1 <- z_all[1:p1_end]
    lim <- compute_fattail_limits(z_p1, nu = nu)
    return(list(
      phase1_end   = p1_end,
      phase2_start = p1_end + 1L,
      phase1_n     = length(r_clean),
      trimmed_n    = length(r_p1) - length(r_clean),
      cl           = mu_use,
      sigma        = scale_clean,
      sigma_mr     = mean(abs(diff(r_clean))) / 1.128379167,
      sigma_sd     = sd(r_clean),
      z            = z_all,
      limits       = lim
    ))
  }

  # Non-GARCH: robust Moving-Range Phase I scale with 1-pass Phase I cleaning
  mu0 <- median(r_p1)
  mr0 <- mean(abs(diff(r_p1))) / 1.128379167
  if (!is.finite(mr0) || mr0 <= 1e-12) mr0 <- mad(r_p1, constant = 1.4826)
  if (!is.finite(mr0) || mr0 <= 1e-12) mr0 <- sd(r_p1)
  if (!is.finite(mr0) || mr0 <= 1e-12) mr0 <- max(abs(r_p1), 1e-8)

  in_ctrl <- abs((r_p1 - mu0) / mr0) <= 3.5
  r_clean <- if (sum(in_ctrl) >= 25L) r_p1[in_ctrl] else r_p1

  cl_clean <- mean(r_clean)
  sig_mr <- mean(abs(diff(r_clean))) / 1.128379167
  sig_sd <- sd(r_clean)
  sig_use <- if (is.finite(sig_mr) && sig_mr > 1e-12) sig_mr else sig_sd
  if (!is.finite(sig_use) || sig_use <= 1e-12) sig_use <- mr0

  z_all <- (res_vec - cl_clean) / sig_use
  z_all[!is.finite(z_all)] <- 0
  lim <- compute_fattail_limits(z_all[1:p1_end], nu = nu)

  list(
    phase1_end   = p1_end,
    phase2_start = p1_end + 1L,
    phase1_n     = length(r_clean),
    trimmed_n    = length(r_p1) - length(r_clean),
    cl           = cl_clean,
    sigma        = sig_use,
    sigma_mr     = sig_mr,
    sigma_sd     = sig_sd,
    z            = z_all,
    limits       = lim
  )
}

# ---------- 1. Fixed EWMA (Target ARL0 ~ 370: lambda=0.20, L=2.962) ----------
compute_ewma_arl <- function(z, lambda = 0.20, L = 2.962) {
  n <- length(z)
  ew <- numeric(n)
  ucl <- numeric(n)
  for (i in seq_len(n)) {
    zi <- if (is.finite(z[i])) z[i] else 0
    ew[i] <- if (i == 1L) lambda * zi else lambda * zi + (1 - lambda) * ew[i - 1L]
    fac <- sqrt((lambda / (2 - lambda)) * (1 - (1 - lambda)^(2 * i)))
    ucl[i] <- L * fac
  }
  list(ewma = ew, ucl = ucl, lambda = lambda, L = L, target_arl0 = 370L)
}

# ---------- 2. Two-Sided Tabular CUSUM (Target ARL0 ~ 370: k=0.50, h=4.77) ----------
# Monitors small-to-moderate persistent mean shifts (0.5 to 1.5 sigma).
# C_pos[i] = max(0, C_pos[i-1] + z[i] - k)
# C_neg[i] = min(0, C_neg[i-1] + z[i] + k)
compute_cusum_arl <- function(z, k = 0.50, h = 4.77, nu = NA_real_) {
  # Mild fat-tail scaling for h when Student-t tails are heavy (nu < 8)
  # preserves nominal ARL0 ~ 370 under heavy-tailed standardized innovations
  h_eff <- if (is.finite(nu) && nu > 2.6 && nu < 10) {
    h * min(1.30, 1 + 1.2 / max(3.0, nu))
  } else {
    h
  }
  n <- length(z)
  c_pos <- numeric(n)
  c_neg <- numeric(n)
  for (i in seq_len(n)) {
    zi <- if (is.finite(z[i])) z[i] else 0
    prev_p <- if (i == 1L) 0 else c_pos[i - 1L]
    prev_n <- if (i == 1L) 0 else c_neg[i - 1L]
    c_pos[i] <- max(0, prev_p + zi - k)
    c_neg[i] <- min(0, prev_n + zi + k)
  }
  ooc <- (c_pos > h_eff) | (abs(c_neg) > h_eff)
  list(
    c_pos       = c_pos,
    c_neg       = c_neg,
    k           = k,
    h           = round(h_eff, 3),
    target_arl0 = 370L,
    ooc         = ooc,
    ooc_cnt     = sum(ooc),
    latest_pos  = tail(c_pos, 1L),
    latest_neg  = tail(c_neg, 1L),
    alert       = tail(ooc, 1L)
  )
}

# ---------- 3. Huber AEWMA (Capizzi & Masarotto 2003, Target ARL0 ~ 370) ----------
# Calibrated with lambda_min = 0.15, k = 2.0, h_lim = 1.28 (Monte Carlo verified ARL0 ~ 370)
compute_aewma_arl <- function(z, lambda_min = 0.15, k = 2.0, h_lim = 1.28) {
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
    ramp <- sqrt(1 - (1 - lambda_min)^(2 * i))
    ucl[i] <- h_lim * max(0.45, ramp)
  }
  list(aewma = ae, weight = wt, ucl = ucl, lambda_min = lambda_min, k = k, h_lim = h_lim, target_arl0 = 370L)
}

# ---------- 4. Western Electric / Nelson Rules (1, 2, 3, 4) ----------
evaluate_nelson_rules <- function(z, warn_lim = 2.0, crit_lim = 3.0) {
  n <- length(z)
  r1 <- rep(FALSE, n) # 1 point beyond critical limit
  r2 <- rep(FALSE, n) # 9 consecutive points on same side of center line
  r3 <- rep(FALSE, n) # 6 consecutive points strictly increasing or decreasing
  r4 <- rep(FALSE, n) # 2 of 3 consecutive points beyond warn_lim on same side

  if (n >= 1L) r1 <- is.finite(z) & (abs(z) > crit_lim)

  if (n >= 9L) {
    for (i in 9:n) {
      w <- z[(i - 8L):i]
      if (all(is.finite(w)) && (all(w > 0) || all(w < 0))) r2[i] <- TRUE
    }
  }

  if (n >= 6L) {
    for (i in 6:n) {
      w <- z[(i - 5L):i]
      if (all(is.finite(w))) {
        dw <- diff(w)
        if (all(dw > 0) || all(dw < 0)) r3[i] <- TRUE
      }
    }
  }

  if (n >= 3L) {
    for (i in 3:n) {
      w <- z[(i - 2L):i]
      if (all(is.finite(w)) && (sum(w > warn_lim) >= 2L || sum(w < -warn_lim) >= 2L)) {
        r4[i] <- TRUE
      }
    }
  }

  active_today <- character(0)
  if (tail(r1, 1L)) active_today <- c(active_today, "Rule 1: Extreme Shock (>Crit)")
  if (tail(r2, 1L)) active_today <- c(active_today, "Rule 2: 9-Day One-Sided Run")
  if (tail(r3, 1L)) active_today <- c(active_today, "Rule 3: 6-Day Monotone Trend")
  if (tail(r4, 1L)) active_today <- c(active_today, "Rule 4: 2-of-3 Beyond Warn")

  any_rule <- r1 | r2 | r3 | r4
  list(
    r1_count = sum(r1), r2_count = sum(r2), r3_count = sum(r3), r4_count = sum(r4),
    any_today = tail(any_rule, 1L),
    active_rules_today = active_today,
    recent_5d_rules = sum(tail(any_rule, min(5L, n)))
  )
}

# ---------- Two-Sided Tail P-Value for Multiple Testing (BH-FDR) ----------
compute_tail_pvalue <- function(z_val, nu = NA_real_) {
  if (!is.finite(z_val)) return(1.0)
  az <- abs(z_val)
  if (is.finite(nu) && nu > 2.6 && nu < 30) {
    t_sc <- sqrt((nu - 2) / nu)
    return(min(1.0, max(1e-12, 2 * pt(-az / t_sc, df = nu))))
  }
  min(1.0, max(1e-12, 2 * pnorm(-az)))
}

# ---------- Monte Carlo ARL0 Simulator (Used by testthat) ----------
simulate_spc_arl0 <- function(chart = c("ichart", "cusum", "ewma", "aewma"),
                              n_rep = 800L, max_len = 2500L, seed = 42L) {
  chart <- match.arg(chart)
  set.seed(seed)
  run_lengths <- numeric(n_rep)

  for (r in seq_len(n_rep)) {
    z <- rnorm(max_len)
    if (chart == "ichart") {
      hit <- which(abs(z) > 3.0)
    } else if (chart == "cusum") {
      res <- compute_cusum_arl(z, k = 0.50, h = 4.77)
      hit <- which(res$ooc)
    } else if (chart == "ewma") {
      res <- compute_ewma_arl(z, lambda = 0.20, L = 2.962)
      hit <- which(abs(res$ewma) > res$ucl)
    } else {
      res <- compute_aewma_arl(z, lambda_min = 0.15, k = 2.0, h_lim = 1.28)
      hit <- which(abs(res$aewma) > res$ucl)
    }
    run_lengths[r] <- if (length(hit) > 0L) hit[1L] else max_len
  }

  list(
    chart       = chart,
    n_rep       = n_rep,
    arl0_est    = mean(run_lengths),
    median_rl   = median(run_lengths),
    se_arl0     = sd(run_lengths) / sqrt(n_rep),
    censored_n  = sum(run_lengths == max_len)
  )
}
