# ==============================================================================
# Out-of-Control Signal Detection in IDR/USD Exchange Rate Forecasting
# Integrated ARIMA - Individual Control Chart (I-Chart) Framework
#
# Authors : Muhamad Fadhli Alfarizi, Rayyan Ilyas Fadani
# Venue   : Seminar Nasional Statistika XIV (2026), Universitas Padjadjaran
# Script  : Reproducible full pipeline (Paper Reproduction + Portfolio Extensions)
# ==============================================================================

suppressPackageStartupMessages({
  library(forecast)
  library(tseries)
  library(lmtest)
  library(ggplot2)
  library(scales)
  library(qcc)
})

# ------------------------------------------------------------------------------
# 0. Paths & Publication Theme Setup
# ------------------------------------------------------------------------------
dir.create("outputs/figures", recursive = TRUE, showWarnings = FALSE)
dir.create("outputs/tables",  recursive = TRUE, showWarnings = FALSE)

# Editorial colorblind-safe palette (harmonized with portfolio visual identity)
COL_PINE      <- "#14534B"
COL_VERDIGRIS <- "#3B9C8D"
COL_OCHRE     <- "#C2742A"
COL_ALERT     <- "#C0392B"
COL_SLATE     <- "#475569"
COL_GRID      <- "#E2E8F0"
COL_RIBBON_80 <- "#55BAA9"
COL_RIBBON_95 <- "#BFE6DF"

theme_pub <- function(base_size = 11.5) {
  theme_minimal(base_size = base_size) +
    theme(
      plot.background   = element_rect(fill = "#FFFFFF", color = NA),
      panel.background  = element_rect(fill = "#FFFFFF", color = NA),
      panel.grid.minor  = element_blank(),
      panel.grid.major  = element_line(color = COL_GRID, linewidth = 0.4),
      plot.title        = element_text(face = "bold", size = base_size + 2, color = "#0F172A", margin = margin(b = 4)),
      plot.subtitle     = element_text(size = base_size - 1, color = COL_SLATE, margin = margin(b = 10)),
      plot.caption      = element_text(size = base_size - 2.5, color = "#64748B", hjust = 0, margin = margin(t = 8)),
      axis.title        = element_text(size = base_size - 0.5, face = "bold", color = "#1E293B"),
      axis.text         = element_text(size = base_size - 1.5, color = "#334155"),
      strip.text        = element_text(face = "bold", size = base_size - 0.5, color = "#0F172A", hjust = 0),
      strip.background  = element_rect(fill = "#F8FAFC", color = NA),
      legend.position   = "bottom",
      legend.title      = element_text(face = "bold", size = base_size - 1.5),
      legend.text       = element_text(size = base_size - 1.5),
      plot.margin       = margin(12, 22, 10, 12)
    )
}

# ------------------------------------------------------------------------------
# 1. Data Loading & Pre-Modeling Verification
# ------------------------------------------------------------------------------
raw_df <- read.csv("data/idr-usd.csv", stringsAsFactors = FALSE)
raw_df$date <- as.Date(raw_df$date)
raw_df <- raw_df[order(raw_df$date), ]

stopifnot(
  nrow(raw_df) == 148,
  sum(is.na(raw_df$IDR)) == 0,
  sum(is.na(raw_df$date)) == 0
)

n_obs <- nrow(raw_df)
idr   <- ts(raw_df$IDR, start = c(2026, 1), frequency = 365)

cat("====================================================================\n")
cat("1. DATA VERIFICATION\n")
cat("====================================================================\n")
cat(sprintf("Observations : %d daily records\n", n_obs))
cat(sprintf("Date range   : %s to %s\n", min(raw_df$date), max(raw_df$date)))
cat(sprintf("Missing NAs  : %d\n\n", sum(is.na(raw_df$IDR))))

# Descriptive statistics (exact sample moments)
skew_sample <- function(x) {
  n <- length(x)
  m <- mean(x)
  s <- sd(x)
  (n / ((n - 1) * (n - 2))) * sum(((x - m) / s)^3)
}

kurt_excess_sample <- function(x) {
  n <- length(x)
  m <- mean(x)
  s <- sd(x)
  ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * sum(((x - m) / s)^4) -
    (3 * (n - 1)^2) / ((n - 2) * (n - 3))
}

desc_tbl <- data.frame(
  Metric = c("Observations (N)", "Minimum (IDR)", "Q1 (IDR)", "Median (IDR)",
             "Mean (IDR)", "Q3 (IDR)", "Maximum (IDR)", "Range (IDR)",
             "Std. Deviation (IDR)", "Sample Variance", "Skewness", "Excess Kurtosis"),
  Value = c(
    n_obs,
    min(raw_df$IDR),
    as.numeric(quantile(raw_df$IDR, 0.25)),
    median(raw_df$IDR),
    mean(raw_df$IDR),
    as.numeric(quantile(raw_df$IDR, 0.75)),
    max(raw_df$IDR),
    max(raw_df$IDR) - min(raw_df$IDR),
    sd(raw_df$IDR),
    var(raw_df$IDR),
    skew_sample(raw_df$IDR),
    kurt_excess_sample(raw_df$IDR)
  )
)
write.csv(desc_tbl, "outputs/tables/descriptive_stats.csv", row.names = FALSE)
print(desc_tbl, digits = 6)

