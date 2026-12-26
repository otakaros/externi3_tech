/* ==========================================================================
   Rezervační konfigurátor + formulář (Formspree + hCaptcha)
   --------------------------------------------------------------------------
   • Dynamické shrnutí (formát, skupina, téma, počet žáků, termín, délka)
   • České validační hlášky, kontrola hCaptcha ještě před odesláním
   • Odeslání přes fetch (bez přesměrování); bez JavaScriptu funguje běžný POST
   • hCaptcha skript se načte až u formuláře (soukromí + rychlost)

   KDE DOPLNIT ÚDAJE:
     - Formspree ID  → index.html, <form id="booking-form" action="https://formspree.io/f/YOUR_FORMSPREE_ID">
     - hCaptcha klíč → index.html, <div class="h-captcha" data-sitekey="YOUR_HCAPTCHA_SITE_KEY">
   ========================================================================== */
(async function () {
  "use strict";
  var form = document.getElementById("booking-form");
  if (!form) return;

  var siteConfig = {};
  try { var configResponse = await fetch('/site-config.json'); if (configResponse.ok) siteConfig = await configResponse.json(); } catch (e) {}
  form.action = 'https://formspree.io/f/' + (siteConfig.technologyFormspreeId || 'YOUR_FORMSPREE_ID');
  var configuredWidget = form.querySelector('.h-captcha');
  if (configuredWidget) configuredWidget.setAttribute('data-sitekey', siteConfig.technologyHcaptchaSiteKey || 'YOUR_HCAPTCHA_SITE_KEY');

  /* ---------- Konfigurace (upravte podle skutečné nabídky) ---------- */
  var CONFIG = {
    FORMSPREE_PLACEHOLDER: "YOUR_FORMSPREE_ID",
    HCAPTCHA_PLACEHOLDER: "YOUR_HCAPTCHA_SITE_KEY",
    HCAPTCHA_SRC: "https://js.hcaptcha.com/1/api.js?hl=cs",
    // Orientační délka bloku v minutách podle formátu a cílové skupiny
    DURATION: {
      skupinovy: { zs1: 90, zs2: 90, ss: 135 },
      individualni: { zs1: 45, zs2: 60, ss: 60 }
    },
    MIX_EXTRA: 45 // kombinovaný blok = delší program
  };
  var TOPIC_SHORT = { api: "Jak mluví zařízení", senzory: "Senzory a svět", sifry: "Šifry a binárka", logika: "Logika a automatizace", mix: "Kombinovaný blok" };
  var FORMAT_SHORT = { skupinovy: "Skupinový workshop", individualni: "Individuální mentoring" };

  var $ = function (s, r) { return (r || form).querySelector(s); };
  var checked = function (name) { return $('input[name="' + name + '"]:checked'); };
  var key = function (name) { var el = checked(name); return el ? el.getAttribute("data-key") : ""; };

  form.noValidate = true; // vlastní české hlášky; bez JS zůstává nativní validace

  /* ---------- Měsíce k výběru ---------- */
  var monthSel = $("#mesic");
  (function fillMonths() {
    var now = new Date();
    for (var i = 1; i <= 10; i++) {
      var d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      var label = d.toLocaleDateString("cs-CZ", { month: "long", year: "numeric" });
      var o = document.createElement("option"); o.value = label; o.textContent = label; monthSel.appendChild(o);
    }
  })();

  /* ---------- Shrnutí ---------- */
  function plural(n) { return n === 1 ? "žák" : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? "žáci" : "žáků"; }
  var durEl = $("#sum-duration"), shownDur = 90, tweenId = 0;
  function tweenDuration(to) {
    cancelAnimationFrame(tweenId);
    if (G().reduceMotion) { shownDur = to; durEl.textContent = to + " min"; return; }
    var from = shownDur, t0 = performance.now();
    (function step(t) {
      var k = Math.min(1, (t - t0) / 380), e = 1 - Math.pow(1 - k, 3);
      shownDur = Math.round(from + (to - from) * e); durEl.textContent = shownDur + " min";
      if (k < 1) tweenId = requestAnimationFrame(step);
    })(t0);
  }
  function G() { return window.Geodrona || { reduceMotion: false }; }

  function update() {
    var f = key("format") || "skupinovy", g = key("skupina") || "zs2", m = key("modul") || "api";
    var isGroup = f === "skupinovy";
    var size = parseInt($("#velikost").value, 10);
    $("#size-out").textContent = size;
    $("#size-field").hidden = !isGroup;

    var skolaInput = $("#skola"), skolaLabel = $("#skola-label");
    skolaInput.required = isGroup;
    skolaLabel.innerHTML = isGroup ? 'Škola <span class="req" aria-hidden="true">*</span>' : 'Škola <span class="muted">(nepovinné)</span>';
    if (!isGroup) setErr(skolaInput, "");

    var dur = CONFIG.DURATION[f][g] + (m === "mix" ? CONFIG.MIX_EXTRA : 0);
    tweenDuration(dur);

    $("#sum-format").textContent = FORMAT_SHORT[f];
    $("#sum-place").textContent = isGroup ? "Ve vaší škole" : "Online (videohovor)";
    $("#sum-target").textContent = checked("skupina").value;
    $("#sum-topic").textContent = TOPIC_SHORT[m];
    $("#sum-size").textContent = isGroup ? size + " " + plural(size) : "1 žák";
    $("#sum-month").textContent = monthSel.value;

    var note = "Údaje jsou orientační. Přesný rozsah a cenu doladíme po odeslání poptávky.";
    if (isGroup && size > 30) note = "U větších skupin workshop rozdělíme do bloků – podrobnosti doladíme v nabídce.";
    if (!isGroup) note = "Jedna lekce. Navazující lekce domluvíme podle zájmu žáka. " + note;
    $("#sum-note").textContent = note;

    // poměry částí programu (jen vizuální ilustrace)
    var parts = m === "mix" ? [15, 50, 25, 10] : [20, 45, 25, 10];
    var bars = form.querySelectorAll("#sum-bar span");
    for (var i = 0; i < bars.length; i++) bars[i].style.flexGrow = parts[i];

    $("#souhrn").value = [
      "Formát: " + checked("format").value, "Skupina: " + checked("skupina").value, "Téma: " + checked("modul").value,
      isGroup ? "Počet žáků: " + size : "Počet žáků: 1", "Preferovaný měsíc: " + monthSel.value, "Orientační délka: " + dur + " min"
    ].join("\n");
  }
  form.addEventListener("change", update);
  form.addEventListener("input", function (e) { if (e.target.id === "velikost") update(); });
  update();

  /* ---------- Předvolby z odkazů (karty formátů, ?modul=… z laboratoří) ---------- */
  function pick(name, k) {
    var el = form.querySelector('input[name="' + name + '"][data-key="' + k + '"]');
    if (el) { el.checked = true; update(); }
  }
  Array.prototype.forEach.call(document.querySelectorAll("[data-preset]"), function (a) {
    a.addEventListener("click", function () { pick("format", a.getAttribute("data-preset")); });
  });
  try {
    var q = new URLSearchParams(location.search);
    if (q.get("modul")) pick("modul", q.get("modul"));
    if (q.get("format")) pick("format", q.get("format"));
    if (q.get("skupina")) pick("skupina", q.get("skupina"));
  } catch (e) { /* starší prohlížeč bez URLSearchParams */ }

  /* ---------- hCaptcha: líné načtení + vývojářské poznámky ---------- */
  var widget = $(".h-captcha");
  var siteKey = widget ? widget.getAttribute("data-sitekey") : "";
  var keyMissing = !siteKey || siteKey.indexOf(CONFIG.HCAPTCHA_PLACEHOLDER) !== -1;
  var captchaErr = $("#e-captcha"), statusEl = $("#form-status");
  var actionMissing = form.getAttribute("action").indexOf(CONFIG.FORMSPREE_PLACEHOLDER) !== -1;

  function devNote(text) {
    var d = document.createElement("div"); d.className = "dev-note"; d.textContent = text; return d;
  }
  if (keyMissing && widget) {
    widget.replaceWith(devNote("Režim vývoje: do atributu data-sitekey vložte svůj hCaptcha Site Key (viz README). Do té doby se ověření nezobrazí."));
  }
  if (actionMissing) {
    $("#submit-btn").insertAdjacentElement("afterend", devNote("Režim vývoje: do atributu action formuláře vložte své Formspree ID (viz README). Do té doby se nic neodesílá."));
  }

  var captchaLoading = false;
  function loadCaptcha() {
    if (captchaLoading || keyMissing) return;
    captchaLoading = true;
    var s = document.createElement("script");
    s.src = CONFIG.HCAPTCHA_SRC; s.async = true; s.defer = true;
    s.onerror = function () { captchaErr.textContent = "Ověření hCaptcha se nepodařilo načíst. Zkontrolujte připojení nebo vypněte blokování obsahu pro tuto stránku."; };
    document.head.appendChild(s);
  }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (en, ob) { if (en[0].isIntersecting) { loadCaptcha(); ob.disconnect(); } }, { rootMargin: "500px 0px" }).observe(form);
  }
  form.addEventListener("focusin", loadCaptcha);
  form.addEventListener("pointerdown", loadCaptcha);

  function captchaToken() {
    var t = "";
    try { if (window.hcaptcha && typeof window.hcaptcha.getResponse === "function") t = window.hcaptcha.getResponse(); } catch (e) { /* widget ještě není vykreslen */ }
    if (!t) { var f = form.querySelector('[name="h-captcha-response"]'); if (f) t = f.value; }
    return t || "";
  }

  /* ---------- Validace s českými hláškami ---------- */
  function errBox(input) { return document.getElementById("e-" + input.id); }
  function setErr(input, msg) {
    var box = errBox(input);
    if (box) box.textContent = msg;
    if (msg) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
  }
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function validate() {
    var bad = [];
    var jmeno = $("#jmeno"), email = $("#email"), skola = $("#skola"), gdpr = $("#gdpr");
    if (jmeno.value.trim().length < 2) { setErr(jmeno, "Napište prosím své jméno a příjmení."); bad.push(jmeno); } else setErr(jmeno, "");
    if (!email.value.trim()) { setErr(email, "Doplňte prosím e-mail, na který se můžeme ozvat."); bad.push(email); }
    else if (!EMAIL.test(email.value.trim())) { setErr(email, "Tenhle e-mail vypadá neúplně. Zkontrolujte ho prosím (např. jmeno@skola.cz)."); bad.push(email); }
    else setErr(email, "");
    if (skola.required && skola.value.trim().length < 2) { setErr(skola, "Napište prosím název školy."); bad.push(skola); } else setErr(skola, "");
    if (!gdpr.checked) { setErr(gdpr, "Pro odeslání je potřeba souhlas se zpracováním osobních údajů."); bad.push(gdpr); } else setErr(gdpr, "");
    if (bad.length) bad[0].focus();
    return bad.length === 0;
  }
  ["jmeno", "email", "skola"].forEach(function (id) { $("#" + id).addEventListener("input", function (e) { if (e.target.getAttribute("aria-invalid")) setErr(e.target, ""); }); });
  $("#gdpr").addEventListener("change", function (e) { if (e.target.checked) setErr(e.target, ""); });

  function status(kind, text) {
    statusEl.innerHTML = "";
    if (!text) return;
    var n = document.createElement("div"); n.className = "note " + kind; n.textContent = text; statusEl.appendChild(n);
  }

  /* ---------- Odeslání ---------- */
  var submitBtn = $("#submit-btn");
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    status("", ""); captchaErr.textContent = "";

    if (!validate()) return;
    if (actionMissing || keyMissing) { status("err", "Formulář ještě není připravený. Doplňte Formspree ID a hCaptcha Site Key do /site-config.json."); return; }

    if (!keyMissing && !captchaToken()) {
      captchaErr.textContent = "Potvrďte prosím, že nejste robot – zaškrtněte políčko hCaptcha.";
      var w = $(".h-captcha"); if (w && w.scrollIntoView) w.scrollIntoView({ block: "center", behavior: G().reduceMotion ? "auto" : "smooth" });
      return;
    }

    update(); // aktualizuje skryté pole se souhrnem
    submitBtn.disabled = true; submitBtn.querySelector("span").textContent = "Odesílám…";

    fetch(form.action, { method: "POST", body: new FormData(form), headers: { Accept: "application/json" } })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (data) { return { ok: r.ok, data: data }; }); })
      .then(function (res) {
        if (res.ok) { showSuccess(); return; }
        var msg = "Odeslání se nepovedlo. Zkuste to prosím za chvíli znovu.";
        if (res.data && res.data.errors && res.data.errors.length) msg += " (" + res.data.errors.map(function (x) { return x.message; }).join("; ") + ")";
        status("err", msg);
        resetCaptcha();
      })
      .catch(function () {
        status("err", "Nepodařilo se spojit se serverem. Zkontrolujte připojení a zkuste to prosím znovu.");
      })
      .then(function () { submitBtn.disabled = false; submitBtn.querySelector("span").textContent = "Odeslat poptávku"; });
  });

  function resetCaptcha() { try { if (window.hcaptcha) window.hcaptcha.reset(); } catch (e) { /* nic */ } }

  function showSuccess() {
    var grid = form.querySelector(".booking-grid");
    grid.hidden = true;
    var card = document.createElement("div");
    card.className = "card success-card"; card.setAttribute("role", "status"); card.tabIndex = -1;
    card.innerHTML = '<div class="tick"><svg class="i" aria-hidden="true"><use href="/assets/img/icons.svg#check"/></svg></div>' +
      "<h3>Děkujeme, poptávka je odeslaná!</h3>" +
      "<p>Ozveme se vám na uvedený e-mail. Mezitím si můžete vyzkoušet, co se žáci budou učit.</p>" +
      '<div class="btn-row" style="justify-content:center"><a class="btn btn-primary" href="/lab/">Otevřít laboratoře</a><button class="btn" type="button" data-again>Poslat další poptávku</button></div>';
    form.appendChild(card);
    card.focus();
    card.querySelector("[data-again]").addEventListener("click", function () {
      card.remove(); grid.hidden = false; form.reset(); resetCaptcha(); update(); status("", "");
    });
  }
})();
