// Nexvia RDC – bibliothèque commune : base D1, comptes, règles d'abonnement, paiements SasPay.
// Aucune donnée secrète ici. Les adresses de l'administrateur viennent de la variable ADMIN_EMAILS (Cloudflare).

export const PLANS = {
  gratuit:  { nom: "Gratuit",  prix: 0,    adresses: 1, photos: 2,  menu: 0,    menu_photos: 0,  horaires: false, badge: false, whatsapp: false, haut: false, stats: false },
  standard: { nom: "Standard", prix: 3.30, adresses: 2, photos: 4,  menu: 2,    menu_photos: 2,  horaires: true,  badge: true,  whatsapp: true,  haut: false, stats: false },
  premium:  { nom: "Premium",  prix: 5.30, adresses: 6, photos: 8,  menu: 9999, menu_photos: 6,  horaires: true,  badge: true,  whatsapp: true,  haut: true,  stats: true },
};
// Totaux approximatifs avec les frais SasPay (environ 4,6 %, ajoutés au client, mobile money RDC).
export const TOTAL_AVEC_FRAIS = { standard: 3.45, premium: 5.55 };
export const WHATSAPP = "243841385686";
export const DUREE_JOURS = 30;
// Mois d'essai gratuit : un seul par compte (et par numéro de téléphone), sur Standard ou Premium.
export const ESSAI_JOURS = 30;
// Communes ouvertes aux commerces (les autres sont affichées « bientôt »).
export const COMMUNES_OUVERTES = ["Gombe", "Ngaliema", "Kintambo", "Limete"];
export const MSG_COMMUNE = "Cette commune n'est pas encore disponible. Pour le moment, les communes ouvertes sont : " + COMMUNES_OUVERTES.slice(0, -1).join(", ") + " et " + COMMUNES_OUVERTES[COMMUNES_OUVERTES.length - 1] + ".";
// Horaires : uniquement le format produit par le sélecteur (« Lun–Sam 08:00–20:00 · Dim fermé » ou « 24h/24 »), jamais du texte libre.
const J = "(?:Lun|Mar|Mer|Jeu|Ven|Sam|Dim)", T = "(?:(?:[01]\\d|2[0-3]):[0-5]\\d|24:00)", SEG = J + "(?:–" + J + ")? (?:" + T + "–" + T + "|fermé)";
const RE_HORAIRES = new RegExp("^(?:24h/24|" + SEG + "(?: · " + SEG + "){0,6})$");
export const horairesValides = h => typeof h === "string" && h.length <= 140 && RE_HORAIRES.test(h);
export const CATEGORIES = ["restaurant", "pharmacie", "banque", "hotel", "bar", "ecole", "distributeur", "station-service", "autre"];

// ---------- réponses ----------
export const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra },
});
export class Erreur extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
export const refuse = (message, status = 400) => { throw new Erreur(message, status); };