# ------------------------------------------------------------------------------
# 2. Stationarity Testing (Variance & Mean)
# ------------------------------------------------------------------------------
lambda_bc <- BoxCox.lambda(idr)
adf_lvl   <- suppressWarnings(adf.test(idr))
idrd1     <- diff(idr, differences = 1)
adf_d1    <- suppressWarnings(adf.test(idrd1))
kpss_lvl  <- suppressWarnings(kpss.test(idr))
kpss_d1   <- suppressWarnings(kpss.test(idrd1))

cat("\n====================================================================\n")
cat("2. STATIONARITY CHECKS\n")
cat("====================================================================\n")
cat(sprintf("Box-Cox lambda        : %.4f (1.00 => constant variance, no transform)\n", lambda_bc))
cat(sprintf("ADF (Level)           : DF = %.5f, lag = %d, p = %.4f\n",
            adf_lvl$statistic, adf_lvl$parameter, adf_lvl$p.value))
cat(sprintf("ADF (1st Difference)  : DF = %.5f, lag = %d, p = %.4f\n",
            adf_d1$statistic, adf_d1$parameter, adf_d1$p.value))
cat(sprintf("KPSS (Level)          : stat = %.4f, p = %.4f\n", kpss_lvl$statistic, kpss_lvl$p.value))
cat(sprintf("KPSS (1st Difference) : stat = %.4f, p = %.4f\n", kpss_d1$statistic, kpss_d1$p.value))

# ------------------------------------------------------------------------------
# 3. Model Identification, Candidate Selection & Estimation
# ------------------------------------------------------------------------------
candidates <- list(
  "ARIMA(0,1,0)"            = Arima(idr, order = c(0, 1, 0)),
  "ARIMA(0,1,1)"            = Arima(idr, order = c(0, 1, 1)),
  "ARIMA(0,1,2)"            = Arima(idr, order = c(0, 1, 2)),
  "ARIMA(1,1,0)"            = Arima(idr, order = c(1, 1, 0)),
  "ARIMA(1,1,1)"            = Arima(idr, order = c(1, 1, 1)),
  "ARIMA(2,1,0)"            = Arima(idr, order = c(2, 1, 0)),
  "ARIMA(2,1,1)"            = Arima(idr, order = c(2, 1, 1)),
  "ARIMA(2,1,2)"            = Arima(idr, order = c(2, 1, 2)),
  "ARIMA(1,1,2)"            = Arima(idr, order = c(1, 1, 2)),
  "ARIMA(0,1,3) with Drift" = auto.arima(idr, d = 1)
)

best_model <- candidates[["ARIMA(0,1,3) with Drift"]]

model_comp <- do.call(rbind, lapply(names(candidates), function(nm) {
  m   <- candidates[[nm]]
  acc <- accuracy(m)
  data.frame(
    Model          = nm,
    AIC            = round(AIC(m), 2),
    AICc           = round(m$aicc, 2),
    BIC            = round(BIC(m), 2),
    InSample_RMSE  = round(acc[1, "RMSE"], 4),
    InSample_MAE   = round(acc[1, "MAE"], 4),
    InSample_MAPE  = round(acc[1, "MAPE"], 4),
    stringsAsFactors = FALSE
  )
}))
model_comp <- model_comp[order(model_comp$AIC), ]
write.csv(model_comp, "outputs/tables/model_comparison.csv", row.names = FALSE)

cat("\n====================================================================\n")
cat("3. CANDIDATE MODEL COMPARISON (RANKED BY AIC)\n")
cat("====================================================================\n")
print(model_comp, row.names = FALSE)

ct <- coeftest(best_model)
param_tbl <- data.frame(
  Parameter = rownames(ct),
  Estimate  = round(ct[, 1], 6),
  Std_Error = round(ct[, 2], 6),
  Z_Value   = round(ct[, 3], 4),
  P_Value   = signif(ct[, 4], 5),
  Significant_5pct = ct[, 4] < 0.05,
  row.names = NULL
)
write.csv(param_tbl, "outputs/tables/parameter_estimates.csv", row.names = FALSE)

cat("\n--- Best Model Parameter Significance ---\n")
print(param_tbl, row.names = FALSE)

# ------------------------------------------------------------------------------
# 4. Residual Diagnostics (Normality, White Noise, Homoscedasticity)
# ------------------------------------------------------------------------------
res_ts  <- residuals(best_model)
res_vec <- as.numeric(res_ts)

ks_res  <- ks.test(res_vec, "pnorm", mean(res_vec), sd(res_vec))
sw_res  <- shapiro.test(res_vec)
jb_res  <- jarque.bera.test(res_vec)

lags <- c(6, 12, 24)
lb_unadj <- lapply(lags, function(l) Box.test(res_vec,   lag = l, type = "Ljung-Box", fitdf = 0))
lb_adj   <- lapply(lags, function(l) Box.test(res_vec,   lag = l, type = "Ljung-Box", fitdf = 3))
lb_sq    <- lapply(lags, function(l) Box.test(res_vec^2, lag = l, type = "Ljung-Box", fitdf = 0))

