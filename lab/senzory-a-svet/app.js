/* ==========================================================================
   Laboratoř 02 – Senzory a svět
   Čtyři samostatné moduly (GNSS, LiDAR 2D, LiDAR 3D, akcelerometr).
   Každý modul má activate(on) – smyčky běží jen na viditelné záložce.
   Přidání dalšího senzoru: nový modul + záložka v index.html.
   ========================================================================== */
(function () {
  "use strict";
  var G = window.Geodrona, $ = G.$, $$ = G.$$;
  var TAU = Math.PI * 2, DEG = Math.PI / 180;

  /* ---------- Pomocné funkce ---------- */
  function gauss() { var u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); }
  function rgb(h) {
    h = (h || "").trim();
    if (h[0] === "#") { if (h.length === 4) h = "#" + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; var n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
    var m = h.match(/[\d.]+/g); return m ? m.slice(0, 3).map(Number) : [128, 128, 128];
  }
  function rgba(h, a) { var c = rgb(h); return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")"; }
  function mix(a, b, t) { var x = rgb(a), y = rgb(b); return "rgb(" + Math.round(x[0] + (y[0] - x[0]) * t) + "," + Math.round(x[1] + (y[1] - x[1]) * t) + "," + Math.round(x[2] + (y[2] - x[2]) * t) + ")"; }
  var C = {};
  function readColors() {
    ["cyan", "lime", "amber", "rose", "violet", "text", "text-2", "muted", "line", "line-strong", "bg-2", "surface", "surface-2"].forEach(function (k) { C[k] = G.cssVar("--" + k); });
    C.mono = G.cssVar("--mono");
  }
  readColors(); G.onTheme(function () { readColors(); Object.keys(mods).forEach(function (k) { mods[k].redraw && mods[k].redraw(); }); });
  function fmt(n, d) { return n.toLocaleString("cs-CZ", { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function bindRange(id, fn, unit, d) {
    var r = $("#" + id), out = $("#" + id + "-v");
    function upd() { var v = parseFloat(r.value); if (out) out.textContent = fmt(v, d || 0) + (unit || ""); G.paintRange(r); fn && fn(v); }
    r.addEventListener("input", upd); upd(); return { el: r, set: function (v) { r.value = v; upd(); } };
  }
  /* Canvas, který se sám přizpůsobí velikosti kontejneru */
  function mkCanvas(id, onResize) {
    var cv = $("#" + id), o = { cv: cv, ctx: cv.getContext("2d"), w: 1, h: 1, dpr: 1 };
    function fit(skip) { var m = G.fitCanvas(cv, 2); o.w = m.w; o.h = m.h; o.dpr = m.dpr; if (onResize && skip !== true) onResize(o); }
    if ("ResizeObserver" in window) new ResizeObserver(function () { fit(); }).observe(cv.parentElement); else window.addEventListener("resize", function () { fit(); });
    fit(true); o.begin = function () { o.ctx.setTransform(o.dpr, 0, 0, o.dpr, 0, 0); o.ctx.clearRect(0, 0, o.w, o.h); return o.ctx; };
    return o;
  }
  function pointerXY(e, cv) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function gridBg(ctx, w, h, step) {
    ctx.strokeStyle = rgba(C["line-strong"], 0.22); ctx.lineWidth = 1; ctx.beginPath();
    for (var x = 0.5; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (var y = 0.5; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
  }
  function solveLin(A, b) { // Gaussova eliminace s částečnou pivotací (malé matice)
    var n = b.length, M = A.map(function (r, i) { return r.concat([b[i]]); });
    for (var c = 0; c < n; c++) {
      var p = c; for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      var t = M[c]; M[c] = M[p]; M[p] = t;
      for (r = c + 1; r < n; r++) { var f = M[r][c] / M[c][c]; for (var k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    var x = new Array(n);
    for (var i = n - 1; i >= 0; i--) { var s = M[i][n]; for (var j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
    return x;
  }

  var mods = {};

  /* ======================================================================
     1) GNSS – trilaterace
     Měřítko: 1 dílek = 500 km. 1 µs ≈ 0,29979 km ≈ 0,000600 dílku.
     ====================================================================== */
  mods.gnss = (function () {
    var KM = 500, UPUS = 0.299792458 / KM; // dílků na mikrosekundu
    var cv = mkCanvas("gn-cv", function () { draw(); });
    var S = 1;
    var DEF = { n: 5, noise: 1500, bias: 0, solve: true, live: false };
    var st = { n: 5, noise: 1500, bias: 0, solve: true, live: false, rec: { x: -9, y: -7 }, sats: [], nz: [], drag: null };
    var liveTimer = 0;

    function placeSats(mode) {
      var ang = mode === "side" ? [20, 48, 74, 98, 34, 62, 86, 10] : [30, 150, 270, 90, 210, 330, 0, 180];
      st.sats = ang.map(function (a, i) {
        var r = mode === "side" ? 44 + (i % 2) * 3 : 40 + (i % 3) * 3, t = (a + (mode === "side" ? 0 : (i > 5 ? 15 : 0))) * DEG;
        return { x: Math.cos(t) * r, y: Math.sin(t) * r };
      });
    }
    function newNoise() { st.nz = []; for (var i = 0; i < 8; i++) st.nz.push(gauss()); }
    function W2S(p) { return { x: cv.w / 2 + p.x * S, y: cv.h / 2 - p.y * S }; }
    function S2W(x, y) { return { x: (x - cv.w / 2) / S, y: -(y - cv.h / 2) / S }; }

    function measure() {
      var act = st.sats.slice(0, st.n), rho = [], d = [];
      act.forEach(function (s, i) {
        var dist = Math.hypot(st.rec.x - s.x, st.rec.y - s.y); d.push(dist);
        rho.push(dist + st.bias * UPUS + st.nz[i] * st.noise * UPUS);
      });
      return { act: act, d: d, rho: rho };
    }
    function solve(act, rho, withBias) {
      var x = 0, y = 0, b = 0, n = act.length;
      act.forEach(function (s) { x += s.x / n; y += s.y / n; });
      for (var it = 0; it < 25; it++) {
        var k = withBias ? 3 : 2, JtJ = [], Jtr = [], i, j, l;
        for (i = 0; i < k; i++) { JtJ.push(new Array(k).fill(0)); Jtr.push(0); }
        for (i = 0; i < n; i++) {
          var dx = x - act[i].x, dy = y - act[i].y, d = Math.hypot(dx, dy) || 1e-9, r = d + b - rho[i];
          var J = [dx / d, dy / d, 1].slice(0, k);
          for (j = 0; j < k; j++) { Jtr[j] += J[j] * r; for (l = 0; l < k; l++) JtJ[j][l] += J[j] * J[l]; }
        }
        for (j = 0; j < k; j++) JtJ[j][j] += 1e-9;
        var step = solveLin(JtJ, Jtr.map(function (v) { return -v; }));
        if (!step || !isFinite(step[0])) return null;
        x += step[0]; y += step[1]; if (withBias) b += step[2];
        if (Math.abs(x) > 5000 || Math.abs(y) > 5000) return null;
        if (Math.abs(step[0]) + Math.abs(step[1]) < 1e-9) break;
      }
      return { x: x, y: y, b: b };
    }
    function circleIntersections(a, ra, c, rc) {
      var dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy);
      if (d > ra + rc || d < Math.abs(ra - rc) || d === 0) return [];
      var l = (ra * ra - rc * rc + d * d) / (2 * d), h = Math.sqrt(Math.max(0, ra * ra - l * l));
      var mx = a.x + dx * l / d, my = a.y + dy * l / d;
      return [{ x: mx + h * dy / d, y: my - h * dx / d }, { x: mx - h * dy / d, y: my + h * dx / d }];
    }
    function gdop(act) {
      if (act.length < 3) return null;
      var H = act.map(function (s) { var dx = st.rec.x - s.x, dy = st.rec.y - s.y, d = Math.hypot(dx, dy) || 1e-9; return [dx / d, dy / d, 1]; });
      var A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], i, j, k;
      H.forEach(function (h) { for (j = 0; j < 3; j++) for (k = 0; k < 3; k++) A[j][k] += h[j] * h[k]; });
      var tr = 0;
      for (i = 0; i < 3; i++) { var e = [0, 0, 0]; e[i] = 1; var col = solveLin(A, e); if (!col) return Infinity; tr += col[i]; }
      return Math.sqrt(tr);
    }

    function draw() {
      var ctx = cv.begin(), w = cv.w, h = cv.h; S = Math.min(w, h) / 112;
      gridBg(ctx, w, h, 5 * S * 2);
      // „Země“
      var o = W2S({ x: 0, y: 0 });
      ctx.fillStyle = rgba(C.cyan, 0.05); ctx.strokeStyle = rgba(C.cyan, 0.25); ctx.lineWidth = 1.5; ctx.setLineDash([4, 6]);
      ctx.beginPath(); ctx.arc(o.x, o.y, 26 * S, 0, TAU); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);

      var m = measure(), pal = [C.cyan, C.lime, C.amber, C.violet, C.rose, C.cyan, C.lime, C.amber];
      var rec = W2S(st.rec);
      // kružnice naměřených vzdáleností
      m.act.forEach(function (s, i) {
        var p = W2S(s); ctx.strokeStyle = rgba(pal[i], 0.55); ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0, m.rho[i]) * S, 0, TAU); ctx.stroke();
        ctx.strokeStyle = rgba(pal[i], 0.22); ctx.setLineDash([3, 6]); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(rec.x, rec.y); ctx.stroke(); ctx.setLineDash([]);
      });
      // odhad
      var msg = "", est = null, ok = true;
      if (m.act.length < 2) { msg = "Jedna družice dá jen kružnici: přijímač může být kdekoli na ní."; ok = false; }
      else if (m.act.length === 2 && true) {
        var ints = circleIntersections(m.act[0], m.rho[0], m.act[1], m.rho[1]);
        ints.forEach(function (q) { var p = W2S(q); ctx.fillStyle = C.amber; ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, TAU); ctx.fill(); });
        msg = "Dvě kružnice se protnou ve dvou bodech (oranžově). Bez třetí družice nevíš, který je správný."; ok = false;
      } else {
        est = solve(m.act, m.rho, st.solve);
        if (!est) { msg = "Úloha nemá jednoznačné řešení. Změň rozmístění družic."; ok = false; }
        else if (!st.solve && st.bias !== 0) msg = "Přijímač počítá, že jeho hodiny jdou přesně, ale neběží. Všechny vzdálenosti jsou o stejný kus delší či kratší, kružnice se neprotínají v jednom bodě a poloha ujede.";
        else if (st.n === 3 && st.solve) msg = "Tři družice stačí v rovině: tři neznámé (x, y a chyba hodin). Ve 3D by to bylo čtyři.";
        else msg = "Kružnice se protínají přibližně v jednom místě. Čím víc družic a čím lepší rozestavení, tím menší chyba.";
      }
      if (est) {
        var e = W2S(est), err = Math.hypot(est.x - st.rec.x, est.y - st.rec.y);
        ctx.strokeStyle = rgba(C.amber, 0.9); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(rec.x, rec.y); ctx.lineTo(e.x, e.y); ctx.stroke();
        ctx.strokeStyle = C.cyan; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(e.x, e.y, 11, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(e.x - 17, e.y); ctx.lineTo(e.x - 6, e.y); ctx.moveTo(e.x + 6, e.y); ctx.lineTo(e.x + 17, e.y); ctx.moveTo(e.x, e.y - 17); ctx.lineTo(e.x, e.y - 6); ctx.moveTo(e.x, e.y + 6); ctx.lineTo(e.x, e.y + 17); ctx.stroke();
        var km = err * KM;
        $("#gn-err").innerHTML = km < 1 ? "&lt; 1 <small>km</small>" : fmt(km, km < 100 ? 1 : 0) + " <small>km</small>";
        $("#gn-err").style.color = err < 0.5 ? C.lime : err < 3 ? C.amber : C.rose;
      } else { $("#gn-err").textContent = "–"; $("#gn-err").style.color = ""; }
      // přijímač
      ctx.fillStyle = rgba(C.lime, 0.25); ctx.beginPath(); ctx.arc(rec.x, rec.y, 16, 0, TAU); ctx.fill();
      ctx.fillStyle = C.lime; ctx.beginPath(); ctx.arc(rec.x, rec.y, 7, 0, TAU); ctx.fill();
      // družice
      ctx.font = "600 12px " + C.mono; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
      st.sats.forEach(function (s, i) {
        var p = W2S(s), on = i < st.n;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = on ? C.amber : rgba(C.muted, 0.5); ctx.fillRect(-7, -7, 14, 14);
        ctx.restore();
        ctx.fillStyle = on ? C.text : C.muted; ctx.fillText("G" + (i + 1), p.x, p.y - 15);
      });
      // údaje
      var g = gdop(m.act);
      var gd = $("#gn-dop");
      if (g === null) { gd.textContent = "–"; gd.style.color = ""; }
      else { gd.innerHTML = (isFinite(g) ? fmt(g, 1) : "∞") + " <small>" + (g < 3 ? "dobrá" : g < 6 ? "střední" : "špatná") + "</small>"; gd.style.color = g < 3 ? C.lime : g < 6 ? C.amber : C.rose; }
      $("#gn-msg").textContent = msg; $("#gn-msg").className = "note " + (ok ? "info" : "");
      var rows = ["družice  doba letu   vzdálenost"];
      m.act.forEach(function (s, i) {
        var km = m.rho[i] * KM, ms = km / 299.792458;
        rows.push(("G" + (i + 1) + "      ").slice(0, 8) + (fmt(ms, 2) + " ms      ").slice(0, 12) + fmt(km / 1000, 1) + " tis. km");
      });
      $("#gn-table").textContent = rows.join("\n");
    }

    /* přetahování */
    cv.cv.addEventListener("pointerdown", function (e) {
      var p = pointerXY(e, cv.cv), best = null, bd = 26;
      var r = W2S(st.rec), d0 = Math.hypot(p.x - r.x, p.y - r.y); if (d0 < bd) { bd = d0; best = { t: "rec" }; }
      st.sats.forEach(function (s, i) { var q = W2S(s), d = Math.hypot(p.x - q.x, p.y - q.y); if (d < bd) { bd = d; best = { t: "sat", i: i }; } });
      if (best) { st.drag = best; cv.cv.setPointerCapture(e.pointerId); e.preventDefault(); }
    });
    cv.cv.addEventListener("pointermove", function (e) {
      if (!st.drag) return; var q = S2W.apply(null, [pointerXY(e, cv.cv).x, pointerXY(e, cv.cv).y]);
      q.x = G.clamp(q.x, -54, 54); q.y = G.clamp(q.y, -50, 50);
      if (st.drag.t === "rec") st.rec = { x: G.clamp(q.x, -30, 30), y: G.clamp(q.y, -30, 30) }; else st.sats[st.drag.i] = q;
      draw();
    });
    ["pointerup", "pointercancel"].forEach(function (n) { cv.cv.addEventListener(n, function () { st.drag = null; }); });

    bindRange("gn-n", function (v) { st.n = v | 0; draw(); });
    bindRange("gn-noise", function (v) { st.noise = v; draw(); }, " µs");
    bindRange("gn-bias", function (v) { st.bias = v; draw(); }, " µs");
    $("#gn-solve").addEventListener("change", function (e) { st.solve = e.target.checked; draw(); });
    $("#gn-live").addEventListener("change", function (e) {
      st.live = e.target.checked; clearInterval(liveTimer);
      if (st.live) liveTimer = setInterval(function () { newNoise(); draw(); }, 350);
    });
    $("#gn-p-even").addEventListener("click", function () { placeSats("even"); draw(); });
    $("#gn-p-side").addEventListener("click", function () { placeSats("side"); draw(); });
    $("#gn-renoise").addEventListener("click", function () { newNoise(); draw(); });

    function reset() {
      clearInterval(liveTimer); $("#gn-live").checked = false; st.live = false;
      st.rec = { x: -9, y: -7 }; placeSats("even"); newNoise();
      $("#gn-solve").checked = true; st.solve = true;
      $$("#gn-n,#gn-noise,#gn-bias").forEach(function (r) { r.value = DEF[r.id.slice(3)]; r.dispatchEvent(new Event("input")); });
      draw();
    }
    $("#gn-reset").addEventListener("click", reset);
    placeSats("even"); newNoise();
    return { redraw: draw, reset: reset, activate: function (on) { if (on) draw(); else clearInterval(liveTimer), $("#gn-live").checked = false, st.live = false; } };
  })();

  /* ======================================================================
     2) LiDAR 2D
     ====================================================================== */
  mods.l2d = (function () {
    var RW = 12, RH = 8;
    var cw = mkCanvas("l2-world", function () { draw(); }), cm = mkCanvas("l2-map", function () { draw(); });
    var DEF = { n: 180, hz: 2, range: 10, noise: 3 };
    var P = { n: 180, hz: 2, range: 10, noise: 3, keep: false, paused: false };
    var sensor, obs, pts, ang = 0, acc = 0, sweepHit = null, drag = null, lastRevMin = 99, revPts = [];
    var loop = G.rafLoop(tick), time = 0;

    function scene() {
      sensor = { x: 2.2, y: 2.0 };
      obs = [{ t: "box", x: 4.0, y: 5.6, w: 2.2, h: 1.4 }, { t: "box", x: 9.0, y: 3.0, w: 1.0, h: 3.2 }, { t: "circle", x: 6.2, y: 3.0, r: 0.7 }];
      pts = []; revPts = [];
    }
    function segs() {
      var s = [[0, 0, RW, 0], [RW, 0, RW, RH], [RW, RH, 0, RH], [0, RH, 0, 0]];
      obs.forEach(function (o) {
        if (o.t === "box") { var x0 = o.x - o.w / 2, x1 = o.x + o.w / 2, y0 = o.y - o.h / 2, y1 = o.y + o.h / 2; s.push([x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]); }
        else for (var i = 0; i < 20; i++) { var a = i / 20 * TAU, b = (i + 1) / 20 * TAU; s.push([o.x + Math.cos(a) * o.r, o.y + Math.sin(a) * o.r, o.x + Math.cos(b) * o.r, o.y + Math.sin(b) * o.r]); }
      });
      return s;
    }
    var SEG = [];
    function cast(a) {
      var dx = Math.cos(a), dy = Math.sin(a), best = Infinity;
      for (var i = 0; i < SEG.length; i++) {
        var s = SEG[i], ex = s[2] - s[0], ey = s[3] - s[1], den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        var qx = s[0] - sensor.x, qy = s[1] - sensor.y, t = (qx * ey - qy * ex) / den, u = (qx * dy - qy * dx) / den;
        if (t > 0.01 && u >= 0 && u <= 1 && t < best) best = t;
      }
      return best;
    }
    function layout(c) {
      var pad = 14, S = Math.max(1, Math.min((c.w - pad * 2) / RW, (c.h - pad * 2) / RH));
      return { S: S, ox: (c.w - RW * S) / 2, oy: (c.h - RH * S) / 2 };
    }
    function toS(L, x, y) { return { x: L.ox + x * L.S, y: L.oy + (RH - y) * L.S }; }

    function emit(a) {
      var t = cast(a), hit = t <= P.range;
      if (hit) {
        var tn = Math.max(0.05, t + gauss() * P.noise / 100);
        var pt = { x: sensor.x + Math.cos(a) * tn, y: sensor.y + Math.sin(a) * tn, t: time, d: tn };
        pts.push(pt); revPts.push(pt); if (pts.length > 9000) pts.splice(0, pts.length - 9000);
        sweepHit = { x: pt.x, y: pt.y, a: a };
      } else sweepHit = { x: sensor.x + Math.cos(a) * P.range, y: sensor.y + Math.sin(a) * P.range, a: a, miss: true };
    }
    function tick(dt) {
      time += dt;
      if (!P.paused) {
        SEG = segs();
        var step = TAU / P.n; acc += TAU * P.hz * dt; var guard = 0;
        while (acc >= step && guard++ < 3000) { acc -= step; ang += step; if (ang >= TAU) { ang -= TAU; revDone(); } emit(ang); }
      }
      var keepFor = P.keep ? 1e9 : 1.4 / Math.max(0.3, P.hz) + 0.6;
      var cut = time - keepFor, k = 0; while (k < pts.length && pts[k].t < cut) k++; if (k) pts.splice(0, k);
      draw();
    }
    function revDone() {
      var m = Infinity; revPts.forEach(function (p) { if (p.d < m) m = p.d; }); revPts = [];
      lastRevMin = m;
    }
    function draw() {
      var L = layout(cw);
      var c = cw.begin(); SEG = segs();
      // podlaha a stěny
      var a = toS(L, 0, RH), b = toS(L, RW, 0);
      c.fillStyle = rgba(C["surface-2"], 0.9); c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      gridBg2(c, L);
      c.strokeStyle = C["line-strong"]; c.lineWidth = 3; c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      // překážky
      obs.forEach(function (o) {
        var p = toS(L, o.x, o.y); c.fillStyle = rgba(C.violet, 0.28); c.strokeStyle = C.violet; c.lineWidth = 2;
        c.beginPath();
        if (o.t === "box") c.rect(p.x - o.w / 2 * L.S, p.y - o.h / 2 * L.S, o.w * L.S, o.h * L.S); else c.arc(p.x, p.y, o.r * L.S, 0, TAU);
        c.fill(); c.stroke();
      });
      var s = toS(L, sensor.x, sensor.y);
      // dosah a paprsek
      c.strokeStyle = rgba(C.amber, 0.25); c.setLineDash([4, 6]); c.lineWidth = 1.2; c.beginPath(); c.arc(s.x, s.y, P.range * L.S, 0, TAU); c.stroke(); c.setLineDash([]);
      if (sweepHit) {
        var h = toS(L, sweepHit.x, sweepHit.y);
        c.strokeStyle = sweepHit.miss ? rgba(C.lime, 0.35) : C.lime; c.lineWidth = 2.2; c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(h.x, h.y); c.stroke();
        if (!sweepHit.miss) { c.fillStyle = C.lime; c.beginPath(); c.arc(h.x, h.y, 5, 0, TAU); c.fill(); }
      }
      c.fillStyle = rgba(C.amber, 0.25); c.beginPath(); c.arc(s.x, s.y, 17, 0, TAU); c.fill();
      c.fillStyle = C.amber; c.beginPath(); c.arc(s.x, s.y, 8, 0, TAU); c.fill();

      /* pravá mapa: jen body */
      var L2 = layout(cm), m = cm.begin();
      m.fillStyle = rgba(C["bg-2"], 1); m.fillRect(0, 0, cm.w, cm.h); gridBg2(m, L2);
      var ss = toS(L2, sensor.x, sensor.y), now = time, fade = P.keep ? 1e9 : 1.4 / Math.max(0.3, P.hz) + 0.6;
      pts.forEach(function (p) {
        var al = P.keep ? 0.95 : Math.max(0.08, 1 - (now - p.t) / fade), q = toS(L2, p.x, p.y);
        m.fillStyle = rgba(C.cyan, al); m.fillRect(q.x - 1.6, q.y - 1.6, 3.2, 3.2);
      });
      m.fillStyle = C.amber; m.beginPath(); m.arc(ss.x, ss.y, 5, 0, TAU); m.fill();
      m.strokeStyle = rgba(C.amber, 0.5); m.lineWidth = 1.5; m.beginPath(); m.arc(ss.x, ss.y, 10, 0, TAU); m.stroke();

      /* údaje */
      $("#l2-pps").textContent = fmt(P.n * P.hz, 0);
      $("#l2-step").textContent = fmt(360 / P.n, 2) + "°";
      $("#l2-gap").textContent = fmt(5 * TAU / P.n * 100, 0) + " cm";
      var nr = $("#l2-near");
      if (isFinite(lastRevMin) && lastRevMin < 99) { nr.textContent = fmt(lastRevMin, 2) + " m"; nr.style.color = lastRevMin < 0.6 ? C.rose : lastRevMin < 1.5 ? C.amber : C.lime; }
      else { nr.textContent = "–"; nr.style.color = ""; }
    }
    function gridBg2(c, L) {
      c.strokeStyle = rgba(C["line-strong"], 0.2); c.lineWidth = 1; c.beginPath();
      for (var x = 0; x <= RW; x++) { var p = toS(L, x, 0), q = toS(L, x, RH); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); }
      for (var y = 0; y <= RH; y++) { var p2 = toS(L, 0, y), q2 = toS(L, RW, y); c.moveTo(p2.x, p2.y); c.lineTo(q2.x, q2.y); }
      c.stroke();
    }

    /* přetahování senzoru a překážek */
    function hit(p) {
      var L = layout(cw), s = toS(L, sensor.x, sensor.y);
      if (Math.hypot(p.x - s.x, p.y - s.y) < 22) return { t: "s" };
      for (var i = obs.length - 1; i >= 0; i--) {
        var o = obs[i], q = toS(L, o.x, o.y);
        var inside = o.t === "box" ? Math.abs(p.x - q.x) < o.w / 2 * L.S + 6 && Math.abs(p.y - q.y) < o.h / 2 * L.S + 6 : Math.hypot(p.x - q.x, p.y - q.y) < o.r * L.S + 6;
        if (inside) return { t: "o", i: i };
      }
      return null;
    }
    cw.cv.addEventListener("pointerdown", function (e) { var h = hit(pointerXY(e, cw.cv)); if (h) { drag = h; cw.cv.setPointerCapture(e.pointerId); e.preventDefault(); } });
    cw.cv.addEventListener("pointermove", function (e) {
      var L = layout(cw), p = pointerXY(e, cw.cv);
      if (!drag) { cw.cv.style.cursor = hit(p) ? "grab" : "default"; return; }
      var x = G.clamp((p.x - L.ox) / L.S, 0.3, RW - 0.3), y = G.clamp(RH - (p.y - L.oy) / L.S, 0.3, RH - 0.3);
      if (drag.t === "s") { sensor.x = x; sensor.y = y; } else { obs[drag.i].x = x; obs[drag.i].y = y; }
      SEG = segs(); if (P.paused) draw();
    });
    ["pointerup", "pointercancel"].forEach(function (n) { cw.cv.addEventListener(n, function () { drag = null; }); });

    bindRange("l2-n", function (v) { P.n = v | 0; });
    bindRange("l2-hz", function (v) { P.hz = v; }, " Hz", 1);
    bindRange("l2-range", function (v) { P.range = v; }, " m");
    bindRange("l2-noise", function (v) { P.noise = v; }, " cm");
    $("#l2-keep").addEventListener("change", function (e) { P.keep = e.target.checked; });
    $("#l2-clear").addEventListener("click", function () { pts = []; revPts = []; lastRevMin = 99; });
    $("#l2-add").addEventListener("click", function () {
      if (obs.length >= 7) { G.toast("Místnost je plná – maximum je 7 překážek.", "err"); return; }
      var w = 0.6 + Math.random() * 1.4, h = 0.6 + Math.random() * 1.4;
      obs.push({ t: "box", x: 1.5 + Math.random() * (RW - 3), y: 1.5 + Math.random() * (RH - 3), w: w, h: h });
    });
    $("#l2-pause").addEventListener("click", function () {
      P.paused = !P.paused; var b = $("#l2-pause");
      b.querySelector("span").textContent = P.paused ? "Pokračovat" : "Pozastavit";
      b.querySelector("use").setAttribute("href", "/assets/img/icons.svg#" + (P.paused ? "play" : "pause"));
    });
    function reset() {
      scene(); ang = 0; acc = 0; sweepHit = null; lastRevMin = 99;
      P.paused = false; $("#l2-pause span").textContent = "Pozastavit"; $("#l2-pause use").setAttribute("href", "/assets/img/icons.svg#pause");
      $("#l2-keep").checked = false; P.keep = false;
      $$("#l2-n,#l2-hz,#l2-range,#l2-noise").forEach(function (r) { r.value = DEF[r.id.slice(3)]; r.dispatchEvent(new Event("input")); });
      draw();
    }
    $("#l2-reset").addEventListener("click", reset);
    scene(); SEG = segs();
    return { redraw: draw, reset: reset, activate: function (on) { if (on) { draw(); loop.start(); } else loop.stop(); } };
  })();

  /* ======================================================================
     3) LiDAR 3D – víc kanálů, mračno bodů, otáčení pohledu
     ====================================================================== */
  mods.l3d = (function () {
    var cv = mkCanvas("l3-cv", function () { draw(); });
    var CH = [4, 8, 16, 32, 64], AZ = [0.5, 1, 2, 3, 5];
    var P = { ch: 16, az: 2, h: 1.2, range: 15, color: "h", sweep: true, auto: true };
    var cam = { yaw: 0.7, pitch: 0.42, dist: 15, zoom: 1.5 }, T = 0, userTouched = false, drag = null;
    var ROOM = { x0: -6, x1: 6, y0: 0, y1: 3.2, z0: -5, z1: 5 };
    var BOXES = [{ min: [-3.8, 0, -2.6], max: [-2.2, 1, -1.4] }, { min: [2.6, 0, 0.9], max: [3.8, 1.8, 2.1] }, { min: [-0.8, 0, -4.2], max: [0.8, 0.75, -3.4] }];
    var CYL = { x: 3.0, z: -3.0, r: 0.45 }, SPH = { x: -2.6, y: 0.6, z: 3.0, r: 0.6 };
    var N = 0, nAz = 0, X, Y, Z, Dd, Bh, Bd, Bc, lists = [], NB = 14;
    var loop = G.rafLoop(function (dt) {
      T += dt;
      if (P.auto && !drag && !userTouched) cam.yaw += dt * 0.18;
      draw();
    });

    function ray(ox, oy, oz, dx, dy, dz) {
      var best = Infinity, t, i;
      // vnitřek místnosti: nejbližší výstup
      var tx = dx > 1e-9 ? (ROOM.x1 - ox) / dx : dx < -1e-9 ? (ROOM.x0 - ox) / dx : Infinity;
      var ty = dy > 1e-9 ? (ROOM.y1 - oy) / dy : dy < -1e-9 ? (ROOM.y0 - oy) / dy : Infinity;
      var tz = dz > 1e-9 ? (ROOM.z1 - oz) / dz : dz < -1e-9 ? (ROOM.z0 - oz) / dz : Infinity;
      best = Math.min(tx, ty, tz);
      // kvádry
      for (i = 0; i < BOXES.length; i++) {
        var b = BOXES[i], t0 = 0, t1 = best, o = [ox, oy, oz], d = [dx, dy, dz], ok = true;
        for (var k = 0; k < 3; k++) {
          if (Math.abs(d[k]) < 1e-9) { if (o[k] < b.min[k] || o[k] > b.max[k]) { ok = false; break; } continue; }
          var a = (b.min[k] - o[k]) / d[k], c = (b.max[k] - o[k]) / d[k]; if (a > c) { var s = a; a = c; c = s; }
          if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) { ok = false; break; }
        }
        if (ok && t0 > 0.01 && t0 < best) best = t0;
      }
      // válec (svislý sloup)
      var a2 = dx * dx + dz * dz;
      if (a2 > 1e-9) {
        var px = ox - CYL.x, pz = oz - CYL.z, bq = 2 * (px * dx + pz * dz), cq = px * px + pz * pz - CYL.r * CYL.r, disc = bq * bq - 4 * a2 * cq;
        if (disc >= 0) { t = (-bq - Math.sqrt(disc)) / (2 * a2); if (t > 0.01 && t < best && oy + dy * t >= 0 && oy + dy * t <= ROOM.y1) best = t; }
      }
      // koule
      var sx = ox - SPH.x, sy = oy - SPH.y, sz = oz - SPH.z, bb = sx * dx + sy * dy + sz * dz, cc = sx * sx + sy * sy + sz * sz - SPH.r * SPH.r, dd = bb * bb - cc;
      if (dd >= 0) { t = -bb - Math.sqrt(dd); if (t > 0.01 && t < best) best = t; }
      return best;
    }

    function scan() {
      var chs = P.ch, azStep = P.az; nAz = Math.round(360 / azStep);
      var total = chs * nAz; X = new Float32Array(total); Y = new Float32Array(total); Z = new Float32Array(total); Dd = new Float32Array(total);
      Bh = new Uint8Array(total); Bd = new Uint8Array(total); Bc = new Uint8Array(total);
      var n = 0, oy = P.h, idxMap = new Int32Array(total).fill(-1), full = 0;
      for (var ia = 0; ia < nAz; ia++) {
        var az = ia * azStep * DEG, saz = Math.sin(az), caz = Math.cos(az);
        for (var k = 0; k < chs; k++) {
          var el = (-25 + 40 * k / (chs - 1)) * DEG, ce = Math.cos(el), dx = ce * saz, dy = Math.sin(el), dz = ce * caz;
          var t = ray(0, oy, 0, dx, dy, dz); full++;
          if (t > P.range) continue;
          X[n] = dx * t; Y[n] = oy + dy * t; Z[n] = dz * t; Dd[n] = ia; // Dd = index azimutu pro postupné odhalování
          Bh[n] = Math.min(NB - 1, Math.max(0, Math.floor(Y[n] / ROOM.y1 * NB)));
          Bd[n] = Math.min(NB - 1, Math.floor(t / P.range * NB));
          Bc[n] = Math.min(NB - 1, Math.floor(k / (chs - 1) * NB));
          n++;
        }
      }
      N = n; makeLists();
      $("#l3-pts").textContent = fmt(full, 0); $("#l3-pps").textContent = fmt(full * 10, 0);
    }
    function makeLists() {
      var src = P.color === "h" ? Bh : P.color === "d" ? Bd : Bc;
      lists = []; for (var b = 0; b < NB; b++) lists.push([]);
      for (var i = 0; i < N; i++) lists[src[i]].push(i);
    }
    var pal = [];
    function palette() {
      pal = [];
      for (var b = 0; b < NB; b++) { var t = b / (NB - 1); pal.push(t < 0.5 ? mix(C.cyan, C.lime, t * 2) : mix(C.lime, C.amber, (t - 0.5) * 2)); }
    }
    function proj(x, y, z) {
      var tx = 0, ty = 1.4, tz = 0; x -= tx; y -= ty; z -= tz;
      var cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), x1 = cy * x - sy * z, z1 = sy * x + cy * z;
      var cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), y1 = cp * y - sp * z1, z2 = sp * y + cp * z1, d = z2 + cam.dist;
      if (d < 0.5) return null; var k = Math.min(cv.w, cv.h) * 0.95 * cam.zoom / d;
      return { x: cv.w / 2 + x1 * k, y: cv.h / 2 - y1 * k, d: d, k: k };
    }
    function draw() {
      if (!pal.length) palette();
      var c = cv.begin(), w = cv.w, h = cv.h;
      // podlahová síť
      c.strokeStyle = rgba(C["line-strong"], 0.25); c.lineWidth = 1; c.beginPath();
      for (var g = -6; g <= 6; g += 1) { seg(c, g, 0, -5, g, 0, 5); } for (g = -5; g <= 5; g += 1) seg(c, -6, 0, g, 6, 0, g);
      c.stroke();
      // senzor
      var s = proj(0, P.h, 0); if (s) { c.strokeStyle = C.amber; c.lineWidth = 2; c.beginPath(); c.arc(s.x, s.y, 7, 0, TAU); c.stroke(); var f = proj(0, 0, 0); if (f) { c.setLineDash([3, 4]); c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(f.x, f.y); c.stroke(); c.setLineDash([]); } }
      // body
      var lim = N, azNow = nAz;
      if (P.sweep) { var per = 3.2, p = (T % per) / per, prog = Math.min(1, p / 0.75); azNow = Math.floor(prog * nAz); }
      for (var b = 0; b < NB; b++) {
        c.fillStyle = pal[b]; var L = lists[b];
        for (var j = 0; j < L.length; j++) {
          var i = L[j]; if (Dd[i] > azNow) break;
          var q = proj(X[i], Y[i], Z[i]); if (!q) continue;
          var sz = Math.max(1.4, Math.min(4.2, q.k * 0.028));
          c.fillRect(q.x - sz / 2, q.y - sz / 2, sz, sz);
        }
      }
      // paprsek skeneru (při postupném skenování)
      if (P.sweep && s) {
        var az = azNow * P.az * DEG, e = proj(Math.sin(az) * 5.5, P.h, Math.cos(az) * 5.5);
        if (e) { c.strokeStyle = rgba(C.lime, 0.8); c.lineWidth = 2; c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(e.x, e.y); c.stroke(); }
      }
      void lim; void w; void h;
    }
    function seg(c, x0, y0, z0, x1, y1, z1) { var a = proj(x0, y0, z0), b = proj(x1, y1, z1); if (a && b) { c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); } }

    /* ovládání pohledu */
    cv.cv.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY }; userTouched = true; cv.cv.setPointerCapture(e.pointerId); e.preventDefault(); });
    cv.cv.addEventListener("pointermove", function (e) {
      if (!drag) return; cam.yaw -= (e.clientX - drag.x) * 0.008; cam.pitch = G.clamp(cam.pitch + (e.clientY - drag.y) * 0.006, -0.2, 1.45);
      drag = { x: e.clientX, y: e.clientY }; if (!loop.running) draw();
    });
    ["pointerup", "pointercancel"].forEach(function (n) { cv.cv.addEventListener(n, function () { drag = null; }); });
    cv.cv.addEventListener("wheel", function (e) { e.preventDefault(); cam.zoom = G.clamp(cam.zoom * (e.deltaY < 0 ? 1.08 : 0.92), 0.6, 3); userTouched = true; }, { passive: false });

    var rescan = (function () { var t = 0; return function () { clearTimeout(t); t = setTimeout(scan, 30); }; })();
    var chR = $("#l3-ch");
    chR.addEventListener("input", function () { P.ch = CH[chR.value | 0]; $("#l3-ch-v").textContent = P.ch; chR.setAttribute("aria-valuetext", P.ch + " kanálů"); G.paintRange(chR); rescan(); });
    var azR = $("#l3-az");
    azR.addEventListener("input", function () { P.az = [1, 2, 3, 4, 5][azR.value - 1]; $("#l3-az-v").textContent = P.az + "°"; G.paintRange(azR); rescan(); });
    bindRange("l3-h", function (v) { P.h = v; rescan(); }, " m", 1);
    bindRange("l3-r", function (v) { P.range = v; rescan(); }, " m");
    $$('input[name="l3col"]').forEach(function (r) { r.addEventListener("change", function () { P.color = r.value; makeLists(); var lg = $("#l3-legend"); lg.firstElementChild.textContent = r.value === "h" ? "nízko" : r.value === "d" ? "blízko" : "spodní kanál"; lg.lastElementChild.textContent = r.value === "h" ? "vysoko" : r.value === "d" ? "daleko" : "horní kanál"; }); });
    $("#l3-sweep").addEventListener("change", function (e) { P.sweep = e.target.checked; });
    $("#l3-auto").addEventListener("change", function (e) { P.auto = e.target.checked; userTouched = false; });
    function reset() {
      cam = { yaw: 0.7, pitch: 0.42, dist: 15, zoom: 1.5 }; userTouched = false; $("#l3-auto").checked = true; P.auto = true; $("#l3-sweep").checked = true; P.sweep = true;
      $("input[name=l3col][value=h]").checked = true; P.color = "h";
      chR.value = 2; chR.dispatchEvent(new Event("input")); azR.value = 2; azR.dispatchEvent(new Event("input"));
      $("#l3-h").value = 1.2; $("#l3-h").dispatchEvent(new Event("input")); $("#l3-r").value = 15; $("#l3-r").dispatchEvent(new Event("input"));
      scan(); draw();
    }
    $("#l3-reset").addEventListener("click", reset);
    scan();
    return { redraw: function () { palette(); draw(); }, reset: reset, activate: function (on) { if (on) { palette(); draw(); loop.start(); } else loop.stop(); } };
  })();

  /* ======================================================================
     4) Akcelerometr
     Konvence W3C: x doprava, y k hornímu okraji, z z displeje.
     ax = −g·cosβ·sinγ,  ay = g·sinβ,  az = g·cosβ·cosγ  (β = pitch, γ = roll)
     ====================================================================== */
  mods.acc = (function () {
    var g0 = 9.81, cv = mkCanvas("ac-cv", function () { draw(); }), pl = mkCanvas("ac-plot", function () { drawPlot(); });
    var st = { beta: 0, gamma: 0 }, t = 0, shake = 0, fall = 0, walking = false, steps = 0, lastStep = -9, prevMag = g0, hist = [], real = null, realTimer = 0, useReal = false, drag = null;
    var cur = { x: 0, y: 0, z: g0 };
    var loop = G.rafLoop(tick);

    function matR() {
      var cb = Math.cos(st.beta), sb = Math.sin(st.beta), cg = Math.cos(st.gamma), sg = Math.sin(st.gamma);
      var Rx = [[1, 0, 0], [0, cb, -sb], [0, sb, cb]], Ry = [[cg, 0, sg], [0, 1, 0], [-sg, 0, cg]], R = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) for (var k = 0; k < 3; k++) R[i][j] += Rx[i][k] * Ry[k][j];
      return R;
    }
    function mulT(R, v) { return { x: R[0][0] * v.x + R[1][0] * v.y + R[2][0] * v.z, y: R[0][1] * v.x + R[1][1] * v.y + R[2][1] * v.z, z: R[0][2] * v.x + R[1][2] * v.y + R[2][2] * v.z }; }
    function mul(R, v) { return { x: R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2], y: R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2], z: R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2] }; }

    function sample(dt) {
      var R = matR(), f = { x: 0, y: 0, z: g0 }; // měřená „síla na jednotku hmotnosti“ ve světě: opak tíže + lineární zrychlení
      if (shake > 0) { var k = Math.exp(-(1.6 - shake) * 2.2), w = Math.sin(t * 38) * 22 * Math.max(0, shake / 1.6); f.x += w * 0.8; f.y += w * 0.5; f.z += w * 0.6; shake = Math.max(0, shake - dt); void k; }
      if (walking) { var ph = t * TAU * 1.9; f.z += Math.sin(ph) * 3.4 + Math.sin(ph * 2) * 1.1; f.y += Math.sin(ph) * 0.8; }
      if (fall > 0) { f = { x: 0, y: 0, z: 0 }; fall = Math.max(0, fall - dt); }
      var a = mulT(R, f); a.x += gauss() * 0.03; a.y += gauss() * 0.03; a.z += gauss() * 0.03;
      return a;
    }
    function tick(dt) {
      t += dt;
      if (useReal && real) {
        cur = { x: real.x, y: real.y, z: real.z };
        st.beta = Math.atan2(cur.y, Math.hypot(cur.x, cur.z)); st.gamma = Math.atan2(-cur.x, cur.z);
        syncSliders();
      } else cur = sample(dt);
      var mag = Math.hypot(cur.x, cur.y, cur.z);
      if (prevMag < 11.6 && mag >= 11.6 && t - lastStep > 0.28 && walking) { steps++; lastStep = t; }
      prevMag = mag;
      hist.push([cur.x, cur.y, cur.z]); if (hist.length > 300) hist.shift();
      $("#ac-ax").textContent = fmt(cur.x, 2); $("#ac-ay").textContent = fmt(cur.y, 2); $("#ac-az").textContent = fmt(cur.z, 2);
      $("#ac-mag").textContent = fmt(mag, 2); $("#ac-steps").textContent = steps;
      draw(); drawPlot();
    }
    function syncSliders() {
      $("#ac-pitch").value = Math.round(st.beta / DEG); $("#ac-roll").value = Math.round(st.gamma / DEG);
      $("#ac-pitch-v").textContent = Math.round(st.beta / DEG) + "°"; $("#ac-roll-v").textContent = Math.round(st.gamma / DEG) + "°";
      G.paintRange($("#ac-pitch")); G.paintRange($("#ac-roll"));
    }
    function P3(v) { // svět → obrazovka (kamera z jihu, zvýšená)
      var tl = 0.95, sx = v.x, sy = v.y * Math.sin(tl) + v.z * Math.cos(tl), dep = v.y * Math.cos(tl) - v.z * Math.sin(tl);
      var k = Math.min(cv.w, cv.h) * 0.62 / (5.2 + dep * 0.55);
      return { x: cv.w / 2 + sx * k * 1.45, y: cv.h * 0.54 - sy * k * 1.45, d: dep };
    }
    function draw() {
      var c = cv.begin(), R = matR(), w = 0.72, hh = 1.45, th = 0.1;
      // podlaha
      c.strokeStyle = rgba(C["line-strong"], 0.3); c.lineWidth = 1; c.beginPath();
      for (var g = -3; g <= 3; g++) { var a = P3({ x: g, y: -3, z: -1.5 }), b = P3({ x: g, y: 3, z: -1.5 }); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); a = P3({ x: -3, y: g, z: -1.5 }); b = P3({ x: 3, y: g, z: -1.5 }); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); }
      c.stroke();
      // kvádr telefonu
      var V = [], sx = [-1, 1], sy = [-1, 1], sz = [-1, 1];
      sx.forEach(function (x) { sy.forEach(function (y) { sz.forEach(function (z) { var v = mul(R, [x * w / 2, y * hh / 2, z * th / 2]); V.push({ i: [x, y, z], v: v, p: P3(v) }); }); }); });
      function vtx(x, y, z) { return V.filter(function (q) { return q.i[0] === x && q.i[1] === y && q.i[2] === z; })[0]; }
      var faces = [[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], "front"], [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], "back"], [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1], "l"], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1], "r"], [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1], "t"], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], "b"]];
      faces.forEach(function (f) { f.depth = f.slice(0, 4).reduce(function (s, q) { return s + vtx(q[0], q[1], q[2]).p.d; }, 0) / 4; });
      faces.sort(function (a, b) { return b.depth - a.depth; });
      faces.forEach(function (f) {
        c.beginPath(); f.slice(0, 4).forEach(function (q, i) { var p = vtx(q[0], q[1], q[2]).p; if (i) c.lineTo(p.x, p.y); else c.moveTo(p.x, p.y); }); c.closePath();
        c.fillStyle = f[4] === "front" ? rgba(C.cyan, 0.22) : f[4] === "back" ? rgba(C["surface-2"], 0.95) : rgba(C["surface-2"], 0.85); c.fill();
        c.strokeStyle = f[4] === "front" ? C.cyan : C["line-strong"]; c.lineWidth = 1.6; c.stroke();
      });
      // obrazovka: ukazatel horní hrany
      var top = P3(mul(R, [0, hh / 2 * 0.82, th / 2])), ctr = P3(mul(R, [0, 0, th / 2]));
      c.fillStyle = rgba(C.text, 0.7); c.beginPath(); c.arc(top.x, top.y, 3, 0, TAU); c.fill();
      // osy zařízení
      var o = P3({ x: 0, y: 0, z: 0 });
      [["x", [1.05, 0, 0], C.rose], ["y", [0, 1.35, 0], C.lime], ["z", [0, 0, 1.0], C.cyan]].forEach(function (ax) {
        var e = P3(mul(R, ax[1])); arrow(c, o, e, ax[2], 2.4); c.fillStyle = ax[2]; c.font = "700 13px " + C.mono; c.textAlign = "center"; c.fillText(ax[0], e.x + (e.x - o.x) * 0.1, e.y + (e.y - o.y) * 0.1 + 4);
      });
      // tíže (světově dolů, délka podle velikosti)
      var gv = P3({ x: 0, y: 0, z: -1.3 }); arrow(c, o, gv, C.amber, 3);
      c.fillStyle = C.amber; c.textAlign = "left"; c.font = "700 12px " + C.mono; c.fillText("tíže g", gv.x + 8, gv.y + 4);
      void ctr;
      // vodováha (kulička)
      var bx = cv.w - 62, by = cv.h - 62, rr = 40;
      c.fillStyle = rgba(C["bg-2"], 0.9); c.strokeStyle = C["line-strong"]; c.lineWidth = 2; c.beginPath(); c.arc(bx, by, rr, 0, TAU); c.fill(); c.stroke();
      c.strokeStyle = rgba(C["line-strong"], 0.6); c.lineWidth = 1; c.beginPath(); c.moveTo(bx - rr, by); c.lineTo(bx + rr, by); c.moveTo(bx, by - rr); c.lineTo(bx, by + rr); c.stroke();
      c.beginPath(); c.arc(bx, by, 7, 0, TAU); c.stroke();
      var ox = G.clamp(-cur.x / g0, -1, 1) * (rr - 10), oy = G.clamp(cur.y / g0, -1, 1) * (rr - 10);
      c.fillStyle = Math.hypot(ox, oy) < 4 ? C.lime : C.amber; c.beginPath(); c.arc(bx + ox, by + oy, 8, 0, TAU); c.fill();
      c.fillStyle = C.muted; c.font = "600 11px " + C.mono; c.textAlign = "center"; c.fillText("vodováha", bx, by - rr - 8);
    }
    function arrow(c, a, b, col, lw) {
      c.strokeStyle = col; c.fillStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      var ang = Math.atan2(b.y - a.y, b.x - a.x); c.beginPath(); c.moveTo(b.x, b.y); c.lineTo(b.x - 10 * Math.cos(ang - 0.4), b.y - 10 * Math.sin(ang - 0.4)); c.lineTo(b.x - 10 * Math.cos(ang + 0.4), b.y - 10 * Math.sin(ang + 0.4)); c.closePath(); c.fill();
    }
    function drawPlot() {
      var c = pl.begin(), w = pl.w, h = pl.h, R = 16;
      c.strokeStyle = rgba(C["line-strong"], 0.3); c.lineWidth = 1; c.beginPath(); [-10, 0, 10].forEach(function (v) { var y = h / 2 - v / R * (h / 2); c.moveTo(0, y); c.lineTo(w, y); }); c.stroke();
      c.fillStyle = C.muted; c.font = "10px " + C.mono; c.textAlign = "left"; c.fillText("+10", 4, h / 2 - 10 / R * h / 2 - 3); c.fillText("0", 4, h / 2 - 3);
      [[0, C.rose], [1, C.lime], [2, C.cyan]].forEach(function (s) {
        c.strokeStyle = s[1]; c.lineWidth = 1.8; c.beginPath();
        hist.forEach(function (p, i) { var x = i / 299 * w, y = h / 2 - G.clamp(p[s[0]], -R, R) / R * (h / 2 - 2); if (i) c.lineTo(x, y); else c.moveTo(x, y); }); c.stroke();
      });
    }
    /* ovládání */
    function setAngles(b, gm) { st.beta = G.clamp(b, -Math.PI / 2, Math.PI / 2); st.gamma = ((gm + Math.PI) % TAU + TAU) % TAU - Math.PI; syncSliders(); if (!loop.running) draw(); }
    $("#ac-pitch").addEventListener("input", function (e) { useReal = false; st.beta = e.target.value * DEG; $("#ac-pitch-v").textContent = e.target.value + "°"; });
    $("#ac-roll").addEventListener("input", function (e) { useReal = false; st.gamma = e.target.value * DEG; $("#ac-roll-v").textContent = e.target.value + "°"; });
    $$("[data-pose]").forEach(function (b) { b.addEventListener("click", function () { useReal = false; var p = b.getAttribute("data-pose").split(",").map(Number); setAngles(p[0] * DEG, p[1] * DEG); }); });
    cv.cv.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY }; useReal = false; cv.cv.setPointerCapture(e.pointerId); e.preventDefault(); });
    cv.cv.addEventListener("pointermove", function (e) { if (!drag) return; setAngles(st.beta - (e.clientY - drag.y) * 0.012, st.gamma + (e.clientX - drag.x) * 0.012); drag = { x: e.clientX, y: e.clientY }; });
    ["pointerup", "pointercancel"].forEach(function (n) { cv.cv.addEventListener(n, function () { drag = null; }); });
    $("#ac-shake").addEventListener("click", function () { shake = 1.6; });
    $("#ac-fall").addEventListener("click", function () { fall = 0.9; });
    $("#ac-walk").addEventListener("change", function (e) { walking = e.target.checked; if (walking) steps = 0; });

    function onMotion(e) { var a = e.accelerationIncludingGravity; if (a && a.x != null) { real = { x: a.x, y: a.y, z: a.z }; } }
    $("#ac-real").addEventListener("click", function () {
      var s = $("#ac-real-s");
      if (!("DeviceMotionEvent" in window)) { s.textContent = "Tento prohlížeč senzory pohybu nenabízí."; return; }
      function attach() {
        window.addEventListener("devicemotion", onMotion); s.textContent = "Čekám na data ze senzoru…"; clearTimeout(realTimer);
        realTimer = setTimeout(function () {
          if (!real) { s.textContent = "Žádná data. Počítač obvykle akcelerometr nemá, zkus telefon (a stránku otevřenou přes HTTPS)."; window.removeEventListener("devicemotion", onMotion); }
          else { useReal = true; s.textContent = "Používám senzor tohoto zařízení. Na některých telefonech jsou znaménka os obrácená."; }
        }, 1500);
      }
      if (typeof DeviceMotionEvent.requestPermission === "function") {
        DeviceMotionEvent.requestPermission().then(function (r) { if (r === "granted") attach(); else s.textContent = "Přístup k senzoru byl zamítnut."; }, function () { s.textContent = "Přístup k senzoru se nepodařilo získat."; });
      } else attach();
    });
    function reset() {
      useReal = false; real = null; window.removeEventListener("devicemotion", onMotion); $("#ac-real-s").textContent = "Funguje v telefonu nebo tabletu.";
      shake = 0; fall = 0; walking = false; $("#ac-walk").checked = false; steps = 0; hist = []; setAngles(0, 0);
    }
    $("#ac-reset").addEventListener("click", reset);
    return { redraw: function () { draw(); drawPlot(); }, reset: reset, activate: function (on) { if (on) { loop.start(); } else loop.stop(); } };
  })();

  /* ---------- Záložky a globální obnovení ---------- */
  var MAP = { "p-gnss": "gnss", "p-l2d": "l2d", "p-l3d": "l3d", "p-acc": "acc" };
  function activate(panel) { Object.keys(MAP).forEach(function (id) { mods[MAP[id]].activate(id === panel); }); }
  $('[role="tablist"]').addEventListener("tabchange", function (e) { activate(e.detail.panel); });
  var sel = $('[role="tab"][aria-selected="true"]'); if (sel) activate(sel.getAttribute("aria-controls"));
  $("#btn-reset-all").addEventListener("click", function () { Object.keys(mods).forEach(function (k) { mods[k].reset(); }); G.toast("Všechny záložky jsou ve výchozím stavu.", "ok"); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) Object.keys(mods).forEach(function (k) { mods[k].activate(false); }); else { var s = $('[role="tab"][aria-selected="true"]'); if (s) activate(s.getAttribute("aria-controls")); } });
})();
