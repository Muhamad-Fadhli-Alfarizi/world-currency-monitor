#!/usr/bin/env python3
"""
Global Daily FX Ingestion Pipeline (Zero External Dependencies)
- Primary Provider : fawazahmed0/currency-api (jsDelivr CDN + Cloudflare Pages fallback)
  Covers ~155 active ISO-4217 sovereign fiat currencies with daily historical archive.
- Optional Adapter : XE.com Commercial Currency Data API (enabled automatically when
  XE_ACCOUNT_ID and XE_API_KEY environment variables are configured).
- Incremental Cache: Stores rolling 185-calendar-day business-day history in
  data/global_fx_history.csv and currency metadata in data/currency_meta.json.
"""

from __future__ import annotations

import base64
import concurrent.futures
import csv
import datetime as dt
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
HISTORY_CSV = DATA_DIR / "global_fx_history.csv"
META_JSON = DATA_DIR / "currency_meta.json"

WINDOW_CALENDAR_DAYS = 735  # ~525 business days (~2 full years) for robust ARIMA-GARCH-t, Long-Memory testing & OOS MAPE

# Curated ISO-4217 active sovereign fiat currencies (excludes crypto, metals, obsolete codes)
# Format: CODE -> (Full Name, Region)
ISO_FIAT: Dict[str, Tuple[str, str]] = {
    # Asia-Pacific
    "IDR": ("Indonesian Rupiah", "Asia-Pacific"),
    "JPY": ("Japanese Yen", "Asia-Pacific"),
    "CNY": ("Chinese Yuan Renminbi", "Asia-Pacific"),
    "SGD": ("Singapore Dollar", "Asia-Pacific"),
    "MYR": ("Malaysian Ringgit", "Asia-Pacific"),
    "THB": ("Thai Baht", "Asia-Pacific"),
    "PHP": ("Philippine Peso", "Asia-Pacific"),
    "VND": ("Vietnamese Dong", "Asia-Pacific"),
    "KRW": ("South Korean Won", "Asia-Pacific"),
    "INR": ("Indian Rupee", "Asia-Pacific"),
    "AUD": ("Australian Dollar", "Asia-Pacific"),
    "NZD": ("New Zealand Dollar", "Asia-Pacific"),
    "HKD": ("Hong Kong Dollar", "Asia-Pacific"),
    "TWD": ("New Taiwan Dollar", "Asia-Pacific"),
    "PKR": ("Pakistani Rupee", "Asia-Pacific"),
    "BDT": ("Bangladeshi Taka", "Asia-Pacific"),
    "LKR": ("Sri Lankan Rupee", "Asia-Pacific"),
    "NPR": ("Nepalese Rupee", "Asia-Pacific"),
    "MMK": ("Myanmar Kyat", "Asia-Pacific"),
    "KHR": ("Cambodian Riel", "Asia-Pacific"),
    "LAK": ("Lao Kip", "Asia-Pacific"),
    "BND": ("Brunei Dollar", "Asia-Pacific"),
    "MNT": ("Mongolian Tugrik", "Asia-Pacific"),
    "KZT": ("Kazakhstani Tenge", "Asia-Pacific"),
    "UZS": ("Uzbekistani Som", "Asia-Pacific"),
    "KGS": ("Kyrgystani Som", "Asia-Pacific"),
    "TJS": ("Tajikistani Somoni", "Asia-Pacific"),
    "TMT": ("Turkmenistani Manat", "Asia-Pacific"),
    "AFN": ("Afghan Afghani", "Asia-Pacific"),
    "BTN": ("Bhutanese Ngultrum", "Asia-Pacific"),
    "MVR": ("Maldivian Rufiyaa", "Asia-Pacific"),
    "MOP": ("Macanese Pataca", "Asia-Pacific"),
    "FJD": ("Fijian Dollar", "Asia-Pacific"),
    "PGK": ("Papua New Guinean Kina", "Asia-Pacific"),
    "SBD": ("Solomon Islands Dollar", "Asia-Pacific"),
    "VUV": ("Vanuatu Vatu", "Asia-Pacific"),
    "WST": ("Samoan Tala", "Asia-Pacific"),
    "TOP": ("Tongan Pa'anga", "Asia-Pacific"),
    "XPF": ("CFP Franc", "Asia-Pacific"),
    # Europe
    "EUR": ("Euro", "Europe"),
    "GBP": ("British Pound Sterling", "Europe"),
    "CHF": ("Swiss Franc", "Europe"),
    "SEK": ("Swedish Krona", "Europe"),
    "NOK": ("Norwegian Krone", "Europe"),
    "DKK": ("Danish Krone", "Europe"),
    "PLN": ("Polish Zloty", "Europe"),
    "CZK": ("Czech Koruna", "Europe"),
    "HUF": ("Hungarian Forint", "Europe"),
    "RON": ("Romanian Leu", "Europe"),
    "BGN": ("Bulgarian Lev", "Europe"),
    "TRY": ("Turkish Lira", "Europe"),
    "RUB": ("Russian Ruble", "Europe"),
    "UAH": ("Ukrainian Hryvnia", "Europe"),
    "ISK": ("Icelandic Krona", "Europe"),
    "RSD": ("Serbian Dinar", "Europe"),
    "BAM": ("Bosnia-Herzegovina Mark", "Europe"),
    "ALL": ("Albanian Lek", "Europe"),
    "MKD": ("Macedonian Denar", "Europe"),
    "MDL": ("Moldovan Leu", "Europe"),
    "BYN": ("Belarusian Ruble", "Europe"),
    "GEL": ("Georgian Lari", "Europe"),
    "AMD": ("Armenian Dram", "Europe"),
    "AZN": ("Azerbaijani Manat", "Europe"),
    "GIP": ("Gibraltar Pound", "Europe"),
    # Americas
    "CAD": ("Canadian Dollar", "Americas"),
    "MXN": ("Mexican Peso", "Americas"),
    "BRL": ("Brazilian Real", "Americas"),
    "ARS": ("Argentine Peso", "Americas"),
    "CLP": ("Chilean Peso", "Americas"),
    "COP": ("Colombian Peso", "Americas"),
    "PEN": ("Peruvian Sol", "Americas"),
    "UYU": ("Uruguayan Peso", "Americas"),
    "PYG": ("Paraguayan Guarani", "Americas"),
    "BOB": ("Bolivian Boliviano", "Americas"),
    "VES": ("Venezuelan Bolivar", "Americas"),
    "CRC": ("Costa Rican Colon", "Americas"),
    "GTQ": ("Guatemalan Quetzal", "Americas"),
    "HNL": ("Honduran Lempira", "Americas"),
    "NIO": ("Nicaraguan Cordoba", "Americas"),
    "PAB": ("Panamanian Balboa", "Americas"),
    "DOP": ("Dominican Peso", "Americas"),
    "JMD": ("Jamaican Dollar", "Americas"),
    "TTD": ("Trinidad & Tobago Dollar", "Americas"),
    "BSD": ("Bahamian Dollar", "Americas"),
    "BBD": ("Barbadian Dollar", "Americas"),
    "BZD": ("Belize Dollar", "Americas"),
    "BMD": ("Bermudian Dollar", "Americas"),
    "KYD": ("Cayman Islands Dollar", "Americas"),
    "XCD": ("East Caribbean Dollar", "Americas"),
    "AWG": ("Aruban Florin", "Americas"),
    "ANG": ("Netherlands Antillean Guilder", "Americas"),
    "HTG": ("Haitian Gourde", "Americas"),
    "GYD": ("Guyanese Dollar", "Americas"),
    "SRD": ("Surinamese Dollar", "Americas"),
    "CUP": ("Cuban Peso", "Americas"),
    "FKP": ("Falkland Islands Pound", "Americas"),
    # Middle East & Africa
    "AED": ("UAE Dirham", "Middle East & Africa"),
    "SAR": ("Saudi Riyal", "Middle East & Africa"),
    "QAR": ("Qatari Riyal", "Middle East & Africa"),
    "KWD": ("Kuwaiti Dinar", "Middle East & Africa"),
    "BHD": ("Bahraini Dinar", "Middle East & Africa"),
    "OMR": ("Omani Rial", "Middle East & Africa"),
    "JOD": ("Jordanian Dinar", "Middle East & Africa"),
    "ILS": ("Israeli New Shekel", "Middle East & Africa"),
    "EGP": ("Egyptian Pound", "Middle East & Africa"),
    "LBP": ("Lebanese Pound", "Middle East & Africa"),
    "IQD": ("Iraqi Dinar", "Middle East & Africa"),
    "IRR": ("Iranian Rial", "Middle East & Africa"),
    "YER": ("Yemeni Rial", "Middle East & Africa"),
    "SYP": ("Syrian Pound", "Middle East & Africa"),
    "ZAR": ("South African Rand", "Middle East & Africa"),
    "NGN": ("Nigerian Naira", "Middle East & Africa"),
    "KES": ("Kenyan Shilling", "Middle East & Africa"),
    "GHS": ("Ghanaian Cedi", "Middle East & Africa"),
    "MAD": ("Moroccan Dirham", "Middle East & Africa"),
    "TND": ("Tunisian Dinar", "Middle East & Africa"),
    "DZD": ("Algerian Dinar", "Middle East & Africa"),
    "LYD": ("Libyan Dinar", "Middle East & Africa"),
    "ETB": ("Ethiopian Birr", "Middle East & Africa"),
    "TZS": ("Tanzanian Shilling", "Middle East & Africa"),
    "UGX": ("Ugandan Shilling", "Middle East & Africa"),
    "RWF": ("Rwandan Franc", "Middle East & Africa"),
    "XOF": ("West African CFA Franc", "Middle East & Africa"),
    "XAF": ("Central African CFA Franc", "Middle East & Africa"),
    "MUR": ("Mauritian Rupee", "Middle East & Africa"),
    "SCR": ("Seychellois Rupee", "Middle East & Africa"),
    "BWP": ("Botswana Pula", "Middle East & Africa"),
    "NAD": ("Namibian Dollar", "Middle East & Africa"),
    "SZL": ("Swazi Lilangeni", "Middle East & Africa"),
    "LSL": ("Lesotho Loti", "Middle East & Africa"),
    "ZMW": ("Zambian Kwacha", "Middle East & Africa"),
    "MWK": ("Malawian Kwacha", "Middle East & Africa"),
    "MZN": ("Mozambican Metical", "Middle East & Africa"),
    "AOA": ("Angolan Kwanza", "Middle East & Africa"),
    "CDF": ("Congolese Franc", "Middle East & Africa"),
    "MGA": ("Malagasy Ariary", "Middle East & Africa"),
    "SDG": ("Sudanese Pound", "Middle East & Africa"),
    "SSP": ("South Sudanese Pound", "Middle East & Africa"),
    "SOS": ("Somali Shilling", "Middle East & Africa"),
    "DJF": ("Djiboutian Franc", "Middle East & Africa"),
    "ERN": ("Eritrean Nakfa", "Middle East & Africa"),
    "GMD": ("Gambian Dalasi", "Middle East & Africa"),
    "GNF": ("Guinean Franc", "Middle East & Africa"),
    "LRD": ("Liberian Dollar", "Middle East & Africa"),
    "SLL": ("Sierra Leonean Leone", "Middle East & Africa"),
    "SLE": ("Sierra Leonean Leone (New)", "Middle East & Africa"),
    "CVE": ("Cape Verdean Escudo", "Middle East & Africa"),
    "KMF": ("Comorian Franc", "Middle East & Africa"),
    "BIF": ("Burundian Franc", "Middle East & Africa"),
    "MRU": ("Mauritanian Ouguiya", "Middle East & Africa"),
    "STN": ("Sao Tome & Principe Dobra", "Middle East & Africa"),
    "SHP": ("Saint Helena Pound", "Middle East & Africa"),
}


