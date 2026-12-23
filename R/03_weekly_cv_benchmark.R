# ==============================================================================
# R/03_weekly_cv_benchmark.R
# Weekly Parallel 60-Origin Rolling-Origin CV Benchmark (v3.0)
#
# Evaluates ALL active floating currencies across 60 expanding/rolling origins
# and horizons h in {1, 5, 10, 20, 30} trading days:
#   - Mandatory baselines : Naive (RW) & Random Walk with Drift
#   - Candidate pool      : ARIMA, ARIMA-GARCH(1,1)-t, ARIMA-GJR-GARCH(1,1)-t,
#                           ETS, Theta, Local-Level (KFAS), & Forecast Combination
#   - Proper scoring      : MASE, RMSE, MAE, MAPE, Winkler Interval Score (80/95),
#                           CRPS, Empirical Coverage (80%/95% Parametric vs Conformal)
#   - Significance Gate   : One-sided Diebold-Mariano (DM) vs BOTH Naive & Drift
#
# Usage:
#   Rscript R/03_weekly_cv_benchmark.R
#   Rscript R/03_weekly_cv_benchmark.R --subset=IDR,EUR,JPY,GBP,BRL,SAR,BOB,ARS
# ==============================================================================

suppressPackageStartupMessages({
  library(forecast)
  library(tseries)
  library(lmtest)
  library(rugarch)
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

args <- commandArgs(trailingOnly = TRUE)
subset_arg <- grep("^--subset=", args, value = TRUE)
origins_arg <- grep("^--origins=", args, value = TRUE)
subset_codes <- if (length(subset_arg) > 0L) {
  strsplit(sub("^--subset=", "", subset_arg[1L]), ",")[[1L]]
} else {
  NULL
}
n_origins_cfg <- if (length(origins_arg) > 0L) {
  as.integer(sub("^--origins=", "", origins_arg[1L]))
} else {
  60L
}

t0 <- proc.time()[["elapsed"]]
hist_df <- read.csv("data/global_fx_history.csv", stringsAsFactors = FALSE, check.names = FALSE)
clean   <- validate_and_clean_fx(hist_df)

target_codes <- if (!is.null(subset_codes)) intersect(subset_codes, clean$codes) else clean$codes
n_workers <- min(8L, max(1L, parallel::detectCores(logical = FALSE) - 1L))
if (is.na(n_workers) || n_workers < 1L) n_workers <- min(4L, max(1L, parallel::detectCores() - 1L))

cat(sprintf("[Weekly CV v3.0] Running %d-origin multi-horizon CV on %d currencies using %d parallel workers...\n",
            n_origins_cfg, length(target_codes), n_workers))

# Load existing registry when running subset so we merge rather than wipe
reg_path <- "data/cv_registry.json"
existing_reg <- if (!is.null(subset_codes) && file.exists(reg_path)) {
  tryCatch(fromJSON(reg_path, simplifyVector = FALSE), error = function(e) list(currencies = list()))
} else {
  list(currencies = list())
}
if (is.null(existing_reg$currencies)) existing_reg$currencies <- list()

plan(multisession, workers = n_workers)
on.exit(plan(sequential), add = TRUE)

cv_worker <- function(cd) {
  y <- clean$series[[cd]]
  reg <- classify_fx_regime(y)
  if (reg$regime == "pegged") {
    return(list(
      code = cd, regime = "pegged", regime_label = reg$regime_label,
      n_origins = 0L, dm_beats_baseline = FALSE,
      baseline_verdict = "Fixed / Pegged Rate",
      recommended_model = "naive", recommended_active = "arima",
      vol_cluster_sig = FALSE, vol_cv_winner = "arima"
    ))
  }
  brk <- detect_structural_breaks(y, clean$dates_chr)
  # Use post-break segment if long enough (>= 180 days) for clean CV; else full series
  y_cv <- if (brk$post_break_fit && (length(y) - brk$fit_start_idx + 1L) >= 180L) {
    y[brk$fit_start_idx:length(y)]
  } else {
    y
  }
  res <- run_currency_rolling_cv(y_cv, n_origins = n_origins_cfg,
                                 horizons = c(1L, 5L, 10L, 20L, 30L),
                                 include_garch = TRUE, garch_refit_every = 8L)
  if (is.null(res)) return(NULL)
  res$code <- cd
  res$regime <- reg$regime
  res$regime_label <- reg$regime_label
  res$break_date <- brk$break_date
  res
}

cv_results <- future_lapply(target_codes, cv_worker, future.seed = TRUE)
names(cv_results) <- target_codes

# Merge into registry
for (cd in target_codes) {
  if (!is.null(cv_results[[cd]])) {
    existing_reg$currencies[[cd]] <- cv_results[[cd]]
  }
}

# Build cross-currency aggregate CV scorecard
act_entries <- Filter(function(x) !is.null(x) && identical(x$regime, "active") && !is.null(x$metrics), existing_reg$currencies)
n_act <- length(act_entries)

dm_beats_n <- sum(vapply(act_entries, function(x) isTRUE(x$dm_beats_baseline), logical(1)))
equiv_n    <- sum(vapply(act_entries, function(x) identical(x$baseline_verdict, "Equivalent to Baseline"), logical(1)))
fallback_n <- sum(vapply(act_entries, function(x) identical(x$baseline_verdict, "Fallback to Naive"), logical(1)))

# Aggregate Parametric vs Conformal empirical coverage by horizon
horizons_chr <- c("h1", "h5", "h10", "h20", "h30")
cov_by_h <- list()
for (hi in seq_along(horizons_chr)) {
  hk <- horizons_chr[hi]
  p80 <- vapply(act_entries, function(x) {
    m <- x$metrics[[x$recommended_active]]$by_horizon[[hk]]$cov_80
    if (is.null(m)) NA_real_ else as.numeric(m)
  }, numeric(1))
  p95 <- vapply(act_entries, function(x) {
    m <- x$metrics[[x$recommended_active]]$by_horizon[[hk]]$cov_95
    if (is.null(m)) NA_real_ else as.numeric(m)
  }, numeric(1))
  c80 <- vapply(act_entries, function(x) {
    v <- x$conformal$cov80_oos
    if (is.null(v) || length(v) < hi) NA_real_ else as.numeric(v[[hi]])
  }, numeric(1))
  c95 <- vapply(act_entries, function(x) {
    v <- x$conformal$cov95_oos
    if (is.null(v) || length(v) < hi) NA_real_ else as.numeric(v[[hi]])
  }, numeric(1))
  cov_by_h[[hk]] <- list(
    h              = as.integer(sub("^h", "", hk)),
    parametric_80  = round(mean(p80, na.rm = TRUE), 1),
    parametric_95  = round(mean(p95, na.rm = TRUE), 1),
    conformal_80   = round(mean(c80, na.rm = TRUE), 1),
    conformal_95   = round(mean(c95, na.rm = TRUE), 1),
    nominal_80     = 80.0,
    nominal_95     = 95.0
  )
}

# Aggregate model win counts & median MASE per model across all evaluated currencies
model_names_all <- c("naive", "drift", "arima", "garch", "gjr_garch", "ets", "theta", "kfas", "ensemble")
model_leaderboard <- lapply(model_names_all, function(mid) {
  m1  <- vapply(act_entries, function(x) if (!is.null(x$metrics[[mid]])) as.numeric(x$metrics[[mid]]$mase_1d) else NA_real_, numeric(1))
  ma  <- vapply(act_entries, function(x) if (!is.null(x$metrics[[mid]])) as.numeric(x$metrics[[mid]]$mase_avg) else NA_real_, numeric(1))
  mp1 <- vapply(act_entries, function(x) if (!is.null(x$metrics[[mid]])) as.numeric(x$metrics[[mid]]$mape_1d) else NA_real_, numeric(1))
  mp3 <- vapply(act_entries, function(x) if (!is.null(x$metrics[[mid]])) as.numeric(x$metrics[[mid]]$mape_30d) else NA_real_, numeric(1))
  w95 <- vapply(act_entries, function(x) if (!is.null(x$metrics[[mid]])) as.numeric(x$metrics[[mid]]$rel_winkler_95) else NA_real_, numeric(1))
  crp <- vapply(act_entries, function(x) if (!is.null(x$metrics[[mid]])) as.numeric(x$metrics[[mid]]$rel_crps) else NA_real_, numeric(1))
  c80 <- vapply(act_entries, function(x) if (!is.null(x$metrics[[mid]])) as.numeric(x$metrics[[mid]]$cov_80_avg) else NA_real_, numeric(1))
  c95 <- vapply(act_entries, function(x) if (!is.null(x$metrics[[mid]])) as.numeric(x$metrics[[mid]]$cov_95_avg) else NA_real_, numeric(1))
  wins <- sum(vapply(act_entries, function(x) identical(x$recommended_active, mid), logical(1)))
  dm_wins <- sum(vapply(act_entries, function(x) isTRUE(x$dm_beats_baseline) && identical(x$recommended_active, mid), logical(1)))
  list(
    id               = mid,
    median_mase_1d   = round(median(m1, na.rm = TRUE), 4),
    median_mase_avg  = round(median(ma, na.rm = TRUE), 4),
    median_mape_1d   = round(median(mp1, na.rm = TRUE), 3),
    median_mape_30d  = round(median(mp3, na.rm = TRUE), 2),
    median_winkler95 = round(median(w95, na.rm = TRUE), 3),
    median_crps      = round(median(crp, na.rm = TRUE), 3),
    mean_cov_80      = round(mean(c80, na.rm = TRUE), 1),
    mean_cov_95      = round(mean(c95, na.rm = TRUE), 1),
    best_cand_count  = wins,
    dm_verified_wins = dm_wins
  )
})

elapsed <- round(proc.time()[["elapsed"]] - t0, 2)
now_utc <- format(Sys.time(), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC")

reg_out <- list(
  schema_version = "3.0",
  updated_at_utc = now_utc,
  history_end    = max(clean$dates_chr),
  n_origins      = n_origins_cfg,
  horizons       = c(1L, 5L, 10L, 20L, 30L),
  runtime_sec    = elapsed,
  summary = list(
    evaluated_active   = n_act,
    dm_beats_count     = dm_beats_n,
    dm_beats_pct       = if (n_act > 0L) round(100 * dm_beats_n / n_act, 1) else 0,
    equivalent_count   = equiv_n,
    fallback_count     = fallback_n,
    coverage_by_h      = cov_by_h,
    parametric_cov_80  = round(mean(vapply(cov_by_h, function(z) z$parametric_80, numeric(1)), na.rm = TRUE), 1),
    parametric_cov_95  = round(mean(vapply(cov_by_h, function(z) z$parametric_95, numeric(1)), na.rm = TRUE), 1),
    conformal_cov_80   = round(mean(vapply(cov_by_h, function(z) z$conformal_80, numeric(1)), na.rm = TRUE), 1),
    conformal_cov_95   = round(mean(vapply(cov_by_h, function(z) z$conformal_95, numeric(1)), na.rm = TRUE), 1),
    model_leaderboard  = model_leaderboard
  ),
  currencies = existing_reg$currencies
)

# Atomic write to data/cv_registry.json & docs/data/cv_summary.json
tmp_reg <- paste0(reg_path, ".tmp")
write_json(reg_out, tmp_reg, auto_unbox = TRUE, na = "null", digits = 5)
file.rename(tmp_reg, reg_path)

dir.create("docs/data", recursive = TRUE, showWarnings = FALSE)
cv_pub <- list(
  schema_version = "3.0",
  updated_at_utc = now_utc,
  history_end    = max(clean$dates_chr),
  n_origins      = n_origins_cfg,
  horizons       = c(1L, 5L, 10L, 20L, 30L),
  runtime_sec    = elapsed,
  summary        = reg_out$summary
)
tmp_pub <- "docs/data/cv_summary.json.tmp"
write_json(cv_pub, tmp_pub, auto_unbox = TRUE, na = "null", digits = 4)
file.rename(tmp_pub, "docs/data/cv_summary.json")

cat("====================================================================\n")
cat(sprintf("[Weekly CV v3.0] COMPLETE in %.1fs (%d active currencies, %d origins)\n", elapsed, n_act, n_origins_cfg))
cat(sprintf("DM Gate          : %d/%d (%.1f%%) Beats Baseline (p<0.05) | %d Equivalent | %d Fallback\n",
            dm_beats_n, n_act, reg_out$summary$dm_beats_pct, equiv_n, fallback_n))
cat(sprintf("Empirical Cov 80 : Parametric = %.1f%% | Conformal = %.1f%% (Target 80.0%%)\n",
            reg_out$summary$parametric_cov_80, reg_out$summary$conformal_cov_80))
cat(sprintf("Empirical Cov 95 : Parametric = %.1f%% | Conformal = %.1f%% (Target 95.0%%)\n",
            reg_out$summary$parametric_cov_95, reg_out$summary$conformal_cov_95))
cat("====================================================================\n")
