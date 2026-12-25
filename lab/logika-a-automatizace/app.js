/* ==========================================================================
   Laboratoř 04 – Logika a automatizace
   Vizuální editor schémat typu „když – pak“.
   • Uzly (TYPES) mají vstupní/výstupní porty, konfiguraci, tick() a render().
   • Simulace je synchronní: každých 40 ms spočítá všechny uzly z výstupů
     předchozího kroku (jako hodinový takt v elektronice), proto jsou povoleny i smyčky.
   • Nový typ uzlu = nová položka v TYPES (a případně v PALETTE).
   • Schéma lze sdílet odkazem (#g=…); import prochází přísnou validací.
   Webhook je pouze simulovaný, žádná data se neposílají ven.
   ========================================================================== */
(function () {
  "use strict";
  var G = window.Geodrona, $ = G.$, TAU = Math.PI * 2;
  var board = $("#fl-board"), inner = $("#fl-inner"), svgWires = $("#fl-wires"), tmpPath = $("#fl-tmp");
  var SVGNS = "http://www.w3.org/2000/svg";

  /* ---------- Pomocné funkce ---------- */
  function el(tag, props, kids) {
    var e = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (k === "class") e.className = v; else if (k === "text") e.textContent = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, ""); else if (v !== false && v != null) e.setAttribute(k, v);
    });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function svgEl(tag, attrs) { var e = document.createElementNS(SVGNS, tag); Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); }); return e; }
  var uidN = 0; function uid(p) { return (p || "f") + (++uidN); }
  function setText(e, t) { if (e && e.textContent !== t) e.textContent = t; }
  function fmtN(n, d) { return n.toLocaleString("cs-CZ", { minimumFractionDigits: d == null ? 1 : d, maximumFractionDigits: d == null ? 1 : d }); }
  function truthy(v) { return typeof v === "number" ? (isFinite(v) && v !== 0) : !!v; }
  function lvl(v) { if (v === true) return 1; if (typeof v !== "number" || !isFinite(v) || v <= 0) return 0; return v <= 1 ? v : Math.min(1, v / 100); }
  function numOf(v) { return typeof v === "boolean" ? (v ? 1 : 0) : (typeof v === "number" && isFinite(v) ? v : undefined); }
  function showVal(v) { return v === undefined ? "–" : typeof v === "boolean" ? (v ? "ANO" : "NE") : fmtN(v, Math.abs(v) >= 100 ? 0 : 1); }

  /* UI pomocníci pro ovládací prvky uvnitř uzlů */
  function selField(label, opts, value, onch) {
    var s = el("select", { "aria-label": label }); opts.forEach(function (o) { var op = el("option", { value: o[0], text: o[1] }); s.appendChild(op); });
    s.value = value; s.addEventListener("change", function () { onch(s.value); });
    return { wrap: el("div", null, [el("div", { class: "lbl", text: label }), s]), input: s };
  }
  function numField(label, value, min, max, step, onch) {
    var i = el("input", { type: "number", min: min, max: max, step: step, value: value, inputmode: "decimal", "aria-label": label });
    i.addEventListener("input", function () { var v = parseFloat(i.value.replace(",", ".")); if (isFinite(v)) onch(G.clamp(v, min, max)); });
    return { wrap: el("div", null, [el("div", { class: "lbl", text: label }), i]), input: i };
  }
  function rangeField(label, value, min, max, step, fmtFn, onch) {
    var out = el("b", { text: fmtFn(value) }), r = el("input", { type: "range", min: min, max: max, step: step, value: value, "aria-label": label });
    G.paintRange(r);
    r.addEventListener("input", function () { var v = parseFloat(r.value); out.textContent = fmtFn(v); G.paintRange(r); onch(v); });
    var w = el("div", null, [el("div", { class: "lbl" }, [label, out]), r]);
    return { wrap: w, input: r, out: out, set: function (v, mn, mx) { if (mn != null) { r.min = mn; r.max = mx; } r.value = v; out.textContent = fmtFn(parseFloat(r.value)); G.paintRange(r); } };
  }

  /* ======================================================================
     Typy uzlů
     ====================================================================== */
  var KINDS = {
    teplota: { label: "Teplota", unit: "°C", min: -20, max: 60, def: 22, lo: 15, hi: 40 },
    vzdalenost: { label: "Vzdálenost", unit: "cm", min: 2, max: 400, def: 150, lo: 15, hi: 220 },
    svetlo: { label: "Světlo", unit: "%", min: 0, max: 100, def: 60, lo: 5, hi: 95 },
    vlhkost: { label: "Vlhkost", unit: "%", min: 0, max: 100, def: 45, lo: 20, hi: 90 }
  };
  var COLORS = { lime: "var(--lime)", rose: "var(--rose)", amber: "var(--amber)", cyan: "var(--cyan)" };
  var COLOR_NAMES = [["lime", "zelená"], ["rose", "červená"], ["amber", "oranžová"], ["cyan", "modrá"]];
  var whLog = [];

  var TYPES = {
    sensor: {
      title: "Senzor", cat: "in",
      help: "Senzor mění svět na číslo. Přepni „Ručně“ a táhni posuvníkem, nebo nech běžet automatickou vlnu. Režim „Místnost“ simuluje teplotu, kterou ochlazuje ventilátor připojený na vstup „chlazení“.",
      ins: [{ id: "chl", label: "chlazení" }], outs: [{ id: "v", label: "hodnota" }],
      cfg: { kind: "teplota", mode: "rucne", value: 22, ambient: 34 }, enums: { kind: Object.keys(KINDS), mode: ["rucne", "vlna", "mistnost"] }, rng: { value: [-20, 400], ambient: [0, 60] },
      init: function (n) { n.st = { T: 24, t: 0 }; },
      ui: function (n, body) {
        var c = n.cfg, u = n.ui = {}, K = KINDS[c.kind];
        function modes() {
          var s = u.mode.input; s.innerHTML = "";
          [["rucne", "ručně (posuvník)"], ["vlna", "automatická vlna"]].concat(c.kind === "teplota" ? [["mistnost", "místnost s ventilátorem"]] : []).forEach(function (o) { s.appendChild(el("option", { value: o[0], text: o[1] })); });
          if (c.mode === "mistnost" && c.kind !== "teplota") c.mode = "rucne"; s.value = c.mode; vis();
        }
        function vis() { u.value.wrap.hidden = c.mode !== "rucne"; u.amb.wrap.hidden = c.mode !== "mistnost"; relayout(); }
        u.kind = selField("Veličina", Object.keys(KINDS).map(function (k) { return [k, KINDS[k].label]; }), c.kind, function (v) {
          c.kind = v; K = KINDS[v]; c.value = K.def; u.value.set(c.value, K.min, K.max); modes();
        });
        u.mode = selField("Režim", [["rucne", ""]], c.mode, function (v) { c.mode = v; if (v === "mistnost") { n.st.T = c.kind === "teplota" ? Math.min(40, Math.max(15, c.value)) : 24; } vis(); });
        u.value = rangeField("Hodnota", c.value, K.min, K.max, K.max > 100 ? 1 : 0.5, function (v) { return fmtN(v) + " " + KINDS[c.kind].unit; }, function (v) { c.value = v; });
        u.amb = rangeField("Okolní teplota", c.ambient, 0, 60, 1, function (v) { return v + " °C"; }, function (v) { c.ambient = v; });
        u.val = el("div", { class: "fn-val" });
        [u.kind.wrap, u.mode.wrap, u.value.wrap, u.amb.wrap, u.val].forEach(function (x) { body.appendChild(x); });
        modes();
      },
      tick: function (n, ins, dt) {
        var c = n.cfg, K = KINDS[c.kind] || KINDS.teplota, s = n.st, v; s.t += dt;
        if (c.mode === "vlna") v = K.lo + (K.hi - K.lo) * (0.5 - 0.5 * Math.cos(TAU * s.t / 14));
        else if (c.mode === "mistnost" && c.kind === "teplota") { s.T += ((c.ambient - s.T) / 10 - lvl(ins.chl) * (s.T - 18) / 5) * dt; v = s.T; }
        else v = c.value;
        return { v: Math.round(v * 10) / 10 };
      },
      render: function (n) { setText(n.ui.val, fmtN(n.out.v) + " " + (KINDS[n.cfg.kind] || KINDS.teplota).unit); }
    },
    "switch": {
      title: "Vypínač", cat: "in",
      help: "Vypínač dává ANO nebo NE. V režimu „podržet“ je ANO jen po dobu stisku (jako zvonek nebo čidlo pohybu).",
      ins: [], outs: [{ id: "v", label: "stav" }], cfg: { mode: "prepinac", on: false }, enums: { mode: ["prepinac", "podrzet"] },
      init: function (n) { n.st = {}; },
      ui: function (n, body) {
        var c = n.cfg, u = n.ui = {};
        var btn = el("button", { class: "fn-btn", type: "button", "aria-pressed": String(c.on) });
        function paint() { btn.setAttribute("aria-pressed", String(c.on)); btn.textContent = c.on ? "ZAPNUTO" : "VYPNUTO"; }
        btn.addEventListener("click", function () { if (c.mode === "prepinac") { c.on = !c.on; paint(); } });
        btn.addEventListener("pointerdown", function (e) { if (c.mode === "podrzet") { c.on = true; paint(); btn.setPointerCapture(e.pointerId); } });
        ["pointerup", "pointercancel"].forEach(function (ev) { btn.addEventListener(ev, function () { if (c.mode === "podrzet") { c.on = false; paint(); } }); });
        btn.addEventListener("keydown", function (e) { if (c.mode === "podrzet" && (e.key === " " || e.key === "Enter")) { e.preventDefault(); c.on = true; paint(); } });
        btn.addEventListener("keyup", function (e) { if (c.mode === "podrzet" && (e.key === " " || e.key === "Enter")) { c.on = false; paint(); } });
        u.mode = selField("Režim", [["prepinac", "přepínač"], ["podrzet", "podržet (tlačítko)"]], c.mode, function (v) { c.mode = v; c.on = false; paint(); });
        u.btn = btn; paint(); body.appendChild(btn); body.appendChild(u.mode.wrap);
      },
      tick: function (n) { return { v: !!n.cfg.on }; }
    },
    clock: {
      title: "Hodiny", cat: "in",
      help: "Hodiny střídají ANO a NE v pravidelném rytmu. Pomocí nich se dá blikat, odměřovat čas nebo spouštět opakované akce.",
      ins: [], outs: [{ id: "v", label: "takt" }], cfg: { period: 2 }, rng: { period: [0.4, 10] },
      init: function (n) { n.st = { t: 0 }; },
      ui: function (n, body) { var r = rangeField("Perioda", n.cfg.period, 0.4, 10, 0.2, function (v) { return fmtN(v) + " s"; }, function (v) { n.cfg.period = v; }); body.appendChild(r.wrap); n.ui = {}; },
      tick: function (n, ins, dt) { var s = n.st, p = Math.max(0.2, n.cfg.period); s.t += dt; return { v: (s.t % p) < p / 2 }; }
    },
    compare: {
      title: "Porovnání", cat: "logic",
      help: "Porovnání je podmínka „když je vstup větší (menší, rovný) než práh“. Hystereze vytvoří dva prahy: zapne při překročení prahu a vypne až o hodnotu hystereze za ním. Bez ní se výstup chvěje.",
      ins: [{ id: "a", label: "hodnota" }], outs: [{ id: "q", label: "splněno" }], cfg: { op: ">", th: 28, hys: 0 }, enums: { op: [">", "≥", "<", "≤", "="] }, rng: { th: [-1000, 1000], hys: [0, 500] },
      init: function (n) { n.st = { state: false }; },
      ui: function (n, body) {
        var c = n.cfg, u = n.ui = {};
        u.op = selField("Podmínka: vstup je …", [[">", "větší než (>)"], ["≥", "větší nebo roven (≥)"], ["<", "menší než (<)"], ["≤", "menší nebo roven (≤)"], ["=", "přibližně roven (=)"]], c.op, function (v) { c.op = v; });
        u.th = numField("Práh", c.th, -1000, 1000, 0.5, function (v) { c.th = v; });
        u.hys = numField("Hystereze", c.hys, 0, 500, 0.5, function (v) { c.hys = v; });
        var row = el("div", { class: "two" }, [u.th.wrap, u.hys.wrap]); u.val = el("div", { class: "fn-val" });
        body.appendChild(u.op.wrap); body.appendChild(row); body.appendChild(u.val);
      },
      tick: function (n, ins) {
        var a = numOf(ins.a), c = n.cfg, s = n.st, h = Math.max(0, c.hys || 0), th = c.th, on = s.state;
        if (a === undefined) { s.state = false; return { q: false }; }
        switch (c.op) {
          case ">": on = on ? a > th - h : a > th; break; case "≥": on = on ? a >= th - h : a >= th; break;
          case "<": on = on ? a < th + h : a < th; break; case "≤": on = on ? a <= th + h : a <= th; break;
          default: on = Math.abs(a - th) < 0.5 + (on ? h : 0);
        }
        s.state = on; return { q: on };
      },
      render: function (n) { var a = numOf(n.ins && n.ins.a); setText(n.ui.val, (a === undefined ? "nezapojeno" : fmtN(a)) + "  →  " + (n.out.q ? "ANO" : "NE")); n.ui.val.className = "fn-val " + (n.out.q ? "ok" : "no"); }
    },
    logic: {
      title: "Logika", cat: "logic",
      help: "Logické bloky skládají podmínky. A (AND): obě musí platit. NEBO (OR): stačí jedna. XOR: právě jedna. NE (NOT): obrátí hodnotu. Nezapojený vstup se bere jako NE.",
      ins: [{ id: "a", label: "A" }, { id: "b", label: "B" }], outs: [{ id: "q", label: "výsledek" }], cfg: { op: "AND" }, enums: { op: ["AND", "OR", "XOR", "NOT"] },
      init: function (n) { n.st = {}; },
      ui: function (n, body) {
        var c = n.cfg, u = n.ui = {};
        function dimB() { var r = n.el.querySelector('.prow[data-p="b"]'); if (r) r.classList.toggle("dim", c.op === "NOT"); }
        u.op = selField("Operace", [["AND", "A a zároveň B"], ["OR", "A nebo B"], ["XOR", "právě jedno z A, B"], ["NOT", "ne A (obrátit)"]], c.op, function (v) { c.op = v; dimB(); });
        u.val = el("div", { class: "fn-val" }); body.appendChild(u.op.wrap); body.appendChild(u.val); n.afterBuild = dimB;
      },
      tick: function (n, ins) {
        var a = truthy(ins.a), b = truthy(ins.b), q;
        switch (n.cfg.op) { case "AND": q = a && b; break; case "OR": q = a || b; break; case "XOR": q = a !== b; break; default: q = !a; }
        return { q: q };
      },
      render: function (n) { setText(n.ui.val, n.out.q ? "ANO" : "NE"); n.ui.val.className = "fn-val " + (n.out.q ? "ok" : "no"); }
    },
    math: {
      title: "Přepočet", cat: "logic",
      help: "Přímá úměra q = a · k + c. Příklad: °C → °F je k = 1,8 a c = 32. Podobně se převádějí jednotky nebo se z hodnoty senzoru dělá procento.",
      ins: [{ id: "a", label: "a" }], outs: [{ id: "q", label: "q" }], cfg: { k: 1.8, c: 32 }, rng: { k: [-1000, 1000], c: [-1000, 1000] },
      init: function (n) { n.st = {}; },
      ui: function (n, body) {
        var c = n.cfg, u = n.ui = {};
        u.k = numField("k (násobek)", c.k, -1000, 1000, 0.1, function (v) { c.k = v; }); u.c = numField("c (posun)", c.c, -1000, 1000, 0.5, function (v) { c.c = v; });
        u.val = el("div", { class: "fn-val" }); body.appendChild(el("div", { class: "two" }, [u.k.wrap, u.c.wrap])); body.appendChild(u.val);
      },
      tick: function (n, ins) { var a = numOf(ins.a); return { q: a === undefined ? undefined : Math.round((a * n.cfg.k + n.cfg.c) * 100) / 100 }; },
      render: function (n) { setText(n.ui.val, "q = " + showVal(n.out.q)); }
    },
    delay: {
      title: "Zpoždění", cat: "logic",
      help: "Zpoždění pošle vstup dál až po nastavené době. Hodí se třeba pro světlo na chodbě nebo pro ochranu před krátkým rušením.",
      ins: [{ id: "a", label: "vstup" }], outs: [{ id: "q", label: "zpožděno" }], cfg: { ms: 1500 }, rng: { ms: [100, 5000] },
      init: function (n) { n.st = { q: [], t: 0, last: false }; },
      ui: function (n, body) { var r = rangeField("Zpoždění", n.cfg.ms, 100, 5000, 100, function (v) { return fmtN(v / 1000) + " s"; }, function (v) { n.cfg.ms = v; }); n.ui = { val: el("div", { class: "fn-val" }) }; body.appendChild(r.wrap); body.appendChild(n.ui.val); },
      tick: function (n, ins, dt) {
        var s = n.st; s.t += dt * 1000; s.q.push([s.t, truthy(ins.a)]);
        while (s.q.length && s.q[0][0] <= s.t - n.cfg.ms) { s.last = s.q[0][1]; if (s.q.length > 1 && s.q[1][0] <= s.t - n.cfg.ms) s.q.shift(); else break; }
        if (s.q.length > 600) s.q.splice(0, s.q.length - 600);
        return { q: s.last };
      },
      render: function (n) { setText(n.ui.val, n.out.q ? "ANO" : "NE"); n.ui.val.className = "fn-val " + (n.out.q ? "ok" : "no"); }
    },
    counter: {
      title: "Počítadlo", cat: "logic",
      help: "Počítadlo přičte 1 pokaždé, když vstup přejde z NE na ANO. Má paměť: pamatuje si, kolikrát se něco stalo. Nulovat se dá tlačítkem nebo vstupem.",
      ins: [{ id: "a", label: "puls" }, { id: "r", label: "nulovat" }], outs: [{ id: "n", label: "počet" }], cfg: {},
      init: function (n) { n.st = { n: 0, pa: false, pr: false }; },
      ui: function (n, body) { var u = n.ui = { val: el("div", { class: "fn-val" }) }; body.appendChild(u.val); body.appendChild(el("button", { class: "fn-btn", type: "button", text: "Nulovat", onclick: function () { n.st.n = 0; } })); },
      tick: function (n, ins) { var s = n.st, a = truthy(ins.a), r = truthy(ins.r); if (r && !s.pr) s.n = 0; else if (a && !s.pa) s.n++; s.pa = a; s.pr = r; return { n: s.n }; },
      render: function (n) { setText(n.ui.val, String(n.out.n)); }
    },
    led: {
      title: "LED", cat: "out",
      help: "LED svítí, když je na vstupu ANO. Při čísle znamená 0 až 100 jas v procentech.",
      ins: [{ id: "a", label: "svítit" }], outs: [], cfg: { color: "lime" }, enums: { color: Object.keys(COLORS) },
      init: function (n) { n.st = {}; },
      ui: function (n, body) { var u = n.ui = {}; u.dot = el("div", { class: "led-dot" }); u.col = selField("Barva", COLOR_NAMES, n.cfg.color, function (v) { n.cfg.color = v; }); body.appendChild(u.dot); body.appendChild(u.col.wrap); },
      render: function (n) {
        var L = lvl(n.ins && n.ins.a), c = COLORS[n.cfg.color] || COLORS.lime, d = n.ui.dot;
        d.style.background = L > 0.02 ? "color-mix(in srgb, " + c + " " + Math.round(25 + L * 75) + "%, var(--surface-3))" : ""; d.style.boxShadow = L > 0.02 ? "0 0 " + Math.round(8 + L * 26) + "px " + c : "none"; d.style.borderColor = L > 0.02 ? c : "";
      }
    },
    fan: {
      title: "Ventilátor", cat: "out",
      help: "Ventilátor se rozjíždí a zpomaluje postupně (setrvačnost). Výstup „otáčky“ lze zapojit zpět do senzoru teploty v režimu „místnost“: ventilátor pak opravdu ochlazuje.",
      ins: [{ id: "a", label: "zapnout" }], outs: [{ id: "v", label: "otáčky" }], cfg: {},
      init: function (n) { n.st = { speed: 0, angle: 0 }; },
      ui: function (n, body) {
        var u = n.ui = {}, svg = svgEl("svg", { viewBox: "0 0 100 100", class: "fan-svg", "aria-hidden": "true" });
        svg.appendChild(svgEl("circle", { class: "ring", cx: 50, cy: 50, r: 44 }));
        var g = svgEl("g", { class: "blades" }); for (var i = 0; i < 3; i++) g.appendChild(svgEl("path", { d: "M50 50 C38 30 44 12 58 14 C64 28 58 42 50 50 Z", transform: "rotate(" + i * 120 + " 50 50)" }));
        g.appendChild(svgEl("circle", { cx: 50, cy: 50, r: 5, fill: "var(--bg-2)" })); svg.appendChild(g);
        u.g = g; u.val = el("div", { class: "fn-val" }); body.appendChild(svg); body.appendChild(u.val);
      },
      tick: function (n, ins, dt) { var s = n.st; s.speed += (lvl(ins.a) - s.speed) * (1 - Math.exp(-dt * 2.5)); return { v: Math.round(s.speed * 100) }; },
      render: function (n, dt) { var s = n.st; s.angle = (s.angle + s.speed * 720 * dt) % 360; n.ui.g.setAttribute("transform", "rotate(" + s.angle.toFixed(1) + " 50 50)"); setText(n.ui.val, Math.round(s.speed * 100) + " %"); }
    },
    buzzer: {
      title: "Bzučák", cat: "out",
      help: "Bzučák pípá, když je na vstupu ANO. Zvuk zapneš přepínačem „Zvuk bzučáku“ nahoře (prohlížeč ho z důvodu ochrany povoluje až po kliknutí).",
      ins: [{ id: "a", label: "pípat" }], outs: [], cfg: {},
      init: function (n) { n.st = { t: 0, gate: false }; },
      ui: function (n, body) {
        var u = n.ui = {}; var svg = svgEl("svg", { viewBox: "0 0 60 44", class: "buz", "aria-hidden": "true" });
        svg.appendChild(svgEl("path", { d: "M8 16h10l12-9v30l-12-9H8z", fill: "currentColor" })); svg.appendChild(svgEl("path", { d: "M38 14c4 4 4 12 0 16M44 9c7 7 7 19 0 26", fill: "none", stroke: "currentColor", "stroke-width": 3, "stroke-linecap": "round" }));
        u.svg = svg; u.val = el("div", { class: "status-line", text: "ticho" }); body.appendChild(svg); body.appendChild(u.val);
      },
      render: function (n, dt) { var s = n.st, on = truthy(n.ins && n.ins.a); s.t += dt; s.gate = on && (Math.floor(s.t * 4) % 2 === 0); n.ui.svg.setAttribute("class", "buz" + (s.gate ? " on" : "")); setText(n.ui.val, on ? "pípá" : "ticho"); }
    },
    webhook: {
      title: "Webhook", cat: "out",
      help: "Webhook odešle zprávu (HTTP POST s JSON) při změně vstupu z NE na ANO. V laboratoři je simulovaný: zprávu uvidíš dole v logu, ven nic neodchází. Vstup „hodnota“ se přidá do dat.",
      ins: [{ id: "go", label: "spustit" }, { id: "val", label: "hodnota" }], outs: [], cfg: { url: "https://hooks.geodrona.example/poplach", msg: "Teplota je příliš vysoká!" },
      init: function (n) { n.st = { prev: false, cool: 0, sent: 0, last: "" }; },
      ui: function (n, body) {
        var c = n.cfg, u = n.ui = {};
        u.url = el("input", { type: "text", value: c.url, maxlength: 120, spellcheck: "false", "aria-label": "Adresa webhooku" }); u.url.addEventListener("input", function () { c.url = u.url.value; });
        u.msg = el("input", { type: "text", value: c.msg, maxlength: 80, spellcheck: "false", "aria-label": "Text zprávy" }); u.msg.addEventListener("input", function () { c.msg = u.msg.value; });
        u.val = el("div", { class: "status-line", text: "zatím neodesláno" });
        body.appendChild(el("div", null, [el("div", { class: "lbl", text: "Adresa (URL)" }), u.url])); body.appendChild(el("div", null, [el("div", { class: "lbl", text: "Zpráva" }), u.msg])); body.appendChild(u.val);
      },
      tick: function (n, ins, dt) {
        var s = n.st; s.cool = Math.max(0, s.cool - dt); var g = truthy(ins.go);
        if (g && !s.prev && s.cool <= 0) { s.cool = 2; fireWebhook(n, ins.val); }
        s.prev = g;
      },
      render: function (n) { setText(n.ui.val, n.st.sent ? "odesláno " + n.st.sent + "× · " + n.st.last : "zatím neodesláno"); }
    },
    display: {
      title: "Displej", cat: "out",
      help: "Displej ukazuje hodnotu a její průběh za posledních ~10 sekund. Je to „osciloskop“ pro ladění: připoj ho kamkoli.",
      ins: [{ id: "a", label: "hodnota" }], outs: [], cfg: {},
      init: function (n) { n.st = { h: [], c: 0 }; },
      ui: function (n, body) { var u = n.ui = { val: el("div", { class: "fn-val" }), cv: el("canvas", { class: "spark", width: 380, height: 80, "aria-hidden": "true" }) }; body.appendChild(u.val); body.appendChild(u.cv); },
      tick: function (n, ins) { var s = n.st; if (++s.c % 3 === 0) { var v = numOf(ins.a); s.h.push(v === undefined ? null : v); if (s.h.length > 120) s.h.shift(); } },
      render: function (n) {
        var a = n.ins && n.ins.a; setText(n.ui.val, showVal(a)); var cv = n.ui.cv, c = cv.getContext("2d"), h = n.st.h, W = cv.width, H = cv.height;
        c.clearRect(0, 0, W, H); var vals = h.filter(function (x) { return x !== null; }); if (vals.length < 2) return;
        var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals); if (mx - mn < 1) { mx += 0.5; mn -= 0.5; }
        c.strokeStyle = G.cssVar("--cyan"); c.lineWidth = 3; c.lineJoin = "round"; c.beginPath(); var started = false;
        h.forEach(function (v, i) { if (v === null) { started = false; return; } var x = i / 119 * W, y = H - 8 - (v - mn) / (mx - mn) * (H - 16); if (started) c.lineTo(x, y); else { c.moveTo(x, y); started = true; } }); c.stroke();
      }
    }
  };
  var PALETTE = [["in", "Vstupy", ["sensor", "switch", "clock"]], ["logic", "Logika", ["compare", "logic", "math", "delay", "counter"]], ["out", "Výstupy", ["led", "fan", "buzzer", "webhook", "display"]]];

  /* ======================================================================
     Stav grafu
     ====================================================================== */
  var nodes = {}, order = [], wires = [], idx = {}, selected = null, armed = null, running = true, simTime = 0, drag = null;

  function rebuildIndex() { idx = {}; wires.forEach(function (w) { (idx[w.to.n] = idx[w.to.n] || {})[w.to.p] = w.from; }); }
  function portDef(n, p, dir) { var T = TYPES[n.type]; return (dir === "out" ? T.outs : T.ins).filter(function (x) { return x.id === p; })[0]; }

  function addNode(type, x, y, cfg, id) {
    var T = TYPES[type]; if (!T) return null;
    var n = { id: id || uid("n"), type: type, x: x, y: y, cfg: JSON.parse(JSON.stringify(T.cfg)), out: {}, ins: {}, st: null, ui: null };
    if (cfg) Object.keys(cfg).forEach(function (k) { if (k in n.cfg) n.cfg[k] = cfg[k]; });
    T.init(n); buildEl(n); nodes[n.id] = n; order.push(n.id); inner.appendChild(n.el);
    T.outs.forEach(function (o) { n.out[o.id] = type === "compare" || type === "logic" || type === "switch" || type === "clock" || type === "delay" ? false : (type === "counter" ? 0 : undefined); });
    if (T.tick) { var first = T.tick(n, {}, 0.0, 0); if (first) n.out = first; }
    if (n.afterBuild) n.afterBuild(); place(n); updateCount(); return n;
  }
  function buildEl(n) {
    var T = TYPES[n.type];
    var head = el("div", { class: "fn-head", tabindex: "0", "aria-label": T.title + ". Šipkami posuneš blok, Delete ho smaže." }, [el("i"), el("span", { class: "fn-title", text: T.title }), el("button", { class: "fn-del", type: "button", "aria-label": "Smazat blok " + T.title, text: "×" })]);
    var body = el("div", { class: "fn-body" });
    var node = el("div", { class: "fnode " + T.cat, "data-id": n.id }, [head, body]); n.el = node;
    T.ins.forEach(function (p) { body.appendChild(portRow(n, p, "in")); });
    T.ui(n, body);
    T.outs.forEach(function (p) { body.appendChild(portRow(n, p, "out")); });
    head.querySelector(".fn-del").addEventListener("click", function () { removeNode(n.id); });
  }
  function portRow(n, p, dir) {
    var port = el("span", { class: "port " + dir, role: "button", tabindex: "0", "data-p": p.id, "data-dir": dir, "aria-label": (dir === "out" ? "Výstup " : "Vstup ") + p.label + " bloku " + TYPES[n.type].title + ". Enter vybere nebo propojí." });
    var row = el("div", { class: "prow " + dir, "data-p": p.id }, [dir === "in" ? port : null, el("span", { text: p.label }), dir === "out" ? port : null]);
    return row;
  }
  function place(n) { n.x = G.clamp(n.x, 0, 1500 - 210); n.y = G.clamp(n.y, 0, 820 - 80); n.el.style.left = n.x + "px"; n.el.style.top = n.y + "px"; }
  function removeNode(id) {
    wires.filter(function (w) { return w.from.n === id || w.to.n === id; }).forEach(function (w) { removeWire(w.id, true); });
    if (nodes[id]) nodes[id].el.remove(); delete nodes[id]; order = order.filter(function (x) { return x !== id; });
    if (selected && selected.id === id) select(null); if (armed && armed.n === id) setArmed(null);
    rebuildIndex(); layoutWires(); updateCount();
  }
  function wireInto(n, p) { return wires.filter(function (w) { return w.to.n === n && w.to.p === p; })[0]; }
  function connect(fn, fp, tn, tp, silent) {
    if (!nodes[fn] || !nodes[tn] || !portDef(nodes[fn], fp, "out") || !portDef(nodes[tn], tp, "in")) return false;
    if (fn === tn) { if (!silent) G.toast("Blok nejde spojit sám se sebou.", "err"); return false; }
    var old = wireInto(tn, tp); if (old) removeWire(old.id, true);
    var w = { id: uid("w"), from: { n: fn, p: fp }, to: { n: tn, p: tp }, g: null }; wires.push(w); drawWireEl(w); rebuildIndex(); layoutWires(); updateCount(); return true;
  }
  function removeWire(id, silent) {
    var w = wires.filter(function (x) { return x.id === id; })[0]; if (!w) return; if (w.g) w.g.remove(); wires = wires.filter(function (x) { return x !== w; });
    if (selected && selected.id === id) selected = null; if (!silent) { rebuildIndex(); layoutWires(); updateCount(); }
  }

  /* ---------- Vykreslení drátů ---------- */
  function drawWireEl(w) {
    var g = svgEl("g", { class: "wire" }), hit = svgEl("path", { class: "hit" }), line = svgEl("path", { class: "line" }), lab = svgEl("g", { class: "lab" }), t = svgEl("text", {}), del = svgEl("g", { class: "del" });
    del.appendChild(svgEl("circle", { r: 11 })); del.appendChild(svgEl("path", { d: "M-4 -4L4 4M4 -4L-4 4" })); del.setAttribute("visibility", "hidden"); del.setAttribute("role", "button"); del.setAttribute("aria-label", "Smazat spojení");
    lab.appendChild(t); [hit, line, lab, del].forEach(function (x) { g.appendChild(x); }); svgWires.appendChild(g);
    hit.addEventListener("click", function (e) { e.stopPropagation(); select({ kind: "wire", id: w.id }); });
    del.addEventListener("click", function (e) { e.stopPropagation(); removeWire(w.id); });
    w.g = g; w.hit = hit; w.line = line; w.t = t; w.lab = lab; w.del = del;
  }
  function portCenter(nid, p, dir) {
    var n = nodes[nid]; if (!n) return { x: 0, y: 0 };
    var pe = n.el.querySelector('.port[data-p="' + p + '"][data-dir="' + dir + '"]'), r = pe.getBoundingClientRect(), b = inner.getBoundingClientRect();
    return { x: r.left + r.width / 2 - b.left, y: r.top + r.height / 2 - b.top };
  }
  function curve(a, b) { var dx = Math.max(50, Math.abs(b.x - a.x) * 0.5); return "M" + a.x + " " + a.y + " C" + (a.x + dx) + " " + a.y + " " + (b.x - dx) + " " + b.y + " " + b.x + " " + b.y; }
  function layoutWires() {
    wires.forEach(function (w) {
      var a = portCenter(w.from.n, w.from.p, "out"), b = portCenter(w.to.n, w.to.p, "in"), d = curve(a, b), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      w.hit.setAttribute("d", d); w.line.setAttribute("d", d); w.t.setAttribute("x", mx); w.t.setAttribute("y", my - 7); w.del.setAttribute("transform", "translate(" + mx + " " + my + ")");
    });
    Object.keys(nodes).forEach(function (id) { var n = nodes[id]; Array.prototype.forEach.call(n.el.querySelectorAll(".port.in"), function (pe) { pe.classList.toggle("wired", !!(idx[id] && idx[id][pe.getAttribute("data-p")])); }); });
  }
  function relayout() { requestAnimationFrame(layoutWires); }
  function updateCount() { setText($("#fl-count"), order.length + " " + (order.length === 1 ? "blok" : order.length >= 2 && order.length <= 4 ? "bloky" : "bloků") + " · " + wires.length + " " + (wires.length === 1 ? "spojení" : wires.length >= 2 && wires.length <= 4 ? "spojení" : "spojení")); }

  /* ---------- Výběr a nápověda ---------- */
  var HINT0 = "Klikni na blok a zobrazí se jeho popis. Začni třeba načtením příkladu „Chytrý ventilátor“ a přesuň posuvník okolní teploty.";
  function select(s) {
    selected = s; Object.keys(nodes).forEach(function (id) { nodes[id].el.classList.toggle("sel", !!s && s.kind === "node" && s.id === id); });
    wires.forEach(function (w) { var on = !!s && s.kind === "wire" && s.id === w.id; w.g.classList.toggle("sel", on); w.del.setAttribute("visibility", on ? "visible" : "hidden"); w.lab.setAttribute("visibility", on ? "hidden" : "visible"); });
    var h = $("#fl-hint"); h.textContent = s && s.kind === "node" ? TYPES[nodes[s.id].type].title + ": " + TYPES[nodes[s.id].type].help : s && s.kind === "wire" ? "Spojení je vybrané. Smažeš ho křížkem uprostřed nebo klávesou Delete." : HINT0;
  }
  function setArmed(info) {
    if (armed) { var o = nodes[armed.n] && nodes[armed.n].el.querySelector('.port.out[data-p="' + armed.p + '"]'); if (o) o.classList.remove("armed"); }
    armed = info; board.classList.toggle("wiring", !!info || !!(drag && drag.moved));
    if (info) { nodes[info.n].el.querySelector('.port.out[data-p="' + info.p + '"]').classList.add("armed"); G.toast("Teď klepni na vstup (kolečko vlevo) jiného bloku.", "ok"); }
  }

  /* ---------- Interakce ---------- */
  function rel(e) { var b = inner.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
  function portInfo(pe) { return { n: pe.closest(".fnode").getAttribute("data-id"), p: pe.getAttribute("data-p"), dir: pe.getAttribute("data-dir") }; }
  function tmpDraw(from, e) { var a = portCenter(from.n, from.p, "out"), b = rel(e); tmpPath.setAttribute("d", curve(a, b)); }
  function tmpClear() { tmpPath.setAttribute("d", ""); }

  board.addEventListener("pointerdown", function (e) {
    var pe = e.target.closest(".port");
    if (pe) {
      e.preventDefault(); var info = portInfo(pe);
      if (info.dir === "in") {
        if (armed) { if (connect(armed.n, armed.p, info.n, info.p)) { /* ok */ } setArmed(null); return; }
        var w = wireInto(info.n, info.p); if (!w) return;
        drag = { mode: "detach", wire: w, sx: e.clientX, sy: e.clientY };
      } else drag = { mode: "new", from: info, sx: e.clientX, sy: e.clientY, el: pe };
      try { pe.setPointerCapture(e.pointerId); } catch (x) { /* ignoruj */ }
      return;
    }
    var head = e.target.closest(".fn-head");
    if (head && !e.target.closest("button")) {
      var node = nodes[head.parentElement.getAttribute("data-id")]; if (!node) return;
      var p = rel(e); drag = { mode: "move", node: node, dx: p.x - node.x, dy: p.y - node.y };
      select({ kind: "node", id: node.id }); order = order.filter(function (x) { return x !== node.id; }); order.push(node.id); inner.appendChild(node.el);
      head.setPointerCapture(e.pointerId); e.preventDefault(); return;
    }
    var nodeEl = e.target.closest(".fnode");
    if (nodeEl) select({ kind: "node", id: nodeEl.getAttribute("data-id") }); else if (!e.target.closest(".wire")) { select(null); if (armed) setArmed(null); }
  });
  board.addEventListener("pointermove", function (e) {
    if (!drag) return;
    if (drag.mode === "move") { var p = rel(e); drag.node.x = p.x - drag.dx; drag.node.y = p.y - drag.dy; place(drag.node); layoutWires(); return; }
    var dist = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy);
    if (drag.mode === "detach" && dist > 6) { var w = drag.wire; var from = { n: w.from.n, p: w.from.p }; removeWire(w.id); drag = { mode: "new", from: from, sx: drag.sx, sy: drag.sy, moved: true }; }
    if (drag.mode === "new") { if (dist > 6) drag.moved = true; if (drag.moved) { board.classList.add("wiring"); tmpDraw(drag.from, e); } }
  });
  function endDrag(e, cancel) {
    if (!drag) return; var d = drag; drag = null;
    if (d.mode === "move") { layoutWires(); return; }
    tmpClear(); board.classList.toggle("wiring", !!armed);
    if (d.mode !== "new" || cancel) return;
    if (!d.moved) { var wasThis = armed && armed.n === d.from.n && armed.p === d.from.p; setArmed(wasThis ? null : { n: d.from.n, p: d.from.p }); return; }
    var t = document.elementFromPoint(e.clientX, e.clientY), pe = t && t.closest ? t.closest(".port.in") : null;
    if (pe) { var ti = portInfo(pe); connect(d.from.n, d.from.p, ti.n, ti.p); }
  }
  board.addEventListener("pointerup", function (e) { endDrag(e, false); });
  board.addEventListener("pointercancel", function (e) { endDrag(e, true); });

  document.addEventListener("keydown", function (e) {
    var tag = (e.target.tagName || "").toLowerCase();
    if (e.key === "Escape") { if (armed) setArmed(null); select(null); return; }
    var port = e.target.closest && e.target.closest(".port");
    if (port && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault(); var info = portInfo(port);
      if (info.dir === "out") setArmed(armed && armed.n === info.n && armed.p === info.p ? null : { n: info.n, p: info.p });
      else if (armed) { connect(armed.n, armed.p, info.n, info.p); setArmed(null); }
      else { var w = wireInto(info.n, info.p); if (w) { removeWire(w.id); G.toast("Spojení zrušeno.", "ok"); } }
      return;
    }
    var head = e.target.closest && e.target.closest(".fn-head");
    if (head && e.target === head) {
      var n = nodes[head.parentElement.getAttribute("data-id")], s = e.shiftKey ? 48 : 12, mv = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
      if (mv) { e.preventDefault(); n.x += mv[0]; n.y += mv[1]; place(n); layoutWires(); return; }
    }
    if ((e.key === "Delete" || e.key === "Backspace") && !/^(input|select|textarea)$/.test(tag) && selected && board.contains(document.activeElement || board)) {
      if (selected.kind === "wire") { e.preventDefault(); removeWire(selected.id); select(null); } else if (selected.kind === "node") { e.preventDefault(); removeNode(selected.id); select(null); }
    }
  });

  /* ======================================================================
     Simulace
     ====================================================================== */
  function step(dt) {
    simTime += dt; var next = {};
    order.forEach(function (id) {
      var n = nodes[id], T = TYPES[n.type], ins = {};
      T.ins.forEach(function (p) { var src = idx[id] && idx[id][p.id]; ins[p.id] = src && nodes[src.n] ? nodes[src.n].out[src.p] : undefined; });
      n.ins = ins; if (T.tick) { var o = T.tick(n, ins, dt, simTime); if (o) next[id] = o; }
    });
    Object.keys(next).forEach(function (id) { nodes[id].out = next[id]; });
  }
  var acc = 0, frame = 0;
  var loop = G.rafLoop(function (dt) {
    if (running) { acc += dt; var g = 0; while (acc >= 0.04 && g++ < 6) { acc -= 0.04; step(0.04); } if (g >= 6) acc = 0; }
    var dtr = running ? dt : 0; frame++;
    order.forEach(function (id) { var n = nodes[id], T = TYPES[n.type]; if (T.render) T.render(n, dtr); });
    if (frame % 2 === 0) wires.forEach(function (w) {
      var v = nodes[w.from.n] ? nodes[w.from.n].out[w.from.p] : undefined, on = truthy(v);
      if (w.on !== on) { w.on = on; w.g.classList.toggle("on", on); } setText(w.t, showVal(v));
    });
    audioUpdate();
  });

  /* ---------- Zvuk (WebAudio) ---------- */
  var audio = { ctx: null, gain: null, osc: null };
  function audioOn() {
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC) { G.toast("Tento prohlížeč zvuk nepodporuje.", "err"); return false; }
    try { audio.ctx = audio.ctx || new AC(); if (audio.ctx.state === "suspended") audio.ctx.resume(); audio.osc = audio.ctx.createOscillator(); audio.gain = audio.ctx.createGain(); audio.osc.type = "square"; audio.osc.frequency.value = 880; audio.gain.gain.value = 0; audio.osc.connect(audio.gain); audio.gain.connect(audio.ctx.destination); audio.osc.start(); return true; }
    catch (e) { G.toast("Zvuk se nepodařilo spustit.", "err"); return false; }
  }
  function audioOff() { try { if (audio.osc) audio.osc.stop(); if (audio.ctx) audio.ctx.suspend(); } catch (e) { /* nic */ } audio.osc = null; audio.gain = null; }
  function audioUpdate() {
    if (!audio.gain) return; var any = running && order.some(function (id) { var n = nodes[id]; return n.type === "buzzer" && n.st.gate; });
    audio.gain.gain.setTargetAtTime(any ? 0.05 : 0, audio.ctx.currentTime, 0.01);
  }
  $("#fl-sound").addEventListener("change", function (e) { if (e.target.checked) { if (!audioOn()) e.target.checked = false; } else audioOff(); });

  /* ---------- Webhook (simulace) ---------- */
  function fireWebhook(n, val) {
    var c = n.cfg, v = numOf(val), payload = { zprava: String(c.msg || ""), hodnota: v === undefined ? null : Math.round(v * 10) / 10, cas: new Date().toISOString() };
    var url = String(c.url || "").trim(), res;
    if (/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(url)) res = { ok: true, text: "200 OK (simulace)" };
    else if (/^http:\/\//i.test(url)) res = { ok: false, text: "chyba: adresa musí začínat https://" };
    else res = { ok: false, text: "chyba: adresa není platná" };
    n.st.sent++; n.st.last = res.ok ? "200 OK" : "chyba";
    whLog.unshift({ t: new Date(), url: url || "(prázdná adresa)", body: JSON.stringify(payload, null, 2), res: res }); if (whLog.length > 25) whLog.pop(); renderLog();
  }
  function renderLog() {
    var ol = $("#wh-log"); ol.innerHTML = "";
    if (!whLog.length) { ol.appendChild(el("li", { class: "empty", text: "Zatím nic neodešlo. Načti příklad „Poplach s webhookem“ a zvyš teplotu nad 30 °C." })); return; }
    whLog.forEach(function (r) {
      ol.appendChild(el("li", null, [el("div", { class: "h" }, [el("span", null, ["POST ", el("b", { text: r.url })]), el("span", { text: r.t.toLocaleTimeString("cs-CZ") })]), el("pre", { text: r.body }), el("div", { class: "st " + (r.res.ok ? "ok" : "err"), text: "→ " + r.res.text })]));
    });
  }
  $("#wh-clear").addEventListener("click", function () { whLog = []; renderLog(); });

  /* ======================================================================
     Příklady, ukládání, sdílení
     ====================================================================== */
  var PRESETS = {
    termostat: { label: "Chytrý ventilátor (termostat s hysterezí)", nodes: [["s", "sensor", 30, 40, { kind: "teplota", mode: "mistnost", ambient: 34, value: 24 }], ["c", "compare", 290, 60, { op: ">", th: 28, hys: 2 }], ["f", "fan", 560, 40, {}], ["d", "display", 560, 330, {}], ["l", "led", 300, 330, { color: "cyan" }]], wires: [["s.v", "c.a"], ["c.q", "f.a"], ["f.v", "s.chl"], ["s.v", "d.a"], ["c.q", "l.a"]] },
    parkovani: { label: "Parkovací senzor (vzdálenost → pípání)", nodes: [["s", "sensor", 30, 60, { kind: "vzdalenost", mode: "vlna" }], ["c1", "compare", 290, 40, { op: "<", th: 60, hys: 5 }], ["c2", "compare", 290, 280, { op: "<", th: 120, hys: 5 }], ["b", "buzzer", 560, 20, {}], ["r", "led", 560, 200, { color: "rose" }], ["a", "led", 560, 400, { color: "amber" }], ["d", "display", 30, 330, {}]], wires: [["s.v", "c1.a"], ["s.v", "c2.a"], ["s.v", "d.a"], ["c1.q", "b.a"], ["c1.q", "r.a"], ["c2.q", "a.a"]] },
    poplach: { label: "Poplach s webhookem", nodes: [["s", "sensor", 30, 60, { kind: "teplota", mode: "rucne", value: 22 }], ["c", "compare", 290, 60, { op: ">", th: 30, hys: 0 }], ["w", "webhook", 560, 40, {}], ["l", "led", 560, 400, { color: "rose" }], ["d", "display", 290, 330, {}]], wires: [["s.v", "c.a"], ["c.q", "w.go"], ["s.v", "w.val"], ["c.q", "l.a"], ["s.v", "d.a"]] },
    nocni: { label: "Noční světlo (tma A pohyb)", nodes: [["s", "sensor", 30, 40, { kind: "svetlo", mode: "rucne", value: 70 }], ["c", "compare", 290, 40, { op: "<", th: 30, hys: 0 }], ["p", "switch", 30, 300, { mode: "podrzet" }], ["g", "logic", 560, 150, { op: "AND" }], ["l", "led", 820, 150, { color: "amber" }]], wires: [["s.v", "c.a"], ["c.q", "g.a"], ["p.v", "g.b"], ["g.q", "l.a"]] },
    blikac: { label: "Blikač a počítadlo", nodes: [["k", "clock", 30, 60, { period: 1.2 }], ["l", "led", 300, 40, { color: "lime" }], ["n", "counter", 300, 260, {}], ["d", "display", 560, 260, {}]], wires: [["k.v", "l.a"], ["k.v", "n.a"], ["n.n", "d.a"]] },
    zpozdeni: { label: "Zpoždění signálu", nodes: [["s", "switch", 30, 120, { mode: "prepinac" }], ["l1", "led", 300, 40, { color: "lime" }], ["z", "delay", 300, 270, { ms: 1500 }], ["l2", "led", 580, 270, { color: "amber" }]], wires: [["s.v", "l1.a"], ["s.v", "z.a"], ["z.q", "l2.a"]] },
    fahrenheit: { label: "Přepočet °C → °F", nodes: [["s", "sensor", 30, 60, { kind: "teplota", mode: "rucne", value: 21 }], ["m", "math", 300, 80, { k: 1.8, c: 32 }], ["d1", "display", 300, 330, {}], ["d2", "display", 570, 80, {}]], wires: [["s.v", "m.a"], ["s.v", "d1.a"], ["m.q", "d2.a"]] }
  };
  function clearAll() { order.slice().forEach(function (id) { removeNode(id); }); wires.slice().forEach(function (w) { removeWire(w.id, true); }); wires = []; idx = {}; select(null); setArmed(null); layoutWires(); updateCount(); }
  function loadPreset(key) {
    var P = PRESETS[key]; if (!P) return; clearAll(); simTime = 0; var map = {};
    P.nodes.forEach(function (d) { map[d[0]] = addNode(d[1], d[2], d[3], d[4]).id; });
    P.wires.forEach(function (w) { var a = w[0].split("."), b = w[1].split("."); connect(map[a[0]], a[1], map[b[0]], b[1], true); });
    layoutWires(); select(null); inner.parentElement.scrollTo(0, 0);
  }
  var sel = $("#fl-preset"); Object.keys(PRESETS).forEach(function (k) { sel.appendChild(el("option", { value: k, text: PRESETS[k].label })); });
  $("#fl-load").addEventListener("click", function () { loadPreset(sel.value); });
  $("#fl-reset").addEventListener("click", function () { sel.value = "termostat"; running = true; paintRun(); whLog = []; renderLog(); loadPreset("termostat"); });
  $("#fl-clear").addEventListener("click", function () { clearAll(); G.toast("Plátno je prázdné. Přidej bloky z palety.", "ok"); });

  function paintRun() { var b = $("#fl-run"); b.setAttribute("aria-pressed", String(running)); b.querySelector("span").textContent = running ? "Pozastavit" : "Spustit"; b.querySelector("use").setAttribute("href", "/assets/img/icons.svg#" + (running ? "pause" : "play")); }
  $("#fl-run").addEventListener("click", function () { running = !running; paintRun(); });

  /* paleta */
  PALETTE.forEach(function (g) {
    var grp = el("div", { class: "grp" }, [el("span", { text: g[1] })]);
    g[2].forEach(function (t) { grp.appendChild(el("button", { class: "pal-btn " + g[0], type: "button", onclick: function () { var p = freeSpot(); var n = addNode(t, p.x, p.y); select({ kind: "node", id: n.id }); } }, [el("i"), TYPES[t].title])); });
    $("#fl-palette").appendChild(grp);
  });
  function freeSpot() {
    var sx = board.scrollLeft + 24, sy = board.scrollTop + 24;
    for (var r = 0; r < 12; r++) for (var c = 0; c < 8; c++) {
      var x = sx + c * 236, y = sy + r * 40; if (x > 1260) break;
      var hit = order.some(function (id) { var n = nodes[id]; return Math.abs(n.x - x) < 226 && Math.abs(n.y - y) < 150; }); if (!hit) return { x: x, y: y };
    }
    return { x: sx + Math.random() * 200, y: sy + Math.random() * 200 };
  }

  /* sdílení odkazem + validace importu */
  function enc(o) { return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function dec(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return JSON.parse(decodeURIComponent(escape(atob(s)))); }
  function exportGraph() {
    return { v: 1, n: order.map(function (id) { var n = nodes[id]; return [id, n.type, Math.round(n.x), Math.round(n.y), n.cfg]; }), w: wires.map(function (w) { return [w.from.n, w.from.p, w.to.n, w.to.p]; }) };
  }
  function cleanCfg(type, raw) {
    var T = TYPES[type], out = JSON.parse(JSON.stringify(T.cfg)); if (!raw || typeof raw !== "object") return out;
    Object.keys(out).forEach(function (k) {
      var d = out[k], v = raw[k]; if (typeof v !== typeof d) return;
      if (typeof d === "number") { if (!isFinite(v)) return; var r = (T.rng && T.rng[k]) || [-1e6, 1e6]; out[k] = G.clamp(v, r[0], r[1]); }
      else if (typeof d === "string") { if (T.enums && T.enums[k]) { if (T.enums[k].indexOf(v) >= 0) out[k] = v; } else out[k] = v.slice(0, 120); }
      else out[k] = !!v;
    });
    if (type === "switch") out.on = false; return out;
  }
  function importGraph(o) {
    if (!o || o.v !== 1 || !Array.isArray(o.n) || !Array.isArray(o.w) || o.n.length > 40 || o.w.length > 120) throw new Error("bad");
    clearAll(); var map = {};
    o.n.forEach(function (d) { if (!Array.isArray(d) || typeof d[1] !== "string" || !TYPES.hasOwnProperty(d[1])) return; var x = +d[2], y = +d[3]; if (!isFinite(x) || !isFinite(y)) return; var n = addNode(d[1], x, y, cleanCfg(d[1], d[4])); map[String(d[0])] = n.id; });
    o.w.forEach(function (w) { if (Array.isArray(w) && map[String(w[0])] && map[String(w[2])]) connect(map[String(w[0])], String(w[1]), map[String(w[2])], String(w[3]), true); });
    Object.keys(nodes).forEach(function (id) { var n = nodes[id]; if (n.afterBuild) n.afterBuild(); });
    layoutWires();
  }
  $("#fl-share").addEventListener("click", function () {
    var url = location.origin + location.pathname + "#g=" + enc(exportGraph());
    if (url.length > 3500) { G.toast("Schéma je na odkaz příliš velké.", "err"); return; }
    try { history.replaceState(null, "", "#g=" + enc(exportGraph())); } catch (e) { /* ignoruj */ }
    G.copyText(url);
  });

  /* ---------- Start ---------- */
  window.addEventListener("resize", layoutWires);
  if ("ResizeObserver" in window) new ResizeObserver(layoutWires).observe(board);
  var started = false;
  if (/^#g=/.test(location.hash)) { try { importGraph(dec(location.hash.slice(3))); started = true; G.toast("Načteno sdílené schéma.", "ok"); } catch (e) { G.toast("Odkaz na schéma je poškozený, načítám výchozí příklad.", "err"); } }
  if (!started) loadPreset("termostat");
  select(null); renderLog(); paintRun(); loop.start();
  document.addEventListener("visibilitychange", function () { if (document.hidden) loop.stop(); else loop.start(); });
})();
