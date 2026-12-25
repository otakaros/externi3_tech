/* Spouští se synchronně v <head>: nastaví téma ještě před vykreslením (žádné probliknutí)
   a označí dokument třídou .js, aby se animace „reveal“ aplikovaly jen tam, kde běží JavaScript. */
(function () {
  var root = document.documentElement;
  root.classList.add("js");
  var theme = "dark"; // dark-mode-first
  try {
    var saved = localStorage.getItem("geodrona-theme");
    if (saved === "light" || saved === "dark") theme = saved;
  } catch (e) { /* soukromé okno / blokované úložiště – použije se výchozí tmavé téma */ }
  root.setAttribute("data-theme", theme);
})();
