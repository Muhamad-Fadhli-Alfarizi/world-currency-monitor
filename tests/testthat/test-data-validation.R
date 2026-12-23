# ==============================================================================
# tests/testthat/test-data-validation.R
# Verifies Data Quality Guardrails: Snap-Back Glitch Repair vs Real Breaks
# ==============================================================================

library(testthat)
source("../../R/lib/data_validation.R")
source("../../R/lib/regime_breaks.R")

test_that("validate_and_clean_fx repairs 1-day snap-back glitches and logs them without losing persistent breaks", {
  n <- 160L
  dates <- seq.Date(as.Date("2025-01-01"), by = "day", length.out = n)
  set.seed(123)
  base_rate <- cumprod(c(100, exp(rnorm(n - 1L, 0, 0.004))))

  # Inject 1-day 100x glitch (like VES)
  glitch_rate <- base_rate
  glitch_rate[80] <- glitch_rate[79] * 100

  # Inject genuine persistent 40% devaluation (like BOB)
  break_rate <- base_rate
  break_rate[90:n] <- break_rate[90:n] * 1.40

  # Inject a zero quote & NA
  dirty_rate <- base_rate
  dirty_rate[40] <- 0
  dirty_rate[55] <- NA

  df <- data.frame(
    date = format(dates, "%Y-%m-%d"),
    GLITCH = glitch_rate,
    BREAK  = break_rate,
    DIRTY  = dirty_rate,
    stringsAsFactors = FALSE
  )

  # Pad to >= 50 valid currencies to satisfy fail-safe minimum
  for (k in seq_len(50)) df[[sprintf("C%02d", k)]] <- base_rate * (1 + k * 0.001)

  res <- validate_and_clean_fx(df, min_days = 100L)

  # 1. Glitch MUST be repaired & logged
  expect_equal(res$currency_flags$GLITCH$glitch_repaired, 1L)
  expect_lt(abs(res$series$GLITCH[80] - base_rate[80]) / base_rate[80], 0.05)

  # 2. Persistent break MUST NOT be erased as a glitch!
  expect_equal(res$currency_flags$BREAK$glitch_repaired, 0L)
  expect_gt(res$series$BREAK[95] / res$series$BREAK[85], 1.30)

  # 3. Structural break detector MUST catch BREAK around index 90
  brk <- detect_structural_breaks(res$series$BREAK, res$dates_chr)
  expect_true(brk$regime_change)
  expect_lte(abs(brk$break_idx - 90L), 3L)

  # 4. Zero & NA repaired and logged
  expect_equal(res$currency_flags$DIRTY$nonpos_repaired, 1L)
  expect_equal(res$currency_flags$DIRTY$na_imputed, 1L)
  expect_true(all(res$series$DIRTY > 0 & is.finite(res$series$DIRTY)))
})