diag_tbl <- data.frame(
  Check = c(
    "Normality: Kolmogorov-Smirnov (Paper)",
    "Normality: Shapiro-Wilk (Extension)",
    "Normality: Jarque-Bera (Extension)",
    paste0("White Noise: Box-Ljung Lag ", lags, " (df = lag, Paper)"),
    paste0("White Noise: Box-Ljung Lag ", lags, " (df = lag - 3, Adjusted)"),
    paste0("Homoscedasticity: Box-Ljung e^2 Lag ", lags)
  ),
  Statistic = c(
    ks_res$statistic, sw_res$statistic, jb_res$statistic,
    sapply(lb_unadj, `[[`, "statistic"),
    sapply(lb_adj,   `[[`, "statistic"),
    sapply(lb_sq,    `[[`, "statistic")
  ),
  DF = c(
    NA, NA, 2,
    sapply(lb_unadj, `[[`, "parameter"),
    sapply(lb_adj,   `[[`, "parameter"),
    sapply(lb_sq,    `[[`, "parameter")
  ),
  P_Value = c(
    ks_res$p.value, sw_res$p.value, jb_res$p.value,
    sapply(lb_unadj, `[[`, "p.value"),
    sapply(lb_adj,   `[[`, "p.value"),
    sapply(lb_sq,    `[[`, "p.value")
  )
)
diag_tbl$Pass_5pct <- diag_tbl$P_Value >= 0.05
write.csv(diag_tbl, "outputs/tables/diagnostics_summary.csv", row.names = FALSE)

cat("\n====================================================================\n")
cat("4. RESIDUAL DIAGNOSTICS SUMMARY\n")
cat("====================================================================\n")
print(diag_tbl, digits = 4, row.names = FALSE)

# ------------------------------------------------------------------------------
# 5. Residual I-Chart (Dual Limits: ±2σ Early Warning & ±3σ Shewhart Action)
#    + Comparison Against Naive I-Chart on Raw Non-Stationary Series
# ------------------------------------------------------------------------------
cl_res   <- mean(res_vec)
sd_res   <- sd(res_vec)
uwl_res  <- cl_res + 2 * sd_res   # Paper ±2σ Early Warning Limit
lwl_res  <- cl_res - 2 * sd_res
ucl3_res <- cl_res + 3 * sd_res   # Standard ±3σ Action Limit (sample SD)
lcl3_res <- cl_res - 3 * sd_res

# Also compute standard Shewhart Moving Range estimator (MR-bar / d2, d2 = 1.128)
cc_qcc   <- qcc(res_vec, type = "xbar.one", plot = FALSE)
mr_sigma <- cc_qcc$std.dev
mr_ucl3  <- cc_qcc$limits[1, "UCL"]
mr_lcl3  <- cc_qcc$limits[1, "LCL"]

# Naive I-Chart on raw IDR/USD levels (demonstrating why raw SPC fails!)
cl_raw   <- mean(raw_df$IDR)
sd_raw   <- sd(raw_df$IDR)
uwl_raw  <- cl_raw + 2 * sd_raw
lwl_raw  <- cl_raw - 2 * sd_raw
naive_ooc_count <- sum(raw_df$IDR > uwl_raw | raw_df$IDR < lwl_raw)

df_res <- data.frame(
  obs        = seq_len(n_obs),
  date       = raw_df$date,
  idr        = raw_df$IDR,
  daily_diff = c(NA, diff(raw_df$IDR)),
  fitted     = as.numeric(fitted(best_model)),
  residual   = res_vec,
  z_score    = (res_vec - cl_res) / sd_res
)

df_res$status <- ifelse(
  abs(df_res$residual - cl_res) > 3 * sd_res, "Beyond ±3σ (Action)",
  ifelse(abs(df_res$residual - cl_res) > 2 * sd_res, "Beyond ±2σ (Early Warning)", "In-Control")
)
df_res$status <- factor(
  df_res$status,
  levels = c("In-Control", "Beyond ±2σ (Early Warning)", "Beyond ±3σ (Action)")
)

ooc_df <- df_res[df_res$status != "In-Control", ]
ooc_df$direction <- ifelse(ooc_df$residual > 0, "Depreciation Shock (+)", "Appreciation Shock (-)")
write.csv(ooc_df, "outputs/tables/ooc_signals.csv", row.names = FALSE)

cat("\n====================================================================\n")
cat("5. CONTROL CHART LIMITS & DATE-MAPPED OOC SIGNALS\n")
cat("====================================================================\n")
cat(sprintf("Residual CL                     : %+.4f IDR\n", cl_res))
cat(sprintf("Residual Sample SD              :  %.4f IDR\n", sd_res))
cat(sprintf("Paper ±2σ Early Warning Limits  : LCL = %.2f, UCL = +%.2f\n", lwl_res, uwl_res))
cat(sprintf("Sample-SD ±3σ Action Limits     : LCL = %.2f, UCL = +%.2f\n", lcl3_res, ucl3_res))
cat(sprintf("qcc Moving-Range ±3σ Limits     : LCL = %.2f, UCL = +%.2f (sigma_MR = %.4f)\n",
            mr_lcl3, mr_ucl3, mr_sigma))
cat(sprintf("Naive Raw-Level ±2σ Violations  : %d / %d observations (%.1f%% — invalid due to autocorrelation & trend)\n",
            naive_ooc_count, n_obs, 100 * naive_ooc_count / n_obs))
