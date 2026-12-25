/* ==========================================================================
   Hero: živá síť uzlů (Senzor → Server → Učebna → Satelit) + datové pakety.
   - Pohyb kurzoru vysílá pakety nejbližším uzlem; klik pošle paket celým řetězcem.
   - Uzly se pružně přitahují ke kurzoru (spring fyzika).
   - Smyčka běží jen když je hero vidět; bez prohlížečového pohybu (reduced motion)
     se vykreslí statický snímek. Žádné shadowBlur → plynulé i na starších Chromebookách.
   ========================================================================== */
(function () {
  "use strict";
  var G = window.Geodrona;
  var canvas = document.getElementById("hero-canvas");
  if (!G || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext("2d");
  var stage = canvas.parentElement;

  /* ---- Definice sítě ---- */
  var DEFS = [
    { id: "sensor", label: "Senzor", x: 0.13, y: 0.74, col: "lime" },
    { id: "drone", label: "Dron", x: 0.2, y: 0.22, col: "lime" },
    { id: "server", label: "Server", x: 0.5, y: 0.5, col: "cyan", big: true },
    { id: "class", label: "Učebna", x: 0.85, y: 0.75, col: "amber" },
    { id: "sat", label: "Satelit", x: 0.8, y: 0.2, col: "cyan" }
  ];
  var EDGES = [[0, 2], [1, 2], [2, 3], [3, 4], [2, 4], [1, 4]];
  var CHAIN = [0, 2, 3, 4]; // Senzor → Server → Učebna → Satelit
  var adj = DEFS.map(function () { return []; });
  EDGES.forEach(function (e) { adj[e[0]].push(e[1]); adj[e[1]].push(e[0]); });

  function route(a, b) { // BFS – nejkratší cesta po hranách
    var prev = {}, q = [a]; prev[a] = -1;
    while (q.length) {
      var n = q.shift();
      if (n === b) break;
      adj[n].forEach(function (m) { if (!(m in prev)) { prev[m] = n; q.push(m); } });
    }
    var path = [], c = b;
    while (c !== -1 && c !== undefined) { path.unshift(c); c = prev[c]; }
    return path;
  }

  var MSG = {
    server: ["POST /v1/telemetrie", "201 Vytvořeno"],
    class: ["WS /ucebna/zive", "200 OK"],
    sat: ["UPLINK korekce GNSS", "ACK"],
    sensor: ["ACK 0x06", "potvrzeno"],
    drone: ["CMD /dron/trasa", "přijato"]
  };

  /* ---- Stav ---- */
  var W = 0, H = 0, dpr = 1, narrow = false;
  var nodes = DEFS.map(function (d) { return { def: d, bx: 0, by: 0, ox: 0, oy: 0, vx: 0, vy: 0, pulse: 0 }; });
  var packets = [], ripples = [], hud = [];
  var pointer = { x: 0, y: 0, active: false };
  var lastSpawn = 0, nextAmbient = 0.8, timeNow = 0;
  var col = {};

  function hexA(hex, a) {
    var h = hex.replace("#", "");
    if (h.length === 3) h = h.split("").map(function (c) { return c + c; }).join("");
    var n = parseInt(h, 16);
    return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + a + ")";
  }
  function readColors() {
    col = { cyan: G.cssVar("--cyan"), lime: G.cssVar("--lime"), amber: G.cssVar("--amber"), text: G.cssVar("--text"), text2: G.cssVar("--text-2"), muted: G.cssVar("--muted"), bg: G.cssVar("--bg-2"), line: G.cssVar("--line-strong"), mono: G.cssVar("--mono") };
  }

  function resize() {
    var m = G.fitCanvas(canvas, 2);
    W = m.w; H = m.h; dpr = m.dpr; narrow = W < 460;
    var padX = narrow ? 44 : 64, padY = narrow ? 44 : 54;
    nodes.forEach(function (n) { n.bx = padX + n.def.x * (W - padX * 2); n.by = padY + n.def.y * (H - padY * 2); });
    if (!loop.running) draw(); // statický snímek
  }

  function pos(n) { return { x: n.bx + n.ox, y: n.by + n.oy }; }
  function nodeR(n) { return (n.def.big ? 27 : 21) * (narrow ? 0.82 : 1); }

  function spawn(routeIdx, color, speed) {
    if (routeIdx.length < 2 || packets.length > 16) return;
    var len = 0;
    for (var i = 1; i < routeIdx.length; i++) {
      var a = pos(nodes[routeIdx[i - 1]]), b = pos(nodes[routeIdx[i]]);
      len += Math.hypot(b.x - a.x, b.y - a.y);
    }
    packets.push({ r: routeIdx, seg: 0, t: 0, color: color, speed: speed || 260, born: timeNow, len: len, trail: [] });
  }

  function nearestNode(x, y) {
    var best = 0, bd = 1e9;
    nodes.forEach(function (n, i) { var p = pos(n), d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = i; } });
    return { i: best, d: bd };
  }

  function randomRoute() {
    var a = Math.floor(Math.random() * nodes.length), b;
    do { b = Math.floor(Math.random() * nodes.length); } while (b === a);
    return route(a, b);
  }

  function arrive(p) {
    var last = nodes[p.r[p.r.length - 1]];
    last.pulse = 1;
    var p0 = pos(last);
    ripples.push({ x: p0.x, y: p0.y, t: 0, color: p.color });
    var m = MSG[last.def.id] || ["PING", "OK"];
    var ms = Math.round(6 + p.len * 0.055 + Math.random() * 9);
    hud.unshift({ text: m[0] + " → " + m[1] + " · " + ms + " ms", born: timeNow });
    if (hud.length > 3) hud.pop();
  }

  /* ---- Aktualizace ---- */
  function update(dt, t) {
    timeNow = t;
    // spring: přitahování uzlů ke kurzoru
    nodes.forEach(function (n) {
      var tx = 0, ty = 0;
      if (pointer.active) {
        var dx = pointer.x - n.bx, dy = pointer.y - n.by, d = Math.hypot(dx, dy), R = 190;
        if (d < R) { var k = (1 - d / R) * 0.17; tx = dx * k; ty = dy * k; }
      }
      var damp = Math.pow(0.1, dt); // tlumení pružiny (na sekundu)
      n.vx = (n.vx + (tx - n.ox) * 170 * dt) * damp;
      n.vy = (n.vy + (ty - n.oy) * 170 * dt) * damp;
      n.ox += n.vx * dt; n.oy += n.vy * dt;
      n.pulse = Math.max(0, n.pulse - dt * 2.2);
    });
    // pakety
    for (var i = packets.length - 1; i >= 0; i--) {
      var p = packets[i];
      var a = pos(nodes[p.r[p.seg]]), b = pos(nodes[p.r[p.seg + 1]]);
      var segLen = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      p.t += (p.speed * dt) / segLen;
      p.x = a.x + (b.x - a.x) * Math.min(1, p.t);
      p.y = a.y + (b.y - a.y) * Math.min(1, p.t);
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 12) p.trail.shift();
      if (p.t >= 1) {
        p.seg++; p.t = 0;
        if (p.seg >= p.r.length - 1) { arrive(p); packets.splice(i, 1); }
      }
    }
    for (var j = ripples.length - 1; j >= 0; j--) { ripples[j].t += dt * 1.6; if (ripples[j].t >= 1) ripples.splice(j, 1); }
    // ambientní provoz
    if (t > nextAmbient) {
      var colors = [col.cyan, col.lime, col.amber];
      spawn(randomRoute(), colors[Math.floor(Math.random() * 3)], 170 + Math.random() * 90);
      nextAmbient = t + 1.1 + Math.random() * 1.3;
    }
  }

  /* ---- Vykreslení ---- */
  function glyph(n, r) {
    var p = pos(n), id = n.def.id, c = col[n.def.col];
    ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = 2; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath();
    if (id === "sensor") {
      ctx.arc(p.x - r * 0.28, p.y + r * 0.22, 2.4, 0, 6.3); ctx.fill(); ctx.beginPath();
      [0.34, 0.6].forEach(function (k) { ctx.moveTo(p.x - r * 0.28 + r * k * 0.95, p.y + r * 0.22 - r * k * 0.2); ctx.arc(p.x - r * 0.28, p.y + r * 0.22, r * k, -1.15, -0.05); });
      ctx.stroke();
    } else if (id === "drone") {
      var d = r * 0.46;
      ctx.moveTo(p.x - d, p.y - d); ctx.lineTo(p.x + d, p.y + d); ctx.moveTo(p.x + d, p.y - d); ctx.lineTo(p.x - d, p.y + d); ctx.stroke();
      [[-d, -d], [d, -d], [-d, d], [d, d]].forEach(function (o) { ctx.beginPath(); ctx.arc(p.x + o[0], p.y + o[1], r * 0.2, 0, 6.3); ctx.stroke(); });
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.17, 0, 6.3); ctx.fill();
    } else if (id === "server") {
      for (var k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(p.x - r * 0.5, p.y + k * r * 0.34); ctx.lineTo(p.x + r * 0.5, p.y + k * r * 0.34); ctx.stroke(); ctx.beginPath(); ctx.arc(p.x - r * 0.34, p.y + k * r * 0.34, 1.6, 0, 6.3); ctx.fill(); }
    } else if (id === "class") {
      ctx.moveTo(p.x - r * 0.5, p.y - r * 0.05); ctx.lineTo(p.x, p.y - r * 0.5); ctx.lineTo(p.x + r * 0.5, p.y - r * 0.05);
      ctx.moveTo(p.x - r * 0.36, p.y); ctx.lineTo(p.x - r * 0.36, p.y + r * 0.46); ctx.lineTo(p.x + r * 0.36, p.y + r * 0.46); ctx.lineTo(p.x + r * 0.36, p.y); ctx.stroke();
    } else { // satelit
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(-0.7);
      ctx.strokeRect(-r * 0.16, -r * 0.16, r * 0.32, r * 0.32);
      ctx.strokeRect(-r * 0.6, -r * 0.13, r * 0.34, r * 0.26); ctx.strokeRect(r * 0.26, -r * 0.13, r * 0.34, r * 0.26);
      ctx.restore();
    }
  }

  function draw() {
    if (!col.cyan) readColors();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // jemná mřížka (souřadnicová síť)
    ctx.strokeStyle = hexA(col.line.indexOf("#") === 0 ? col.line : col.muted, 0.18); ctx.lineWidth = 1;
    var gs = 38; ctx.beginPath();
    for (var x = 0.5; x < W; x += gs) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (var y = 0.5; y < H; y += gs) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();

    // hrany (s tekoucím čárkováním)
    var flow = (timeNow * 26) % 20;
    EDGES.forEach(function (e) {
      var a = pos(nodes[e[0]]), b = pos(nodes[e[1]]);
      ctx.strokeStyle = hexA(col.cyan, 0.28); ctx.lineWidth = 1.4; ctx.setLineDash([6, 8]); ctx.lineDashOffset = -flow;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    });
    ctx.setLineDash([]);

    // sonda u kurzoru
    if (pointer.active) {
      var nn = nearestNode(pointer.x, pointer.y);
      nodes.map(function (n, i) { var p = pos(n); return { i: i, d: Math.hypot(p.x - pointer.x, p.y - pointer.y) }; })
        .sort(function (a, b) { return a.d - b.d; }).slice(0, 2).forEach(function (o, k) {
          var p = pos(nodes[o.i]);
          ctx.strokeStyle = hexA(col.amber, k ? 0.25 : 0.6); ctx.lineWidth = 1.4; ctx.setLineDash([3, 5]);
          ctx.beginPath(); ctx.moveTo(pointer.x, pointer.y); ctx.lineTo(p.x, p.y); ctx.stroke();
        });
      ctx.setLineDash([]);
      ctx.strokeStyle = col.amber; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(pointer.x, pointer.y, 9, 0, 6.3); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pointer.x - 15, pointer.y); ctx.lineTo(pointer.x - 5, pointer.y); ctx.moveTo(pointer.x + 5, pointer.y); ctx.lineTo(pointer.x + 15, pointer.y);
      ctx.moveTo(pointer.x, pointer.y - 15); ctx.lineTo(pointer.x, pointer.y - 5); ctx.moveTo(pointer.x, pointer.y + 5); ctx.lineTo(pointer.x, pointer.y + 15); ctx.stroke();
      void nn;
    }

    // ripple
    ripples.forEach(function (r) {
      ctx.strokeStyle = hexA(r.color, 1 - r.t); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(r.x, r.y, 20 + r.t * 46, 0, 6.3); ctx.stroke();
    });

    // uzly
    nodes.forEach(function (n) {
      var p = pos(n), r = nodeR(n), c = col[n.def.col];
      var halo = r + 12 + n.pulse * 14;
      var g = ctx.createRadialGradient(p.x, p.y, r * 0.6, p.x, p.y, halo);
      g.addColorStop(0, hexA(c, 0.22 + n.pulse * 0.3)); g.addColorStop(1, hexA(c, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, halo, 0, 6.3); ctx.fill();
      ctx.fillStyle = col.bg; ctx.strokeStyle = c; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.3); ctx.fill(); ctx.stroke();
      glyph(n, r);
      ctx.font = "600 " + (narrow ? 11 : 12.5) + "px " + col.mono; ctx.textAlign = "center"; ctx.textBaseline = "top";
      ctx.fillStyle = col.text2; ctx.fillText(n.def.label, p.x, p.y + r + 8);
    });

    // pakety se stopou
    packets.forEach(function (p) {
      for (var i = 0; i < p.trail.length; i++) {
        var tp = p.trail[i], a = (i + 1) / p.trail.length;
        ctx.fillStyle = hexA(p.color, a * 0.35); ctx.beginPath(); ctx.arc(tp.x, tp.y, 1 + a * 3, 0, 6.3); ctx.fill();
      }
      if (p.x === undefined) return;
      ctx.fillStyle = hexA(p.color, 0.25); ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, 6.3); ctx.fill();
      ctx.fillStyle = p.color; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.t * 3);
      ctx.fillRect(-4.5, -4.5, 9, 9); ctx.restore();
    });

    // HUD – poslední zprávy
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.font = "500 " + (narrow ? 10.5 : 12) + "px " + col.mono;
    hud.forEach(function (h, i) {
      var age = timeNow - h.born, a = Math.max(0, 1 - i * 0.3) * Math.min(1, Math.max(0.35, 1 - age / 14));
      ctx.fillStyle = hexA(i === 0 ? col.lime : col.muted, a);
      ctx.fillText("▸ " + h.text, 14, H - 14 - (hud.length - 1 - i) * 17);
    });
    if (!hud.length) { ctx.fillStyle = hexA(col.muted, 0.9); ctx.fillText("▸ čekám na první paket…", 14, H - 14); }
  }

  /* ---- Smyčka a události ---- */
  var loop = G.rafLoop(function (dt, t) { update(dt, t); draw(); });

  function localXY(e) { var r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  canvas.addEventListener("pointermove", function (e) {
    var p = localXY(e); pointer.x = p.x; pointer.y = p.y; pointer.active = true;
    if (timeNow - lastSpawn > 0.28) {
      lastSpawn = timeNow;
      var origin = nearestNode(p.x, p.y).i, dst;
      do { dst = Math.floor(Math.random() * nodes.length); } while (dst === origin);
      spawn(route(origin, dst), col.amber, 320);
    }
    if (!loop.running) draw();
  });
  canvas.addEventListener("pointerleave", function () { pointer.active = false; if (!loop.running) draw(); });
  canvas.addEventListener("pointerdown", function (e) {
    var p = localXY(e); pointer.x = p.x; pointer.y = p.y; pointer.active = true;
    var full = [];
    for (var i = 1; i < CHAIN.length; i++) { var seg = route(CHAIN[i - 1], CHAIN[i]); full = full.concat(i === 1 ? seg : seg.slice(1)); }
    spawn(full, col.lime, 360);
    spawn(full.slice().reverse(), col.cyan, 300);
    if (!loop.running) { update(0.016, timeNow + 0.016); draw(); }
  });
  G.onTheme(function () { readColors(); if (!loop.running) draw(); });

  readColors(); resize();
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(stage); else window.addEventListener("resize", resize);

  if (G.reduceMotion) { // statický snímek bez ambientní animace
    hud.push({ text: "POST /v1/telemetrie → 201 Vytvořeno · 24 ms", born: 0 });
    draw();
  } else if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (en) { if (en[0].isIntersecting) loop.start(); else loop.stop(); }, { threshold: 0.05 }).observe(stage);
  } else loop.start();
})();
