# ==============================================================================
# tests/testthat/test-spc-arl.R
# Verifies SPC ARL0 Calibration via Monte Carlo Simulation & Nelson Rules 1-4
# ==============================================================================

library(testthat)
source("../../R/lib/spc_engine.R")

test_that("Shewhart I-Chart, CUSUM, EWMA, and AEWMA achieve controlled ARL0 under i.i.d. N(0,1)", {
  # Fast deterministic Monte Carlo verification (n_rep = 350 -> ~0.4s runtime, tight SE)
  ic <- simulate_spc_arl0("ichart", n_rep = 350L, max_len = 2500L, seed = 101L)
  cu <- simulate_spc_arl0("cusum",  n_rep = 350L, max_len = 2500L, seed = 102L)
  ew <- simulate_spc_arl0("ewma",   n_rep = 350L, max_len = 2500L, seed = 103L)
  ae <- simulate_spc_arl0("aewma",  n_rep = 350L, max_len = 2500L, seed = 104L)

  # Target ARL0 ~ 370 (accept realistic Monte Carlo band 240..560 for n_rep=350)
  expect_gt(ic$arl0_est, 240)
  expect_lt(ic$arl0_est, 560)
  expect_gt(cu$arl0_est, 240)
  expect_lt(cu$arl0_est, 580)
  expect_gt(ew$arl0_est, 240)
  expect_lt(ew$arl0_est, 580)
  expect_gt(ae$arl0_est, 180)
  expect_lt(ae$arl0_est, 700)
})

test_that("Fat-tail limits widen appropriately when Student-t degrees of freedom are low", {
  set.seed(7)
  z_heavy <- rt(300, df = 4) * sqrt((4 - 2) / 4)
  z_norm  <- rnorm(300)
  lim_heavy <- compute_fattail_limits(z_heavy, nu = 4.0)
  lim_norm  <- compute_fattail_limits(z_norm,  nu = NA_real_)

  expect_gt(lim_heavy$fattail_crit, lim_norm$gaussian_crit)
  expect_true(lim_heavy$fat_tail_adj)
  expect_gte(lim_heavy$fattail_crit, lim_heavy$fattail_warn)
})

test_that("Phase I / Phase II estimator isolates clean baseline from Phase II shock", {
  set.seed(11)
  res <- c(rnorm(180, 0, 10), rnorm(59, 0, 10), 65) # huge shock on final Phase II day
  p1 <- estimate_phase1_params(res, phase2_len = 60L, is_garch_std = FALSE)
  expect_equal(p1$phase1_end, 180L)
  expect_equal(p1$phase2_start, 181L)
  expect_gt(tail(p1$z, 1L), 4.5) # Phase II shock clearly flagged against locked Phase I scale
})

test_that("Western Electric / Nelson Rules 1-4 fire accurately on synthetic patterns", {
  # Rule 1: extreme shock
  z1 <- c(rep(0, 15), 3.6)
  expect_true(any(grepl("Rule 1", evaluate_nelson_rules(z1)$active_rules_today)))

  # Rule 2: 9 consecutive positive points
  z2 <- c(rep(-0.2, 5), rep(0.4, 9))
  expect_true(any(grepl("Rule 2", evaluate_nelson_rules(z2)$active_rules_today)))

  # Rule 3: 6 strictly increasing points
  z3 <- c(0, 0, -0.5, -0.2, 0.1, 0.4, 0.7, 1.0)
  expect_true(any(grepl("Rule 3", evaluate_nelson_rules(z3)$active_rules_today)))

  # Rule 4: 2 of 3 beyond ±2σ on same side
  z4 <- c(rep(0, 10), 2.3, 0.2, 2.4)
  expect_true(any(grepl("Rule 4", evaluate_nelson_rules(z4)$active_rules_today)))
})