cat(sprintf("Residual ±2σ OOC Signals        : %d / %d observations (%.1f%%; theoretical null expectation = ~6.7)\n",
            nrow(ooc_df), n_obs, 100 * nrow(ooc_df) / n_obs))
cat(sprintf("Residual ±3σ OOC Signals        : %d / %d observations\n\n",
            sum(df_res$status == "Beyond ±3σ (Action)"), n_obs))
print(ooc_df[, c("obs", "date", "idr", "daily_diff", "residual", "z_score", "direction")],
      digits = 4, row.names = FALSE)

# ------------------------------------------------------------------------------
# 6. 30-Day Forward Forecast (Full Sample Model, Exact Paper Spec)
# ------------------------------------------------------------------------------
h_fc     <- 30
fc_obj   <- forecast(best_model, h = h_fc)
fc_dates <- seq(max(raw_df$date) + 1, by = "day", length.out = h_fc)

fc_tbl <- data.frame(
  horizon = seq_len(h_fc),
  date    = fc_dates,
  point   = as.numeric(fc_obj$mean),
  lo80    = as.numeric(fc_obj$lower[, 1]),
  hi80    = as.numeric(fc_obj$upper[, 1]),
  lo95    = as.numeric(fc_obj$lower[, 2]),
  hi95    = as.numeric(fc_obj$upper[, 2])
)
write.csv(fc_tbl, "outputs/tables/forecast_30d.csv", row.names = FALSE)

cat("\n====================================================================\n")
cat("6. 30-DAY FORWARD FORECAST SUMMARY\n")
cat("====================================================================\n")
cat(sprintf("Last observed (%s) : Rp %s\n", max(raw_df$date), comma(round(tail(raw_df$IDR, 1), 2))))
cat(sprintf("Day  1 forecast (%s): Rp %s [95%% PI: %s – %s]\n",
            fc_tbl$date[1], comma(round(fc_tbl$point[1], 2)),
            comma(round(fc_tbl$lo95[1], 2)), comma(round(fc_tbl$hi95[1], 2))))
cat(sprintf("Day 15 forecast (%s): Rp %s [95%% PI: %s – %s]\n",
            fc_tbl$date[15], comma(round(fc_tbl$point[15], 2)),
            comma(round(fc_tbl$lo95[15], 2)), comma(round(fc_tbl$hi95[15], 2))))
cat(sprintf("Day 30 forecast (%s): Rp %s [95%% PI: %s – %s]\n",
            fc_tbl$date[30], comma(round(fc_tbl$point[30], 2)),
            comma(round(fc_tbl$lo95[30], 2)), comma(round(fc_tbl$hi95[30], 2))))

# ------------------------------------------------------------------------------
# 7. Portfolio Extension: Out-of-Sample Holdout & Rolling-Origin Backtest
#    Train: Days 1..118 (2026-01-01 to 2026-04-28)
#    Test : Days 119..148 (2026-04-29 to 2026-05-28, h = 30 days)
# ------------------------------------------------------------------------------
h_test  <- 30
n_train <- n_obs - h_test
train_y <- ts(raw_df$IDR[1:n_train], frequency = 1)
test_y  <- raw_df$IDR[(n_train + 1):n_obs]
test_dt <- raw_df$date[(n_train + 1):n_obs]

calc_metrics <- function(actual, pred) {
  err <- actual - pred
  c(
    RMSE = sqrt(mean(err^2)),
    MAE  = mean(abs(err)),
    MAPE = mean(abs(err / actual)) * 100
  )
}

# 7a. Direct 30-day multi-step forecasts trained strictly on train_y (no leakage)
fit_arima_013_tr <- Arima(train_y, order = c(0, 1, 3), include.drift = TRUE)
fc_arima_013_30  <- as.numeric(forecast(fit_arima_013_tr, h = h_test)$mean)

fit_auto_tr      <- auto.arima(train_y, d = 1)
auto_tr_name     <- paste0("Train auto.arima: ", as.character(fit_auto_tr))
fc_auto_30       <- as.numeric(forecast(fit_auto_tr, h = h_test)$mean)

fc_rwd_30        <- as.numeric(rwf(train_y, h = h_test, drift = TRUE)$mean)
fc_naive_30      <- as.numeric(naive(train_y, h = h_test)$mean)

# 7b. Expanding-window 1-step-ahead rolling origin (realistic daily FX monitoring)
roll_arima_1step <- numeric(h_test)
roll_rwd_1step   <- numeric(h_test)
roll_naive_1step <- numeric(h_test)

for (i in seq_len(h_test)) {
  hist_i <- ts(raw_df$IDR[1:(n_train + i - 1)], frequency = 1)
  fit_i  <- Arima(hist_i, order = c(0, 1, 3), include.drift = TRUE)
  roll_arima_1step[i] <- as.numeric(forecast(fit_i, h = 1)$mean)
  roll_rwd_1step[i]   <- as.numeric(rwf(hist_i, h = 1, drift = TRUE)$mean)
  roll_naive_1step[i] <- tail(as.numeric(hist_i), 1)
}

