/* Questionnaire and results pages. */
{
  const $ = s => document.querySelector(s), E = IRI.engine;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (x, d) => (!isFinite(x) ? "n/a" : d != null ? x.toFixed(d) : x >= 100 ? Math.round(x).toLocaleString("en-GB") : String(+x.toFixed(x >= 10 ? 1 : 2)));
  const KEY = "iri-requirement", PRIVATE = ["name", "company", "email"];

  let form = { ...IRI.blank, ...IRI.examples.kick.req }, step = 0, results = null, req = null, picked = null, adjust = {}, at = 0, example = "kick", errors = {};

  /* ---------- questionnaire definition ---------- */
  const N = (k, label, unit, hint, o = {}) => ({ k, label, unit, hint, kind: "num", ...o });
  const S = (k, label, opts, hint, o = {}) => ({ k, label, opts, hint, kind: "sel", ...o });
  const fluidOpts = Object.entries(IRI.fluids).map(([k, v]) => [k, v.name]);
  const STEPS = [
    { t: "Use", lead: "What the propulsion is for and where it works.", f: [
      S("use", "Intended use", Object.entries(IRI.uses)),
      S("ambient", "Where it fires", [["vacuum", "In space (vacuum)"], ["high", "High altitude, about 10 km"], ["sea", "Near the ground"]]),
      S("endUse", "End use", [["civil", "Civil"], ["defence", "Defence"], ["dual", "Dual use"]], "Decides which export and licensing checks apply."),
      { k: "useNote", label: "Tell us about your system", kind: "area", hint: "Vehicle, mission, interfaces, anything that helps." } ] },
    { t: "Performance", lead: "Give thrust, total impulse or the velocity change you need.", f: [
      { k: "mode", label: "What do you know?", kind: "radio", opts: [["thrust", "Thrust and burn time"], ["impulse", "Total impulse and burn time"], ["dv", "Mass to move and velocity change"]] },
      N("thrust", "Thrust per engine", "N", "Average over the burn.", { mode: "thrust" }),
      N("impulse", "Total impulse", "kN·s", "For all engines together.", { mode: "impulse" }),
      N("dv", "Velocity change", "m/s", "", { mode: "dv" }),
      N("burn", "Total burn time", "s", "Sum of all firings of one engine."),
      N("payload", "Mass to move", "kg", "Everything except the propulsion system. Used for velocity change."),
      N("engines", "Engines firing together", ""),
      N("throttle", "Lowest thrust level", "%", "100% means no throttling."),
      N("starts", "Number of starts", ""),
      { k: "pulsing", label: "Short repeated pulses", kind: "check", text: "Needed, for example for attitude control" } ] },
    { t: "Size and mass", lead: "The space and mass you can give us. Empty means no limit yet.", f: [
      N("maxLen", "Available length", "mm", "Including the nozzle."), N("maxDia", "Available diameter", "mm"), N("maxExit", "Largest nozzle exit diameter", "mm"),
      N("maxWet", "Maximum total mass", "kg", "Loaded with propellant."), N("maxDry", "Maximum dry mass", "kg"),
      N("maxPc", "Highest chamber pressure", "bar", "Only if your system sets one."), N("maxTank", "Highest tank pressure", "bar", "Range safety or launcher limit.") ] },
    { t: "Fluids", lead: "Fluids already in your vehicle can often feed or pressurise the engine.", f: [
      { k: "onboard", label: "Fluids already on board", kind: "multi" },
      N("onboardKg", "Amount available", "kg", "If you know it."), { k: "onboardNote", label: "Pressure, other fluids or details", kind: "text" },
      { k: "excluded", label: "Fluids you cannot accept", kind: "multi" },
      N("storage", "Storage time once loaded", "months"), N("tmin", "Lowest temperature", "°C"), N("tmax", "Highest temperature", "°C", "Sets N2O tank pressure and density.") ] },
    { t: "Programme", lead: "Contact details stay in this browser unless you send or download the request.", f: [
      S("prefer", "Preferred technology", [["", "No preference, show the best fit"], ...IRI.technologies.map(t => [t.id, t.name + " (" + IRI.familyName[t.family].toLowerCase() + ")"])], "We still compare every option."),
      N("quantity", "Units needed", ""), { k: "date", label: "First unit needed by", kind: "month" },
      { k: "name", label: "Your name", kind: "text", auto: "name" }, { k: "company", label: "Company", kind: "text", auto: "organization" }, { k: "email", label: "Email", kind: "text", auto: "email" },
      { k: "notes", label: "Anything else", kind: "area" } ] }
  ];

  /* ---------- questionnaire ---------- */
  function field(f) {
    const id = "f-" + f.k, v = form[f.k], e = errors[f.k], hint = (f.hint ? `<small id="${id}-h">${esc(f.hint)}</small>` : "") + (e ? `<small class="e" id="${id}-e">${esc(e)}</small>` : "");
    const by = (f.hint || e) ? ` aria-describedby="${f.hint ? id + "-h " : ""}${e ? id + "-e" : ""}"` : "", inv = e ? ' aria-invalid="true"' : "";
    if (f.mode && f.mode !== form.mode) return "";
    const w = ["area", "multi", "radio"].includes(f.kind) ? " wide" : "";
    let c;
    if (f.kind === "num") c = `<div class="in"><input id="${id}" name="${f.k}" type="number" step="any" inputmode="decimal" value="${esc(v ?? "")}"${by}${inv}>${f.unit ? `<span>${f.unit}</span>` : ""}</div>`;
    else if (f.kind === "sel") c = `<select id="${id}" name="${f.k}"${by}>${f.opts.map(([a, b]) => `<option value="${a}"${a === v ? " selected" : ""}>${esc(b)}</option>`).join("")}</select>`;
    else if (f.kind === "area") c = `<textarea id="${id}" name="${f.k}" rows="3"${by}>${esc(v)}</textarea>`;
    else if (f.kind === "text" || f.kind === "month") c = `<div class="in"><input id="${id}" name="${f.k}" type="${f.kind}" value="${esc(v)}"${f.auto ? ` autocomplete="${f.auto}"` : ""}${by}></div>`;
    else {
      const opts = f.kind === "multi" ? fluidOpts : f.kind === "check" ? [["1", f.text]] : f.opts;
      const on = a => (f.kind === "multi" ? v.includes(a) : f.kind === "check" ? v : v === a);
      return `<div class="f${w}" role="${f.kind === "radio" ? "radiogroup" : "group"}" aria-labelledby="${id}"><span class="lab" id="${id}">${esc(f.label)}</span><div class="chips">${opts.map(([a, b]) => `<label><input type="${f.kind === "radio" ? "radio" : "checkbox"}" id="${id}-${a}" name="${f.k}" value="${a}"${on(a) ? " checked" : ""}>${esc(b)}</label>`).join("")}</div>${hint}</div>`;
    }
    return `<div class="f${w}${e ? " bad" : ""}"><label for="${id}">${esc(f.label)}</label>${c}${hint}</div>`;
  }
  function drawForm(focus) {
    $("#examples").innerHTML = Object.entries(IRI.examples).map(([k, x]) => `<button type="button" data-ex="${k}" aria-pressed="${k === example}"><b>${x.label}</b><small>${x.note}</small></button>`).join("");
    $("#steps").innerHTML = STEPS.map((s, i) => `<li><button type="button" data-step="${i}"${i === step ? ' aria-current="step"' : ""} class="${s.f.some(f => errors[f.k]) ? "err" : ""}">${s.t}${s.f.some(f => errors[f.k]) ? " (check)" : ""}</button></li>`).join("");
    const s = STEPS[step], last = step === STEPS.length - 1;
    $("#form").innerHTML = `<fieldset><legend tabindex="-1">${s.t}</legend><p class="lead">${s.lead}</p><div class="grid">${s.f.map(field).join("")}</div></fieldset>
      <div class="acts">${step ? '<button type="button" class="btn" id="back">Back</button>' : ""}${last ? "" : '<button type="button" class="btn" id="next">Next</button>'}<button type="submit" class="btn go" id="size">Size my propulsion</button><button type="button" class="btn" id="clear">Clear all answers</button></div>`;
    if (focus) $(focus)?.focus();
  }
  function read(el) {
    const k = el.name; if (!(k in form)) return;
    if (el.type === "checkbox" && Array.isArray(form[k])) form[k] = el.checked ? [...form[k], el.value] : form[k].filter(x => x !== el.value);
    else if (el.type === "checkbox") form[k] = el.checked;
    else form[k] = el.type === "number" ? (el.value === "" ? null : Number(el.value)) : el.value;
    example = null; save();
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(form)); } catch {} };

  /* ---------- results ---------- */
  function show(page, push = true) {
    $("#ask").hidden = page !== "ask"; $("#out").hidden = page !== "out";
    $("#tab-ask").toggleAttribute("aria-current", page === "ask"); $("#tab-out").toggleAttribute("aria-current", page === "out");
    $("#tab-out").disabled = !results;
    if (push && !IRI.config.preview) history.replaceState(null, "", page === "out" ? "#r=" + encodeReq(form) : location.pathname + location.search);
    scrollTo(0, 0);
  }
  function encodeReq(q) {
    const d = {}; for (const k in q) if (!PRIVATE.includes(k) && JSON.stringify(q[k]) !== JSON.stringify(IRI.blank[k])) d[k] = q[k];
    return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(d)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decodeReq(s) {
    try { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)))); } catch { return null; }
  }
  function run() {
    const c = E.clean(form); errors = c.errors;
    const i = STEPS.findIndex(s => s.f.some(f => errors[f.k]));
    if (i >= 0) { step = i; show("ask"); drawForm(".bad input"); return false; }
    req = c.req; adjust = {}; at = 0; results = E.evaluate(req);
    picked = req.prefer || results[0].t.id;
    show("out"); drawOut(); return true;
  }
  const LV = ["Meets your limits", "Possible, with open points", "Does not meet a limit"];
  const tag = l => `<span class="tag l${l}">${LV[l]}</span>`;
  const cur = () => results.find(r => r.t.id === picked);
  const row = (a, b) => `<tr><td>${a}</td><td class="n">${b}</td></tr>`;

  function asked() {
    const p = [req.mode === "dv" ? `${num(req.dv)} m/s for ${num(req.payload)} kg in ${num(req.burn)} s` : req.mode === "impulse" ? `${num(req.impulse)} kN·s in ${num(req.burn)} s` : `${num(req.thrust)} N for ${num(req.burn)} s`];
    if (req.engines > 1) p.push(req.engines + " engines");
    p.push({ vacuum: "in vacuum", high: "at high altitude", sea: "near the ground" }[req.ambient]);
    return p.join(", ");
  }
  function drawOut() {
    const r = cur(), best = results[0], t = r.t, maxWet = Math.max(...results.filter(x => x.level < 2 || x === r).map(x => x.wet)) * 1.02;
    const others = r === best ? (r.level === 2 ? "No option meets every limit yet. This one is closest." : "This is the best fit among " + results.length + " options.")
      : `You are looking at ${req.prefer === t.id ? "your preferred technology" : "an alternative"}. The best fit overall is ${best.t.name} at ${num(best.wet)} kg.`;
    $("#out").innerHTML = `
    <section class="hero"><div class="in-w">
      <h1>${t.name}, ${num(r.wet)} kg loaded</h1>
      <p class="sub">For ${asked()}. ${others}</p>
      <div class="hero-g"><div><div id="drawing"></div>
        <div class="time"><label for="at">Time in burn</label><input id="at" type="range" min="0" max="100" value="${at * 100}"><output id="at-o" for="at"></output></div>
        <p class="live" id="live"></p></div>
        <div>${tag(r.level)}<dl class="kpi" style="margin-top:12px">${kpis(r)}</dl></div></div>
      <div class="acts"><button type="button" class="btn go" id="edit">Change requirements</button>${IRI.config.requestEmail ? '<button type="button" class="btn" id="mail">Email to IRI</button>' : ""}${IRI.config.preview ? '' : '<button type="button" class="btn" id="save">Download request</button><button type="button" class="btn" id="link">Copy link</button><button type="button" class="btn" id="print">Print or save PDF</button>'}</div>
    </div></section>

    <section><div class="in-w"><h2>Compare every option</h2>
      <p class="key" style="margin-top:8px"><span><i style="background:#1f6fc4"></i>Propellant and gas</span><span><i style="background:#ff5a1f"></i>Dry mass</span></p>
      <div class="scroll"><table id="cmp"><thead><tr><th style="padding-left:10px">Solution</th><th>Result</th><th class="n">Specific impulse</th><th class="n">Loaded mass</th><th></th><th class="n">Length × diameter</th><th>Main point</th></tr></thead><tbody>
      ${results.map(x => { const k = x.checks.find(c => c[0] === "bad") || x.checks.find(c => c[0] === "warn"), over = x.wet > maxWet, w = m => Math.max(1, m / (over ? x.wet : maxWet) * 146);
        return `<tr data-t="${x.t.id}" class="${x === r ? "on" : ""}"><td><button type="button" id="pick-${x.t.id}" data-t="${x.t.id}" aria-pressed="${x === r}">${x.t.name}</button></td><td>${tag(x.level)}</td><td class="n">${num(x.isp, 0)} s</td><td class="n">${num(x.wet)} kg</td><td>${over ? "" : `<div class="bar" title="${num(x.wet - x.dry)} kg propellant and gas, ${num(x.dry)} kg dry"><i style="background:#1f6fc4;width:${w(x.wet - x.dry)}px"></i><i style="background:#ff5a1f;width:${w(x.dry)}px"></i></div>`}</td><td class="n">${num(x.layout.L * 1000, 0)} × ${num(x.layout.D * 1000, 0)} mm</td><td class="why">${k ? k[1] : "No conflict found with your answers."}</td></tr>`; }).join("")}
      </tbody></table></div></div></section>

    <section class="white"><div class="in-w"><h2>How ${t.name} performs</h2><div class="charts" id="charts"></div></div></section>

    <section id="tune-sec"><div class="in-w"><h2>Try other design choices</h2><p class="lead" style="margin-bottom:0">Moving a slider sizes this solution again.</p><div class="tune">${tuners(r)}</div>
      <div class="acts" style="margin-top:14px"><button type="button" class="btn" id="reset">Back to the first sizing</button></div></div></section>

    <section class="white"><div class="in-w two">
      <div><h2>Check against your answers</h2><ul class="checks">${checks(r)}</ul></div>
      <div><h2>Fit with your system</h2><ul class="plain">${r.integration.notes.map(n => `<li>${esc(n)}</li>`).join("") || "<li>Add the fluids you carry to see what can be shared.</li>"}</ul>
        ${law(r)}</div>
    </div></section>

    <section><div class="in-w two">
      <div><h2>Dimensions and operating point</h2><table>${dims(r)}</table></div>
      <div><h2>Mass</h2><table>${r.fluids.map(f => row(esc(f.fluid ? IRI.fluids[f.fluid].name : f.name) + ", " + f.role, num(f.m) + " kg")).join("")}${r.hw.map(h => row(h.name, num(h.m) + " kg")).join("")}${row("<b>Loaded mass</b>", `<b>${num(r.wet)} kg</b>`)}</table></div>
    </div></section>

    <section class="white"><div class="in-w"><h2>What this sizing assumes</h2><ul class="plain">${basis(r)}</ul>
      <details><summary>Performance values as a table</summary><div class="scroll"><table>${traceTable(r)}</table></div></details></div></section>`;
    moment(); charts();
  }
  function kpis(r) {
    const k = [["Specific impulse", num(r.isp, 0), "s"], ["Average thrust", num(r.thrust), "N"], ["Burn time", num(r.burn), "s"], ["Total impulse", num(r.impulse / 1000), "kN·s"], ["Propellant used", num(r.prop), "kg"], ["Dry mass", num(r.dry), "kg"]];
    k.push(["Length", num(r.layout.L * 1000, 0), "mm"], r.dv ? ["Velocity change", num(r.dv, 0), "m/s"] : ["Diameter", num(r.layout.D * 1000, 0), "mm"]);
    return k.map(([a, b, c]) => `<div><dt>${a}</dt><dd>${b} <small>${c}</small></dd></div>`).join("");
  }
  function moment() {
    const r = cur(), tr = r.run.trace, q = tr[Math.round(at * (tr.length - 1))];
    $("#drawing").innerHTML = IRI.draw.rocket(r, req, at); $("#at-o").textContent = num(at * r.burn, r.burn < 20 ? 1 : 0) + " s of " + num(r.burn) + " s";
    const p = [num(q.F) + " N per engine", num(q.pc) + " bar in the chamber"];
    if (q.port) p.push("port " + num(q.port, 0) + " mm", "fuel burns at " + num(q.rr) + " mm/s");
    $("#live").textContent = p.join(", ");
  }
  function charts() {
    const r = cur(), tr = r.run.trace, t = r.t, list = [], ser = k => tr.map(p => [p.t, p[k]]), now = at * r.burn;
    const T = { xUnit: "seconds", mark: now };
    list.push(["Thrust per engine", { pts: ser("F"), unit: "N", ...T }], ["Chamber pressure", { pts: ser("pc"), unit: "bar", ...T }]);
    if (t.family === "hybrid") list.push(["Fuel regression rate", { pts: ser("rr"), unit: "mm/s", ...T }], ["Port diameter", { pts: ser("port"), unit: "mm", ...T }]);
    if (r.o.of) { const s = IRI.cea.sets[t.set].of, a = s[0], b = s[s.length - 1]; list.push(["Vacuum specific impulse by mixture ratio", { pts: Array.from({ length: 41 }, (_, i) => { const x = a + (b - a) * i / 40; return [x, E.delivered(t, x, r.o.pc, r.o.eps).ispVac]; }), unit: "s", xUnit: "oxidiser to fuel, by mass", mark: r.o.of, zero: false }]); }
    list.push(["Vacuum specific impulse by expansion ratio", { pts: Array.from({ length: 41 }, (_, i) => { const x = 3 * (150 / 3) ** (i / 40); return [x, E.delivered(t, r.o.of, r.o.pc, x).ispVac]; }), unit: "s", xUnit: "nozzle expansion ratio", mark: r.o.eps, zero: false }]);
    $("#charts").innerHTML = list.map(([h, o], i) => `<div class="chart"><h3>${h}, ${o.unit}</h3><svg id="ch${i}" role="img" aria-label="${h}"></svg></div>`).join("");
    list.forEach(([, o], i) => IRI.draw.line($("#ch" + i), o));
  }
  function tuners(r) {
    const t = r.t, a = [], s = (k, l, min, max, st, v, u) => a.push(`<div><label for="tn-${k}">${l}<output id="tno-${k}">${num(v, st < 1 ? 1 : 0)}${u}</output></label><input type="range" id="tn-${k}" data-k="${k}" data-u="${u}" min="${min}" max="${max}" step="${st}" value="${v}"></div>`);
    s("pc", "Chamber pressure", t.family === "cold" ? 2 : 5, t.family === "solid" ? 90 : t.family === "cold" ? 12 : 40, 1, r.o.pc, " bar");
    if (t.of) { const o = IRI.cea.sets[t.set].of; s("of", "Oxidiser to fuel ratio", o[0], o[o.length - 1], 0.1, r.o.of, ""); }
    s("eps", IRI.ambientBar[req.ambient] ? "Largest expansion ratio" : "Nozzle expansion ratio", 5, 200, 1, Math.round(adjust[t.id]?.eps ?? r.o.eps), "");
    if (t.g0) s("g0", "Starting oxidiser flux", 80, 500, 10, r.o.g0, " kg/m²s");
    if (t.erosion) a.push(`<div class="chips"><label for="tn-low"><input type="checkbox" id="tn-low"${adjust[t.id]?.lowErosion ? " checked" : ""}>Low-erosion throat insert</label></div>`);
    return a.join("");
  }
  function checks(r) {
    const w = { bad: "Conflict", warn: "Open point", note: "Note" }, o = { bad: 0, warn: 1, note: 2 }, ok = [];
    if (req.maxWet && r.wet <= req.maxWet) ok.push(`Mass is ${num(r.wet)} kg, inside your ${num(req.maxWet)} kg.`);
    if (req.maxLen && r.layout.L * 1000 <= req.maxLen) ok.push(`Length is ${num(r.layout.L * 1000, 0)} mm, inside your ${num(req.maxLen)} mm.`);
    if (req.maxDia && r.layout.D * 1000 <= req.maxDia) ok.push(`Diameter is ${num(r.layout.D * 1000, 0)} mm, inside your ${num(req.maxDia)} mm.`);
    const li = (c, b, m) => `<li><b class="${c}">${b}</b><span>${esc(m)}</span></li>`;
    return [...r.checks].sort((a, b) => o[a[0]] - o[b[0]]).map(c => li(c[0], w[c[0]], c[1])).join("") + ok.map(m => li("ok", "Fits", m)).join("");
  }
  function law(r) {
    if (r.t.family !== "hybrid") return "";
    const l = r.t.law;
    return `<h2 style="margin-top:30px">Fuel regression law</h2><p class="law">r = ${l.a} · G<sub>ox</sub><sup>${l.n}</sup></p><p>r in mm/s, oxidiser flux G<sub>ox</sub> in kg/m²s. Source: ${esc(l.source)}. The app integrates it over the burn for one round port, and sets the grain length from the fuel mass.</p>`;
  }
  function dims(r) {
    const i = r.info, o = r.o, mm = x => num(x * 1000, 0) + " mm", a = [["Arrangement", r.layout.label], ["Overall length and diameter", mm(r.layout.L) + " × " + mm(r.layout.D)]];
    for (const f of r.fluids) if (f.p) a.push([IRI.fluids[f.fluid].name + (f.role === "pressurant" ? " bottle" : " tank"), num(f.V * 1000) + " L at " + num(f.p, 0) + " bar"]);
    a.push([r.t.family === "solid" ? "Motor case" : "Chamber", mm(r.sys.motor.len) + " long, " + mm(r.sys.motor.d) + " across"]);
    if (i.grainD) a.push([r.t.family === "hybrid" ? "Fuel grain, single round port" : i.grain, mm(i.grainL) + " long, " + mm(i.grainD) + " across"], [r.t.family === "solid" ? "Burn thickness" : "Fuel thickness burned", num(i.web, 0) + " mm"]);
    if (i.port0) a.push(["Port at start and end", mm(i.port0) + " to " + mm(i.port1)]);
    if (i.burnRate) a.push([r.t.family === "solid" ? "Burn rate needed" : "Average regression rate", num(i.burnRate) + " mm/s"]);
    a.push(["Throat at start and end", num(r.run.rt0 * 2000, 1) + " to " + num(r.run.rt1 * 2000, 1) + " mm"], ["Nozzle exit diameter", mm(2 * r.run.re)], ["Expansion ratio at start", num(o.eps, 0)], ["Chamber pressure at start", num(o.pc) + " bar"]);
    if (o.of) a.push(["Oxidiser to fuel ratio", num(o.of, 1)]);
    a.push(["Mass flow per engine", num(r.thrustEach / (r.isp * E.G0)) + " kg/s"]);
    return a.map(([x, y]) => row(x, y)).join("");
  }
  function basis(r) {
    const A = IRI.assume, f = r.t.family, a = [];
    a.push(f === "cold" ? "Performance comes from perfect-gas nozzle flow at 15 °C." : "Ideal performance comes from NASA CEA, shifting equilibrium.");
    a.push(`Delivered performance is ${(A.etaCstar[f] * A.etaNozzle[f] * 100).toFixed(0)}% of ideal, split between combustion and nozzle losses.`);
    if (r.t.erosion) { const k = A.erosion[r.t.erosion] * (adjust[r.t.id]?.lowErosion ? A.erosion.lowErosionFactor : 1); a.push(`The throat radius erodes by ${+k.toPrecision(2)} mm/s per bar of chamber pressure${r.t.erosion === "hybrid_n2o" && !adjust[r.t.id]?.lowErosion ? ", from a published model of graphite with N2O" : ", our assumption"}.`); }
    if (f === "hybrid") a.push("Oxidiser flow is constant during the burn. A self-pressurised N2O tank cools and loses pressure, so a real motor needs flow control or accepts falling thrust.");
    if (r.info.selfPressurised) a.push(`${A.vapourLeft * 100}% extra N2O is loaded because vapour stays in the tank.`);
    a.push(`Dry mass uses textbook estimates for tanks, chamber and nozzle, plus ${A.structureFraction * 100}% structure and ${A.dryMargin * 100}% growth margin. Expect it to move by 20 to 30%.`);
    a.push("Heat transfer, combustion stability, cost and delivery time are not assessed here. IRI answers those after reading your request.");
    return a.map(x => `<li>${x}</li>`).join("");
  }
  function traceTable(r) {
    const tr = r.run.trace, h = r.t.family === "hybrid", n = tr.length > 2 ? 9 : 2, pick = Array.from({ length: n }, (_, i) => tr[Math.round(i / (n - 1) * (tr.length - 1))]);
    const c = [["Time, s", "t"], ["Thrust, N", "F"], ["Pressure, bar", "pc"], ["Specific impulse, s", "isp"], ...(h ? [["Regression, mm/s", "rr"], ["Port, mm", "port"], ["Flux, kg/m²s", "G"], ["Oxidiser to fuel", "of"]] : [])];
    return `<thead><tr>${c.map(x => `<th class="n">${x[0]}</th>`).join("")}</tr></thead><tbody>${pick.map(p => `<tr>${c.map(x => `<td class="n">${num(p[x[1]])}</td>`).join("")}</tr>`).join("")}</tbody>`;
  }

  /* ---------- sharing ---------- */
  function toast(m) { $("#toast")?.remove(); const d = document.createElement("div"); d.id = "toast"; d.setAttribute("role", "status"); d.textContent = m; document.body.append(d); setTimeout(() => d.remove(), 3500); }
  function record() {
    const s = r => ({ technology: r.t.name, result: LV[r.level], specificImpulse_s: +r.isp.toFixed(1), thrust_N: +r.thrust.toFixed(1), loadedMass_kg: +r.wet.toFixed(2), dryMass_kg: +r.dry.toFixed(2), length_mm: Math.round(r.layout.L * 1000), diameter_mm: Math.round(r.layout.D * 1000), points: r.checks.map(c => c[1]) });
    return { tool: "IRI propulsion sizing", version: 1, requirement: req, selected: s(cur()), designChoices: adjust[picked] || {}, allOptions: results.map(s) };
  }
  const resize = () => { const id = picked; results = E.evaluate(req, adjust); picked = id; };

  /* ---------- events ---------- */
  $("#form").addEventListener("input", e => { read(e.target); $("#examples [aria-pressed=true]")?.setAttribute("aria-pressed", "false"); });
  $("#form").addEventListener("change", e => { if (e.target.name === "mode") drawForm("#f-mode-" + form.mode); });
  $("#form").addEventListener("submit", e => { e.preventDefault(); run(); });
  document.addEventListener("click", async e => {
    const b = e.target.closest("button,a,tr[data-t]"); if (!b) return;
    const d = b.dataset, go = i => { step = i; drawForm("legend"); };
    if (d.ex) { const keep = Object.fromEntries(PRIVATE.map(k => [k, form[k]])); form = { ...IRI.blank, ...IRI.examples[d.ex].req, ...keep }; example = d.ex; errors = {}; save(); run(); }
    else if (d.step) go(+d.step);
    else if (d.t) { picked = d.t; at = 0; drawOut(); scrollTo({ top: 0 }); }
    else switch (b.id) {
      case "back": go(step - 1); break;
      case "next": go(step + 1); break;
      case "clear": form = { ...IRI.blank }; example = null; errors = {}; step = 0; save(); drawForm("legend"); toast("All answers cleared"); break;
      case "home": e.preventDefault(); case "edit": case "tab-ask": show("ask"); drawForm(); break;
      case "tab-out": run(); break;
      case "reset": delete adjust[picked]; resize(); drawOut(); $("#tune-sec").scrollIntoView(); break;
      case "print": print(); break;
      case "save": { const u = URL.createObjectURL(new Blob([JSON.stringify(record(), null, 2)], { type: "application/json" })), a = document.createElement("a"); a.href = u; a.download = "iri-propulsion-request.json"; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); break; }
      case "link": try { await navigator.clipboard.writeText(location.href.split("#")[0] + "#r=" + encodeReq(form)); toast("Link copied. It leaves out your contact details."); } catch { toast("Copy is blocked here. Use the address bar instead."); } break;
      case "mail": { const r = cur(), x = [`Requirement: ${asked()}`, `Selected: ${r.t.name}, ${num(r.wet)} kg, ${num(r.isp, 0)} s`, `Name: ${req.name}`, `Company: ${req.company}`, `Email: ${req.email}`, "", req.useNote, req.notes, "", "Full request: " + location.href.split("#")[0] + "#r=" + encodeReq(form)]; location.href = "mailto:" + IRI.config.requestEmail + "?subject=" + encodeURIComponent("Propulsion request: " + asked()) + "&body=" + encodeURIComponent(x.join("\n")); }
    }
  });
  $("#out").addEventListener("input", e => {
    if (e.target.id === "at") { at = e.target.value / 100; moment(); }
    else if (e.target.dataset.k) $("#tno-" + e.target.dataset.k).textContent = num(+e.target.value, e.target.step < 1 ? 1 : 0) + e.target.dataset.u;
  });
  $("#out").addEventListener("change", e => {
    const el = e.target, a = (adjust[picked] ??= {});
    if (el.id === "at") return charts();
    if (el.id === "tn-low") a.lowErosion = el.checked; else if (el.dataset.k) a[el.dataset.k] = +el.value; else return;
    const y = el.getBoundingClientRect().top, id = el.id; resize(); drawOut();
    const n = $("#" + id); n.focus({ preventScroll: true }); scrollBy(0, n.getBoundingClientRect().top - y);
  });
  let wide = innerWidth; addEventListener("resize", () => { if (innerWidth !== wide) { wide = innerWidth; if (results && !$("#out").hidden) charts(); } });

  /* ---------- start ---------- */
  const m = location.hash.match(/^#r=([\w-]+)$/), shared = m && decodeReq(m[1]);
  if (shared) { form = E.clean(shared).req; for (const k in form) if (Number.isNaN(form[k])) form[k] = null; example = null; run(); drawForm(); }
  else { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) { form = { ...IRI.blank, ...E.clean(s).req }; for (const k in form) if (Number.isNaN(form[k])) form[k] = null; example = null; } } catch {} show("ask", false); drawForm(); }
}
