/**
 * World Currency Monitor — Data Layer, 8-Region Geographic Registry & Editorial Narratives
 * Preserves 100% of R-pipeline JSON schema (docs/data/summary.json & docs/data/currencies/<CODE>.json).
 */

export const USD_ORIGIN = { lat: 39.8, lon: -98.5, city: 'New York', country: 'United States' };

// ISO 3166-1 numeric ID (world-atlas countries-110m.json) -> ISO-4217 currency code
export const NUM_TO_CURR = {
  '004':'AFN','008':'ALL','012':'DZD','024':'AOA','032':'ARS','036':'AUD','040':'EUR','044':'BSD',
  '048':'BHD','050':'BDT','051':'AMD','052':'BBD','056':'EUR','064':'BTN','068':'BOB','070':'BAM',
  '072':'BWP','076':'BRL','084':'BZD','090':'SBD','096':'BND','100':'BGN','104':'MMK','108':'BIF',
  '112':'BYN','116':'KHR','120':'XAF','124':'CAD','132':'CVE','140':'XAF','144':'LKR','148':'XAF',
  '152':'CLP','156':'CNY','158':'TWD','170':'COP','174':'KMF','178':'XAF','180':'CDF','188':'CRC',
  '191':'EUR','192':'CUP','196':'EUR','203':'CZK','204':'XOF','208':'DKK','214':'DOP','222':'USD',
  '226':'XAF','231':'ETB','232':'ERN','233':'EUR','238':'FKP','242':'FJD','246':'EUR','250':'EUR',
  '262':'DJF','266':'XAF','268':'GEL','270':'GMD','275':'ILS','276':'EUR','288':'GHS','300':'EUR',
  '304':'DKK','320':'GTQ','324':'GNF','328':'GYD','332':'HTG','340':'HNL','344':'HKD','348':'HUF',
  '352':'ISK','356':'INR','360':'IDR','364':'IRR','368':'IQD','372':'EUR','376':'ILS','380':'EUR',
  '384':'XOF','388':'JMD','392':'JPY','398':'KZT','400':'JOD','404':'KES','410':'KRW','414':'KWD',
  '417':'KGS','418':'LAK','422':'LBP','426':'LSL','428':'EUR','430':'LRD','434':'LYD','440':'EUR',
  '442':'EUR','450':'MGA','454':'MWK','458':'MYR','462':'MVR','466':'XOF','470':'EUR','478':'MRU',
  '480':'MUR','484':'MXN','496':'MNT','498':'MDL','499':'EUR','504':'MAD','508':'MZN','512':'OMR',
  '516':'NAD','524':'NPR','528':'EUR','540':'XPF','548':'VUV','554':'NZD','558':'NIO','562':'XOF',
  '566':'NGN','578':'NOK','586':'PKR','591':'PAB','598':'PGK','600':'PYG','604':'PEN','608':'PHP',
  '616':'PLN','620':'EUR','624':'XOF','630':'USD','634':'QAR','642':'RON','643':'RUB','646':'RWF',
  '682':'SAR','686':'XOF','688':'RSD','694':'SLE','702':'SGD','703':'EUR','704':'VND','705':'EUR',
  '706':'SOS','710':'ZAR','728':'SSP','724':'EUR','729':'SDG','740':'SRD','748':'SZL','752':'SEK',
  '756':'CHF','760':'SYP','762':'TJS','764':'THB','768':'XOF','776':'TOP','780':'TTD','784':'AED',
  '788':'TND','792':'TRY','795':'TMT','800':'UGX','804':'UAH','807':'MKD','818':'EGP','826':'GBP',
  '834':'TZS','840':'USD','854':'XOF','858':'UYU','860':'UZS','862':'VES','882':'WST','887':'YER',
  '894':'ZMW'
};