oos_tbl <- data.frame(
  Evaluation_Mode = c(
    rep("30-Day Multi-Step Holdout", 4),
    rep("1-Day-Ahead Rolling Origin (30 steps)", 3)
  ),
  Model = c(
    "ARIMA(0,1,3) with Drift (Train-fit)",
    auto_tr_name,
    "Random Walk with Drift (Benchmark)",
    "Naive Random Walk (Benchmark)",
    "ARIMA(0,1,3) with Drift (Rolling 1-step)",
    "Random Walk with Drift (Rolling 1-step)",
    "Naive Random Walk (Rolling 1-step)"
  ),
  rbind(
    calc_metrics(test_y, fc_arima_013_30),
    calc_metrics(test_y, fc_auto_30),
    calc_metrics(test_y, fc_rwd_30),
    calc_metrics(test_y, fc_naive_30),
    calc_metrics(test_y, roll_arima_1step),
    calc_metrics(test_y, roll_rwd_1step),
    calc_metrics(test_y, roll_naive_1step)
  ),
  row.names = NULL
)
oos_tbl$RMSE <- round(oos_tbl$RMSE, 2)
oos_tbl$MAE  <- round(oos_tbl$MAE, 2)
oos_tbl$MAPE <- round(oos_tbl$MAPE, 4)
write.csv(oos_tbl, "outputs/tables/oos_backtest_metrics.csv", row.names = FALSE)

cat("\n====================================================================\n")
cat("7. OUT-OF-SAMPLE BACKTEST (TRAIN: 118 DAYS | TEST: 30 DAYS)\n")
cat("====================================================================\n")
print(oos_tbl, row.names = FALSE)

# ------------------------------------------------------------------------------
# 8. Publication-Grade Figures (300 DPI PNG)
# ------------------------------------------------------------------------------

# Figure 1: Raw Series vs First Difference (Stationarity Story)
df_fig1 <- rbind(
  data.frame(
    date  = raw_df$date,
    value = raw_df$IDR,
    panel = "A. Raw IDR/USD Exchange Rate (Non-Stationary: ADF p = 0.99)"
  ),
  data.frame(
    date  = raw_df$date[-1],
    value = diff(raw_df$IDR),
    panel = "B. First Difference ΔY_t (Stationary: ADF p = 0.01, Box-Cox λ = 1.00)"
  )
)
df_fig1$panel <- factor(df_fig1$panel, levels = unique(df_fig1$panel))

p1 <- ggplot(df_fig1, aes(x = date, y = value)) +
  geom_hline(
    data = data.frame(panel = factor(levels(df_fig1$panel)[2], levels = levels(df_fig1$panel)), y0 = 0),
    aes(yintercept = y0), linetype = "dashed", color = COL_SLATE, linewidth = 0.5
  ) +
  geom_line(color = COL_PINE, linewidth = 0.75) +
  facet_wrap(~ panel, ncol = 1, scales = "free_y") +
  scale_x_date(date_breaks = "1 month", date_labels = "%b %Y", expand = expansion(mult = c(0.02, 0.02))) +
  scale_y_continuous(labels = label_comma()) +
  labs(
    title    = "IDR/USD Daily Exchange Rate: Level Trend vs. First-Differenced Stationarity",
    subtitle = "148 daily observations (Jan 1 – May 28, 2026) | Persistent depreciation trend removed at d = 1",
    x        = NULL,
    y        = "Nominal Rate / Daily Change (IDR)",
    caption  = "Source: Daily IDR/USD dataset (N = 148) | Seminar Nasional Statistika XIV (2026)"
  ) +
  theme_pub()

ggsave("outputs/figures/01_series_and_stationarity.png", p1, width = 9.5, height = 6.2, dpi = 300)

# Figure 2: Naive Raw I-Chart vs ARIMA Residual I-Chart (Core Methodological Proof)
df_naive <- data.frame(
  date   = raw_df$date,
  value  = raw_df$IDR,
  cl     = cl_raw,
  ucl    = uwl_raw,
  lcl    = lwl_raw,
  ooc    = raw_df$IDR > uwl_raw | raw_df$IDR < lwl_raw,
  panel  = sprintf("A. Naive I-Chart on Raw IDR/USD — %d Violations (Invalid: Autocorrelated Trend)", naive_ooc_count)
)

df_resid_cmp <- data.frame(
  date   = raw_df$date,
  value  = res_vec,
  cl     = cl_res,
  ucl    = uwl_res,
  lcl    = lwl_res,
  ooc    = abs(res_vec - cl_res) > 2 * sd_res,
  panel  = sprintf("B. ARIMA(0,1,3)+Drift Residual I-Chart — %d Signals (Valid: White Noise Residuals)", nrow(ooc_df))
)

df_fig2 <- rbind(df_naive, df_resid_cmp)
df_fig2$panel <- factor(df_fig2$panel, levels = unique(df_fig2$panel))
df_fig2$flag  <- ifelse(df_fig2$ooc, "Outside ±2σ Limit", "Within ±2σ Limit")

