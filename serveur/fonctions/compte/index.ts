// Gonyali by Serhat : les comptes de l'espace d'équipe (fonction Supabase Edge, Deno).
// Créer l'espace d'une équipe, le rejoindre avec un code d'invitation, remettre un mot de passe provisoire à un membre
// (administrateur seulement), et lire un agenda Outlook publié (lien ICS) pour un membre connecté.
// Aucun e-mail n'est envoyé : chaque personne choisit son mot de passe dans l'application.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const URL_PROJET = Deno.env.get("SUPABASE_URL") ?? "";
const CLE_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
function clePublique(): string {
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (anon) return anon;
  try {
    const cles = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    return cles.default ?? Object.values(cles)[0] ?? "";
  } catch {
    return "";
  }
}
const CLE_PUBLIQUE = clePublique();
const admin = createClient(URL_PROJET, CLE_SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

const ENTETES = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
// Les agendas publiés acceptés : Outlook (Microsoft 365 et Outlook.com), Google Agenda, iCloud.
const HOTES_ICS = [/^outlook\.office365\.com$/i, /^outlook\.office\.com$/i, /^outlook\.live\.com$/i, /^calendar\.google\.com$/i, /^([a-z0-9-]+\.)*icloud\.com$/i];

type Corps = Record<string, unknown>;
const repondre = (statut: number, corps: Corps) => new Response(JSON.stringify(corps), { status: statut, headers: ENTETES });
const echec = (statut: number, erreur: string) => repondre(statut, { erreur });
const texte = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const emailValide = (e: string) => e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

function motDePasseProvisoire(): string {
  const octets = crypto.getRandomValues(new Uint8Array(12));
  let s = "";
  octets.forEach((o) => { s += ALPHABET[o % 32]; });
  return s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8, 12);
}

async function limiteAtteinte(origine: string, action: string, max: number, minutes: number): Promise<boolean> {
  const { data, error } = await admin.rpc("limite_atteinte", { p_origine: origine, p_action: action, p_max: max, p_minutes: minutes });
  if (error) throw error;
  return data === true;
}
async function noterTentative(origine: string, action: string, reussie: boolean) {
  const { error } = await admin.rpc("noter_tentative", { p_origine: origine, p_action: action, p_reussie: reussie });
  if (error) console.error("tentative", error.message);
}

// Le compte d'une adresse e-mail : créé s'il n'existe pas, sinon vérifié par son mot de passe.
async function compteDe(email: string, motDePasse: string, nom: string): Promise<{ id: string } | { statut: number; erreur: string }> {
  const { data, error } = await admin.auth.admin.createUser({ email, password: motDePasse, email_confirm: true, user_metadata: { nom } });
  if (!error && data.user) return { id: data.user.id };
  const code = (error as { code?: string } | null)?.code ?? "";
  const message = error?.message ?? "";
  if (code === "weak_password" || (/password/i.test(message) && !/registered|exists/i.test(message))) {
    return { statut: 400, erreur: "Ce mot de passe est trop faible. Choisissez-en un plus long, avec des lettres et des chiffres." };
  }
  if (code !== "email_exists" && !/already|registered|exists/i.test(message)) throw error;
  const r = await fetch(URL_PROJET + "/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: CLE_PUBLIQUE, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: motDePasse }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j?.user?.id) return { statut: 401, erreur: "Un compte existe déjà avec cet e-mail, et ce mot de passe ne lui correspond pas." };
  return { id: j.user.id as string };
}

function identite(c: Corps) {
  return {
    nom: texte(c.nom, 60),
    email: texte(c.email, 200).toLowerCase(),
    motDePasse: typeof c.motDePasse === "string" ? c.motDePasse : "",
  };
}
function verifierIdentite(x: { nom: string; email: string; motDePasse: string }): string | null {
  if (!x.nom) return "Indiquez votre prénom.";
  if (!emailValide(x.email)) return "Cette adresse e-mail n'est pas valide.";
  if (x.motDePasse.length < 8) return "Le mot de passe doit faire au moins 8 caractères.";
  if (x.motDePasse.length > 72) return "Le mot de passe doit faire au plus 72 caractères.";
  return null;
}

async function creer(c: Corps, origine: string) {
  const nomEspace = texte(c.nomEspace, 80), x = identite(c);
  if (!nomEspace) return echec(400, "Donnez un nom à l'espace de l'équipe.");
  const faute = verifierIdentite(x);
  if (faute) return echec(400, faute);
  if (await limiteAtteinte(origine, "creer", 5, 60)) return echec(429, "Trop de créations d'espace depuis ce réseau. Réessayez dans une heure.");
  await noterTentative(origine, "creer", true);
  const compte = await compteDe(x.email, x.motDePasse, x.nom);
  if ("erreur" in compte) return echec(compte.statut, compte.erreur);
  const { data, error } = await admin.rpc("creer_espace_pour", { p_utilisateur: compte.id, p_nom_espace: nomEspace, p_nom: x.nom, p_email: x.email });
  if (error) {
    if (error.code === "P0001") return echec(429, error.message);
    throw error;
  }
  return repondre(200, { ok: true, espace: data });
}

async function rejoindre(c: Corps, origine: string) {
  const code = texte(c.code, 40).toUpperCase().replace(/[^A-Z0-9]/g, ""), x = identite(c);
  if (code.length !== 12) return echec(400, "Le code d'invitation compte 12 caractères.");
  const faute = verifierIdentite(x);
  if (faute) return echec(400, faute);
  if (await limiteAtteinte(origine, "rejoindre-echec", 10, 15)) return echec(429, "Trop d'essais depuis ce réseau. Réessayez dans un quart d'heure.");
  const { data: espace, error } = await admin.rpc("espace_par_code", { p_code: code });
  if (error) throw error;
  if (!espace) {
    await noterTentative(origine, "rejoindre-echec", false);
    return echec(404, "Ce code ne correspond à aucun espace. Vérifiez-le auprès de la personne qui vous a invité.");
  }
  const compte = await compteDe(x.email, x.motDePasse, x.nom);
  if ("erreur" in compte) {
    await noterTentative(origine, "rejoindre-echec", false);
    return echec(compte.statut, compte.erreur);
  }
  const { data, error: e2 } = await admin.rpc("rejoindre_espace_pour", { p_utilisateur: compte.id, p_espace: espace.id, p_nom: x.nom, p_email: x.email });
  if (e2) {
    if (e2.code === "P0001") return echec(409, e2.message);
    throw e2;
  }
  return repondre(200, { ok: true, espace: data });
}

async function utilisateurDe(req: Request) {
  const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton || jeton === CLE_PUBLIQUE || !jeton.includes(".")) return null;
  const { data, error } = await admin.auth.getUser(jeton);
  if (error || !data.user) return null;
  return data.user;
}

