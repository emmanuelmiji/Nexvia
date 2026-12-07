/* Suivi Nexvia : envoie les plantages et quelques événements (ouverture, lenteur, actions clés). Aucune donnée personnelle. */
(function () {
  if (window.nxEvt) return;
  var sid; try { sid = sessionStorage.getItem("nxs"); if (!sid) { sid = Math.random().toString(36).slice(2, 12); sessionStorage.setItem("nxs", sid); } } catch (e) { sid = Math.random().toString(36).slice(2, 12); }
  var page = location.pathname.replace(/\/$/, "") || "/", vus = {}, n = 0;
  function envoyer(t, nom, info) {
    if (++n > 30) return;
    try { fetch("/api/suivi", { method: "POST", keepalive: true, headers: { "content-type": "application/json", "x-nx": "1" }, body: JSON.stringify({ t: t, n: nom, p: page, i: info || "", s: sid }) }).catch(function () {}); } catch (e) {}
  }
  window.nxEvt = function (nom, info) { envoyer("evt", nom, info); };
  window.addEventListener("error", function (e) {
    if (!e || !e.message || /^Script error/i.test(e.message)) return;
    var cle = e.message + (e.lineno || ""); if (vus[cle]) return; vus[cle] = 1;
    envoyer("erreur", String(e.message).slice(0, 120), (e.filename || "").split("/").pop() + ":" + (e.lineno || 0) + ":" + (e.colno || 0));
  });
  window.addEventListener("unhandledrejection", function (e) {
    var m = e && e.reason && (e.reason.message || String(e.reason)) || "promesse rejetée"; if (vus[m]) return; vus[m] = 1;
    envoyer("erreur", "Promesse : " + String(m).slice(0, 110), "");
  });
  envoyer("evt", "ouverture", "");
  window.addEventListener("load", function () {
    setTimeout(function () {
      try { var t = performance.getEntriesByType("navigation")[0]; var ms = t ? Math.round(t.loadEventEnd) : 0; if (ms > 5000) envoyer("evt", "chargement_lent", ms + " ms"); } catch (e) {}
    }, 300);
  });
  var debut = Date.now();
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") { var s = Math.round((Date.now() - debut) / 1000); if (s < 8) envoyer("evt", "sortie_rapide", s + " s"); } });
})();