// Complete 8-Region Registry: CODE -> [lat, lon, city, country, region]
export const CURRENCY_GEO = {
  // Southeast Asia
  IDR:[-6.21,106.85,'Jakarta','Indonesia','Southeast Asia'],
  SGD:[1.35,103.82,'Singapore','Singapore','Southeast Asia'],
  MYR:[3.14,101.69,'Kuala Lumpur','Malaysia','Southeast Asia'],
  THB:[13.76,100.50,'Bangkok','Thailand','Southeast Asia'],
  PHP:[14.60,120.98,'Manila','Philippines','Southeast Asia'],
  VND:[10.82,106.63,'Ho Chi Minh City','Vietnam','Southeast Asia'],
  BND:[4.90,114.94,'Bandar Seri Begawan','Brunei','Southeast Asia'],
  KHR:[11.56,104.92,'Phnom Penh','Cambodia','Southeast Asia'],
  LAK:[17.97,102.63,'Vientiane','Laos','Southeast Asia'],
  MMK:[16.84,96.17,'Yangon','Myanmar','Southeast Asia'],
  // East & South Asia
  JPY:[35.68,139.65,'Tokyo','Japan','East & South Asia'],
  CNY:[31.23,121.47,'Shanghai','China','East & South Asia'],
  KRW:[37.57,126.98,'Seoul','South Korea','East & South Asia'],
  HKD:[22.32,114.17,'Hong Kong','Hong Kong','East & South Asia'],
  TWD:[25.03,121.57,'Taipei','Taiwan','East & South Asia'],
  MOP:[22.20,113.54,'Macau','Macau','East & South Asia'],
  MNT:[47.89,106.91,'Ulaanbaatar','Mongolia','East & South Asia'],
  INR:[19.08,72.88,'Mumbai','India','East & South Asia'],
  PKR:[24.86,67.01,'Karachi','Pakistan','East & South Asia'],
  BDT:[23.81,90.41,'Dhaka','Bangladesh','East & South Asia'],
  LKR:[6.93,79.86,'Colombo','Sri Lanka','East & South Asia'],
  NPR:[27.72,85.32,'Kathmandu','Nepal','East & South Asia'],
  BTN:[27.47,89.64,'Thimphu','Bhutan','East & South Asia'],
  MVR:[4.18,73.51,'Malé','Maldives','East & South Asia'],
  AFN:[34.55,69.21,'Kabul','Afghanistan','East & South Asia'],
  KZT:[51.17,71.47,'Astana','Kazakhstan','East & South Asia'],
  UZS:[41.30,69.24,'Tashkent','Uzbekistan','East & South Asia'],
  KGS:[42.87,74.57,'Bishkek','Kyrgyzstan','East & South Asia'],
  TJS:[38.56,68.77,'Dushanbe','Tajikistan','East & South Asia'],
  TMT:[37.96,58.33,'Ashgabat','Turkmenistan','East & South Asia'],
  // Europe
  EUR:[50.11,8.68,'Frankfurt','Eurozone','Europe'],
  GBP:[51.51,-0.13,'London','United Kingdom','Europe'],
  CHF:[47.37,8.54,'Zurich','Switzerland','Europe'],
  SEK:[59.33,18.07,'Stockholm','Sweden','Europe'],
  NOK:[59.91,10.75,'Oslo','Norway','Europe'],
  DKK:[55.68,12.57,'Copenhagen','Denmark','Europe'],
  PLN:[52.23,21.01,'Warsaw','Poland','Europe'],
  CZK:[50.08,14.44,'Prague','Czechia','Europe'],
  HUF:[47.50,19.04,'Budapest','Hungary','Europe'],
  RON:[44.43,26.10,'Bucharest','Romania','Europe'],
  BGN:[42.70,23.32,'Sofia','Bulgaria','Europe'],
  TRY:[41.01,28.98,'Istanbul','Turkey','Europe'],
  RUB:[55.76,37.62,'Moscow','Russia','Europe'],
  UAH:[50.45,30.52,'Kyiv','Ukraine','Europe'],
  ISK:[64.15,-21.94,'Reykjavík','Iceland','Europe'],
  RSD:[44.79,20.45,'Belgrade','Serbia','Europe'],
  BAM:[43.86,18.41,'Sarajevo','Bosnia & Herzegovina','Europe'],
  ALL:[41.33,19.82,'Tirana','Albania','Europe'],
  MKD:[42.00,21.43,'Skopje','North Macedonia','Europe'],
  MDL:[47.01,28.86,'Chișinău','Moldova','Europe'],
  BYN:[53.90,27.57,'Minsk','Belarus','Europe'],
  GEL:[41.72,44.83,'Tbilisi','Georgia','Europe'],
  AMD:[40.18,44.51,'Yerevan','Armenia','Europe'],
  AZN:[40.41,49.87,'Baku','Azerbaijan','Europe'],
  GIP:[36.14,-5.35,'Gibraltar','Gibraltar','Europe'],
  // North & Central America
  CAD:[43.65,-79.38,'Toronto','Canada','North & Central America'],
  MXN:[19.43,-99.13,'Mexico City','Mexico','North & Central America'],
  CRC:[9.93,-84.09,'San José','Costa Rica','North & Central America'],
  GTQ:[14.63,-90.51,'Guatemala City','Guatemala','North & Central America'],
  HNL:[14.07,-87.19,'Tegucigalpa','Honduras','North & Central America'],
  NIO:[12.11,-86.24,'Managua','Nicaragua','North & Central America'],
  PAB:[8.98,-79.52,'Panama City','Panama','North & Central America'],
  DOP:[18.49,-69.93,'Santo Domingo','Dominican Republic','North & Central America'],
  JMD:[18.00,-76.79,'Kingston','Jamaica','North & Central America'],
  TTD:[10.66,-61.51,'Port of Spain','Trinidad & Tobago','North & Central America'],
  BSD:[25.04,-77.35,'Nassau','Bahamas','North & Central America'],
  BBD:[13.10,-59.61,'Bridgetown','Barbados','North & Central America'],
  BZD:[17.25,-88.77,'Belmopan','Belize','North & Central America'],
  BMD:[32.29,-64.78,'Hamilton','Bermuda','North & Central America'],
  KYD:[19.29,-81.37,'George Town','Cayman Islands','North & Central America'],
  XCD:[17.12,-61.85,"St. John's",'Eastern Caribbean','North & Central America'],
  AWG:[12.52,-70.03,'Oranjestad','Aruba','North & Central America'],
  ANG:[12.11,-68.93,'Willemstad','Curaçao','North & Central America'],
  HTG:[18.54,-72.34,'Port-au-Prince','Haiti','North & Central America'],
  CUP:[23.11,-82.37,'Havana','Cuba','North & Central America'],
  // South America
  BRL:[-23.55,-46.63,'São Paulo','Brazil','South America'],
  ARS:[-34.60,-58.38,'Buenos Aires','Argentina','South America'],
  CLP:[-33.45,-70.67,'Santiago','Chile','South America'],
  COP:[4.71,-74.07,'Bogotá','Colombia','South America'],
  PEN:[-12.05,-77.04,'Lima','Peru','South America'],
  UYU:[-34.90,-56.16,'Montevideo','Uruguay','South America'],
  PYG:[-25.26,-57.58,'Asunción','Paraguay','South America'],
  BOB:[-16.50,-68.15,'La Paz','Bolivia','South America'],
  VES:[10.48,-66.90,'Caracas','Venezuela','South America'],
  GYD:[6.80,-58.16,'Georgetown','Guyana','South America'],
  SRD:[5.85,-55.20,'Paramaribo','Suriname','South America'],
  FKP:[-51.70,-57.85,'Stanley','Falkland Islands','South America'],
  // Middle East
  AED:[24.45,54.38,'Abu Dhabi','United Arab Emirates','Middle East'],
  SAR:[24.71,46.68,'Riyadh','Saudi Arabia','Middle East'],
  QAR:[25.29,51.53,'Doha','Qatar','Middle East'],
  KWD:[29.38,47.98,'Kuwait City','Kuwait','Middle East'],
  BHD:[26.23,50.59,'Manama','Bahrain','Middle East'],
  OMR:[23.59,58.41,'Muscat','Oman','Middle East'],
  JOD:[31.95,35.93,'Amman','Jordan','Middle East'],
  ILS:[32.09,34.78,'Tel Aviv','Israel','Middle East'],
  EGP:[30.04,31.24,'Cairo','Egypt','Middle East'],
  LBP:[33.89,35.50,'Beirut','Lebanon','Middle East'],
  IQD:[33.31,44.37,'Baghdad','Iraq','Middle East'],
  IRR:[35.69,51.39,'Tehran','Iran','Middle East'],
  YER:[15.37,44.19,"Sana'a",'Yemen','Middle East'],
  SYP:[33.51,36.28,'Damascus','Syria','Middle East'],
  // Africa
  ZAR:[-26.20,28.05,'Johannesburg','South Africa','Africa'],
  NGN:[6.52,3.38,'Lagos','Nigeria','Africa'],
  KES:[-1.29,36.82,'Nairobi','Kenya','Africa'],
  GHS:[5.60,-0.19,'Accra','Ghana','Africa'],
  MAD:[33.57,-7.59,'Casablanca','Morocco','Africa'],
  TND:[36.81,10.18,'Tunis','Tunisia','Africa'],
  DZD:[36.75,3.06,'Algiers','Algeria','Africa'],
  LYD:[32.89,13.19,'Tripoli','Libya','Africa'],
  ETB:[9.03,38.74,'Addis Ababa','Ethiopia','Africa'],
  TZS:[-6.79,39.21,'Dar es Salaam','Tanzania','Africa'],
  UGX:[0.35,32.58,'Kampala','Uganda','Africa'],
  RWF:[-1.94,30.06,'Kigali','Rwanda','Africa'],
  XOF:[14.72,-17.47,'Dakar','West Africa (WAEMU)','Africa'],
  XAF:[3.85,11.50,'Yaoundé','Central Africa (CEMAC)','Africa'],
  MUR:[-20.16,57.50,'Port Louis','Mauritius','Africa'],
  SCR:[-4.62,55.45,'Victoria','Seychelles','Africa'],
  BWP:[-24.63,25.91,'Gaborone','Botswana','Africa'],
  NAD:[-22.56,17.07,'Windhoek','Namibia','Africa'],
  SZL:[-26.31,31.14,'Mbabane','Eswatini','Africa'],
  LSL:[-29.32,27.48,'Maseru','Lesotho','Africa'],
  ZMW:[-15.39,28.32,'Lusaka','Zambia','Africa'],
  MWK:[-13.96,33.77,'Lilongwe','Malawi','Africa'],
  MZN:[-25.97,32.57,'Maputo','Mozambique','Africa'],
  AOA:[-8.84,13.23,'Luanda','Angola','Africa'],
  CDF:[-4.44,15.27,'Kinshasa','DR Congo','Africa'],
  MGA:[-18.88,47.51,'Antananarivo','Madagascar','Africa'],
  SDG:[15.50,32.56,'Khartoum','Sudan','Africa'],
  SSP:[4.86,31.57,'Juba','South Sudan','Africa'],
  SOS:[2.05,45.32,'Mogadishu','Somalia','Africa'],
  DJF:[11.59,43.15,'Djibouti','Djibouti','Africa'],
  ERN:[15.32,38.93,'Asmara','Eritrea','Africa'],
  GMD:[13.45,-16.58,'Banjul','Gambia','Africa'],
  GNF:[9.64,-13.58,'Conakry','Guinea','Africa'],
  LRD:[6.30,-10.80,'Monrovia','Liberia','Africa'],
  SLL:[8.48,-13.23,'Freetown','Sierra Leone','Africa'],
  SLE:[8.46,-13.23,'Freetown','Sierra Leone','Africa'],
  CVE:[14.93,-23.51,'Praia','Cape Verde','Africa'],
  KMF:[-11.70,43.26,'Moroni','Comoros','Africa'],
  BIF:[-3.38,29.36,'Bujumbura','Burundi','Africa'],
  MRU:[18.07,-15.96,'Nouakchott','Mauritania','Africa'],
  STN:[0.34,6.73,'São Tomé','São Tomé & Príncipe','Africa'],
  SHP:[-15.93,-5.72,'Jamestown','Saint Helena','Africa'],
  // Oceania
  AUD:[-33.87,151.21,'Sydney','Australia','Oceania'],
  NZD:[-36.85,174.76,'Auckland','New Zealand','Oceania'],
  FJD:[-18.14,178.44,'Suva','Fiji','Oceania'],
  PGK:[-9.44,147.18,'Port Moresby','Papua New Guinea','Oceania'],
  SBD:[-9.43,159.97,'Honiara','Solomon Islands','Oceania'],
  VUV:[-17.73,168.32,'Port Vila','Vanuatu','Oceania'],
  WST:[-13.83,-171.76,'Apia','Samoa','Oceania'],
  TOP:[-21.14,-175.20,"Nuku'alofa",'Tonga','Oceania'],
  XPF:[-17.55,-149.56,'Papeete','French Polynesia','Oceania']
};

