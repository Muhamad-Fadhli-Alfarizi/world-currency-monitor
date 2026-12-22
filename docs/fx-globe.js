/**
 * Global FX Pulse — Interactive 3D WebGL Cartographic Globe (Three.js + world-atlas)
 * - Maps all 151 sovereign ISO-4217 fiat currencies to real (lat, lon, city, country)
 * - Renders bespoke Light (Warm Alabaster + Deep Pine) & Dark (Deep Pine + Verdigris)
 *   2048x1024 procedural cartographic landmass textures from world-atlas TopoJSON
 * - Smooth shortest-path 3D spherical rotation to any selected currency/country
 * - Animated 3D great-circle FX arc from USD (New York) -> Target Currency Capital
 * - Elevated 3D SPC beacon spikes for ±2σ Warning & ±3σ Action anomalies
 * - Free pointer drag + optional gentle auto-spin + raycast hover tooltip & click-to-select
 */
(function () {
  const USD_ORIGIN = { lat: 40.71, lon: -74.01, city: 'New York', country: 'United States' };

  // Complete verified geographic registry for all 151 ISO-4217 currencies
  const FX_GEO = {
    AED: [24.45, 54.38, 'Abu Dhabi', 'UAE'],
    AFN: [34.55, 69.21, 'Kabul', 'Afghanistan'],
    ALL: [41.33, 19.82, 'Tirana', 'Albania'],
    AMD: [40.18, 44.51, 'Yerevan', 'Armenia'],
    ANG: [12.11, -68.93, 'Willemstad', 'Curaçao'],
    AOA: [-8.84, 13.23, 'Luanda', 'Angola'],
    ARS: [-34.60, -58.38, 'Buenos Aires', 'Argentina'],
    AUD: [-33.87, 151.21, 'Sydney', 'Australia'],
    AWG: [12.52, -70.03, 'Oranjestad', 'Aruba'],
    AZN: [40.41, 49.87, 'Baku', 'Azerbaijan'],
    BAM: [43.86, 18.41, 'Sarajevo', 'Bosnia & Herz.'],
    BBD: [13.10, -59.61, 'Bridgetown', 'Barbados'],
    BDT: [23.81, 90.41, 'Dhaka', 'Bangladesh'],
    BGN: [42.70, 23.32, 'Sofia', 'Bulgaria'],
    BHD: [26.23, 50.59, 'Manama', 'Bahrain'],
    BIF: [-3.38, 29.36, 'Bujumbura', 'Burundi'],
    BMD: [32.29, -64.78, 'Hamilton', 'Bermuda'],
    BND: [4.90, 114.94, 'Bandar Seri Begawan', 'Brunei'],
    BOB: [-16.50, -68.15, 'La Paz', 'Bolivia'],
    BRL: [-23.55, -46.63, 'São Paulo', 'Brazil'],
    BSD: [25.04, -77.35, 'Nassau', 'Bahamas'],
    BTN: [27.47, 89.64, 'Thimphu', 'Bhutan'],
    BWP: [-24.63, 25.91, 'Gaborone', 'Botswana'],
    BYN: [53.90, 27.57, 'Minsk', 'Belarus'],
    BZD: [17.25, -88.77, 'Belmopan', 'Belize'],
    CAD: [43.65, -79.38, 'Toronto', 'Canada'],
    CDF: [-4.44, 15.27, 'Kinshasa', 'DR Congo'],
    CHF: [47.37, 8.54, 'Zurich', 'Switzerland'],
    CLP: [-33.45, -70.67, 'Santiago', 'Chile'],
    CNY: [31.23, 121.47, 'Shanghai', 'China'],
    COP: [4.71, -74.07, 'Bogotá', 'Colombia'],
    CRC: [9.93, -84.09, 'San José', 'Costa Rica'],
    CUP: [23.11, -82.37, 'Havana', 'Cuba'],
    CVE: [14.93, -23.51, 'Praia', 'Cape Verde'],
    CZK: [50.08, 14.44, 'Prague', 'Czechia'],
    DJF: [11.59, 43.15, 'Djibouti', 'Djibouti'],
    DKK: [55.68, 12.57, 'Copenhagen', 'Denmark'],
    DOP: [18.49, -69.93, 'Santo Domingo', 'Dominican Rep.'],
    DZD: [36.75, 3.06, 'Algiers', 'Algeria'],
    EGP: [30.04, 31.24, 'Cairo', 'Egypt'],
    ERN: [15.32, 38.93, 'Asmara', 'Eritrea'],
    ETB: [9.03, 38.74, 'Addis Ababa', 'Ethiopia'],
    EUR: [50.11, 8.68, 'Frankfurt', 'Eurozone'],
    FJD: [-18.14, 178.44, 'Suva', 'Fiji'],
    FKP: [-51.70, -57.85, 'Stanley', 'Falkland Islands'],
    GBP: [51.51, -0.13, 'London', 'United Kingdom'],
    GEL: [41.72, 44.83, 'Tbilisi', 'Georgia'],
    GHS: [5.60, -0.19, 'Accra', 'Ghana'],
    GIP: [36.14, -5.35, 'Gibraltar', 'Gibraltar'],
    GMD: [13.45, -16.58, 'Banjul', 'Gambia'],
    GNF: [9.64, -13.58, 'Conakry', 'Guinea'],
    GTQ: [14.63, -90.51, 'Guatemala City', 'Guatemala'],
    GYD: [6.80, -58.16, 'Georgetown', 'Guyana'],
    HKD: [22.32, 114.17, 'Hong Kong', 'Hong Kong'],
    HNL: [14.07, -87.19, 'Tegucigalpa', 'Honduras'],
    HTG: [18.54, -72.34, 'Port-au-Prince', 'Haiti'],
    HUF: [47.50, 19.04, 'Budapest', 'Hungary'],
    IDR: [-6.21, 106.85, 'Jakarta', 'Indonesia'],
    ILS: [32.09, 34.78, 'Tel Aviv', 'Israel'],
    INR: [19.08, 72.88, 'Mumbai', 'India'],
    IQD: [33.31, 44.37, 'Baghdad', 'Iraq'],
    IRR: [35.69, 51.39, 'Tehran', 'Iran'],
    ISK: [64.15, -21.94, 'Reykjavík', 'Iceland'],
    JMD: [18.00, -76.79, 'Kingston', 'Jamaica'],
    JOD: [31.95, 35.93, 'Amman', 'Jordan'],
    JPY: [35.68, 139.65, 'Tokyo', 'Japan'],
    KES: [-1.29, 36.82, 'Nairobi', 'Kenya'],
    KGS: [42.87, 74.57, 'Bishkek', 'Kyrgyzstan'],
    KHR: [11.56, 104.92, 'Phnom Penh', 'Cambodia'],
    KMF: [-11.70, 43.26, 'Moroni', 'Comoros'],
    KRW: [37.57, 126.98, 'Seoul', 'South Korea'],
    KWD: [29.38, 47.98, 'Kuwait City', 'Kuwait'],
    KYD: [19.29, -81.37, 'George Town', 'Cayman Islands'],
    KZT: [51.17, 71.47, 'Astana', 'Kazakhstan'],
    LAK: [17.97, 102.63, 'Vientiane', 'Laos'],
    LBP: [33.89, 35.50, 'Beirut', 'Lebanon'],
    LKR: [6.93, 79.86, 'Colombo', 'Sri Lanka'],
    LRD: [6.30, -10.80, 'Monrovia', 'Liberia'],
    LSL: [-29.32, 27.48, 'Maseru', 'Lesotho'],
    LYD: [32.89, 13.19, 'Tripoli', 'Libya'],
    MAD: [33.57, -7.59, 'Casablanca', 'Morocco'],
    MDL: [47.01, 28.86, 'Chișinău', 'Moldova'],
    MGA: [-18.88, 47.51, 'Antananarivo', 'Madagascar'],
    MKD: [42.00, 21.43, 'Skopje', 'North Macedonia'],
    MMK: [16.84, 96.17, 'Yangon', 'Myanmar'],
    MNT: [47.89, 106.91, 'Ulaanbaatar', 'Mongolia'],
    MOP: [22.20, 113.54, 'Macau', 'Macau'],
    MRU: [18.07, -15.96, 'Nouakchott', 'Mauritania'],
    MUR: [-20.16, 57.50, 'Port Louis', 'Mauritius'],
    MVR: [4.18, 73.51, 'Malé', 'Maldives'],
    MWK: [-13.96, 33.77, 'Lilongwe', 'Malawi'],
    MXN: [19.43, -99.13, 'Mexico City', 'Mexico'],
    MYR: [3.14, 101.69, 'Kuala Lumpur', 'Malaysia'],
    MZN: [-25.97, 32.57, 'Maputo', 'Mozambique'],
    NAD: [-22.56, 17.07, 'Windhoek', 'Namibia'],
    NGN: [6.52, 3.38, 'Lagos', 'Nigeria'],
    NIO: [12.11, -86.24, 'Managua', 'Nicaragua'],
    NOK: [59.91, 10.75, 'Oslo', 'Norway'],
    NPR: [27.72, 85.32, 'Kathmandu', 'Nepal'],
    NZD: [-36.85, 174.76, 'Auckland', 'New Zealand'],
    OMR: [23.59, 58.41, 'Muscat', 'Oman'],
    PAB: [8.98, -79.52, 'Panama City', 'Panama'],
    PEN: [-12.05, -77.04, 'Lima', 'Peru'],
    PGK: [-9.44, 147.18, 'Port Moresby', 'Papua New Guinea'],
    PHP: [14.60, 120.98, 'Manila', 'Philippines'],
    PKR: [24.86, 67.01, 'Karachi', 'Pakistan'],
    PLN: [52.23, 21.01, 'Warsaw', 'Poland'],
    PYG: [-25.26, -57.58, 'Asunción', 'Paraguay'],
    QAR: [25.29, 51.53, 'Doha', 'Qatar'],
    RON: [44.43, 26.10, 'Bucharest', 'Romania'],
    RSD: [44.79, 20.45, 'Belgrade', 'Serbia'],
    RUB: [55.76, 37.62, 'Moscow', 'Russia'],
    RWF: [-1.94, 30.06, 'Kigali', 'Rwanda'],
    SAR: [24.71, 46.68, 'Riyadh', 'Saudi Arabia'],
    SBD: [-9.43, 159.97, 'Honiara', 'Solomon Islands'],
    SCR: [-4.62, 55.45, 'Victoria', 'Seychelles'],
    SDG: [15.50, 32.56, 'Khartoum', 'Sudan'],
    SEK: [59.33, 18.07, 'Stockholm', 'Sweden'],
    SGD: [1.35, 103.82, 'Singapore', 'Singapore'],
    SHP: [-15.93, -5.72, 'Jamestown', 'Saint Helena'],
    SLE: [8.46, -13.23, 'Freetown', 'Sierra Leone'],
    SLL: [8.48, -13.23, 'Freetown', 'Sierra Leone'],
    SOS: [2.05, 45.32, 'Mogadishu', 'Somalia'],
    SRD: [5.85, -55.20, 'Paramaribo', 'Suriname'],
    SSP: [4.86, 31.57, 'Juba', 'South Sudan'],
    STN: [0.34, 6.73, 'São Tomé', 'São Tomé & Príncipe'],
    SYP: [33.51, 36.28, 'Damascus', 'Syria'],
    SZL: [-26.31, 31.14, 'Mbabane', 'Eswatini'],
    THB: [13.76, 100.50, 'Bangkok', 'Thailand'],
    TJS: [38.56, 68.77, 'Dushanbe', 'Tajikistan'],
    TMT: [37.96, 58.33, 'Ashgabat', 'Turkmenistan'],
    TND: [36.81, 10.18, 'Tunis', 'Tunisia'],
    TOP: [-21.14, -175.20, "Nuku'alofa", 'Tonga'],
    TRY: [41.01, 28.98, 'Istanbul', 'Turkey'],
    TTD: [10.66, -61.51, 'Port of Spain', 'Trinidad & Tobago'],
    TWD: [25.03, 121.57, 'Taipei', 'Taiwan'],
    TZS: [-6.79, 39.21, 'Dar es Salaam', 'Tanzania'],
    UAH: [50.45, 30.52, 'Kyiv', 'Ukraine'],
    UGX: [0.35, 32.58, 'Kampala', 'Uganda'],
    UYU: [-34.90, -56.16, 'Montevideo', 'Uruguay'],
    UZS: [41.30, 69.24, 'Tashkent', 'Uzbekistan'],
    VES: [10.48, -66.90, 'Caracas', 'Venezuela'],
    VND: [10.82, 106.63, 'Ho Chi Minh City', 'Vietnam'],
    VUV: [-17.73, 168.32, 'Port Vila', 'Vanuatu'],
    WST: [-13.83, -171.76, 'Apia', 'Samoa'],
    XAF: [3.85, 11.50, 'Yaoundé', 'CEMAC (Central Africa)'],
    XCD: [17.12, -61.85, "St. John's", 'Eastern Caribbean'],
    XOF: [14.72, -17.47, 'Dakar', 'WAEMU (West Africa)'],
    XPF: [-17.55, -149.56, 'Papeete', 'French Polynesia'],
    YER: [15.37, 44.19, "Sana'a", 'Yemen'],
    ZAR: [-26.20, 28.05, 'Johannesburg', 'South Africa'],
    ZMW: [-15.39, 28.32, 'Lusaka', 'Zambia']
  };

  // Exact Three.js SphereGeometry lat/lon -> 3D Vector3 mapping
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
    // Applies Ry first, then Rx (rotation.order = 'XYZ') to bring (lat, lon) to +Z front center
    const rx = Math.max(-1.18, Math.min(1.18, (lat * Math.PI) / 180));
    const ry = -((lon + 90) * Math.PI) / 180;
    return { rx, ry };
  }

  function shortestAngleDelta(current, target) {
    const twoPi = Math.PI * 2;
    let d = (target - current) % twoPi;
    if (d > Math.PI) d -= twoPi;
    if (d < -Math.PI) d += twoPi;
    return d;
  }

  function fmtCoord(lat, lon) {
    const ns = lat >= 0 ? 'N' : 'S';
    const ew = lon >= 0 ? 'E' : 'W';
    return `${Math.abs(lat).toFixed(1)}°${ns}, ${Math.abs(lon).toFixed(1)}°${ew}`;
  }

  function createFXGlobe(containerId, options = {}) {
    const container = document.getElementById(containerId);
    if (!container || typeof THREE === 'undefined') return null;

    const R = 1.0;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const state = {
      dark: document.documentElement.classList.contains('dark'),
      autoSpin: !prefersReducedMotion,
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
      selectedCode: 'IDR',
      worldFeatures: null,
      pinMeshes: [],
      arcGroup: null,
      pulseRing: null,
      pulseT: 0,
      arcDot: null,
      arcCurve: null,
      arcT: 0,
      hoveredCode: null
    };

    // Scene, Camera, Renderer
    const scene = new THREE.Scene();
    const width = container.clientWidth || 440;
    const height = container.clientHeight || 380;
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 50);
    camera.position.set(0, 0, 3.55);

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

    // Tooltip overlay element
    const tooltip = document.createElement('div');
    tooltip.className = 'pointer-events-none hidden absolute z-20 px-2.5 py-1.5 rounded-lg text-[11px] font-mono-tabular shadow-lg border backdrop-blur-md whitespace-nowrap';
    container.appendChild(tooltip);

    // Subtle Studio Lighting (Balanced for Cartographic Material)
    const ambLight = new THREE.AmbientLight(0xffffff, 0.92);
    scene.add(ambLight);
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.42);
    keyLight.position.set(4, 3, 5);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x55baa9, 0.28);
    rimLight.position.set(-4, -2, -3);
    scene.add(rimLight);

    // Master rotating group
    const globeGroup = new THREE.Group();
    globeGroup.rotation.order = 'XYZ';
    scene.add(globeGroup);

    // Procedural High-DPI Cartographic Canvas Texture (2048 x 1024)
    const texCanvas = document.createElement('canvas');
    texCanvas.width = 2048;
    texCanvas.height = 1024;
    const texCtx = texCanvas.getContext('2d');
    const globeTexture = new THREE.CanvasTexture(texCanvas);
    globeTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    globeTexture.encoding = THREE.sRGBEncoding;

    const sphereGeo = new THREE.SphereGeometry(R, 72, 54);
    const sphereMat = new THREE.MeshPhongMaterial({
      map: globeTexture,
      shininess: 14,
      specular: new THREE.Color(0x1f3a35)
    });
    const earthMesh = new THREE.Mesh(sphereGeo, sphereMat);
    globeGroup.add(earthMesh);

    // Custom Atmospheric Fresnel Rim Halo (Subtle Editorial Glow — Not Sci-Fi Neon)
    const atmoGeo = new THREE.SphereGeometry(R * 1.055, 64, 48);
    const atmoMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color(0x55baa9) },
        uIntensity: { value: 0.42 }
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
          float rim = pow(0.66 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.6);
          gl_FragColor = vec4(uColor, clamp(rim * uIntensity, 0.0, 0.55));
        }
      `
    });
    const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
    scene.add(atmoMesh);

    // Equator / Outer Architectural Meridian Ring (Subtle Swiss Observatory Accent)
    const ringGeo = new THREE.RingGeometry(R * 1.13, R * 1.136, 96);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x55baa9,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide
    });
    const outerRing = new THREE.Mesh(ringGeo, ringMat);
    outerRing.rotation.x = Math.PI * 0.42;
    outerRing.rotation.y = -0.18;
    scene.add(outerRing);

    // Sub-groups for pins and active FX arc
    const pinsGroup = new THREE.Group();
    globeGroup.add(pinsGroup);

    const dynamicGroup = new THREE.Group();
    globeGroup.add(dynamicGroup);

    /* ---------- Render Procedural World Texture (Light / Dark Parity) ---------- */
    function drawWorldTexture() {
      const w = texCanvas.width;
      const h = texCanvas.height;
      const dark = state.dark;

      // 1. Ocean Gradient Background
      const grad = texCtx.createLinearGradient(0, 0, 0, h);
      if (dark) {
        grad.addColorStop(0, '#0C211E');
        grad.addColorStop(0.5, '#091816');
        grad.addColorStop(1, '#0C211E');
      } else {
        grad.addColorStop(0, '#EAEFE9');
        grad.addColorStop(0.5, '#F4F6F1');
        grad.addColorStop(1, '#EAEFE9');
      }
      texCtx.fillStyle = grad;
      texCtx.fillRect(0, 0, w, h);

      // 2. Cartographic Graticule (Every 15° Lat / Lon)
      texCtx.strokeStyle = dark ? 'rgba(85, 186, 169, 0.11)' : 'rgba(20, 83, 75, 0.09)';
      texCtx.lineWidth = 1;
      for (let lon = -180; lon <= 180; lon += 15) {
        const x = ((lon + 180) / 360) * w;
        texCtx.beginPath();
        texCtx.moveTo(x, 0);
        texCtx.lineTo(x, h);
        texCtx.stroke();
      }
      for (let lat = -75; lat <= 75; lat += 15) {
        const y = ((90 - lat) / 180) * h;
        texCtx.beginPath();
        texCtx.moveTo(0, y);
        texCtx.lineTo(w, y);
        texCtx.stroke();
      }
      // Subtle Equator accent
      texCtx.strokeStyle = dark ? 'rgba(230, 170, 95, 0.22)' : 'rgba(194, 116, 42, 0.22)';
      texCtx.lineWidth = 1.4;
      texCtx.beginPath();
      texCtx.moveTo(0, h / 2);
      texCtx.lineTo(w, h / 2);
      texCtx.stroke();

      // 3. Real World Continents & Country Borders (from world-atlas TopoJSON)
      if (state.worldFeatures) {
        texCtx.fillStyle = dark ? '#183C36' : '#C8DBD4';
        texCtx.strokeStyle = dark ? 'rgba(85, 186, 169, 0.42)' : 'rgba(20, 83, 75, 0.42)';
        texCtx.lineWidth = 1.1;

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

        for (const feat of state.worldFeatures) {
          const g = feat.geometry;
          if (!g) continue;
          if (g.type === 'Polygon') {
            for (const ring of g.coordinates) drawRing(ring);
          } else if (g.type === 'MultiPolygon') {
            for (const poly of g.coordinates) {
              for (const ring of poly) drawRing(ring);
            }
          }
        }
      }

      // Sync atmosphere & material tones
      atmoMat.uniforms.uColor.value.setHex(dark ? 0x55baa9 : 0x14534b);
      atmoMat.uniforms.uIntensity.value = dark ? 0.52 : 0.26;
      ringMat.color.setHex(dark ? 0x55baa9 : 0x14534b);
      ringMat.opacity = dark ? 0.20 : 0.14;
      sphereMat.specular.setHex(dark ? 0x1d403a : 0xdde7e3);

      globeTexture.needsUpdate = true;
    }

    /* ---------- Build 151 Interactive Currency Pins ---------- */
    function buildCurrencyPins() {
      while (pinsGroup.children.length) {
        const ch = pinsGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
      state.pinMeshes = [];

      const dark = state.dark;
      const baseDotGeo = new THREE.SphereGeometry(0.013, 10, 10);
      const alertDotGeo = new THREE.SphereGeometry(0.020, 12, 12);

      // USD Origin Anchor Pin (New York)
      const usdPos = latLonToVec3(USD_ORIGIN.lat, USD_ORIGIN.lon, R + 0.015);
      const usdMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.024, 0),
        new THREE.MeshBasicMaterial({ color: dark ? 0xf5f6f2 : 0x0a1614 })
      );
      usdMesh.position.copy(usdPos);
      pinsGroup.add(usdMesh);

      for (const c of state.currencies) {
        const g = FX_GEO[c.code];
        if (!g) continue;
        const [lat, lon, city, country] = g;
        const isAct = c.spc_status === 'Action (±3σ)';
        const isWarn = c.spc_status === 'Warning (±2σ)';
        const isPeg = c.regime === 'pegged';

        let colHex = dark ? 0x55baa9 : 0x14534b;
        if (isAct) colHex = dark ? 0xf87171 : 0xc0392b;
        else if (isWarn) colHex = dark ? 0xe6aa5f : 0xc2742a;
        else if (isPeg) colHex = dark ? 0x64748b : 0x64748b;

        const spikeLen = isAct ? 0.095 : isWarn ? 0.055 : 0.016;
        const surfacePt = latLonToVec3(lat, lon, R);
        const topPt = latLonToVec3(lat, lon, R + spikeLen);

        // Elevated radial spike for OOC alerts
        if (isAct || isWarn) {
          const lineGeo = new THREE.BufferGeometry().setFromPoints([surfacePt, topPt]);
          const lineMat = new THREE.LineBasicMaterial({ color: colHex, transparent: true, opacity: 0.9 });
          pinsGroup.add(new THREE.Line(lineGeo, lineMat));
        }

        const dotMat = new THREE.MeshBasicMaterial({ color: colHex });
        const dot = new THREE.Mesh(isAct || isWarn ? alertDotGeo : baseDotGeo, dotMat);
        dot.position.copy(topPt);
        dot.userData = { code: c.code, name: c.name, city, country, lat, lon, spot: c.spot, digits: c.digits, status: c.spc_status, z: c.latest_z };
        pinsGroup.add(dot);
        state.pinMeshes.push(dot);
      }
    }

    /* ---------- Build Selected Target Beacon + Animated USD Great-Circle Arc ---------- */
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
      const curr = state.currencies.find((x) => x.code === code);
      const isAct = curr && curr.spc_status === 'Action (±3σ)';
      const isWarn = curr && curr.spc_status === 'Warning (±2σ)';

      const accentHex = isAct ? (dark ? 0xf87171 : 0xc0392b) : isWarn ? (dark ? 0xe6aa5f : 0xc2742a) : (dark ? 0xe6aa5f : 0xc2742a);

      // 1. Target Highlight Marker & Pulsing Concentric Ring Oriented Flush on Globe Surface
      const surfPt = latLonToVec3(lat, lon, R + 0.012);
      const targetDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.028, 16, 16),
        new THREE.MeshBasicMaterial({ color: accentHex })
      );
      targetDot.position.copy(surfPt);
      dynamicGroup.add(targetDot);

      const ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(0.036, 0.052, 32),
        new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
      );
      ringMesh.position.copy(latLonToVec3(lat, lon, R + 0.016));
      ringMesh.lookAt(latLonToVec3(lat, lon, R * 2));
      dynamicGroup.add(ringMesh);
      state.pulseRing = ringMesh;
      state.pulseT = 0;

      // 2. 3D Elevated Great-Circle FX Arc: New York (USD) -> Target Financial Capital
      const pStart = latLonToVec3(USD_ORIGIN.lat, USD_ORIGIN.lon, R + 0.012);
      const pEnd = latLonToVec3(lat, lon, R + 0.012);
      const dist = pStart.distanceTo(pEnd);

      if (dist > 0.05) {
        const mid = pStart.clone().add(pEnd).multiplyScalar(0.5);
        const arcAlt = R + 0.14 + Math.min(0.42, dist * 0.24);
        mid.normalize().multiplyScalar(arcAlt);

        // Two control points for an elegant symmetric parabolic arch over the globe
        const c1 = pStart.clone().lerp(mid, 0.65).normalize().multiplyScalar(R + (arcAlt - R) * 0.88);
        const c2 = pEnd.clone().lerp(mid, 0.65).normalize().multiplyScalar(R + (arcAlt - R) * 0.88);
        const curve = new THREE.CubicBezierCurve3(pStart, c1, c2, pEnd);
        const pts = curve.getPoints(56);

        const arcGeo = new THREE.BufferGeometry().setFromPoints(pts);
        const arcMat = new THREE.LineBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.82
        });
        dynamicGroup.add(new THREE.Line(arcGeo, arcMat));

        // Animated glowing traveler packet along the FX arc
        const packet = new THREE.Mesh(
          new THREE.SphereGeometry(0.018, 12, 12),
          new THREE.MeshBasicMaterial({ color: dark ? 0xf5f6f2 : 0x14534b })
        );
        dynamicGroup.add(packet);
        state.arcCurve = curve;
        state.arcDot = packet;
        state.arcT = 0;
      }
    }

    /* ---------- Pointer Drag, Hover Raycast & Click Selection ---------- */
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
      if (!hits.length) return null;
      // Ignore pins on the far back side of the globe
      for (const h of hits) {
        const worldPos = new THREE.Vector3();
        h.object.getWorldPosition(worldPos);
        if (worldPos.z > 0.05) return h.object.userData;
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
        globeGroup.rotation.x = Math.max(-1.2, Math.min(1.2, globeGroup.rotation.x + state.velX));
        tooltip.classList.add('hidden');
        return;
      }

      const hit = pickPin(e);
      if (hit) {
        const pos = updatePointerNdc(e);
        renderer.domElement.style.cursor = 'pointer';
        const dark = state.dark;
        tooltip.style.background = dark ? 'rgba(15, 34, 31, 0.94)' : 'rgba(255, 255, 255, 0.96)';
        tooltip.style.borderColor = dark ? 'rgba(85, 186, 169, 0.35)' : 'rgba(20, 83, 75, 0.25)';
        tooltip.style.color = dark ? '#F5F6F2' : '#0A1614';
        tooltip.style.left = `${Math.min(container.clientWidth - 175, Math.max(8, pos.x + 12))}px`;
        tooltip.style.top = `${Math.max(8, pos.y - 44)}px`;
        tooltip.innerHTML = `<div class="font-bold">${hit.code} · ${hit.city}</div><div class="text-[10px] opacity-75">${hit.status} · z=${hit.z >= 0 ? '+' : ''}${Number(hit.z).toFixed(2)}σ</div>`;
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

    renderer.domElement.addEventListener('pointerleave', () => {
      tooltip.classList.add('hidden');
    });

    /* ---------- Animation Loop ---------- */
    let rafId = null;
    function animate() {
      rafId = requestAnimationFrame(animate);

      if (state.flying) {
        const dY = shortestAngleDelta(globeGroup.rotation.y, state.targetRy);
        const dX = state.targetRx - globeGroup.rotation.x;
        globeGroup.rotation.y += dY * 0.12;
        globeGroup.rotation.x += dX * 0.12;
        if (Math.abs(dY) < 0.002 && Math.abs(dX) < 0.002) {
          globeGroup.rotation.y = state.targetRy;
          globeGroup.rotation.x = state.targetRx;
          state.flying = false;
        }
      } else if (!state.dragging) {
        // Inertial decay + gentle auto-spin if enabled
        if (Math.abs(state.velY) > 0.0002 || Math.abs(state.velX) > 0.0002) {
          globeGroup.rotation.y += state.velY;
          globeGroup.rotation.x = Math.max(-1.2, Math.min(1.2, globeGroup.rotation.x + state.velX));
          state.velY *= 0.93;
          state.velX *= 0.93;
        } else if (state.autoSpin) {
          globeGroup.rotation.y += 0.0018;
        }
      }

      // Pulse beacon ring
      if (state.pulseRing && !prefersReducedMotion) {
        state.pulseT = (state.pulseT + 0.022) % 1;
        const sc = 0.85 + state.pulseT * 1.45;
        state.pulseRing.scale.set(sc, sc, 1);
        state.pulseRing.material.opacity = (1 - state.pulseT) * 0.85;
      }

      // Travel packet along great-circle FX arc
      if (state.arcDot && state.arcCurve && !prefersReducedMotion) {
        state.arcT = (state.arcT + 0.0085) % 1;
        state.arcDot.position.copy(state.arcCurve.getPoint(state.arcT));
      }

      renderer.render(scene, camera);
    }

    // Resize observer (wrapped in rAF to avoid ResizeObserver loop warning)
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

    // Fetch real world landmass vector polygons from world-atlas CDN (fast ~45KB TopoJSON)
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

    // Start focused on Jakarta (IDR) cleanly
    const initAng = targetAnglesFor(FX_GEO.IDR[0], FX_GEO.IDR[1]);
    globeGroup.rotation.set(initAng.rx, initAng.ry, 0);
    animate();

    return {
      setCurrencies(list) {
        state.currencies = list || [];
        buildCurrencyPins();
        buildActiveArc(state.selectedCode);
      },
      focusCurrency(code, pauseSpin = false) {
        state.selectedCode = code;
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
