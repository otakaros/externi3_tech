/* ==========================================================================
   Laboratoř 01 – Jak mluví zařízení
   Simulace jednoho HTTP požadavku: DNS → TCP → TLS → HTTP → odpověď.
   Celé v prohlížeči. „Server“ je funkce serve(), kterou lze snadno rozšířit
   o další scénáře (přidejte položku do SCEN).
   ========================================================================== */
(function () {
  "use strict";
  var G = window.Geodrona, $ = G.$;

  /* ---------- Kvalita sítě ---------- */
  var NET = {
    wifi: { rtt: 14, loss: 0, jit: 0.2 },
    lte: { rtt: 55, loss: 0.03, jit: 0.3 },
    weak: { rtt: 190, loss: 0.14, jit: 0.4 }
  };
  var STATUS_TEXT = { 200: "OK", 201: "Created", 400: "Bad Request", 401: "Unauthorized", 404: "Not Found", 422: "Unprocessable Content" };
  var STATUS_EXPLAIN = {
    201: "Server data přijal a uložil. Vrací 201 (vytvořeno) a identifikátor nového záznamu.",
    200: "Server rozumí a vrací požadovaná data.",
    400: "Požadavek je rozbitý – server mu vůbec nerozumí (špatný formát JSON). Ještě se nedostal ke kontrole hodnot.",
    401: "Server neví, kdo se ptá. Chybí přihlašovací údaje (API klíč). Kontrola identity probíhá dřív než čtení dat.",
    404: "Taková adresa nebo záznam neexistuje. Počítač porovnává přesně, „Plzen“ není „Plzeň“.",
    422: "Formát je v pořádku, ale hodnoty nedávají smysl. Dobré API řekne, které pole a proč."
  };

  /* ---------- Pomocné validační funkce ---------- */
  function getPath(o, p) { return p.split(".").reduce(function (a, k) { return a && typeof a === "object" ? a[k] : undefined; }, o); }
  function numRule(obj, errs, path, min, max, unit, extra) {
    var v = getPath(obj, path);
    if (v === undefined || v === null) { errs.push({ pole: path, problem: "povinné pole chybí" }); return; }
    if (typeof v !== "number" || !isFinite(v)) { errs.push({ pole: path, problem: "musí být číslo, ne text" }); return; }
    if (v < min || v > max) errs.push({ pole: path, problem: "hodnota " + v + " je mimo rozsah " + min + " až " + max + (unit ? " " + unit : "") + (extra ? " – " + extra(v) : "") });
  }
  function strRule(obj, errs, path) {
    var v = getPath(obj, path);
    if (v === undefined || v === null || v === "") errs.push({ pole: path, problem: "povinné pole chybí" });
    else if (typeof v !== "string") errs.push({ pole: path, problem: "musí být text" });
  }
  function hex(n) { var s = ""; for (var i = 0; i < n; i++) s += "0123456789abcdef"[Math.floor(Math.random() * 16)]; return s; }

  /* ---------- Scénáře ---------- */
  var SCEN = {
    dron: {
      method: "POST", host: "api.dron.example", path: "/v1/telemetrie", ip: "203.0.113.17", dev: "DRON-07",
      body: { zarizeni: "DRON-07", cas: "2026-12-12T10:30:00Z", poloha: { lat: 50.0755, lon: 14.4378, vyska_m: 85.4 }, baterie_procent: 78, rychlost_ms: 11.2 },
      validate: function (o) {
        var e = []; strRule(o, e, "zarizeni");
        var c = getPath(o, "cas");
        if (c === undefined) e.push({ pole: "cas", problem: "povinné pole chybí" }); else if (typeof c !== "string" || isNaN(Date.parse(c))) e.push({ pole: "cas", problem: "očekávám datum a čas ve formátu ISO 8601, např. 2026-12-12T10:30:00Z" });
        numRule(o, e, "poloha.lat", -90, 90, "°", function () { return "zeměpisná šířka je jen od pólu k pólu"; });
        numRule(o, e, "poloha.lon", -180, 180, "°");
        numRule(o, e, "poloha.vyska_m", 0, 120, "m", function () { return "pravidla pro drony povolují nejvýše 120 m nad zemí"; });
        numRule(o, e, "baterie_procent", 0, 100, "%");
        numRule(o, e, "rychlost_ms", 0, 30, "m/s");
        return e;
      },
      ok: function (srv) { return { stav: "přijato", id: "tel_" + hex(6), zpracovano_ms: srv, zprava: "Telemetrie uložena." }; },
      breakers: [
        { label: "Čárka navíc", fn: function (t) { return t.replace(/\s*\}\s*$/, ",\n}"); } },
        { label: "Šířka 120°", mod: function (o) { o.poloha.lat = 120; } },
        { label: "Výška 500 m", mod: function (o) { o.poloha.vyska_m = 500; } },
        { label: "Smazat baterii", mod: function (o) { delete o.baterie_procent; } },
        { label: "Název s „ř“ a 😀", mod: function (o) { o.zarizeni = "DRON-ř7 😀"; } }
      ]
    },
    meteo: {
      method: "POST", host: "api.meteo-stanice.example", path: "/v1/mereni", ip: "198.51.100.8", dev: "MS-Ostrava-02",
      body: { stanice: "MS-Ostrava-02", teplota_c: 3.4, vlhkost_procent: 81, tlak_hpa: 1013.2, vitr_ms: 4.1 },
      validate: function (o) {
        var e = []; strRule(o, e, "stanice");
        numRule(o, e, "teplota_c", -60, 60, "°C", function (v) { return v > 60 && v < 140 ? "vypadá to na °F" : "nemožná teplota"; });
        numRule(o, e, "vlhkost_procent", 0, 100, "%");
        numRule(o, e, "tlak_hpa", 870, 1085, "hPa", function (v) { return v < 200 ? "nezadal jsi kPa místo hPa?" : "takový tlak se na Zemi nikdy neměřil"; });
        numRule(o, e, "vitr_ms", 0, 120, "m/s");
        return e;
      },
      ok: function (srv) { return { stav: "přijato", id: "mer_" + hex(6), zpracovano_ms: srv, zprava: "Měření uloženo." }; },
      breakers: [
        { label: "Čárka navíc", fn: function (t) { return t.replace(/\s*\}\s*$/, ",\n}"); } },
        { label: "Teplota 70 (°F?)", mod: function (o) { o.teplota_c = 70; } },
        { label: "Tlak 101 (kPa?)", mod: function (o) { o.tlak_hpa = 101.3; } },
        { label: "Smazat vlhkost", mod: function (o) { delete o.vlhkost_procent; } },
        { label: "Teplota jako text", mod: function (o) { o.teplota_c = "3,4"; } }
      ]
    },
    pocasi: {
      method: "GET", host: "api.pocasi-app.example", path: "/v1/pocasi", ip: "192.0.2.55", dev: "Aplikace",
      cities: {
        "praha": { mesto: "Praha", teplota_c: 4.2, vlhkost_procent: 78, popis: "oblačno", vitr_ms: 3.1 },
        "brno": { mesto: "Brno", teplota_c: 5.0, vlhkost_procent: 72, popis: "polojasno", vitr_ms: 2.4 },
        "ostrava": { mesto: "Ostrava", teplota_c: 2.8, vlhkost_procent: 84, popis: "mlha", vitr_ms: 1.7 },
        "plzeň": { mesto: "Plzeň", teplota_c: 3.9, vlhkost_procent: 80, popis: "slabý déšť", vitr_ms: 4.0 },
        "liberec": { mesto: "Liberec", teplota_c: 1.1, vlhkost_procent: 86, popis: "sněžení", vitr_ms: 5.2 },
        "české budějovice": { mesto: "České Budějovice", teplota_c: 3.3, vlhkost_procent: 79, popis: "zataženo", vitr_ms: 2.9 }
      }
    }
  };

  /* ---------- Stav ---------- */
  var scKey = "dron", netKey = "wifi", token = 0, running = false;
  var dnsCache = {}; // host → čas vypršení (ms)
  var el = {
    payload: $("#payload"), mesto: $("#mesto"), send: $("#btn-send"), method: $("#ep-method"), url: $("#ep-url"),
    editorPost: $("#editor-post"), editorGet: $("#editor-get"), jsonMsg: $("#json-msg"), jsonState: $("#json-state"),
    rawReq: $("#raw-req"), rawRes: $("#raw-res"), badge: $("#res-badge"), explain: $("#res-explain"), total: $("#total-ms"),
    wf: $("#waterfall"), light: $("#light-note"), steps: $("#steps"), note: $("#net-note"), pkt: $("#pkt"),
    auth: $("#sw-auth"), slow: $("#sw-slow"), breakers: $("#breakers")
  };

  /* ---------- Zvýraznění textu ---------- */
  function hl(text) {
    var parts = G.esc(text).split(/\n\n/), head = parts.shift(), body = parts.join("\n\n");
    head = head.split("\n").map(function (ln, i) {
      if (i === 0) return '<span class="m">' + ln + "</span>";
      return ln.replace(/^([A-Za-z-]+):/, '<span class="k">$1</span>:');
    }).join("\n");
    body = body.replace(/(&quot;(?:\\.|(?!&quot;).)*&quot;)(\s*:)?|\b-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|\b(?:true|false|null)\b/g, function (m, str, colon) {
      if (str) return colon ? '<span class="k">' + str + "</span>" + colon : '<span class="s">' + str + "</span>";
      return '<span class="n">' + m + "</span>";
    });
    return head + (parts.length || body ? "\n\n" + body : "");
  }
  function fmt(ms) { return (Math.round(ms * 10) / 10).toLocaleString("cs-CZ") + " ms"; }
  function bytes(s) { return new TextEncoder().encode(s).length; }

  /* ---------- Popis chyby JSON ---------- */
  function jsonProblem(text) {
    try { JSON.parse(text); return null; } catch (e) {
      var m = /position (\d+)/.exec(e.message), where = "";
      if (m) {
        var pos = +m[1], before = text.slice(0, pos).split("\n");
        where = " (řádek " + before.length + ", sloupec " + (before[before.length - 1].length + 1) + ")";
      }
      var hint;
      if (/,\s*[}\]]/.test(text)) hint = "Vypadá to, že je někde čárka navíc před závorkou.";
      else if (/'/.test(text)) hint = "JSON používá jen dvojité uvozovky (\"), ne jednoduché.";
      else if (/[{,]\s*[A-Za-z_]\w*\s*:/.test(text)) hint = "Názvy polí musí být ve dvojitých uvozovkách.";
      else hint = "Zkontroluj závorky, uvozovky a čárky mezi poli.";
      return { text: "JSON není platný" + where + ". " + hint, hint: hint };
    }
  }

  /* ---------- Sestavení požadavku ---------- */
  function getUrlPath(sc) {
    return sc.method === "GET" ? sc.path + "?mesto=" + encodeURIComponent(el.mesto.value) : sc.path;
  }
  function buildRequest(sc) {
    var body = sc.method === "POST" ? el.payload.value : "";
    var lines = [sc.method + " " + getUrlPath(sc) + " HTTP/1.1", "Host: " + sc.host];
    if (el.auth.checked) lines.push("Authorization: Bearer gd_test_9f3a7c21");
    lines.push("Accept: application/json", "User-Agent: geodrona-lab/1.0");
    if (sc.method === "POST") lines.push("Content-Type: application/json; charset=utf-8", "Content-Length: " + bytes(body));
    return { text: lines.join("\n") + "\n\n" + body, bodyBytes: bytes(body), body: body };
  }
  function renderPreview() {
    var sc = SCEN[scKey], r = buildRequest(sc);
    el.url.textContent = "https://" + sc.host + getUrlPath(sc);
    el.rawReq.innerHTML = hl(r.text);
    if (sc.method === "POST") {
      var p = jsonProblem(el.payload.value);
      el.payload.classList.toggle("bad", !!p);
      el.jsonMsg.textContent = p ? p.text : "";
      el.jsonState.textContent = p ? "JSON má chybu" : "JSON je v pořádku";
      el.jsonState.className = "chip " + (p ? "rose" : "lime");
    }
  }

  /* ---------- „Server“ ---------- */
  function serve(sc, req) {
    var srv = 8 + Math.random() * 6 + req.bodyBytes * 0.03, status, body;
    if (!el.auth.checked) {
      return { status: 401, body: { chyba: "Chybí hlavička Authorization", napoveda: "Přidej API klíč: Authorization: Bearer <klíč>" }, srv: 3 + Math.random() * 2 };
    }
    if (sc.method === "GET") {
      var q = el.mesto.value.trim().toLowerCase(), c = sc.cities[q];
      if (!c) return { status: 404, body: { chyba: "Město nenalezeno", hledano: el.mesto.value, napoveda: "Zkus: Praha, Brno, Ostrava, Plzeň, Liberec, České Budějovice" }, srv: srv };
      var out = {}; Object.keys(c).forEach(function (k) { out[k] = c[k]; }); out.zdroj = "simulace";
      return { status: 200, body: out, srv: srv };
    }
    var obj;
    try { obj = JSON.parse(req.body); } catch (e) {
      var p = jsonProblem(req.body);
      return { status: 400, body: { chyba: "Neplatný JSON", detail: p ? p.hint : "" }, srv: 4 + Math.random() * 3 };
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { status: 422, body: { chyba: "Neplatná data", pole: [{ pole: "(celé tělo)", problem: "očekávám objekt { … }" }] }, srv: srv };
    var errs = sc.validate(obj);
    if (errs.length) return { status: 422, body: { chyba: "Neplatná data", pole: errs }, srv: srv + 3 };
    status = 201; body = sc.ok(Math.round(srv * 10) / 10);
    return { status: status, body: body, srv: srv };
  }

  /* ---------- Plán časování ---------- */
  function buildPlan(sc, res, req) {
    var net = NET[netKey];
    function jit() { return 1 + (Math.random() * 2 - 1) * net.jit; }
    var rtt = net.rtt * jit();
    var cached = dnsCache[sc.host] && dnsCache[sc.host] > Date.now();
    function lossIdx(n) { return Math.random() < net.loss ? Math.floor(Math.random() * n) : -1; }

    var dnsLegs = [{ p: "dns", d: 1, l: "A? " + sc.host, c: "cyan" }, { p: "dns", d: -1, l: sc.ip, c: "lime" }];
    var tcpLegs = [{ p: "srv", d: 1, l: "SYN", c: "amber" }, { p: "srv", d: -1, l: "SYN-ACK", c: "lime" }, { p: "srv", d: 1, l: "ACK", c: "amber" }];
    var tlsLegs = [{ p: "srv", d: 1, l: "ClientHello", c: "amber" }, { p: "srv", d: -1, l: "ServerHello + certifikát", c: "lime" }];
    var sendLegs = [{ p: "srv", d: 1, l: "Finished + " + sc.method, c: "amber" }];
    var recvLegs = [{ p: "srv", d: -1, l: res.status + " " + (STATUS_TEXT[res.status] || ""), c: res.status < 300 ? "lime" : "amber" }];
    var half = rtt / 2;

    var stages = [
      { id: "dns", name: "DNS", ms: cached ? 0 : rtt * 0.5 + 6 + Math.random() * 12, legs: cached ? [] : dnsLegs, lost: cached ? -1 : lossIdx(2), pen: 1000, cached: !!cached },
      { id: "tcp", name: "TCP", ms: rtt, legs: tcpLegs, lost: lossIdx(2), pen: 1000 },
      { id: "tls", name: "TLS", ms: rtt + 3 + Math.random() * 5, legs: tlsLegs, lost: lossIdx(2), pen: 200 },
      { id: "send", name: "Odeslání", ms: half + req.bodyBytes / 4000, legs: sendLegs, lost: lossIdx(1), pen: 200 },
      { id: "wait", name: "Čekání", ms: res.srv, legs: [], lost: -1, pen: 0 },
      { id: "recv", name: "Příjem", ms: half + 0.5 + bytes(JSON.stringify(res.body)) / 6000, legs: recvLegs, lost: lossIdx(1), pen: 200 }
    ];
    stages.forEach(function (s) { s.pen = s.lost >= 0 ? s.pen : 0; s.total = s.ms + s.pen; });
    return stages;
  }

  /* ---------- Vykreslení tabulky a kroků ---------- */
  var PH_LABEL = { dns: "Překlad jména (DNS)", tcp: "Spojení (TCP)", tls: "Šifrování (TLS)", send: "Odeslání požadavku", wait: "Čekání na server", recv: "Příjem odpovědi" };
  function renderWaterfall(stages, animated) {
    var total = stages.reduce(function (a, s) { return a + s.total; }, 0) || 1, acc = 0, html = "";
    stages.forEach(function (s) {
      var left = (acc / total) * 100, w = (s.total / total) * 100; acc += s.total;
      var label = s.cached ? "z cache" : fmt(s.total);
      html += '<div class="wf-row"><div class="wf-label">' + PH_LABEL[s.id] + '</div><div class="wf-track"><div class="wf-bar" data-ph="' + s.id + '" style="left:' + left.toFixed(2) + "%;width:" + Math.max(w, 0.6).toFixed(2) + '%"></div></div><div class="wf-ms" data-ms="' + s.id + '">' + (animated ? "" : label) + "</div></div>";
    });
    el.wf.innerHTML = html;
  }
  function emptyWaterfall() {
    el.wf.innerHTML = Object.keys(PH_LABEL).map(function (k) { return '<div class="wf-row"><div class="wf-label">' + PH_LABEL[k] + '</div><div class="wf-track"></div><div class="wf-ms">–</div></div>'; }).join("");
  }
  function setStep(id, state, text) {
    var li = el.steps.querySelector('[data-st="' + id + '"]');
    li.className = state || ""; if (text !== undefined) li.querySelector("span").textContent = text;
  }
  function resetSteps() { ["dns", "tcp", "tls", "send", "wait", "recv"].forEach(function (id) { setStep(id, "", "–"); }); }

  /* ---------- Animační engine ---------- */
  function wait(ms, my) { return new Promise(function (ok) { setTimeout(ok, ms); }).then(function () { if (my !== token) throw "cancel"; }); }
  function tween(ms, fn, my) {
    return new Promise(function (ok, no) {
      var t0 = performance.now();
      (function f(t) {
        if (my !== token) { no("cancel"); return; }
        var k = ms <= 0 ? 1 : Math.min(1, (t - t0) / ms);
        fn(k);
        if (k < 1) requestAnimationFrame(f); else ok();
      })(t0);
    });
  }
  var PATHS = {};
  function moveLeg(leg, dur, lose, my) {
    var path = PATHS[leg.p], len = path.getTotalLength(), pk = el.pkt, lab = pk.querySelector(".pl");
    lab.textContent = leg.l; pk.setAttribute("class", "pkt c-" + leg.c); pk.setAttribute("opacity", "1");
    var max = lose ? 0.55 : 1;
    return tween(dur * max, function (k) {
      var t = k * max; if (leg.d < 0) t = 1 - t;
      var pt = path.getPointAtLength(len * t); pk.setAttribute("transform", "translate(" + pt.x.toFixed(1) + " " + pt.y.toFixed(1) + ")");
    }, my);
  }
  function pulseNode(id, cls) { var n = $("#" + id); n.classList.add(cls); return function () { n.classList.remove(cls); }; }

  async function runStage(s, slow, my) {
    var nodes = s.id === "dns" ? ["n-dev", "n-dns"] : ["n-dev", "n-srv"];
    var off = nodes.map(function (n) { return pulseNode(n, "on"); });
    setStep(s.id, "active", "…");
    var bar = el.wf.querySelector('.wf-bar[data-ph="' + s.id + '"]'), msCell = el.wf.querySelector('[data-ms="' + s.id + '"]');
    var legDur = function (leg) { var real = s.ms / Math.max(1, s.legs.length); return slow ? Math.min(1200, 380 + real * 3) : Math.max(24, real); };
    var stageVisual = 0;
    if (s.id === "wait") stageVisual = slow ? Math.min(1400, 450 + s.ms * 8) : Math.max(24, s.ms);
    else if (s.legs.length) stageVisual = s.legs.reduce(function (a, l) { return a + legDur(l); }, 0) + (s.lost >= 0 ? (slow ? 1000 : s.pen) : 0) + (s.lost >= 0 ? legDur(s.legs[0]) * 0.55 : 0);
    if (bar) { bar.style.transitionDuration = stageVisual + "ms"; void bar.offsetWidth; bar.classList.add("run"); }

    if (s.id === "wait") {
      el.note.textContent = "server kontroluje a zpracovává data…";
      el.pkt.setAttribute("opacity", "0");
      await wait(stageVisual, my);
      el.note.textContent = "";
    } else if (!s.legs.length) {
      el.note.textContent = "adresa už je v paměti (cache) – DNS se přeskakuje";
      await wait(slow ? 700 : 20, my);
      el.note.textContent = "";
    } else {
      for (var i = 0; i < s.legs.length; i++) {
        var leg = s.legs[i];
        if (i === s.lost) {
          await moveLeg(leg, legDur(leg), true, my);
          el.pkt.setAttribute("class", "pkt lost"); el.pkt.querySelector(".pl").textContent = "✕ ztraceno";
          el.note.textContent = "paket se ztratil – čekám " + s.pen + " ms na opakování";
          await wait(slow ? 1000 : s.pen, my);
          el.note.textContent = "";
        }
        await moveLeg(leg, legDur(leg), false, my);
      }
      el.pkt.setAttribute("opacity", "0");
    }
    off.forEach(function (f) { f(); });
    setStep(s.id, "done", s.cached ? "cache" : Math.round(s.total) + " ms");
    if (msCell) msCell.innerHTML = (s.cached ? "z cache" : fmt(s.total)) + (s.pen ? "<small>+ ztráta paketu</small>" : "");
  }

  /* ---------- Hlavní akce: odeslat ---------- */
  async function send() {
    if (running) return;
    var sc = SCEN[scKey];
    running = true; var my = ++token;
    el.send.disabled = true; el.send.lastChild.textContent = " Probíhá…";
    var req = buildRequest(sc), res = serve(sc, req), slow = el.slow.checked;
    var stages = buildPlan(sc, res, req);
    var total = stages.reduce(function (a, s) { return a + s.total; }, 0);

    el.rawReq.innerHTML = hl(req.text);
    el.rawRes.textContent = "Čekám na odpověď…";
    el.badge.textContent = "probíhá…"; el.badge.className = "chip amber"; el.explain.hidden = true;
    el.total.textContent = "…"; el.light.textContent = "";
    ["n-dev", "n-dns", "n-srv"].forEach(function (id) { $("#" + id).classList.remove("err", "good", "on"); });
    resetSteps(); renderWaterfall(stages, true);

    try {
      for (var i = 0; i < stages.length; i++) await runStage(stages[i], slow, my);
      if (stages[0].cached === false) dnsCache[sc.host] = Date.now() + 60000;

      var json = JSON.stringify(res.body, null, 2), bodyBytes = bytes(json);
      var resText = ["HTTP/1.1 " + res.status + " " + STATUS_TEXT[res.status], "Date: " + new Date().toUTCString(), "Server: geodrona-simulator/1.0",
        "Content-Type: application/json; charset=utf-8", "Content-Length: " + bodyBytes].join("\n") + "\n\n" + json;
      el.rawRes.innerHTML = hl(resText);
      var ok = res.status < 300, cls = ok ? "lime" : res.status === 401 || res.status === 404 ? "amber" : "rose";
      el.badge.textContent = res.status + " " + STATUS_TEXT[res.status]; el.badge.className = "chip " + cls;
      el.explain.textContent = STATUS_EXPLAIN[res.status]; el.explain.className = "note " + (ok ? "ok" : res.status >= 500 ? "err" : ""); el.explain.hidden = false;
      $("#n-srv").classList.add(ok ? "good" : "err");
      el.total.textContent = fmt(total);
      el.light.textContent = "Za těch " + Math.round(total) + " ms by světlo ve vakuu uletělo asi " + Math.round(total * 299.792458).toLocaleString("cs-CZ") + " km – skoro jednou kolem Země (40 075 km) je to " + (total * 299.792458 / 40075 >= 1 ? "víc než jednou." : "zhruba " + Math.round(total * 299.792458 / 40075 * 100) + " % obvodu.");
    } catch (e) {
      if (e !== "cancel") throw e;
    } finally {
      if (my === token) { running = false; el.send.disabled = false; el.send.lastChild.textContent = " Odeslat požadavek"; }
    }
  }

  /* ---------- Přepínání scénářů a obnovení ---------- */
  function applyScenario(key) {
    scKey = key; var sc = SCEN[key];
    el.method.textContent = sc.method; el.method.className = "method" + (sc.method === "GET" ? " get" : "");
    $("#sub-dev").textContent = sc.dev; $("#sub-srv").textContent = sc.ip;
    el.editorPost.hidden = sc.method !== "POST"; el.editorGet.hidden = sc.method !== "GET";
    if (sc.method === "POST") el.payload.value = JSON.stringify(sc.body, null, 2);
    el.breakers.innerHTML = "";
    (sc.breakers || []).forEach(function (b) {
      var btn = document.createElement("button"); btn.type = "button"; btn.textContent = b.label;
      btn.addEventListener("click", function () {
        if (b.fn) el.payload.value = b.fn(el.payload.value);
        else {
          try { var o = JSON.parse(el.payload.value); b.mod(o); el.payload.value = JSON.stringify(o, null, 2); }
          catch (e) { G.toast("Nejdřív oprav JSON, pak ho půjde rozbít po svém.", "err"); return; }
        }
        renderPreview();
      });
      el.breakers.appendChild(btn);
    });
    renderPreview();
  }
  function cancelRun() { token++; running = false; el.send.disabled = false; el.send.lastChild.textContent = " Odeslat požadavek"; el.pkt.setAttribute("opacity", "0"); el.note.textContent = ""; }
  function resetAll() {
    cancelRun(); dnsCache = {};
    document.querySelector('input[name="scenario"][value="dron"]').checked = true;
    document.querySelector('input[name="net"][value="wifi"]').checked = true; netKey = "wifi";
    el.auth.checked = true; el.slow.checked = true; el.mesto.value = "Plzeň";
    ["n-dev", "n-dns", "n-srv"].forEach(function (id) { $("#" + id).classList.remove("err", "good", "on"); });
    applyScenario("dron");
    resetSteps(); emptyWaterfall();
    el.rawRes.textContent = "Zatím nic nepřišlo. Klikni na „Odeslat požadavek“.";
    el.badge.textContent = "čeká na odeslání"; el.badge.className = "chip"; el.explain.hidden = true;
    el.total.textContent = "–"; el.light.textContent = "Odešli požadavek a uvidíš, kam se čas ztrácí.";
  }

  /* ---------- Události ---------- */
  PATHS.dns = $("#p-dns"); PATHS.srv = $("#p-srv");
  document.querySelectorAll('input[name="scenario"]').forEach(function (r) { r.addEventListener("change", function () { cancelRun(); applyScenario(r.value); }); });
  document.querySelectorAll('input[name="net"]').forEach(function (r) { r.addEventListener("change", function () { netKey = r.value; }); });
  el.payload.addEventListener("input", renderPreview);
  el.mesto.addEventListener("input", renderPreview);
  el.auth.addEventListener("change", renderPreview);
  el.send.addEventListener("click", send);
  el.payload.addEventListener("keydown", function (e) { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); send(); } });
  $("#btn-reset").addEventListener("click", resetAll);
  $("#copy-req").addEventListener("click", function () { G.copyText(el.rawReq.textContent); });

  resetAll();
})();