export const REGION_ANCHOR = {
  'Southeast Asia': 'IDR',
  'East & South Asia': 'JPY',
  'Europe': 'EUR',
  'North & Central America': 'MXN',
  'South America': 'BRL',
  'Middle East': 'SAR',
  'Africa': 'NGN',
  'Oceania': 'AUD'
};

if (typeof window !== 'undefined') {
  window.CURRENCY_GEO = CURRENCY_GEO;
}

/* ---------- Caching Data Fetchers ---------- */
const detailCache = new Map();

export async function fetchSummary() {
  const resp = await fetch('data/summary.json', { cache: 'no-cache' });
  if (!resp.ok) throw new Error(`Unable to load summary (HTTP ${resp.status})`);
  return resp.json();
}

export async function fetchCurrencyDetail(code) {
  if (detailCache.has(code)) return detailCache.get(code);
  const resp = await fetch(`data/currencies/${encodeURIComponent(code)}.json`, { cache: 'no-cache' });
  if (!resp.ok) throw new Error(`Unable to load ${code} data (HTTP ${resp.status})`);
  const json = await resp.json();
  detailCache.set(code, json);
  return json;
}

export async function fetchAuditLog() {
  try {
    const resp = await fetch('data/audit_log.json', { cache: 'no-cache' });
    if (!resp.ok) return null;
    return resp.json();
  } catch (_) {
    return null;
  }
}

