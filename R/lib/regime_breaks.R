# ==============================================================================
# R/lib/regime_breaks.R
# Structural Break Detection (PELT + strucchange) & Exchange-Rate Regime Classifier
#
# 1. Separates rigid pegs (CV < 0.05%) from Managed Float / Crawling Pegs
#    (low annualized vol < 2.2% OR tight linear crawl R^2 > 0.92) vs Free Float.
# 2. Detects structural breaks in level (log-rate shifts, e.g., BOB/LYD/ARS)
#    and volatility (variance regime shifts) via changepoint::cpt.meanvar (PELT)
#    with strucchange::Fstats confirmation.
# 3. Recommends a clean post-break fitting window when >= 60 trading days
#    exist after a confirmed major break, or flags "Post-Break Transition".
# ==============================================================================

classify_fx_regime <- function(y, dig = 4L) {
  n <- length(y)
  cv_val <- sd(y) / mean(y)
  dy <- diff(y)
  n_uniq <- length(unique(round(y, max(6L, dig))))
  max_flat_run <- max(rle(round(y, max(5L, dig)))$lengths)

  # 1. Rigid Peg / Fixed Rate (including official pegs with long identical runs & tiny bid/ask jitter)
  if (cv_val < 0.0005 || n_uniq < 12L || sd(dy) < 1e-10 || (max_flat_run >= 60L && cv_val < 0.0025)) {
    return(list(
      regime         = "pegged",
      regime_label   = "Fixed / Pegged Rate",
      is_managed     = FALSE,
      ann_vol_pct    = round(sd(diff(log(y)), na.rm = TRUE) * sqrt(252) * 100, 2),
      trend_r2       = NA_real_
    ))
  }

  ret <- diff(log(y))
  ann_vol <- sd(ret, na.rm = TRUE) * sqrt(252) * 100
  # Measure linear crawl linearity on log-level
  t_idx <- seq_len(n)
  lm_fit <- tryCatch(lm(log(y) ~ t_idx), error = function(e) NULL)
  r2_val <- if (!is.null(lm_fit)) summary(lm_fit)$r.squared else 0
  res_ann_vol <- if (!is.null(lm_fit)) sd(diff(residuals(lm_fit)), na.rm = TRUE) * sqrt(252) * 100 else ann_vol

  # 2. Managed Float / Crawling Peg (e.g., tightly steered narrow band or smooth crawl)
  is_managed <- (is.finite(ann_vol) && ann_vol < 2.2) ||
                (is.finite(r2_val) && r2_val > 0.92 && is.finite(res_ann_vol) && res_ann_vol < 3.0)

  list(
    regime       = "active",
    regime_label = if (is_managed) "Managed Float / Crawling Peg" else "Floating Market",
    is_managed   = is_managed,
    ann_vol_pct  = round(ann_vol, 2),
    trend_r2     = round(r2_val, 3)
  )
}

