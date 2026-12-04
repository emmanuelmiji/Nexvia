// Nexvia RDC – réception des événements SasPay (POST /api/saspay-webhook).
// On ne se fie jamais au corps du message : après vérification de la signature, chaque paiement en attente est revérifié chez SasPay.
import * as S from "../_lib/saspay.js";

export async function onRequestPost({ request, env }) {
  const corps = await request.text();
  if (!(await S.signatureValide(corps, request.headers.get("X-Webhook-Signature"), request.headers.get("X-Webhook-Timestamp"), env.SASPAY_WEBHOOK_SECRET)))
    return new Response("signature invalide", { status: 401 });
  if (request.headers.get("X-Webhook-Event") === "transaction.success") {
    try { await S.verifier(env, null); } catch (e) { console.error("saspay-webhook", e && e.stack || e); return new Response("erreur", { status: 500 }); }
  }
  return new Response("ok");
}