export async function fetchGlobalFactors() {
  try {
    const resp = await fetch('data/global_factors.json', { cache: 'no-cache' });
    if (!resp.ok) return null;
    return resp.json();
  } catch (_) {
    return null;
  }
}

export async function fetchCvSummary() {
  try {
    const resp = await fetch('data/cv_summary.json', { cache: 'no-cache' });
    if (!resp.ok) return null;
    return resp.json();
  } catch (_) {
    return null;
  }
}

export async function fetchAnomalies() {
  try {
    const resp = await fetch('data/anomalies.json', { cache: 'no-cache' });
    if (!resp.ok) return null;
    return resp.json();
  } catch (_) {
    return null;
  }
}

const WATCHLIST_KEY = 'currency-monitor-watchlist';
export function loadWatchlist() {
  try {
    const raw = localStorage.getItem(WATCHLIST_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}
export function saveWatchlist(codes) {
  try { localStorage.setItem(WATCHLIST_KEY, JSON.stringify([...new Set(codes)])); } catch (_) {}
}

export const BASE_CURRENCIES = {
  USD: { code: 'USD', symbol: '$', name: 'US Dollar' },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro' },
  IDR: { code: 'IDR', symbol: 'Rp', name: 'Indonesian Rupiah' },
  JPY: { code: 'JPY', symbol: '¥', name: 'Japanese Yen' },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound' }
};

export const MODEL_ORDER = ['arima', 'garch', 'gjr_garch', 'ets', 'theta', 'kfas'];

/**
 * Combines 1 or more selected models (equal-weight blend) and computes exact
 * 30-day out-of-sample 1-day MAPE, 30-day MAPE, RMSE, and 30-day forward forecast.
 */
export function resolveActiveModelView(detail, activeModelIds) {
  if (!detail || !detail.models) return null;
  const availableIds = MODEL_ORDER.filter((id) => detail.models[id] && detail.models[id].available !== false);
  let ids = (activeModelIds || []).filter((id) => availableIds.includes(id));
  if (!ids.length) {
    const rec = detail.recommended_model;
    ids = availableIds.includes(rec) ? [rec] : [availableIds[0] || 'arima'];
  }

  const mods = ids.map((id) => detail.models[id]);
  const k = mods.length;
  const avgArr = (getter) => {
    const first = getter(mods[0]);
    if (!Array.isArray(first)) return [];
    return first.map((_, i) => mods.reduce((acc, m) => acc + Number(getter(m)[i] || 0), 0) / k);
  };

  const fc = {
    point: avgArr((m) => m.fc.point),
    lo80:  avgArr((m) => m.fc.lo80),
    hi80:  avgArr((m) => m.fc.hi80),
    lo95:  avgArr((m) => m.fc.lo95),
    hi95:  avgArr((m) => m.fc.hi95)
  };

  let mape1d = mods[0].mape_1d;
  let mape30d = mods[0].mape_30d;
  let rmse1d = mods[0].rmse_1d;

  if (k > 1 && Array.isArray(detail.oos_actual_30d) && detail.oos_actual_30d.length) {
    const act = detail.oos_actual_30d;
    const p1 = avgArr((m) => m.oos_pred_1d);
    const p30 = avgArr((m) => m.oos_pred_30d);
    let s1 = 0, s30 = 0, sq = 0;
    const n = Math.min(act.length, p1.length);
    for (let i = 0; i < n; i++) {
      const a = Number(act[i]);
      if (!a) continue;
      s1 += Math.abs((a - p1[i]) / a);
      s30 += Math.abs((a - p30[i]) / a);
      sq += Math.pow(a - p1[i], 2);
    }
    mape1d = Number(((s1 / Math.max(1, n)) * 100).toFixed(4));
    mape30d = Number(((s30 / Math.max(1, n)) * 100).toFixed(3));
    rmse1d = Number(Math.sqrt(sq / Math.max(1, n)).toFixed(detail.digits >= 4 ? 5 : 3));
  }

  const label = k === 1
    ? mods[0].label
    : `Combined (${mods.map((m) => m.short_name).join(' + ')})`;
  const shortLabel = k === 1
    ? mods[0].name
    : `Blend: ${mods.map((m) => m.short_name).join(' + ')}`;

  return {
    ids,
    isCombined: k > 1,
    isRecommended: k === 1 && ids[0] === detail.recommended_model,
    label,
    shortLabel,
    mape1d,
    mape30d,
    rmse1d,
    fc
  };
}

/**
 * Triangulates currency rates & forecast into a chosen base currency (USD, EUR, IDR, JPY, GBP).
 */
export function convertDetailToBase(detail, baseCode, baseDetail) {
  if (!detail || baseCode === 'USD' || !baseDetail) return { detail, scale: 1, baseCode: 'USD' };
  const bSpot = Number(baseDetail.spot) || 1;
  const isSelf = detail.code === baseCode;
  const divArr = (arr, refArr) => arr.map((v, i) => {
    if (isSelf) return 1;
    const denom = Number(refArr[i]) || bSpot;
    return v / denom;
  });

  const baseHist = baseDetail.series.actual;
  const baseFc = baseDetail.forecast.point;
  const spotCross = isSelf ? 1 : (detail.spot / bSpot);
  const digits = spotCross >= 1000 ? 2 : spotCross >= 10 ? 4 : spotCross >= 0.1 ? 5 : 6;

  // Build converted forecast for every model in detail.models
  const convModels = {};
  if (detail.models) {
    for (const [id, m] of Object.entries(detail.models)) {
      convModels[id] = {
        ...m,
        fc: {
          point: divArr(m.fc.point, baseFc),
          lo80:  divArr(m.fc.lo80, baseFc),
          hi80:  divArr(m.fc.hi80, baseFc),
          lo95:  divArr(m.fc.lo95, baseFc),
          hi95:  divArr(m.fc.hi95, baseFc)
        }
      };
    }
  }

  const invBand = (fcObj) => {
    if (!fcObj || !Array.isArray(fcObj.point)) return fcObj;
    const inv = (arr) => arr.map((v) => (Number(v) > 0 ? 1 / Number(v) : 0));
    return {
      ...fcObj,
      point: inv(fcObj.point),
      lo80: inv(fcObj.hi80),
      hi80: inv(fcObj.lo80),
      lo95: inv(fcObj.hi95),
      hi95: inv(fcObj.lo95)
    };
  };

  return {
    baseCode,
    scale: 1 / bSpot,
    detail: {
      ...detail,
      base: baseCode,
      digits,
      spot: spotCross,
      models: convModels,
      series: {
        ...detail.series,
        actual: divArr(detail.series.actual, baseHist),
        fitted: divArr(detail.series.fitted, baseHist)
      },
      forecast: {
        ...detail.forecast,
        point: divArr(detail.forecast.point, baseFc),
        lo80:  divArr(detail.forecast.lo80, baseFc),
        hi80:  divArr(detail.forecast.hi80, baseFc),
        lo95:  divArr(detail.forecast.lo95, baseFc),
        hi95:  divArr(detail.forecast.hi95, baseFc),
        rw_drift: divArr(detail.forecast.rw_drift, baseFc),
        conformal: detail.forecast.conformal ? {
          point: divArr(detail.forecast.conformal.point, baseFc),
          lo80:  divArr(detail.forecast.conformal.lo80, baseFc),
          hi80:  divArr(detail.forecast.conformal.hi80, baseFc),
          lo95:  divArr(detail.forecast.conformal.lo95, baseFc),
          hi95:  divArr(detail.forecast.conformal.hi95, baseFc)
        } : null
      }
    }
  };
}

/**
 * Inverts quote direction: "per 1 Base" (e.g., 1 USD = 16,800 IDR) -> "per 1 Foreign" (1 IDR = 0.0000595 USD).
 */
export function invertDetailQuote(detail) {
  if (!detail || !detail.spot) return detail;
  const invArr = (arr) => (Array.isArray(arr) ? arr.map((v) => (Number(v) > 0 ? 1 / Number(v) : 0)) : arr);
  const invFc = (f) => (!f ? f : ({
    ...f,
    point: invArr(f.point),
    lo80: invArr(f.hi80),
    hi80: invArr(f.lo80),
    lo95: invArr(f.hi95),
    hi95: invArr(f.lo95)
  }));
  const spotInv = 1 / Number(detail.spot);
  const dig = spotInv >= 1000 ? 2 : spotInv >= 10 ? 4 : spotInv >= 0.01 ? 5 : 6;
  const invModels = {};
  if (detail.models) {
    for (const [id, m] of Object.entries(detail.models)) {
      invModels[id] = { ...m, fc: invFc(m.fc) };
    }
  }
  return {
    ...detail,
    inverted: true,
    digits: dig,
    spot: spotInv,
    chg_1d_pct: detail.chg_1d_pct ? -detail.chg_1d_pct : 0,
    chg_30d_pct: detail.chg_30d_pct ? -detail.chg_30d_pct : 0,
    models: invModels,
    series: {
      ...detail.series,
      actual: invArr(detail.series.actual),
      fitted: invArr(detail.series.fitted)
    },
    forecast: {
      ...invFc(detail.forecast),
      dates: detail.forecast.dates,
      rw_drift: invArr(detail.forecast.rw_drift),
      vol_forecast_pct: detail.forecast.vol_forecast_pct,
      conformal: invFc(detail.forecast.conformal)
    }
  };
}

export function enrichCurrencies(currencies) {
  return currencies.map((c) => {
    const g = CURRENCY_GEO[c.code];
    return {
      ...c,
      city: g ? g[2] : '',
      country: g ? g[3] : c.name,
      region8: g ? g[4] : c.region
    };
  });
}

export function getGeoInfo(code) {
  const g = CURRENCY_GEO[code];
  if (!g) return null;
  return {
    lat: g[0],
    lon: g[1],
    city: g[2],
    country: g[3],
    region: g[4],
    coordStr: fmtCoord(g[0], g[1])
  };
}

/**
 * Checks whether the latest pipeline snapshot is stale (> 72h, accounting for weekends).
 */
export function checkDataFreshness(updatedAtUtc) {
  if (!updatedAtUtc) return { isStale: false, ageHours: 0, text: '' };
  const parsed = Date.parse(updatedAtUtc);
  if (Number.isNaN(parsed)) return { isStale: false, ageHours: 0, text: '' };
  const ageHours = (Date.now() - parsed) / 36e5;
  if (ageHours > 72) {
    const days = Math.floor(ageHours / 24);
    return {
      isStale: true,
      ageHours,
      text: `Data snapshot is ${days} days old (last updated ${updatedAtUtc.slice(0, 10)}). The automated pipeline refreshes daily at 02:00 UTC.`
    };
  }
  return { isStale: false, ageHours, text: '' };
}

/* ---------- Formatters & Status Encodings (Never Color-Only!) ---------- */
export function fmtNum(val, digits = 4) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return Number(val).toLocaleString('en-US', {
    minimumFractionDigits: Math.min(digits, 4),
    maximumFractionDigits: digits
  });
}

export function fmtPct(val, showSign = true) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const n = Number(val);
  return `${showSign && n > 0 ? '+' : ''}${n.toFixed(2)}%`;
}

