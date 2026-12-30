/* Preliminary sizing engine. No DOM access, so it also runs in Node for the tests. */
(function (g) {
  const IRI = (g.IRI = g.IRI || {});
  const G0 = 9.80665, RU = 8314.46, BAR = 1e5, PI = Math.PI;
  const A = IRI.assume;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  /* ---------- gas performance ---------- */
  function bracket(grid, x, log) {
    x = clamp(x, grid[0], grid[grid.length - 1]);
    let i = 0;
    while (i < grid.length - 2 && x > grid[i + 1]) i++;
    if (grid.length === 1) return [0, 0, 0];
    const f = log ? Math.log(x / grid[i]) / Math.log(grid[i + 1] / grid[i]) : (x - grid[i]) / (grid[i + 1] - grid[i]);
    return [i, i + 1, f];
  }
  const mix = (a, b, f) => a + (b - a) * f;

  /* Ideal shifting-equilibrium values from the CEA tables */
  function cea(setName, of, pcBar, eps) {
    const D = IRI.cea, s = D.sets[setName];
    const [o0, o1, fo] = bracket(s.of, of), [p0, p1, fp] = bracket(D.pc, pcBar, true), [e0, e1, fe] = bracket(D.eps, eps, true);
    const two = k => mix(mix(s[k][o0][p0], s[k][o0][p1], fp), mix(s[k][o1][p0], s[k][o1][p1], fp), fo);
    const three = (k, h) => {
      const at = (o, p) => mix(h(s[k][o][p][e0]), h(s[k][o][p][e1]), fe);
      return mix(mix(at(o0, p0), at(o0, p1), fp), mix(at(o1, p0), at(o1, p1), fp), fo);
    };
    return { cstar: two("cstar"), tc: two("tc"), mw: two("mw"), gamma: two("gam"), ispVac: three("isp", x => x), pr: Math.exp(three("pr", Math.log)) };
  }

  /* Perfect-gas nozzle, used for cold gas */
  function idealGas(gas, eps, T = 288) {
    const k = gas.gamma, R = RU / gas.mw;
    const area = M => (1 / M) * Math.pow((2 / (k + 1)) * (1 + (k - 1) / 2 * M * M), (k + 1) / (2 * (k - 1)));
    let lo = 1, hi = 60;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; area(m) < eps ? (lo = m) : (hi = m); }
    const pr = Math.pow(1 + (k - 1) / 2 * lo * lo, -k / (k - 1));
    const cstar = Math.sqrt(R * T / k) * Math.pow((k + 1) / 2, (k + 1) / (2 * (k - 1)));
    const cf = Math.sqrt(2 * k * k / (k - 1) * Math.pow(2 / (k + 1), (k + 1) / (k - 1)) * (1 - Math.pow(pr, (k - 1) / k))) + pr * eps;
    return { cstar, tc: T, mw: gas.mw, gamma: k, ispVac: cf * cstar / G0, pr };
  }
  const gasPerf = (t, of, pc, eps) => (t.gas ? idealGas(t.gas, eps) : cea(t.set, of, pc, eps));

  /* Delivered values: cstar and vacuum Isp after efficiencies */
  function delivered(t, of, pc, eps) {
    const p = gasPerf(t, of, pc, eps), c = A.etaCstar[t.family], n = A.etaNozzle[t.family];
    return { ...p, cstar: p.cstar * c, ispVac: p.ispVac * c * n };
  }

  /* Largest useful expansion ratio for the ambient pressure */
  function chooseEps(t, of, pc, pa, wanted) {
    if (pa <= 0) return wanted;
    let best = 1.6, bestCf = -1;
    for (let e = 1.6; e <= wanted; e *= 1.04) {
      const d = delivered(t, of, pc, e);
      if (d.pr * pc < 0.4 * pa) break;                       // flow separation guard
      const cf = d.ispVac * G0 / d.cstar - e * pa / pc;
      if (cf > bestCf) { bestCf = cf; best = e; }
    }
    return best;
  }

  /* ---------- fluids ---------- */
  function n2oAt(T) {
    const s = IRI.n2oSat, [i, j, f] = bracket(s.map(r => r[0]), T);
    return { p: mix(s[i][1], s[j][1], f), rho: mix(s[i][2], s[j][2], f) };
  }
  function tankState(fluid, pc, req) {
    const need = pc * A.feedRatio;
    if (fluid === "n2o") { const s = n2oAt(req.tmax); return { rho: s.rho, p: Math.max(need, s.p) }; }
    return { rho: IRI.liquidDensity[fluid], p: Math.max(need, 5) };
  }
  function tankMass(V, pBar, phi) {
    const m = pBar * BAR * A.burstFactor * V / (G0 * phi);
    const surface = 5.5 * Math.pow(V, 2 / 3);
    return Math.max(m, surface * A.minWall * 2750);
  }
  function pressurant(Vliq, pBar, req) {
    const he = req.onboard.includes("he") && !req.onboard.includes("n2") || req.excluded.includes("n2");
    const mw = he ? 4.003 : 28.013, k = he ? 1.66 : 1.4, p0 = Math.max(A.pressurantStorageBar, pBar * 3);
    const T = 273 + 15, m = 1.05 * pBar * BAR * Vliq * mw / (RU * T) * k / (1 - pBar * 1.1 / p0);
    const z = he ? 1.14 : 1.1, V = m * z * RU * T / (mw * p0 * BAR);
    return { fluid: he ? "he" : "n2", m, V, p: p0, tank: tankMass(V, p0, A.phiComposite) };
  }

  /* ---------- motor transients ---------- */
  const erosionRate = (t, req) => (t.erosion ? A.erosion[t.erosion] * (req.lowErosion ? A.erosion.lowErosionFactor : 1) : 0);  // mm/s per bar

  function nozzleStep(t, of, mdot, rt, re, paBar, pcGuess) {
    let pc = pcGuess, d;
    const eps = (re * re) / (rt * rt);
    for (let i = 0; i < 3; i++) { d = delivered(t, of, pc, eps); pc = mdot * d.cstar / (PI * rt * rt) / BAR; }
    return { pc, isp: d.ispVac, F: mdot * G0 * d.ispVac - paBar * BAR * PI * re * re, eps };
  }

  /* Hybrid: single circular port, constant oxidiser flow, r = a Gox^n integrated in time */
  function hybridRun(t, mox, o, tb, pa, req) {
    const N = 160, dt = tb / N, k = erosionRate(t, req);
    const a = t.law.a * 1e-3, n = t.law.n, R0 = Math.sqrt(mox / (PI * o.g0));
    const Rat = s => Math.pow(Math.pow(R0, 2 * n + 1) + (2 * n + 1) * a * Math.pow(mox / PI, n) * s, 1 / (2 * n + 1)); // exact solution
    const Rf = Rat(tb), mf = mox * tb / o.of, L = mf / (t.rho * PI * (Rf * Rf - R0 * R0));
    const mdot0 = mox * (1 + 1 / o.of), d0 = delivered(t, o.of, o.pc, o.eps);
    let rt = Math.sqrt(mdot0 * d0.cstar / (o.pc * BAR) / PI);
    const re = rt * Math.sqrt(o.eps), rt0 = rt, tr = [];
    let pc = o.pc, J = 0, mp = 0;
    for (let i = 0; i <= N; i++) {
      const s = i * dt, R = Rat(s), G = mox / (PI * R * R), rr = a * Math.pow(G, n), mfd = t.rho * 2 * PI * R * L * rr, of = mox / mfd;
      const z = nozzleStep(t, of, mox + mfd, rt, re, pa, pc); pc = z.pc;
      tr.push({ t: s, F: z.F, pc, of, rr: rr * 1000, G, port: R * 2000, isp: z.F / ((mox + mfd) * G0), eps: z.eps });
      const w = i === 0 || i === N ? 0.5 : 1; J += w * z.F * dt; mp += w * (mox + mfd) * dt;
      rt += k * pc * 1e-3 * dt;
    }
    return { trace: tr, R0, Rf, L, mf, mo: mox * tb, rt0, rt1: rt, re, Fav: J / tb, isp: J / (mp * G0), J };
  }

  /* Solid: constant burning area, chamber pressure drifts with throat erosion */
  function solidRun(t, mdot0, o, tb, pa, req) {
    const N = 120, dt = tb / N, k = erosionRate(t, req), n = t.burn.n;
    const d0 = delivered(t, 0, o.pc, o.eps);
    let rt = Math.sqrt(mdot0 * d0.cstar / (o.pc * BAR) / PI);
    const rt0 = rt, re = rt * Math.sqrt(o.eps), tr = [];
    let J = 0, mp = 0;
    for (let i = 0; i <= N; i++) {
      const q = Math.pow((rt0 * rt0) / (rt * rt), 1 / (1 - n)), pc = o.pc * q, mdot = mdot0 * Math.pow(q, n);
      const d = delivered(t, 0, pc, (re * re) / (rt * rt)), F = mdot * G0 * d.ispVac - pa * BAR * PI * re * re;
      tr.push({ t: i * dt, F, pc, isp: F / (mdot * G0), rel: Math.pow(q, n), eps: (re * re) / (rt * rt) });
      const w = i === 0 || i === N ? 0.5 : 1; J += w * F * dt; mp += w * mdot * dt;
      rt += k * pc * 1e-3 * dt;
    }
    return { trace: tr, mp, rt0, rt1: rt, re, Fav: J / tb, isp: J / (mp * G0), J };
  }
  function steadyRun(t, F, o, tb, pa) {
    const d = delivered(t, o.of, o.pc, o.eps), At1 = 1 / (d.ispVac * G0 / d.cstar - o.eps * pa / o.pc) / (o.pc * BAR), At = F * At1;
    const mdot = o.pc * BAR * At / d.cstar, rt = Math.sqrt(At / PI), isp = F / (mdot * G0);
    const s = { F, pc: o.pc, of: o.of, isp, eps: o.eps };
    return { trace: [{ t: 0, ...s }, { t: tb, ...s }], mdot, rt0: rt, rt1: rt, re: rt * Math.sqrt(o.eps), Fav: F, isp, J: F * tb };
  }

  /* ---------- geometry ---------- */
  /* cylinder with 2:1 elliptical ends, or a sphere when that is enough */
  function vessel(V, rMax) {
    const rs = Math.cbrt(3 * V / (4 * PI));
    if (rs <= rMax) return { r: rs, len: 2 * rs, sphere: true };
    const r = rMax, body = Math.max(0, (V - 2 / 3 * PI * r ** 3) / (PI * r * r));
    return { r, len: body + r, sphere: false };
  }

  function layout(s, req) {
    const gap = 0.03, Dl = req.maxDia ? req.maxDia / 1000 : null, Ll = req.maxLen ? req.maxLen / 1000 : null;
    const nz = s.nozzle, mot = s.motor, n = req.engines, small = s.t.family === "cold" || s.t.family === "mono" ? req.thrustEach < 60 : false;
    const ring = n > 1 && !small ? 1 + 1 / Math.sin(PI / n) : 1;
    const motorDia = Math.max(mot.d, nz.d) * ring, motorLen = small ? 0 : mot.len + nz.len;
    const Vsum = s.tanks.reduce((q, k) => q + k.V, 0) + s.bottleV, out = [];
    const score = c => {
      const over = Math.max(Dl ? c.D / Dl : 0, Ll ? c.L / Ll : 0);
      return (over > 1 ? 10 + over : 0) + (c.L * c.D * c.D) / Math.max(1e-9, Vsum + 1e-3) * 0.05 + Math.max(c.L / c.D, c.D / c.L) * 0.35;
    };
    const engineParts = x => small
      ? [{ type: "thrusters", x, n }]
      : [{ type: "motor", x, r: mot.d / 2, len: mot.len, n, pitch: n > 1 ? Math.max(mot.d, nz.d) / 2 / Math.sin(PI / n) : 0 },
         { type: "nozzle", x: x + mot.len, r0: nz.rt, r1: nz.d / 2, len: nz.len, n, pitch: n > 1 ? Math.max(mot.d, nz.d) / 2 / Math.sin(PI / n) : 0 }];
    const base = Dl || Math.max(Math.cbrt(4 * Math.max(Vsum, 1e-5) / PI) * 1.4, motorDia);
    for (let f = 0.3; f <= 1.001; f += 0.05) {                 // stacked on one axis
      const r = base * f / 2; let x = 0; const parts = [];
      const vs = [...(s.bottleV ? [{ V: s.bottleV, fluid: s.bottleFluid, type: "bottle" }] : []), ...s.tanks.map(k => ({ ...k, type: "tank" }))];
      let rm = motorDia / 2;
      for (const v of vs) { const q = vessel(v.V, r); parts.push({ type: v.type, fluid: v.fluid, x, y: 0, r: q.r, len: q.len, sphere: q.sphere }); x += q.len + gap; rm = Math.max(rm, q.r); }
      parts.push(...engineParts(x));
      out.push({ kind: "stack", label: "Tanks stacked above the motor", D: 2 * rm, L: x + motorLen, parts });
    }
    if (s.tanks.length && !small) for (const count of s.tanks.length === 1 ? [2, 3, 4] : [4]) for (let f = 0.1; f <= 1; f += 0.05) {
      const each = count / s.tanks.length, rMot = Math.max(mot.d * ring, 0.02) / 2 + gap;  // tanks around the motor
      const apart = 1 / Math.sin(PI / count) - 1, side = (Dl || base * 1.3) / 2;
      const lim = Math.min((side - rMot) / 2, side / (2 + apart));
      if (lim <= 0.02) break;
      const r = lim * f, vs = s.tanks.map(k => ({ ...k, q: vessel(k.V / each, r) })), rr = Math.max(...vs.map(v => v.q.r)), rCore = Math.max(rMot, rr * apart);
      for (const top of s.bottleV ? [false, true] : [false]) {
      const b = s.bottleV ? vessel(s.bottleV, top ? rCore + rr : Math.max(rCore - gap / 2, 0.05)) : null, core = (b && !top ? b.len + gap : 0) + mot.len;
      const tl = Math.max(...vs.map(v => v.q.len)), x0 = top ? b.len + gap : 0, body = x0 + Math.max(tl, core), parts = [];
      if (b) parts.push({ type: "bottle", fluid: s.bottleFluid, x: top ? 0 : body - core, y: 0, r: b.r, len: b.len, sphere: b.sphere });
      for (let i = 0; i < count; i++) { const v = vs[i % vs.length]; parts.push({ type: "tank", fluid: v.fluid, x: body - v.q.len, y: rCore + rr, ang: 2 * PI * i / count, r: v.q.r, len: v.q.len, sphere: v.q.sphere }); }
      parts.push(...engineParts(body - mot.len));
      out.push({ kind: "ring", label: count + " tanks around the motor", D: Math.max(2 * (rCore + 2 * rr), motorDia), L: body + nz.len, parts, count });
      }
    }
    if (!s.tanks.length && !s.bottleV) return { kind: "motor", label: "Single motor, no tanks", D: motorDia, L: motorLen, parts: engineParts(0) };
    return out.sort((a, b) => score(a) - score(b))[0];
  }

  /* ---------- one technology ---------- */
  /* Inputs per engine; tanks and structure for the whole system */
  function sizeFixed(t, req, Feach, tb, adj) {
    const r = sizeOnce(t, req, Feach, tb, adj), over = q => req.maxLen && q.layout.L * 1000 > req.maxLen;
    if (adj.eps || !over(r)) return r;
    for (const eps of [90, 70, 50, 35]) {                      // a shorter nozzle may bring it inside the length limit
      if (eps >= r.o.eps) continue;
      const q = sizeOnce(t, req, Feach, tb, { ...adj, eps });
      if (!over(q)) { q.warn.push(["note", "The nozzle was shortened to an expansion ratio of " + q.o.eps.toFixed(0) + " to respect your length limit."]); return q; }
    }
    return r;
  }
  function sizeOnce(t, req, Feach, tb, adj) {
    const pa = IRI.ambientBar[req.ambient], nE = req.engines;
    const o = { of: adj.of ?? t.of ?? 0, pc: Math.min(adj.pc ?? t.pc, req.maxPc || 1e9), g0: adj.g0 ?? t.g0 };
    if (t.family !== "cold" && t.family !== "solid" && req.maxTank && t.ox !== "n2o") o.pc = Math.min(o.pc, req.maxTank / A.feedRatio);
    o.eps = chooseEps(t, o.of, o.pc, pa, adj.eps ?? t.eps);
    const wantedEps = o.eps;
    let run, fitExit = false;
    const solve = () => {
      if (t.family === "hybrid" || t.family === "solid") {
        const f = t.family === "hybrid" ? hybridRun : solidRun;
        let m = Feach / (2700) * (t.family === "hybrid" ? o.of / (1 + o.of) : 1);
        for (let i = 0; i < 14; i++) { run = f(t, m, o, tb, pa, req); m *= clamp(Feach / Math.max(run.Fav, 1e-6), 0.4, 2.5); }
        run = f(t, m, o, tb, pa, req); run.m0 = m;
      } else run = steadyRun(t, Feach, o, tb, pa);
    };
    solve();
    const exitLimit = Math.min(req.maxExit || 1e9, nE === 1 && req.maxDia ? req.maxDia : 1e9) / 2000;
    for (let i = 0; i < 12 && run.re > exitLimit * 1.001 && o.eps > 2; i++) { o.eps = Math.max(2, o.eps * Math.min(0.97, (exitLimit / run.re) ** 2)); fitExit = true; solve(); }

    const hw = [], fl = [], s = { t, tanks: [], bottleV: 0, bottleFluid: "n2" };
    const add = (n, m) => hw.push({ name: n, m });
    const used = run.J / (run.isp * G0) * nE, load = used * (1 + (t.family === "solid" ? 0.005 : A.residual));
    const nozL = 0.8 * (run.re - run.rt0) / Math.tan(15 * PI / 180), warn = [], info = {};
    s.nozzle = { d: 2 * run.re, rt: run.rt0, len: nozL };
    let feed = 0, Vliq = 0, ptank = 0;

    if (t.family === "cold") {
      const p0 = Math.min(req.maxTank || 1e9, A.pressurantStorageBar), use = 1 - Math.pow(o.pc * 1.6 / p0, 1 / 1.2);
      const m = used * (1 + A.residual) / Math.max(use, 0.05), V = m * 1.1 * RU * 288 / (t.gas.mw * p0 * BAR);
      fl.push({ fluid: "n2", role: "propellant", m, V, p: p0 }); s.bottleV = V; ptank = p0;
      add("Gas tank", tankMass(V, p0, A.phiComposite));
      s.motor = { d: Math.max(6 * run.rt0, 0.015), len: Math.max(8 * run.rt0, 0.03) };
      add("Thrusters and valves", nE * (0.12 + 0.02 * Math.sqrt(Feach))); feed = 0.8 + 0.1 * nE;
    } else if (t.family === "solid") {
      const Dl = req.maxDia ? req.maxDia / 1000 : null, mpE = load / nE, Vg = mpE / t.rho, bore = 0.012;
      const natural = Math.cbrt(4 * Vg / 0.85 / (PI * 2.2));
      let D = Math.max(natural, t.burn.min * 1e-3 * tb / 0.36), end = false, r, fill = 0.85;
      if (Dl) D = Math.min(D, Dl - bore - 0.004 - o.pc * BAR * 1.2 * A.caseSF * Dl / A.woundStrength);
      r = 0.36 * D / tb * 1000;
      if (r > t.burn.max) { r = t.burn.max; const w = r * 1e-3 * tb / (D / 2); fill = Math.max(0.3, 1 - (1 - w) ** 2); }
      let L = Vg / fill / (PI / 4 * D * D);
      if (r < t.burn.min || L / D < 0.9 && tb > 12) {
        end = true; r = t.burn.min; L = r * 1e-3 * tb; D = Math.sqrt(4 * Vg / (PI * L));
        if (Dl && D > Dl * 0.96 - bore) { D = Dl * 0.96 - bore; L = Vg / (PI / 4 * D * D); r = L / tb * 1000; }
        if (r > t.burn.max) warn.push(["bad", "The burn rate this needs, " + r.toFixed(0) + " mm/s, is above the usual range for this propellant."]);
        fill = 1;
      }
      const d = D + bore, wall = Math.max(A.caseMinWall, o.pc * BAR * 1.2 * A.caseSF * d / 2 / A.woundStrength);
      const ins = A.insulationThickness + (end ? 1.2e-4 * tb : 4e-5 * tb), len = L + 0.3 * d, area = PI * d * len + PI / 2 * d * d;
      s.motor = { d: d + 2 * wall, len }; s.grain = { D, L, end, bore: end ? 0 : D * Math.sqrt(1 - fill), pre: 0.1 * d };
      add("Motor case", nE * area * wall * A.woundDensity * 1.3); add("Insulation", nE * area * ins * A.insulationDensity);
      add("Nozzle", nE * 125 * Math.pow(mpE / 5400, 2 / 3) * Math.pow(o.eps / 10, 0.25)); add("Igniter and safe-arm", nE * (0.3 + 0.01 * mpE));
      fl.push({ fluid: null, name: t.grain, role: "propellant grain", m: load, V: load / t.rho });
      Object.assign(info, { grain: end ? "End-burning grain" : "Internal-burning grain", grainD: D, grainL: L, burnRate: r, web: r * tb });
      if (end) warn.push(["warn", "A burn this long needs an end-burning grain. The case wall is exposed to hot gas for " + tb.toFixed(0) + " s, so insulation drives the design."]);
      if (tb > 120) warn.push(["warn", "Burns above about 120 s are outside common practice for solid motors."]);
      feed = 0.2;
    } else {
      const psMin = n2oAt(req.tmin).p, self = t.ox === "n2o" && psMin >= o.pc * 1.25;     // N2O can push itself out of the tank
      const mfuel = load / (1 + (o.of || 1e9)), mo = (load - mfuel) * (self ? (1 + A.vapourLeft) / (1 + A.residual) : 1);
      info.selfPressurised = self;
      const tk = (fluid, m, role) => {
        const st = tankState(fluid, o.pc, req), V = m / st.rho * (1 + A.ullage);
        const phi = fluid === "n2o" ? A.phiN2O : A.phiMetal, mt = tankMass(V, st.p, phi);
        fl.push({ fluid, role, m, V, p: st.p, rho: st.rho }); s.tanks.push({ V, fluid }); Vliq += V; ptank = Math.max(ptank, st.p);
        add(IRI.fluids[fluid].name.replace(/ \(.*/, "") + " tank", mt);
      };
      tk(t.ox, mo, t.family === "mono" ? "propellant" : "oxidiser");
      if (t.fuel) tk(t.fuel, mfuel, "fuel");
      const need = self ? (t.fuel ? s.tanks[1].V : 0) : Vliq, pFeed = self ? o.pc * A.feedRatio : ptank;
      if (need > 0) {
        const q = pressurant(need, pFeed, req);
        fl.push({ fluid: q.fluid, role: "pressurant", m: q.m, V: q.V, p: q.p }); s.bottleV = q.V; s.bottleFluid = q.fluid; add("Pressurant bottle", q.tank);
      }
      if (t.family === "hybrid") {
        const D = 2 * run.Rf, wall = Math.max(A.caseMinWall, o.pc * BAR * 1.2 * A.caseSF * D / 2 / A.caseStrength), pre = Math.max(0.04, 0.2 * D), post = 0.5 * D;
        const d = D + 2 * wall + 2 * A.insulationThickness, len = run.L + pre + post, area = PI * d * len + PI / 2 * d * d, lib = 0.03;
        fl.splice(1, 0, { fluid: null, name: t.grain, role: "fuel grain", m: run.mf * nE * (1 + lib), V: run.mf * nE / t.rho });
        s.motor = { d, len }; s.grain = { D, L: run.L, bore: 2 * run.R0, pre };
        add("Combustion chamber", nE * area * wall * A.caseDensity); add("Insulation", nE * area * (A.insulationThickness + 3e-5 * tb) * A.insulationDensity);
        add("Nozzle", nE * 125 * Math.pow(load / nE / 5400, 2 / 3) * Math.pow(o.eps / 10, 0.25)); add("Injector and igniter", nE * (0.6 + 6 * D * D));
        const g = run.trace, ld = run.L / D;
        Object.assign(info, { grain: "Single circular port", grainD: D, grainL: run.L, port0: 2 * run.R0, port1: D, web: (run.Rf - run.R0) * 1000, ld, g1: g[g.length - 1].G, burnRate: g.reduce((x, y) => x + y.rr, 0) / g.length });
        if (ld < 1.5) warn.push(["warn", "The fuel grain is short and wide (length is " + ld.toFixed(1) + " times its diameter). Mixing is harder to guarantee, so this needs an aft mixing device or a slower-burning fuel."]);
        if (ld > 14) warn.push(["warn", "The fuel grain is very slender. A multi-port or swirl design would shorten it."]);
        if (t.law.range && info.g1 < t.law.range[0] * 0.8) warn.push(["note", "Oxidiser flux falls to " + info.g1.toFixed(0) + " kg/m²s by the end of the burn, below the " + t.law.range[0] + " to " + t.law.range[1] + " kg/m²s covered by published tests. The regression law is extrapolated there."]);
        if (t.law.proxy) warn.push(["note", "The regression law for this pair is a stand-in from oxygen tests. IRI bench data should replace it."]);
      } else {
        const At = PI * run.rt0 ** 2, Vc = At * (t.lstar || 0.6), rc = run.rt0 * (Feach < 3000 ? 3 : 2.2), len = Math.max(Vc / (PI * rc * rc), 2 * rc);
        s.motor = { d: 2 * rc * 1.3, len };
        const scale = t.family === "mono" ? 0.12 : 0.206;
        add(nE > 1 ? "Engines (" + nE + ")" : "Engine", nE * scale * Math.sqrt(Feach) + (t.family === "mono" ? 0.1 * nE : 0));
      }
      feed = 1.2 + 0.05 * Math.sqrt(Feach * nE) + 0.015 * load + (nE - 1) * 0.15;
      if (t.ox === "n2o" && req.tmax > 33) warn.push(["warn", "N2O is close to its critical point (36.4 °C) at the temperature you gave. The tank needs thermal control."]);
      if (t.ox === "n2o" && !self) warn.push(["note", "At " + req.tmin + " °C the N2O vapour pressure is only " + psMin.toFixed(0) + " bar, so the tank needs a separate pressurant."]);
    }
    add("Valves, lines and sensors", feed);
    const hwSum = hw.reduce((q, h) => q + h.m, 0); add("Structure", hwSum * A.structureFraction);
    const dry0 = hwSum * (1 + A.structureFraction); add("Growth margin (" + A.dryMargin * 100 + "%)", dry0 * A.dryMargin);
    const dry = dry0 * (1 + A.dryMargin), fluidsM = fl.reduce((q, f) => q + f.m, 0), wet = dry + fluidsM;
    const lay = layout(s, { ...req, thrustEach: Feach });
    if (run.rt1 / run.rt0 > 1.12) warn.push(["warn", "Throat erosion widens the throat from " + (2000 * run.rt0).toFixed(0) + " to " + (2000 * run.rt1).toFixed(0) + " mm, and chamber pressure falls from " + run.trace[0].pc.toFixed(0) + " to " + run.trace[run.trace.length - 1].pc.toFixed(0) + " bar. " + (req.lowErosion ? "" : "A low-erosion throat insert is worth its cost here.")]);
    if (fitExit) warn.push(["note", "The nozzle was shortened to an expansion ratio of " + o.eps.toFixed(0) + " to respect your diameter limit."]);
    return { t, o, run, hw, fluids: fl, dry, wet, prop: used, load, layout: lay, sys: s, warn, info, ptank, thrustEach: Feach, thrust: Feach * nE, burn: tb, isp: run.isp, impulse: run.J * nE, wantedEps };
  }

  function sizeTech(t, req, adj = {}) {
    if (req.mode === "thrust") return sizeFixed(t, req, req.thrust, req.burn, adj);
    if (req.mode === "impulse") return sizeFixed(t, req, req.impulse * 1000 / req.burn / req.engines, req.burn, adj);
    let F = (req.payload || 1) * req.dv / req.burn * 1.4, r;                  // velocity change
    for (let i = 0; i < 40; i++) {
      r = sizeFixed(t, req, F / req.engines, req.burn, adj);
      const m0 = (req.payload || 1) + r.wet, mp = m0 * (1 - Math.exp(-req.dv / (r.isp * G0)));
      const F2 = mp * r.isp * G0 / req.burn;
      if (F2 > 1e7 || !isFinite(F2)) { r.diverged = true; break; }
      if (Math.abs(F2 / F - 1) < 1e-4) break;
      F = F2; if (i === 39) r.diverged = true;
    }
    return r;
  }

  /* ---------- checks against the requirement ---------- */
  const f0 = x => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  function assess(r, req) {
    const t = r.t, c = [...r.warn], bad = m => c.push(["bad", m]), warn = m => c.push(["warn", m]);
    const F = r.thrustEach, fam = t.family;
    if (r.diverged) bad("This technology cannot reach the velocity change you asked for.");
    if (req.maxWet && r.wet > req.maxWet) bad("Estimated mass is " + f0(r.wet) + " kg, over your limit of " + req.maxWet + " kg.");
    if (req.maxDry && r.dry > req.maxDry) bad("Estimated dry mass is " + f0(r.dry) + " kg, over your limit of " + req.maxDry + " kg.");
    if (req.maxLen && r.layout.L * 1000 > req.maxLen * 1.001) bad("It is " + f0(r.layout.L * 1000) + " mm long, over your limit of " + req.maxLen + " mm.");
    if (req.maxDia && r.layout.D * 1000 > req.maxDia * 1.001) bad("It is " + f0(r.layout.D * 1000) + " mm wide, over your limit of " + req.maxDia + " mm.");
    if (req.maxTank && r.ptank > req.maxTank * 1.001) bad("Tank pressure is " + f0(r.ptank) + " bar, over your limit of " + req.maxTank + " bar.");
    for (const u of t.uses) if (req.excluded.includes(u)) bad("It uses " + IRI.fluids[u].name.toLowerCase() + ", which you excluded.");
    if (fam === "solid") {
      if (req.throttle < 100) bad("A solid motor cannot be throttled on command.");
      if (req.starts > 1) bad("A solid motor starts once. You asked for " + req.starts + " starts.");
      if (IRI.ambientBar[req.ambient] >= 0 && req.endUse === "civil" && req.use !== "uav") c.push(["note", "Solid propellant needs explosives licences for loading, storage and transport."]);
    }
    if (fam === "hybrid") {
      if (req.throttle < 40) bad("Throttling to " + req.throttle + "% is below what a hybrid holds with a stable flame.");
      else if (req.throttle < 60) warn("Throttling to " + req.throttle + "% needs a variable injector and a dedicated test campaign.");
      if (req.starts > 5) bad("More than five starts is not realistic for a hybrid igniter.");
      else if (req.starts > 1) c.push(["note", req.starts + " starts need a multi-start igniter."]);
    }
    if (fam === "liquid" && req.throttle < 50) warn("Throttling to " + req.throttle + "% needs a pintle or dual-manifold injector.");
    if (req.pulsing && (fam === "solid" || fam === "hybrid")) bad("It cannot deliver the short repeated pulses you need.");
    if (req.pulsing && fam === "liquid" && F < 50) warn("Pulsed bipropellant thrusters this small are difficult to develop.");
    if (!t.storable && req.storage > 0.1) (req.storage > 1 ? bad : warn)("It uses cryogenic fluids, which boil off during " + req.storage + " month" + (req.storage === 1 ? "" : "s") + " of storage.");
    if (t.uses.includes("htp") && req.storage > 12) warn("HTP slowly decomposes. " + req.storage + " months of storage needs venting and proven compatible materials.");
    if (t.uses.includes("htp") && req.tmin < -2) warn("98% HTP freezes near -2 °C, so it needs heating at the temperatures you gave.");
    if (F > t.range[1] * 3 || F < t.range[0] / 3) bad(f0(F) + " N per engine is far outside the range IRI targets for this technology.");
    else if (F > t.range[1] || F < t.range[0]) warn(f0(F) + " N per engine is outside the range IRI is targeting first for this technology.");
    if (req.endUse !== "civil") c.push(["note", "Defence and dual-use projects need an end-user and export licence review (in Italy, Law 185/1990 for defence goods) before detailed exchanges."]);
    const level = c.some(x => x[0] === "bad") ? 2 : c.some(x => x[0] === "warn") ? 1 : 0;
    return { checks: c, level };
  }

  function integration(r, req) {
    const out = [], t = r.t, on = new Set(req.onboard), P = r.fluids.find(f => f.role === "pressurant"), has = req.onboardKg ? " You listed " + req.onboardKg + " kg on board." : "";
    const shared = t.uses.filter(u => on.has(u));
    for (const u of shared) { const f = r.fluids.find(q => q.fluid === u && q.role !== "pressurant"); out.push("Your " + IRI.fluids[u].name.toLowerCase() + " can feed this system directly. It needs " + f0(f.m) + " kg." + has); }
    if (P && on.has(P.fluid)) { shared.push(P.fluid); out.push("Your " + IRI.fluids[P.fluid].name.toLowerCase() + " can pressurise the tanks. It needs " + f0(P.m) + " kg, stored at " + f0(P.p) + " bar." + has); }
    if (r.info.selfPressurised && t.family === "hybrid") out.push("N2O pushes itself out of the tank with its own vapour pressure, so no pressurant is needed." + (on.has("n2") ? " Your nitrogen could still top up the tank to hold thrust steady." : ""));
    if (t.uses.includes("n2o")) out.push("The N2O tank can also feed small attitude control thrusters, so the vehicle carries one fluid for both jobs.");
    if (t.id !== "htp_mono" && t.uses.includes("htp")) out.push("The HTP tank can also feed monopropellant attitude control thrusters.");
    if (t.family === "solid") out.push("The motor is self-contained. It needs no fluid connection to your system.");
    if (on.has("hydrazine") || on.has("nto")) out.push("You carry hydrazine or NTO. Engines for those fluids are not sized here, so IRI will review that option by hand.");
    if (req.onboardNote) out.push("You also mentioned: " + req.onboardNote + ". IRI will review how to use it.");
    return { shared, notes: out };
  }

  function evaluate(req, adjust = {}) {
    const list = IRI.technologies.map(t => {
      const r = sizeTech(t, { ...req, lowErosion: adjust[t.id]?.lowErosion }, adjust[t.id] || {});
      Object.assign(r, assess(r, req)); r.integration = integration(r, req);
      if (req.payload) r.dv = r.isp * G0 * Math.log((req.payload + r.wet) / (req.payload + r.wet - r.prop));
      return r;
    });
    const ref = Math.min(...list.filter(r => r.level < 2).map(r => r.wet), Infinity), base = isFinite(ref) ? ref : Math.min(...list.map(r => r.wet));
    for (const r of list) r.rank = r.level * 10 + Math.min(r.wet / base, 9) - 0.15 * Math.min(1, r.integration.shared.length);
    return list.sort((a, b) => a.rank - b.rank);
  }

  /* Validate a requirement typed by a person or read from a link */
  function clean(raw) {
    const q = { ...IRI.blank }, src = raw && typeof raw === "object" ? raw : {}, err = {};
    const lim = { thrust: [0.05, 200000], burn: [0.1, 20000], impulse: [0.01, 50000], dv: [1, 6000], payload: [0.1, 50000], engines: [1, 16], throttle: [5, 100], starts: [1, 1e6], maxWet: [0.1, 1e5], maxDry: [0.1, 1e5], maxLen: [20, 20000], maxDia: [20, 6000], maxExit: [3, 5000], maxPc: [3, 100], maxTank: [5, 700], onboardKg: [0.01, 1e5], storage: [0, 360], tmin: [-60, 60], tmax: [-40, 60], quantity: [1, 1e6] };
    for (const k of Object.keys(q)) {
      if (!(k in src)) continue;
      const v = src[k];
      if (lim[k]) {
        if (v === "" || v === null || v === undefined) { q[k] = IRI.blank[k] === null ? null : NaN; }
        else q[k] = Number(v);
        if (q[k] !== null && !(q[k] >= lim[k][0] && q[k] <= lim[k][1])) err[k] = "Enter a value from " + lim[k][0] + " to " + lim[k][1] + ".";
      } else if (Array.isArray(IRI.blank[k])) q[k] = Array.isArray(v) ? v.filter(x => Object.hasOwn(IRI.fluids, x)) : [];
      else if (typeof IRI.blank[k] === "boolean") q[k] = v === true;
      else q[k] = String(v ?? "").slice(0, 2000);
    }
    if (!Object.hasOwn(IRI.uses, q.use)) q.use = "other";
    if (!Object.hasOwn(IRI.ambientBar, q.ambient)) q.ambient = "vacuum";
    if (!["thrust", "impulse", "dv"].includes(q.mode)) q.mode = "thrust";
    if (q.prefer && !Object.hasOwn(IRI.tech, q.prefer)) q.prefer = "";
    if (q.mode === "dv" && !q.payload) err.payload = "Enter the mass to be moved.";
    for (const k of { thrust: ["impulse", "dv"], impulse: ["thrust", "dv"], dv: ["thrust", "impulse"] }[q.mode]) { delete err[k]; if (!isFinite(q[k])) q[k] = IRI.blank[k]; }
    if (q.tmin > q.tmax) err.tmin = "The minimum must be below the maximum.";
    q.engines = Math.round(q.engines); q.starts = Math.round(q.starts);
    return { req: q, errors: err };
  }

  IRI.engine = { cea, idealGas, delivered, hybridRun, solidRun, sizeTech, evaluate, clean, n2oAt, chooseEps, G0 };
})(globalThis);
