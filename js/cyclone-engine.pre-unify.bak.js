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
      swift: {
        name: 'Swift Alta Capacidad',
        a: 0.75, b: 0.375, De: 0.75, S: 0.875, h: 1.75, hc: 2.00, B: 0.40
      }
    };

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

    // Propiedades del aire por Ley de Sutherland y Gas Ideal (P = 101325 Pa)
    function airProps(T_C) {
      const T = T_C + 273.15;
      const P = 101325.0;
      const M = 0.028964;
      const Ru = 8.31446;
      const rho_g = (P * M) / (Ru * T);
      const mu0 = 1.716e-5, T0 = 273.15, S = 110.4;
      const mu = mu0 * Math.pow(T / T0, 1.5) * ((T0 + S) / (T + S));
      return { T_K: T, rho_g, mu };
    }

    // Velocidad terminal gravitatoria y radial centrífuga (con opción de Schiller-Naumann)
    function particleKinematics(dp_m, state, model) {
      const g = state.g;
      const dRho = Math.max(1.0, state.rho_p - model.rho_g);
      const mu = model.mu;
      const ut_g_stokes = (dp_m * dp_m * dRho * g) / (18.0 * mu);
      const ut_r_stokes = ut_g_stokes * model.G_wall;

      if (!state.reCorrection) {
        const Rep = (model.rho_g * ut_r_stokes * dp_m) / mu;
        return { ut_g: ut_g_stokes, ut_r: ut_r_stokes, Rep };
      }

      // Solución por bisección de v_t = v_t,Stokes / (1 + 0.15 * Re_p^0.687)
      let lo = 0, hi = ut_r_stokes;
      for (let k = 0; k < 22; k++) {
        const mid = 0.5 * (lo + hi);
        const Re_m = (model.rho_g * mid * dp_m) / mu;
        const f = mid * (1 + 0.15 * Math.pow(Re_m, 0.687));
        if (f < ut_r_stokes) lo = mid; else hi = mid;
      }
      const ut_r = 0.5 * (lo + hi);
      const Rep = (model.rho_g * ut_r * dp_m) / mu;
      return { ut_g: ut_g_stokes, ut_r, Rep };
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
          rho_p: 2650,
          g: 9.80665,
          cutaway: true,
          dispersion: false,
          reCorrection: false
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
        const air = airProps(s.T_C);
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

        const Q = s.vi * a * b;
        const Ne = (1.0 / a) * (h + 0.5 * hc);
        const ac_wall = (s.vi * s.vi) / Rc;
        const G_wall = ac_wall / s.g;

        const dRho = Math.max(1.0, s.rho_p - air.rho_g);
        let dpc_m = Math.sqrt((9.0 * air.mu * b) / (2.0 * Math.PI * Ne * s.vi * dRho));
        if (s.reCorrection) {
          const Re_cut = (air.rho_g * s.vi * dpc_m) / air.mu;
          dpc_m *= Math.pow(1.0 + 0.06 * Math.pow(Re_cut, 0.5), 0.35);
        }
        const dpc_um = dpc_m * 1e6;

        // Caída de presión (Shepherd & Lapple)
        const NH = 16.0 * (a * b) / (De * De);
        const dP_Pa = 0.5 * air.rho_g * s.vi * s.vi * NH;
        const dP_mmH2O = dP_Pa / 9.80665;
        const W_hid = Q * dP_Pa;
        const W_brake_kW = (W_hid / (0.72 * 0.92)) / 1000.0;

        // Exponente de vórtice de Rankine (Alexander)
        const n_rankine = Math.max(0.45, Math.min(0.82, 1.0 - (1.0 - 0.67 * Math.pow(Dc, 0.14)) * Math.pow(air.T_K / 283.0, 0.3)));

        // Fracciones teóricas sobre el espectro de alimentación
        // Clase 0: Gruesos (dp > 2.5 * dpc), Clase 1: Medios (dpc <= dp <= 2.5 * dpc), Clase 2: Finos (dp < dpc)
        // Umbrales por la curva de grado: finos η<50% (d<dpc), medios 50–90%, gruesos η>90% (d>3·dpc)
        const cutHigh = Math.min(D_MAX_UM - 2, Math.max(dpc_um * 3.0, dpc_um + 2));
        const cutLow = dpc_um;
        let th0 = 0, th1 = 0, th2 = 0;
        const samples = 120;
        for (let i = 0; i < samples; i++) {
          const dp = this._sampleDiameter(i / samples);
          const eta = 1.0 / (1.0 + Math.pow(dpc_um / Math.max(0.2, dp), 2));
          if (dp >= cutHigh) th0 += eta;
          else if (dp >= cutLow) th1 += eta;
          else th2 += (1.0 - eta);
        }
        const sumTh = Math.max(1e-6, th0 + th1 + th2);

        this.model = {
          fam, Dc, Rc, a, b, De, S, h, hc, H, B,
          rho_g: air.rho_g, mu: air.mu, T_K: air.T_K,
          Q, Q_m3h: Q * 3600.0,
          Ne, ac_wall, G_wall,
          dpc_m, dpc_um, cutHigh, cutLow,
          NH, dP_Pa, dP_mmH2O, W_brake_kW, n_rankine,
          theory: [th0 / sumTh, th1 / sumTh, th2 / sumTh]
        };

        // Escala geométrica 3D para visualización en escena Three.js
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

      _sampleDiameter(u) {
        if (this.customFeed.active && this.customFeed.diameters_um.length > 0) {
          const arr = this.customFeed.diameters_um;
          const idx = Math.min(arr.length - 1, Math.floor(u * arr.length));
          return arr[idx] * Math.sqrt(this.customFeed.sphericity || 1.0);
        }
        return D_MIN_UM + u * (D_MAX_UM - D_MIN_UM);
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

        p.u = Math.random(); // sorteo fijo de la partícula: permite recalcular el destino si cambian los parámetros
        p.noise = Math.random() - 0.5;
        this._updateCapture(p);

        p.theta = -Math.PI * 0.5;
        p.r = g.Rc - g.b * (0.15 + 0.75 * Math.random());
        p.y = g.yTop - g.a * (0.15 + 0.70 * Math.random());
        p.inletProgress = 0;
        p.state = initialHold ? 'held' : 'inlet';
        this._syncCartesian(p);
      }

      // Probabilidad de captura según curva de Lapple (+ dispersión opcional)
      _updateCapture(p) {
        let eff = 1.0 / (1.0 + Math.pow(this.model.dpc_um / Math.max(0.25, p.d), 2));
        if (this.state.dispersion) {
          eff = Math.max(0.02, Math.min(0.98, eff + p.noise * 0.28));
        }
        p.willCapture = (p.u < eff);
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
            // Hélice del vórtice externo descendente
            const y = g.yTop - 0.3 - t.s * (g.H - 0.4);
            const wallR = y >= g.yCylBot
              ? g.Rc * 0.88
              : (g.Rb + (g.Rc - g.Rb) * ((y - g.yConeBot) / Math.max(0.1, g.hc))) * 0.88;
            const ang = t.s * Math.PI * 2.0 * this.model.Ne;
            t.x = wallR * Math.cos(ang);
            t.y = y;
            t.z = wallR * Math.sin(ang);
          } else {
            // Hélice del vórtice interno ascendente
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
        if (partial.family !== undefined && partial.family !== this.state.family) {
          this.state.family = partial.family;
          geomChanged = true;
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
        if (partial.rho_p !== undefined) this.state.rho_p = partial.rho_p;
        if (partial.dispersion !== undefined) this.state.dispersion = partial.dispersion;
        if (partial.reCorrection !== undefined) this.state.reCorrection = partial.reCorrection;

        this._computeModel();
        this.events = [];
        this.elapsed = 0;
        this.particles.forEach(p => {
          p.cls = this._classifyDp(p.d);
          this._updateCapture(p);
          // Partícula en vuelo que ahora "escapa" pero ya pasó la zona de desvío: se deja continuar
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

            // Migración radial según tamaño de partícula respecto a dpc
            const ratio = p.d / Math.max(0.3, m.dpc_um);
            const radialDrift = p.willCapture
              ? (0.55 + 0.45 * Math.min(3.0, ratio)) * speedFactor
              : -0.42 * speedFactor;

            const noise = s.dispersion ? (Math.random() - 0.5) * 0.9 * dt : 0;
            p.r = Math.max(g.Re * 0.35, Math.min(wallR, p.r + radialDrift * dt + noise));

            // Si no se captura y llega a la zona media-baja, pasa al vórtice interno ascendente
            if (!p.willCapture && p.y < g.yCylBot - g.hc * 0.35) {
              p.state = 'vortexUp';
              p.r = g.Re * (0.25 + 0.35 * Math.random());
            } else if (p.y <= g.yConeBot + 0.12) {
              // Descarga hacia la tolva inferior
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
              this._record(p, 2); // Fuga por Vortex Finder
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

    // ---- Configuración compartida entre la vista 3D y el modo AR (por la URL) ----
    const LIMITS = { vi: [6, 28], Dc: [0.25, 1.6], T_C: [20, 450], rho_p: [400, 8500] };
    const MAX_FEED = 150;

    function encodeConfig(state, feed) {
      const q = new URLSearchParams();
      q.set('fam', state.family);
      q.set('vi', String(state.vi));
      q.set('dc', String(state.Dc));
      q.set('t', String(state.T_C));
      q.set('rho', String(state.rho_p));
      q.set('cut', state.cutaway ? '1' : '0');
      q.set('dis', state.dispersion ? '1' : '0');
      q.set('rc', state.reCorrection ? '1' : '0');
      if (feed && feed.active && feed.diameters_um.length) {
        const src = feed.diameters_um;
        const n = Math.min(MAX_FEED, src.length);
        const pick = [];
        for (let i = 0; i < n; i++) pick.push(src[Math.min(src.length - 1, Math.floor((i + 0.5) * src.length / n))].toFixed(1));
        q.set('feed', pick.join('~'));
        q.set('psi', (feed.sphericity || 1).toFixed(2));
      }
      return q.toString();
    }

    // Devuelve { state, feed } con solo valores válidos; ignora lo que falte o esté corrupto
    function decodeConfig(search) {
      const q = new URLSearchParams(search || '');
      const state = {};
      const num = (key, name) => {
        if (!q.has(key)) return;
        const v = parseFloat(q.get(key));
        if (!Number.isFinite(v)) return;
        state[name] = Math.min(LIMITS[name][1], Math.max(LIMITS[name][0], v));
      };
      if (FAMILIES[q.get('fam')]) state.family = q.get('fam');
      num('vi', 'vi'); num('dc', 'Dc'); num('t', 'T_C'); num('rho', 'rho_p');
      if (q.has('cut')) state.cutaway = q.get('cut') === '1';
      if (q.has('dis')) state.dispersion = q.get('dis') === '1';
      if (q.has('rc')) state.reCorrection = q.get('rc') === '1';
      let feed = null;
      if (q.has('feed')) {
        const arr = q.get('feed').split('~').map(parseFloat).filter(v => Number.isFinite(v) && v > 0 && v < 5000).slice(0, MAX_FEED);
        if (arr.length >= 3) {
          const psi = parseFloat(q.get('psi'));
          feed = { diameters_um: arr, sphericity: Number.isFinite(psi) ? Math.min(1, Math.max(0.4, psi)) : 1.0 };
        }
      }
      return { state, feed };
    }

    global.CycloneSim = {
      encodeConfig,
      decodeConfig,
      FAMILIES,
      MATERIALS,
      MATERIAL_GROUPS,
      D_MIN_UM,
      D_MAX_UM,
      airProps,
      particleKinematics,
      Simulation
    };
  })(window);