export async function lireJson(request, maxCar = 20000) {
  const t = await request.text();
  if (t.length > maxCar) refuse("Données trop volumineuses.", 413);
  try { return JSON.parse(t || "{}"); } catch (e) { return refuse("Données invalides."); }
}
export const texte = (v, max, requis = false, nom = "champ") => {
  const s = (v == null ? "" : String(v)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  if (requis && !s) refuse("Le champ « " + nom + " » est obligatoire.");
  if (s.length > max) refuse("Le champ « " + nom + " » est trop long (" + max + " caractères maximum).");
  return s;
};

// ---------- base de données ----------
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, nom TEXT, tel TEXT, type TEXT NOT NULL DEFAULT 'utilisateur', pass_hash TEXT NOT NULL, pass_salt TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS essais (cle TEXT NOT NULL, ts INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_essais ON essais (cle, ts)`,
  `CREATE TABLE IF NOT EXISTS marques (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id INTEGER NOT NULL UNIQUE, nom TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'en_attente', plan TEXT NOT NULL DEFAULT 'gratuit', plan_fin TEXT, note TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS adresses (id INTEGER PRIMARY KEY AUTOINCREMENT, marque_id INTEGER NOT NULL, nom TEXT NOT NULL, categorie TEXT, commune TEXT, adresse TEXT NOT NULL, tel TEXT NOT NULL, horaires TEXT, description TEXT, menu TEXT, lat REAL, lng REAL, lieu_existant TEXT, statut TEXT NOT NULL DEFAULT 'en_attente', code TEXT NOT NULL, tel_verifie INTEGER NOT NULL DEFAULT 0, menu_mois TEXT, menu_nb INTEGER NOT NULL DEFAULT 0, note TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_adresses_marque ON adresses (marque_id)`,
  `CREATE TABLE IF NOT EXISTS photos (id INTEGER PRIMARY KEY AUTOINCREMENT, adresse_id INTEGER NOT NULL, mime TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_photos_adresse ON photos (adresse_id)`,
  `CREATE TABLE IF NOT EXISTS demandes_paiement (id INTEGER PRIMARY KEY AUTOINCREMENT, marque_id INTEGER NOT NULL, user_id INTEGER NOT NULL, plan TEXT NOT NULL, ref TEXT NOT NULL UNIQUE, statut TEXT NOT NULL DEFAULT 'en_attente', tentatives INTEGER NOT NULL DEFAULT 0, motif TEXT, created_at TEXT NOT NULL, traite_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_demandes_marque ON demandes_paiement (marque_id)`,
  `CREATE TABLE IF NOT EXISTS verifs (id TEXT PRIMARY KEY, email TEXT NOT NULL, but TEXT NOT NULL, code_hash TEXT NOT NULL, donnees TEXT, essais INTEGER NOT NULL DEFAULT 0, envois INTEGER NOT NULL DEFAULT 1, expire INTEGER NOT NULL, envoye INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sanctions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, email TEXT, nom TEXT, action TEXT NOT NULL, motif TEXT, jusqua TEXT, par TEXT, at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS reclamations (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, message TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'en_attente', reponse TEXT, created_at TEXT NOT NULL, traite_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_reclam_user ON reclamations (user_id)`,
  `CREATE TABLE IF NOT EXISTS wa_conversations (id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT NOT NULL UNIQUE, nom TEXT, statut TEXT NOT NULL DEFAULT 'ia', categorie TEXT, resume TEXT, non_lu INTEGER NOT NULL DEFAULT 0, alerte_envoyee INTEGER NOT NULL DEFAULT 0, dernier_msg_at TEXT, dernier_client_at TEXT, created_at TEXT NOT NULL, traite_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS wa_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, conv_id INTEGER NOT NULL, role TEXT NOT NULL, texte TEXT NOT NULL, wamid TEXT UNIQUE, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_wa_messages_conv ON wa_messages (conv_id, id)`,
  `CREATE TABLE IF NOT EXISTS wa_journal (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, genre TEXT NOT NULL, detail TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_wa_conv_statut ON wa_conversations (statut, dernier_msg_at)`,
  `CREATE TABLE IF NOT EXISTS imports (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, lignes INTEGER NOT NULL, activees INTEGER NOT NULL, a_verifier INTEGER NOT NULL, par INTEGER)`,
];
let schemaPret = null;
// Ajouts de colonnes sur une base déjà créée (sans effet si la colonne existe déjà).
// Remise à zéro unique (16 oct. 2026) : on efface l'historique de test (messages WhatsApp, journal des sanctions,
// réclamations closes ou orphelines, codes en attente). Les comptes, commerces, adresses et sessions ne sont pas touchés.
// Un repère est enregistré : le nettoyage ne se rejoue jamais.
export async function remiseAZero(env, nom = "remise_a_zero_2026_10_16") {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS nettoyages (nom TEXT PRIMARY KEY, at TEXT NOT NULL)").run();
  if (await env.DB.prepare("SELECT nom FROM nettoyages WHERE nom = ?").bind(nom).first()) return false;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM wa_messages"), env.DB.prepare("DELETE FROM wa_conversations"), env.DB.prepare("DELETE FROM wa_journal"),
    env.DB.prepare("DELETE FROM sanctions"),
    env.DB.prepare("DELETE FROM reclamations WHERE statut != 'en_attente' OR user_id NOT IN (SELECT id FROM users)"),
    env.DB.prepare("DELETE FROM verifs"), env.DB.prepare("DELETE FROM essais"),
    env.DB.prepare("INSERT INTO nettoyages (nom, at) VALUES (?, ?)").bind(nom, new Date().toISOString()),
  ]);
  return true;
}
// Suppression unique des comptes de test (17 oct. 2026, avant le lancement) : tous les comptes sauf les administrateurs
// (variable ADMIN_EMAILS), avec leurs adresses, photos, demandes de paiement, réclamations et sessions.
// Sans administrateur configuré, on ne fait rien (et rien n'est marqué). Ne se rejoue jamais.
export async function supprimerComptesTest(env, nom = "suppression_comptes_test_2026_10_17") {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS nettoyages (nom TEXT PRIMARY KEY, at TEXT NOT NULL)").run();
  if (await env.DB.prepare("SELECT nom FROM nettoyages WHERE nom = ?").bind(nom).first()) return false;
  const admins = adminsDe(env); if (!admins.length) return false;
  const ph = admins.map(() => "?").join(",");
  const cible = "(SELECT id FROM users WHERE lower(email) NOT IN (" + ph + "))";
  const marq = "(SELECT id FROM marques WHERE owner_id IN " + cible + ")";
  const adr = "(SELECT id FROM adresses WHERE marque_id IN " + marq + ")";
  await env.DB.batch([
    env.DB.prepare("DELETE FROM photos WHERE adresse_id IN " + adr).bind(...admins),
    env.DB.prepare("DELETE FROM adresses WHERE marque_id IN " + marq).bind(...admins),
    env.DB.prepare("DELETE FROM demandes_paiement WHERE marque_id IN " + marq + " OR user_id IN " + cible).bind(...admins, ...admins),
    env.DB.prepare("DELETE FROM marques WHERE owner_id IN " + cible).bind(...admins),
    env.DB.prepare("DELETE FROM reclamations WHERE user_id IN " + cible).bind(...admins),
    env.DB.prepare("DELETE FROM sessions WHERE user_id IN " + cible).bind(...admins),
    env.DB.prepare("DELETE FROM sanctions"),
    env.DB.prepare("DELETE FROM verifs"), env.DB.prepare("DELETE FROM essais"),
    env.DB.prepare("DELETE FROM users WHERE lower(email) NOT IN (" + ph + ")").bind(...admins),
    env.DB.prepare("INSERT INTO nettoyages (nom, at) VALUES (?, ?)").bind(nom, new Date().toISOString()),
  ]);
  return true;
}
const migrer = env => async () => {
  for (const sql of ["ALTER TABLE marques ADD COLUMN plan_souhaite TEXT", "ALTER TABLE photos ADD COLUMN type TEXT NOT NULL DEFAULT 'lieu'", "ALTER TABLE users ADD COLUMN banni INTEGER NOT NULL DEFAULT 0", "ALTER TABLE users ADD COLUMN banni_motif TEXT", "ALTER TABLE users ADD COLUMN banni_at TEXT", "ALTER TABLE users ADD COLUMN banni_jusqua TEXT", "ALTER TABLE users ADD COLUMN identifiant TEXT", "ALTER TABLE marques ADD COLUMN essai_at TEXT", "ALTER TABLE marques ADD COLUMN essai_fin TEXT"]) {
    const m = /ALTER TABLE (\w+) ADD COLUMN (\w+)/i.exec(sql);
    if (m) { try { const cols = (await env.DB.prepare("SELECT name FROM pragma_table_info('" + m[1] + "')").all()).results || []; if (cols.some(c => c.name === m[2])) continue; } catch (e) {} }
    try { await env.DB.prepare(sql).run(); }
    catch (e) { if (!/duplicate column/i.test(String(e && (e.message || e)))) throw e; }
  }
  await env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_identifiant ON users (identifiant)").run();
  for (let tour = 0; tour < 5; tour++) {            // identifiant pour les comptes créés avant cette mise à jour
    const sans = (await env.DB.prepare("SELECT id FROM users WHERE identifiant IS NULL LIMIT 300").all()).results || [];
    if (!sans.length) break;
    await env.DB.batch(sans.map(u => env.DB.prepare("UPDATE users SET identifiant = ? WHERE id = ?").bind(nouvelIdentifiant(), u.id)));
  }
  // Les nettoyages uniques ne doivent jamais empêcher le site de démarrer : en cas d'erreur, on réessaiera au prochain démarrage.
  try { await remiseAZero(env); } catch (e) { console.error("remiseAZero", e && e.message); }
  try { await supprimerComptesTest(env); } catch (e) { console.error("supprimerComptesTest", e && e.message); }
};
// Identifiant public d'un compte (ex. NX-4F7K2M) : sans lettres ambiguës, à donner à l'équipe pour être aidé.
export function nouvelIdentifiant() {
  const al = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; const o = crypto.getRandomValues(new Uint8Array(6));
  return "NX-" + [...o].map(x => al[x % al.length]).join("");
}
export function base(env) {
  if (!env.DB) refuse("La base de données n'est pas encore configurée.", 503);
  if (!schemaPret) schemaPret = env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))).then(migrer(env)).catch(e => { schemaPret = null; throw e; });
  return schemaPret.then(() => env.DB);
}

// ---------- sécurité : mots de passe, sessions ----------
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const sha256hex = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export async function hacherMdp(mdp, sel) {
  const cle = await crypto.subtle.importKey("raw", enc.encode(mdp), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(sel), iterations: 100000 }, cle, 256));
}
export const nouveauSel = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const egal = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
export const mdpValide = async (mdp, user) => egal(await hacherMdp(mdp, user.pass_salt), user.pass_hash);

const COOKIE = "nx_s";
export async function ouvrirSession(env, userId) {
  const db = await base(env);
  const jeton = b64u(crypto.getRandomValues(new Uint8Array(32)));
  const fin = new Date(Date.now() + 30 * 86400000).toISOString();
  await db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await sha256hex(jeton), userId, fin).run();
  return `${COOKIE}=${jeton}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`;
}
export const cookieVide = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
const lireCookie = request => { const m = (request.headers.get("cookie") || "").match(new RegExp("(?:^|; )" + COOKIE + "=([^;]+)")); return m ? m[1] : null; };
export const adminsDe = env => String(env.ADMIN_EMAILS || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
export async function utilisateur(request, env) {
  const jeton = lireCookie(request);
  if (!jeton) return null;
  const db = await base(env);
  const u = await db.prepare("SELECT u.id, u.email, u.nom, u.tel, u.type, u.identifiant FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.banni = 0").bind(await sha256hex(jeton), new Date().toISOString()).first();
  if (!u) return null;
  u.admin = adminsDe(env).includes(String(u.email).toLowerCase());
  return u;
}
export async function finSession(request, env) {
  const jeton = lireCookie(request);
  if (jeton) { const db = await base(env); await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256hex(jeton)).run(); }
}
export async function limiter(env, cle, max, fenetreSec) {
  const db = await base(env), maintenant = Date.now(), depuis = maintenant - fenetreSec * 1000;
  const r = await db.prepare("SELECT COUNT(*) AS n FROM essais WHERE cle = ? AND ts > ?").bind(cle, depuis).first();
  if (r && r.n >= max) return false;
  await db.prepare("INSERT INTO essais (cle, ts) VALUES (?, ?)").bind(cle, maintenant).run();
  if (Math.random() < 0.05) await db.prepare("DELETE FROM essais WHERE ts < ?").bind(maintenant - 86400000).run();
  return true;
}
export const codeVerif = () => "NX-" + String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");

// ---------- règles d'abonnement ----------
export function planEffectif(marque, maintenant = new Date()) {
  if (marque && marque.plan && marque.plan !== "gratuit" && PLANS[marque.plan] && marque.plan_fin && new Date(marque.plan_fin) > maintenant) return marque.plan;
  return "gratuit";
}
// Formule utilisée pour remplir la fiche : uniquement l'abonnement réellement payé (actif). Standard et Premium se paient avant
// de remplir la fiche ; sans abonnement actif, ce sont les limites de la formule Gratuit.
export const attentePaiement = (marque, maintenant = new Date()) =>
  !!marque && (marque.plan_souhaite === "standard" || marque.plan_souhaite === "premium") && planEffectif(marque, maintenant) === "gratuit" && !marque.plan_fin;
// Essai gratuit en cours : formule active dont la fin est exactement celle de l'essai (un paiement ensuite la fait changer).
export const enEssai = (marque, maintenant = new Date()) =>
  !!marque && !!marque.essai_fin && planEffectif(marque, maintenant) !== "gratuit" && marque.plan_fin === marque.essai_fin;
export const joursRestants = (marque, maintenant = new Date()) =>
  marque && marque.plan_fin ? Math.max(0, Math.ceil((new Date(marque.plan_fin) - maintenant) / 86400000)) : 0;
export function planEdition(marque, maintenant = new Date()) { return planEffectif(marque, maintenant); }
export function nouvelleFin(marque, plan, maintenant = new Date()) {
  let base = maintenant;
  if (marque.plan === plan && marque.plan_fin && new Date(marque.plan_fin) > maintenant) base = new Date(marque.plan_fin);
  return new Date(base.getTime() + DUREE_JOURS * 86400000).toISOString();
}

export function messageWhatsApp(texteMsg) { return "https://wa.me/" + WHATSAPP + "?text=" + encodeURIComponent(texteMsg); }
