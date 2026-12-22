/**
 * Global FX Pulse — High-Contrast 3D WebGL Cartographic & SPC Choropleth Globe
 * Features:
 *   - Real country polygon coloring from world-atlas (ISO 3166-1 numeric -> ISO-4217 currency)
 *   - Two live choropleth layers:
 *       1) 'spc'      : Safe/In-Control (Emerald), Early Warning ±2σ (Orange), Action ±3σ (Red), Pegged (Slate)
 *       2) 'forecast' : 30-Day Appreciation (Teal), Stable (Neutral), Depreciation (Amber/Red)
 *   - Bright luminous polygon highlight + bold outline on the currently selected country/Eurozone
 *   - High-contrast Light (crisp pale ocean + vivid fills) & Dark (deep sapphire-slate ocean + luminous fills)
 *   - Smooth shortest-path rotation targeting any of 151 currencies or regions + USD great-circle FX arc
 *   - Free drag with inertia, Auto-Spin toggle, hover tooltip, and direct click-on-pin selection
 */
(function () {
  const USD_ORIGIN = { lat: 40.71, lon: -74.01, city: 'New York', country: 'United States' };

  // ISO 3166-1 numeric ID (from world-atlas countries-110m.json) -> ISO-4217 currency code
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

  // Complete verified geographic registry for all 151 ISO-4217 currencies
  const FX_GEO = {
    AED:[24.45,54.38,'Abu Dhabi','UAE'], AFN:[34.55,69.21,'Kabul','Afghanistan'], ALL:[41.33,19.82,'Tirana','Albania'],
    AMD:[40.18,44.51,'Yerevan','Armenia'], ANG:[12.11,-68.93,'Willemstad','Curaçao'], AOA:[-8.84,13.23,'Luanda','Angola'],
    ARS:[-34.60,-58.38,'Buenos Aires','Argentina'], AUD:[-33.87,151.21,'Sydney','Australia'], AWG:[12.52,-70.03,'Oranjestad','Aruba'],
    AZN:[40.41,49.87,'Baku','Azerbaijan'], BAM:[43.86,18.41,'Sarajevo','Bosnia & Herz.'], BBD:[13.10,-59.61,'Bridgetown','Barbados'],
    BDT:[23.81,90.41,'Dhaka','Bangladesh'], BGN:[42.70,23.32,'Sofia','Bulgaria'], BHD:[26.23,50.59,'Manama','Bahrain'],
    BIF:[-3.38,29.36,'Bujumbura','Burundi'], BMD:[32.29,-64.78,'Hamilton','Bermuda'], BND:[4.90,114.94,'Bandar Seri Begawan','Brunei'],
    BOB:[-16.50,-68.15,'La Paz','Bolivia'], BRL:[-23.55,-46.63,'São Paulo','Brazil'], BSD:[25.04,-77.35,'Nassau','Bahamas'],
    BTN:[27.47,89.64,'Thimphu','Bhutan'], BWP:[-24.63,25.91,'Gaborone','Botswana'], BYN:[53.90,27.57,'Minsk','Belarus'],
    BZD:[17.25,-88.77,'Belmopan','Belize'], CAD:[43.65,-79.38,'Toronto','Canada'], CDF:[-4.44,15.27,'Kinshasa','DR Congo'],
    CHF:[47.37,8.54,'Zurich','Switzerland'], CLP:[-33.45,-70.67,'Santiago','Chile'], CNY:[31.23,121.47,'Shanghai','China'],
    COP:[4.71,-74.07,'Bogotá','Colombia'], CRC:[9.93,-84.09,'San José','Costa Rica'], CUP:[23.11,-82.37,'Havana','Cuba'],
    CVE:[14.93,-23.51,'Praia','Cape Verde'], CZK:[50.08,14.44,'Prague','Czechia'], DJF:[11.59,43.15,'Djibouti','Djibouti'],
    DKK:[55.68,12.57,'Copenhagen','Denmark'], DOP:[18.49,-69.93,'Santo Domingo','Dominican Rep.'], DZD:[36.75,3.06,'Algiers','Algeria'],
    EGP:[30.04,31.24,'Cairo','Egypt'], ERN:[15.32,38.93,'Asmara','Eritrea'], ETB:[9.03,38.74,'Addis Ababa','Ethiopia'],
    EUR:[50.11,8.68,'Frankfurt','Eurozone'], FJD:[-18.14,178.44,'Suva','Fiji'], FKP:[-51.70,-57.85,'Stanley','Falkland Islands'],
    GBP:[51.51,-0.13,'London','United Kingdom'], GEL:[41.72,44.83,'Tbilisi','Georgia'], GHS:[5.60,-0.19,'Accra','Ghana'],
    GIP:[36.14,-5.35,'Gibraltar','Gibraltar'], GMD:[13.45,-16.58,'Banjul','Gambia'], GNF:[9.64,-13.58,'Conakry','Guinea'],
    GTQ:[14.63,-90.51,'Guatemala City','Guatemala'], GYD:[6.80,-58.16,'Georgetown','Guyana'], HKD:[22.32,114.17,'Hong Kong','Hong Kong'],
    HNL:[14.07,-87.19,'Tegucigalpa','Honduras'], HTG:[18.54,-72.34,'Port-au-Prince','Haiti'], HUF:[47.50,19.04,'Budapest','Hungary'],
    IDR:[-6.21,106.85,'Jakarta','Indonesia'], ILS:[32.09,34.78,'Tel Aviv','Israel'], INR:[19.08,72.88,'Mumbai','India'],
    IQD:[33.31,44.37,'Baghdad','Iraq'], IRR:[35.69,51.39,'Tehran','Iran'], ISK:[64.15,-21.94,'Reykjavík','Iceland'],
    JMD:[18.00,-76.79,'Kingston','Jamaica'], JOD:[31.95,35.93,'Amman','Jordan'], JPY:[35.68,139.65,'Tokyo','Japan'],
    KES:[-1.29,36.82,'Nairobi','Kenya'], KGS:[42.87,74.57,'Bishkek','Kyrgyzstan'], KHR:[11.56,104.92,'Phnom Penh','Cambodia'],
    KMF:[-11.70,43.26,'Moroni','Comoros'], KRW:[37.57,126.98,'Seoul','South Korea'], KWD:[29.38,47.98,'Kuwait City','Kuwait'],
    KYD:[19.29,-81.37,'George Town','Cayman Islands'], KZT:[51.17,71.47,'Astana','Kazakhstan'], LAK:[17.97,102.63,'Vientiane','Laos'],
    LBP:[33.89,35.50,'Beirut','Lebanon'], LKR:[6.93,79.86,'Colombo','Sri Lanka'], LRD:[6.30,-10.80,'Monrovia','Liberia'],
    LSL:[-29.32,27.48,'Maseru','Lesotho'], LYD:[32.89,13.19,'Tripoli','Libya'], MAD:[33.57,-7.59,'Casablanca','Morocco'],
    MDL:[47.01,28.86,'Chișinău','Moldova'], MGA:[-18.88,47.51,'Antananarivo','Madagascar'], MKD:[42.00,21.43,'Skopje','North Macedonia'],
    MMK:[16.84,96.17,'Yangon','Myanmar'], MNT:[47.89,106.91,'Ulaanbaatar','Mongolia'], MOP:[22.20,113.54,'Macau','Macau'],
    MRU:[18.07,-15.96,'Nouakchott','Mauritania'], MUR:[-20.16,57.50,'Port Louis','Mauritius'], MVR:[4.18,73.51,'Malé','Maldives'],
    MWK:[-13.96,33.77,'Lilongwe','Malawi'], MXN:[19.43,-99.13,'Mexico City','Mexico'], MYR:[3.14,101.69,'Kuala Lumpur','Malaysia'],
    MZN:[-25.97,32.57,'Maputo','Mozambique'], NAD:[-22.56,17.07,'Windhoek','Namibia'], NGN:[6.52,3.38,'Lagos','Nigeria'],
    NIO:[12.11,-86.24,'Managua','Nicaragua'], NOK:[59.91,10.75,'Oslo','Norway'], NPR:[27.72,85.32,'Kathmandu','Nepal'],
    NZD:[-36.85,174.76,'Auckland','New Zealand'], OMR:[23.59,58.41,'Muscat','Oman'], PAB:[8.98,-79.52,'Panama City','Panama'],
    PEN:[-12.05,-77.04,'Lima','Peru'], PGK:[-9.44,147.18,'Port Moresby','Papua New Guinea'], PHP:[14.60,120.98,'Manila','Philippines'],
    PKR:[24.86,67.01,'Karachi','Pakistan'], PLN:[52.23,21.01,'Warsaw','Poland'], PYG:[-25.26,-57.58,'Asunción','Paraguay'],
    QAR:[25.29,51.53,'Doha','Qatar'], RON:[44.43,26.10,'Bucharest','Romania'], RSD:[44.79,20.45,'Belgrade','Serbia'],
    RUB:[55.76,37.62,'Moscow','Russia'], RWF:[-1.94,30.06,'Kigali','Rwanda'], SAR:[24.71,46.68,'Riyadh','Saudi Arabia'],
    SBD:[-9.43,159.97,'Honiara','Solomon Islands'], SCR:[-4.62,55.45,'Victoria','Seychelles'], SDG:[15.50,32.56,'Khartoum','Sudan'],
    SEK:[59.33,18.07,'Stockholm','Sweden'], SGD:[1.35,103.82,'Singapore','Singapore'], SHP:[-15.93,-5.72,'Jamestown','Saint Helena'],
    SLE:[8.46,-13.23,'Freetown','Sierra Leone'], SLL:[8.48,-13.23,'Freetown','Sierra Leone'], SOS:[2.05,45.32,'Mogadishu','Somalia'],
    SRD:[5.85,-55.20,'Paramaribo','Suriname'], SSP:[4.86,31.57,'Juba','South Sudan'], STN:[0.34,6.73,'São Tomé','São Tomé & Príncipe'],
    SYP:[33.51,36.28,'Damascus','Syria'], SZL:[-26.31,31.14,'Mbabane','Eswatini'], THB:[13.76,100.50,'Bangkok','Thailand'],
    TJS:[38.56,68.77,'Dushanbe','Tajikistan'], TMT:[37.96,58.33,'Ashgabat','Turkmenistan'], TND:[36.81,10.18,'Tunis','Tunisia'],
    TOP:[-21.14,-175.20,"Nuku'alofa",'Tonga'], TRY:[41.01,28.98,'Istanbul','Turkey'], TTD:[10.66,-61.51,'Port of Spain','Trinidad & Tobago'],
    TWD:[25.03,121.57,'Taipei','Taiwan'], TZS:[-6.79,39.21,'Dar es Salaam','Tanzania'], UAH:[50.45,30.52,'Kyiv','Ukraine'],
    UGX:[0.35,32.58,'Kampala','Uganda'], UYU:[-34.90,-56.16,'Montevideo','Uruguay'], UZS:[41.30,69.24,'Tashkent','Uzbekistan'],
    VES:[10.48,-66.90,'Caracas','Venezuela'], VND:[10.82,106.63,'Ho Chi Minh City','Vietnam'], VUV:[-17.73,168.32,'Port Vila','Vanuatu'],
    WST:[-13.83,-171.76,'Apia','Samoa'], XAF:[3.85,11.50,'Yaoundé','Central Africa (CEMAC)'], XCD:[17.12,-61.85,"St. John's",'Eastern Caribbean'],
    XOF:[14.72,-17.47,'Dakar','West Africa (WAEMU)'], XPF:[-17.55,-149.56,'Papeete','French Polynesia'], YER:[15.37,44.19,"Sana'a",'Yemen'],
    ZAR:[-26.20,28.05,'Johannesburg','South Africa'], ZMW:[-15.39,28.32,'Lusaka','Zambia']
  };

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
      rx: Math.max(-1.12, Math.min(1.12, (lat * Math.PI) / 180)),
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

  function createFXGlobe(containerId, options = {}) {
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
      worldFeatures: null,
      pinMeshes: [],
      pulseRing: null,
      pulseT: 0,
      arcDot: null,
      arcCurve: null,
      arcT: 0
    };

    // Scene, Camera (well-framed full globe with breathing room), Renderer
    const scene = new THREE.Scene();
    const width = container.clientWidth || 520;
    const height = container.clientHeight || 420;
    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 50);
    camera.position.set(0, 0, 3.62);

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

    // Crisp Hover Tooltip
    const tooltip = document.createElement('div');
    tooltip.className = 'pointer-events-none hidden absolute z-30 px-3 py-2 rounded-xl text-[11px] font-mono-tabular shadow-xl border backdrop-blur-md whitespace-nowrap';
    container.appendChild(tooltip);

    // High-clarity Studio Lighting (renders sphere volume crisply without darkening countries)
    const ambLight = new THREE.AmbientLight(0xffffff, 0.94);
    scene.add(ambLight);
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.36);
    keyLight.position.set(3.5, 2.8, 5.2);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x7dd3c8, 0.28);
    rimLight.position.set(-4.5, -2.5, -2.5);
    scene.add(rimLight);

    const globeGroup = new THREE.Group();
    globeGroup.rotation.order = 'XYZ';
    scene.add(globeGroup);

    // High-DPI 2048x1024 Choropleth Canvas Texture
    const texCanvas = document.createElement('canvas');
    texCanvas.width = 2048;
    texCanvas.height = 1024;
    const texCtx = texCanvas.getContext('2d');
    const globeTexture = new THREE.CanvasTexture(texCanvas);
    globeTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    globeTexture.encoding = THREE.sRGBEncoding;

    const sphereMat = new THREE.MeshPhongMaterial({
      map: globeTexture,
      shininess: 18,
      specular: new THREE.Color(0x2a4d47)
    });
    const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(R, 72, 54), sphereMat);
    globeGroup.add(earthMesh);

    // Crisp Rim Halo so the Globe Silhouette Stands Out Clearly Against Any Background!
    const atmoMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color(0x55baa9) },
        uIntensity: { value: 0.72 }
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
          float rim = pow(0.72 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.2);
          gl_FragColor = vec4(uColor, clamp(rim * uIntensity, 0.0, 0.78));
        }
      `
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.06, 64, 48), atmoMat));

    // Crisp Equator Edge Silhouette Ring (helps separate sphere edge cleanly)
    const rimOutlineMat = new THREE.MeshBasicMaterial({
      color: 0x55baa9,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide
    });
    const rimOutline = new THREE.Mesh(new THREE.RingGeometry(R * 1.008, R * 1.016, 128), rimOutlineMat);
    scene.add(rimOutline);

    const pinsGroup = new THREE.Group();
    globeGroup.add(pinsGroup);

    const dynamicGroup = new THREE.Group();
    globeGroup.add(dynamicGroup);

    /* ---------- Color Lookup for Country Polygon Choropleth ---------- */
    function getCountryStyle(currCode, isSelected) {
      const dark = state.dark;
      const c = currCode ? state.currMap.get(currCode) : null;

      // Base USD country (United States)
      if (currCode === 'USD') {
        return {
          fill: dark ? '#2B4C6F' : '#8BAAC4',
          stroke: dark ? '#93C5FD' : '#1E3A5F',
          lw: 1.4
        };
      }

      if (!c) {
        return {
          fill: dark ? '#1A2D38' : '#CBD5D1',
          stroke: dark ? 'rgba(148,163,184,0.35)' : 'rgba(15,31,28,0.28)',
          lw: 0.9
        };
      }

      const bucket = spcBucket(c);
      const dimmed = state.spcFilter !== 'all' && bucket !== state.spcFilter && !isSelected;

      if (isSelected) {
        // Modern bright luminous highlight for the currently selected country!
        return {
          fill: dark ? '#FDE047' : '#F59E0B',
          stroke: dark ? '#FFFFFF' : '#0A1614',
          lw: 3.4
        };
      }

      if (dimmed) {
        return {
          fill: dark ? '#14232C' : '#D9E1DE',
          stroke: dark ? 'rgba(148,163,184,0.18)' : 'rgba(15,31,28,0.16)',
          lw: 0.7
        };
      }

      if (state.layerMode === 'forecast') {
        if (c.regime === 'pegged') {
          return { fill: dark ? '#475569' : '#94A3B8', stroke: dark ? '#94A3B8' : '#334155', lw: 1.0 };
        }
        const d = c.fc_30d_delta_pct || 0;
        if (d >= 1.5) return { fill: dark ? '#EF4444' : '#DC2626', stroke: dark ? '#FCA5A5' : '#7F1D1D', lw: 1.2 };
        if (d >= 0.3) return { fill: dark ? '#F59E0B' : '#D97706', stroke: dark ? '#FDE68A' : '#78350F', lw: 1.1 };
        if (d <= -0.3) return { fill: dark ? '#10B981' : '#0D9488', stroke: dark ? '#A7F3D0' : '#115E59', lw: 1.1 };
        return { fill: dark ? '#2A6F68' : '#6DB3A8', stroke: dark ? '#6EE7D8' : '#14534B', lw: 1.0 };
      }

      // Default Mode: SPC Traffic-Light Status (Aman / Oranye / Merah / Pegged)
      if (bucket === 'red') {
        return { fill: dark ? '#EF4444' : '#DC2626', stroke: dark ? '#FECACA' : '#7F1D1D', lw: 1.6 };
      }
      if (bucket === 'orange') {
        return { fill: dark ? '#F59E0B' : '#EA580C', stroke: dark ? '#FDE68A' : '#7C2D12', lw: 1.4 };
      }
      if (bucket === 'pegged') {
        return { fill: dark ? '#475569' : '#94A3B8', stroke: dark ? '#CBD5E1' : '#334155', lw: 1.0 };
      }
      // Safe / In-Control (Batas Aman)
      return {
        fill: dark ? '#1F8A70' : '#2D8A7B',
        stroke: dark ? '#86EFDF' : '#0F3D36',
        lw: 1.1
      };
    }

    /* ---------- Render Crisp 2048x1024 Choropleth Texture ---------- */
    function drawWorldTexture() {
      const w = texCanvas.width;
      const h = texCanvas.height;
      const dark = state.dark;

      // 1. Distinct Ocean Gradient (Clear contrast vs. surrounding dashboard card!)
      const grad = texCtx.createLinearGradient(0, 0, 0, h);
      if (dark) {
        grad.addColorStop(0, '#0D2233');
        grad.addColorStop(0.5, '#091826');
        grad.addColorStop(1, '#0D2233');
      } else {
        grad.addColorStop(0, '#D4E4E8');
        grad.addColorStop(0.5, '#E4EFF1');
        grad.addColorStop(1, '#D4E4E8');
      }
      texCtx.fillStyle = grad;
      texCtx.fillRect(0, 0, w, h);

      // 2. Clean Subtle Lat/Lon Graticule
      texCtx.strokeStyle = dark ? 'rgba(148, 210, 200, 0.14)' : 'rgba(20, 83, 75, 0.12)';
      texCtx.lineWidth = 1;
      for (let lon = -180; lon <= 180; lon += 15) {
        const x = ((lon + 180) / 360) * w;
        texCtx.beginPath(); texCtx.moveTo(x, 0); texCtx.lineTo(x, h); texCtx.stroke();
      }
      for (let lat = -75; lat <= 75; lat += 15) {
        const y = ((90 - lat) / 180) * h;
        texCtx.beginPath(); texCtx.moveTo(0, y); texCtx.lineTo(w, y); texCtx.stroke();
      }
      texCtx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.25)' : 'rgba(194, 116, 42, 0.25)';
      texCtx.lineWidth = 1.4;
      texCtx.beginPath(); texCtx.moveTo(0, h / 2); texCtx.lineTo(w, h / 2); texCtx.stroke();

      // 3. Draw All Country Polygons (Non-Selected First, Selected Country Last On Top!)
      if (state.worldFeatures) {
        const drawPoly = (geom, style) => {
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
              if (i === 0 || (prevLon !== null && Math.abs(lon - prevLon) > 180)) {
                texCtx.moveTo(x, y);
              } else {
                texCtx.lineTo(x, y);
              }
              prevLon = lon;
            }
            texCtx.closePath();
            texCtx.fill();
            texCtx.stroke();
          };

          if (geom.type === 'Polygon') {
            for (const ring of geom.coordinates) drawRing(ring);
          } else if (geom.type === 'MultiPolygon') {
            for (const poly of geom.coordinates) {
              for (const ring of poly) drawRing(ring);
            }
          }
        };

        const selectedFeats = [];
        for (const feat of state.worldFeatures) {
          if (!feat.geometry) continue;
          const idStr = String(feat.id || '').padStart(3, '0');
          const currCode = NUM_TO_CURR[idStr] || null;
          if (currCode && currCode === state.selectedCode) {
            selectedFeats.push({ feat, currCode });
          } else {
            drawPoly(feat.geometry, getCountryStyle(currCode, false));
          }
        }
        // Render selected country polygons last so their bright highlight outline pops cleanly on top!
        for (const item of selectedFeats) {
          drawPoly(item.feat.geometry, getCountryStyle(item.currCode, true));
        }
      }

      // Sync rim halo & silhouette ring
      atmoMat.uniforms.uColor.value.setHex(dark ? 0x55baa9 : 0x14534b);
      atmoMat.uniforms.uIntensity.value = dark ? 0.72 : 0.36;
      rimOutlineMat.color.setHex(dark ? 0x55baa9 : 0x14534b);
      rimOutlineMat.opacity = dark ? 0.42 : 0.28;
      sphereMat.specular.setHex(dark ? 0x224455 : 0xcce0e3);

      globeTexture.needsUpdate = true;
    }

    /* ---------- Build 151 Interactive 3D Pins & Elevated SPC Alert Spikes ---------- */
    function buildCurrencyPins() {
      while (pinsGroup.children.length) {
        const ch = pinsGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
      state.pinMeshes = [];

      const dark = state.dark;
      const smallGeo = new THREE.SphereGeometry(0.013, 10, 10);
      const alertGeo = new THREE.SphereGeometry(0.022, 12, 12);

      // USD Base Hub (New York diamond)
      const usdMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.028, 0),
        new THREE.MeshBasicMaterial({ color: dark ? 0x93c5fd : 0x1e3a5f })
      );
      usdMesh.position.copy(latLonToVec3(USD_ORIGIN.lat, USD_ORIGIN.lon, R + 0.018));
      pinsGroup.add(usdMesh);

      for (const c of state.currencies) {
        const g = FX_GEO[c.code];
        if (!g) continue;
        const [lat, lon, city, country] = g;
        const bucket = spcBucket(c);
        const isSel = c.code === state.selectedCode;

        if (state.spcFilter !== 'all' && bucket !== state.spcFilter && !isSel) continue;

        let colHex = dark ? 0x6ee7d8 : 0x0f5146;
        if (bucket === 'red') colHex = dark ? 0xff6b6b : 0xdc2626;
        else if (bucket === 'orange') colHex = dark ? 0xfbbf24 : 0xea580c;
        else if (bucket === 'pegged') colHex = 0x94a3b8;

        const spikeLen = bucket === 'red' ? 0.11 : bucket === 'orange' ? 0.06 : 0.015;
        const surfacePt = latLonToVec3(lat, lon, R);
        const topPt = latLonToVec3(lat, lon, R + spikeLen);

        if (bucket === 'red' || bucket === 'orange') {
          const lineGeo = new THREE.BufferGeometry().setFromPoints([surfacePt, topPt]);
          pinsGroup.add(new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: colHex, transparent: true, opacity: 0.95 })));
        }

        const dot = new THREE.Mesh(bucket === 'red' || bucket === 'orange' ? alertGeo : smallGeo, new THREE.MeshBasicMaterial({ color: colHex }));
        dot.position.copy(topPt);
        dot.userData = { code: c.code, name: c.name, city, country, lat, lon, spot: c.spot, digits: c.digits, status: c.spc_status, bucket, z: c.latest_z, fc: c.fc_30d_delta_pct };
        pinsGroup.add(dot);
        state.pinMeshes.push(dot);
      }
    }

    /* ---------- Build Selected Country Beacon + Animated USD Great-Circle Arc ---------- */
    function buildActiveArc(code) {
      while (dynamicGroup.children.length) {
        const ch = dynamicGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
      state.pulseRing = null;
      state.arcDot = null;
      state.arcCurve = null;

      const g = FX_GEO[code];
      if (!g) return;
      const [lat, lon] = g;
      const dark = state.dark;
      const accentHex = dark ? 0xfde047 : 0xb45309;

      // Glowing target beacon & concentric pulse ring
      const targetDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.032, 16, 16),
        new THREE.MeshBasicMaterial({ color: accentHex })
      );
      targetDot.position.copy(latLonToVec3(lat, lon, R + 0.016));
      dynamicGroup.add(targetDot);

      const ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(0.042, 0.062, 36),
        new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.92, side: THREE.DoubleSide })
      );
      ringMesh.position.copy(latLonToVec3(lat, lon, R + 0.02));
      ringMesh.lookAt(latLonToVec3(lat, lon, R * 2));
      dynamicGroup.add(ringMesh);
      state.pulseRing = ringMesh;
      state.pulseT = 0;

      // Great-circle USD -> Selected Country Arc
      const pStart = latLonToVec3(USD_ORIGIN.lat, USD_ORIGIN.lon, R + 0.015);
      const pEnd = latLonToVec3(lat, lon, R + 0.015);
      const dist = pStart.distanceTo(pEnd);
      if (dist > 0.05) {
        const mid = pStart.clone().add(pEnd).multiplyScalar(0.5);
        const arcAlt = R + 0.14 + Math.min(0.42, dist * 0.24);
        mid.normalize().multiplyScalar(arcAlt);
        const c1 = pStart.clone().lerp(mid, 0.65).normalize().multiplyScalar(R + (arcAlt - R) * 0.88);
        const c2 = pEnd.clone().lerp(mid, 0.65).normalize().multiplyScalar(R + (arcAlt - R) * 0.88);
        const curve = new THREE.CubicBezierCurve3(pStart, c1, c2, pEnd);
        const arcGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(60));
        dynamicGroup.add(new THREE.Line(arcGeo, new THREE.LineBasicMaterial({ color: accentHex, transparent: true, opacity: 0.92 })));

        const packet = new THREE.Mesh(
          new THREE.SphereGeometry(0.021, 12, 12),
          new THREE.MeshBasicMaterial({ color: dark ? 0xffffff : 0x0a1614 })
        );
        dynamicGroup.add(packet);
        state.arcCurve = curve;
        state.arcDot = packet;
        state.arcT = 0;
      }
    }

    /* ---------- Pointer Drag, Hover Raycast & Direct Click Selection ---------- */
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    function updatePointerNdc(e) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function pickPin(e) {
      updatePointerNdc(e);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(state.pinMeshes, false);
      for (const h of hits) {
        const wp = new THREE.Vector3();
        h.object.getWorldPosition(wp);
        if (wp.z > 0.08) return h.object.userData;
      }
      return null;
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
        state.velY = dx * 0.0055;
        state.velX = dy * 0.0055;
        globeGroup.rotation.y += state.velY;
        globeGroup.rotation.x = Math.max(-1.18, Math.min(1.18, globeGroup.rotation.x + state.velX));
        tooltip.classList.add('hidden');
        return;
      }

      const hit = pickPin(e);
      if (hit) {
        const pos = updatePointerNdc(e);
        renderer.domElement.style.cursor = 'pointer';
        const dark = state.dark;
        const dotCol = hit.bucket === 'red' ? '#EF4444' : hit.bucket === 'orange' ? '#F59E0B' : hit.bucket === 'pegged' ? '#94A3B8' : '#10B981';
        tooltip.style.background = dark ? 'rgba(10, 22, 20, 0.96)' : 'rgba(255, 255, 255, 0.97)';
        tooltip.style.borderColor = dark ? 'rgba(85, 186, 169, 0.40)' : 'rgba(20, 83, 75, 0.25)';
        tooltip.style.color = dark ? '#F5F6F2' : '#0A1614';
        tooltip.style.left = `${Math.min(container.clientWidth - 195, Math.max(8, pos.x + 14))}px`;
        tooltip.style.top = `${Math.max(8, pos.y - 52)}px`;
        tooltip.innerHTML = `
          <div style="display:flex;align-items:center;gap:6px;font-weight:700;">
            <span style="width:8px;height:8px;border-radius:99px;background:${dotCol};display:inline-block;"></span>
            <span>${hit.code} · ${hit.country}</span>
          </div>
          <div style="font-size:10px;opacity:0.8;margin-top:2px;">${hit.status} · z = ${hit.z >= 0 ? '+' : ''}${Number(hit.z).toFixed(2)}σ · 30d ${hit.fc >= 0 ? '+' : ''}${Number(hit.fc).toFixed(2)}%</div>
        `;
        tooltip.classList.remove('hidden');
      } else {
        renderer.domElement.style.cursor = 'grab';
        tooltip.classList.add('hidden');
      }
    });

    renderer.domElement.addEventListener('pointerup', (e) => {
      state.dragging = false;
      renderer.domElement.style.cursor = 'grab';
      if (!state.pointerMoved) {
        const hit = pickPin(e);
        if (hit && typeof options.onSelectCurrency === 'function') {
          options.onSelectCurrency(hit.code);
        }
      }
    });

    renderer.domElement.addEventListener('pointerleave', () => tooltip.classList.add('hidden'));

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
          globeGroup.rotation.x = Math.max(-1.18, Math.min(1.18, globeGroup.rotation.x + state.velX));
          state.velY *= 0.92;
          state.velX *= 0.92;
        } else if (state.autoSpin) {
          globeGroup.rotation.y += 0.0018;
        }
      }

      if (state.pulseRing && !prefersReducedMotion) {
        state.pulseT = (state.pulseT + 0.022) % 1;
        const sc = 0.85 + state.pulseT * 1.55;
        state.pulseRing.scale.set(sc, sc, 1);
        state.pulseRing.material.opacity = (1 - state.pulseT) * 0.9;
      }

      if (state.arcDot && state.arcCurve && !prefersReducedMotion) {
        state.arcT = (state.arcT + 0.009) % 1;
        state.arcDot.position.copy(state.arcCurve.getPoint(state.arcT));
      }

      renderer.render(scene, camera);
    }

    let resizeRaf = null;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (!w || !h) return;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      });
    });
    ro.observe(container);

    // Fetch world-atlas 110m country polygons
    drawWorldTexture();
    fetch('https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((topo) => {
        if (topo && typeof topojson !== 'undefined' && topo.objects && topo.objects.countries) {
          state.worldFeatures = topojson.feature(topo, topo.objects.countries).features;
          drawWorldTexture();
        }
      })
      .catch(() => {});

    const initAng = targetAnglesFor(FX_GEO.IDR[0], FX_GEO.IDR[1]);
    globeGroup.rotation.set(initAng.rx, initAng.ry, 0);
    animate();

    return {
      setCurrencies(list) {
        state.currencies = list || [];
        state.currMap = new Map(state.currencies.map((c) => [c.code, c]));
        drawWorldTexture();
        buildCurrencyPins();
        buildActiveArc(state.selectedCode);
      },
      focusCurrency(code, pauseSpin = true) {
        state.selectedCode = code;
        drawWorldTexture();       // Re-highlight selected country polygon brightly!
        buildCurrencyPins();
        buildActiveArc(code);
        const g = FX_GEO[code];
        if (g) {
          const ang = targetAnglesFor(g[0], g[1]);
          state.targetRx = ang.rx;
          state.targetRy = ang.ry;
          state.flying = true;
          if (pauseSpin) state.autoSpin = false;
        }
        return g ? { lat: g[0], lon: g[1], city: g[2], country: g[3], coordStr: fmtCoord(g[0], g[1]) } : null;
      },
      setLayerMode(mode) {
        state.layerMode = mode === 'forecast' ? 'forecast' : 'spc';
        drawWorldTexture();
      },
      setSpcFilter(bucket) {
        state.spcFilter = bucket || 'all';
        drawWorldTexture();
        buildCurrencyPins();
      },
      setAutoSpin(flag) {
        state.autoSpin = Boolean(flag);
        if (state.autoSpin) state.flying = false;
      },
      getAutoSpin() {
        return state.autoSpin;
      },
      setTheme(isDarkMode) {
        state.dark = Boolean(isDarkMode);
        drawWorldTexture();
        buildCurrencyPins();
        buildActiveArc(state.selectedCode);
      },
      getGeo(code) {
        const g = FX_GEO[code];
        return g ? { lat: g[0], lon: g[1], city: g[2], country: g[3], coordStr: fmtCoord(g[0], g[1]) } : null;
      },
      destroy() {
        if (rafId) cancelAnimationFrame(rafId);
        ro.disconnect();
        renderer.dispose();
      }
    };
  }

  window.createFXGlobe = createFXGlobe;
})();