def http_get_json(url: str, headers: Optional[Dict[str, str]] = None, timeout: int = 15) -> Optional[dict]:
    req = urllib.request.Request(url, headers=headers or {"User-Agent": "FX-ARIMA-SPC-Monitor/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, json.JSONDecodeError):
        return None


def fetch_fawaz_day(date_tag: str) -> Optional[Tuple[str, Dict[str, float]]]:
    """Fetch USD-base FX rates for a given date tag ('latest' or 'YYYY-MM-DD')."""
    urls = [
        f"https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@{date_tag}/v1/currencies/usd.min.json",
        f"https://{date_tag}.currency-api.pages.dev/v1/currencies/usd.min.json"
        if date_tag != "latest"
        else "https://latest.currency-api.pages.dev/v1/currencies/usd.min.json",
    ]
    for url in urls:
        payload = http_get_json(url)
        if payload and "usd" in payload and "date" in payload:
            rates_raw = payload["usd"]
            rates = {}
            for code in ISO_FIAT:
                val = rates_raw.get(code.lower())
                if isinstance(val, (int, float)) and val > 0:
                    rates[code] = float(val)
            return str(payload["date"]), rates
    return None


def fetch_xe_day(date_str: str, account_id: str, api_key: str) -> Optional[Tuple[str, Dict[str, float]]]:
    """Optional official XE.com Commercial API adapter (requires XE_ACCOUNT_ID + XE_API_KEY)."""
    token = base64.b64encode(f"{account_id}:{api_key}".encode("utf-8")).decode("ascii")
    headers = {"Authorization": f"Basic {token}", "User-Agent": "FX-ARIMA-SPC-Monitor/1.0"}
    url = f"https://xecdapi.xe.com/v1/historic_rate.json/?from=USD&to=*&date={date_str}"
    payload = http_get_json(url, headers=headers)
    if not payload or "to" not in payload:
        return None
    rates = {}
    for entry in payload["to"]:
        code = str(entry.get("quotecurrency", "")).upper()
        mid = entry.get("mid")
        if code in ISO_FIAT and isinstance(mid, (int, float)) and mid > 0:
            rates[code] = float(mid)
    return date_str, rates


def load_existing_history() -> Dict[str, Dict[str, float]]:
    if not HISTORY_CSV.exists():
        return {}
    rows: Dict[str, Dict[str, float]] = {}
    with HISTORY_CSV.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            d = row.get("date")
            if not d:
                continue
            vals: Dict[str, float] = {}
            for k, v in row.items():
                if k == "date" or not v:
                    continue
                try:
                    fv = float(v)
                    if fv > 0:
                        vals[k] = fv
                except ValueError:
                    pass
            rows[d] = vals
    return rows


def business_days_in_window(end_date: dt.date, calendar_days: int) -> List[str]:
    start_date = end_date - dt.timedelta(days=calendar_days)
    out: List[str] = []
    cur = start_date
    while cur <= end_date:
        if cur.weekday() < 5:  # Mon..Fri business days only (avoids weekend flat-line artifacts)
            out.append(cur.isoformat())
        cur += dt.timedelta(days=1)
    return out


def main() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    xe_id = os.environ.get("XE_ACCOUNT_ID", "").strip()
    xe_key = os.environ.get("XE_API_KEY", "").strip()
    use_xe = bool(xe_id and xe_key)
    provider_label = "XE.com Currency Data API" if use_xe else "fawazahmed0/currency-api (jsDelivr CDN)"

    print(f"[FX Ingestion] Provider: {provider_label}")

    # 1. Discover latest available date from feed
    if use_xe:
        latest_date = dt.datetime.now(dt.timezone.utc).date()
        latest_rates = None
    else:
        latest_res = fetch_fawaz_day("latest")
        if not latest_res:
            print("[ERROR] Failed to reach FX API latest endpoint.", file=sys.stderr)
            return 1
        latest_date_str, latest_rates = latest_res
        latest_date = dt.date.fromisoformat(latest_date_str)
        print(f"[FX Ingestion] Latest API date: {latest_date_str} ({len(latest_rates)} ISO fiat currencies)")

    # 2. Build target business-day window & load existing cache
    target_dates = business_days_in_window(latest_date, WINDOW_CALENDAR_DAYS)
    history = load_existing_history()

    # Keep only dates inside rolling window
    target_set = set(target_dates)
    history = {d: vals for d, vals in history.items() if d in target_set}

    # Include latest date if weekday and already fetched
    if not use_xe and latest_date.isoformat() in target_set and latest_rates:
        history[latest_date.isoformat()] = latest_rates

    missing_dates = [d for d in target_dates if d not in history]
    print(f"[FX Ingestion] Window: {target_dates[0]} to {target_dates[-1]} ({len(target_dates)} business days)")
    print(f"[FX Ingestion] Cached: {len(history)} days | Fetching missing: {len(missing_dates)} days")

    # 3. Fetch missing dates concurrently
    if missing_dates:
        def _worker(d_str: str) -> Tuple[str, Optional[Dict[str, float]]]:
            res = fetch_xe_day(d_str, xe_id, xe_key) if use_xe else fetch_fawaz_day(d_str)
            if res is None:
                return d_str, None
            return d_str, res[1]

        fetched_ok = 0
        with concurrent.futures.ThreadPoolExecutor(max_workers=20) as pool:
            for d_str, rates in pool.map(_worker, missing_dates):
                if rates:
                    history[d_str] = rates
                    fetched_ok += 1
        print(f"[FX Ingestion] Successfully fetched {fetched_ok}/{len(missing_dates)} missing days")

    sorted_dates = sorted(history.keys())
    if len(sorted_dates) < 120:
        print(f"[FAIL-SAFE] Too few historical days retrieved ({len(sorted_dates)} < 120). Preserving existing CSV.", file=sys.stderr)
        return 1

    # 4. Keep currencies present in >= 90% of trading days & sanitize non-positive values
    n_days = len(sorted_dates)
    valid_codes: List[str] = []
    ingest_anomalies: List[dict] = []
    for code in sorted(ISO_FIAT.keys()):
        present = sum(1 for d in sorted_dates if code in history[d] and history[d][code] > 0)
        if present >= int(0.90 * n_days):
            valid_codes.append(code)
        elif present > 0:
            ingest_anomalies.append({
                "code": code,
                "type": "low_coverage_excluded",
                "present_days": present,
                "total_days": n_days,
            })

    if len(valid_codes) < 80:
        print(f"[FAIL-SAFE] Only {len(valid_codes)} valid currencies (< 80). Preserving existing CSV.", file=sys.stderr)
        return 1

    # 5. Atomic Fail-Safe Write (write to .tmp first, verify non-empty, then os.replace)
    tmp_csv = HISTORY_CSV.with_suffix(".csv.tmp")
    with tmp_csv.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["date"] + valid_codes)
        for d in sorted_dates:
            row_vals = history[d]
            writer.writerow([d] + [f"{row_vals[c]:.8g}" if (c in row_vals and row_vals[c] > 0) else "" for c in valid_codes])

    if tmp_csv.stat().st_size < 10_000:
        tmp_csv.unlink(missing_ok=True)
        print("[FAIL-SAFE] Staged CSV unexpectedly small. Preserving existing CSV.", file=sys.stderr)
        return 1
    os.replace(tmp_csv, HISTORY_CSV)

    # 6. Atomic Write currency metadata & run info (data/currency_meta.json)
    meta = {
        "schema_version": "3.0",
        "provider": provider_label,
        "base_currency": "USD",
        "updated_at_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "start_date": sorted_dates[0],
        "end_date": sorted_dates[-1],
        "n_business_days": n_days,
        "n_currencies": len(valid_codes),
        "ingest_excluded_count": len(ingest_anomalies),
        "currencies": {
            code: {"name": ISO_FIAT[code][0], "region": ISO_FIAT[code][1]}
            for code in valid_codes
        },
    }
    tmp_meta = META_JSON.with_suffix(".json.tmp")
    tmp_meta.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    os.replace(tmp_meta, META_JSON)
    print(f"[FX Ingestion] Atomically saved {n_days} business days x {len(valid_codes)} currencies -> {HISTORY_CSV.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