p2 <- ggplot(df_fig2, aes(x = date, y = value)) +
  geom_hline(aes(yintercept = ucl), linetype = "dashed", color = COL_ALERT, linewidth = 0.65) +
  geom_hline(aes(yintercept = cl),  linetype = "solid",  color = COL_VERDIGRIS, linewidth = 0.65) +
  geom_hline(aes(yintercept = lcl), linetype = "dashed", color = COL_ALERT, linewidth = 0.65) +
  geom_line(color = COL_PINE, linewidth = 0.55, alpha = 0.85) +
  geom_point(aes(color = flag, size = flag)) +
  scale_color_manual(name = NULL, values = c("Within ±2σ Limit" = COL_PINE, "Outside ±2σ Limit" = COL_ALERT)) +
  scale_size_manual(name = NULL,  values = c("Within ±2σ Limit" = 1.4, "Outside ±2σ Limit" = 2.6)) +
  facet_wrap(~ panel, ncol = 1, scales = "free_y") +
  scale_x_date(date_breaks = "1 month", date_labels = "%b %Y", expand = expansion(mult = c(0.02, 0.05))) +
  scale_y_continuous(labels = label_comma()) +
  labs(
    title    = "Why Raw SPC Fails on Exchange Rates: Naive I-Chart vs. ARIMA Residual I-Chart",
    subtitle = "Removing serial correlation & deterministic drift via ARIMA(0,1,3) restores valid statistical control monitoring",
    x        = NULL,
    y        = "Value / Residual (IDR)",
    caption  = "Method: Alwan & Roberts (1988) residual chart | Dashed red = ±2σ limits, solid teal = center line"
  ) +
  theme_pub()

ggsave("outputs/figures/02_naive_vs_residual_ichart.png", p2, width = 9.5, height = 6.5, dpi = 300)

# Figure 3: Hero Residual I-Chart with Dual Limits (±2σ Warning & ±3σ Action) + Date Callouts
ooc_labels <- ooc_df
ooc_labels$lbl <- sprintf("%s (%+.0f)", format(ooc_labels$date, "%b %d"), ooc_labels$residual)
# Custom clean offsets so every single one of the 9 OOC dates is readable with zero overlaps
ooc_labels$x_lbl <- ooc_labels$date
ooc_labels$y_lbl <- ifelse(ooc_labels$residual > 0, ooc_labels$residual + 10.5, ooc_labels$residual - 10.5)
# Disambiguate Feb 23 & Feb 25 (2 days apart) and keep top labels clear of +3σ line
ooc_labels$x_lbl[ooc_labels$date == as.Date("2026-02-23")] <- as.Date("2026-02-17")
ooc_labels$y_lbl[ooc_labels$date == as.Date("2026-02-23")] <- -103
ooc_labels$x_lbl[ooc_labels$date == as.Date("2026-02-25")] <- as.Date("2026-03-01")
ooc_labels$y_lbl[ooc_labels$date == as.Date("2026-02-25")] <- -97
ooc_labels$y_lbl[ooc_labels$date == as.Date("2026-03-10")] <- -127
ooc_labels$y_lbl[ooc_labels$date == as.Date("2026-03-25")] <- -91
ooc_labels$y_lbl[ooc_labels$date == as.Date("2026-04-29")] <- 128
ooc_labels$y_lbl[ooc_labels$date == as.Date("2026-05-12")] <- 128
ooc_labels$x_lbl[ooc_labels$date == as.Date("2026-05-18")] <- as.Date("2026-05-18")
ooc_labels$y_lbl[ooc_labels$date == as.Date("2026-05-18")] <- 101
ooc_labels$x_lbl[ooc_labels$date == as.Date("2026-05-26")] <- as.Date("2026-05-26")
ooc_labels$y_lbl[ooc_labels$date == as.Date("2026-05-26")] <- 128

df_res$flag_2s <- factor(
  ifelse(abs(df_res$residual - cl_res) > 2 * sd_res, "Beyond ±2σ Early Warning (9 signals)", "In-Control"),
  levels = c("In-Control", "Beyond ±2σ Early Warning (9 signals)")
)

limit_labels <- data.frame(
  x     = max(df_res$date) + 3,
  y     = c(ucl3_res, uwl_res, cl_res, lwl_res, lcl3_res),
  label = c(
    sprintf("+3σ = +%.1f", ucl3_res),
    sprintf("+2σ = +%.1f", uwl_res),
    sprintf("CL = %+.2f",  cl_res),
    sprintf("-2σ = %.1f",  lwl_res),
    sprintf("-3σ = %.1f",  lcl3_res)
  ),
  col   = c(COL_ALERT, COL_OCHRE, COL_PINE, COL_OCHRE, COL_ALERT)
)