export function fmtShortDate(iso) {
  if (!iso || iso.length < 10) return iso || '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[parseInt(iso.slice(5, 7), 10) - 1] || iso.slice(5, 7)} ${iso.slice(8, 10)}`;
}

export function fmtCoord(lat, lon) {
  return `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`;
}

export function spcBucket(c) {
  if (!c) return 'none';
  if (c.regime === 'pegged' || c.spc_status === 'Pegged') return 'pegged';
  if (c.spc_status === 'Action (±3σ)') return 'red';
  if (c.spc_status === 'Warning (±2σ)' || c.spc_status === 'Watch (5d)') return 'orange';
  return 'safe';
}

export function statusMeta(status, regime) {
  if (regime === 'pegged' || status === 'Pegged') {
    return { key: 'fixed', glyph: '■', label: 'Fixed Rate', short: 'Fixed', badgeClass: 'status-badge--fixed', dotClass: 'chip__dot--fixed' };
  }
  if (status === 'Action (±3σ)') {
    return { key: 'crit', glyph: '▲', label: 'Critical (±3σ)', short: 'Critical', badgeClass: 'status-badge--crit', dotClass: 'chip__dot--crit' };
  }
  if (status === 'Warning (±2σ)') {
    return { key: 'warn', glyph: '◆', label: 'Warning (±2σ)', short: 'Warning', badgeClass: 'status-badge--warn', dotClass: 'chip__dot--warn' };
  }
  if (status === 'Watch (5d)') {
    return { key: 'warn', glyph: '◇', label: '5-Day Watch', short: 'Watch', badgeClass: 'status-badge--warn', dotClass: 'chip__dot--warn' };
  }
  return { key: 'safe', glyph: '●', label: 'Safe Zone', short: 'Safe', badgeClass: 'status-badge--safe', dotClass: 'chip__dot--safe' };
}

