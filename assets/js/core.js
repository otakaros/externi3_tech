/* ==========================================================================
   Geodrona – sdílené jádro: téma, navigace, reveal, magnetická tlačítka,
   rozbalovací „Jak to funguje v praxi?“, záložky a drobné pomocné funkce.
   Vystavuje globální objekt window.Geodrona pro laboratoře (/lab/*).
   ========================================================================== */
(function () {
  "use strict";

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Téma (tmavé / světlé) ---------- */
  function currentTheme() { return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"; }
  function setTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("geodrona-theme", theme); } catch (e) { /* ignoruj */ }
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#f5f8fd" : "#070b14");
    window.dispatchEvent(new CustomEvent("geodrona:theme", { detail: theme }));
  }
  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function onTheme(fn) { window.addEventListener("geodrona:theme", fn); }

  $$("[data-theme-toggle]").forEach(function (btn) {
    btn.addEventListener("click", function () { setTheme(currentTheme() === "dark" ? "light" : "dark"); });
  });

  /* ---------- Mobilní navigace ---------- */
  var navToggle = $(".nav-toggle");
  var nav = $("#nav");
  if (navToggle && nav) {
    var closeNav = function () { nav.classList.remove("open"); navToggle.setAttribute("aria-expanded", "false"); };
    navToggle.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      navToggle.setAttribute("aria-expanded", String(open));
    });
    nav.addEventListener("click", function (e) { if (e.target.closest("a")) closeNav(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeNav(); });
  }

  /* ---------- Reveal při scrollu ---------- */
  var revealEls = $$("[data-reveal]");
  if (revealEls.length) {
    if ("IntersectionObserver" in window && !reduceMotion) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); } });
      }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
      revealEls.forEach(function (el) { io.observe(el); });
    } else {
      revealEls.forEach(function (el) { el.classList.add("is-in"); });
    }
  }

  /* ---------- Magnetická tlačítka s pružinovou fyzikou ---------- */
  if (!reduceMotion && window.matchMedia("(hover: hover)").matches) {
    $$("[data-magnetic]").forEach(function (el) {
      var x = 0, y = 0, vx = 0, vy = 0, tx = 0, ty = 0, raf = 0;
      var K = 0.14, DAMP = 0.78; // tuhost a tlumení pružiny
      function step() {
        vx = (vx + (tx - x) * K) * DAMP;
        vy = (vy + (ty - y) * K) * DAMP;
        x += vx; y += vy;
        el.style.transform = "translate(" + x.toFixed(2) + "px," + y.toFixed(2) + "px)";
        if (Math.abs(vx) + Math.abs(vy) + Math.abs(tx - x) + Math.abs(ty - y) > 0.05) raf = requestAnimationFrame(step);
        else { raf = 0; el.style.transform = tx || ty ? el.style.transform : ""; }
      }
      function kick() { if (!raf) raf = requestAnimationFrame(step); }
      el.addEventListener("pointermove", function (e) {
        var r = el.getBoundingClientRect();
        tx = (e.clientX - (r.left + r.width / 2)) * 0.28;
        ty = (e.clientY - (r.top + r.height / 2)) * 0.34;
        kick();
      });
      el.addEventListener("pointerleave", function () { tx = 0; ty = 0; kick(); });
    });
  }

  /* ---------- „Jak to funguje v praxi?“ ---------- */
  $$("[data-how]").forEach(function (box, i) {
    var btn = $(".how-toggle", box), body = $(".how-body", box);
    if (!btn || !body) return;
    var id = body.id || "how-" + i + "-" + Math.floor(Math.random() * 1e5);
    body.id = id; btn.setAttribute("aria-controls", id);
    btn.setAttribute("aria-expanded", "false"); body.hidden = true;
    btn.addEventListener("click", function () {
      var open = btn.getAttribute("aria-expanded") !== "true";
      btn.setAttribute("aria-expanded", String(open));
      body.hidden = !open;
    });
  });

  /* ---------- Záložky (role=tablist) ---------- */
  function initTabs(list) {
    var tabs = $$('[role="tab"]', list);
    function select(tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(t.getAttribute("aria-controls"));
        if (panel) panel.hidden = !on;
      });
      if (focus) tab.focus();
      list.dispatchEvent(new CustomEvent("tabchange", { bubbles: true, detail: { id: tab.id, panel: tab.getAttribute("aria-controls") } }));
      window.dispatchEvent(new Event("resize")); // canvasy v skrytých panelech se přepočítají
    }
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { select(t); });
      t.addEventListener("keydown", function (e) {
        var j = -1;
        if (e.key === "ArrowRight") j = (i + 1) % tabs.length;
        else if (e.key === "ArrowLeft") j = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === "Home") j = 0;
        else if (e.key === "End") j = tabs.length - 1;
        if (j >= 0) { e.preventDefault(); select(tabs[j], true); }
      });
    });
    var initial = tabs.filter(function (t) { return t.getAttribute("aria-selected") === "true"; })[0] || tabs[0];
    if (initial) select(initial);
    list._selectTab = function (id) { var t = tabs.filter(function (x) { return x.id === id; })[0]; if (t) select(t); };
  }
  $$('[role="tablist"]').forEach(initTabs);

  /* ---------- Posuvníky: vyplněná dráha (--p) ---------- */
  function paintRange(r) {
    var min = parseFloat(r.min || 0), max = parseFloat(r.max || 100), v = parseFloat(r.value);
    r.style.setProperty("--p", (((v - min) / (max - min)) * 100).toFixed(1) + "%");
  }
  document.addEventListener("input", function (e) { if (e.target && e.target.type === "range") paintRange(e.target); });
  $$('input[type="range"]').forEach(paintRange);

  /* ---------- Pomocné funkce pro laboratoře ---------- */
  function fitCanvas(canvas, maxDpr) {
    var dpr = Math.min(window.devicePixelRatio || 1, maxDpr || 2);
    var r = canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return { w: r.width, h: r.height, dpr: dpr };
  }
  function toast(msg, kind) {
    var host = $("#toasts");
    if (!host) {
      host = document.createElement("div"); host.id = "toasts";
      host.setAttribute("role", "status"); host.setAttribute("aria-live", "polite");
      host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:90;display:grid;gap:8px;max-width:min(92vw,360px)";
      document.body.appendChild(host);
    }
    var t = document.createElement("div");
    var c = kind === "err" ? "var(--rose)" : kind === "ok" ? "var(--lime)" : "var(--accent)";
    t.style.cssText = "background:var(--surface-3);color:var(--text);border:1px solid " + c + ";border-left-width:4px;padding:11px 16px;border-radius:12px;box-shadow:var(--shadow-1);font-size:.93rem";
    t.textContent = msg; host.appendChild(t);
    setTimeout(function () { t.style.transition = "opacity .4s"; t.style.opacity = "0"; setTimeout(function () { t.remove(); }, 450); }, 3200);
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { toast("Zkopírováno do schránky.", "ok"); }, function () { toast("Kopírování se nepodařilo.", "err"); });
    }
    toast("Kopírování není v tomto prohlížeči dostupné.", "err");
    return Promise.resolve();
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function rafLoop(fn) {
    // Smyčka se sama pozastaví, když je karta skrytá.
    var id = 0, last = 0, running = false, warned = false;
    function frame(t) {
      if (!running) return;
      var dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
      id = requestAnimationFrame(frame); // naplánuj další snímek dřív: chyba v jednom snímku smyčku neukončí
      try { fn(dt, t / 1000); } catch (e) { if (!warned) { warned = true; if (window.console) console.error(e); } }
    }
    return {
      start: function () { if (running) return; running = true; last = performance.now(); id = requestAnimationFrame(frame); },
      stop: function () { running = false; cancelAnimationFrame(id); },
      get running() { return running; }
    };
  }

  window.Geodrona = {
    $: $, $$: $$, cssVar: cssVar, onTheme: onTheme, currentTheme: currentTheme, reduceMotion: reduceMotion,
    fitCanvas: fitCanvas, toast: toast, copyText: copyText, esc: esc, clamp: clamp, rafLoop: rafLoop, paintRange: paintRange
  };
})();
