/* ==========================================================================
   Laboratoř 03 – Šifry a binárka
   Moduly: text (UTF-8), obrázek (bitmapa + barva), Caesar (+ luštění),
   klíče (RSA na malých číslech, scénář Alice/Bob/Eva, Web Crypto RSA-OAEP).
   ========================================================================== */
(function () {
  "use strict";
  var G = window.Geodrona, $ = G.$, $$ = G.$$, esc = G.esc;
  var TAU = Math.PI * 2;
  var C = {};
  function readColors() { ["cyan", "lime", "amber", "rose", "text", "text-2", "muted", "line-strong", "bg-2"].forEach(function (k) { C[k] = G.cssVar("--" + k); }); C.mono = G.cssVar("--mono"); }
  readColors();
  var mods = {};
  G.onTheme(function () { readColors(); Object.keys(mods).forEach(function (k) { mods[k].redraw && mods[k].redraw(); }); });
  function fmt(n, d) { return n.toLocaleString("cs-CZ", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function rgba(h, a) { h = h.trim(); if (h.length === 4) h = "#" + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; var n = parseInt(h.slice(1), 16); return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + a + ")"; }
  function plBajt(n) { return n === 1 ? "bajt" : n >= 2 && n <= 4 ? "bajty" : "bajtů"; }
  function on(sel, ev, fn) { $(sel).addEventListener(ev, fn); }
  function checked(name) { return $('input[name="' + name + '"]:checked').value; }
  function setRadio(name, v) { var r = $('input[name="' + name + '"][value="' + v + '"]'); if (r) r.checked = true; }
  function mkCanvas(id, onResize) {
    var cv = $("#" + id), o = { cv: cv, w: 1, h: 1, dpr: 1 };
    function fit(skip) { var m = G.fitCanvas(cv, 2); o.w = m.w; o.h = m.h; o.dpr = m.dpr; if (onResize && skip !== true) onResize(o); }
    if ("ResizeObserver" in window) new ResizeObserver(function () { fit(); }).observe(cv.parentElement); else window.addEventListener("resize", function () { fit(); });
    fit(true); o.begin = function () { var c = cv.getContext("2d"); c.setTransform(o.dpr, 0, 0, o.dpr, 0, 0); c.clearRect(0, 0, o.w, o.h); return c; };
    return o;
  }

  var ENC = new TextEncoder();
  function b2(n) { return n.toString(2).padStart(8, "0"); }
  function h2(n) { return n.toString(16).toUpperCase().padStart(2, "0"); }
  function toB64(bytes) { var s = ""; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function hasSubtle() { return !!(window.crypto && window.crypto.subtle); }

  /* ======================================================================
     1) TEXT A BITY
     ====================================================================== */
  mods.text = (function () {
    var DEFAULT = "Ahoj, světe! 😀", shaSeq = 0;
    var inp = $("#tx-in");
    function fmtByte(n, f) { return f === "bin" ? b2(n) : f === "hex" ? h2(n) : String(n); }
    function render() {
      var s = inp.value, f = checked("txfmt"), cps = Array.from(s), bytes = ENC.encode(s);
      $("#tx-n").textContent = cps.length; $("#tx-b").textContent = bytes.length; $("#tx-bits").textContent = bytes.length * 8;
      var html = "", shown = Math.min(cps.length, 24), maxB = 0, maxCh = "", maxCp = 0;
      for (var i = 0; i < shown; i++) {
        var ch = cps[i], bs = ENC.encode(ch), cp = ch.codePointAt(0);
        if (bs.length > maxB) { maxB = bs.length; maxCh = ch; maxCp = cp; }
        var disp = ch === " " ? "␣" : cp < 32 ? "·" : esc(ch);
        html += '<div class="ch" style="animation-delay:' + i * 18 + 'ms"><div class="g">' + disp + '</div><div class="u">U+' + cp.toString(16).toUpperCase().padStart(4, "0") + '</div><div class="bytes">' +
          Array.prototype.map.call(bs, function (b) { return '<span class="by b' + bs.length + '">' + fmtByte(b, f) + "</span>"; }).join("") + '</div><div class="n">' + bs.length + " " + plBajt(bs.length) + "</div></div>";
      }
      if (cps.length > shown) html += '<span class="more">… a dalších ' + (cps.length - shown) + " znaků</span>";
      if (!cps.length) html = '<span class="more">Napiš nějaký text.</span>';
      $("#tx-chars").innerHTML = html;
      for (; i < cps.length; i++) { var l = ENC.encode(cps[i]).length; if (l > maxB) { maxB = l; maxCh = cps[i]; maxCp = cps[i].codePointAt(0); } }
      var note;
      if (!cps.length) note = "Prázdný text má nula bajtů.";
      else if (maxB === 1) note = "Všechny znaky pocházejí z původní tabulky ASCII, takže každý zabírá právě 1 bajt. Zkus přidat „ř“ nebo emoji.";
      else note = "Znak „" + maxCh + "“ (U+" + maxCp.toString(16).toUpperCase().padStart(4, "0") + ") zabírá " + maxB + " " + plBajt(maxB) + ". Písmena bez diakritiky jen 1. Proto je počet bajtů často větší než počet znaků.";
      $("#tx-note").textContent = note;
      $("#tx-b64").textContent = bytes.length ? toB64(bytes) : "(prázdné)";
      var my = ++shaSeq, out = $("#tx-sha");
      if (!hasSubtle()) out.textContent = "Nedostupné: prohlížeč nabízí šifrovací funkce jen na zabezpečených stránkách (HTTPS).";
      else crypto.subtle.digest("SHA-256", bytes).then(function (d) {
        if (my !== shaSeq) return; out.textContent = Array.prototype.map.call(new Uint8Array(d), h2).join("").toLowerCase().replace(/(.{32})/g, "$1\n").trim();
      });
      revRender();
    }
    function parseRev() {
      var raw = $("#tx-rev").value, f = checked("txrev"), clean = raw.replace(/\s+/g, "");
      if (f === "bin") {
        if (/[^01]/.test(clean)) return { err: "Binární zápis smí obsahovat jen 0 a 1 (a mezery)." };
        if (clean.length % 8) return { err: "Počet bitů musí být násobek 8, teď jich je " + clean.length + " (chybí nebo přebývá " + Math.min(clean.length % 8, 8 - clean.length % 8) + ")." };
        var a = []; for (var i = 0; i < clean.length; i += 8) a.push(parseInt(clean.slice(i, i + 8), 2)); return { bytes: new Uint8Array(a) };
      }
      clean = clean.replace(/0x/gi, "");
      if (/[^0-9a-fA-F]/.test(clean)) return { err: "Šestnáctkový zápis smí obsahovat jen 0 až 9 a A až F." };
      if (clean.length % 2) return { err: "Každý bajt má dvě šestnáctkové číslice, tady je počet lichý." };
      var b = []; for (var j = 0; j < clean.length; j += 2) b.push(parseInt(clean.substr(j, 2), 16)); return { bytes: new Uint8Array(b) };
    }
    function revRender() {
      var out = $("#tx-rev-out"), r = parseRev();
      if (r.err) { out.className = "note err"; out.textContent = r.err; return; }
      if (!r.bytes.length) { out.className = "note"; out.textContent = "Zadej bajty a uvidíš, co znamenají."; return; }
      try {
        var t = new TextDecoder("utf-8", { fatal: true }).decode(r.bytes);
        out.className = "note ok"; out.innerHTML = "Text: <b>" + esc(t) + "</b> (" + r.bytes.length + " " + plBajt(r.bytes.length) + ")";
      } catch (e) {
        out.className = "note err"; out.textContent = "Tyhle bajty nejsou platné UTF-8. Například začátek znaku nemá pokračování nebo je pokračování bez začátku. Zkus změnit jeden bit.";
      }
    }
    function fillRev() {
      var f = checked("txrev"), bytes = ENC.encode(inp.value);
      $("#tx-rev").value = Array.prototype.map.call(bytes, function (b) { return f === "bin" ? b2(b) : h2(b); }).join(" "); revRender();
    }
    inp.addEventListener("input", render);
    $$('input[name="txfmt"]').forEach(function (r) { r.addEventListener("change", render); });
    $$('input[name="txrev"]').forEach(function (r) { r.addEventListener("change", fillRev); });
    on("#tx-rev", "input", revRender); on("#tx-copy-down", "click", fillRev);
    function reset() { inp.value = DEFAULT; setRadio("txfmt", "bin"); setRadio("txrev", "bin"); render(); fillRev(); }
    reset();
    return { reset: reset, redraw: function () {}, activate: function () {} };
  })();

  /* ======================================================================
     2) OBRÁZEK A BARVY
     ====================================================================== */
  mods.img = (function () {
    var N = 8, bits = new Uint8Array(64), paint = null;
    var cv = mkCanvas("im-cv", function () { draw(); });
    var P8 = {
      smile: ["00111100", "01000010", "10100101", "10000001", "10100101", "10011001", "01000010", "00111100"],
      heart: ["01100110", "11111111", "11111111", "11111111", "01111110", "00111100", "00011000", "00000000"],
      drone: ["11000011", "11100111", "01111110", "00111100", "00111100", "01111110", "11100111", "11000011"]
    };
    function setSize(n) { N = n; bits = new Uint8Array(n * n); }
    function loadPreset(k) {
      var rows = P8[k], f = N / 8;
      for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) bits[y * N + x] = rows[Math.floor(y / f)][Math.floor(x / f)] === "1" ? 1 : 0;
      update();
    }
    function bytesOf() {
      var out = [], per = N / 8;
      for (var y = 0; y < N; y++) for (var k = 0; k < per; k++) { var v = 0; for (var b = 0; b < 8; b++) v = (v << 1) | bits[y * N + k * 8 + b]; out.push(v); }
      return out;
    }
    function draw() {
      var c = cv.begin(), w = cv.w, h = cv.h, s = Math.min(w, h) / N;
      for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
        c.fillStyle = bits[y * N + x] ? C.text : rgba(C["bg-2"], 1); c.fillRect(x * s, y * s, s, s);
      }
      c.strokeStyle = rgba(C["line-strong"], 0.6); c.lineWidth = 1; c.beginPath();
      for (var i = 0; i <= N; i++) { c.moveTo(i * s + 0.5, 0); c.lineTo(i * s + 0.5, N * s); c.moveTo(0, i * s + 0.5); c.lineTo(N * s, i * s + 0.5); }
      c.stroke();
      if (N === 16) { c.strokeStyle = rgba(C.cyan, 0.7); c.beginPath(); c.moveTo(s * 8 + 0.5, 0); c.lineTo(s * 8 + 0.5, h); c.stroke(); }
    }
    function update() {
      draw();
      var rows = [], by = bytesOf();
      for (var y = 0; y < N; y++) { var r = ""; for (var x = 0; x < N; x++) { r += bits[y * N + x] ? "1" : "0"; if (x % 8 === 7 && x < N - 1) r += " "; } rows.push(r.replace(/0/g, "·") + "   " + by.slice(y * N / 8, (y + 1) * N / 8).map(h2).join(" ")); }
      $("#im-bits").textContent = rows.join("\n");
      $("#im-hex").textContent = by.map(h2).join(" ");
      $("#im-size").textContent = N * N + " bitů = " + by.length + " " + plBajt(by.length);
    }
    function cellAt(e) { var r = cv.cv.getBoundingClientRect(), s = Math.min(r.width, r.height) / N; return { x: Math.floor((e.clientX - r.left) / s), y: Math.floor((e.clientY - r.top) / s) }; }
    cv.cv.addEventListener("pointerdown", function (e) { var p = cellAt(e); if (p.x < 0 || p.y < 0 || p.x >= N || p.y >= N) return; paint = bits[p.y * N + p.x] ? 0 : 1; bits[p.y * N + p.x] = paint; update(); cv.cv.setPointerCapture(e.pointerId); e.preventDefault(); });
    cv.cv.addEventListener("pointermove", function (e) { if (paint === null) return; var p = cellAt(e); if (p.x < 0 || p.y < 0 || p.x >= N || p.y >= N) return; if (bits[p.y * N + p.x] !== paint) { bits[p.y * N + p.x] = paint; update(); } });
    ["pointerup", "pointercancel"].forEach(function (n) { cv.cv.addEventListener(n, function () { paint = null; }); });
    $$('input[name="imsize"]').forEach(function (r) { r.addEventListener("change", function () { setSize(+r.value); $("#im-err").textContent = ""; update(); }); });
    $$("[data-preset]").forEach(function (b) { b.addEventListener("click", function () { loadPreset(b.getAttribute("data-preset")); }); });
    on("#im-inv", "click", function () { for (var i = 0; i < bits.length; i++) bits[i] ^= 1; update(); });
    on("#im-noise", "click", function () { for (var i = 0; i < bits.length; i++) bits[i] = Math.random() < 0.5 ? 1 : 0; update(); });
    on("#im-clear", "click", function () { bits.fill(0); update(); });
    on("#im-draw", "click", function () {
      var t = $("#im-in").value.replace(/0x/gi, "").replace(/[\s,]+/g, ""), err = $("#im-err");
      if (!t) { err.textContent = "Vlož bajty šestnáctkově, například 3C 42 A5 81 A5 99 42 3C."; return; }
      if (/[^0-9a-fA-F]/.test(t) || t.length % 2) { err.textContent = "Očekávám dvojice šestnáctkových číslic (0 až 9, A až F)."; return; }
      var n = t.length / 2, size = n === 8 ? 8 : n === 32 ? 16 : 0;
      if (!size) { err.textContent = "Pro mřížku 8×8 potřebuji 8 bajtů, pro 16×16 jich potřebuji 32. Zadal jsi " + n + "."; return; }
      err.textContent = ""; setSize(size); setRadio("imsize", String(size));
      for (var i = 0; i < n; i++) { var v = parseInt(t.substr(i * 2, 2), 16), per = size / 8, row = Math.floor(i / per), k = i % per; for (var b = 0; b < 8; b++) bits[row * size + k * 8 + b] = (v >> (7 - b)) & 1; }
      update();
    });

    /* barva */
    function color() {
      var r = +$("#co-r").value, g = +$("#co-g").value, b = +$("#co-b").value;
      $("#co-r-v").textContent = r; $("#co-g-v").textContent = g; $("#co-b-v").textContent = b;
      ["#co-r", "#co-g", "#co-b"].forEach(function (s) { G.paintRange($(s)); });
      $("#co-sw").style.background = "rgb(" + r + "," + g + "," + b + ")";
      $("#co-out").textContent = "R = " + String(r).padStart(3) + "  →  " + b2(r) + "  →  " + h2(r) + "\nG = " + String(g).padStart(3) + "  →  " + b2(g) + "  →  " + h2(g) + "\nB = " + String(b).padStart(3) + "  →  " + b2(b) + "  →  " + h2(b) + "\n\nbarva #" + h2(r) + h2(g) + h2(b) + "  =  24 bitů  =  3 bajty";
    }
    ["#co-r", "#co-g", "#co-b"].forEach(function (s) { on(s, "input", color); });
    /* velikost fotky */
    var MP = [[0.3, "VGA 0,3 Mpx"], [2, "Full HD 2 Mpx"], [8, "8 Mpx"], [12, "12 Mpx"], [48, "48 Mpx"], [200, "200 Mpx"]];
    function human(bytes) { return bytes >= 1e9 ? fmt(bytes / 1e9, 1) + " GB" : bytes >= 1e6 ? fmt(bytes / 1e6, bytes < 1e7 ? 1 : 0) + " MB" : fmt(bytes / 1e3, 0) + " kB"; }
    function photo() {
      var s = $("#ph-mp"), m = MP[+s.value]; G.paintRange(s); s.setAttribute("aria-valuetext", m[1]);
      var px = m[0] * 1e6; $("#ph-mp-v").textContent = m[1]; $("#ph-px").textContent = fmt(px, 0); $("#ph-raw").textContent = human(px * 3); $("#ph-bw").textContent = human(px / 8);
    }
    on("#ph-mp", "input", photo);
    function reset() { setSize(8); setRadio("imsize", "8"); loadPreset("smile"); $("#im-in").value = ""; $("#im-err").textContent = ""; $("#co-r").value = 34; $("#co-g").value = 211; $("#co-b").value = 238; color(); $("#ph-mp").value = 3; photo(); }
    on("#im-reset", "click", reset); reset();
    return { reset: reset, redraw: update, activate: function (a) { if (a) update(); } };
  })();

  /* ======================================================================
     3) CAESAROVA ŠIFRA
     ====================================================================== */
  mods.caesar = (function () {
    var DEFAULT = "Dobrý den, tohle je tajná zpráva z Geodrony.";
    // orientační zastoupení písmen v češtině po odstranění diakritiky (%), A až Z
    var CZ = [9.3, 1.6, 3.3, 3.6, 8.2, 0.3, 0.3, 1.4, 5.6, 2.0, 3.7, 3.8, 3.2, 6.5, 8.6, 3.4, 0.0, 3.9, 4.6, 5.5, 4.1, 4.5, 0.0, 0.1, 3.8, 3.4];
    var csum = CZ.reduce(function (a, b) { return a + b; }, 0); CZ = CZ.map(function (v) { return v * 100 / csum; });
    var inp = $("#cs-in"), shiftEl = $("#cs-shift"), best = null, timer = 0;
    var cv = mkCanvas("cs-freq", function () { drawFreq(); });
    function strip(s) { return s.normalize("NFD").replace(/[̀-ͯ]/g, ""); }
    function shift(s, k) { k = ((k % 26) + 26) % 26; return strip(s).replace(/[a-z]/gi, function (ch) { var base = ch <= "Z" ? 65 : 97; return String.fromCharCode((ch.charCodeAt(0) - base + k) % 26 + base); }); }
    function letter(i) { return String.fromCharCode(65 + ((i % 26) + 26) % 26); }
    function counts(s) { var c = new Array(26).fill(0), t = 0; strip(s).toUpperCase().replace(/[A-Z]/g, function (ch) { c[ch.charCodeAt(0) - 65]++; t++; return ch; }); return { c: c, t: t }; }
    function cipherText() { return checked("csmode") === "enc" ? $("#cs-out").textContent : inp.value; }
    function update() {
      var k = +shiftEl.value, mode = checked("csmode"), s = mode === "enc" ? k : -k;
      $("#cs-shift-v").textContent = k;
      G.paintRange(shiftEl);
      $("#cs-in-l").textContent = mode === "enc" ? "Text k zašifrování" : "Zašifrovaný text";
      $("#cs-out-l").textContent = mode === "enc" ? "Zašifrovaný text" : "Dešifrovaný text";
      $("#cs-which").textContent = mode === "enc" ? "výsledek vlevo" : "vstup vlevo";
      var out = shift(inp.value, s); $("#cs-out").textContent = out;
      var top = "", bot = ""; for (var i = 0; i < 26; i++) { top += "<span>" + letter(i) + "</span>"; bot += "<span>" + letter(i + s) + "</span>"; }
      $("#cs-alpha").innerHTML = '<div class="cap">' + (mode === "enc" ? "původní písmeno" : "zašifrované písmeno") + '</div><div class="row26">' + top + '</div><div class="row26 b">' + bot + '</div><div class="cap">' + (mode === "enc" ? "zašifrované písmeno" : "původní písmeno") + "</div>";
      var diac = inp.value !== strip(inp.value);
      $("#cs-note").textContent = diac ? "Caesar pracuje jen s 26 písmeny bez diakritiky, háčky a čárky se odstraní (á → a)." : (k === 0 ? "Posun 0 nic neskryje." : "");
      drawFreq(); renderList(null);
    }
    function drawFreq() {
      var c = cv.begin(), w = cv.w, h = cv.h, ct = counts(cipherText()), pad = 22, bw = (w - 10) / 26, max = 0;
      for (var i = 0; i < 26; i++) { var f = ct.t ? ct.c[i] * 100 / ct.t : 0; if (f > max) max = f; if (CZ[i] > max) max = CZ[i]; }
      max = Math.max(12, Math.ceil(max / 2) * 2);
      c.strokeStyle = rgba(C["line-strong"], 0.3); c.lineWidth = 1; c.beginPath(); c.moveTo(5, h - pad + 0.5); c.lineTo(w - 5, h - pad + 0.5); c.stroke();
      c.font = "600 11px " + C.mono; c.textAlign = "center";
      for (i = 0; i < 26; i++) {
        var x = 5 + i * bw, fr = ct.t ? ct.c[i] * 100 / ct.t : 0, bh = fr / max * (h - pad - 8);
        c.fillStyle = C.cyan; c.fillRect(x + bw * 0.18, h - pad - bh, bw * 0.64, bh);
        var my = h - pad - CZ[i] / max * (h - pad - 8); c.fillStyle = C.amber; c.fillRect(x + bw * 0.08, my - 1.5, bw * 0.84, 3);
        c.fillStyle = C.muted; c.fillText(letter(i), x + bw / 2, h - 7);
      }
      if (!ct.t) { c.fillStyle = C.muted; c.font = "14px " + G.cssVar("--font"); c.fillText("Zatím žádná písmena k rozboru.", w / 2, h / 2); }
    }
    function chi(text) { // menší = víc se podobá češtině
      var ct = counts(text), x = 0; if (!ct.t) return Infinity;
      for (var i = 0; i < 26; i++) { var e = Math.max(CZ[i], 0.05) * ct.t / 100, d = ct.c[i] - e; x += d * d / e; } return x;
    }
    function rows() {
      var ct = cipherText(), r = [];
      for (var s = 0; s < 26; s++) { var t = shift(ct, -s); r.push({ s: s, t: t, chi: chi(t) }); }
      return r;
    }
    function renderList(state) {
      var box = $("#cs-list"), ct = cipherText();
      if (!state) { box.innerHTML = '<div class="empty">Klikni na „Prolomit hrubou silou“. Útočník vyzkouší všech 26 posunů a vybere ten, který nejvíc připomíná češtinu.</div>'; $("#cs-guess").textContent = "–"; $("#cs-guess").className = "chip"; best = null; return; }
      box.innerHTML = state.rows.map(function (r, i) { return '<div class="it' + (state.scan === i ? " scan" : "") + (state.best === i ? " best" : "") + '" data-i="' + i + '"><span>klíč ' + String(r.s).padStart(2, "0") + "</span><span>" + esc(r.t.slice(0, 44)) + "</span><small>" + (state.best === i || state.done ? "χ² " + (isFinite(r.chi) ? fmt(r.chi, 0) : "–") : "") + "</small></div>"; }).join("");
      void ct;
    }
    function crack() {
      clearInterval(timer);
      var ct = counts(cipherText());
      if (ct.t < 3) { G.toast("Nejdřív napiš nějaký text (aspoň pár písmen).", "err"); return; }
      var r = rows(), bi = 0; r.forEach(function (x, i) { if (x.chi < r[bi].chi) bi = i; });
      var i = 0, btn = $("#cs-crack"); btn.disabled = true;
      var st = { rows: r, scan: 0, best: -1, done: false };
      timer = setInterval(function () {
        st.scan = i; renderList(st);
        var it = $("#cs-list").querySelector(".scan"); if (it) it.scrollIntoView({ block: "nearest" });
        i++;
        if (i >= 26 || G.reduceMotion) {
          clearInterval(timer); st.scan = -1; st.best = bi; st.done = true; renderList(st); btn.disabled = false;
          var bit = $("#cs-list").querySelector(".best"); if (bit) bit.scrollIntoView({ block: "nearest" });
          best = r[bi].s; var g = $("#cs-guess"); g.textContent = ct.t < 15 ? "klíč " + best + " (krátký text, nejisté)" : "klíč " + best; g.className = "chip " + (ct.t < 15 ? "amber" : "lime");
        }
      }, 55);
    }
    on("#cs-crack", "click", crack);
    on("#cs-set", "click", function () {
      if (best === null) { G.toast("Nejdřív spusť luštění.", "err"); return; }
      var ctext = cipherText(); setRadio("csmode", "dec"); inp.value = ctext; shiftEl.value = best; update(); G.toast("Nastaveno: dešifrování s klíčem " + best + ".", "ok");
    });
    on("#cs-copy", "click", function () { G.copyText($("#cs-out").textContent); });
    on("#cs-swap", "click", function () { var o = $("#cs-out").textContent; setRadio("csmode", checked("csmode") === "enc" ? "dec" : "enc"); inp.value = o; update(); });
    inp.addEventListener("input", update); shiftEl.addEventListener("input", update);
    $$('input[name="csmode"]').forEach(function (r) { r.addEventListener("change", update); });
    function reset() { clearInterval(timer); $("#cs-crack").disabled = false; setRadio("csmode", "enc"); inp.value = DEFAULT; shiftEl.value = 3; best = null; update(); }
    on("#cs-reset", "click", reset); reset();
    return { reset: reset, redraw: drawFreq, activate: function (a) { if (a) drawFreq(); } };
  })();

  /* ======================================================================
     4) KLÍČE: RSA na papíře + scénář + Web Crypto
     ====================================================================== */
  mods.key = (function () {
    var PR = [17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61], EXP = [3, 5, 7, 11, 13, 17, 19, 23];
    var K = null, msgBytes = [], cipher = [], step = 0, playT = 0, pktAnim = 0;
    function gcd(a, b) { return b ? gcd(b, a % b) : a; }
    function egcd(a, b) { if (!b) return [a, 1, 0]; var r = egcd(b, a % b); return [r[0], r[2], r[1] - Math.floor(a / b) * r[2]]; }
    function inv(a, m) { var r = egcd(a, m); return r[0] !== 1 ? null : ((r[1] % m) + m) % m; }
    function pw(b, e, m) { var r = 1; b %= m; while (e > 0) { if (e & 1) r = r * b % m; b = b * b % m; e = Math.floor(e / 2); } return r; }
    var selP = $("#rs-p"), selQ = $("#rs-q"), selE = $("#rs-e");
    PR.forEach(function (p) { selP.add(new Option(p, p)); selQ.add(new Option(p, p)); });

    function compute() {
      var p = +selP.value, q = +selQ.value;
      if (p === q) { K = null; $("#rs-keys").textContent = "p a q musí být dvě různá prvočísla."; $("#rs-enc").textContent = ""; $("#rs-dec").className = "note err"; $("#rs-dec").textContent = "Vyber dvě různá prvočísla."; selE.innerHTML = ""; hs(); return; }
      var n = p * q, phi = (p - 1) * (q - 1), prev = +selE.value;
      selE.innerHTML = ""; EXP.filter(function (e) { return e < phi && gcd(e, phi) === 1; }).forEach(function (e) { selE.add(new Option(e, e)); });
      if (prev && Array.prototype.some.call(selE.options, function (o) { return +o.value === prev; })) selE.value = prev;
      var e = +selE.value, d = inv(e, phi);
      K = { p: p, q: q, n: n, phi: phi, e: e, d: d };
      $("#rs-keys").textContent = "n   = p · q = " + p + " · " + q + " = " + n + "\nφ(n) = (p−1)(q−1) = " + (p - 1) + " · " + (q - 1) + " = " + phi + "\ne   = " + e + "      (nesoudělné s φ)\nd   = " + d + "    (e · d mod φ = 1, tedy " + e + " · " + d + " = " + (e * d) + " = " + Math.floor(e * d / phi) + " · " + phi + " + 1)\n\nveřejný klíč:   (e, n) = (" + e + ", " + n + ")\nsoukromý klíč:  (d, n) = (" + d + ", " + n + ")";
      $("#rs-d").value = d;
      msg();
    }
    function msg() {
      if (!K) return;
      msgBytes = Array.prototype.slice.call(ENC.encode($("#rs-msg").value));
      cipher = msgBytes.map(function (m) { return pw(m, K.e, K.n); });
      var lines = msgBytes.slice(0, 5).map(function (m, i) { return ("m = " + m + " ").padEnd(9) + "→  " + m + "^" + K.e + " mod " + K.n + " = " + cipher[i]; });
      if (msgBytes.length > 5) lines.push("… (" + (msgBytes.length - 5) + " dalších)");
      lines.push("", "šifrový text: " + (cipher.join(" ") || "(prázdné)"));
      $("#rs-enc").textContent = msgBytes.length ? lines.join("\n") : "Napiš zprávu.";
      decr(); hs();
    }
    function decr() {
      var out = $("#rs-dec"); if (!K || !cipher.length) { out.className = "note"; out.textContent = ""; return; }
      var d = Math.floor(+$("#rs-d").value);
      if (!(d >= 1)) { out.className = "note err"; out.textContent = "Klíč d musí být kladné celé číslo."; return; }
      var dec = cipher.map(function (c) { return pw(c, d, K.n); }), same = dec.every(function (v, i) { return v === msgBytes[i]; }), txt;
      if (dec.every(function (v) { return v < 256; })) txt = new TextDecoder("utf-8").decode(new Uint8Array(dec)); else txt = dec.map(function (v) { return v >= 32 && v < 0x250 ? String.fromCharCode(v) : "�"; }).join("");
      out.className = "note " + (same ? "ok" : "err");
      out.innerHTML = (same ? "Správný klíč! " : "Špatný klíč: místo zprávy vznikne nesmysl. ") + "Vyšlo: <b>" + esc(txt) + "</b><br><span class=\"muted\">čísla: " + dec.join(" ") + "</span>";
    }
    function factor() {
      if (!K) return; var n = K.n, i = 2, tries = 0, list = [];
      while (n % i) { if (list.length < 8) list.push(i); i++; tries++; }
      tries++; var p = i, q = n / i, d = inv(K.e, (p - 1) * (q - 1)), box = $("#rs-factor-out");
      box.hidden = false; box.innerHTML = "Eva zná jen n = " + n + " a zkouší dělitele " + list.join(", ") + (tries > list.length ? " …" : "") + " až po " + tries + " pokusech najde <b>" + p + " × " + q + "</b>. Z toho spočítá φ a soukromý klíč <b>d = " + d + "</b>. Zpráva je prozrazena.<br>U skutečného klíče má n přes 600 číslic a takto by to trvalo déle, než je stáří vesmíru.";
    }
    ["#rs-p", "#rs-q", "#rs-e"].forEach(function (s) { on(s, "change", function () { $("#rs-factor-out").hidden = true; compute(); }); });
    on("#rs-msg", "input", msg); on("#rs-d", "input", decr); on("#rs-factor", "click", factor);

    /* --- scénář Alice / Bob / Eva --- */
    var STEPS = [
      { t: "1. Bob si vytvoří dvojici klíčů", x: "Bob zvolí dvě tajná prvočísla p a q, vypočte z nich n a dva provázané klíče. Soukromý klíč d nesmí nikdy opustit jeho počítač.", act: ["a-bob"] },
      { t: "2. Bob zveřejní veřejný klíč", x: "Veřejný klíč (e, n) je jako otevřený visací zámek, který Bob rozdá každému. Eva ho taky vidí, ale nevadí to.", act: ["a-bob"], pkt: { from: "bob", label: "(e, n)" } },
      { t: "3. Alice zprávu zamkne", x: "Alice vezme veřejný klíč a každý bajt zprávy umocní a zbytek po dělení n pošle dál. Zpátky se to bez soukromého klíče spočítat nedá.", act: ["a-alice"] },
      { t: "4. Alice pošle šifrový text", x: "Po síti putují jen zdánlivě náhodná čísla. Eva je zachytí, ale nemá čím je odemknout.", act: ["a-alice", "a-eve"], pkt: { from: "alice", label: "šifra" } },
      { t: "5. Bob zprávu odemkne", x: "Bob použije soukromý klíč d a z čísel dostane původní zprávu. Eva má jen veřejný klíč a šifrový text. Musela by rozložit n na prvočísla.", act: ["a-bob"] }
    ];
    function lines() { return K ? { m: $("#rs-msg").value, c: cipher.join(" "), pub: "(e, n) = (" + K.e + ", " + K.n + ")", priv: "d = " + K.d } : { m: "", c: "", pub: "", priv: "" }; }
    function hs() {
      var s = STEPS[step], L = lines(); if (!K) return;
      $("#hs-title").textContent = s.t; $("#hs-text").textContent = s.x;
      ["a-alice", "a-bob", "a-eve"].forEach(function (id) { $("#" + id).classList.toggle("active", s.act.indexOf(id) >= 0); });
      var bob = ["p = " + K.p + ", q = " + K.q + "  (tajné)", "soukromý klíč " + L.priv + "  (tajný)", "veřejný klíč " + L.pub], alice = [], eve = [];
      if (step < 1) { alice = ["zatím nic"]; eve = ["zatím nic"]; }
      if (step >= 1) { alice.push("veřejný klíč " + L.pub); eve.push("veřejný klíč " + L.pub); }
      if (step >= 2) alice.push("zpráva: „" + L.m + "“", "zašifrováno: " + (L.c || "–"));
      if (step >= 3) eve.push("šifrový text: " + (L.c || "–"));
      if (step >= 4) { bob.push("", "dešifrováno: „" + L.m + "“"); eve.push("", "chybí jí d, p a q: zprávu nepřečte"); }
      $("#hs-bob").textContent = bob.join("\n"); $("#hs-alice").textContent = alice.join("\n"); $("#hs-eve").textContent = eve.join("\n");
      $("#hs-a-state").textContent = step >= 2 ? (step >= 3 ? "odesláno" : "zamyká") : ""; $("#hs-b-state").textContent = step >= 4 ? "přečteno" : step === 0 ? "tvoří klíče" : "";
      $("#hs-prev").disabled = step === 0; $("#hs-next").disabled = step === STEPS.length - 1;
      animatePkt(s.pkt);
    }
    function animatePkt(p) {
      cancelAnimationFrame(pktAnim); var g = $("#hs-pkt"); if (!p) { g.setAttribute("opacity", "0"); return; }
      $("#hs-pkt-t").textContent = p.label; g.setAttribute("opacity", "1"); var t0 = performance.now(), from = p.from === "alice" ? 170 : 590, to = p.from === "alice" ? 590 : 170, dur = G.reduceMotion ? 1 : 1500;
      (function f(t) { var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); g.setAttribute("transform", "translate(" + (from + (to - from) * e) + " 85)"); if (k < 1) pktAnim = requestAnimationFrame(f); })(t0);
    }
    function go(n) { step = G.clamp(n, 0, STEPS.length - 1); hs(); }
    on("#hs-next", "click", function () { stopPlay(); go(step + 1); });
    on("#hs-prev", "click", function () { stopPlay(); go(step - 1); });
    function stopPlay() { clearInterval(playT); playT = 0; var b = $("#hs-play"); b.innerHTML = '<svg class="i" aria-hidden="true"><use href="/assets/img/icons.svg#play"/></svg> Přehrát vše'; }
    on("#hs-play", "click", function () {
      if (playT) { stopPlay(); return; }
      go(0); var b = $("#hs-play"); b.innerHTML = '<svg class="i" aria-hidden="true"><use href="/assets/img/icons.svg#pause"/></svg> Zastavit';
      playT = setInterval(function () { if (step >= STEPS.length - 1) { stopPlay(); return; } go(step + 1); }, 2600);
    });

    /* --- Web Crypto RSA-OAEP --- */
    var wc = { pub: null, priv: null, ct: null };
    function b64u2hex(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; var bin = atob(s), h = ""; for (var i = 0; i < bin.length; i++) h += h2(bin.charCodeAt(i)); return h; }
    function wcOut(cls, html) { var o = $("#wc-out"); o.className = "note " + cls; o.innerHTML = html; }
    if (!hasSubtle()) { $("#wc-gen").disabled = true; $("#wc-state").textContent = "Nedostupné: potřebuje zabezpečené spojení (HTTPS) nebo localhost."; }
    on("#wc-gen", "click", function () {
      var b = $("#wc-gen"); b.disabled = true; $("#wc-state").textContent = "Generuji klíče…";
      setTimeout(function () {
        crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]).then(function (kp) {
          wc.pub = kp.publicKey; wc.priv = kp.privateKey; wc.ct = null; return crypto.subtle.exportKey("jwk", kp.publicKey);
        }).then(function (jwk) {
          var hex = b64u2hex(jwk.n); $("#wc-pub").textContent = hex.slice(0, 128).replace(/(.{32})/g, "$1\n").trim() + "\n…\n(celkem " + hex.length * 4 + " bitů, " + Math.round(hex.length * 4 * 0.30103) + " desítkových číslic)";
          $("#wc-state").textContent = "Klíče jsou připravené."; $("#wc-enc").disabled = false; $("#wc-dec").disabled = true; $("#wc-ct").textContent = "–"; $("#wc-len").textContent = ""; b.disabled = false;
          wcOut("", "Teď zprávu zašifruj veřejným klíčem.");
        }).catch(function () { $("#wc-state").textContent = "Generování klíčů se nezdařilo."; b.disabled = false; });
      }, 30);
    });
    on("#wc-enc", "click", function () {
      var bytes = ENC.encode($("#wc-msg").value);
      if (!bytes.length) { wcOut("err", "Napiš nějakou zprávu."); return; }
      if (bytes.length > 190) { wcOut("err", "Zpráva má " + bytes.length + " bajtů. Klíč 2048 bitů s OAEP unese nejvýše 190 bajtů."); return; }
      crypto.subtle.encrypt({ name: "RSA-OAEP" }, wc.pub, bytes).then(function (ct) {
        wc.ct = ct; var u = new Uint8Array(ct); $("#wc-ct").textContent = toB64(u); $("#wc-len").textContent = "(" + u.length + " bajtů, vždy stejně dlouhý)"; $("#wc-dec").disabled = false;
        wcOut("info", "Zprávu o " + bytes.length + " " + plBajt(bytes.length) + " vystřídalo " + u.length + " bajtů, které vypadají jako náhoda. Klikni znovu na „Zašifrovat“: vznikne <b>jiný</b> šifrový text.");
      }, function () { wcOut("err", "Šifrování se nezdařilo."); });
    });
    on("#wc-dec", "click", function () {
      crypto.subtle.decrypt({ name: "RSA-OAEP" }, wc.priv, wc.ct).then(function (pt) { wcOut("ok", "Soukromý klíč zprávu odemkl: <b>" + esc(new TextDecoder().decode(pt)) + "</b>"); }, function () { wcOut("err", "Dešifrování se nezdařilo."); });
    });
    on("#wc-msg", "input", function () { $("#wc-dec").disabled = true; });

    function reset() {
      stopPlay(); selP.value = 17; selQ.value = 23; selE.innerHTML = ""; $("#rs-msg").value = "Ahoj"; $("#rs-factor-out").hidden = true; step = 0; compute(); go(0);
    }
    on("#rs-reset", "click", reset); reset();
    return { reset: function () { reset(); wc = { pub: null, priv: null, ct: null }; $("#wc-pub").textContent = "–"; $("#wc-ct").textContent = "–"; $("#wc-len").textContent = ""; $("#wc-enc").disabled = true; $("#wc-dec").disabled = true; if (hasSubtle()) $("#wc-state").textContent = ""; wcOut("", "Nejdřív vygeneruj klíče. Pak zprávu zašifruj víckrát: pokaždé vznikne jiný šifrový text, i když zpráva zůstala stejná."); },
      redraw: function () {}, activate: function (a) { if (!a) stopPlay(); } };
  })();

  /* ---------- Záložky ---------- */
  var MAP = { "p-text": "text", "p-img": "img", "p-caesar": "caesar", "p-key": "key" };
  function activate(panel) { Object.keys(MAP).forEach(function (id) { mods[MAP[id]].activate(id === panel); }); }
  $('[role="tablist"]').addEventListener("tabchange", function (e) { activate(e.detail.panel); });
  var sel = $('[role="tab"][aria-selected="true"]'); if (sel) activate(sel.getAttribute("aria-controls"));
  on("#btn-reset-all", "click", function () { Object.keys(mods).forEach(function (k) { mods[k].reset(); }); G.toast("Všechny záložky jsou ve výchozím stavu.", "ok"); });
})();
