/* Run with: node --test "test/*.test.js" */
const test = require("node:test"), assert = require("node:assert/strict");
for (const f of ["performance-data", "data", "engine"]) require("../js/" + f + ".js");
const I = globalThis.IRI, E = I.engine, near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m || ""} got ${a}, expected ${b} within ${tol}`);
const base = { ...I.blank };
const get = (id, q, adj) => E.sizeTech(I.tech[id], { ...base, ...q }, adj);

test("solid Isp matches STAR 48BV (292.1 effective to 294.2 s propellant, NASA NTRS 20240015535)", () => near(get("solid_al", { thrust: 67000, burn: 85 }, { pc: 40, eps: 54.8 }).isp, 293, 3));
test("ideal N2O/paraffin sea-level Isp matches arXiv 2302.06725 (238 s at 27.6 bar, O/F 6.34)", () => {
  const t = I.tech.n2o_paraffin, e = E.chooseEps(t, 6.34, 27.6, 1.01325, 60), p = E.cea(t.set, 6.34, 27.6, e);
  near(p.ispVac - e * 1.01325 / 27.6 * p.cstar / E.G0, 238, 3);
});
test("nitrogen cold gas vacuum Isp is about 69 to 73 s delivered", () => near(get("cold_n2", { thrust: 1, burn: 100 }).isp, 71, 3));
test("hybrid port growth agrees with step-by-step integration of r = a G^n", () => {
  const r = get("n2o_paraffin", { thrust: 2000, burn: 160 }), m = r.run.m0; let R = r.run.R0; const N = 200000, dt = 160 / N;
  for (let i = 0; i < N; i++) R += 0.155e-3 * Math.pow(m / (Math.PI * R * R), 0.5) * dt;
  near(R, r.run.Rf, 2e-4);
});
test("hybrid grain mass equals fuel burned, and thrust and time hit the request", () => {
  for (const id of ["n2o_paraffin", "n2o_paraffin50", "htp_htpb"]) {
    const r = get(id, { thrust: 2000, burn: 160 }), s = r.run;
    near(s.mf, 920 * Math.PI * (s.Rf ** 2 - s.R0 ** 2) * s.L, 1e-6 * s.mf); near(s.Fav, 2000, 2); near(s.trace.at(-1).t, 160, 1e-9);
    const mf = s.trace.reduce((q, p, i) => q + (i ? (p.t - s.trace[i - 1].t) * (s.m0 / p.of + s.m0 / s.trace[i - 1].of) / 2 : 0), 0); near(mf, s.mf, 0.02 * s.mf);
  }
});
test("masses add up and every number is finite for every example and technology", () => {
  for (const x of Object.values(I.examples)) for (const r of E.evaluate(x.req)) {
    near(r.fluids.reduce((q, f) => q + f.m, 0) + r.hw.reduce((q, h) => q + h.m, 0), r.wet, 1e-6 * r.wet, r.t.id);
    for (const v of [r.isp, r.wet, r.dry, r.layout.L, r.layout.D]) assert.ok(isFinite(v) && v > 0, r.t.id);
    near(r.impulse, r.thrust * r.burn, 0.003 * r.impulse, r.t.id);
  }
});
test("velocity-change mode delivers the requested velocity change", () => {
  const q = E.clean({ ...base, mode: "dv", dv: 800, payload: 300, burn: 160 }).req;
  for (const r of E.evaluate(q)) if (!r.diverged) near(r.dv, 800, 2, r.t.id);
});
test("each example has at least one option without a conflict", () => { for (const [k, x] of Object.entries(I.examples)) assert.ok(E.evaluate(x.req)[0].level < 2, k); });
test("limits are enforced", () => {
  const by = q => Object.fromEntries(E.evaluate({ ...base, ...q }).map(r => [r.t.id, r]));
  assert.equal(by({ excluded: ["n2o"] }).n2o_paraffin.level, 2); assert.equal(by({ throttle: 50 }).solid_al.level, 2);
  assert.equal(by({ starts: 3 }).solid_al.level, 2); assert.equal(by({ storage: 24 }).lox_methane.level, 2); assert.equal(by({ maxWet: 1 }).htp_kerosene.level, 2);
});
test("bad input is reported and never reaches the engine", () => {
  const c = E.clean({ thrust: "abc", burn: -3, use: "__proto__", onboard: ["n2", "<b>"], prefer: "constructor", tmin: 50, tmax: 10 });
  assert.ok(c.errors.thrust && c.errors.burn && c.errors.tmin); assert.equal(c.req.use, "other"); assert.deepEqual(c.req.onboard, ["n2"]); assert.equal(c.req.prefer, "");
});
test("random valid requirements never produce invalid numbers", () => {
  let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, lg = (a, b) => a * (b / a) ** rnd();
  for (let i = 0; i < 150; i++) {
    const q = { ...base, thrust: lg(0.1, 50000), burn: lg(0.5, 3000), engines: 1 + Math.floor(rnd() * 5), ambient: ["vacuum", "high", "sea"][i % 3], maxDia: rnd() > 0.5 ? lg(60, 3000) : null, maxLen: rnd() > 0.5 ? lg(100, 5000) : null, tmin: -20 + 30 * rnd(), tmax: 15 + 20 * rnd() };
    for (const r of E.evaluate(q)) assert.ok([r.wet, r.dry, r.isp, r.layout.L, r.layout.D].every(v => isFinite(v) && v > 0), JSON.stringify([r.t.id, q, r.wet, r.isp, r.layout.L]));
  }
});
