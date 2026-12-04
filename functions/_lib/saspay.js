// Nexvia RDC – paiement par SasPay (mobile money RDC). Remplace Zola.
// Secrets Cloudflare (ajoutés par le propriétaire, jamais dans le code) : SASPAY_KEY, SASPAY_WEBHOOK_SECRET.
// Variable optionnelle : SASPAY_BASE (sandbox : https://sandbox-api.saspay.me/api/v1).
import * as C from "./core.js";

const base = env => env.SASPAY_BASE || "https://api.saspay.me/api/v1";
export const REF_SAS = /^SAS-[A-Z0-9-]{8,60}$/;

async function appel(env, chemin, opts = {}) {
  if (!env.SASPAY_KEY) C.refuse("Le paiement en ligne n'est pas encore activé. Contactez le service client.", 503);
  let r; try { r = await fetch(base(env) + chemin, { ...opts, headers: { Authorization: "Bearer " + env.SASPAY_KEY, "Content-Type": "application/json" } }); }
  catch (e) { return { ok: false, status: 0, d: { erreur: String(e && e.message || e) } }; }
  const t = await r.text(); let d = {}; try { d = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, d: (d && d.data) || d };
}

// Crée la session de paiement SasPay et la demande correspondante ; renvoie l'adresse de la page de paiement.
export async function creerPaiement(env, user, marque, plan, origin, test) {
  const db = await C.base(env), p = C.PLANS[plan];
  if (!p || !p.prix) C.refuse("Choisissez une formule.");
  if (!(await C.limiter(env, "sas:" + user.id, 20, 86400))) C.refuse("Trop de tentatives aujourd'hui. Contactez le service client.", 429);
  const r = await appel(env, "/checkout-sessions/", { method: "POST", body: JSON.stringify({
    amount: (test && user.admin ? 1 : p.prix).toFixed(2), currency: "USD", country: "CD", description: "Nexvia RDC – " + p.nom + " (30 jours)",
    customer_email: user.email, customer_name: user.nom || "Client Nexvia", return_url: origin + "/commerce/?paiement=retour",
    metadata: { marque_id: marque.id, plan } }) });
  if (!r.ok || !r.d.id || !r.d.checkout_url) { console.error("saspay-create", r.status, JSON.stringify(r.d).slice(0, 300)); C.refuse("Le paiement n'a pas pu démarrer (SasPay " + r.status + " : " + JSON.stringify(r.d).slice(0, 160) + ").", 424); }
  const ref = "SAS-" + String(r.d.id).toUpperCase();
  await db.prepare("INSERT INTO demandes_paiement (marque_id, user_id, plan, ref, created_at) VALUES (?, ?, ?, ?, ?)").bind(marque.id, user.id, plan, ref, new Date().toISOString()).run();
  return r.d.checkout_url;
}

// Revérifie auprès de SasPay les paiements en attente (d'une marque, ou de tous) et active ce qui est payé. Idempotent.
export async function verifier(env, marqueId) {
  const db = await C.base(env);
  const sql = "SELECT d.*, m.plan AS m_plan, m.plan_fin AS m_fin FROM demandes_paiement d JOIN marques m ON m.id = d.marque_id WHERE d.statut = 'en_attente' AND d.ref LIKE 'SAS-%'" + (marqueId ? " AND d.marque_id = ?" : "") + " ORDER BY d.id LIMIT 30";
  const dems = (await (marqueId ? db.prepare(sql).bind(marqueId) : db.prepare(sql)).all()).results || [];
  let activees = 0;
  for (const d of dems) {
    if (!REF_SAS.test(d.ref)) continue;
    const r = await appel(env, "/checkout-sessions/" + d.ref.slice(4).toLowerCase() + "/status/");
    if (r.ok && r.d.status === "PAID" && r.d.transaction_status === "SUCCESS") {
      const now = new Date(), ts = now.toISOString();
      const res = await db.prepare("UPDATE demandes_paiement SET statut = 'active', motif = NULL, traite_at = ? WHERE id = ? AND statut = 'en_attente'").bind(ts, d.id).run();
      if (res.meta && res.meta.changes === 1) {
        const m = (await db.prepare("SELECT plan, plan_fin FROM marques WHERE id = ?").bind(d.marque_id).first()) || { plan: d.m_plan, plan_fin: d.m_fin };
        await db.prepare("UPDATE marques SET plan = ?, plan_fin = ? WHERE id = ?").bind(d.plan, C.nouvelleFin(m, d.plan, now), d.marque_id).run();
        activees++;
      }
    } else if (Date.now() - new Date(d.created_at).getTime() > 3 * 86400000) {
      await db.prepare("UPDATE demandes_paiement SET statut = 'rejetee', motif = 'Paiement non terminé', traite_at = ? WHERE id = ? AND statut = 'en_attente'").bind(new Date().toISOString(), d.id).run();
    }
  }
  return activees;
}

// Signature du webhook : HMAC-SHA256 de « horodatage.corps », âge maximum 5 minutes, comparaison en temps constant.
export async function signatureValide(corps, signature, horodatage, secret) {
  if (!secret || !signature || !horodatage || Math.abs(Date.now() / 1000 - Number(horodatage)) > 300) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(horodatage + "." + corps)));
  const attendu = [...mac].map(x => x.toString(16).padStart(2, "0")).join("");
  if (attendu.length !== signature.length) return false;
  let diff = 0; for (let i = 0; i < attendu.length; i++) diff |= attendu.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
