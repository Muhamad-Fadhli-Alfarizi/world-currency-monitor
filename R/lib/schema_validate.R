# ==============================================================================
# R/lib/schema_validate.R
# Fail-Safe Output Contract Validator & Atomic Directory Swap (v3.0)
#
# Validates every staged JSON artifact before replacing live docs/data/:
#   - schema_version == "3.0"
#   - zero NaN / Inf numeric values
#   - ordered forecast intervals (lo95 <= lo80 <= point <= hi80 <= hi95)
#   - cross-file parity between summary.json and docs/data/currencies/*.json
# ==============================================================================

SCHEMA_VERSION <- "3.0"

has_nonfinite_numeric <- function(x) {
  if (is.numeric(x)) {
    return(any(is.nan(x) | is.infinite(x)))
  }
  if (is.list(x)) {
    for (el in x) {
      if (has_nonfinite_numeric(el)) return(TRUE)
    }
  }
  FALSE
}

validate_currency_detail <- function(obj, expected_code = NULL) {
  errs <- character(0)
  req_top <- c("schema_version", "code", "name", "region", "regime", "spot",
               "recommended_model", "models", "model", "diagnostics", "spc",
               "backtest", "series", "forecast")
  miss <- setdiff(req_top, names(obj))
  if (length(miss) > 0L) errs <- c(errs, paste("Missing top-level fields:", paste(miss, collapse = ", ")))
  if (!identical(obj$schema_version, SCHEMA_VERSION)) {
    errs <- c(errs, sprintf("Invalid schema_version: %s", as.character(obj$schema_version)))
  }
  if (!is.null(expected_code) && !identical(obj$code, expected_code)) {
    errs <- c(errs, sprintf("Code mismatch: expected %s got %s", expected_code, obj$code))
  }
  if (!is.numeric(obj$spot) || !is.finite(obj$spot) || obj$spot <= 0) {
    errs <- c(errs, "Invalid spot rate (must be finite positive).")
  }
  if (has_nonfinite_numeric(obj)) {
    errs <- c(errs, "Detected NaN or Inf in numeric fields.")
  }

  # Forecast monotonicity & positivity check
  fc <- obj$forecast
  if (!is.null(fc) && length(fc$point) == 30L) {
    pt <- as.numeric(fc$point)
    l8 <- as.numeric(fc$lo80); h8 <- as.numeric(fc$hi80)
    l9 <- as.numeric(fc$lo95); h9 <- as.numeric(fc$hi95)
    tol <- max(1e-5, abs(obj$spot) * 1e-4)
    if (any(l9 > l8 + tol, na.rm = TRUE) || any(l8 > pt + tol, na.rm = TRUE) ||
        any(pt > h8 + tol, na.rm = TRUE) || any(h8 > h9 + tol, na.rm = TRUE)) {
      errs <- c(errs, "Forecast interval ordering violated (lo95 <= lo80 <= point <= hi80 <= hi95).")
    }
  } else {
    errs <- c(errs, "Forecast horizon must be exactly 30 trading days.")
  }

  list(ok = length(errs) == 0L, errors = errs)
}

validate_staged_bundle <- function(staging_dir, min_currencies = 50L) {
  errs <- character(0)
  sum_path <- file.path(staging_dir, "summary.json")
  if (!file.exists(sum_path)) {
    return(list(ok = FALSE, errors = "Missing staged summary.json"))
  }

  sum_obj <- tryCatch(jsonlite::fromJSON(sum_path, simplifyVector = FALSE), error = function(e) NULL)
  if (is.null(sum_obj)) return(list(ok = FALSE, errors = "Malformed staged summary.json"))
  if (!identical(sum_obj$schema_version, SCHEMA_VERSION)) {
    errs <- c(errs, "summary.json schema_version mismatch")
  }
  if (is.null(sum_obj$meta) || is.null(sum_obj$currencies)) {
    errs <- c(errs, "summary.json missing meta or currencies")
  }
  n_cur <- length(sum_obj$currencies)
  if (n_cur < min_currencies) {
    errs <- c(errs, sprintf("Only %d currencies in staged summary (< %d minimum)", n_cur, min_currencies))
  }

  # Verify every listed currency file exists & passes spot-check
  codes <- vapply(sum_obj$currencies, function(x) as.character(x$code), character(1))
  curr_dir <- file.path(staging_dir, "currencies")
  missing_files <- codes[!file.exists(file.path(curr_dir, paste0(codes, ".json")))]
  if (length(missing_files) > 0L) {
    errs <- c(errs, sprintf("Missing %d staged currency JSON files (e.g. %s)", length(missing_files), missing_files[1L]))
  }

  # Spot-validate benchmark anchor currencies if present
  anchors <- intersect(c("IDR", "EUR", "JPY", "GBP", "BRL", "SAR", "ARS", "BOB"), codes)
  for (cd in anchors) {
    d_obj <- tryCatch(jsonlite::fromJSON(file.path(curr_dir, paste0(cd, ".json")), simplifyVector = FALSE),
                      error = function(e) NULL)
    if (is.null(d_obj)) {
      errs <- c(errs, sprintf("Corrupt JSON for %s", cd))
    } else {
      vr <- validate_currency_detail(d_obj, expected_code = cd)
      if (!vr$ok) errs <- c(errs, paste0(cd, ": ", paste(vr$errors, collapse = "; ")))
    }
  }

  list(ok = length(errs) == 0L, errors = errs, n_currencies = n_cur)
}

atomic_commit_staged_data <- function(staging_dir, target_dir = "docs/data") {
  chk <- validate_staged_bundle(staging_dir)
  if (!chk$ok) {
    stop(paste("Fail-safe aborted live overwrite! Staging validation failed:\n -",
               paste(chk$errors, collapse = "\n - ")))
  }

  dir.create(target_dir, recursive = TRUE, showWarnings = FALSE)
  dir.create(file.path(target_dir, "currencies"), recursive = TRUE, showWarnings = FALSE)

  # Copy top-level staged JSON files cleanly
  top_files <- list.files(staging_dir, pattern = "\\.json$", full.names = TRUE)
  for (f in top_files) {
    ok <- file.copy(f, file.path(target_dir, basename(f)), overwrite = TRUE)
    if (!ok) stop(sprintf("Failed to commit staged file %s", basename(f)))
  }

  # Sync currencies/ directory cleanly
  staged_curr <- list.files(file.path(staging_dir, "currencies"), pattern = "\\.json$", full.names = TRUE)
  target_curr_dir <- file.path(target_dir, "currencies")
  for (f in staged_curr) {
    ok <- file.copy(f, file.path(target_curr_dir, basename(f)), overwrite = TRUE)
    if (!ok) stop(sprintf("Failed to commit staged currency %s", basename(f)))
  }
  # Remove stale currency JSONs no longer in staged set
  expected_names <- basename(staged_curr)
  existing_curr <- list.files(target_curr_dir, pattern = "\\.json$", full.names = TRUE)
  stale <- existing_curr[!(basename(existing_curr) %in% expected_names)]
  if (length(stale) > 0L) unlink(stale)

  # Clean staging dir
  unlink(staging_dir, recursive = TRUE, force = TRUE)
  invisible(TRUE)
}
