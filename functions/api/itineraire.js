// Nexvia – relais d'itinéraire (OpenRouteService / HeiGIT).
// La clé reste secrète côté serveur (variable ORS_KEY de Cloudflare) : elle n'est jamais envoyée au navigateur.
// Renvoie jusqu'à 3 trajets, au même format que la page d'itinéraire, et sait éviter des zones de trafic signalé.
const rep = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const PROFILS = { car: "driving-car", foot: "foot-walking" };
const MAN = { 0: ["turn", "left"], 1: ["turn", "right"], 2: ["turn", "sharp left"], 3: ["turn", "sharp right"], 4: ["turn", "slight left"], 5: ["turn", "slight right"], 6: ["continue", "straight"], 7: ["roundabout", "right"], 8: ["roundabout", "right"], 9: ["turn", "uturn"], 10: ["arrive", "straight"], 11: ["depart", "straight"], 12: ["fork", "slight left"], 13: ["fork", "slight right"] };
const dansZone = (p) => Array.isArray(p) && p.length === 2 && isFinite(p[0]) && isFinite(p[1]) && p[0] > -5.0 && p[0] < -3.9 && p[1] > 14.8 && p[1] < 16.3;

async function empreinte(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "0";
  const jour = new Date().toISOString().slice(0, 10);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nexvia-itin|" + ip + "|" + jour));
  return Array.from(new Uint8Array(buf)).slice(0, 6).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
}
async function ors(env, profil, corps) {
  const r = await fetch("https://api.heigit.org/openrouteservice/v2/directions/" + profil + "/geojson", {
    method: "POST",
    headers: { "Authorization": env.ORS_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(corps)
  });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { ok: r.ok && j && Array.isArray(j.features) && j.features.length > 0, j: j };
}
function convertir(j) {
  return (j.features || []).map(function (f) {
    const co = f.geometry.coordinates.map(function (c) { return [c[0], c[1]]; });
    const s = (f.properties && f.properties.summary) || {};
    const steps = [];
    ((f.properties && f.properties.segments) || []).forEach(function (seg) {
      (seg.steps || []).forEach(function (st) {
        const m = MAN[st.type] || ["continue", "straight"];
        const loc = co[(st.way_points && st.way_points[0]) || 0] || co[0];
        steps.push({ name: st.name && st.name !== "-" ? st.name : "", distance: st.distance || 0, maneuver: { type: m[0], modifier: m[1], location: [loc[0], loc[1]] } });
      });
    });
    return { duration: s.duration, distance: s.distance, geometry: { type: "LineString", coordinates: co }, legs: [{ steps: steps }] };
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.ORS_KEY) return rep({ ok: false, erreur: "non configuré" }, 503);
  const origine = request.headers.get("Origin");
  if (origine && origine !== new URL(request.url).origin) return rep({ ok: false }, 403);
  let c; try { c = await request.json(); } catch (e) { return rep({ ok: false }, 400); }
  const depart = c && c.start, arrivee = c && c.dest, profil = PROFILS[c && c.mode];
  if (!dansZone(depart) || !dansZone(arrivee) || !profil) return rep({ ok: false, erreur: "invalide" }, 400);
  const eviter = (Array.isArray(c.avoid) ? c.avoid : []).filter(dansZone).slice(0, 8);
  // Limite par appareil, pour protéger le quota du service (2000 trajets par jour).
  try {
    if (env.DEMANDES) {
      const kl = "il:" + (await empreinte(request));
      const n = parseInt((await env.DEMANDES.get(kl)) || "0", 10);
      if (n >= 40) return rep({ ok: false, erreur: "limite" }, 429);
      await env.DEMANDES.put(kl, String(n + 1), { expirationTtl: 600 });
    }
  } catch (e) {}
  const base = { coordinates: [[depart[1], depart[0]], [arrivee[1], arrivee[0]]], instructions: true, language: "fr", geometry: true };
  const alt = { alternative_routes: { target_count: 3, weight_factor: 1.6, share_factor: 0.6 } };
  const d = 0.0007; // environ 75 m autour de chaque signalement
  const poly = eviter.length ? { avoid_polygons: { type: "MultiPolygon", coordinates: eviter.map(function (p) { const la = p[0], lo = p[1]; return [[[lo - d, la - d], [lo + d, la - d], [lo + d, la + d], [lo - d, la + d], [lo - d, la - d]]]; }) } } : null;
  const essais = [];
  if (poly) { essais.push(Object.assign({}, base, alt, { options: poly })); essais.push(Object.assign({}, base, { options: poly })); }
  else { essais.push(Object.assign({}, base, alt)); essais.push(base); }
  for (let i = 0; i < essais.length; i++) {
    try {
      const r = await ors(env, profil, essais[i]);
      if (r.ok) return rep({ ok: true, routes: convertir(r.j), evite: !!poly });
    } catch (e) {}
  }
  return rep({ ok: false, erreur: "indisponible" }, 502);
}

export const onRequest = () => rep({ ok: false }, 405);
