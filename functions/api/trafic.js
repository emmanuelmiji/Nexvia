// Nexvia – signalements de trafic anonymes (façon Waze).
// Aucune donnée personnelle : pas de compte, pas de nom. On garde seulement une empreinte courte, non réversible et renouvelée chaque jour,
// pour empêcher qu'un même appareil envoie des dizaines de faux signalements.
const TYPES = ["bouchon", "accident", "bloque"];
const DUREE = 60 * 60 * 2; // un signalement reste visible 2 h
const MAX_PAR_10_MIN = 6;
const rep = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function empreinte(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "0";
  const jour = new Date().toISOString().slice(0, 10);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nexvia-trafic|" + ip + "|" + jour));
  return Array.from(new Uint8Array(buf)).slice(0, 6).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
}

export async function onRequestPost({ request, env }) {
  if (!env.DEMANDES) return rep({ ok: false, erreur: "indisponible" }, 503);
  const origine = request.headers.get("Origin");
  if (origine && origine !== new URL(request.url).origin) return rep({ ok: false }, 403);
  let c; try { c = await request.json(); } catch (e) { return rep({ ok: false }, 400); }
  const lat = Number(c && c.lat), lng = Number(c && c.lng), type = c && c.type;
  // Zone acceptée : Kinshasa et alentours.
  if (!isFinite(lat) || !isFinite(lng) || lat < -5.0 || lat > -3.9 || lng < 14.8 || lng > 16.3 || TYPES.indexOf(type) < 0) return rep({ ok: false, erreur: "signalement invalide" }, 400);
  try {
    const fp = await empreinte(request);
    const kl = "tl:" + fp;
    const n = parseInt((await env.DEMANDES.get(kl)) || "0", 10);
    if (n >= MAX_PAR_10_MIN) return rep({ ok: false, erreur: "Trop de signalements, réessaie plus tard." }, 429);
    await env.DEMANDES.put(kl, String(n + 1), { expirationTtl: 600 });
    // Une case d'environ 550 m. Un même appareil ne compte qu'une fois par case et par type.
    const case_ = Math.round(lat * 200) + "_" + Math.round(lng * 200);
    const cle = "trafic:" + case_ + ":" + type + ":" + fp;
    await env.DEMANDES.put(cle, "1", { expirationTtl: DUREE, metadata: { lat: Math.round(lat * 100000) / 100000, lng: Math.round(lng * 100000) / 100000, type: type, t: Date.now() } });
  } catch (e) { return rep({ ok: false, erreur: "indisponible" }, 503); }
  return rep({ ok: true });
}

export async function onRequestGet({ env }) {
  if (!env.DEMANDES) return rep({ ok: true, items: [] });
  try {
    const l = await env.DEMANDES.list({ prefix: "trafic:", limit: 1000 });
    const groupes = {};
    (l.keys || []).forEach(function (k) {
      const m = k.metadata; if (!m || TYPES.indexOf(m.type) < 0) return;
      const parts = k.name.split(":");
      const g = parts[1] + ":" + parts[2];
      const x = groupes[g] || (groupes[g] = { lat: 0, lng: 0, type: m.type, n: 0, t: 0 });
      x.n++; x.lat += m.lat; x.lng += m.lng; x.t = Math.max(x.t, m.t || 0);
    });
    const items = Object.keys(groupes).map(function (g) {
      const x = groupes[g];
      return { lat: x.lat / x.n, lng: x.lng / x.n, type: x.type, n: x.n, t: x.t };
    });
    return rep({ ok: true, items: items });
  } catch (e) { return rep({ ok: true, items: [] }); }
}

export const onRequest = () => rep({ ok: false }, 405);