p3 <- ggplot(df_res, aes(x = date, y = residual)) +
  # Shaded in-control band (±2σ)
  annotate("rect", xmin = min(df_res$date), xmax = max(df_res$date),
           ymin = lwl_res, ymax = uwl_res, fill = COL_RIBBON_95, alpha = 0.28) +
  # ±3σ Shewhart Action Limits
  geom_hline(yintercept = ucl3_res, linetype = "dotted", color = COL_ALERT, linewidth = 0.7) +
  geom_hline(yintercept = lcl3_res, linetype = "dotted", color = COL_ALERT, linewidth = 0.7) +
  # ±2σ Early Warning Limits (Paper Spec)
  geom_hline(yintercept = uwl_res,  linetype = "dashed", color = COL_OCHRE, linewidth = 0.75) +
  geom_hline(yintercept = lwl_res,  linetype = "dashed", color = COL_OCHRE, linewidth = 0.75) +
  # Center Line
  geom_hline(yintercept = cl_res,   linetype = "solid",  color = COL_VERDIGRIS, linewidth = 0.75) +
  # Residual series
  geom_line(color = COL_PINE, linewidth = 0.6, alpha = 0.85) +
  geom_point(aes(color = flag_2s, size = flag_2s)) +
  # Subtle leader segments for offset OOC labels
  geom_segment(
    data = ooc_labels,
    aes(x = date, y = residual, xend = x_lbl, yend = y_lbl),
    color = COL_ALERT, linewidth = 0.35, alpha = 0.55
  ) +
  # Crisp white-backed date labels for all 9 OOC signals
  geom_label(
    data = ooc_labels,
    aes(x = x_lbl, y = y_lbl, label = lbl),
    size = 2.55, fontface = "bold", color = COL_ALERT,
    fill = "#FFFFFF", linewidth = 0, label.padding = unit(0.12, "lines")
  ) +
  # Clean white-backed right-margin limit labels
  geom_label(
    data = limit_labels,
    aes(x = x, y = y, label = label),
    color = limit_labels$col, hjust = 0, vjust = 0.5,
    size = 2.85, fontface = "bold", fill = "#FFFFFF",
    linewidth = 0, label.padding = unit(0.15, "lines")
  ) +
  scale_color_manual(
    name   = NULL,
    values = c(
      "In-Control"                           = COL_PINE,
      "Beyond ±2σ Early Warning (9 signals)" = COL_OCHRE
    )
  ) +
  scale_size_manual(
    name   = NULL,
    values = c(
      "In-Control"                           = 1.5,
      "Beyond ±2σ Early Warning (9 signals)" = 3.1
    )
  ) +
  scale_x_date(
    date_breaks = "1 month",
    date_labels = "%b %Y",
    limits      = c(min(df_res$date), max(df_res$date) + 23),
    expand      = expansion(mult = c(0.02, 0.02))
  ) +
  scale_y_continuous(limits = c(lcl3_res - 26, ucl3_res + 26), labels = label_comma()) +
  labs(
    title    = "ARIMA(0,1,3) Residual Individual Control Chart (I-Chart)",
    subtitle = "Dashed ochre = ±2σ Early Warning (9 signals: 5 appreciation Jan–Mar, 4 depreciation Apr–May)  |  Dotted red = ±3σ Action (0 signals)",
    x        = "Observation Date (2026)",
    y        = "ARIMA Residual (IDR)",
    caption  = "White-noise residuals verified (Box-Ljung p > 0.56 with fitdf = 3, Shapiro-Wilk p = 0.13, no ARCH effect). Theoretical ±2σ null expectation ≈ 6.7 / 148."
  ) +
  theme_pub()

ggsave("outputs/figures/03_residual_ichart_dual_limits.png", p3, width = 10.6, height = 6.0, dpi = 300)

# Figure 4: 30-Day Forward Forecast with Clean Dates & Psychological Threshold
p4 <- ggplot() +
  geom_hline(yintercept = 18000, linetype = "dotted", color = COL_SLATE, linewidth = 0.55) +
  annotate("text", x = min(raw_df$date) + 3, y = 18058, label = "Rp 18,000 psychological threshold",
           hjust = 0, size = 3.0, color = COL_SLATE, fontface = "italic") +
  geom_ribbon(data = fc_tbl, aes(x = date, ymin = lo95, ymax = hi95, fill = "95% Prediction Interval"), alpha = 0.55) +
  geom_ribbon(data = fc_tbl, aes(x = date, ymin = lo80, ymax = hi80, fill = "80% Prediction Interval"), alpha = 0.55) +
  geom_line(data = raw_df, aes(x = date, y = IDR, color = "Observed IDR/USD"), linewidth = 0.85) +
  geom_line(data = fc_tbl, aes(x = date, y = point, color = "30-Day Forecast"), linewidth = 0.95, linetype = "dashed") +
  geom_vline(xintercept = max(raw_df$date), linetype = "dotted", color = "#94A3B8", linewidth = 0.6) +
  # End-point annotations
  geom_point(data = tail(raw_df, 1), aes(x = date, y = IDR), color = COL_PINE, size = 2.6) +
  geom_point(data = tail(fc_tbl, 1), aes(x = date, y = point), color = COL_OCHRE, size = 2.8) +
  annotate("text", x = max(raw_df$date) - 3, y = tail(raw_df$IDR, 1) + 75,
           label = sprintf("May 28: Rp %s", comma(round(tail(raw_df$IDR, 1), 0))),
           hjust = 1, size = 3.0, fontface = "bold", color = COL_PINE) +
  annotate("text", x = max(fc_tbl$date), y = tail(fc_tbl$point, 1) + 95,
           label = sprintf("Jun 27: Rp %s", comma(round(tail(fc_tbl$point, 1), 0))),
           hjust = 0.95, size = 3.0, fontface = "bold", color = COL_OCHRE) +
  scale_color_manual(name = NULL, values = c("Observed IDR/USD" = COL_PINE, "30-Day Forecast" = COL_OCHRE)) +
  scale_fill_manual(name = NULL,  values = c("80% Prediction Interval" = COL_RIBBON_80, "95% Prediction Interval" = COL_RIBBON_95)) +
  scale_x_date(date_breaks = "1 month", date_labels = "%b %Y", expand = expansion(mult = c(0.02, 0.04))) +
  scale_y_continuous(labels = label_comma()) +
  labs(
    title    = "30-Day IDR/USD Exchange Rate Forecast — ARIMA(0,1,3) with Drift",
    subtitle = "Driven by significant positive drift (+Rp 7.70/day, p = 0.0033); widening bands reflect I(1) uncertainty accumulation",
    x        = "Date (2026)",
    y        = "Exchange Rate (IDR per USD)",
    caption  = "Model: ARIMA(0,1,3) with Drift (Box-Cox λ = 1.00, no transformation needed) | In-sample MAPE = 0.17%"
  ) +
  theme_pub()