export function severityRank(c) {
  if (c.spc_status === 'Action (±3σ)') return 4;
  if (c.spc_status === 'Warning (±2σ)') return 3;
  if (c.spc_status === 'Watch (5d)') return 2;
  if (c.regime === 'active') return 1;
  return 0;
}

export function plainStatusSentence(c) {
  if (!c) return '';
  if (c.regime === 'pegged') return 'Fixed / pegged rate against the US Dollar with negligible daily movement.';
  if (c.spc_status === 'Action (±3σ)') return `Extreme shock today (${c.latest_z >= 0 ? '+' : ''}${Number(c.latest_z).toFixed(2)}σ) — well beyond normal volatility.`;
  if (c.spc_status === 'Warning (±2σ)') return `Early warning alert (${c.latest_z >= 0 ? '+' : ''}${Number(c.latest_z).toFixed(2)}σ) — unusual daily surprise detected.`;
  if (c.spc_status === 'Watch (5d)') return `Calm today, with ${c.ooc_last_5d} unusual shock(s) recorded in the past 5 trading days.`;
  const d = c.fc_30d_delta_pct || 0;
  const outlook = d > 0.25
    ? `projected to weaken ${d.toFixed(2)}% over 30 days`
    : d < -0.25
      ? `projected to strengthen ${Math.abs(d).toFixed(2)}% over 30 days`
      : 'expected to stay steady over 30 days';
  return `Stable inside safe bounds today; ${outlook}.`;
}