async function reinitialiser(c: Corps, req: Request) {
  const u = await utilisateurDe(req);
  if (!u) return echec(401, "Connectez-vous d'abord.");
  const espace = texte(c.espace, 40), cible = texte(c.utilisateur, 40);
  const { data: estAdmin } = await admin.rpc("est_admin", { p_espace: espace, p_utilisateur: u.id });
  if (estAdmin !== true) return echec(403, "Seul un administrateur de l'espace peut remettre un mot de passe.");
  if (cible === u.id) return echec(400, "Pour votre propre mot de passe, utilisez « Changer mon mot de passe ».");
  const { data: membre } = await admin.rpc("membre_de", { p_espace: espace, p_utilisateur: cible });
  if (membre !== true) return echec(404, "Cette personne ne fait pas partie de l'espace.");
  const { data: permis } = await admin.rpc("peut_reinitialiser", { p_admin: u.id, p_cible: cible });
  if (permis !== true) return echec(403, "Cette personne fait aussi partie d'un espace que vous n'administrez pas : elle seule peut changer son mot de passe.");
  const motDePasse = motDePasseProvisoire();
  const { error } = await admin.auth.admin.updateUserById(cible, { password: motDePasse });
  if (error) throw error;
  return repondre(200, { ok: true, motDePasse });
}

async function lireIcs(c: Corps, req: Request) {
  const u = await utilisateurDe(req);
  if (!u) return echec(401, "Connectez-vous à l'espace de l'équipe pour lire un agenda publié.");
  const { data: membre } = await admin.rpc("est_membre_quelque_part", { p_utilisateur: u.id });
  if (membre !== true) return echec(403, "Rejoignez d'abord l'espace de votre équipe.");
  const adresse = texte(c.url, 2000).replace(/^webcals?:\/\//i, "https://");
  let url: URL;
  try { url = new URL(adresse); } catch { return echec(400, "Ce lien n'est pas une adresse web valide."); }
  if (url.protocol !== "https:" || !HOTES_ICS.some((r) => r.test(url.hostname))) {
    return echec(400, "Seuls les agendas publiés par Outlook, Google Agenda ou iCloud sont acceptés.");
  }
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), 15000);
  let r: Response;
  try {
    r = await fetch(url, { signal: ctrl.signal, redirect: "follow", headers: { Accept: "text/calendar, text/plain, */*" } });
  } catch {
    return echec(502, "L'agenda ne répond pas. Vérifiez le lien.");
  } finally {
    clearTimeout(minuterie);
  }
  if (!HOTES_ICS.some((x) => x.test(new URL(r.url || url.href).hostname))) return echec(400, "Le lien renvoie vers un site qui n'est pas un agenda accepté.");
  if (!r.ok) return echec(502, "L'agenda a répondu par une erreur (" + r.status + "). Le lien a peut-être expiré, ou l'agenda n'est plus publié.");
  const corps = await r.text();
  if (corps.length > 6_000_000) return echec(413, "Cet agenda est trop volumineux.");
  if (!/BEGIN:VCALENDAR/i.test(corps)) return echec(422, "Ce lien ne renvoie pas un agenda au format ICS.");
  return repondre(200, { ok: true, texte: corps });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: ENTETES });
  if (req.method !== "POST") return echec(405, "Méthode non prise en charge.");
  let corps: Corps;
  try {
    corps = await req.json();
  } catch {
    return echec(400, "Requête illisible.");
  }
  const origine = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "inconnue";
  try {
    switch (corps.action) {
      case "sante": return repondre(200, { ok: true });
      case "creer": return await creer(corps, origine);
      case "rejoindre": return await rejoindre(corps, origine);
      case "reinitialiser": return await reinitialiser(corps, req);
      case "ics": return await lireIcs(corps, req);
      default: return echec(400, "Action inconnue.");
    }
  } catch (e) {
    console.error("compte", corps.action, e instanceof Error ? e.message : e);
    return echec(500, "Le serveur a rencontré un problème. Réessayez dans un instant.");
  }
});
