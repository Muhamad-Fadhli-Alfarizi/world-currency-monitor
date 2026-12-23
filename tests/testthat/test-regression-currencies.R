# ==============================================================================
# tests/testthat/test-regression-currencies.R
# Regression Suite on Mandatory Benchmark Currencies:
#   Floating Majors & EM: IDR, EUR, JPY, GBP, BRL
#   Pegged Regime       : SAR
#   Structural Break    : BOB (and ARS)
# ==============================================================================

library(testthat)
library(jsonlite)
source("../../R/lib/schema_validate.R")

curr_dir <- "../../docs/data/currencies"

test_that("Mandatory floating anchor currencies (IDR, EUR, JPY, GBP, BRL) pass full v3.0 invariants", {
  for (cd in c("IDR", "EUR", "JPY", "GBP", "BRL")) {
    fp <- file.path(curr_dir, paste0(cd, ".json"))
    skip_if_not(file.exists(fp), paste("Missing", fp))
    d <- fromJSON(fp, simplifyVector = FALSE)
    vr <- validate_currency_detail(d, expected_code = cd)
    expect_true(vr$ok, info = paste(cd, paste(vr$errors, collapse = "; ")))
    expect_equal(d$regime, "active")

    # All 6 models present including KFAS
    expect_true(all(c("arima", "garch", "gjr_garch", "ets", "theta", "kfas") %in% names(d$models)))
    # Quad SPC series aligned with dates
    n_t <- length(d$series$dates)
    expect_equal(length(d$series$z_scores), n_t)
    expect_equal(length(d$series$ewma), n_t)
    expect_equal(length(d$series$aewma), n_t)
    expect_equal(length(d$series$cusum_pos), n_t)
    expect_equal(length(d$series$cusum_neg), n_t)
    # 30-day volatility forecast present
    expect_equal(length(d$forecast$vol_forecast_pct), 30L)
    # Honest DM verdict string present
    expect_true(d$backtest$baseline_verdict %in% c("Beats Baseline (DM p < 0.05)", "Equivalent to Baseline", "Fallback to Naive"))
  }
})

test_that("Pegged benchmark currency (SAR) is properly isolated", {
  fp <- file.path(curr_dir, "SAR.json")
  skip_if_not(file.exists(fp), "Missing SAR.json")
  d <- fromJSON(fp, simplifyVector = FALSE)
  expect_equal(d$regime, "pegged")
  expect_equal(d$spc$status, "Pegged")
  expect_false(isTRUE(d$backtest$dm_beats_baseline))
})

test_that("Structural break currencies (BOB / ARS) are flagged cleanly without NaN/Inf", {
  for (cd in c("BOB", "ARS")) {
    fp <- file.path(curr_dir, paste0(cd, ".json"))
    skip_if_not(file.exists(fp), paste("Missing", fp))
    d <- fromJSON(fp, simplifyVector = FALSE)
    vr <- validate_currency_detail(d, expected_code = cd)
    expect_true(vr$ok, info = paste(cd, paste(vr$errors, collapse = "; ")))
    expect_true(isTRUE(d$structural_break$regime_change), info = paste(cd, "should flag structural break"))
  }
})
