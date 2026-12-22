/**
 * World Currency Monitor — Pin-Free 3D WebGL Cartographic Globe
 * - Zero floating dots or spikes: clean sculptural 3D globe with real country polygons
 * - Instant O(1) country-under-cursor detection via offscreen 512x256 RGB ID-picking buffer
 * - Hovering any country highlights its polygon and opens a frosted-glass live condition card
 * - Clicking any country selects its currency, highlights its territory in luminous gold,
 *   rotates smoothly to face it, and arcs a delicate great-circle link from the US (USD base)
 * - Exports complete 8-region geographic registry (window.CURRENCY_GEO) for search & filtering
 */
(function () {
  const USD_ORIGIN = { lat: 39.8, lon: -98.5, city: 'New York', country: 'United States' };

  // ISO 3166-1 numeric ID (world-atlas countries-110m.json) -> ISO-4217 currency code
  const NUM_TO_CURR = {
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
  const CURRENCY_GEO = {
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

  window.CURRENCY_GEO = CURRENCY_GEO;

  function latLonToVec3(lat, lon, r) {
    const phi = (90 - lat) * (Math.PI / 180);
    const theta = (lon + 180) * (Math.PI / 180);
    return new THREE.Vector3(
      -r * Math.sin(phi) * Math.cos(theta),
       r * Math.cos(phi),
       r * Math.sin(phi) * Math.sin(theta)
    );
  }

  function targetAnglesFor(lat, lon) {
    return {
      rx: Math.max(-1.08, Math.min(1.08, (lat * Math.PI) / 180)),
      ry: -((lon + 90) * Math.PI) / 180
    };
  }

  function shortestAngleDelta(current, target) {
    const twoPi = Math.PI * 2;
    let d = (target - current) % twoPi;
    if (d > Math.PI) d -= twoPi;
    if (d < -Math.PI) d += twoPi;
    return d;
  }

  function fmtCoord(lat, lon) {
    return `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`;
  }

  function spcBucket(c) {
    if (!c) return 'none';
    if (c.regime === 'pegged') return 'pegged';
    if (c.spc_status === 'Action (±3σ)') return 'red';
    if (c.spc_status === 'Warning (±2σ)' || c.spc_status === 'Watch (5d)') return 'orange';
    return 'safe';
  }

  function plainStatusSentence(c) {
    if (!c) return '';
    if (c.regime === 'pegged') return 'Fixed / pegged rate against the US Dollar (minimal daily movement).';
    if (c.spc_status === 'Action (±3σ)') return `Extreme shock today (${c.latest_z >= 0 ? '+' : ''}${Number(c.latest_z).toFixed(2)}σ) — well beyond normal volatility.`;
    if (c.spc_status === 'Warning (±2σ)') return `Early warning alert (${c.latest_z >= 0 ? '+' : ''}${Number(c.latest_z).toFixed(2)}σ) — unusual daily jump detected.`;
    if (c.spc_status === 'Watch (5d)') return `Calm today, with ${c.ooc_last_5d} unusual shock(s) recorded in the past 5 trading days.`;
    const d = c.fc_30d_delta_pct || 0;
    const outlook = d > 0.25 ? `projected to weaken ${d.toFixed(2)}% over 30 days` : d < -0.25 ? `projected to strengthen ${Math.abs(d).toFixed(2)}% over 30 days` : 'expected to stay steady over 30 days';
    return `Stable inside safe bounds today; ${outlook}.`;
  }

  function createCurrencyGlobe(containerId, options = {}) {
    const container = document.getElementById(containerId);
    if (!container || typeof THREE === 'undefined') return null;

    const R = 1.0;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const state = {
      dark: document.documentElement.classList.contains('dark'),
      autoSpin: !prefersReducedMotion,
      layerMode: 'spc',      // 'spc' | 'forecast'
      spcFilter: 'all',      // 'all' | 'safe' | 'orange' | 'red' | 'pegged'
      dragging: false,
      pointerMoved: false,
      lastX: 0,
      lastY: 0,
      velX: 0,
      velY: 0,
      flying: false,
      targetRx: 0,
      targetRy: 0,
      currencies: [],
      currMap: new Map(),
      selectedCode: 'IDR',
      hoveredCode: null,
      worldFeatures: null,
      idToCode: [],          // 1-indexed array mapping pick-buffer ID -> currency code
      pickPixels: null,      // Uint8ClampedArray (512 x 256 x 4) for O(1) polygon hover!
      arcDot: null,
      arcCurve: null,
      arcT: 0
    };

    const scene = new THREE.Scene();
    const width = container.clientWidth || 540;
    const height = container.clientHeight || 420;
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 50);
    camera.position.set(0, 0, 3.60);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputEncoding = THREE.sRGBEncoding;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.cursor = 'grab';

    // Frosted Glass Country Inspection Hover Card
    const hoverCard = document.createElement('div');
    hoverCard.className = 'pointer-events-none hidden absolute z-30 w-64 rounded-2xl p-3.5 border shadow-2xl backdrop-blur-xl transition-opacity duration-150';
    container.appendChild(hoverCard);

    // Clean balanced studio light
    scene.add(new THREE.AmbientLight(0xffffff, 0.94));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.34);
    keyLight.position.set(3.5, 2.8, 5.2);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x55baa9, 0.25);
    rimLight.position.set(-4.5, -2.5, -2.5);
    scene.add(rimLight);

    const globeGroup = new THREE.Group();
    globeGroup.rotation.order = 'XYZ';
    scene.add(globeGroup);

    // Visible High-DPI Choropleth Texture (2048x1024)
    const texCanvas = document.createElement('canvas');
    texCanvas.width = 2048;
    texCanvas.height = 1024;
    const texCtx = texCanvas.getContext('2d');
    const globeTexture = new THREE.CanvasTexture(texCanvas);
    globeTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    globeTexture.encoding = THREE.sRGBEncoding;

    // Offscreen ID-Picking Buffer (512x256, anti-aliasing avoided via exact integer fills)
    const PICK_W = 512, PICK_H = 256;
    const pickCanvas = document.createElement('canvas');
    pickCanvas.width = PICK_W;
    pickCanvas.height = PICK_H;
    const pickCtx = pickCanvas.getContext('2d', { willReadFrequently: true });

    const sphereMat = new THREE.MeshPhongMaterial({
      map: globeTexture,
      shininess: 14,
      specular: new THREE.Color(0x203f3a)
    });
    const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(R, 72, 54), sphereMat);
    globeGroup.add(earthMesh);

    // Crisp Atmospheric Rim Glow
    const atmoMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color(0x55baa9) },
        uIntensity: { value: 0.65 }
      },
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uIntensity;
        varying vec3 vNormal;
        void main() {
          float rim = pow(0.71 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.3);
          gl_FragColor = vec4(uColor, clamp(rim * uIntensity, 0.0, 0.72));
        }
      `
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.055, 64, 48), atmoMat));

    // Crisp Subtle Silhouette Edge Ring
    const edgeRingMat = new THREE.MeshBasicMaterial({
      color: 0x55baa9, transparent: true, opacity: 0.32, side: THREE.DoubleSide
    });
    scene.add(new THREE.Mesh(new THREE.RingGeometry(R * 1.006, R * 1.013, 128), edgeRingMat));

    // Delicate USD -> Selected Country Great-Circle Arc Group (NO dots/pins!)
    const arcGroup = new THREE.Group();
    globeGroup.add(arcGroup);

    function traceGeometry(ctx, geom, w, h) {
      const drawRing = (ring) => {
        if (!ring || ring.length < 2) return;
        ctx.beginPath();
        let prevLon = null;
        for (let i = 0; i < ring.length; i++) {
          const [lon, lat] = ring[i];
          const x = ((lon + 180) / 360) * w;
          const y = ((90 - lat) / 180) * h;
          if (i === 0 || (prevLon !== null && Math.abs(lon - prevLon) > 180)) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
          prevLon = lon;
        }
        ctx.closePath();
        ctx.fill();
      };
      if (geom.type === 'Polygon') {
        for (const ring of geom.coordinates) drawRing(ring);
      } else if (geom.type === 'MultiPolygon') {
        for (const poly of geom.coordinates) {
          for (const ring of poly) drawRing(ring);
        }
      }
    }

    /* ---------- Build Offscreen Country Hit-Detection Buffer ---------- */
    function buildPickBuffer() {
      if (!state.worldFeatures) return;
      pickCtx.fillStyle = '#000000';
      pickCtx.fillRect(0, 0, PICK_W, PICK_H);

      const codeToId = new Map();
      state.idToCode = [null]; // index 0 = ocean

      for (const feat of state.worldFeatures) {
        if (!feat.geometry) continue;
        const idStr = String(feat.id || '').padStart(3, '0');
        const code = NUM_TO_CURR[idStr];
        if (!code || code === 'USD') continue;
        if (!codeToId.has(code)) {
          codeToId.set(code, state.idToCode.length);
          state.idToCode.push(code);
        }
        const idx = codeToId.get(code);
        const r = idx & 255;
        const g = (idx >> 8) & 255;
        pickCtx.fillStyle = `rgb(${r},${g},0)`;
        traceGeometry(pickCtx, feat.geometry, PICK_W, PICK_H);
      }
      state.pickPixels = pickCtx.getImageData(0, 0, PICK_W, PICK_H).data;
    }

    function lookupCodeAtUV(u, v) {
      if (!state.pickPixels) return null;
      const px = Math.max(0, Math.min(PICK_W - 1, Math.floor(u * PICK_W)));
      const py = Math.max(0, Math.min(PICK_H - 1, Math.floor((1 - v) * PICK_H)));
      const off = (py * PICK_W + px) * 4;
      const r = state.pickPixels[off];
      const g = state.pickPixels[off + 1];
      const b = state.pickPixels[off + 2];
      // Guard against edge anti-aliasing artifacts (b is always 0 on pure fills)
      if (b > 2) return null;
      const idx = r + (g << 8);
      if (idx > 0 && idx < state.idToCode.length) return state.idToCode[idx];
      return null;
    }

    /* ---------- Country Polygon Style (Selected Gold, Hovered Luminous, SPC/Forecast Fill) ---------- */
    function getCountryStyle(code, isSelected, isHovered) {
      const dark = state.dark;
      const c = code ? state.currMap.get(code) : null;

      if (code === 'USD') {
        return { fill: dark ? '#204556' : '#8EB1BE', stroke: dark ? '#7DD3C8' : '#14534B', lw: 1.3 };
      }
      if (!c) {
        return { fill: dark ? '#162826' : '#CBD5D1', stroke: dark ? 'rgba(85,186,169,0.22)' : 'rgba(20,83,75,0.22)', lw: 0.8 };
      }

      if (isSelected) {
        return {
          fill: dark ? '#E6AA5F' : '#C2742A',
          stroke: dark ? '#F5F6F2' : '#0A1614',
          lw: 3.4
        };
      }

      if (isHovered) {
        return {
          fill: dark ? '#7CE0CE' : '#55BAA9',
          stroke: dark ? '#FFFFFF' : '#0A1614',
          lw: 2.8
        };
      }

      const bucket = spcBucket(c);
      if (state.spcFilter !== 'all' && bucket !== state.spcFilter) {
        return {
          fill: dark ? '#132422' : '#DCE4E1',
          stroke: dark ? 'rgba(85,186,169,0.14)' : 'rgba(20,83,75,0.14)',
          lw: 0.7
        };
      }

      if (state.layerMode === 'forecast') {
        if (c.regime === 'pegged') return { fill: dark ? '#475569' : '#94A3B8', stroke: dark ? '#CBD5E1' : '#334155', lw: 1.0 };
        const d = c.fc_30d_delta_pct || 0;
        if (d >= 1.5) return { fill: dark ? '#DC2626' : '#C0392B', stroke: dark ? '#FCA5A5' : '#7F1D1D', lw: 1.2 };
        if (d >= 0.3) return { fill: dark ? '#D97706' : '#C2742A', stroke: dark ? '#FDE68A' : '#78350F', lw: 1.1 };
        if (d <= -0.3) return { fill: dark ? '#10B981' : '#14534B', stroke: dark ? '#A7F3D0' : '#0A1614', lw: 1.1 };
        return { fill: dark ? '#2A7A6E' : '#5EA89C', stroke: dark ? '#86EFDF' : '#14534B', lw: 1.0 };
      }

      // Default Layer: SPC Stability Status (Green Safe / Orange Warning / Red Action / Slate Fixed)
      if (bucket === 'red') return { fill: dark ? '#E5484D' : '#C83232', stroke: dark ? '#FECACA' : '#7F1D1D', lw: 1.5 };
      if (bucket === 'orange') return { fill: dark ? '#E69A28' : '#D97706', stroke: dark ? '#FDE68A' : '#78350F', lw: 1.3 };
      if (bucket === 'pegged') return { fill: dark ? '#4B606E' : '#94A3B8', stroke: dark ? '#CBD5E1' : '#334155', lw: 1.0 };
      return { fill: dark ? '#1D7466' : '#2C7F72', stroke: dark ? '#7CE0CE' : '#0F3D36', lw: 1.05 };
    }

    /* ---------- Render High-Contrast 2048x1024 Globe Texture ---------- */
    function drawWorldTexture() {
      const w = texCanvas.width, h = texCanvas.height;
      const dark = state.dark;

      const grad = texCtx.createLinearGradient(0, 0, 0, h);
      if (dark) {
        grad.addColorStop(0, '#0C1E2B');
        grad.addColorStop(0.5, '#081520');
        grad.addColorStop(1, '#0C1E2B');
      } else {
        grad.addColorStop(0, '#D7E5E4');
        grad.addColorStop(0.5, '#E7F0EE');
        grad.addColorStop(1, '#D7E5E4');
      }
      texCtx.fillStyle = grad;
      texCtx.fillRect(0, 0, w, h);

      // Clean architectural meridian grid
      texCtx.strokeStyle = dark ? 'rgba(85, 186, 169, 0.12)' : 'rgba(20, 83, 75, 0.10)';
      texCtx.lineWidth = 1;
      for (let lon = -180; lon <= 180; lon += 15) {
        const x = ((lon + 180) / 360) * w;
        texCtx.beginPath(); texCtx.moveTo(x, 0); texCtx.lineTo(x, h); texCtx.stroke();
      }
      for (let lat = -75; lat <= 75; lat += 15) {
        const y = ((90 - lat) / 180) * h;
        texCtx.beginPath(); texCtx.moveTo(0, y); texCtx.lineTo(w, y); texCtx.stroke();
      }

      if (state.worldFeatures) {
        const paintPoly = (geom, style) => {
          texCtx.fillStyle = style.fill;
          texCtx.strokeStyle = style.stroke;
          texCtx.lineWidth = style.lw;
          texCtx.lineJoin = 'round';
          const drawRing = (ring) => {
            if (!ring || ring.length < 2) return;
            texCtx.beginPath();
            let prevLon = null;
            for (let i = 0; i < ring.length; i++) {
              const [lon, lat] = ring[i];
              const x = ((lon + 180) / 360) * w;
              const y = ((90 - lat) / 180) * h;
              if (i === 0 || (prevLon !== null && Math.abs(lon - prevLon) > 180)) texCtx.moveTo(x, y);
              else texCtx.lineTo(x, y);
              prevLon = lon;
            }
            texCtx.closePath();
            texCtx.fill();
            texCtx.stroke();
          };
          if (geom.type === 'Polygon') {
            for (const r of geom.coordinates) drawRing(r);
          } else if (geom.type === 'MultiPolygon') {
            for (const poly of geom.coordinates) for (const r of poly) drawRing(r);
          }
        };

        const hoveredQueue = [];
        const selectedQueue = [];

        for (const feat of state.worldFeatures) {
          if (!feat.geometry) continue;
          const idStr = String(feat.id || '').padStart(3, '0');
          const code = NUM_TO_CURR[idStr] || null;
          if (code && code === state.selectedCode) {
            selectedQueue.push({ feat, code });
          } else if (code && code === state.hoveredCode) {
            hoveredQueue.push({ feat, code });
          } else {
            paintPoly(feat.geometry, getCountryStyle(code, false, false));
          }
        }
        for (const it of hoveredQueue) paintPoly(it.feat.geometry, getCountryStyle(it.code, false, true));
        for (const it of selectedQueue) paintPoly(it.feat.geometry, getCountryStyle(it.code, true, false));
      }

      atmoMat.uniforms.uColor.value.setHex(dark ? 0x55baa9 : 0x14534b);
      atmoMat.uniforms.uIntensity.value = dark ? 0.68 : 0.34;
      edgeRingMat.color.setHex(dark ? 0x55baa9 : 0x14534b);
      edgeRingMat.opacity = dark ? 0.38 : 0.25;
      sphereMat.specular.setHex(dark ? 0x1d3f4d : 0xd5e4e2);
      globeTexture.needsUpdate = true;
    }

    /* ---------- Subtle Great-Circle Connection Arc (USD -> Selected Country, Zero Dots!) ---------- */
    function buildArc(code) {
      while (arcGroup.children.length) {
        const ch = arcGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
      state.arcDot = null;
      state.arcCurve = null;

      const g = CURRENCY_GEO[code];
      if (!g) return;
      const [lat, lon] = g;
      const pStart = latLonToVec3(USD_ORIGIN.lat, USD_ORIGIN.lon, R + 0.008);
      const pEnd = latLonToVec3(lat, lon, R + 0.008);
      const dist = pStart.distanceTo(pEnd);
      if (dist < 0.06) return;

      const mid = pStart.clone().add(pEnd).multiplyScalar(0.5);
      const arcAlt = R + 0.14 + Math.min(0.40, dist * 0.22);
      mid.normalize().multiplyScalar(arcAlt);
      const c1 = pStart.clone().lerp(mid, 0.65).normalize().multiplyScalar(R + (arcAlt - R) * 0.88);
      const c2 = pEnd.clone().lerp(mid, 0.65).normalize().multiplyScalar(R + (arcAlt - R) * 0.88);
      const curve = new THREE.CubicBezierCurve3(pStart, c1, c2, pEnd);

      const colHex = state.dark ? 0xe6aa5f : 0xa85c19;
      arcGroup.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(64)),
        new THREE.LineBasicMaterial({ color: colHex, transparent: true, opacity: 0.78 })
      ));

      // Tiny traveling pulse along arc (no cluttering surface pins)
      const pulse = new THREE.Mesh(
        new THREE.SphereGeometry(0.015, 10, 10),
        new THREE.MeshBasicMaterial({ color: state.dark ? 0xf5f6f2 : 0x14534b })
      );
      arcGroup.add(pulse);
      state.arcCurve = curve;
      state.arcDot = pulse;
      state.arcT = 0;
    }

    /* ---------- Surface Raycast: Hover Highlight & Frosted Glass Condition Card ---------- */
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    function raycastCountry(e) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(earthMesh, false);
      if (!hits.length || !hits[0].uv) return { code: null, x: e.clientX - rect.left, y: e.clientY - rect.top };
      const code = lookupCodeAtUV(hits[0].uv.x, hits[0].uv.y);
      return { code, x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function showHoverCard(code, x, y) {
      const c = state.currMap.get(code);
      const g = CURRENCY_GEO[code];
      if (!c || !g) {
        hoverCard.classList.add('hidden');
        return;
      }
      const dark = state.dark;
      const bucket = spcBucket(c);
      const badgeMap = {
        red:    { lbl: 'Critical Alert (±3σ)', bg: 'rgba(220,38,38,0.16)', col: dark ? '#FCA5A5' : '#B91C1C' },
        orange: { lbl: c.spc_status === 'Warning (±2σ)' ? 'Early Warning (±2σ)' : '5-Day Watch', bg: 'rgba(217,119,6,0.18)', col: dark ? '#FDE68A' : '#B45309' },
        pegged: { lbl: 'Fixed / Pegged', bg: 'rgba(100,116,139,0.20)', col: dark ? '#CBD5E1' : '#334155' },
        safe:   { lbl: 'Safe Zone', bg: 'rgba(16,185,129,0.18)', col: dark ? '#6EE7B7' : '#0F766E' }
      };
      const bm = badgeMap[bucket];

      hoverCard.style.background = dark ? 'rgba(10, 22, 20, 0.88)' : 'rgba(255, 255, 255, 0.90)';
      hoverCard.style.borderColor = dark ? 'rgba(85, 186, 169, 0.35)' : 'rgba(20, 83, 75, 0.22)';
      hoverCard.style.color = dark ? '#F5F6F2' : '#0A1614';

      const cardW = 264;
      const leftPos = x + 18 + cardW > container.clientWidth ? Math.max(10, x - cardW - 14) : x + 18;
      const topPos = Math.max(10, Math.min(container.clientHeight - 155, y - 34));
      hoverCard.style.left = `${leftPos}px`;
      hoverCard.style.top = `${topPos}px`;

      const fcSign = c.fc_30d_delta_pct > 0 ? '+' : '';
      hoverCard.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
          <span style="font-weight:800;font-size:13px;font-family:'Bricolage Grotesque',sans-serif;">${g[3]}</span>
          <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:99px;background:${bm.bg};color:${bm.col};">${bm.lbl}</span>
        </div>
        <div style="font-size:11px;opacity:0.72;margin-bottom:8px;">${c.name} (${c.code}) · ${g[4]}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:6px 8px;border-radius:10px;background:${dark ? 'rgba(255,255,255,0.05)' : 'rgba(20,83,75,0.06)'};margin-bottom:8px;font-family:'JetBrains Mono',monospace;font-size:11px;">
          <div><div style="font-size:9px;opacity:0.6;">RATE / 1 USD</div><div style="font-weight:700;">${Number(c.spot).toLocaleString('en-US', { maximumFractionDigits: c.digits })}</div></div>
          <div><div style="font-size:9px;opacity:0.6;">30-DAY OUTLOOK</div><div style="font-weight:700;">${fcSign}${Number(c.fc_30d_delta_pct).toFixed(2)}%</div></div>
        </div>
        <div style="font-size:11px;line-height:1.45;opacity:0.86;">${plainStatusSentence(c)}</div>
        <div style="font-size:10px;margin-top:6px;font-family:'JetBrains Mono',monospace;color:${dark ? '#55BAA9' : '#14534B'};font-weight:600;">Click country to open full charts →</div>
      `;
      hoverCard.classList.remove('hidden');
    }

    renderer.domElement.addEventListener('pointerdown', (e) => {
      state.dragging = true;
      state.pointerMoved = false;
      state.flying = false;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      state.velX = 0;
      state.velY = 0;
      renderer.domElement.style.cursor = 'grabbing';
      renderer.domElement.setPointerCapture(e.pointerId);
    });

    renderer.domElement.addEventListener('pointermove', (e) => {
      if (state.dragging) {
        const dx = e.clientX - state.lastX;
        const dy = e.clientY - state.lastY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) state.pointerMoved = true;
        state.lastX = e.clientX;
        state.lastY = e.clientY;
        state.velY = dx * 0.0052;
        state.velX = dy * 0.0052;
        globeGroup.rotation.y += state.velY;
        globeGroup.rotation.x = Math.max(-1.12, Math.min(1.12, globeGroup.rotation.x + state.velX));
        hoverCard.classList.add('hidden');
        return;
      }

      const { code, x, y } = raycastCountry(e);
      if (code !== state.hoveredCode) {
        state.hoveredCode = code;
        drawWorldTexture();
      }
      if (code && state.currMap.has(code)) {
        renderer.domElement.style.cursor = 'pointer';
        showHoverCard(code, x, y);
      } else {
        renderer.domElement.style.cursor = 'grab';
        hoverCard.classList.add('hidden');
      }
    });

    renderer.domElement.addEventListener('pointerup', (e) => {
      state.dragging = false;
      renderer.domElement.style.cursor = 'grab';
      if (!state.pointerMoved) {
        const { code } = raycastCountry(e);
        if (code && state.currMap.has(code) && typeof options.onSelectCurrency === 'function') {
          options.onSelectCurrency(code);
        }
      }
    });

    renderer.domElement.addEventListener('pointerleave', () => {
      if (state.hoveredCode !== null) {
        state.hoveredCode = null;
        drawWorldTexture();
      }
      hoverCard.classList.add('hidden');
    });

    /* ---------- Animation Loop ---------- */
    let rafId = null;
    function animate() {
      rafId = requestAnimationFrame(animate);
      if (state.flying) {
        const dY = shortestAngleDelta(globeGroup.rotation.y, state.targetRy);
        const dX = state.targetRx - globeGroup.rotation.x;
        globeGroup.rotation.y += dY * 0.13;
        globeGroup.rotation.x += dX * 0.13;
        if (Math.abs(dY) < 0.002 && Math.abs(dX) < 0.002) {
          globeGroup.rotation.y = state.targetRy;
          globeGroup.rotation.x = state.targetRx;
          state.flying = false;
        }
      } else if (!state.dragging) {
        if (Math.abs(state.velY) > 0.0002 || Math.abs(state.velX) > 0.0002) {
          globeGroup.rotation.y += state.velY;
          globeGroup.rotation.x = Math.max(-1.12, Math.min(1.12, globeGroup.rotation.x + state.velX));
          state.velY *= 0.92;
          state.velX *= 0.92;
        } else if (state.autoSpin && !state.hoveredCode) {
          globeGroup.rotation.y += 0.0016; // Gently pauses while inspecting a country under cursor!
        }
      }

      if (state.arcDot && state.arcCurve && !prefersReducedMotion) {
        state.arcT = (state.arcT + 0.0085) % 1;
        state.arcDot.position.copy(state.arcCurve.getPoint(state.arcT));
      }

      renderer.render(scene, camera);
    }

    let resizeRaf = null;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        const w = container.clientWidth, h = container.clientHeight;
        if (!w || !h) return;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      });
    });
    ro.observe(container);

    // Load world-atlas country polygons & build hit-picking buffer
    drawWorldTexture();
    fetch('https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((topo) => {
        if (topo && typeof topojson !== 'undefined' && topo.objects && topo.objects.countries) {
          state.worldFeatures = topojson.feature(topo, topo.objects.countries).features;
          buildPickBuffer();
          drawWorldTexture();
        }
      })
      .catch(() => {});

    const initAng = targetAnglesFor(CURRENCY_GEO.IDR[0], CURRENCY_GEO.IDR[1]);
    globeGroup.rotation.set(initAng.rx, initAng.ry, 0);
    animate();

    return {
      setCurrencies(list) {
        state.currencies = list || [];
        state.currMap = new Map(state.currencies.map((c) => [c.code, c]));
        drawWorldTexture();
        buildArc(state.selectedCode);
      },
      focusCurrency(code, pauseSpin = true) {
        state.selectedCode = code;
        drawWorldTexture();
        buildArc(code);
        const g = CURRENCY_GEO[code];
        if (g) {
          const ang = targetAnglesFor(g[0], g[1]);
          state.targetRx = ang.rx;
          state.targetRy = ang.ry;
          state.flying = true;
          if (pauseSpin) state.autoSpin = false;
        }
        return g ? { lat: g[0], lon: g[1], city: g[2], country: g[3], region: g[4], coordStr: fmtCoord(g[0], g[1]) } : null;
      },
      setLayerMode(mode) {
        state.layerMode = mode === 'forecast' ? 'forecast' : 'spc';
        drawWorldTexture();
      },
      setSpcFilter(bucket) {
        state.spcFilter = bucket || 'all';
        drawWorldTexture();
      },
      setAutoSpin(flag) {
        state.autoSpin = Boolean(flag);
        if (state.autoSpin) state.flying = false;
      },
      getAutoSpin() { return state.autoSpin; },
      setTheme(isDarkMode) {
        state.dark = Boolean(isDarkMode);
        drawWorldTexture();
        buildArc(state.selectedCode);
      },
      getGeo(code) {
        const g = CURRENCY_GEO[code];
        return g ? { lat: g[0], lon: g[1], city: g[2], country: g[3], region: g[4], coordStr: fmtCoord(g[0], g[1]) } : null;
      },
      destroy() {
        if (rafId) cancelAnimationFrame(rafId);
        ro.disconnect();
        renderer.dispose();
      }
    };
  }

  window.createCurrencyGlobe = createCurrencyGlobe;
})();
