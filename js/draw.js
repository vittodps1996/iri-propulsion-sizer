/* Scaled drawing and line charts, returned as SVG strings. */
(function (g) {
  const IRI = (g.IRI = g.IRI || {});
  const f = (x, d = 1) => +x.toFixed(d);
  const color = { n2o: "#4f9be0", htp: "#6bb7c9", lox: "#8ec6f2", kerosene: "#e2a33c", ethanol: "#c9a1dd", methane: "#a7c46a", n2: "#8d99ab", he: "#8d99ab" };
  const short = { n2o: "N2O", htp: "HTP", lox: "LOX", kerosene: "Kerosene", ethanol: "Ethanol", methane: "Methane", n2: "N2", he: "He" };

  /* side view, nose left and nozzle right; at = fraction of the burn elapsed */
  function rocket(r, req, at = 0) {
    const Y = r.layout, W = 760, envL = (req.maxLen || 0) / 1000, envD = (req.maxDia || 0) / 1000;
    const L = Math.max(Y.L, envL), D = Math.max(Y.D, envD), padT = 40, padL = 14, endView = Y.kind === "ring";
    const wSide = endView ? 540 : W - 2 * padL, sc = Math.min((wSide - 10) / L, 330 / D, endView ? 280 / D : 1e9);
    const H = Math.max(D * sc, 110) + padT + 46, cy = padT + (H - padT - 46) / 2, X = x => padL + x * sc, o = [];
    const tr = r.run.trace, q = tr[Math.round(at * (tr.length - 1))];
    const txt = (x, y, s, a = "middle", c = "#fff", z = 14) => `<text x="${f(x)}" y="${f(y)}" text-anchor="${a}" fill="${c}" font-size="${z}">${s}</text>`;
    if (envL || envD) {
      const l = (envL || Y.L) * sc, d = (envD || Y.D) * sc;
      o.push(`<rect x="${f(X(0))}" y="${f(cy - d / 2)}" width="${f(l)}" height="${f(d)}" fill="none" stroke="#ff8a5e" stroke-dasharray="6 5" stroke-width="1.5"/>`);
      o.push(txt(X(0), cy - d / 2 - 8, "Your envelope", "start", "#ff9b75"));
    }
    const labels = [];
    const vessel = (p, y, front) => {
      const x = X(p.x), w = p.len * sc, h = 2 * p.r * sc, c = color[p.fluid] || "#8d99ab", id = "c" + o.length;
      const rx = p.sphere ? h / 2 : Math.min(h / 4, w / 2), sh = p.sphere ? `<circle cx="${f(x + w / 2)}" cy="${f(y)}" r="${f(h / 2)}"` : `<path d="M${f(x + rx)} ${f(y - h / 2)}H${f(x + w - rx)}A${f(rx)} ${f(h / 2)} 0 0 1 ${f(x + w - rx)} ${f(y + h / 2)}H${f(x + rx)}A${f(rx)} ${f(h / 2)} 0 0 1 ${f(x + rx)} ${f(y - h / 2)}Z"`;
      const left = p.type === "bottle" ? 1 : 1 - at * 0.94, fx = x + w * (1 - left);
      o.push(`<clipPath id="${id}">${sh}/></clipPath>${sh} fill="#38445a"/><rect clip-path="url(#${id})" x="${f(fx)}" y="${f(y - h / 2)}" width="${f(w * left)}" height="${f(h)}" fill="${c}"/><rect clip-path="url(#${id})" x="${f(x)}" y="${f(y + h * 0.18)}" width="${f(w)}" height="${f(h)}" fill="#0b1018" opacity=".22"/>${sh} fill="none" stroke="#e8ebf0" stroke-width="1.5"/>`);
      if (front !== false && h > 20 && w > 34) labels.push(txt(x + w / 2, y + 5, short[p.fluid] || "", "middle", "#0f1520", 15));
    };
    const parts = Y.parts, ringTanks = parts.filter(p => p.type === "tank" && p.y > 0);
    for (const p of parts) {
      if (p.type === "bottle" || p.type === "tank" && !p.y) vessel(p, cy);
      if (p.type === "tank" && p.y) { const c = Math.cos(p.ang); if (Math.abs(c) > 0.3) vessel(p, cy - p.y * c * sc); }
      if (p.type === "thrusters") for (let i = 0; i < Math.min(p.n, 4); i++) {
        const y = cy + (i - (Math.min(p.n, 4) - 1) / 2) * 22, x = X(p.x) + 4;
        o.push(`<path d="M${f(x)} ${f(y - 4)}h9l10 -4v16l-10 -4h-9z" fill="#ff5a1f"/>`); if (!i) labels.push(txt(x + 30, y + 5, p.n > 1 ? p.n + " thrusters" : "Thruster", "start"));
      }
      if (p.type === "motor" || p.type === "nozzle") {
        const ys = p.n === 1 ? [0] : p.n === 2 ? [-p.pitch, p.pitch] : [...new Set(Array.from({ length: p.n }, (_, i) => f(p.pitch * Math.cos(2 * Math.PI * i / p.n), 4)))];
        for (const dy of ys) {
          const y = cy + dy * sc;
          if (p.type === "motor") {
            const x = X(p.x), w = p.len * sc, h = 2 * p.r * sc, G = r.sys.grain;
            o.push(`<rect x="${f(x)}" y="${f(y - h / 2)}" width="${f(w)}" height="${f(h)}" rx="3" fill="${G ? "#4a2a1e" : "#66718a"}" stroke="#e8ebf0" stroke-width="1.5"/>`);
            if (G) {
              const gx = X(p.x + (G.pre || 0)), gh = G.D * sc, gw = G.L * sc, solid = r.t.family === "solid";
              if (G.end) o.push(`<rect x="${f(gx)}" y="${f(y - gh / 2)}" width="${f(gw * (1 - at))}" height="${f(gh)}" fill="#c9b79c"/><rect x="${f(gx + gw * (1 - at) - 2)}" y="${f(y - gh / 2)}" width="3" height="${f(gh)}" fill="#ff5a1f"/>`);
              else {
                const port = solid ? G.bore + (G.D - G.bore) * at : q.port / 1000;
                const web = Math.max(0, (gh - port * sc) / 2);
                o.push(`<rect x="${f(gx)}" y="${f(y - gh / 2)}" width="${f(gw)}" height="${f(gh)}" fill="#ff7a3d" opacity=".8"/><rect x="${f(gx)}" y="${f(y - gh / 2)}" width="${f(gw)}" height="${f(web)}" fill="#ead9bd"/><rect x="${f(gx)}" y="${f(y + gh / 2 - web)}" width="${f(gw)}" height="${f(web)}" fill="#ead9bd"/>`);
              }
              if (!endView && (!dy || p.n > 1 && dy === ys[0])) labels.push(txt(x + w / 2, y + h / 2 + 17, solid ? "Propellant grain" : "Fuel grain", "middle", "#ead9bd"));
            } else if (!endView && w > 6 && dy === ys[0]) labels.push(txt(x + w / 2, y + Math.max(h / 2, 6) + 17, "Engine"));
          } else {
            const x = X(p.x), w = p.len * sc, a = Math.max(p.r0 * sc, 1), b = p.r1 * sc;
            o.push(`<path d="M${f(x)} ${f(y - a)}Q${f(x + w * 0.3)} ${f(y - b * 0.72)} ${f(x + w)} ${f(y - b)}V${f(y + b)}Q${f(x + w * 0.3)} ${f(y + b * 0.72)} ${f(x)} ${f(y + a)}Z" fill="#8f98a8" stroke="#e8ebf0" stroke-width="1.5"/><path d="M${f(x)} ${f(y)}L${f(x + w)} ${f(y + b)}Q${f(x + w * 0.3)} ${f(y + b * 0.72)} ${f(x)} ${f(y + a)}Z" fill="#0b1018" opacity=".25"/>`);
          }
        }
      }
    }
    if (endView) { const nz = parts.find(p => p.type === "nozzle"); labels.push(txt(X(nz.x + nz.len) + 8, cy + 5, r.sys.grain ? "Hybrid motor" : "Engine", "start")); }
    o.push(...labels);
    const y0 = H - 22, dim = (Y.L * 1000).toFixed(0) + " mm long, " + (Y.D * 1000).toFixed(0) + " mm across";
    o.push(`<path d="M${f(X(0))} ${y0 - 5}v10M${f(X(0))} ${y0}H${f(X(Y.L))}M${f(X(Y.L))} ${y0 - 5}v10" stroke="#b9c0cc" fill="none"/>`, txt(X(0), y0 + 18, dim, "start", "#cfd5de"));
    if (endView) {
      const cx = 560 + 95, s2 = Math.min(180 / D, sc * 1.0), mo = parts.find(p => p.type === "motor"), nz = parts.find(p => p.type === "nozzle");
      if (envD) o.push(`<circle cx="${cx}" cy="${f(cy)}" r="${f(envD / 2 * s2)}" fill="none" stroke="#ff8a5e" stroke-dasharray="6 5" stroke-width="1.5"/>`);
      ringTanks.forEach(p => o.push(`<circle cx="${f(cx + p.y * Math.sin(p.ang) * s2)}" cy="${f(cy - p.y * Math.cos(p.ang) * s2)}" r="${f(p.r * s2)}" fill="${color[p.fluid]}" stroke="#e8ebf0" stroke-width="1.5"/>`));
      const eng = Array.from({ length: mo.n }, (_, i) => mo.n > 1 ? [mo.pitch * Math.sin(2 * Math.PI * i / mo.n), mo.pitch * Math.cos(2 * Math.PI * i / mo.n)] : [0, 0]);
      eng.forEach(([a, b]) => o.push(`<circle cx="${f(cx + a * s2)}" cy="${f(cy - b * s2)}" r="${f(Math.max(mo.r, nz.r1) * s2)}" fill="#66718a" stroke="#e8ebf0" stroke-width="1.5"/>`));
      o.push(txt(cx, y0 + 18, "View along the axis", "middle", "#cfd5de"));
    }
    return `<svg viewBox="0 0 ${W} ${f(H)}" role="img" aria-label="Scaled side view: ${Y.label}, ${dim}">${o.join("")}</svg>`;
  }

  function ticks(a, b, n = 4) {
    const raw = (b - a) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].find(k => k * p >= raw * 0.99) * p, out = [];
    for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + s * 1e-6; v += s) out.push(+v.toPrecision(10));
    return out;
  }
  /* one series, optional marked x; zero = start the axis at zero */
  function line(el, { pts, unit, xUnit, mark, markLabel, zero = true }) {
    const W = el.clientWidth || 340, H = 200, l = 46, r = 14, t = 14, b = 34, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const hi0 = Math.max(...ys), lo0 = Math.min(...ys), pad = (hi0 - lo0) * 0.12 || hi0 * 0.1;
    const T = ticks(zero ? 0 : lo0 - pad, hi0 + (zero ? hi0 * 0.05 : pad)), st = T[1] - T[0], lo = zero ? 0 : T[0], hi = Math.max(T[T.length - 1], hi0) === T[T.length - 1] ? T[T.length - 1] : T[T.length - 1] + st;
    if (hi !== T[T.length - 1]) T.push(hi);
    const x0 = xs[0], x1 = xs[xs.length - 1], X = v => l + (v - x0) / (x1 - x0) * (W - l - r), Y = v => H - b - (v - Math.min(lo, lo0)) / (hi - Math.min(lo, lo0)) * (H - t - b);
    const near = v => pts.reduce((a, p) => Math.abs(p[0] - v) < Math.abs(a[0] - v) ? p : a), fmt = v => Math.abs(v) >= 100 ? v.toFixed(0) : +v.toPrecision(3);
    const at = v => { const p = near(v), end = X(p[0]) > W - 110; return `<line x1="${f(X(p[0]))}" x2="${f(X(p[0]))}" y1="${t}" y2="${H - b}" stroke="#5b6472"/><circle cx="${f(X(p[0]))}" cy="${f(Y(p[1]))}" r="5" fill="#1f6fc4" stroke="#fff" stroke-width="2"/><text x="${f(X(p[0]) + (end ? -8 : 8))}" y="${t + 2}" text-anchor="${end ? "end" : "start"}" style="fill:#1b2330;font-weight:700">${fmt(p[1])} ${unit}</text>`; };
    el.innerHTML = T.map(v => `<line x1="${l}" x2="${W - r}" y1="${f(Y(v))}" y2="${f(Y(v))}" stroke="#e4e1da"/><text x="${l - 6}" y="${f(Y(v) + 4)}" text-anchor="end">${fmt(v)}</text>`).join("") +
      ticks(x0, x1, W < 360 ? 4 : 5).map(v => `<text x="${f(X(v))}" y="${H - 16}" text-anchor="middle">${fmt(v)}</text>`).join("") +
      `<text x="${W - r}" y="${H - 1}" text-anchor="end">${xUnit}</text><path d="M${pts.map(p => f(X(p[0])) + " " + f(Y(p[1]))).join("L")}" fill="none" stroke="#1f6fc4" stroke-width="2" stroke-linejoin="round"/><g class="m">${mark == null ? "" : at(mark)}</g><rect x="${l}" y="0" width="${W - l - r}" height="${H - b}" fill="transparent"/>`;
    const m = el.querySelector(".m");
    const move = e => { const q = el.getBoundingClientRect(); m.innerHTML = at(x0 + ((e.clientX - q.left) - l) / (W - l - r) * (x1 - x0)); };
    el.onpointermove = move; el.onpointerdown = move; el.onpointerleave = () => (m.innerHTML = mark == null ? "" : at(mark));
  }
  IRI.draw = { rocket, line, short };
})(globalThis);
