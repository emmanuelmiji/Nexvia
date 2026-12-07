// Connexion avec Google ou Apple : vérification des jetons d'identité (RS256) avec les clés publiques du fournisseur.
const FOURNISSEURS = {
  google: { cles: "https://www.googleapis.com/oauth2/v3/certs", iss: ["https://accounts.google.com", "accounts.google.com"], env: "GOOGLE_CLIENT_IDS" },
  apple: { cles: "https://appleid.apple.com/auth/keys", iss: ["https://appleid.apple.com"], env: "APPLE_CLIENT_IDS" },
};
const ids = (env, f) => String(env[FOURNISSEURS[f].env] || "").split(",").map(s => s.trim()).filter(Boolean);
export const configSociale = env => ({ google: ids(env, "google")[0] || null, apple: ids(env, "apple")[0] || null });

const deB64u = s => { s = s.replace(/-/g, "+").replace(/_/g, "/"); s += "=".repeat((4 - s.length % 4) % 4); const b = atob(s); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const jsonDe = s => JSON.parse(new TextDecoder().decode(deB64u(s)));
const cache = {};
async function cles(f) {
  const c = cache[f]; if (c && c.fin > Date.now()) return c.jwks;
  const r = await fetch(FOURNISSEURS[f].cles); if (!r.ok) throw new Error("cles");
  const jwks = (await r.json()).keys || []; cache[f] = { jwks, fin: Date.now() + 3600e3 }; return jwks;
}
// Renvoie { email, nom } ou lève une erreur de texte lisible.
export async function verifierJeton(env, f, jeton) {
  if (!FOURNISSEURS[f]) throw new Error("Fournisseur inconnu.");
  const autorises = ids(env, f); if (!autorises.length) throw new Error("Cette connexion n'est pas encore activée.");
  const parts = String(jeton || "").split("."); if (parts.length !== 3) throw new Error("Jeton invalide.");
  let ent, charge;
  try { ent = jsonDe(parts[0]); charge = jsonDe(parts[1]); } catch (e) { throw new Error("Jeton invalide."); }
  if (ent.alg !== "RS256") throw new Error("Jeton invalide.");
  let jwk = (await cles(f)).find(k => k.kid === ent.kid);
  if (!jwk) { delete cache[f]; jwk = (await cles(f)).find(k => k.kid === ent.kid); }
  if (!jwk) throw new Error("Jeton invalide.");
  const cle = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cle, deB64u(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!ok) throw new Error("Jeton invalide.");
  const now = Date.now() / 1000;
  if (!FOURNISSEURS[f].iss.includes(charge.iss) || !autorises.includes(charge.aud) || !(charge.exp > now) || !charge.email) throw new Error("Jeton invalide ou expiré.");
  if (!(charge.email_verified === true || charge.email_verified === "true")) throw new Error("Adresse e-mail non vérifiée chez le fournisseur.");
  return { email: String(charge.email).trim().toLowerCase(), nom: String(charge.name || "").trim() };
}