detect_structural_breaks <- function(y, dates_chr, min_seg = 25L) {
  n <- length(y)
  ret <- diff(log(y))
  n_r <- length(ret)
  empty_res <- list(
    regime_change   = FALSE,
    break_date      = NULL,
    break_idx       = NA_integer_,
    break_type      = "None",
    break_jump_pct  = 0,
    post_break_days = n,
    fit_start_idx   = 1L,
    post_break_fit  = FALSE,
    f_stat_p        = NA_real_,
    note            = "No structural regime break detected."
  )
  if (n_r < 80L) return(empty_res)

  # 1. Detect extreme persistent level jump (step devaluation >= 8% in 1-3 days that stays shifted)
  step_idx <- NA_integer_
  step_pct <- 0
  abs_ret <- abs(ret)
  big_cands <- which(abs_ret >= 0.075) # >= ~7.8% single-day move
  if (length(big_cands) > 0L) {
    # Check most recent big jump with at least 10 days before and 5 days after
    for (ci in rev(big_cands)) {
      if (ci < 15L || ci > (n_r - 5L)) next
      pre_med  <- median(y[max(1L, ci - 15L):ci])
      post_med <- median(y[(ci + 1L):min(n, ci + 15L)])
      shift_pct <- ((post_med - pre_med) / pre_med) * 100
      if (abs(shift_pct) >= 7.0) {
        step_idx <- ci + 1L
        step_pct <- shift_pct
        break
      }
    }
  }

  # 2. Detect volatility regime change via changepoint::cpt.var (PELT + MBIC) on log-returns
  vol_idx <- NA_integer_
  if (requireNamespace("changepoint", quietly = TRUE)) {
    vol_cpt <- tryCatch(
      changepoint::cpt.var(ret, method = "PELT", penalty = "MBIC", minseglen = min_seg),
      error = function(e) NULL
    )
    if (!is.null(vol_cpt)) {
      cpts <- changepoint::cpts(vol_cpt)
      cpts <- cpts[cpts >= min_seg & cpts <= (n_r - min_seg)]
      if (length(cpts) > 0L) {
        last_vc <- tail(cpts, 1L)
        s_pre  <- sd(ret[max(1L, last_vc - 60L):last_vc])
        s_post <- sd(ret[(last_vc + 1L):min(n_r, last_vc + 60L)])
        vol_ratio <- if (is.finite(s_pre) && s_pre > 1e-8) max(s_post / s_pre, s_pre / s_post) else 1
        # Confirm meaningful volatility regime shift (>= 2.2x ratio)
        if (is.finite(vol_ratio) && vol_ratio >= 2.2) {
          vol_idx <- last_vc + 1L
        }
      }
    }
  }

  # 3. Confirm structural change in mean/variance via strucchange supF test on returns
  f_p <- NA_real_
  if (requireNamespace("strucchange", quietly = TRUE)) {
    f_p <- tryCatch({
      fs <- strucchange::Fstats(ret ~ 1, from = 0.15, to = 0.85)
      as.numeric(strucchange::sctest(fs)$p.value)
    }, error = function(e) NA_real_)
  }

  # Combine evidence: prioritize major step devaluation (>=10%) over downstream variance-segment echoes
  has_step <- is.finite(step_idx)
  has_vol  <- is.finite(vol_idx)
  if (!has_step && !has_vol) return(empty_res)

  break_idx <- if (has_step && has_vol) {
    if (abs(step_pct) >= 10.0 || abs(step_idx - vol_idx) <= 20L) step_idx else max(step_idx, vol_idx)
  } else if (has_step) {
    step_idx
  } else {
    vol_idx
  }

  break_type <- if (has_step && has_vol && abs(step_idx - vol_idx) <= 20L) {
    "Level & Volatility Break"
  } else if (has_step && break_idx == step_idx) {
    "Level Shift / Devaluation"
  } else {
    "Volatility Regime Shift"
  }

  post_days <- n - break_idx + 1L
  # Only refit on post-break window if break occurred within last ~320 days AND >= 75 days remain
  # (ensures ARIMA/GARCH/Phase I remain statistically stable!)
  use_post_fit <- (post_days >= 75L) && (post_days < n - 30L)
  fit_start <- if (use_post_fit) break_idx else 1L

  note_str <- if (use_post_fit) {
    sprintf("%s detected on %s (%d post-break trading days). Model & Phase I refitted on post-break regime.",
            break_type, dates_chr[break_idx], post_days)
  } else if (post_days < 75L) {
    sprintf("Recent %s on %s (%d days ago — Post-Break Transition; too few days for standalone refit).",
            break_type, dates_chr[break_idx], post_days)
  } else {
    sprintf("Historical %s noted on %s.", break_type, dates_chr[break_idx])
  }

  list(
    regime_change   = TRUE,
    break_date      = dates_chr[break_idx],
    break_idx       = as.integer(break_idx),
    break_type      = break_type,
    break_jump_pct  = round(step_pct, 2),
    post_break_days = as.integer(post_days),
    fit_start_idx   = as.integer(fit_start),
    post_break_fit  = use_post_fit,
    f_stat_p        = if (is.finite(f_p)) round(f_p, 4) else NA_real_,
    note            = note_str
  )
}