/* ---------- Plain-English Editorial Narratives ---------- */
export function buildNarratives(d, geo, activeView = null, baseCurrency = 'USD') {
  const country = geo ? geo.country : d.name;
  const baseInfo = BASE_CURRENCIES[baseCurrency] || BASE_CURRENCIES.USD;
  const fcUse = activeView ? activeView.fc : d.forecast;
  const modelLabel = activeView ? activeView.label : d.model.label;
  const fcEnd = fcUse.point[fcUse.point.length - 1];
  const fcLo95 = fcUse.lo95[fcUse.lo95.length - 1];
  const fcHi95 = fcUse.hi95[fcUse.hi95.length - 1];
  const fcDelta = ((fcEnd - d.spot) / d.spot) * 100;
  const fcDateEnd = d.forecast.dates[d.forecast.dates.length - 1];
  const events = d.spc.events || [];
  const zNow = d.spc.latest_z;

  let execStory = '';
  if (d.regime === 'pegged') {
    execStory = `${country}'s currency (${d.name}) maintains a fixed or tightly pegged rate near ${fmtNum(d.spot, d.digits)} per ${baseInfo.name}. Because daily swings against the US Dollar are essentially zero, shock alerts are paused to prevent meaningless alarms.`;
  } else {
    const dirPhrase = fcDelta > 0.25
      ? `weaken gradually by ${fcDelta.toFixed(2)}%`
      : fcDelta < -0.25
        ? `strengthen gradually by ${Math.abs(fcDelta).toFixed(2)}%`
        : `stay largely steady (${fmtPct(fcDelta)})`;
    const stabilityPhrase = Math.abs(zNow) > 3
      ? `Today's rate jumped sharply (${zNow >= 0 ? '+' : ''}${zNow.toFixed(2)}σ), crossing the ±3σ critical line — signaling an extraordinary external shock.`
      : Math.abs(zNow) > 2
        ? `Today triggered a ±2σ early warning (${zNow >= 0 ? '+' : ''}${zNow.toFixed(2)}σ), signaling stronger-than-usual movement worth watching.`
        : `Today's movement sits comfortably inside the safe zone (${zNow >= 0 ? '+' : ''}${zNow.toFixed(2)}σ), with ${events.length} unusual shock(s) recorded across the past 2 years.`;
    execStory = `Using ${modelLabel}, over the next 30 trading days (through ${fcDateEnd}) the ${d.name} is projected to ${dirPhrase} toward ${fmtNum(fcEnd, d.digits)} per ${baseInfo.name}, with a 95% plausible corridor between ${fmtNum(fcLo95, d.digits)} and ${fmtNum(fcHi95, d.digits)}. ${stabilityPhrase}`;
  }

  const hasDrift = modelLabel.includes('Drift');
  const isGarch = Boolean(d.model.garch_used);
  const explainFc = d.regime === 'pegged'
    ? `Because this currency is pegged to the US Dollar, its USD-quoted uncertainty bands stay flat (cross-rate views reflect ${baseInfo.code}/USD movement).`
    : `The dashed ochre curve shows today's ${modelLabel} projection${hasDrift ? ', incorporating a steady daily drift' : ''}. ${
      isGarch
        ? `Because 2-year data revealed volatility clustering or heavy tails, volatility-aware bands adapt using Student-t GARCH/GJR-GARCH variance (df = ${d.model.garch?.df_student ?? '—'}).`
        : 'The shaded 80% and 95% ribbons widen naturally as uncertainty accumulates across longer horizons.'
    } Use Model Studio above to compare or combine models, or toggle "Baseline" to overlay a Random Walk.`;

  const aewmaTxt = d.spc.aewma_alert
    ? ` Capizzi–Masarotto AEWMA is actively flagging a regime shift (At = ${d.spc.aewma_latest >= 0 ? '+' : ''}${d.spc.aewma_latest} vs ±${d.spc.aewma_ucl}, adaptive weight wt = ${d.spc.aewma_weight}).`
    : ` Capizzi–Masarotto AEWMA sits inside normal bounds (At = ${d.spc.aewma_latest >= 0 ? '+' : ''}${d.spc.aewma_latest} vs ±${d.spc.aewma_ucl}, wt = ${d.spc.aewma_weight}).`;

  const explainSpc = d.regime === 'pegged'
    ? 'No residual surprises are charted because this currency does not float freely against the US Dollar.'
    : `${isGarch ? 'Residuals are dynamically standardized by daily GARCH(1,1)-t volatility (εt / σ̂t) so alarms reflect true surprises relative to current market conditions.' : 'Each point plots the pure daily surprise left after removing predictable momentum.'} Across the 2-year window, ${events.length} recent ${events.length === 1 ? 'day' : 'days'} breached ±2σ (${d.spc.ooc_3s_count} total ±3σ shocks).${aewmaTxt} Switch between "I-Chart (σ)", "EWMA", "AEWMA", and "Volatility (%)" above.`;

  const lm = d.model.long_memory || {};
  const lmText = lm.sig_vol
    ? ` Long-memory screening detected significant volatility persistence (GPH d = ${lm.d_vol} on |returns|), which GARCH(1,1)-t / GJR-GARCH captures dynamically.`
    : ` Long-memory screening found no persistent return memory (GPH d = ${lm.d_ret ?? '—'} on returns, ${lm.d_vol ?? '—'} on |returns|).`;

  const explainDiag = d.regime === 'pegged'
    ? 'Quality checks are bypassed because this currency operates under a fixed/pegged exchange-rate regime.'
    : `<strong>Model Health Verdict (${d.diagnostics.pass_count}/3 checks passed):</strong> ` +
      (isGarch
        ? `Upgraded to <strong>ARIMA–GARCH(1,1) Student-t</strong> (ARCH-LM p improved from ${d.diagnostics.arch_p_before ?? '—'} → ${d.diagnostics.arch_p ?? '—'}). `
        : '') +
      (d.diagnostics.white_noise_pass
        ? `Residuals behave like clean white noise (Box–Ljung p = ${d.diagnostics.box_ljung_p} ≥ 0.05), confirming control-chart limits are statistically reliable.`
        : `Box–Ljung notes minor residual correlation (p = ${d.diagnostics.box_ljung_p} < 0.05), so signals should be read with extra care.`) +
      lmText;

  const bt = d.backtest;
  const selMape1d = activeView ? activeView.mape1d : (bt.selected_mape ?? bt.arima_mape);
  const selMape30d = activeView ? activeView.mape30d : (bt.mape_30d_sel ?? bt.mape_30d_arima);
  const dmVerdict = bt.baseline_verdict || (bt.dm_beats_baseline ? 'Beats Baseline (DM p < 0.05)' : 'Equivalent to Baseline');
  const explainBt = d.regime === 'pegged'
    ? 'Historical prediction error is effectively zero under a fixed-rate regime.'
    : `<strong>${bt.cv_mode || '60-Origin Rolling CV'} &amp; Diebold–Mariano Gate:</strong> Evaluated strictly out-of-sample across horizons 1/5/10/20/30d, <strong>${modelLabel}</strong> achieved <strong>${selMape1d}%</strong> 1d MAPE, <strong>${selMape30d ?? '—'}%</strong> 30d MAPE, and <strong>MASE ${bt.selected_mase ?? '—'}</strong>. Verdict vs Random Walk &amp; Drift: <strong>${dmVerdict}</strong> (DM p vs Naive = ${bt.dm_h1_naive_p ?? '—'}, vs Drift = ${bt.dm_h1_drift_p ?? '—'}).`;

  return { execStory, explainFc, explainSpc, explainDiag, explainBt };
}