ggsave("outputs/figures/04_forecast_30day.png", p4, width = 9.8, height = 5.4, dpi = 300)

# Figure 5: Out-of-Sample Holdout Backtest (30-Day Multi-Step & 1-Step Rolling)
df_oos_plot <- rbind(
  data.frame(date = raw_df$date[80:n_train], value = raw_df$IDR[80:n_train], series = "Training Window (Last 39d shown)"),
  data.frame(date = c(raw_df$date[n_train], test_dt), value = c(raw_df$IDR[n_train], test_y), series = "Actual Holdout (30d)"),
  data.frame(date = test_dt, value = roll_arima_1step, series = "ARIMA(0,1,3)+Drift (1-Step Rolling)"),
  data.frame(date = test_dt, value = fc_arima_013_30,  series = "ARIMA(0,1,3)+Drift (30d Multi-Step)"),
  data.frame(date = test_dt, value = fc_rwd_30,        series = "Random Walk + Drift (30d Benchmark)")
)
df_oos_plot$series <- factor(
  df_oos_plot$series,
  levels = c(
    "Training Window (Last 39d shown)",
    "Actual Holdout (30d)",
    "ARIMA(0,1,3)+Drift (1-Step Rolling)",
    "ARIMA(0,1,3)+Drift (30d Multi-Step)",
    "Random Walk + Drift (30d Benchmark)"
  )
)

m_roll <- oos_tbl[oos_tbl$Model == "ARIMA(0,1,3) with Drift (Rolling 1-step)", ]
m_30d  <- oos_tbl[oos_tbl$Model == "ARIMA(0,1,3) with Drift (Train-fit)", ]

p5 <- ggplot(df_oos_plot, aes(x = date, y = value, color = series, linetype = series)) +
  geom_vline(xintercept = raw_df$date[n_train], linetype = "dotted", color = "#94A3B8", linewidth = 0.7) +
  annotate("text", x = raw_df$date[n_train] + 1, y = max(test_y) + 20,
           label = "Holdout split (Apr 29)", hjust = 0, size = 3.0, color = COL_SLATE, fontface = "italic") +
  geom_line(linewidth = 0.9) +
  scale_color_manual(
    name = NULL,
    values = c(
      "Training Window (Last 39d shown)"    = "#94A3B8",
      "Actual Holdout (30d)"                = "#0F172A",
      "ARIMA(0,1,3)+Drift (1-Step Rolling)" = COL_VERDIGRIS,
      "ARIMA(0,1,3)+Drift (30d Multi-Step)" = COL_OCHRE,
      "Random Walk + Drift (30d Benchmark)" = "#7C3AED"
    )
  ) +
  scale_linetype_manual(
    name = NULL,
    values = c(
      "Training Window (Last 39d shown)"    = "solid",
      "Actual Holdout (30d)"                = "solid",
      "ARIMA(0,1,3)+Drift (1-Step Rolling)" = "solid",
      "ARIMA(0,1,3)+Drift (30d Multi-Step)" = "dashed",
      "Random Walk + Drift (30d Benchmark)" = "dotdash"
    )
  ) +
  scale_x_date(date_breaks = "2 weeks", date_labels = "%b %d", expand = expansion(mult = c(0.02, 0.03))) +
  scale_y_continuous(labels = label_comma()) +
  labs(
    title    = "Out-of-Sample Backtest: 30-Day Holdout (Apr 29 – May 28, 2026)",
    subtitle = sprintf("1-Step Rolling MAPE = %.2f%% (RMSE = Rp %.1f)  |  30-Day Multi-Step MAPE = %.2f%% (RMSE = Rp %.1f)",
                       m_roll$MAPE, m_roll$RMSE, m_30d$MAPE, m_30d$RMSE),
    x        = "Date (2026)",
    y        = "Exchange Rate (IDR per USD)",
    caption  = "Strict chronological split (Train: 118 days, Test: 30 days). Steep May depreciation highlights why daily residual SPC monitoring is essential."
  ) +
  guides(color = guide_legend(nrow = 2), linetype = guide_legend(nrow = 2)) +
  theme_pub()

ggsave("outputs/figures/05_oos_backtest.png", p5, width = 9.8, height = 5.6, dpi = 300)

cat("\n====================================================================\n")
cat("DONE — All tables and 300-DPI figures saved under outputs/\n")
cat("====================================================================\n")
