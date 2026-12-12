(function (global) {
    'use strict';

    const FAMILIES = {
      lapple: {
        name: 'Lapple Estándar',
        a: 0.50, b: 0.25, De: 0.50, S: 0.625, h: 2.00, hc: 2.00, B: 0.25
      },
      stairmand: {
        name: 'Stairmand Alta Eficiencia',
        a: 0.50, b: 0.20, De: 0.50, S: 0.500, h: 1.50, hc: 2.50, B: 0.375
      },
      // Swift (1969), proporciones tabuladas respecto a Dc (hc = H − h)
      swift_he: {
        name: 'Swift Alta Eficiencia',
        a: 0.44, b: 0.21, De: 0.40, S: 0.50, h: 1.40, hc: 2.50, B: 0.40
      },
      swift: {
        name: 'Swift Alto Caudal',
        a: 0.80, b: 0.35, De: 0.75, S: 0.85, h: 1.70, hc: 2.00, B: 0.40
      },
      // Swift, ciclón convencional (propósito general): Echeverri (2006) Tabla 3; G = 381.79, N_H = 8.0, N = 5.5
      swift_gp: {
        name: 'Swift Propósito General',
        a: 0.50, b: 0.25, De: 0.50, S: 0.60, h: 1.75, hc: 2.00, B: 0.40
      },
      // Proporciones definidas por el usuario (modo ejercicio); se sobrescribe con setParams({ geom })
      custom: {
        name: 'Personalizada',
        a: 0.50, b: 0.25, De: 0.50, S: 0.625, h: 2.00, hc: 2.00, B: 0.25
      }
    };

    // Ejemplos resueltos de las fuentes, para cargarlos con un botón. `params` es un setParams completo (deja la
    // carga, el modelo y el reparto en un estado conocido); `ref` son los valores que reporta la fuente.
    // El aire lo calcula el simulador con la tabla de Çengel a 1 atm y corrige ρ con la presión de operación
    // del ejemplo (P_kPa); μ sale de la tabla, así que puede diferir un poco de la que toma cada fuente.
    const EX_BASE = { P_kPa: 101.325, sphericity: 1.0, nParallel: 1, loadCorr: false, solidsValue: 0, reCorrection: false, effModel: 'lapple', distribution: { type: 'uniform' } };
    const SOURCE_EXAMPLES = {
      bashir: {
        label: 'Bashir (2015) · Lapple 12 in',
        source: 'Bashir (2015), «Design and fabrication of cyclone separator», cap. 3',
        params: { ...EX_BASE, family: 'lapple', Dc: 0.3048, T_C: 20, rho_p: 1602, inputMode: 'Q', Q: 0.058 },
        ref: { vi: 5.272, dpc_um: 6.28, dP_Pa: 157.38 },
        note: 'La tesis da v_i = 5.272 m/s y N_H = 9.29; con sus propias dimensiones (a = 0.1524 m, b = 0.0762 m, D_e = 0.1524 m) salen 4.995 m/s y 8.00, que es lo que calcula el simulador.'
      },
      echeverri: {
        label: 'Echeverri (2006) · Stairmand, Leith–Licht',
        source: 'Echeverri (2006), Ejemplo 1, Tablas 6–7 (misma tabla en Bahamondes, Tabla 1.10)',
        params: {
          ...EX_BASE, family: 'stairmand', Dc: 1.21, T_C: 450, P_kPa: 85.3, rho_p: 1500, inputMode: 'vi', vi: 22,
          solidsMode: 'conc', solidsValue: 2.0, effModel: 'leith',
          distribution: { type: 'table', rows: [{ d: 7.5, w: 45 }, { d: 20, w: 25 }, { d: 40, w: 15 }, { d: 60, w: 10 }, { d: 85, w: 5 }] }
        },
        ref: { vi: 22, eta_pct: 83.6, dP_Pa: 635.8 },
        note: 'La fuente usa aire a 450 °C y 85.3 kPa (ρ = 0.411 kg/m³, μ = 3.57×10⁻⁵ Pa·s). El ejemplo carga esa presión, así que ρ y ΔP coinciden con la fuente; μ sale de la tabla de Çengel (3.415×10⁻⁵ Pa·s), por eso η difiere algo. C = 2.0 g/m³: sin corrección por carga, como en la fuente.'
      },
      bahamondes: {
        label: 'Bahamondes (2008) · Stairmand naval, Leith–Licht',
        source: 'Bahamondes (2008), cap. III, Tabla 1.15',
        params: {
          ...EX_BASE, family: 'stairmand', Dc: 1.21, T_C: 89, rho_p: 1500, inputMode: 'Q', Q: 2.5,
          solidsMode: 'conc', solidsValue: 20, effModel: 'leith',
          distribution: { type: 'table', rows: [{ d: 7.5, w: 35 }, { d: 30, w: 25 }, { d: 75, w: 20 }, { d: 125, w: 12 }, { d: 175, w: 8 }] }
        },
        ref: { vi: 17, eta_pct: 91.0, dP_Pa: 1017.28 },
        note: 'La tesis toma ρ = 0.7 kg/m³ y μ = 1.8×10⁻⁵ (el simulador calcula el aire a 89 °C y 1 atm con la tabla de Çengel). Con C = 20 g/m³ no aplica la corrección por carga y aquí tampoco. No logré reproducir su ΔP de 1017 Pa: con N_H = 6.4, ρ = 0.7 y v_i = 17 m/s salen 647 Pa.'
      }
    };

    // Límites de las proporciones personalizadas (respecto a Dc). H = h + hc es la altura total.
    const GEOM_LIMITS = {
      a: [0.1, 1.2], b: [0.05, 0.6], De: [0.15, 0.95], S: [0.1, 3.0],
      h: [0.4, 4.0], H: [0.7, 8.0], B: [0.05, 0.9]
    };

    // Acota y valida {a, b, De, S, h, H, B}; devuelve null si falta algún valor numérico
    function sanitizeGeom(g) {
      if (!g) return null;
      const out = {};
      for (const k of Object.keys(GEOM_LIMITS)) {
        const v = Number(g[k]);
        if (!Number.isFinite(v)) return null;
        out[k] = Math.min(GEOM_LIMITS[k][1], Math.max(GEOM_LIMITS[k][0], v));
      }
      out.H = Math.max(out.H, out.h + 0.3);
      out.S = Math.min(out.S, 0.9 * out.H);
      return out;
    }

    function geomToFamily(g) {
      return { name: 'Personalizada', a: g.a, b: g.b, De: g.De, S: g.S, h: g.h, hc: g.H - g.h, B: g.B };
    }

    function familyToGeom(f) {
      return { a: f.a, b: f.b, De: f.De, S: f.S, h: f.h, H: f.h + f.hc, B: f.B };
    }

    // Avisos de diseño (no bloquean el cálculo)
    function geomWarnings(f) {
      const w = [];
      if (f.S < f.a) w.push('S/Dc < a/Dc: el buscador de vórtice no cubre la entrada y hay riesgo de cortocircuito del gas.');
      if (f.B > f.De + 1e-9) w.push('B/Dc > De/Dc: la descarga de sólidos es mayor que la salida de gas.');
      if (f.a > f.h) w.push('a/Dc > h/Dc: la entrada es más alta que la parte cilíndrica.');
      return w;
    }

    // Dc de cada ciclón que da el caudal total Q repartido en N ciclones en paralelo con la velocidad
    // de entrada vi: Q/N = vi·a·b, con a y b proporcionales a Dc
    function dcForQ(fam, Q, vi, N) {
      return Math.sqrt((Q / Math.max(1, N || 1)) / (vi * fam.a * fam.b));
    }

    // ---- Carga de sólidos ----
    // Corrección opcional por concentración de entrada (Licht): (100 − η₁)/(100 − η₂) = (C₂/C₁)^0.182, es decir,
    // la penetración (1 − η) se multiplica por (C_ref / C)^0.182. Fuente: Echeverri (2006), Ec. 23, y
    // Bahamondes (2008), Ec. 10.23, con C_ref = 2.0 g/m³ (Perry's da 2.3 g/m³ y solo curvas). Según esas fuentes
    // se usa únicamente cuando C > C_ref; por debajo no se corrige. La curva base es la de Lapple, que no
    // aparece tal cual en esas fuentes (ellas usan Leith–Licht), así que la corrección es una aproximación.
    const LOAD_EXPONENT = 0.182;
    const C_REF_DEFAULT = 2.0;      // g/m³
    const LOAD_DILUTE_MAX = 10.0;   // g/m³: límite de carga diluida que supone el modelo de Lapple

    function loadFactorFor(C_gm3, C_ref, enabled) {
      return (enabled && C_gm3 > C_ref && C_ref > 0) ? Math.pow(C_ref / C_gm3, LOAD_EXPONENT) : 1.0;
    }

    // ---- Esfericidad ----
    // Las ecuaciones de ciclones de las fuentes suponen esferas; la forma se absorbe con el diámetro de la
    // esfera que sedimenta igual. En régimen de Stokes, Perry's (Sec. 6, Ecs. 6-238 y 6-239, Pettyjohn y
    // Christiansen 1948) da u_t = K1·u_t,esfera con K1 = 0.843·log10(ψ/0.065), válido para partículas
    // isométricas con 0.670 ≤ ψ ≤ 0.906 y Re < 0.05. Como la eficiencia depende de d²·K1, el diámetro
    // equivalente es d·√K1. Fuera de ese intervalo se extrapola (y se avisa). ψ = 1 → factor 1.
    const PSI_RANGE = [0.670, 0.906];
    const PSI_MIN = 0.3;
    function shapeFactorK1(psi) {
      const p = Number(psi);
      if (!Number.isFinite(p) || p >= 1.0) return 1.0;
      return Math.min(1.0, Math.max(0.05, 0.843 * Math.log10(Math.max(PSI_MIN, p) / 0.065)));
    }
    function shapeInfo(psi) {
      const p = Number.isFinite(Number(psi)) ? Math.min(1.0, Math.max(PSI_MIN, Number(psi))) : 1.0;
      const K1 = shapeFactorK1(p);
      return { psi: p, K1, f: Math.sqrt(K1), inRange: p >= 1.0 || (p >= PSI_RANGE[0] && p <= PSI_RANGE[1]) };
    }

    // ---- Modelo de Leith y Licht (1972): Echeverri (2006) Ecs. 1, 3–11 y Bahamondes (2008) Ecs. 10.1, 10.3–10.11 ----
    // η(d) = 1 − exp[ −2·( G·T·Q·(n+1)/Dc³ )^(0.5/(n+1)) ],  T = ρp·d²/(18·μ),  n = 1 − (1 − 0.67·Dc^0.14)·(T/283)^0.3
    // G = 8·Kc/(Ka·Kb)², Kc = (Vsc + VR/2)/Dc³. Aquí todo va normalizado con Dc = 1 (G es adimensional).
    // Si el vórtice natural L = 2.3·De·(Dc²/(a·b))^(1/3) llega más abajo de H − S, se limita a H − S
    // (las fuentes solo definen VR para L < H − S).
    function leithLichtG(fam) {
      const a = fam.a, b = fam.b, De = fam.De, S = fam.S, h = fam.h, z = fam.hc, B = fam.B, H = h + z;
      const Vsc = (Math.PI / 4) * (S - a / 2) * (1 - De * De);
      let L = 2.3 * De * Math.cbrt(1 / (a * b));
      const clamped = L >= H - S;
      if (clamped) L = H - S;
      const KL = 1 - (1 - B) * ((S + L - h) / z);
      const VR = (Math.PI / 4) * (h - S) + (Math.PI / 12) * (L + S - h) * (1 + KL + KL * KL) - (Math.PI / 4) * De * De * L;
      const Kc = Vsc + VR / 2;
      return { G: (8 * Kc) / Math.pow(a * b, 2), Kc, L, KL, Vsc, VR, clamped };
    }
    function leithLichtN(Dc, T_K) {
      return Math.min(0.99, Math.max(0.01, 1 - (1 - 0.67 * Math.pow(Dc, 0.14)) * Math.pow(T_K / 283, 0.3)));
    }
    function leithLichtEta(dp_um, p) {
      const dp = dp_um * 1e-6;
      const T = (p.rho_p * dp * dp) / (18 * p.mu);
      const arg = (p.G * T * p.Q * (p.n + 1)) / Math.pow(p.Dc, 3);
      return 1 - Math.exp(-2 * Math.pow(arg, 0.5 / (p.n + 1)));
    }
    // Diámetro con η = 50 % (la curva es monótona creciente): bisección en escala logarítmica
    function leithLichtD50(p) {
      let lo = Math.log(1e-3), hi = Math.log(1e4);
      for (let k = 0; k < 60; k++) {
        const mid = 0.5 * (lo + hi);
        if (leithLichtEta(Math.exp(mid), p) < 0.5) lo = mid; else hi = mid;
      }
      return Math.exp(0.5 * (lo + hi));
    }

    // Velocidad de saltación de Kalen y Zenz (1974), según Echeverri (2006) Ecs. 15–16 y Bahamondes (2008)
    // Ecs. 10.15–10.16: Vs = 4.913·W·Kb^0.4·Dc^0.067·Vi^(2/3) / (1 − Kb)^(1/3), con Kb = b/Dc (Dc en m, Vi en m/s)
    // y W = [4 g μ (ρp − ρ) / (3 ρ²)]^(1/3). Criterios citados: máxima eficiencia en Vi ≈ 1.25·Vs;
    // por encima de Vi/Vs ≈ 1.35 hay re-arrastre del material capturado. Coeficiente 4.913 verificado
    // con los ejemplos de ambas fuentes (Vs = 35.55 y 16.38 m/s).
    const SALT_OPT = 1.25, SALT_MAX = 1.35;
    function saltationVelocity(fam, Dc, vi, rho_p, air, g) {
      const Kb = fam.b;
      const dRho = Math.max(1.0, rho_p - air.rho_g);
      const W = Math.cbrt((4.0 * (g || 9.80665) * air.mu * dRho) / (3.0 * air.rho_g * air.rho_g));
      const Vs = (4.913 * W * Math.pow(Kb, 0.4) * Math.pow(Dc, 0.067) * Math.pow(vi, 2.0 / 3.0)) / Math.cbrt(1.0 - Kb);
      const ratio = vi / Vs;
      return { W, Vs, ratio, resuspension: ratio > SALT_MAX };
    }

    // Eficiencia de Lapple η = 1/(1+(dpc/dp)²), con el factor de carga sobre la penetración (1 si no aplica)
    function etaWithLoading(dpc_um, dp_um, loadFactor) {
      const base = 1.0 / (1.0 + Math.pow(dpc_um / Math.max(1e-6, dp_um), 2));
      if (loadFactor === 1.0) return base;
      return Math.min(1.0, Math.max(0.0, 1.0 - (1.0 - base) * loadFactor));
    }

    // Distribución de tamaños de la alimentación (en masa)
    const DIST_DEFAULT = { type: 'uniform', d50: 20, sigma_g: 2.0, rows: [] };

    // Inversa de la normal estándar (Acklam, error relativo < 1.2e-9)
    function normInv(p) {
      const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
      const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
      const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
      const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
      const pl = 0.02425;
      if (p <= 0) return -8;
      if (p >= 1) return 8;
      if (p < pl) {
        const q = Math.sqrt(-2 * Math.log(p));
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
      }
      if (p > 1 - pl) {
        const q = Math.sqrt(-2 * Math.log(1 - p));
        return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
      }
      const q = p - 0.5, r = q * q;
      return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    }

    // Normaliza la distribución recibida; devuelve null si no es válida
    function sanitizeDistribution(dist) {
      if (!dist) return null;
      if (dist.type === 'uniform') return { ...DIST_DEFAULT };
      if (dist.type === 'lognormal') {
        const d50 = Number(dist.d50), sg = Number(dist.sigma_g);
        if (!Number.isFinite(d50) || !Number.isFinite(sg)) return null;
        return { type: 'lognormal', d50: Math.min(500, Math.max(0.5, d50)), sigma_g: Math.min(6, Math.max(1.05, sg)), rows: [] };
      }
      if (dist.type === 'table') {
        const rows = (dist.rows || [])
          .map(r => ({ d: Number(r.d), w: Number(r.w) }))
          .filter(r => Number.isFinite(r.d) && Number.isFinite(r.w) && r.d > 0 && r.w > 0)
          .map(r => ({ d: Math.min(1000, Math.max(0.2, r.d)), w: r.w }))
          .sort((x, y) => x.d - y.d)
          .slice(0, 40);
        if (rows.length < 2) return null;
        const tot = rows.reduce((s, r) => s + r.w, 0);
        return { type: 'table', d50: 20, sigma_g: 2.0, rows: rows.map(r => ({ d: r.d, w: r.w / tot })) };
      }
      return null;
    }

    // Número de cabezas de velocidad de Shepherd & Lapple (adimensional, K = 16)
    function velocityHeads(fam) {
      return 16.0 * (fam.a * fam.b) / (fam.De * fam.De);
    }

    // Diámetro de corte de Lapple (con corrección opcional de Schiller–Naumann).
    // Única fuente para el simulador y para la recomendación del escáner.
    function cutSize(fam, Dc, vi, rho_p, air, reCorrection) {
      const a = fam.a * Dc, b = fam.b * Dc;
      const Ne = (fam.h * Dc + 0.5 * fam.hc * Dc) / a;
      const dRho = Math.max(1.0, rho_p - air.rho_g);
      const dpc_stokes_m = Math.sqrt((9.0 * air.mu * b) / (2.0 * Math.PI * Ne * vi * dRho));
      // Velocidad radial relativa requerida para recorrer b/2 en el tiempo de residencia
      const ur_req = (b * vi) / (2.0 * Math.PI * Dc * Ne);
      const Re_cut = (air.rho_g * ur_req * dpc_stokes_m) / air.mu;
      const snFactorCut = reCorrection ? Math.sqrt(1.0 + 0.15 * Math.pow(Re_cut, 0.687)) : 1.0;
      return { Ne, dpc_stokes_m, Re_cut, snFactorCut, dpc_m: dpc_stokes_m * snFactorCut };
    }

    const MATERIALS = [
      { group: 'agro', name: 'Ceniza de bagazo / Biomasa seca', rho: 500, range: '450–650', use: 'Calderas bagaceras e ingenios azucareros (NFPA 68)' },
      { group: 'agro', name: 'Harina de almidón / Polvo orgánico', rho: 1450, range: '1400–1550', use: 'Secadores por atomización (Spray Dryers) en industria alimentaria' },
      { group: 'chem', name: 'Carbón activado / Coque de petróleo', rho: 1500, range: '1350–1650', use: 'Recuperación de finos en gasificadores y hornos' },
      { group: 'chem', name: 'Catalizador FCC (Zeolita/Alúmina)', rho: 2400, range: '2200–2600', use: 'Ciclones primarios y secundarios de reactores FCC' },
      { group: 'min', name: 'Arena de sílice / Cuarzo (McCabe 7.8)', rho: 2650, range: '2600–2680', use: 'Caso base industrial de separación gas-sólido a alta temperatura' },
      { group: 'min', name: 'Caliza / Clínker de cemento', rho: 2710, range: '2700–3150', use: 'Precalentadores ciclónicos de hornos rotatorios de cemento' },
      { group: 'min', name: 'Alúmina calcinada (Al₂O₃)', rho: 3950, range: '3900–4000', use: 'Calcinadores fluidizados Lurgi / plantas metalúrgicas' },
      { group: 'min', name: 'Barita (Sulfato de bario)', rho: 4500, range: '4400–4550', use: 'Molienda de lodos de perforación petrolera' },
      { group: 'min', name: 'Magnetita (Óxido de hierro)', rho: 5150, range: '5100–5200', use: 'Plantas de sinterización y peletización siderúrgica' },
      { group: 'min', name: 'Galena (Sulfuro de plomo)', rho: 7500, range: '7400–7600', use: 'Concentración neumática y fundición de minerales densos' }
    ];

    const MATERIAL_GROUPS = {
      agro: 'Agroindustria y Biomasa',
      chem: 'Procesos Químicos y Catalizadores',
      min: 'Minerales, Sílice y Metalurgia'
    };

    const D_MIN_UM = 1.0;
    const D_MAX_UM = 55.0;

    // Propiedades del aire a 1 atm: tabla A-15 de Çengel (misma que Documents/propiedades_aire.m),
    // interpolación lineal; fuera del rango se usan los valores extremos, igual que en el .m.
    // La densidad se corrige con la presión absoluta de operación como gas ideal (ρ ∝ P a T constante);
    // la viscosidad no se corrige: en un gas a presiones moderadas depende solo de la temperatura.
    const AIR_T   = [-150, -100, -50, -40, -30, -20, -10, 0, 5, 10, 15, 20, 25, 30,
      35, 40, 45, 50, 60, 70, 80, 90, 100, 120, 140, 160, 180, 200,
      250, 300, 350, 400, 450, 500, 600, 700, 800, 900, 1000, 1500, 2000];
    const AIR_RHO = [2.866, 2.038, 1.582, 1.514, 1.451, 1.394, 1.341, 1.292, 1.269,
      1.246, 1.225, 1.204, 1.184, 1.164, 1.145, 1.127, 1.109, 1.092,
      1.059, 1.028, 0.9994, 0.9718, 0.9458, 0.8977, 0.8542, 0.8148,
      0.7788, 0.7459, 0.6746, 0.6158, 0.5664, 0.5243, 0.4880, 0.4565,
      0.4042, 0.3627, 0.3289, 0.3008, 0.2772, 0.1990, 0.1553];
    const AIR_MU  = [8.636e-6, 1.189e-5, 1.474e-5, 1.527e-5, 1.579e-5, 1.630e-5,
      1.680e-5, 1.729e-5, 1.754e-5, 1.778e-5, 1.802e-5, 1.825e-5,
      1.849e-5, 1.872e-5, 1.895e-5, 1.918e-5, 1.941e-5, 1.963e-5,
      2.008e-5, 2.052e-5, 2.096e-5, 2.139e-5, 2.181e-5, 2.264e-5,
      2.345e-5, 2.420e-5, 2.504e-5, 2.577e-5, 2.760e-5, 2.934e-5,
      3.101e-5, 3.261e-5, 3.415e-5, 3.563e-5, 3.846e-5, 4.111e-5,
      4.362e-5, 4.600e-5, 4.826e-5, 5.817e-5, 6.630e-5];

    function interpAir(T_C, ys) {
      const n = AIR_T.length;
      if (T_C <= AIR_T[0]) return ys[0];
      if (T_C >= AIR_T[n - 1]) return ys[n - 1];
      let i = 0;
      while (T_C > AIR_T[i + 1]) i++;
      const f = (T_C - AIR_T[i]) / (AIR_T[i + 1] - AIR_T[i]);
      return ys[i] + f * (ys[i + 1] - ys[i]);
    }

    const P_ATM_KPA = 101.325;
    function airProps(T_C, P_kPa) {
      const P = Number.isFinite(P_kPa) && P_kPa > 0 ? P_kPa : P_ATM_KPA;
      const rho_g = interpAir(T_C, AIR_RHO) * (P / P_ATM_KPA);
      const mu = interpAir(T_C, AIR_MU);
      return { T_K: T_C + 273.15, P_kPa: P, rho_g, mu, nu: mu / rho_g };
    }

    // Solución por bisección de u * (1 + 0.15 * Re_p^0.687) = u_Stokes
    function solveSchillerNaumann(u_stokes, dp_m, rho_g, mu) {
      let lo = 0.0, hi = u_stokes;
      for (let k = 0; k < 24; k++) {
        const mid = 0.5 * (lo + hi);
        const Re_m = (rho_g * mid * dp_m) / mu;
        const f = mid * (1.0 + 0.15 * Math.pow(Re_m, 0.687));
        if (f < u_stokes) lo = mid; else hi = mid;
      }
      return 0.5 * (lo + hi);
    }

    // Cinemática de partícula (gravitatoria y centrífuga en la pared)
    function particleKinematics(dp_m, state, model) {
      const g = state.g;
      const dRho = Math.max(1.0, state.rho_p - model.rho_g);
      const mu = model.mu;
      const ut_g_stokes = (dp_m * dp_m * dRho * g) / (18.0 * mu);
      const ut_r_stokes = ut_g_stokes * model.G_wall;

      if (!state.reCorrection) {
        const Rep_g = (model.rho_g * ut_g_stokes * dp_m) / mu;
        const Rep = (model.rho_g * ut_r_stokes * dp_m) / mu;
        return {
          ut_g: ut_g_stokes,
          ut_r: ut_r_stokes,
          ut_g_stokes,
          ut_r_stokes,
          Rep_g,
          Rep,
          G_eff: ut_r_stokes / Math.max(1e-12, ut_g_stokes)
        };
      }

      const ut_g = solveSchillerNaumann(ut_g_stokes, dp_m, model.rho_g, mu);
      const ut_r = solveSchillerNaumann(ut_r_stokes, dp_m, model.rho_g, mu);
      const Rep_g = (model.rho_g * ut_g * dp_m) / mu;
      const Rep = (model.rho_g * ut_r * dp_m) / mu;
      return {
        ut_g,
        ut_r,
        ut_g_stokes,
        ut_r_stokes,
        Rep_g,
        Rep,
        G_eff: ut_r / Math.max(1e-12, ut_g)
      };
    }

    // Claves de URL compartidas con js/cyclone-engine.js (ar.html): fam, vi, dc, t, p (kPa, solo si no es 1 atm), rho, cut, dis, rc, feed (~), psi,
    // q (caudal m³/s, activa el modo Q), geo (a~b~De~S~h~H~B de la familia personalizada), dist (ln~d50~σg | tb~d:w~d:w…)
    const LIMITS = { vi: [3, 35], Dc: [0.1, 3.0], T_C: [0, 800], P_kPa: [50, 200], rho_p: [400, 8500], Q: [0.001, 100], N: [1, 16], eta_fan: [0.1, 1.0], eta_motor: [0.1, 1.0], solidsValue: [0, 100000], C_ref: [0.01, 100], sphericity: [PSI_MIN, 1.0] };
    const ETA_FAN_DEFAULT = 0.72, ETA_MOTOR_DEFAULT = 0.92;
    const MAX_FEED = 150;
    const GEOM_KEYS = ['a', 'b', 'De', 'S', 'h', 'H', 'B'];

    function encodeConfig(state, customFeed) {
      const q = new URLSearchParams();
      q.set('fam', state.family);
      if (state.family === 'custom') {
        const g = familyToGeom(FAMILIES.custom);
        q.set('geo', GEOM_KEYS.map(k => String(Math.round(g[k] * 1e4) / 1e4)).join('~'));
      }
      if (state.inputMode === 'Q' && Number.isFinite(state.Q)) q.set('q', String(state.Q));
      if (state.solidsValue > 0) {
        q.set('sm', state.solidsMode === 'mass' ? 'm' : 'c');
        q.set('sv', String(state.solidsValue));
      }
      if (state.loadCorr) { q.set('lc', '1'); q.set('cr', String(state.C_ref)); }
      if (state.nParallel > 1) q.set('n', String(state.nParallel));
      if (state.effModel === 'leith') q.set('mod', 'll');
      if (Number.isFinite(state.sphericity) && state.sphericity < 1) q.set('psm', String(state.sphericity));
      if (state.eta_fan !== undefined && state.eta_fan !== ETA_FAN_DEFAULT) q.set('ef', String(state.eta_fan));
      if (state.eta_motor !== undefined && state.eta_motor !== ETA_MOTOR_DEFAULT) q.set('em', String(state.eta_motor));
      const dist = state.distribution;
      if (dist && dist.type === 'lognormal') q.set('dist', `ln~${dist.d50}~${dist.sigma_g}`);
      else if (dist && dist.type === 'table' && dist.rows.length) {
        q.set('dist', 'tb~' + dist.rows.map(r => `${Math.round(r.d * 1e3) / 1e3}:${Math.round(r.w * 1e5) / 1e5}`).join('~'));
      }
      q.set('vi', String(state.vi));
      q.set('dc', String(state.Dc));
      q.set('t', String(state.T_C));
      if (Number.isFinite(state.P_kPa) && state.P_kPa !== P_ATM_KPA) q.set('p', String(state.P_kPa));
      q.set('rho', String(Math.round(state.rho_p)));
      q.set('cut', state.cutaway ? '1' : '0');
      q.set('dis', state.dispersion ? '1' : '0');
      q.set('rc', state.reCorrection ? '1' : '0');
      if (customFeed && customFeed.active && customFeed.diameters_um && customFeed.diameters_um.length) {
        const src = customFeed.diameters_um;
        const n = Math.min(MAX_FEED, src.length);
        const pick = [];
        for (let i = 0; i < n; i++) pick.push(src[Math.min(src.length - 1, Math.floor((i + 0.5) * src.length / n))].toFixed(1));
        q.set('feed', pick.join('~'));
        q.set('psi', (customFeed.sphericity || 1).toFixed(2));
      }
      return q.toString();
    }

    // Acepta también las claves antiguas (Dc, T, disp, re, d) para no romper enlaces ya guardados
    function decodeConfig(searchStr) {
      const q = new URLSearchParams(searchStr || '');
      const get = (...keys) => { for (const k of keys) if (q.has(k)) return q.get(k); return null; };
      const state = {};
      const num = (keys, name) => {
        const raw = get(...keys);
        if (raw === null) return;
        const v = parseFloat(raw);
        if (!Number.isFinite(v)) return;
        state[name] = Math.min(LIMITS[name][1], Math.max(LIMITS[name][0], v));
      };
      const fam = q.get('fam');
      if (fam && fam !== 'custom' && FAMILIES[fam]) state.family = fam;
      if (fam === 'custom') {
        const geom = sanitizeGeom(Object.fromEntries((get('geo') || '').split('~').map((v, i) => [GEOM_KEYS[i], parseFloat(v)])));
        if (geom) { state.family = 'custom'; state.geom = geom; }
      }
      num(['vi'], 'vi'); num(['dc', 'Dc'], 'Dc'); num(['t', 'T'], 'T_C'); num(['p'], 'P_kPa'); num(['rho'], 'rho_p');
      if (get('q') !== null) {
        const Qv = parseFloat(get('q'));
        if (Number.isFinite(Qv)) { state.Q = Math.min(LIMITS.Q[1], Math.max(LIMITS.Q[0], Qv)); state.inputMode = 'Q'; }
      }
      if (get('mod') === 'll') state.effModel = 'leith';
      num(['psm'], 'sphericity');
      if (get('n') !== null) {
        const nv = parseInt(get('n'), 10);
        if (Number.isFinite(nv)) state.nParallel = Math.min(LIMITS.N[1], Math.max(LIMITS.N[0], nv));
      }
      num(['ef'], 'eta_fan'); num(['em'], 'eta_motor');
      if (get('sv') !== null) {
        num(['sv'], 'solidsValue');
        if (state.solidsValue !== undefined) state.solidsMode = get('sm') === 'm' ? 'mass' : 'conc';
      }
      if (get('lc') === '1') {
        state.loadCorr = true;
        num(['cr'], 'C_ref');
      }
      const rawDist = get('dist');
      if (rawDist) {
        const p = rawDist.split('~');
        let dist = null;
        if (p[0] === 'ln') dist = { type: 'lognormal', d50: parseFloat(p[1]), sigma_g: parseFloat(p[2]) };
        else if (p[0] === 'tb') dist = { type: 'table', rows: p.slice(1).map(s => { const [d, w] = s.split(':'); return { d: parseFloat(d), w: parseFloat(w) }; }) };
        dist = sanitizeDistribution(dist);
        if (dist) state.distribution = dist;
      }
      const flag = (keys, name) => { const v = get(...keys); if (v !== null) state[name] = v === '1'; };
      flag(['cut'], 'cutaway'); flag(['dis', 'disp'], 'dispersion'); flag(['rc', 're'], 'reCorrection');

      let feed = null;
      const rawFeed = get('feed', 'd');
      if (rawFeed !== null) {
        const arr = rawFeed.split(/[~,]/).map(parseFloat).filter(v => Number.isFinite(v) && v > 0 && v < 5000).slice(0, MAX_FEED);
        if (arr.length >= 3) {
          const psi = parseFloat(q.get('psi'));
          feed = { diameters_um: arr, sphericity: Number.isFinite(psi) ? Math.min(1, Math.max(0.4, psi)) : 1.0 };
        }
      }
      return { state, feed };
    }

    // Recomendación de diseño para una muestra escaneada.
    // Objetivo: η ≥ 90 % en d50·√K1(ψ) (diámetro equivalente, ver shapeFactorK1) según la curva de Lapple, η = 1/(1+(dpc/d)²) ⇒ dpc ≤ d/3.
    // Recorre familias y diámetros en orden de preferencia y, dentro de la ventana práctica de v_i,
    // toma la menor velocidad que cumple (menor ΔP y erosión). Si nada cumple, devuelve el mejor
    // diseño alcanzable con meets = false, para no afirmar una captura que no se logra.
    const REC_VI = [10, 22];
    const REC_ETA = 0.90;
    const REC_DC_MIN = 0.25;
    function recommendDesign(opts) {
      const d = Math.max(0.1, opts.d50_eq_um);
      const air = airProps(opts.T_C, opts.P_kPa);
      const families = d < 14 ? ['stairmand', 'swift_he'] : ['lapple', 'stairmand', 'swift_he'];
      const Dc0 = d < 12 ? 0.45 : 0.60;
      const DcList = [0.60, 0.45, 0.35, REC_DC_MIN].filter(x => x <= Dc0);
      let best = null;
      for (const Dc of DcList) {
        for (const family of families) {
          const fam = FAMILIES[family];
          for (let k = 0; REC_VI[0] + 0.5 * k <= REC_VI[1]; k++) {
            const vi = REC_VI[0] + 0.5 * k;
            const c = cutSize(fam, Dc, vi, opts.rho_p, air, opts.reCorrection);
            const dpc_um = c.dpc_m * 1e6;
            const r = {
              family, Dc, vi, Ne: c.Ne, dpc_um,
              eta: 1.0 / (1.0 + Math.pow(dpc_um / d, 2)),
              dP_Pa: 0.5 * air.rho_g * vi * vi * velocityHeads(fam)
            };
            if (r.eta >= REC_ETA) return { ...r, meets: true, dpcReq_um: d / 3, etaTarget: REC_ETA, viRange: REC_VI };
            if (!best || r.eta > best.eta) best = r;
          }
        }
      }
      return { ...best, meets: false, dpcReq_um: d / 3, etaTarget: REC_ETA, viRange: REC_VI };
    }

    class Simulation {
      constructor(opts) {
        this.count = (opts && opts.count) || 520;
        this.EVENT_WINDOW = 360;
        this.state = {
          family: 'lapple',
          vi: 16.0,
          Dc: 0.60,
          T_C: 150.0,
          P_kPa: P_ATM_KPA,           // presión absoluta de operación (kPa): corrige la densidad del gas
          rho_p: 2650,
          g: 9.80665,
          cutaway: true,
          dispersion: false,
          reCorrection: true,
          inputMode: 'vi',            // 'vi': se fija la velocidad de entrada · 'Q': se fija el caudal TOTAL (m³/s)
          Q: 1.0,
          nParallel: 1,               // ciclones idénticos en paralelo: cada uno maneja Q/N
          eta_fan: ETA_FAN_DEFAULT,   // eficiencia del ventilador
          eta_motor: ETA_MOTOR_DEFAULT, // eficiencia del motor
          effModel: 'lapple',         // modelo de eficiencia: 'lapple' (curva de Lapple) · 'leith' (Leith y Licht)
          solidsMode: 'conc',         // 'conc': concentración de entrada (g/m³) · 'mass': flujo másico total (kg/h)
          solidsValue: 0,             // 0 = sin dato de carga
          loadCorr: false,            // corrección opcional por carga (tipo Licht)
          C_ref: C_REF_DEFAULT,       // g/m³: concentración de referencia de la corrección (2.0 según las fuentes)
          sphericity: 1.0,            // ψ manual de las distribuciones propias (el sólido escaneado usa la suya)
          distribution: { ...DIST_DEFAULT }
        };
        this.customFeed = { active: false, diameters_um: [], sphericity: 1.0 };
        this.events = [];
        this.particles = [];
        this.tracers = [];
        this.held = true;
        this.elapsed = 0;
        this._computeModel();
        this._initParticles();
        this._initTracers();
      }

      _computeModel() {
        const s = this.state;
        const fam = FAMILIES[s.family] || FAMILIES.lapple;
        const air = airProps(s.T_C, s.P_kPa);
        const Dc = s.Dc;
        const Rc = Dc * 0.5;
        const a = fam.a * Dc;
        const b = fam.b * Dc;
        const De = fam.De * Dc;
        const S = fam.S * Dc;
        const h = fam.h * Dc;
        const hc = fam.hc * Dc;
        const H = h + hc;
        const B = fam.B * Dc;

        // Modo caudal: Q es el caudal TOTAL, repartido entre N ciclones: v_i = (Q/N) / (a·b).
        // El estado refleja siempre la velocidad efectiva.
        const N = Math.max(1, Math.round(s.nParallel || 1));
        if (s.inputMode === 'Q') s.vi = (s.Q / N) / (a * b);
        const Q_unit = s.vi * a * b;     // caudal de cada ciclón
        const Q = Q_unit * N;            // caudal total del sistema
        const ac_wall = (s.vi * s.vi) / Rc;
        const G_wall = ac_wall / s.g;

        const cs = cutSize(fam, Dc, s.vi, s.rho_p, air, s.reCorrection);
        const { Ne, dpc_stokes_m, Re_cut, snFactorCut } = cs;
        const dpc_lapple_um = cs.dpc_m * 1e6;
        const dpc_stokes_um = dpc_stokes_m * 1e6;
        // Modelo de eficiencia: 'lapple' (curva de Lapple, por defecto) o 'leith' (Leith y Licht).
        // Con Leith–Licht, «dpc» es el tamaño con η = 50 % de esa curva (para clasificar y mostrar).
        const useLL = s.effModel === 'leith';
        let ll = null;
        if (useLL) {
          const gg = leithLichtG(fam);
          ll = { ...gg, n: leithLichtN(Dc, air.T_K), Q: Q_unit, Dc, rho_p: s.rho_p, mu: air.mu };
          ll.d50_um = leithLichtD50(ll);
        }
        const dpc_um = useLL ? ll.d50_um : dpc_lapple_um;
        const dpc_m = dpc_um * 1e-6;

        // Caída de presión (Shepherd & Lapple)
        const NH = velocityHeads(fam);
        const dP_Pa = 0.5 * air.rho_g * s.vi * s.vi * NH;
        const dP_mmH2O = dP_Pa / 9.80665;
        // Potencia: el ΔP es el de un ciclón (en paralelo no se suma) y el caudal es el total
        const eta_fan = s.eta_fan, eta_motor = s.eta_motor;
        const W_hid_kW = (Q * dP_Pa) / 1000.0;           // hidráulica (fluido)
        const W_brake_kW = W_hid_kW / eta_fan;            // al eje del ventilador (freno)
        const W_elec_kW = W_brake_kW / eta_motor;         // eléctrica en bornes del motor

        // Exponente de vórtice de Rankine (Alexander)
        const n_rankine = Math.max(0.45, Math.min(0.82, 1.0 - (1.0 - 0.67 * Math.pow(Dc, 0.14)) * Math.pow(air.T_K / 283.0, 0.3)));

        // Fracciones teóricas con conservación exacta de probabilidad (th0 + th1 + th2 = 1.0)
        // Capturados gruesos: d >= max(2.4·dpc, dpc+6) (η >= ~85 %); capturados medios y finos: d < cutHigh.
        // La tercera fracción (th2) es la fuga total por el vortex finder, de cualquier tamaño.
        // El tope de cutHigh solo aplica a la alimentación uniforme 1–55 µm (con distribución propia no hay tope)
        const bounded = this._usesBoundedFeed();
        const cutHigh = Math.min(bounded ? D_MAX_UM - 2 : Infinity, Math.max(dpc_um * 2.4, dpc_um + 6));
        const cutLow = dpc_um;

        // Carga de sólidos. Modo 'conc': C (g/m³, a condiciones de operación) → flujo másico = C·Q.
        // Modo 'mass': flujo másico total fijo (kg/h) → C = W/Q (cambia si cambia el caudal).
        const Q_m3h = Q * 3600.0;
        const solidsOn = s.solidsValue > 0;
        let C_in = 0, W_in = 0;
        if (solidsOn) {
          if (s.solidsMode === 'mass') { W_in = s.solidsValue; C_in = (W_in * 1000.0) / Q_m3h; }
          else { C_in = s.solidsValue; W_in = (C_in * Q_m3h) / 1000.0; }
        }
        const loadFactor = loadFactorFor(C_in, s.C_ref, s.loadCorr);
        // Eficiencia base (sin carga) del modelo elegido, y con la corrección de carga sobre la penetración
        const etaBaseAt = dp => {
          const d = Math.max(0.2, dp);
          return useLL ? leithLichtEta(d, ll) : 1.0 / (1.0 + Math.pow(dpc_um / d, 2));
        };
        const etaAt = dp => {
          const base = etaBaseAt(dp);
          return loadFactor === 1.0 ? base : Math.min(1.0, Math.max(0.0, 1.0 - (1.0 - base) * loadFactor));
        };

        const scanned = this._hasScannedFeed();
        let th0 = 0, th1 = 0, th2 = 0, mNum = 0, mDen = 0;
        for (const { d: dp, w } of this._feedSamples()) {
          const eta = etaAt(dp);
          if (dp >= cutHigh) {
            th0 += w * eta;         // Grueso capturado
            th2 += w * (1.0 - eta); // Fracción de grueso que escapa
          } else {
            th1 += w * eta;         // Medio o fino capturado
            th2 += w * (1.0 - eta); // Medio o fino que escapa por Vortex Finder
          }
          // Eficiencia en masa: las distribuciones propias ya son másicas; el sólido escaneado cuenta
          // partículas, así que se pondera por d³ (esferas de igual densidad)
          const mw = scanned ? w * dp * dp * dp : w;
          mNum += mw * eta; mDen += mw;
        }
        const sumTh = Math.max(1e-6, th0 + th1 + th2);
        const eta_mass = mDen > 0 ? mNum / mDen : 0;

        // Balance de masa del sistema (los N ciclones son idénticos, todos con la misma η)
        const W_cap = eta_mass * W_in, W_loss = W_in - W_cap;
        const C_out_mgm3 = (1.0 - eta_mass) * C_in * 1000.0;
        const loadWarn = [];
        if (solidsOn && C_in > LOAD_DILUTE_MAX) loadWarn.push(`C = ${C_in.toFixed(1)} g/m³ supera ${LOAD_DILUTE_MAX} g/m³: fuera de la carga diluida que supone el modelo de Lapple.`);
        if (solidsOn && s.loadCorr && C_in <= s.C_ref) loadWarn.push(`C ≤ C_ref (${s.C_ref} g/m³): no se aplica corrección por carga (las fuentes la usan solo para C > C_ref).`);
        if (solidsOn && s.loadCorr && C_in / s.C_ref > 10) loadWarn.push('La concentración está a más de 10× de la de referencia: la corrección por carga extrapola.');
        const sal = saltationVelocity(fam, Dc, s.vi, s.rho_p, air, s.g);

        this.model = {
          fam, Dc, Rc, a, b, De, S, h, hc, H, B,
          rho_g: air.rho_g, mu: air.mu, T_K: air.T_K, P_kPa: air.P_kPa,
          N, Q, Q_m3h: Q * 3600.0, Q_unit, Q_unit_m3h: Q_unit * 3600.0,
          Ne, ac_wall, G_wall,
          dpc_m, dpc_um, dpc_stokes_um, Re_cut, snFactorCut,
          cutHigh, cutLow,
          NH, dP_Pa, dP_mmH2O, W_hid_kW, W_brake_kW, W_elec_kW, eta_fan, eta_motor, n_rankine,
          theory: [th0 / sumTh, th1 / sumTh, th2 / sumTh],
          etaAt, etaBaseAt, loadFactor, eta_mass, sal,
          effModel: useLL ? 'leith' : 'lapple', dpc_lapple_um, ll,
          shape: this._shape(),
          solids: { on: solidsOn, C_in, W_in, W_cap, W_loss, C_out_mgm3, warn: loadWarn }
        };

        const scale3D = 3.2 / Dc;
        this.geo = {
          scale: scale3D,
          Rc: Rc * scale3D,
          Re: (De * 0.5) * scale3D,
          Rb: (B * 0.5) * scale3D,
          a: a * scale3D,
          b: b * scale3D,
          S: S * scale3D,
          h: h * scale3D,
          hc: hc * scale3D,
          H: H * scale3D,
          yTop: 4.2,
          yCylBot: 4.2 - h * scale3D,
          yConeBot: 4.2 - (h + hc) * scale3D,
          yHopperBot: 4.2 - (h + hc) * scale3D - 1.5
        };
      }

      _hasScannedFeed() {
        return this.customFeed.active && this.customFeed.diameters_um.length > 0;
      }

      // true cuando la alimentación está acotada a 1–55 µm (uniforme o sólido escaneado)
      _usesBoundedFeed() {
        return this._hasScannedFeed() || this.state.distribution.type === 'uniform';
      }

      // Esfericidad activa: la del sólido escaneado si lo hay; si no, la manual del modo ejercicio
      _shape() {
        return shapeInfo(this._hasScannedFeed() ? this.customFeed.sphericity : this.state.sphericity);
      }

      // Diámetro EQUIVALENTE (µm) para el cuantil u de la alimentación activa: d·√K1(ψ). El sólido escaneado
      // tiene prioridad; la distribución propia es en masa, así que la fracción capturada es la eficiencia másica.
      _sampleDiameter(u) {
        const f = this._shape().f;
        if (this._hasScannedFeed()) {
          const arr = this.customFeed.diameters_um;
          const idx = Math.min(arr.length - 1, Math.floor(u * arr.length));
          return arr[idx] * f;
        }
        const dist = this.state.distribution;
        if (dist.type === 'lognormal') {
          const p = Math.min(1 - 1e-9, Math.max(1e-9, u));
          return f * Math.min(1000, Math.max(0.2, dist.d50 * Math.exp(Math.log(dist.sigma_g) * normInv(p))));
        }
        if (dist.type === 'table') {
          let acc = 0;
          for (const r of dist.rows) { acc += r.w; if (u <= acc + 1e-12) return f * r.d; }
          return f * dist.rows[dist.rows.length - 1].d;
        }
        return f * (D_MIN_UM + u * (D_MAX_UM - D_MIN_UM));
      }

      // Muestras ponderadas {d, w} para las fracciones teóricas (w suma 1); d es el diámetro equivalente
      _feedSamples() {
        const dist = this.state.distribution;
        if (!this._hasScannedFeed() && dist.type === 'table') { const f = this._shape().f; return dist.rows.map(r => ({ d: f * r.d, w: r.w })); }
        const n = (!this._hasScannedFeed() && dist.type === 'lognormal') ? 400 : 120;
        const out = [];
        for (let i = 0; i < n; i++) out.push({ d: this._sampleDiameter((i + 0.5) / n), w: 1.0 / n });
        return out;
      }

      _classifyDp(dp_um) {
        const m = this.model;
        if (dp_um >= m.cutHigh) return 0; // Grueso
        if (dp_um >= m.cutLow) return 1;  // Medio
        return 2;                         // Fino
      }

      _initParticles() {
        this.particles = [];
        for (let i = 0; i < this.count; i++) {
          const p = { x: 0, y: 0, z: 0, r: 1, theta: 0, vy: 0, d: 20, cls: 0, rad: 0.08, state: 'held', wait: (i / this.count) * 4.5 };
          this._resetParticle(p, true);
          this.particles.push(p);
        }
      }

      _resetParticle(p, initialHold) {
        const g = this.geo, m = this.model;
        const u = Math.random();
        p.d = this._sampleDiameter(u);
        p.cls = this._classifyDp(p.d);
        p.rad = Math.max(0.055, Math.min(0.145, 0.048 + (p.d / D_MAX_UM) * 0.095));

        let eff = m.etaAt(Math.max(0.25, p.d));
        if (this.state.dispersion) {
          eff = Math.max(0.02, Math.min(0.98, eff + (Math.random() - 0.5) * 0.28));
        }
        p.willCapture = (Math.random() < eff);

        p.theta = -Math.PI * 0.5;
        p.r = g.Rc - g.b * (0.15 + 0.75 * Math.random());
        p.y = g.yTop - g.a * (0.15 + 0.70 * Math.random());
        p.inletProgress = 0;
        p.state = initialHold ? 'held' : 'inlet';
        this._syncCartesian(p);
      }

      _syncCartesian(p) {
        const g = this.geo;
        if (p.state === 'held' || p.state === 'inlet') {
          const xStart = -g.Rc - 2.6;
          const xEnd = 0;
          const lx = xStart + p.inletProgress * (xEnd - xStart);
          const lz = g.Rc - g.b * 0.5;
          p.x = lx;
          p.z = lz;
        } else {
          p.x = p.r * Math.cos(p.theta);
          p.z = p.r * Math.sin(p.theta);
        }
      }

      _initTracers() {
        this.tracers = [];
        const T = 80;
        for (let i = 0; i < T; i++) {
          this.tracers.push({
            s: i / T,
            inner: i >= T * 0.58,
            x: 0, y: 0, z: 0
          });
        }
        this._updateTracers(0);
      }

      _updateTracers(dt) {
        const g = this.geo;
        const speed = 0.14 * (this.state.vi / 16.0);
        for (const t of this.tracers) {
          t.s = (t.s + dt * speed) % 1.0;
          if (!t.inner) {
            const y = g.yTop - 0.3 - t.s * (g.H - 0.4);
            const wallR = y >= g.yCylBot
              ? g.Rc * 0.88
              : (g.Rb + (g.Rc - g.Rb) * ((y - g.yConeBot) / Math.max(0.1, g.hc))) * 0.88;
            const ang = t.s * Math.PI * 2.0 * this.model.Ne;
            t.x = wallR * Math.cos(ang);
            t.y = y;
            t.z = wallR * Math.sin(ang);
          } else {
            const y = g.yConeBot + 0.4 + t.s * (g.H + 0.6);
            const coreR = g.Re * 0.52;
            const ang = t.s * Math.PI * 2.0 * (this.model.Ne * 1.15);
            t.x = coreR * Math.cos(ang);
            t.y = y;
            t.z = coreR * Math.sin(ang);
          }
        }
      }

      loadHopper() {
        this.events = [];
        this.elapsed = 0;
        this.held = true;
        this.particles.forEach((p, idx) => {
          this._resetParticle(p, true);
          p.wait = (idx / this.count) * 3.8;
        });
      }

      release() {
        this.held = false;
        this.particles.forEach(p => {
          if (p.state === 'held') p.state = 'inlet';
        });
      }

      setCustomFeed(diameters_um, sphericity) {
        this.customFeed = {
          active: true,
          diameters_um: diameters_um.slice(),
          sphericity: sphericity || 1.0
        };
        this._computeModel();
      }

      clearCustomFeed() {
        this.customFeed = { active: false, diameters_um: [], sphericity: 1.0 };
        this._computeModel();
      }

      setParams(partial) {
        let geomChanged = false;
        // Proporciones personalizadas: reemplazan FAMILIES.custom y activan esa familia
        if (partial.geom !== undefined) {
          const g = sanitizeGeom(partial.geom);
          if (g) {
            FAMILIES.custom = geomToFamily(g);
            this.state.family = 'custom';
            geomChanged = true;
          }
        }
        if (partial.family !== undefined && partial.family !== this.state.family && FAMILIES[partial.family]) {
          this.state.family = partial.family;
          geomChanged = true;
        }
        // Modo de entrada: fijar vi o fijar Q. Tocar vi/Q sin indicar el modo cambia al modo correspondiente.
        if (partial.Q !== undefined && Number.isFinite(partial.Q)) {
          this.state.Q = Math.min(LIMITS.Q[1], Math.max(LIMITS.Q[0], partial.Q));
          if (partial.inputMode === undefined) this.state.inputMode = 'Q';
        }
        if (partial.vi !== undefined && partial.inputMode === undefined) this.state.inputMode = 'vi';
        if (partial.inputMode === 'vi' || partial.inputMode === 'Q') {
          if (partial.inputMode === 'Q' && this.state.inputMode !== 'Q' && partial.Q === undefined) {
            this._computeModel();                   // toma el caudal actual como punto de partida
            this.state.Q = this.model.Q;
          }
          this.state.inputMode = partial.inputMode;
        }
        if (partial.nParallel !== undefined && Number.isFinite(partial.nParallel)) {
          this.state.nParallel = Math.min(LIMITS.N[1], Math.max(LIMITS.N[0], Math.round(partial.nParallel)));
        }
        if (partial.eta_fan !== undefined && Number.isFinite(partial.eta_fan)) {
          this.state.eta_fan = Math.min(LIMITS.eta_fan[1], Math.max(LIMITS.eta_fan[0], partial.eta_fan));
        }
        if (partial.eta_motor !== undefined && Number.isFinite(partial.eta_motor)) {
          this.state.eta_motor = Math.min(LIMITS.eta_motor[1], Math.max(LIMITS.eta_motor[0], partial.eta_motor));
        }
        if (partial.solidsMode === 'conc' || partial.solidsMode === 'mass') this.state.solidsMode = partial.solidsMode;
        if (partial.effModel === 'lapple' || partial.effModel === 'leith') this.state.effModel = partial.effModel;
        if (partial.sphericity !== undefined && Number.isFinite(partial.sphericity)) {
          this.state.sphericity = Math.min(LIMITS.sphericity[1], Math.max(LIMITS.sphericity[0], partial.sphericity));
        }
        if (partial.solidsValue !== undefined && Number.isFinite(partial.solidsValue)) {
          this.state.solidsValue = Math.min(LIMITS.solidsValue[1], Math.max(LIMITS.solidsValue[0], partial.solidsValue));
        }
        if (partial.loadCorr !== undefined) this.state.loadCorr = !!partial.loadCorr;
        if (partial.C_ref !== undefined && Number.isFinite(partial.C_ref)) {
          this.state.C_ref = Math.min(LIMITS.C_ref[1], Math.max(LIMITS.C_ref[0], partial.C_ref));
        }
        if (partial.distribution !== undefined) {
          const dist = sanitizeDistribution(partial.distribution);
          if (dist) this.state.distribution = dist;
        }
        if (partial.Dc !== undefined && partial.Dc !== this.state.Dc) {
          this.state.Dc = partial.Dc;
          geomChanged = true;
        }
        if (partial.cutaway !== undefined && partial.cutaway !== this.state.cutaway) {
          this.state.cutaway = partial.cutaway;
          geomChanged = true;
        }
        if (partial.vi !== undefined) this.state.vi = partial.vi;
        if (partial.T_C !== undefined) this.state.T_C = partial.T_C;
        if (partial.P_kPa !== undefined && Number.isFinite(partial.P_kPa)) {
          this.state.P_kPa = Math.min(LIMITS.P_kPa[1], Math.max(LIMITS.P_kPa[0], partial.P_kPa));
        }
        if (partial.rho_p !== undefined) this.state.rho_p = partial.rho_p;
        if (partial.dispersion !== undefined) this.state.dispersion = partial.dispersion;
        if (partial.reCorrection !== undefined) this.state.reCorrection = partial.reCorrection;

        this._computeModel();
        this.events = [];
        this.elapsed = 0;
        this.particles.forEach(p => {
          p.cls = this._classifyDp(p.d);
        });
        return geomChanged;
      }

      _record(p, outlet) {
        this.events.push({
          t: this.elapsed,
          d: p.d,
          cls: p.cls,
          outlet: outlet // 0: Cilindro/Cono Alto (Tolva), 1: Cono Bajo (Tolva), 2: Vortex Finder (Fuga)
        });
        if (this.events.length > this.EVENT_WINDOW) {
          this.events.shift();
        }
      }

      step(dt) {
        this.elapsed += dt;
        const g = this.geo, m = this.model, s = this.state;
        const speedFactor = (s.vi / 16.0);

        this._updateTracers(dt);

        for (const p of this.particles) {
          if (p.state === 'held') continue;

          if (p.wait > 0) {
            p.wait -= dt;
            continue;
          }

          if (p.state === 'inlet') {
            p.inletProgress += dt * 1.45 * speedFactor;
            if (p.inletProgress >= 1.0) {
              p.state = 'swirlDown';
              p.theta = Math.PI * 0.5;
            }
            this._syncCartesian(p);
            continue;
          }

          if (p.state === 'swirlDown') {
            const wallR = p.y >= g.yCylBot
              ? g.Rc - 0.08
              : g.Rb + (g.Rc - g.Rb) * Math.max(0, (p.y - g.yConeBot) / g.hc) - 0.06;

            const omega = (10.5 * speedFactor) * Math.pow(g.Rc / Math.max(0.22, p.r), m.n_rankine);
            p.theta += omega * dt;
            p.y -= (2.35 * speedFactor) * dt;

            const ratio = p.d / Math.max(0.3, m.dpc_um);
            const radialDrift = p.willCapture
              ? (0.55 + 0.45 * Math.min(3.0, ratio)) * speedFactor
              : -0.42 * speedFactor;

            const noise = s.dispersion ? (Math.random() - 0.5) * 0.9 * dt : 0;
            p.r = Math.max(g.Re * 0.35, Math.min(wallR, p.r + radialDrift * dt + noise));

            if (!p.willCapture && p.y < g.yCylBot - g.hc * 0.35) {
              p.state = 'vortexUp';
              p.r = g.Re * (0.25 + 0.35 * Math.random());
            } else if (p.y <= g.yConeBot + 0.12) {
              const outlet = p.cls === 0 ? 0 : 1;
              this._record(p, outlet);
              this._resetParticle(p, false);
              continue;
            }
            this._syncCartesian(p);
            continue;
          }

          if (p.state === 'vortexUp') {
            const omegaCore = 16.0 * speedFactor;
            p.theta += omegaCore * dt;
            p.y += (3.8 * speedFactor) * dt;
            p.r = Math.max(0.08, p.r * 0.992);
            if (p.y >= g.yTop + 1.1) {
              this._record(p, 2);
              this._resetParticle(p, false);
              continue;
            }
            this._syncCartesian(p);
          }
        }
      }

      stats() {
        const n = this.events.length;
        if (n === 0) {
          return { n: 0, fractions: [0, 0, 0], efficiency: 0, steady: false, phase: 'esperando', missing: [0, 1, 2], elapsed: this.elapsed };
        }
        const counts = [0, 0, 0];
        let captured = 0;
        let correctClass = 0;
        for (const ev of this.events) {
          counts[ev.outlet]++;
          if (ev.outlet === 0 || ev.outlet === 1) captured++;
          if (ev.cls === ev.outlet) correctClass++;
        }
        const fractions = [counts[0] / n, counts[1] / n, counts[2] / n];
        const steady = n >= 80 && this.elapsed >= 8.0;
        return {
          n,
          fractions,
          efficiency: captured / n,
          classAccuracy: correctClass / n,
          steady,
          phase: n < 60 ? 'esperando' : (steady ? 'estacionario' : 'transitorio'),
          missing: [0, 1, 2].filter(k => counts[k] < 3),
          elapsed: this.elapsed
        };
      }
    }

    global.CycloneSim = {
      FAMILIES,
      MATERIALS,
      MATERIAL_GROUPS,
      D_MIN_UM,
      D_MAX_UM,
      airProps,
      P_ATM_KPA,
      particleKinematics,
      encodeConfig,
      decodeConfig,
      cutSize,
      velocityHeads,
      recommendDesign,
      LIMITS,
      GEOM_LIMITS,
      sanitizeGeom,
      familyToGeom,
      geomWarnings,
      dcForQ,
      sanitizeDistribution,
      loadFactorFor,
      saltationVelocity,
      SOURCE_EXAMPLES,
      shapeFactorK1,
      shapeInfo,
      PSI_RANGE,
      leithLichtG,
      leithLichtN,
      leithLichtEta,
      leithLichtD50,
      SALT_OPT,
      SALT_MAX,
      C_REF_DEFAULT,
      etaWithLoading,
      LOAD_DILUTE_MAX,
      Simulation
    };
  })(window);