export function describeDriver(term, est, pVal) {
  const sig = pVal < 0.05;
  if (term === 'garch_alpha1') {
    return {
      label: 'Volatility Shock Reaction (GARCH α₁)',
      meaning: 'Measures how strongly today\'s unexpected currency surprise spikes tomorrow\'s market volatility.'
    };
  }
  if (term === 'garch_beta1') {
    return {
      label: 'Volatility Persistence (GARCH β₁)',
      meaning: 'Measures how long turbulent currency regimes linger before calming back toward baseline.'
    };
  }
  if (term === 'gjr_gamma1') {
    return {
      label: 'Asymmetric Leverage (GJR γ₁)',
      meaning: est > 0
        ? 'Positive leverage: sharp currency depreciation shocks amplify volatility more strongly than equivalent appreciation moves.'
        : 'Symmetric or negative asymmetry: strengthening and weakening shocks impact volatility similarly.'
    };
  }
  if (term === 'student_df') {
    return {
      label: 'Heavy-Tail Shape (Student-t df ν)',
      meaning: est < 10
        ? 'Low degrees of freedom confirm fat tails — extreme currency moves happen more often than a bell curve predicts.'
        : 'Moderate tail thickness — shocks are reasonably close to a normal distribution.'
    };
  }
  if (term === 'drift') {
    return {
      label: 'Daily Base Trend (Drift)',
      meaning: sig
        ? `Consistent directional drift: currency tends to ${est > 0 ? 'weaken' : 'strengthen'} by ~${Math.abs(est).toFixed(4)} per trading day.`
        : 'Mild background drift; statistically small.'
    };
  }
  const mAr = /^ar(\d+)$/i.exec(term);
  if (mAr) {
    return {
      label: `Lag-${mAr[1]} Momentum (AR-${mAr[1]})`,
      meaning: est > 0
        ? `Rate changes from ${mAr[1]} day(s) earlier tend to carry forward in the same direction.`
        : `Rate changes from ${mAr[1]} day(s) earlier tend to partially mean-revert today.`
    };
  }
  const mMa = /^ma(\d+)$/i.exec(term);
  if (mMa) {
    return {
      label: `Lag-${mMa[1]} Shock Adjustment (MA-${mMa[1]})`,
      meaning: est < 0
        ? `Market tends to cool down and correct unexpected jumps from ${mMa[1]} day(s) ago.`
        : `Lingering surprise from ${mMa[1]} day(s) ago still ripples into today's move.`
    };
  }
  return { label: term, meaning: 'Baseline level constant for the stationary series.' };
}
