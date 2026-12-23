# ==============================================================================
# R/lib/data_validation.R
# Rigorous Input Validation, Feed-Glitch Detection & Anomaly Logging (v3.0)
#
# Never drops anomalies silently! Every missing value, non-positive quote,
# stale flat run, and upstream 1-2 day snap-back feed glitch (e.g. MNT/VES/IRR
# decimal shifts or dual-rate flips) is logged explicitly to data_anomalies.json
# while genuine persistent economic devaluations (e.g. BOB/LYD/ARS) are
# preserved intact for downstream structural-break detection.
# ==============================================================================

validate_and_clean_fx <- function(hist_df, min_days = 120L, max_na_frac = 0.10) {
  stopifnot(is.data.frame(hist_df), "date" %in% names(hist_df))
  dates_all <- as.Date(hist_df$date)
  if (any(is.na(dates_all))) stop("Invalid date values detected in global_fx_history.csv")

  ord <- order(dates_all)
  hist_df <- hist_df[ord, , drop = FALSE]
  dates_all <- dates_all[ord]

  # Remove duplicate dates if any (log them)
  dup_mask <- duplicated(dates_all)
  anomalies <- list()
  if (any(dup_mask)) {
    for (d_dup in format(dates_all[dup_mask], "%Y-%m-%d")) {
      anomalies[[length(anomalies) + 1L]] <- list(
        code = "GLOBAL", date = d_dup, type = "duplicate_date",
        severity = "warn", detail = "Duplicate trading date removed (kept first occurrence)."
      )
    }
    hist_df <- hist_df[!dup_mask, , drop = FALSE]
    dates_all <- dates_all[!dup_mask]
  }

  n_days <- nrow(hist_df)
  if (n_days < min_days) {
    stop(sprintf("Fail-safe triggered: only %d trading days available (minimum required: %d).", n_days, min_days))
  }

  # Check missing weekday gaps (> 4 calendar days gap = missing holiday/feed gap)
  date_gaps <- as.integer(diff(dates_all))
  gap_idx <- which(date_gaps > 4L)
  for (gi in gap_idx) {
    anomalies[[length(anomalies) + 1L]] <- list(
      code = "GLOBAL",
      date = format(dates_all[gi + 1L], "%Y-%m-%d"),
      type = "missing_date_gap",
      severity = "info",
      detail = sprintf("Calendar gap of %d days between %s and %s.",
                       date_gaps[gi], format(dates_all[gi], "%Y-%m-%d"), format(dates_all[gi + 1L], "%Y-%m-%d"))
    )
  }

  dates_chr <- format(dates_all, "%Y-%m-%d")
  codes <- setdiff(names(hist_df), "date")
  cleaned <- list()
  currency_flags <- list()
  dropped_codes <- character(0)

  for (code in codes) {
    raw_v <- suppressWarnings(as.numeric(hist_df[[code]]))
    flags <- list(
      na_imputed = 0L,
      nonpos_repaired = 0L,
      glitch_repaired = 0L,
      max_flat_run = 1L,
      stale_warning = FALSE,
      dual_rate_warning = FALSE
    )

    # 1. Record originally missing entries BEFORE repairing non-positive values
    orig_na_idx <- which(is.na(raw_v))

    # 2. Detect zero/negative or non-finite values
    bad_nonpos <- which(!is.na(raw_v) & (!is.finite(raw_v) | raw_v <= 0))
    if (length(bad_nonpos) > 0L) {
      flags$nonpos_repaired <- length(bad_nonpos)
      for (idx in bad_nonpos) {
        anomalies[[length(anomalies) + 1L]] <- list(
          code = code, date = dates_chr[idx], type = "non_positive_rate",
          severity = "error", raw_value = raw_v[idx],
          detail = "Zero, negative, or non-finite quote replaced via linear interpolation."
        )
      }
      raw_v[bad_nonpos] <- NA_real_
    }

    # 3. Check missingness threshold
    na_idx <- which(is.na(raw_v))
    na_frac <- length(na_idx) / n_days
    if (na_frac > max_na_frac || sum(!is.na(raw_v)) < min_days) {
      dropped_codes <- c(dropped_codes, code)
      anomalies[[length(anomalies) + 1L]] <- list(
        code = code, date = dates_chr[n_days], type = "excessive_missingness",
        severity = "error", detail = sprintf("Excluded: %.1f%% missing values (> %.0f%% cap).", na_frac * 100, max_na_frac * 100)
      )
      next
    }

    if (length(orig_na_idx) > 0L) {
      flags$na_imputed <- length(orig_na_idx)
      for (idx in orig_na_idx) {
        anomalies[[length(anomalies) + 1L]] <- list(
          code = code, date = dates_chr[idx], type = "missing_quote",
          severity = "info", detail = "Missing weekday quote linearly interpolated."
        )
      }
    }

    # Linear interpolation for missing entries
    idx_seq <- seq_len(n_days)
    y <- if (any(is.na(raw_v))) {
      approx(x = idx_seq[!is.na(raw_v)], y = raw_v[!is.na(raw_v)], xout = idx_seq, rule = 2)$y
    } else {
      raw_v
    }

    # 3. Detect upstream 1-2 day snap-back feed glitches (e.g. MNT -99.96%/+277136%, VES +10043%/-98.98%)
    # A glitch is strictly a huge spike (|log(y_t / y_{t-1})| > 0.30, i.e. >35% up or >26% down)
    # that REVERTS within 1 or 2 trading days back within 10% of y_{t-1}.
    # Persistent shifts (like BOB +43% de-peg or ARS +11% jump) do NOT revert and are preserved!
    i <- 2L
    while (i <= (n_days - 1L)) {
      lr <- abs(log(y[i] / y[i - 1L]))
      if (is.finite(lr) && lr > 0.30) {
        # Check 1-day snap-back
        rev1 <- abs(log(y[i + 1L] / y[i - 1L])) < 0.10
        # Check 2-day snap-back
        rev2 <- (i + 2L <= n_days) && (abs(log(y[i + 2L] / y[i - 1L])) < 0.10) && (abs(log(y[i + 1L] / y[i])) < 0.15)
        if (rev1) {
          old_val <- y[i]
          new_val <- 0.5 * (y[i - 1L] + y[i + 1L])
          y[i] <- new_val
          flags$glitch_repaired <- flags$glitch_repaired + 1L
          anomalies[[length(anomalies) + 1L]] <- list(
            code = code, date = dates_chr[i], type = "feed_glitch_snapback",
            severity = "warn",
            raw_value = signif(old_val, 6),
            repaired_value = signif(new_val, 6),
            detail = sprintf("1-day snap-back quote glitch (|log-jump|=%.2f) repaired using adjacent sessions.", lr)
          )
          i <- i + 2L
          next
        } else if (rev2) {
          old1 <- y[i]; old2 <- y[i + 1L]
          y[i]      <- y[i - 1L] + (y[i + 2L] - y[i - 1L]) / 3
          y[i + 1L] <- y[i - 1L] + 2 * (y[i + 2L] - y[i - 1L]) / 3
          flags$glitch_repaired <- flags$glitch_repaired + 2L
          anomalies[[length(anomalies) + 1L]] <- list(
            code = code, date = dates_chr[i], type = "feed_glitch_snapback",
            severity = "warn",
            raw_value = signif(old1, 6),
            repaired_value = signif(y[i], 6),
            detail = sprintf("2-day snap-back quote glitch (|log-jump|=%.2f) repaired using adjacent sessions.", lr)
          )
          i <- i + 3L
          next
        }
      }
      i <- i + 1L
    }

    # Check if persistent huge bimodal oscillation exists (e.g. IRR official vs parallel feed flipping > 3x)
    lr_after <- abs(diff(log(y)))
    extreme_flips <- sum(lr_after > 0.70, na.rm = TRUE)
    if (extreme_flips >= 2L) {
      flags$dual_rate_warning <- TRUE
      anomalies[[length(anomalies) + 1L]] <- list(
        code = code, date = dates_chr[which(lr_after > 0.70)[1L] + 1L],
        type = "dual_rate_feed_flip", severity = "warn",
        detail = sprintf("%d extreme (>100%%) regime/feed jumps persisted; flagged for post-break or cautious interpretation.", extreme_flips)
      )
    }

    # 4. Detect stale/flat quote runs (ignoring true pegs handled downstream, but logging longest run)
    rle_y <- rle(round(y, 8))
    max_run <- max(rle_y$lengths)
    flags$max_flat_run <- as.integer(max_run)
    cv_y <- sd(y) / mean(y)
    # Stale warning if floating currency (CV >= 0.0005) has >= 15 consecutive identical days
    if (cv_y >= 0.0005 && max_run >= 15L) {
      flags$stale_warning <- TRUE
      anomalies[[length(anomalies) + 1L]] <- list(
        code = code, date = dates_chr[n_days], type = "stale_quote_run",
        severity = "warn",
        detail = sprintf("Floating currency exhibited %d consecutive identical quotes (possible stale feed).", max_run)
      )
    }

    cleaned[[code]] <- y
    currency_flags[[code]] <- flags
  }

  if (length(cleaned) < 50L) {
    stop(sprintf("Fail-safe triggered: only %d valid currencies passed validation (< 50).", length(cleaned)))
  }

  list(
    dates          = dates_all,
    dates_chr      = dates_chr,
    n_days         = n_days,
    codes          = names(cleaned),
    series         = cleaned,
    currency_flags = currency_flags,
    dropped_codes  = dropped_codes,
    anomalies      = anomalies,
    summary = list(
      total_checked     = length(codes),
      valid_currencies  = length(cleaned),
      dropped_count     = length(dropped_codes),
      total_anomalies   = length(anomalies),
      glitches_repaired = sum(vapply(currency_flags, function(f) f$glitch_repaired, integer(1))),
      na_imputed        = sum(vapply(currency_flags, function(f) f$na_imputed, integer(1))),
      stale_warnings    = sum(vapply(currency_flags, function(f) as.integer(f$stale_warning), integer(1))),
      dual_rate_flags   = sum(vapply(currency_flags, function(f) as.integer(f$dual_rate_warning), integer(1)))
    )
  )
}
