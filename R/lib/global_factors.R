# ==============================================================================
# R/lib/global_factors.R
# Cross-Currency Statistical Surveillance (v3.0):
#   1. Multiple Testing: Observed vs Expected False Alarms + Benjamini-Hochberg FDR
#   2. PCA Factor Decomposition: Separates "Global USD Shock" (PC1) from
#      "Country-Specific Shock" (Idiosyncratic Residual)
#   3. HCA Clustering (Ward.D2 on Correlation Distance): Co-moving currency blocs
#   4. Global FX Stress Index: Multivariate Hotelling T^2 + MEWMA on top-5 PCs
# ==============================================================================

compute_global_factors <- function(z_mat, ret_mat, dates_chr, latest_z_vec,
                                   p_vals_vec, is_2s_vec, is_3s_vec,
                                   meta_lookup = list(), n_clusters = 6L) {
  codes <- colnames(z_mat)
  n_act <- length(codes)
  n_t   <- nrow(z_mat)

  # ----------------------------------------------------------------------------
  # 1. Multiple Testing: Observed vs. Expected & Benjamini-Hochberg FDR
  # ----------------------------------------------------------------------------
  obs_2s <- sum(is_2s_vec, na.rm = TRUE)
  obs_3s <- sum(is_3s_vec, na.rm = TRUE)
  exp_2s <- round(n_act * 0.0455, 2)
  exp_3s <- round(n_act * 0.0027, 2)

  p_clean <- ifelse(is.finite(p_vals_vec), pmin(1, pmax(1e-12, p_vals_vec)), 1.0)
  q_bh    <- p.adjust(p_clean, method = "BH")
  names(q_bh) <- codes

  fdr_10_codes <- codes[q_bh < 0.10]
  fdr_05_codes <- codes[q_bh < 0.05]

  excess_ratio_2s <- if (exp_2s > 0) round(obs_2s / exp_2s, 2) else 0
  # Binomial exact test: are today's observed ±2σ alarms significantly above chance?
  binom_p <- tryCatch(binom.test(obs_2s, n_act, p = 0.0455, alternative = "greater")$p.value,
                      error = function(e) 1.0)

  multiple_testing <- list(
    n_active          = n_act,
    observed_2s       = as.integer(obs_2s),
    expected_2s       = exp_2s,
    observed_3s       = as.integer(obs_3s),
    expected_3s       = exp_3s,
    excess_ratio_2s   = excess_ratio_2s,
    excess_p_value    = round(binom_p, 4),
    fdr_q05_count     = length(fdr_05_codes),
    fdr_q10_count     = length(fdr_10_codes),
    fdr_q05_codes     = as.list(fdr_05_codes),
    fdr_q10_codes     = as.list(fdr_10_codes),
    bh_q_values       = as.list(round(q_bh, 4)),
    p_values          = as.list(round(p_clean, 4))
  )

  # ----------------------------------------------------------------------------
  # 2. PCA Decomposition: Global USD Factor (PC1) vs Country-Specific Shocks
  # ----------------------------------------------------------------------------
  # Use last 260 trading days (~1 year) winsorized to [-4.5, +4.5] so one crisis
  # currency cannot hijack the global USD principal component.
  w_len <- min(260L, n_t)
  idx_w <- (n_t - w_len + 1L):n_t
  Z_sub <- z_mat[idx_w, , drop = FALSE]
  Z_sub[!is.finite(Z_sub)] <- 0
  Z_win <- matrix(pmax(-4.5, pmin(4.5, Z_sub)),
                  nrow = nrow(Z_sub), ncol = ncol(Z_sub), dimnames = dimnames(Z_sub))

  # Drop near-constant columns for PCA stability
  col_sds <- apply(Z_win, 2, sd)
  pca_cols <- which(is.finite(col_sds) & col_sds > 0.15)
  pca_decomp <- list()
  pc1_var_pct <- 0
  top5_var_pct <- 0
  stress_series <- list(dates = dates_chr[idx_w], t2 = rep(0, w_len), mewma = rep(0, w_len),
                        t2_ucl = 15.09, mewma_ucl = 15.09, latest_t2 = 0, latest_mewma = 0,
                        stress_score_100 = 0, status = "Calm")

  if (length(pca_cols) >= 10L && w_len >= 60L) {
    Z_pca <- scale(Z_win[, pca_cols, drop = FALSE], center = TRUE, scale = TRUE)
    pca_fit <- prcomp(Z_pca, center = FALSE, scale. = FALSE)
    var_exp <- (pca_fit$sdev^2) / sum(pca_fit$sdev^2)
    pc1_var_pct  <- round(var_exp[1L] * 100, 1)
    n_pc_use     <- min(5L, ncol(pca_fit$x))
    top5_var_pct <- round(sum(var_exp[1:n_pc_use]) * 100, 1)

    # Orient PC1 so major liquid currencies (EUR, GBP, JPY, AUD, CHF, IDR) load positively on USD strength
    anchors <- intersect(c("EUR", "GBP", "AUD", "NZD", "CHF", "SEK", "NOK", "IDR"), colnames(Z_pca))
    load1 <- pca_fit$rotation[, 1L]
    if (length(anchors) >= 2L && mean(load1[anchors], na.rm = TRUE) < 0) {
      pca_fit$rotation[, 1L] <- -pca_fit$rotation[, 1L]
      pca_fit$x[, 1L]        <- -pca_fit$x[, 1L]
    }

    pc1_scores <- as.numeric(pca_fit$x[, 1L])
    pc1_sd <- sd(pc1_scores)
    pc1_std <- if (is.finite(pc1_sd) && pc1_sd > 0) pc1_scores / pc1_sd else pc1_scores
    pc1_today <- tail(pc1_std, 1L)

    # Regress each currency's z_t on standardized PC1 to separate Global vs Idiosyncratic shock
    for (cd in codes) {
      zc <- Z_sub[, cd]
      z_now <- as.numeric(latest_z_vec[cd])
      if (!is.finite(z_now)) z_now <- 0
      beta_g <- if (sd(pc1_std) > 0) cov(zc, pc1_std) / var(pc1_std) else 0
      if (!is.finite(beta_g)) beta_g <- 0
      r2_g <- if (var(zc) > 1e-8) min(1, max(0, cor(zc, pc1_std)^2)) else 0
      if (!is.finite(r2_g)) r2_g <- 0

      global_part <- beta_g * pc1_today
      country_part <- z_now - global_part
      denom <- abs(global_part) + abs(country_part)
      global_share <- if (denom > 1e-6) round(100 * abs(global_part) / denom, 1) else 0

      shock_source <- if (abs(z_now) < 1.5) {
        "Normal"
      } else if (global_share >= 60) {
        "Global USD Shock"
      } else if (global_share <= 35) {
        "Country-Specific Shock"
      } else {
        "Mixed Shock"
      }

      pca_decomp[[cd]] <- list(
        beta_usd         = round(beta_g, 3),
        r2_global_pct    = round(r2_g * 100, 1),
        global_z         = round(global_part, 3),
        country_z        = round(country_part, 3),
        global_share_pct = global_share,
        shock_source     = shock_source,
        bh_q             = round(as.numeric(q_bh[cd]), 4),
        fdr_confirmed    = isTRUE(q_bh[cd] < 0.10)
      )
    }

    # --------------------------------------------------------------------------
    # 3. Multivariate Global FX Stress Index (Hotelling T^2 & MEWMA on top-5 PCs)
    # --------------------------------------------------------------------------
    S_top <- pca_fit$x[, 1:n_pc_use, drop = FALSE]
    # Phase I baseline covariance = first 75% of window
    p1_n <- max(40L, floor(w_len * 0.75))
    mu_s <- colMeans(S_top[1:p1_n, , drop = FALSE])
    sd_s <- apply(S_top[1:p1_n, , drop = FALSE], 2, sd)
    sd_s[!is.finite(sd_s) | sd_s < 1e-6] <- 1.0
    S_std <- sweep(sweep(S_top, 2, mu_s, "-"), 2, sd_s, "/")

    # Hotelling T^2 (orthogonal PCs => diagonal covariance = I_p)
    t2_vec <- rowSums(S_std^2)
    t2_ucl <- qchisq(0.99, df = n_pc_use) # 15.09 for p = 5

    # Multivariate EWMA (Lowry et al. 1992, r = 0.20)
    r_mew <- 0.20
    M_mat <- matrix(0, nrow = w_len, ncol = n_pc_use)
    mew_t2 <- numeric(w_len)
    for (ti in seq_len(w_len)) {
      M_mat[ti, ] <- if (ti == 1L) r_mew * S_std[ti, ] else r_mew * S_std[ti, ] + (1 - r_mew) * M_mat[ti - 1L, ]
      var_fac <- (r_mew / (2 - r_mew)) * (1 - (1 - r_mew)^(2 * ti))
      mew_t2[ti] <- sum(M_mat[ti, ]^2) / max(var_fac, 1e-6)
    }
    mew_ucl <- qchisq(0.995, df = n_pc_use) # ~16.75 for p = 5

    t2_last  <- tail(t2_vec, 1L)
    mew_last <- tail(mew_t2, 1L)
    # Intuitive 0-100 Stress Score anchored to chi-square CDF
    stress_100 <- round(min(100, max(0, 100 * max(pchisq(t2_last, df = n_pc_use), pchisq(mew_last, df = n_pc_use)))), 1)
    stress_status <- if (t2_last > t2_ucl || mew_last > mew_ucl) {
      "Systemic Stress"
    } else if (t2_last > qchisq(0.90, df = n_pc_use) || mew_last > qchisq(0.90, df = n_pc_use)) {
      "Elevated"
    } else {
      "Calm"
    }

    stress_series <- list(
      dates            = dates_chr[idx_w],
      pc1_factor       = round(pc1_std, 3),
      pc1_today        = round(pc1_today, 3),
      pc1_var_pct      = pc1_var_pct,
      top5_var_pct     = top5_var_pct,
      t2               = round(t2_vec, 2),
      mewma            = round(mew_t2, 2),
      t2_ucl           = round(t2_ucl, 2),
      mewma_ucl        = round(mew_ucl, 2),
      latest_t2        = round(t2_last, 2),
      latest_mewma     = round(mew_last, 2),
      stress_score_100 = stress_100,
      status           = stress_status
    )
  }

  # ----------------------------------------------------------------------------
  # 4. HCA Currency Co-Movement Clustering (Ward.D2 on Correlation Distance)
  # ----------------------------------------------------------------------------
  R_sub <- ret_mat[idx_w, , drop = FALSE]
  R_sub[!is.finite(R_sub)] <- 0
  r_sds <- apply(R_sub, 2, sd)
  hca_cols <- which(is.finite(r_sds) & r_sds > 1e-6)
  clusters_out <- list()
  cluster_map <- list()

  if (length(hca_cols) >= 12L) {
    R_use <- R_sub[, hca_cols, drop = FALSE]
    cor_m <- suppressWarnings(cor(R_use, use = "pairwise.complete.obs"))
    cor_m[!is.finite(cor_m)] <- 0
    diag(cor_m) <- 1
    d_mat <- matrix(sqrt(pmax(0, 2 * (1 - cor_m))),
                    nrow = nrow(cor_m), ncol = ncol(cor_m), dimnames = dimnames(cor_m))
    dist_m <- as.dist(d_mat)
    hc <- hclust(dist_m, method = "ward.D2")
    k_use <- min(as.integer(n_clusters), max(2L, floor(length(hca_cols) / 8L)))
    memb <- cutree(hc, k = k_use)

    for (cl_id in seq_len(k_use)) {
      cl_codes <- names(memb)[memb == cl_id]
      # Average pairwise correlation within cluster
      sub_c <- cor_m[cl_codes, cl_codes, drop = FALSE]
      avg_cor <- if (length(cl_codes) > 1L) mean(sub_c[upper.tri(sub_c)], na.rm = TRUE) else 1.0
      # Rank representatives by centrality (highest mean correlation to rest of cluster)
      cent <- if (length(cl_codes) > 1L) rowMeans(sub_c, na.rm = TRUE) else setNames(1.0, cl_codes)
      top_reps <- head(names(sort(cent, decreasing = TRUE)), 4L)
      # Prioritize well-known anchors in label if present
      well_known <- intersect(c("EUR","GBP","CHF","SEK","NOK","PLN","JPY","KRW","SGD","MYR","IDR","THB","CNY","INR","AUD","NZD","CAD","BRL","MXN","ZAR","TRY","ARS"), cl_codes)
      anchor_reps <- if (length(well_known) >= 2L) head(well_known, 4L) else top_reps

      # Auto-generate descriptive bloc label from anchors / dominant region
      regs <- vapply(cl_codes, function(cd) {
        if (!is.null(meta_lookup[[cd]]$region)) meta_lookup[[cd]]$region else "Global"
      }, character(1))
      dom_reg <- names(sort(table(regs), decreasing = TRUE))[1L]
      bloc_name <- if (any(c("EUR", "CHF", "DKK", "SEK", "PLN") %in% cl_codes) && avg_cor > 0.45) {
        "Euro & European Bloc"
      } else if (any(c("AUD", "NZD", "CAD", "ZAR", "BRL", "MXN") %in% cl_codes) && avg_cor > 0.25) {
        "Commodity & Cyclical Bloc"
      } else if (any(c("IDR", "MYR", "SGD", "THB", "KRW", "JPY") %in% cl_codes) && avg_cor > 0.20) {
        "Asia-Pacific Trade Bloc"
      } else if (avg_cor < 0.08) {
        "Idiosyncratic / Frontier Bloc"
      } else {
        paste0(dom_reg, " Co-Moving Cluster")
      }

      # Ensure unique cluster labels if two share a region name
      existing_lbls <- vapply(clusters_out, function(x) x$label, character(1))
      if (bloc_name %in% existing_lbls) bloc_name <- sprintf("%s #%d", bloc_name, cl_id)

      clusters_out[[length(clusters_out) + 1L]] <- list(
        id              = cl_id,
        label           = bloc_name,
        size            = length(cl_codes),
        avg_correlation = round(avg_cor, 3),
        anchors         = as.list(anchor_reps),
        members         = as.list(sort(cl_codes))
      )
      for (cd in cl_codes) {
        cluster_map[[cd]] <- list(cluster_id = cl_id, cluster_label = bloc_name, cluster_avg_cor = round(avg_cor, 3))
      }
    }
  }

  list(
    multiple_testing = multiple_testing,
    pca_decomp       = pca_decomp,
    stress_index     = stress_series,
    hca_clusters     = clusters_out,
    cluster_map      = cluster_map
  )
}
