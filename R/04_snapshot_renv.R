pkgs <- c("forecast","tseries","lmtest","rugarch","fracdiff","KFAS",
          "changepoint","strucchange","future","future.apply","jsonlite","testthat")
vers <- vapply(pkgs, function(p) as.character(packageVersion(p)), character(1))
pkg_list <- setNames(lapply(pkgs, function(p) {
  list(Package = p, Version = vers[[p]], Source = "Repository", Repository = "CRAN")
}), pkgs)
lock <- list(
  R = list(
    Version = paste(R.version$major, R.version$minor, sep = "."),
    Repositories = list(list(Name = "CRAN", URL = "https://cloud.r-project.org"))
  ),
  Packages = pkg_list
)
jsonlite::write_json(lock, "renv.lock", auto_unbox = TRUE, pretty = TRUE)
cat("renv.lock written with", length(pkgs), "pinned packages\n")
