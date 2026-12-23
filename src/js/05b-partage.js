/* L'espace d'équipe : une base commune où chaque membre envoie ses actions et reçoit celles des autres, en direct.
   Appels, statuts, notes, qualifications, coordonnées trouvées, campagnes, rendez-vous et équipe sont partagés
   champ par champ : la modification la plus récente gagne, et deux personnes qui changent deux champs différents
   de la même fiche gardent toutes les deux leur modification. Hors réseau, tout reste sur l'appareil et part au retour.
   Une entreprise en cours d'appel est réservée à son appelant : les autres la voient et passent à la suivante.
   Le domicile exact d'un commercial reste sur l'appareil où il a été saisi : l'équipe n'en voit que la commune. */

const SERVEUR = { url: "https://qgpqykgwaonlstkegmly.supabase.co", cle: "sb_publishable_Ue_MD-gwNueyaila-orG8A_JjsI1Szp" };
const ADRESSE_PUBLIQUE = "https://projetabra.github.io/gonyali/";
const CHAMPS_PROSPECT = ["nom", "enseigne", "siren", "siret", "tel", "mail", "site", "source", "creation", "activite", "naf", "effectif", "dirigeant", "qualite",
  "adresse", "cp", "ville", "insee", "lat", "lon", "geo", "geoEchec", "adresseEchec", "etab", "signes", "tempsRoute", "origines", "telManuel", "mailManuel", "contact", "telFaux", "annuaire"];
const CHAMPS_ETAT = ["statut", "note", "rappel", "rappelHeure", "groupe", "qualif", "responsable", "responsableLe", "responsablePar", "maj"];
const DUREE_VERROU = 180000;   // une entreprise reste réservée trois minutes, prolongées tant que sa fiche d'appel est ouverte

const partage = {
  session: null,       // { access, refresh, expire, uid, email }
  espace: null,        // { id, nom, role, poste, posteDemande, nomMembre, code }
  membres: [],         // [{ id, nom, email, role, poste, poste_demande, vu_le }]
  curseur: null,       // { tx, n } : le dernier objet reçu
  decalage: 0,         // l'avance de l'horloge du serveur sur celle de l'appareil, en millisecondes
  sortants: new Map(), // « type|cle » : { type, cle, donnees, temps, v } en attente d'envoi
  verrous: new Map(),  // id d'entreprise : { par, nom, jusqua }
  agendas: new Map(),  // id du commercial : { lu, par } : la dernière lecture de son agenda Outlook publié, par n'importe quel membre
  org: { regions: [], equipes: [] },  // les régions { id, nom } et les équipes { id, nom, region } de l'espace
  monVerrou: null,
  statut: "",          // « ok », « envoi », « reception », « hors-ligne », « erreur », « session »
  message: "",
  derniere: 0,
  enEnvoi: false, enTirage: false, encore: false, alerteSession: false
};

const copieProfonde = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x)));
function partageActif() { return !!(partage.session && partage.espace) && !etat.exemple; }
function horloge() { return Date.now() + partage.decalage; }
function monId() { return partage.session ? partage.session.uid : ""; }
function monNom() { return partage.espace ? partage.espace.nomMembre || "" : ""; }
function enLigne(m) { return !!(m && m.vu_le && horloge() - Date.parse(m.vu_le) < 80000); }
function initiale(nom) { return (String(nom || "?").trim().charAt(0) || "?").toUpperCase(); }
function ilYa(quand) {
  const s = Math.max(0, Math.round((horloge() - quand) / 1000));
  if (s < 45) return "à l'instant";
  if (s < 3600) return "il y a " + Math.max(1, Math.round(s / 60)) + " min";
  if (s < 86400) return "il y a " + Math.round(s / 3600) + " h";
  const d = new Date(quand);
  return "le " + d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

/* ---------- Les postes ----------
   L'encadrement (direction et managers) lance les campagnes, fixe les objectifs, dessine les territoires et règle les modèles
   d'équipe. Les IC et les téléprospecteurs appellent, prennent les rendez-vous et suivent leurs propres chiffres.
   Le serveur refuse les objets d'encadrement venant d'un autre poste ; l'interface ne les propose pas. */
const POSTES = [
  { code: "directeur_bu", nom: "Directeur BU", famille: "direction", gerant: true },
  { code: "directeur_regional", nom: "Directeur régional", famille: "direction", gerant: true },
  { code: "manager_commercial", nom: "Manager commercial", famille: "terrain", gerant: true },
  { code: "ic_terrain", nom: "IC terrain", famille: "terrain", gerant: false },
  { code: "manager_vad", nom: "Manager VAD", famille: "vad", gerant: true },
  { code: "ic_vad", nom: "IC VAD", famille: "vad", gerant: false },
  { code: "manager_tmk", nom: "Manager TMK", famille: "tmk", gerant: true },
  { code: "teleprospecteur", nom: "Téléprospecteur", famille: "tmk", gerant: false }
];
function posteInfo(code) { return POSTES.find((p) => p.code === code) || null; }
function nomPoste(code) { const p = posteInfo(code); return p ? p.nom : "Poste à préciser"; }
function monPoste() { return partageActif() ? partage.espace.poste || "" : ""; }
function membreDe(idOuNom) {
  if (!idOuNom) return null;
  const n = normaliser(idOuNom);
  return partage.membres.find((m) => m.id === idOuNom) || partage.membres.find((m) => normaliser(m.nom) === n) || null;
}

/* ---------- L'organisation : régions, équipes, et qui gère quoi ----------
   La direction BU (administrateur ou directeur BU) gère tout l'espace ; un directeur régional les équipes de ses régions ;
   un manager son équipe. Les IC et les téléprospecteurs ne gèrent rien. Une même personne peut cumuler des missions :
   un directeur BU qui dirige aussi deux régions et manage deux équipes, un manager qui a deux équipes. Ce qu'elle gère
   est la réunion de ses missions. Le serveur applique les mêmes règles. */
function niveauDe(role, poste) {
  if (role === "admin" || poste === "directeur_bu") return "bu";
  if (poste === "directeur_regional") return "region";
  if (poste === "manager_commercial" || poste === "manager_vad" || poste === "manager_tmk") return "equipe";
  return "";
}
// Le niveau avec les missions : le poste, relevé par les régions dirigées et les équipes managées.
function niveauMissions(role, poste, regions, equipes) {
  const n = niveauDe(role, poste);
  if (n === "bu") return "bu";
  if (n === "region" || (regions && regions.length)) return "region";
  if (n === "equipe" || (equipes && equipes.length)) return "equipe";
  return "";
}
function niveauMembre(m) { return m ? niveauMissions(m.role, m.poste, m.regions, m.equipes_gerees) : ""; }
// Hors espace d'équipe, chacun règle tout sur son appareil.
function monNiveau() { return partageActif() ? niveauMissions(partage.espace.role, partage.espace.poste, partage.espace.regions, partage.espace.equipesGerees) : "bu"; }
function estGerant() { return monNiveau() !== ""; }
function estAdmin() { return partageActif() && partage.espace.role === "admin"; }
function equipeOrg(id) { return id ? partage.org.equipes.find((e) => e.id === id) || null : null; }
function regionOrg(id) { return id ? partage.org.regions.find((r) => r.id === id) || null : null; }
function nomEquipe(id) { const e = equipeOrg(id); return e ? e.nom : id ? "Équipe retirée" : "Toute la BU"; }
function mesRegions() { return partageActif() ? partage.espace.regions || [] : []; }
// Les équipes que je manage : celles qu'on m'a confiées, et la mienne si j'ai un poste de manager.
function mesEquipesManagees() {
  if (!partageActif()) return [];
  const l = (partage.espace.equipesGerees || []).filter((e) => equipeOrg(e));
  if (niveauDe(partage.espace.role, partage.espace.poste) === "equipe" && equipeOrg(partage.espace.equipe) && !l.includes(partage.espace.equipe)) l.push(partage.espace.equipe);
  return l;
}
// Gérer une équipe (null : toute la BU) : la direction BU, qui dirige sa région, qui la manage.
function gereEquipe(id) {
  if (monNiveau() === "bu") return true;
  if (!id) return false;
  const e = equipeOrg(id);
  if (e && e.region && mesRegions().includes(e.region)) return true;
  return mesEquipesManagees().includes(id);
}
// Les missions d'une personne, en mots : « directeur régional de Normandie, manager de Rouen et Courbevoie ».
function missionsTexte(m) {
  if (!m) return "";
  const de = (l) => (/^[aeiouyhàâäéèêëîïôöùûü]/i.test(l[0]) ? "d'" : "de ") + enListe(l);
  const tri = (l) => l.filter(Boolean).sort((a, b) => a.localeCompare(b, "fr"));
  const regions = tri((m.regions || []).map((r) => (regionOrg(r) || {}).nom));
  const equipes = tri((m.equipes_gerees || []).map((e) => (equipeOrg(e) || {}).nom));
  return [regions.length ? "directeur régional " + de(regions) : "", equipes.length ? "manager " + de(equipes) : ""].filter(Boolean).join(", ");
}
// Le poste et les missions d'une personne, sans redite : « Directeur régional de Bretagne », « Directeur BU, manager de Rouen ».
function posteEtMissions(m) {
  const mt = missionsTexte(m);
  if (!m || !m.poste) return mt ? majuscule(mt) : nomPoste("");
  if (m.poste === "directeur_regional" && (m.regions || []).length) return majuscule(mt);
  return [nomPoste(m.poste), mt].filter(Boolean).join(", ");
}
function moiMembre() { return partageActif() ? Object.assign({}, membreDe(monId()) || {}, { regions: partage.espace.regions || [], equipes_gerees: partage.espace.equipesGerees || [] }) : null; }
// Gérer un membre : son poste et son équipe.
function gereMembre(m) {
  if (!m || m.id === monId()) return false;
  const n = monNiveau(), cible = niveauMembre(m);
  if (n === "bu") return true;
  if (n === "region") return cible !== "bu" && cible !== "region" && (!m.equipe || gereEquipe(m.equipe));
  if (n === "equipe") return cible === "" && (!m.equipe || gereEquipe(m.equipe));
  return false;
}
function equipesGerees() { return partage.org.equipes.filter((e) => gereEquipe(e.id)); }
// L'équipe d'un objet d'encadrement (campagne, objectif, territoire, réglage, vue) telle que l'appareil la connaît.
const PORTEES = {
  campagne: (cle) => { const c = campagneDe(cle); return c ? { equipe: c.equipe || "" } : null; }
};
// Ce qui peut partir vers l'espace : le serveur refuse le reste.
function partageAutorise(type, cle) {
  const n = monNiveau();
  if (n === "bu") return true;
  if (type === "liste") return false;
  if (type === "equipe") return n !== "";
  if (type === "vue" && String(cle).indexOf(monId() + ":") === 0) {
    const v = PORTEES.vue ? PORTEES.vue(cle) : null;
    if (!v || (v.portee || "moi") === "moi") return true;
  }
  if (["campagne", "objectif", "territoire", "reglage", "vue"].includes(type)) {
    const x = PORTEES[type] ? PORTEES[type](cle) : null;
    return x ? gereEquipe(x.equipe || null) : n !== "";
  }
  return true;
}
let dernierRefus = 0;
function signalerRefus(n) {
  if (!n || Date.now() - dernierRefus < 60000) return;
  dernierRefus = Date.now();
  toast(n > 1 ? n + " modifications sont réservées à l'encadrement : elles restent sur cet appareil." : "Une modification est réservée à l'encadrement : elle reste sur cet appareil.", "erreur");
}
function reserveEncadrement(quoi) {
  if (estGerant()) return false;
  toast((quoi || "Ce réglage") + " : c'est l'encadrement de l'espace qui s'en charge.", "erreur");
  return true;
}

/* ---------- La mémoire de l'appareil ---------- */
function etatPartageAGarder() {
  return { session: partage.session, espace: partage.espace, curseur: partage.curseur, decalage: partage.decalage, membres: partage.membres, derniere: partage.derniere,
    agendas: Object.fromEntries(partage.agendas), org: partage.org, typesConnus: partage.typesConnus || "" };
}
function sauverPartageMaintenant() { return stock.ecrire("partage", etatPartageAGarder()); }
const sauverPartage = plusTard(sauverPartageMaintenant, 400);
const sauverSortants = plusTard(() => stock.ecrire("partage-sortants", Array.from(partage.sortants.values())), 500);

/* ---------- Ce que l'appareil envoie ---------- */
function domicileApproche(d) {
  if (!d) return null;
  if (d.approche) return d;
  const ville = d.ville || ((/\b\d{5}\s+(.+)$/.exec(d.label || "") || [])[1] || "").trim();
  return { label: ville || "Commune du domicile", ville, lat: Math.round(d.lat * 100) / 100, lon: Math.round(d.lon * 100) / 100, approche: true };
}
function commercialPartage(c) {
  const o = Object.assign({}, c);
  o.domicile = domicileApproche(c.domicile);
  return o;
}
// Les valeurs actuelles d'un objet partagé, telles que l'appareil les connaît.
function valeursLocales(type, cle) {
  switch (type) {
    case "prospect": {
      const p = etat.parId.get(cle);
      if (!p) return null;
      const o = {};
      CHAMPS_PROSPECT.forEach((k) => { o[k] = p[k] === undefined ? null : p[k]; });
      return o;
    }
    case "etat": {
      const e = etat.etats[cle] || {}, o = {};
      CHAMPS_ETAT.forEach((k) => { o[k] = e[k] === undefined || e[k] === "" ? null : e[k]; });
      return o;
    }
    case "campagne": { const c = campagneDe(cle); return c ? Object.assign({}, c) : null; }
    case "rdv": { const r = etat.rdvs.find((x) => x.id === cle); return r ? Object.assign({}, r) : null; }
    case "commercial": { const c = commercialDe(cle); return c ? commercialPartage(c) : null; }
    case "equipe": return cle === "appelants" ? { liste: etat.equipe.appelants.slice() } : null;
    case "journee": { const j = etat.journees[cle] || {}; return { depart: j.depart || null, retour: j.retour || null }; }
    case "import": { const i = etat.imports.find((x) => x.id === cle); return i ? Object.assign({}, i) : null; }
    case "liste": return cle === "prioritaires" || cle === "exclusions" ? { valeur: etat[cle] || null } : null;
    case "vue": { const v = vueDeCle(cle); return v ? copieProfonde(v) : null; }
    case "territoire": return valeursTerritoire(cle);
    case "reglage": return valeursReglage(cle);
    case "objectif": return valeursObjectif(cle);
    case "message": return valeursMessage(cle);
    case "lu": return valeursLus(cle);
    case "verrou": return partage.verrous.get(cle) || null;
    case "agenda": return partage.agendas.get(cle) || null;
    case "membre": return cle === monId() ? { nom: monNom(), le: new Date().toISOString() } : null;
  }
  return null;
}
function entreeSortante(type, cle) {
  const k = type + "|" + cle;
  let s = partage.sortants.get(k);
  if (!s) { s = { type, cle: String(cle), donnees: {}, temps: {}, v: 0 }; partage.sortants.set(k, s); }
  return s;
}
// Noter qu'un objet a changé : ses champs partent au prochain envoi. Sans liste de champs, tout l'objet part.
// « quand » permet de dater autrement (1 : ne remplir que ce que l'espace ne connaît pas encore).
function partageNoter(type, cle, champs, quand) {
  if (!partageActif() || cle === undefined || cle === null || cle === "") return;
  if (!partageAutorise(type, cle)) return;
  const v = valeursLocales(type, String(cle));
  if (!v) return;
  const s = entreeSortante(type, cle), t = quand || horloge();
  const liste = champs || Object.keys(v);
  liste.forEach((c) => {
    const x = v[c] === undefined ? null : v[c];
    if (quand === 1 && type === "prospect" && (x === null || x === "" || x === false)) return;
    s.donnees[c] = copieProfonde(x);
    s.temps[c] = t;
  });
  if (!champs) { s.donnees._supprime = false; s.temps._supprime = t; }
  s.v++;
  planifierEnvoi();
}
function partageSupprimer(type, cle) {
  if (!partageActif()) return;
  if (!partageAutorise(type, cle)) return;
  const s = entreeSortante(type, cle);
  s.donnees._supprime = true; s.temps._supprime = horloge(); s.v++;
  planifierEnvoi();
}
function partageNoterAppel(prospectId, a, supprime, quand) {
  if (!partageActif() || !a || !a.id) return;
  const s = entreeSortante("appel", a.id), t = quand || horloge();
  const d = supprime ? { _supprime: true }
    : { prospect: prospectId, le: a.le, issue: a.issue, par: a.par || "", uid: a.uid || "", campagne: a.campagne || "", importe: !!a.importe, objections: a.objections || null, _supprime: false };
  Object.keys(d).forEach((k) => { s.donnees[k] = d[k]; s.temps[k] = t; });
  s.v++;
  planifierEnvoi();
}
let minuterieEnvoi = 0, essaisEnvoi = 0;
function planifierEnvoi(vite) {
  sauverSortants();
  indiquerPartage();
  clearTimeout(minuterieEnvoi);
  minuterieEnvoi = setTimeout(partageEnvoyer, vite ? 30 : 700);
}

/* ---------- Les échanges avec le serveur ---------- */
function erreurReseau() { return Object.assign(new Error("Pas de réseau. Vos changements restent sur l'appareil et partiront au retour du réseau."), { horsLigne: true }); }
function messageAuth(j, statut) {
  const c = j.error_code || j.error || "";
  if (c === "invalid_credentials" || (c === "invalid_grant" && !/refresh/i.test(j.error_description || ""))) return "E-mail ou mot de passe incorrect.";
  if (/refresh|session/.test(c) || /refresh token/i.test(j.error_description || j.msg || "")) return "La session a expiré. Reconnectez-vous.";
  if (c === "weak_password") return "Ce mot de passe est trop faible. Choisissez-en un plus long.";
  if (c === "same_password") return "Le nouveau mot de passe doit être différent de l'actuel.";
  if (c === "over_request_rate_limit" || statut === 429) return "Trop d'essais. Patientez une minute avant de recommencer.";
  return j.msg || j.error_description || j.message || "Le serveur a refusé la demande (" + statut + ").";
}
async function appelAuth(chemin, corps, methode, jeton) {
  let r;
  try {
    r = await fetch(SERVEUR.url + "/auth/v1/" + chemin, { method: methode || "POST",
      headers: Object.assign({ apikey: SERVEUR.cle, "Content-Type": "application/json" }, jeton ? { Authorization: "Bearer " + jeton } : {}),
      body: corps ? JSON.stringify(corps) : undefined });
  } catch (e) { throw erreurReseau(); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(messageAuth(j, r.status)), { statut: r.status, code: j.error_code || j.error || "" });
  return j;
}
function sessionDe(j) {
  const u = j.user || {};
  return { access: j.access_token, refresh: j.refresh_token, expire: j.expires_at ? j.expires_at * 1000 : Date.now() + (j.expires_in || 3600) * 1000, uid: u.id || "", email: u.email || "" };
}
let renouvellement = null;
function renouvelerSession(force) {
  if (renouvellement) return renouvellement;
  renouvellement = (async () => {
    if (!partage.session) throw Object.assign(new Error("Connectez-vous à l'espace de l'équipe."), { session: true });
    // Un autre onglet a peut-être déjà renouvelé la session.
    const garde = await stock.lire("partage");
    if (garde && garde.session && garde.session.uid === partage.session.uid && garde.session.expire > partage.session.expire + 1000 && garde.session.expire - Date.now() > 120000) {
      partage.session = garde.session; direct.jeton(); return;
    }
    if (!force && partage.session.expire - Date.now() > 60000) return;
    let j;
    try { j = await appelAuth("token?grant_type=refresh_token", { refresh_token: partage.session.refresh }); }
    catch (e) { if (e.horsLigne) throw e; throw Object.assign(new Error("La session a expiré. Reconnectez-vous à l'espace de l'équipe."), { session: true }); }
    partage.session = sessionDe(j);
    await sauverPartageMaintenant();
    direct.jeton();
  })().finally(() => { renouvellement = null; });
  return renouvellement;
}
async function jetonValide() {
  if (!partage.session) throw Object.assign(new Error("Connectez-vous à l'espace de l'équipe."), { session: true });
  if (partage.session.expire - Date.now() <= 60000) await renouvelerSession(false);
  return partage.session.access;
}
async function appelRpc(nom, params, encore) {
  const jeton = await jetonValide();
  let r;
  try {
    r = await fetch(SERVEUR.url + "/rest/v1/rpc/" + nom, { method: "POST",
      headers: { apikey: SERVEUR.cle, Authorization: "Bearer " + jeton, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(params || {}) });
  } catch (e) { throw erreurReseau(); }
  if (r.status === 401 && !encore) { await renouvelerSession(true); return appelRpc(nom, params, true); }
  const t = await r.text();
  let j = null;
  try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
  // Une fonction que le serveur n'a pas encore (sa mise à jour est en attente) : un message clair plutôt que celui de la base.
  if (!r.ok && j && j.code === "PGRST202") throw Object.assign(new Error("Le serveur n'a pas encore cette fonction : elle arrive avec sa prochaine mise à jour."), { statut: r.status, code: j.code });
  if (!r.ok) throw Object.assign(new Error((j && j.message) || "Le serveur a répondu par une erreur (" + r.status + ")."), { statut: r.status, code: (j && j.code) || "" });
  return j;
}
async function appelCompte(corps, avecJeton) {
  const entetes = { apikey: SERVEUR.cle, "Content-Type": "application/json" };
  if (avecJeton) entetes.Authorization = "Bearer " + await jetonValide();
  let r;
  try { r = await fetch(SERVEUR.url + "/functions/v1/compte", { method: "POST", headers: entetes, body: JSON.stringify(corps) }); }
  catch (e) { throw erreurReseau(); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erreur || "Le serveur ne répond pas comme prévu (" + r.status + ")."), { statut: r.status });
  return j;
}
function recalerHorloge(serveur, t0, t1) {
  if (!serveur) return;
  const d = serveur - (t0 + t1) / 2;
  if (!partage.decalageConnu || Math.abs(d - partage.decalage) > 1500) { partage.decalage = Math.round(d); partage.decalageConnu = true; }
}
function gererErreurPartage(e) {
  if (e && e.horsLigne) { indiquerPartage("hors-ligne", e.message); return; }
  if (e && e.session) {
    indiquerPartage("session", e.message);
    if (!partage.alerteSession) {
      // Plus de session, plus d'outil : la présentation, et la fenêtre de connexion. Les changements en attente repartiront ensuite.
      partage.alerteSession = true;
      montrerAccueil();
      toast("Votre session a expiré : reconnectez-vous pour continuer. Vos derniers changements sont gardés.", "erreur");
      ouvrirEspace("connexion");
    }
    return;
  }
  if (e && (e.code === "42501" || e.statut === 403)) { verifierAppartenance(e.message); return; }
  indiquerPartage("erreur", (e && e.message) || "Erreur inconnue.");
}
// Un refus d'accès ne fait sortir de l'espace que si la liste des espaces du compte le confirme : un serveur en pause,
// une panne ou un refus d'une autre nature ne déconnecte personne, et les changements en attente repartent ensuite.
let verificationAppartenance = null;
function verifierAppartenance(message) {
  if (verificationAppartenance || !partage.espace) return verificationAppartenance;
  const esp = { id: partage.espace.id, nom: partage.espace.nom };
  verificationAppartenance = (async () => {
    try {
      const liste = (await appelRpc("mes_espaces_liste", {})) || [];
      if (!partage.espace || partage.espace.id !== esp.id) return;
      if (Array.isArray(liste) && liste.some((x) => x && x.id === esp.id)) { indiquerPartage("erreur", message || "Accès refusé, nouvel essai bientôt."); return; }
      await sortirDeLEspace("Vous ne faites plus partie de l'espace « " + esp.nom + " ». Ses données ont été effacées de cet appareil.");
    } catch (x) {
      if (x && x.session) { gererErreurPartage(x); return; }
      indiquerPartage(x && x.horsLigne ? "hors-ligne" : "erreur", (x && x.message) || message || "Erreur inconnue.");
    } finally {
      verificationAppartenance = null;
    }
  })();
  return verificationAppartenance;
}

/* ---------- Envoyer et recevoir ---------- */
async function partageEnvoyer() {
  if (!partageActif() || partage.enEnvoi || !partage.sortants.size) return;
  partage.enEnvoi = true;
  const total = partage.sortants.size;
  let faits = 0;
  try {
    indiquerPartage("envoi");
    while (partage.sortants.size && partageActif()) {
      const lot = Array.from(partage.sortants.values()).slice(0, 250);
      const versions = lot.map((s) => s.v), t0 = Date.now();
      const res = await appelRpc("envoyer", { p_espace: partage.espace.id, p_objets: lot.map((s) => ({ type: s.type, cle: s.cle, donnees: s.donnees, temps: s.temps })) });
      recalerHorloge(res && res.maintenant, t0, Date.now());
      if (res && res.refuses) signalerRefus(res.refuses);
      lot.forEach((s, i) => { const k = s.type + "|" + s.cle, x = partage.sortants.get(k); if (x && x.v === versions[i]) partage.sortants.delete(k); });
      faits += lot.length;
      if (total > 400) progressionPartage("Envoi vers l'espace de l'équipe", Math.min(faits, total), total);
    }
    essaisEnvoi = 0;
    partage.derniere = Date.now();
    sauverSortants(); sauverPartage();
    indiquerPartage("ok");
  } catch (e) {
    gererErreurPartage(e);
    essaisEnvoi++;
    clearTimeout(minuterieEnvoi);
    if (partageActif() && !(e && e.session)) minuterieEnvoi = setTimeout(partageEnvoyer, Math.min(60000, 1500 * Math.pow(2, essaisEnvoi)));
  } finally {
    partage.enEnvoi = false;
    finProgression();
  }
}
let recepteur = {};
async function partageTirer() {
  if (!partageActif()) return;
  if (partage.enTirage) { partage.encore = true; return; }
  partage.enTirage = true;
  let recus = 0;
  const premiere = !partage.curseur;
  try {
    if (premiere) { indiquerPartage("reception"); recepteur.premiere = true; }   // tout arrive d'un coup : rien n'est une nouveauté
    while (partageActif()) {
      const c = partage.curseur || {}, t0 = Date.now();
      const res = await appelRpc("tirer", { p_espace: partage.espace.id, p_tx: c.tx || null, p_n: c.n || 0, p_limite: 1000 });
      recalerHorloge(res && res.maintenant, t0, Date.now());
      const objets = (res && res.objets) || [];
      if (objets.length) {
        appliquerObjets(objets);
        const d = objets[objets.length - 1];
        partage.curseur = { tx: d.tx, n: d.n };
        recus += objets.length;
        if (premiere && recus >= 1000) progressionPartage("Réception de l'espace de l'équipe", recus, 0);
      }
      if (objets.length < 1000) break;
    }
    partage.derniere = Date.now();
    sauverPartage();
    indiquerPartage(partage.sortants.size ? "envoi" : "ok");
    if (!direct.ws) direct.ouvrir();
  } catch (e) {
    gererErreurPartage(e);
  } finally {
    partage.enTirage = false;
    finProgression();
    if (recus) apresReception();
    if (partage.encore) { partage.encore = false; setTimeout(partageTirer, 60); }
  }
}
const tirerBientot = plusTard(() => partageTirer(), 250);

/* ---------- Ce que l'appareil reçoit ---------- */
function defautProspect(k) {
  if (k === "lat" || k === "lon") return null;
  if (k === "origines") return [];
  if (["geoEchec", "adresseEchec", "telManuel", "mailManuel", "telFaux"].includes(k)) return false;
  return "";
}
function rangerEtat(id, e) {
  const vide = !e.statut && !e.note && !e.rappel && !e.groupe && !e.responsable && !(e.appels && e.appels.length) && !(e.qualif && Object.keys(e.qualif).length);
  if (vide) delete etat.etats[id]; else etat.etats[id] = e;
}
const APPLIQUER = {
  prospect(cle, d, supprime) {
    let p = etat.parId.get(cle);
    if (supprime) {
      if (p) { etat.prospects.splice(etat.prospects.indexOf(p), 1); etat.parId.delete(cle); recepteur.prospects = true; }
      return;
    }
    if (!p) {
      p = { id: cle };
      CHAMPS_PROSPECT.forEach((k) => { p[k] = defautProspect(k); });
      etat.prospects.push(p); etat.parId.set(cle, p);
      recepteur.prospects = true;
    }
    const avant = p.lat + "," + p.lon;
    CHAMPS_PROSPECT.forEach((k) => { if (k in d) p[k] = d[k] === null ? defautProspect(k) : d[k]; });
    if (!Array.isArray(p.origines)) p.origines = [];
    p.nom = p.nom || p.enseigne || "Entreprise";
    ["lat", "lon"].forEach((k) => { if (p[k] !== null && !isFinite(p[k])) p[k] = null; });
    if (p.lat === null || p.lon === null) { p.lat = null; p.lon = null; }
    if (avant !== p.lat + "," + p.lon) recepteur.positions = true;
    enrichir(p);
    recepteur.fiches = true;
  },
  etat(cle, d, supprime) {
    const e = Object.assign({}, etat.etats[cle] || {});
    CHAMPS_ETAT.forEach((k) => {
      if (supprime) { delete e[k]; return; }
      if (!(k in d)) return;
      if (d[k] === null || d[k] === "") delete e[k]; else e[k] = d[k];
    });
    rangerEtat(cle, e);
    recepteur.etats = true;
  },
  appel(cle, d, supprime, o) {
    const pid = d.prospect || (o.donnees || {}).prospect;
    if (!pid) return;
    const e = Object.assign({}, etat.etats[pid] || {});
    const l = (e.appels || []).slice(), i = l.findIndex((a) => a.id === cle);
    if (supprime) { if (i >= 0) l.splice(i, 1); }
    else {
      const a = i >= 0 ? Object.assign({}, l[i]) : { id: cle };
      ["le", "issue", "par", "uid", "campagne", "importe"].forEach((k) => { if (k in d) a[k] = d[k]; });
      if ("objections" in d) { if (Array.isArray(d.objections) && d.objections.length) a.objections = d.objections; else delete a.objections; }
      if (!a.le || !a.issue) return;
      if (i >= 0) l[i] = a; else l.push(a);
      l.sort((x, y) => String(x.le).localeCompare(String(y.le)));
    }
    e.appels = l.slice(-60);
    rangerEtat(pid, e);
    if (etat.parId.has(pid)) noter(etat.parId.get(pid));
    recepteur.etats = true; recepteur.appels = true;
  },
  campagne(cle, d, supprime) {
    const i = etat.campagnes.findIndex((c) => c.id === cle);
    idsCampagne.delete(cle);
    recepteur.campagnes = true;
    if (supprime) {
      if (i >= 0) etat.campagnes.splice(i, 1);
      if (etat.filtres.campagne === cle) etat.filtres.campagne = "";
      return;
    }
    const c = i >= 0 ? etat.campagnes[i] : { id: cle, nom: "Campagne", creeLe: new Date().toISOString(), objectif: 0, appelants: [], facon: "partagee", ids: [], attribution: {}, description: "" };
    const defauts = { appelants: [], ids: [], attribution: {}, questions: [], objectif: 0, objectifAppels: 0, description: "", script: "", archivee: false };
    Object.keys(d).forEach((k) => { if (k !== "id") c[k] = d[k] === null ? (k in defauts ? copieProfonde(defauts[k]) : "") : d[k]; });
    if (i < 0) etat.campagnes.push(c);
    etat.campagnes.sort((a, b) => String(b.creeLe).localeCompare(String(a.creeLe)));
  },
  rdv(cle, d, supprime) {
    const i = etat.rdvs.findIndex((r) => r.id === cle);
    recepteur.agenda = true;
    if (supprime) { if (i >= 0) etat.rdvs.splice(i, 1); return; }
    const r = i >= 0 ? etat.rdvs[i] : { id: cle, type: "rdv", statut: "prevu", duree: 60, date: aujourdhui(), heure: "09:00", commercial: "", lat: null, lon: null };
    Object.keys(d).forEach((k) => {
      if (k === "id") return;
      r[k] = d[k] === null ? (k === "lat" || k === "lon" ? null : k === "duree" ? 60 : k === "montant" ? null : "") : d[k];
    });
    if (i < 0) etat.rdvs.push(r);
  },
  commercial(cle, d, supprime) {
    const l = etat.equipe.commerciaux, i = l.findIndex((c) => c.id === cle);
    recepteur.equipe = true;
    if (supprime) { if (i >= 0) l.splice(i, 1); return; }
    const c = i >= 0 ? l[i] : { id: cle, nom: "Commercial", agence: null, domicile: null, habituel: "agence", debut: "08:30", fin: "18:30" };
    const exact = c.domicile && !c.domicile.approche ? c.domicile : null;
    Object.keys(d).forEach((k) => { if (k !== "id") c[k] = d[k] === null && k !== "agence" && k !== "domicile" ? "" : d[k]; });
    // Le domicile exact saisi sur cet appareil reste tant que la commune partagée est la même.
    if ("domicile" in d && exact) {
      const a = domicileApproche(exact), x = d.domicile;
      if (x && Math.abs(a.lat - x.lat) < .006 && Math.abs(a.lon - x.lon) < .006) c.domicile = exact;
    }
    if (i < 0) l.push(c);
  },
  equipe(cle, d) {
    if (cle !== "appelants" || !("liste" in d)) return;
    etat.equipe.appelants = Array.isArray(d.liste) ? d.liste.filter(Boolean) : [];
    recepteur.equipe = true;
  },
  journee(cle, d, supprime) {
    const j = Object.assign({}, etat.journees[cle] || {});
    ["depart", "retour"].forEach((k) => { if (supprime || (k in d && !d[k])) delete j[k]; else if (k in d) j[k] = d[k]; });
    if (j.depart || j.retour) etat.journees[cle] = j; else delete etat.journees[cle];
    recepteur.agenda = true;
  },
  import(cle, d, supprime) {
    const i = etat.imports.findIndex((x) => x.id === cle);
    if (supprime) { if (i >= 0) etat.imports.splice(i, 1); }
    else {
      const x = i >= 0 ? etat.imports[i] : { id: cle, nom: "Fichier", le: new Date().toISOString(), lignes: 0, ajoutes: 0, resume: "" };
      Object.keys(d).forEach((k) => { if (k !== "id") x[k] = d[k] === null ? "" : d[k]; });
      if (i < 0) etat.imports.push(x);
      etat.imports.sort((a, b) => String(a.le).localeCompare(String(b.le)));
    }
    recepteur.imports = true;
  },
  liste(cle, d) {
    if ((cle !== "prioritaires" && cle !== "exclusions") || !("valeur" in d)) return;
    etat[cle] = d.valeur || null;
    if (cle === "prioritaires" && !etat.prioritaires) etat.filtres.prioritaires = false;
    recepteur.listes = true;
  },
  // Un membre qui arrive ou change de prénom : la liste des membres se met à jour.
  membre() { actualiserMembresBientot(); },
  // Une vue enregistrée : la sienne sur un autre appareil, ou une vue partagée par l'encadrement.
  vue(cle, d, supprime) {
    const i = vuesEnregistrees.findIndex((v) => cleVue(v) === cle);
    if (supprime) { if (i >= 0) vuesEnregistrees.splice(i, 1); }
    else {
      const v = i >= 0 ? vuesEnregistrees[i] : { id: cle.split(":").pop(), nom: "Vue", portee: "moi", equipe: "", par: "", filtres: {} };
      Object.keys(d).forEach((k) => { if (d[k] !== null) v[k] = d[k]; });
      if (i < 0) vuesEnregistrees.push(v);
    }
    enregistrerVues();
    recepteur.vues = true;
  },
  // Un agenda Outlook publié vient d'être lu par un membre : les autres en reçoivent les rendez-vous sans le relire.
  agenda(cle, d, supprime) {
    if (supprime) { partage.agendas.delete(cle); return; }
    const lu = +d.lu || 0, avant = partage.agendas.get(cle);
    if (lu && (!avant || lu > avant.lu)) { partage.agendas.set(cle, { lu, par: d.par || "" }); sauverPartage(); }
  },
  verrou(cle, d, supprime, o) {
    const v = Object.assign({}, o.donnees || {});
    if (v.par === monId()) return;
    if (supprime || !v.jusqua || v.jusqua <= horloge()) partage.verrous.delete(cle);
    else partage.verrous.set(cle, { par: v.par, nom: v.nom || "Quelqu'un", jusqua: v.jusqua });
    recepteur.verrous = true;
  }
};
const actualiserMembresBientot = plusTard(() => { actualiserMembres().catch(() => {}); }, 400);
function appliquerObjets(objets) {
  for (const o of objets) {
    if (o.par && o.par !== monId() && !partage.membres.some((m) => m.id === o.par)) actualiserMembresBientot();
    const k = o.type + "|" + o.cle, attente = partage.sortants.get(k);
    const d = Object.assign({}, o.donnees || {});
    // Un champ changé ici et pas encore envoyé garde sa valeur locale : il partira et l'emportera s'il est plus récent.
    if (attente) Object.keys(attente.temps).forEach((c) => { delete d[c]; });
    const supprime = (o.donnees || {})._supprime === true && !(attente && attente.donnees._supprime === false);
    delete d._supprime;
    const f = APPLIQUER[o.type];
    if (!f) continue;
    try { f(o.cle, d, supprime, o); } catch (e) { console.warn("Objet reçu ignoré", o.type, o.cle, e); }
  }
}
const enregistrerProspectsPlusTard = plusTard(() => enregistrerTout(), 1500);
function apresReception() {
  const r = recepteur;
  recepteur = {};
  if (r.prospects || r.fiches || r.listes) { marquerPrioritaires(); enregistrerProspectsPlusTard(); }
  if (r.etats) enregistrerEtats();
  // Les appels de l'équipe font apprendre l'outil : tout de suite à la première réception, puis de temps en temps.
  if (r.appels || r.prospects) { if (!intelligence.a || !intelligence.a.base.n) { if (refaireAnalyse()) etat.prospects.forEach(noter); } else actualiserAnalyseBientot(); }
  if (r.campagnes) enregistrerCampagnes();
  if (r.agenda || r.equipe) { agendaUi.plans.clear(); agendaUi.dessine = ""; enregistrerAgenda(); }
  if (r.imports) stock.ecrire("imports", etat.imports);
  if (r.listes) enregistrerReglages();
  if (r.territoires) { versionTerritoires++; assurerContoursBientot(); }
  if (r.messages) enregistrerMessages();
  if (!appPrete || $("#app").hidden) {
    if (etat.prospects.length || etat.rdvs.length || etat.campagnes.length) { ouvrirApp(true); placerRdvs(); }
    annoncerNotifications();
    return;
  }
  if (r.prospects || r.positions) carte.construirePoints();
  if (r.prospects || r.positions) recalculer("placement");
  if (r.etats || r.fiches || r.verrous || r.listes) recalculer("etat");
  if (r.campagnes) recalculer("campagnes");
  if (r.vues) recalculer("vues");
  if (r.territoires) recalculer("perimetre");
  if (r.objectifs) recalculer("objectifs");
  if (r.messages) apresMessages(r);
  if (r.agenda || r.equipe) { recalculer("agenda"); placerRdvs(); }
  if (typeof rafraichirAppels === "function") rafraichirAppels(r);
  annoncerNotifications();
  indiquerPartage();
}

/* ---------- Le direct : être prévenu dès qu'un membre envoie quelque chose ---------- */
const direct = {
  ws: null, ref: 0, joinRef: "", sujet: "", rejoint: false, essais: 0, battement: 0, reprise: 0,
  ouvrir() {
    if (!partageActif() || this.ws || typeof WebSocket === "undefined") return;
    clearTimeout(this.reprise);
    const url = SERVEUR.url.replace(/^http/, "ws") + "/realtime/v1/websocket?apikey=" + encodeURIComponent(SERVEUR.cle) + "&vsn=1.0.0";
    let ws;
    try { ws = new WebSocket(url); } catch (e) { this.plusTard(); return; }
    this.ws = ws; this.rejoint = false;
    this.sujet = "realtime:gonyali-" + partage.espace.id;
    ws.onopen = () => {
      this.joinRef = String(++this.ref);
      this.envoyer({ topic: this.sujet, event: "phx_join", ref: this.joinRef, join_ref: this.joinRef, payload: {
        config: { broadcast: { ack: false, self: false }, presence: { key: "", enabled: false }, private: false,
          postgres_changes: [{ event: "*", schema: "public", table: "signaux", filter: "espace=eq." + partage.espace.id }] },
        access_token: partage.session.access } });
      clearInterval(this.battement);
      this.battement = setInterval(() => this.envoyer({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(++this.ref) }), 25000);
    };
    ws.onmessage = (m) => {
      let x;
      try { x = JSON.parse(m.data); } catch (e) { return; }
      if (!x || x.topic !== this.sujet) return;
      if (x.event === "phx_reply" && x.ref === this.joinRef) {
        if (x.payload && x.payload.status === "ok") { this.rejoint = true; this.essais = 0; tirerBientot(); }
        else this.fermer(true);
      } else if (x.event === "postgres_changes") tirerBientot();
      else if (x.event === "phx_error" || x.event === "phx_close") this.fermer(true);
    };
    ws.onclose = () => { this.nettoyer(); if (partageActif()) this.plusTard(); };
    ws.onerror = () => { /* la fermeture suit */ };
  },
  envoyer(msg) { if (this.ws && this.ws.readyState === 1) try { this.ws.send(JSON.stringify(msg)); } catch (e) { /* rien */ } },
  jeton() { if (this.rejoint && partage.session) this.envoyer({ topic: this.sujet, event: "access_token", ref: String(++this.ref), join_ref: this.joinRef, payload: { access_token: partage.session.access } }); },
  nettoyer() { clearInterval(this.battement); this.battement = 0; this.ws = null; this.rejoint = false; },
  fermer(reprendre) {
    const ws = this.ws;
    this.nettoyer();
    if (ws) { ws.onclose = null; try { ws.close(); } catch (e) { /* rien */ } }
    if (reprendre && partageActif()) this.plusTard();
  },
  plusTard() {
    clearTimeout(this.reprise);
    const d = [1000, 2000, 5000, 10000, 30000][Math.min(this.essais++, 4)];
    this.reprise = setTimeout(() => this.ouvrir(), d);
  }
};

/* ---------- Le verrou d'appel : une entreprise ouverte en mode appel est réservée ---------- */
function verrouDe(id) {
  const v = partage.verrous.get(id);
  return v && v.par !== monId() && v.jusqua > horloge() ? v : null;
}
function verrouiller(p) {
  if (!partageActif() || !p) return;
  if (partage.monVerrou && partage.monVerrou !== p.id) liberer();
  partage.monVerrou = p.id;
  partage.verrous.set(p.id, { par: monId(), nom: monNom(), jusqua: horloge() + DUREE_VERROU });
  partageNoter("verrou", p.id);
  planifierEnvoi(true);
}
function liberer() {
  const id = partage.monVerrou;
  if (!id) return;
  partage.monVerrou = null;
  if (!partageActif()) return;
  partage.verrous.set(id, { par: monId(), nom: monNom(), jusqua: 0 });
  partageNoter("verrou", id);
  partage.verrous.delete(id);
  planifierEnvoi(true);
}

/* ---------- L'activité de l'équipe, tirée des données partagées ---------- */
function activiteEquipe(n) {
  const l = [];
  for (const p of etat.prospects) {
    const e = etat.etats[p.id];
    if (e && e.appels) e.appels.forEach((a) => { if (a.le && !a.importe) l.push({ le: a.le, type: "appel", p, a }); });
  }
  etat.rdvs.forEach((r) => { if (r.creeLe && r.type !== "occupe" && r.source !== "outlook" && r.source !== "exemple") l.push({ le: r.creeLe, type: "rdv", r }); });
  etat.campagnes.forEach((c) => { if (c.creeLe) l.push({ le: c.creeLe, type: "campagne", c }); });
  etat.imports.forEach((i) => { if (i.le && i.lignes) l.push({ le: i.le, type: "import", i }); });
  return l.sort((a, b) => String(b.le).localeCompare(String(a.le))).slice(0, n || 50);
}
function ligneActivite(x) {
  const quand = ilYa(Date.parse(x.le));
  let qui = "", quoi = "", ouvrir = null, couleur = "var(--gris)";
  if (x.type === "appel") {
    qui = x.a.par || "Quelqu'un"; couleur = "var(" + statutDe(x.a.issue).var + ")";
    quoi = "a appelé " + nomAffiche(x.p) + " : " + statutDe(x.a.issue).nom.toLowerCase();
    ouvrir = () => { voirFiche(x.p); };
  } else if (x.type === "rdv") {
    const com = commercialDe(x.r.commercial);
    qui = x.r.prisPar || "Quelqu'un"; couleur = "var(--vert)";
    quoi = "a posé un rendez-vous" + (x.r.titre ? " avec " + nomLisible(x.r.titre) : "") + (com ? " pour " + com.nom : "") + ", " + jourTexte(x.r.date);
    ouvrir = () => ouvrirRdvFiche(x.r);
  } else if (x.type === "campagne") {
    qui = x.c.creePar || "Quelqu'un"; couleur = "var(--bleu)";
    quoi = "a lancé la campagne « " + x.c.nom + " »";
    ouvrir = () => { ouvrirCampagne(x.c); };
  } else {
    qui = x.i.par || "Quelqu'un"; couleur = "var(--indigo)";
    quoi = "a importé " + x.i.nom + " (" + pluriel(x.i.ajoutes || 0, "nouveau prospect", "nouveaux prospects") + ")";
  }
  return h(ouvrir ? "button" : "div", { class: "ligne activite", type: ouvrir ? "button" : null, onclick: ouvrir },
    h("span", { class: "avatar", style: { background: couleur } }, initiale(qui)),
    h("span", { style: { display: "grid", minWidth: "0" } }, h("span", null, h("b", null, qui), " " + quoi), h("span", { class: "aide" }, majuscule(quand))));
}
function blocDirect() {
  if (!partage.espace) return null;
  const autres = partage.membres.filter((m) => m.id !== monId()), presents = autres.filter(enLigne);
  const act = activiteEquipe(5);
  return h("div", { class: "bloc direct" },
    h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" } },
      h("h3", { class: "titre-section" }, "En direct dans l'équipe"),
      h("span", { class: "avatars", "aria-label": presents.length ? enListe(presents.map((m) => m.nom)) + " en ligne" : "Personne d'autre en ligne" },
        presents.slice(0, 4).map((m) => h("span", { class: "avatar en-ligne", title: m.nom + ", en ligne" }, initiale(m.nom))),
        presents.length ? null : h("span", { class: "aide" }, autres.length ? "Personne d'autre en ligne" : "Invitez votre équipe"))),
    act.length ? h("div", { class: "groupe-liste" }, act.map(ligneActivite)) : h("p", { class: "aide" }, "Les appels, rendez-vous et campagnes de chacun s'afficheront ici."),
    h("div", { class: "actions" }, h("button", { class: "btn btn-petit", type: "button", onclick: ouvrirActivite }, "Toute l'activité"),
      autres.length ? null : h("button", { class: "btn btn-petit", type: "button", onclick: () => ouvrirEspace() }, icone("plus"), "Inviter")));
}
function ouvrirActivite() {
  ouvrirSousVue((el) => {
    const l = activiteEquipe(150);
    ajouter(el, [h("div", { class: "entete-vue" }, h("h2", null, "Activité de l'équipe"),
      h("p", { class: "aide" }, partage.espace ? "Les derniers appels, rendez-vous, campagnes et imports de l'espace « " + partage.espace.nom + " »." : "Les derniers appels, rendez-vous, campagnes et imports de cet appareil.")),
      l.length ? h("div", { class: "groupe-liste" }, l.map(ligneActivite)) : h("p", { class: "aide" }, "Aucune activité pour l'instant.")]);
  }, "activite");
}

/* ---------- L'indicateur dans la tête du panneau ---------- */
let signatureIndicateur = "";
function indiquerPartage(statut, message) {
  if (statut !== undefined) { partage.statut = statut; partage.message = message || ""; }
  const b = $("#b-equipe");
  if (!b) return;
  const presents = partage.espace ? partage.membres.filter((m) => m.id !== monId() && enLigne(m)).length : 0;
  let e = partage.statut || "ok";
  if (e === "ok" && partage.sortants.size) e = "envoi";
  if (e === "envoi" && !partage.sortants.size && !partage.enEnvoi) e = "ok";
  // Rien n'a changé : on ne redessine pas (pendant un placement, des milliers de fiches partent une à une).
  const signature = [partage.espace ? partage.espace.nom : "", e, presents].join("|");
  if (signature === signatureIndicateur && b.firstChild) return;
  signatureIndicateur = signature;
  vider(b);
  b.appendChild(icone("groupe"));
  if (presents) b.appendChild(h("span", { class: "presence", "aria-hidden": "true" }, String(presents)));
  b.dataset.etat = partage.espace ? e : "";
  const textes = { ok: "à jour", envoi: "envoi en cours", reception: "réception en cours", "hors-ligne": "hors réseau, les changements partiront au retour du réseau",
    erreur: "souci de synchronisation", session: "session expirée, reconnectez-vous" };
  b.setAttribute("aria-label", partage.espace ? "Espace d'équipe « " + partage.espace.nom + " » : " + (textes[b.dataset.etat] || "à jour") + (presents ? ", " + pluriel(presents, "membre en ligne", "membres en ligne") : "") : "Partager avec l'équipe");
  b.title = fr(b.getAttribute("aria-label"));
}
let suiviPartage = null;
function progressionPartage(titre, n, total) {
  if (!suiviPartage) {
    suiviPartage = h("div", { class: "toast progres", role: "status" });
    $("#toasts").appendChild(suiviPartage);
    anim.entree(suiviPartage, { y: 12 });
  }
  vider(suiviPartage);
  ajouter(suiviPartage, [h("span", null, titre + " : " + fmt.format(n) + (total ? " sur " + fmt.format(total) : "")),
    h("div", { class: "piste" }, h("i", { style: { transform: "scaleX(" + (total ? Math.min(1, n / total) : .5) + ")" } }))]);
}
function finProgression() {
  if (!suiviPartage) return;
  const s = suiviPartage;
  suiviPartage = null;
  anim.sortie(s, { y: 8 }).then(() => s.remove());
}

/* ---------- Le poste de chacun ---------- */
// Un poste qui change (attribué par l'administrateur, ou choisi) : l'interface suit tout de suite.
function posteChange(ancien, connu) {
  if (connu && ancien !== partage.espace.poste) toast(partage.espace.poste ? "Votre poste : " + nomPoste(partage.espace.poste) + "." : "Votre poste est à préciser.");
  if (appPrete && !$("#app").hidden) { recalculer("etat"); recalculer("perimetre"); rendreOnglet(false); }
}
// Le choix d'un poste : les postes de terrain, de VAD et d'appel d'abord, l'encadrement ensuite.
function selectPoste(valeur, o) {
  o = o || {};
  const opt = (p) => h("option", { value: p.code, selected: p.code === valeur || null }, p.nom);
  const terrain = POSTES.filter((p) => !p.gerant), encadrement = POSTES.filter((p) => p.gerant);
  return h("select", { class: "saisie" + (o.petit ? " select-poste" : ""), "aria-label": o.aria || "Poste" },
    o.vide ? h("option", { value: "", selected: !valeur || null }, o.vide) : null,
    h("optgroup", { label: o.libelleTerrain || "Terrain, VAD et appels" }, terrain.map(opt)),
    o.sansEncadrement ? null : h("optgroup", { label: o.libelleEncadrement || "Encadrement" }, encadrement.map(opt)));
}
async function choisirMonPoste(code) {
  if (!partageActif() || !code) return false;
  const r = await appelRpc("choisir_mon_poste", { p_espace: partage.espace.id, p_poste: code });
  if (r === "demande") {
    partage.espace.posteDemande = code; sauverPartage();
    toast("Votre demande (" + nomPoste(code) + ") part à l'administrateur de l'espace : il la confirmera.");
  } else {
    const ancien = partage.espace.poste;
    partage.espace.poste = code; partage.espace.posteDemande = ""; sauverPartage();
    if (ancien !== code) { toast("Votre poste : " + nomPoste(code) + "."); posteChange(ancien, false); }
  }
  actualiserMembres().catch(() => {});
  return true;
}
// Un membre sans poste à son arrivée dans la nouvelle version : on le lui demande une fois, sans bloquer.
let posteDemandeVu = false;
function inviterAChoisirPoste() {
  if (posteDemandeVu || !partageActif() || partage.espace.poste || partage.espace.posteDemande) return;
  posteDemandeVu = true;
  toast("Indiquez votre poste dans l'espace : l'application s'adapte à ce que vous faites.", null, { texte: "Choisir", fn: () => ouvrirEspaceConnecte() });
}

/* ---------- Entrer dans un espace, en sortir ---------- */
async function actualiserMembres() {
  if (!partageActif()) return null;
  const x = await appelRpc("infos_espace", { p_espace: partage.espace.id });
  if (!x) { sortirDeLEspace("Vous ne faites plus partie de l'espace « " + partage.espace.nom + " ». Vos données restent sur cet appareil."); return null; }
  // Ce qui change l'interface : mon rôle, mon poste, mon équipe, mes régions, l'organisation et les membres.
  const signature = () => [partage.espace.nom, partage.espace.role, partage.espace.poste || "", partage.espace.equipe || "", (partage.espace.regions || []).join(","),
    (partage.espace.equipesGerees || []).join(","), JSON.stringify(partage.org),
    JSON.stringify(partage.membres.map((m) => [m.id, m.nom, m.role, m.poste, m.poste_demande, m.equipe, m.regions, m.equipes_gerees]))].join("|");
  const avant = signature(), ancienPoste = partage.espace.poste || "", connu = !!partage.espace.posteConnu;
  partage.membres = x.membres || [];
  Object.assign(partage.espace, { nom: x.nom, role: x.role, code: x.code || "", nomMembre: x.nom_membre || partage.espace.nomMembre,
    poste: x.poste || "", posteDemande: x.poste_demande || "", posteConnu: true, equipe: x.equipe || "", regions: Array.isArray(x.regions) ? x.regions : [],
    equipesGerees: Array.isArray(x.equipes_gerees) ? x.equipes_gerees : [] });
  partage.org = { regions: Array.isArray(x.org_regions) ? x.org_regions : [], equipes: Array.isArray(x.org_equipes) ? x.org_equipes : [] };
  if (avant !== signature()) { versionTerritoires++; posteChange(ancienPoste, connu); assurerContoursBientot(); }
  recalerHorloge(x.maintenant, Date.now(), Date.now());
  sauverPartage();
  indiquerPartage();
  return x;
}
// Les données déjà sur l'appareil partent dans l'espace. Ce que l'espace connaît déjà garde sa valeur,
// sauf les états plus récents ici (ils sont datés de leur dernière modification).
function amorcerPartage() {
  etat.prospects.forEach((p) => partageNoter("prospect", p.id, null, 1));
  Object.keys(etat.etats).forEach((id) => {
    const e = etat.etats[id];
    partageNoter("etat", id, null, Date.parse(e.maj) || 1);
    (e.appels || []).forEach((a) => { if (!a.id) a.id = nouvelId("a"); partageNoterAppel(id, a, false, Date.parse(a.le) || 1); });
  });
  etat.campagnes.forEach((c) => partageNoter("campagne", c.id, null, Date.parse(c.maj || c.creeLe) || 1));
  etat.rdvs.forEach((r) => partageNoter("rdv", r.id, null, Date.parse(r.maj || r.creeLe) || 1));
  etat.equipe.commerciaux.forEach((c) => partageNoter("commercial", c.id, null, Date.parse(c.maj) || 1));
  if (etat.equipe.appelants.length) partageNoter("equipe", "appelants", null, 1);
  Object.keys(etat.journees).forEach((k) => partageNoter("journee", k, null, 1));
  etat.imports.forEach((i) => { if (!i.id) i.id = nouvelId("i"); partageNoter("import", i.id, null, Date.parse(i.le) || 1); });
  messages.forEach((m, id) => partageNoter("message", id, null, Date.parse(m.le) || 1));
  ["prioritaires", "exclusions"].forEach((k) => { if (etat[k]) partageNoter("liste", k, null, 1); });
  enregistrerEtats();
  stock.ecrire("imports", etat.imports);
}
// Entrer dans un espace. Les données d'un autre espace ne passent jamais de l'un à l'autre : elles sont effacées de l'appareil
// (elles restent dans leur espace). Après une session expirée, on reprend où on en était, changements en attente compris.
async function entrerDansEspace(espace, ancienEspace) {
  const avaitDesDonnees = !etat.exemple && (etat.prospects.length || Object.keys(etat.etats).length || etat.rdvs.length || etat.campagnes.length);
  const meme = ancienEspace && ancienEspace === espace.id, autre = ancienEspace && ancienEspace !== espace.id;
  partage.espace = { id: espace.id, nom: espace.nom, role: espace.role || "membre", nomMembre: espace.nom_membre || espace.nomMembre || "", code: espace.code || "",
    poste: espace.poste || "", posteDemande: espace.poste_demande || espace.posteDemande || "", equipe: espace.equipe || "", regions: espace.regions || [],
    equipesGerees: espace.equipes_gerees || espace.equipesGerees || [] };
  if (!meme) partage.org = { regions: [], equipes: [] };
  partage.alerteSession = false;
  let ajouterLocal = false;
  if (meme) { /* reprise : rien à effacer */ }
  else if (autre || etat.exemple) { partage.sortants.clear(); sauverSortants(); await toutEffacer(true); etat.exemple = false; }
  else if (avaitDesDonnees) {
    const choix = await dialogue("Vos données sur cet appareil", h("div", { style: { display: "grid", gap: "10px" } },
      h("p", null, "Cet appareil contient déjà " + pluriel(etat.prospects.length, "prospect") + ", " + pluriel(etat.campagnes.length, "campagne") + " et " + pluriel(etat.rdvs.length, "rendez-vous", "rendez-vous") + "."),
      h("p", { class: "aide" }, "Les ajouter à l'espace les rend visibles par toute l'équipe ; ce que l'espace connaît déjà est gardé. Repartir des données de l'équipe efface cet appareil : exportez d'abord ce que vous voulez garder.")),
      [{ texte: "Repartir des données de l'équipe", valeur: "equipe" }, { texte: "Les ajouter à l'espace", valeur: "ajouter", classe: "btn-plein" }]);
    if (choix === "equipe") await toutEffacer(true);
    else ajouterLocal = true;
  }
  if (!meme) { partage.curseur = null; partage.agendas.clear(); partage.typesConnus = typesLus(); }
  else verifierTypesConnus();
  await sauverPartageMaintenant();
  indiquerPartage("reception");
  try { await actualiserMembres(); } catch (e) { gererErreurPartage(e); }
  if (ajouterLocal) amorcerPartage();
  partageNoter("membre", monId());
  await partageTirer();
  partageEnvoyer();
  direct.ouvrir();
  toast("Vous êtes dans l'espace « " + partage.espace.nom + " ». Les actions de chacun s'affichent ici en direct.");
  if (appPrete && !$("#app").hidden) { recalculer("etat"); rendreOnglet(false); }
  else ouvrirApp(true);
  repriseRadar();
}
// Se connecter, puis lister les espaces du compte. Le choix d'un espace se fait après, hors de la fenêtre de connexion.
async function connecterCompte(email, motDePasse) {
  const j = await appelAuth("token?grant_type=password", { email, password: motDePasse });
  const nouvelle = sessionDe(j);
  // Un autre compte sur cet appareil : les données du précédent ne restent pas.
  const ancien = partage.session && partage.session.uid;
  if (ancien && ancien !== nouvelle.uid) { partage.sortants.clear(); sauverSortants(); await toutEffacer(true); }
  partage.session = nouvelle;
  partage.espace = null;
  await sauverPartageMaintenant();
  return (await appelRpc("mes_espaces_liste", {})) || [];
}
async function choisirEspace(liste, idVoulu) {
  let choisi = liste.find((x) => x.id === idVoulu) || (liste.length === 1 ? liste[0] : null);
  if (!choisi) {
    const v = await dialogue("Quel espace ouvrir ?", h("p", { class: "aide" }, "Votre compte fait partie de plusieurs espaces d'équipe."),
      liste.map((x) => ({ texte: x.nom, valeur: x.id, classe: "btn-plein" })));
    choisi = liste.find((x) => x.id === v) || liste[0];
  }
  return choisi;
}
async function oublierEspace() {
  liberer();
  direct.fermer(false);
  partage.session = null; partage.espace = null; partage.membres = []; partage.curseur = null; partage.sortants.clear(); partage.verrous.clear(); partage.agendas.clear();
  await stock.ecrire("partage", null);
  await stock.ecrire("partage-sortants", []);
  await toutEffacer(true);
}
// Sorti de l'espace par un administrateur : rien de l'équipe ne reste sur l'appareil, qui revient à la présentation.
async function sortirDeLEspace(message) {
  await oublierEspace();
  try { sessionStorage.setItem("gonyali-message", message || ""); } catch (e) { /* rien */ }
  location.reload();
}
async function seDeconnecter() {
  const enAttente = partage.sortants.size;
  const ok = await dialogue("Se déconnecter de l'espace ?", h("div", { style: { display: "grid", gap: "10px" } },
    enAttente ? h("p", { class: "alerte" }, icone("info"), h("span", null, pluriel(enAttente, "changement n'est pas encore parti", "changements ne sont pas encore partis") + " vers l'espace. Ils seront perdus si vous vous déconnectez hors réseau.")) : null,
    h("p", null, "Les données de l'équipe sont effacées de cet appareil ; elles restent dans l'espace et reviennent à la prochaine connexion.")),
    [{ texte: "Annuler", valeur: false }, { texte: "Se déconnecter", valeur: true, classe: "btn-danger" }]);
  if (!ok) return;
  if (enAttente) { try { await partageEnvoyer(); } catch (e) { /* tant pis */ } }
  const jeton = partage.session && partage.session.access;
  if (jeton) appelAuth("logout", {}, "POST", jeton).catch(() => {});
  await oublierEspace();
  location.reload();
}

/* ---------- La fenêtre de l'espace d'équipe ---------- */
function champTexte(libelle, attrs) {
  const i = h("input", Object.assign({ class: "saisie" }, attrs));
  return { el: h("label", { class: "champ" }, h("span", null, libelle), i), i };
}
function lienInvitation(code) {
  const base = /^https?:$/.test(location.protocol) ? location.origin + location.pathname : ADRESSE_PUBLIQUE;
  return base + "#rejoindre=" + code;
}
function codeLisible(code) { return String(code || "").replace(/(.{4})(?=.)/g, "$1-"); }
async function copierTexte(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch (e) {
    const z = h("textarea", { style: { position: "fixed", opacity: "0" } }); z.value = t;
    document.body.appendChild(z); z.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (er) { ok = false; }
    z.remove();
    return ok;
  }
}
async function ouvrirEspace(mode, code) {
  if (partage.espace && partage.session && !mode && partage.statut !== "session") return ouvrirEspaceConnecte();
  const ancienEspace = partage.espace ? partage.espace.id : "";
  let choix = mode || (code ? "rejoindre" : "connexion");
  const zone = h("div", { style: { display: "grid", gap: "12px" } });
  const seg = h("div", { class: "segments", role: "group", "aria-label": "Comment entrer dans l'espace" });
  const champs = {
    nomEspace: champTexte("Nom de l'espace", { placeholder: "Par exemple : BU France", autocomplete: "organization", maxlength: 80 }),
    code: champTexte("Code d'invitation", { placeholder: "XXXX-XXXX-XXXX", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", value: code ? codeLisible(code) : "" }),
    nom: champTexte("Votre prénom", { placeholder: "Tel qu'il apparaîtra à l'équipe", autocomplete: "given-name", maxlength: 60 }),
    email: champTexte("E-mail", { type: "email", placeholder: "prenom.nom@entreprise.fr", autocomplete: "email", inputmode: "email" }),
    mdp: champTexte("Mot de passe", { type: "password", autocomplete: "current-password", placeholder: "8 caractères au moins" }),
    poste: { el: h("label", { class: "champ" }, h("span", null, "Votre poste")), i: null }
  };
  // Le poste : choisi à l'arrivée. En rejoignant, l'encadrement attend la confirmation de l'administrateur.
  const preparerPoste = () => {
    const avant = champs.poste.i ? champs.poste.i.value : choix === "creer" ? "directeur_bu" : "";
    const sel = selectPoste(avant, { vide: choix === "rejoindre" ? "Choisissez votre poste" : null, aria: "Votre poste",
      libelleEncadrement: choix === "rejoindre" ? "Encadrement, confirmé par l'administrateur" : "Encadrement" });
    if (champs.poste.i) champs.poste.i.replaceWith(sel); else champs.poste.el.appendChild(sel);
    champs.poste.i = sel;
  };
  const textes = { connexion: ["Se connecter", "Avec votre e-mail et votre mot de passe."],
    rejoindre: ["Rejoindre", "Avec le code ou le lien d'invitation reçu d'un membre de l'équipe."],
    creer: ["Créer l'espace", "Vous en serez l'administrateur ; vous inviterez ensuite l'équipe avec un lien."] };
  const dessiner = () => {
    vider(seg);
    // Créer un espace : seulement pour une première installation (adresse #creer-espace) ; le serveur refuse s'il en existe un.
    seg.hidden = choix === "creer";
    Object.keys(textes).filter((k) => k !== "creer").forEach((k) => seg.appendChild(h("button", { type: "button", "aria-pressed": String(k === choix), onclick: () => { choix = k; dessiner(); } }, textes[k][0])));
    vider(zone);
    const liste = choix === "connexion" ? ["email", "mdp"] : choix === "rejoindre" ? ["code", "nom", "poste", "email", "mdp"] : ["nomEspace", "nom", "poste", "email", "mdp"];
    if (choix !== "connexion") preparerPoste();
    champs.mdp.i.autocomplete = choix === "connexion" ? "current-password" : "new-password";
    ajouter(zone, [h("p", { class: "aide" }, textes[choix][1]), liste.map((k) => champs[k].el)]);
    const b = $("#dialogue .actions .btn-plein");
    if (b) b.textContent = fr(textes[choix][0]);
    const premier = liste.map((k) => champs[k].i).find((i) => !i.value);
    if (premier) setTimeout(() => premier.focus(), 30);
  };
  dessiner();
  const valeur = (k) => champs[k].i.value.trim();
  const verifier = () => {
    if (choix === "creer" && !valeur("nomEspace")) return "Donnez un nom à l'espace.";
    if (choix === "rejoindre" && valeur("code").replace(/[^A-Za-z0-9]/g, "").length !== 12) return "Le code d'invitation compte 12 caractères.";
    if (choix !== "connexion" && !valeur("nom")) return "Indiquez votre prénom.";
    if (choix === "rejoindre" && !champs.poste.i.value) return "Choisissez votre poste.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valeur("email"))) return "Cette adresse e-mail n'est pas valide.";
    if (choix !== "connexion" && champs.mdp.i.value.length < 8) return "Le mot de passe doit faire au moins 8 caractères.";
    if (!champs.mdp.i.value) return "Indiquez votre mot de passe.";
    return null;
  };
  let resultat = null;
  const agir = async () => {
    const email = valeur("email").toLowerCase(), mdp = champs.mdp.i.value;
    let idVoulu = "";
    if (choix === "creer") {
      const r = await appelCompte({ action: "creer", nomEspace: valeur("nomEspace"), nom: valeur("nom"), email, motDePasse: mdp });
      idVoulu = r.espace.id;
    } else if (choix === "rejoindre") {
      const r = await appelCompte({ action: "rejoindre", code: valeur("code"), nom: valeur("nom"), email, motDePasse: mdp });
      idVoulu = r.espace.id;
    }
    const liste = await connecterCompte(email, mdp);
    if (!liste.length) return "Ce compte ne fait partie d'aucun espace. Rejoignez celui de votre équipe avec son code.";
    resultat = { liste, idVoulu, poste: choix !== "connexion" && champs.poste.i ? champs.poste.i.value : "" };
    return null;
  };
  const ok = await dialogue("Espace d'équipe", h("div", { style: { display: "grid", gap: "14px" } },
    h("p", null, "Partagez les prospects, les appels, les qualifications, les campagnes et l'agenda : chacun voit en direct ce que font les autres, et personne n'appelle deux fois la même entreprise."),
    seg, zone,
    h("p", { class: "aide" }, "Le domicile exact d'un commercial reste sur l'appareil où il est saisi : l'équipe n'en voit que la commune.")),
    [{ texte: "Annuler", valeur: false }, { texte: textes[choix][0], valeur: true, classe: "btn-plein", verifier, agir }]);
  champs.mdp.i.value = "";
  if (!ok || !resultat) return;
  await entrerDansEspace(await choisirEspace(resultat.liste, resultat.idVoulu || ancienEspace), ancienEspace);
  if (resultat.poste && partage.espace && resultat.poste !== partage.espace.poste) {
    try { await choisirMonPoste(resultat.poste); } catch (e) { toast("Votre poste n'a pas pu être enregistré : choisissez-le dans l'espace d'équipe.", "erreur"); }
  }
  await rejoindreEquipeInvitee();
}
async function ouvrirEspaceConnecte(vers) {
  try { await actualiserMembres(); } catch (e) { gererErreurPartage(e); }
  if (!partage.espace) return;
  // Venu pour inviter : le lien est tout de suite sous les yeux, même sur un petit écran.
  if (vers === "inviter") setTimeout(() => { const z = $("#inviter-equipe"), b = z && $(".btn-plein", z); if (b) { z.scrollIntoView({ block: "center" }); b.focus({ preventScroll: true }); } }, 120);
  const esp = partage.espace, admin = esp.role === "admin";
  const statutTexte = () => {
    const n = partage.sortants.size;
    if (partage.statut === "hors-ligne") return "Hors réseau" + (n ? " : " + pluriel(n, "changement attend", "changements attendent") + " le retour du réseau." : ".");
    if (partage.statut === "session") return "La session a expiré : reconnectez-vous.";
    if (partage.statut === "erreur") return "Souci de synchronisation : " + partage.message;
    if (n) return pluriel(n, "changement en cours d'envoi", "changements en cours d'envoi") + ".";
    return "À jour" + (partage.derniere ? ", " + ilYa(partage.derniere + partage.decalage) : "") + ".";
  };
  const choix = await dialogue("Espace « " + esp.nom + " »", (fermer) => {
    const monNomChamp = h("input", { class: "saisie", value: monNom(), maxlength: 60, "aria-label": "Votre prénom dans l'espace" });
    const gerant = estGerant();
    // Mon poste : libre pour l'administrateur ; pour les autres, terrain, VAD et appels tout de suite, l'encadrement sur demande.
    const zonePoste = h("div");
    const dessinerMonPoste = () => {
      vider(zonePoste);
      const p = posteInfo(esp.poste);
      if (!admin && p && p.gerant) {
        ajouter(zonePoste, h("div", { class: "champ" }, h("span", null, "Votre poste"), h("b", { style: { fontWeight: 600 } }, p.nom),
          h("p", { class: "aide" }, "Il se change avec l'administrateur de l'espace.")));
        return;
      }
      const sel = selectPoste(esp.poste, { vide: esp.poste ? null : "Choisissez votre poste", aria: "Votre poste", libelleEncadrement: admin ? "Encadrement" : "Encadrement, confirmé par l'administrateur" });
      sel.addEventListener("change", async () => {
        if (!sel.value) return;
        sel.disabled = true;
        try { await choisirMonPoste(sel.value); }
        catch (e) { toast(e.message || "Le poste n'a pas changé.", "erreur"); }
        dessinerMonPoste();
      });
      ajouter(zonePoste, h("label", { class: "champ" }, h("span", null, "Votre poste"), sel,
        esp.posteDemande && !admin ? h("p", { class: "aide" }, "Demande en attente : " + nomPoste(esp.posteDemande) + ".")
          : h("p", { class: "aide" }, "L'encadrement lance les campagnes et règle l'équipe ; les IC et les téléprospecteurs appellent, prennent les rendez-vous et suivent leurs chiffres.")));
    };
    dessinerMonPoste();
    const demandes = partage.membres.filter((m) => m.poste_demande && gereMembre(m)).length;
    const org = partage.org, monEquipe = equipeOrg(esp.equipe);
    const resume = [pluriel(partage.membres.length, "membre"), org.regions.length ? pluriel(org.regions.length, "région") : "", org.equipes.length ? pluriel(org.equipes.length, "équipe") : "",
      demandes ? pluriel(demandes, "demande de poste", "demandes de poste") : ""].filter(Boolean).join(", ");
    const invitation = admin || gerant ? h("div", { class: "bloc", id: "inviter-equipe" }, h("h3", { class: "titre-section" }, "Inviter l'équipe"),
      h("p", { class: "aide" }, "Envoyez ce lien à vos collègues (Teams, SMS, e-mail) : ils choisissent leur mot de passe et leur poste, puis arrivent dans l'espace. Le code seul fonctionne aussi."),
      h("p", { class: "code-invitation" }, codeLisible(esp.code)),
      h("div", { class: "actions" },
        h("button", { class: "btn btn-plein btn-petit", type: "button", onclick: async () => { toast((await copierTexte(lienInvitation(esp.code))) ? "Lien d'invitation copié." : lienInvitation(esp.code)); } }, icone("lien"), "Copier le lien d'invitation"),
        navigator.share ? h("button", { class: "btn btn-petit", type: "button", onclick: () => navigator.share({ title: "Espace d'équipe " + esp.nom, text: "Rejoignez l'espace « " + esp.nom + " » sur " + NOM_OUTIL + " :", url: lienInvitation(esp.code) }).catch(() => {}) }, "Partager") : null,
        admin ? h("button", { class: "btn btn-petit", type: "button", onclick: () => fermer({ action: "code" }) }, "Nouveau code") : null)) : null;
    // Le nom de l'espace : l'administrateur le change pour toute l'équipe.
    const nomEspaceChamp = admin ? h("input", { class: "saisie", value: esp.nom, maxlength: 80, "aria-label": "Nom de l'espace" }) : null;
    return h("div", { style: { display: "grid", gap: "16px" } },
      h("p", { class: "alerte " + (["erreur", "session"].includes(partage.statut) ? "rouge" : partage.statut === "hors-ligne" ? "" : "bleue") }, icone(partage.statut === "hors-ligne" ? "info" : "groupe"), h("span", null, statutTexte())),
      admin ? h("label", { class: "champ" }, h("span", null, "Nom de l'espace"), h("div", { style: { display: "flex", gap: "8px" } }, nomEspaceChamp,
        h("button", { class: "btn btn-petit", type: "button", onclick: () => { const n = nomEspaceChamp.value.trim(); if (n && n !== esp.nom) fermer({ action: "renommer", nom: n }); } }, "Renommer"))) : null,
      h("label", { class: "champ" }, h("span", null, "Votre prénom dans l'espace"), h("div", { style: { display: "flex", gap: "8px" } }, monNomChamp,
        h("button", { class: "btn btn-petit", type: "button", onclick: () => { const n = monNomChamp.value.trim(); if (n && n !== monNom()) fermer({ action: "nom", nom: n }); } }, "Enregistrer"))),
      zonePoste,
      h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Organisation"),
        h("p", { class: "aide" }, resume + ". " + (monEquipe ? "Votre équipe : « " + monEquipe.nom + " »" + (regionOrg(monEquipe.region) ? ", " + regionOrg(monEquipe.region).nom : "") + "." : "Vous n'êtes dans aucune équipe.")),
        h("div", { class: "actions", style: { justifyContent: "flex-start" } }, h("button", { class: "btn btn-petit" + (demandes ? " btn-plein" : ""), type: "button", onclick: () => fermer({ action: "organisation" }) },
          icone("groupe"), gerant ? "Régions, équipes et postes" : "Voir l'organisation"))),
      invitation);
  }, [{ texte: "Se déconnecter", valeur: { action: "deconnexion" }, classe: "btn-danger" }, { texte: "Mot de passe", valeur: { action: "motdepasse" } },
    { texte: "Synchroniser", valeur: { action: "synchro" } }, { texte: "Fermer", valeur: null, classe: "btn-plein" }]);
  if (!choix) return;
  try {
    switch (choix.action) {
      case "organisation": return ouvrirOrganisation();
      case "deconnexion": return seDeconnecter();
      case "motdepasse": return changerMotDePasse();
      case "synchro":
        await partageEnvoyer(); await partageTirer();
        toast(partage.statut === "ok" ? "L'espace est à jour." : "Synchronisation : " + (partage.message || "réessayez dans un instant."));
        return;
      case "renommer":
        await appelRpc("renommer_espace", { p_espace: esp.id, p_nom: choix.nom });
        esp.nom = choix.nom; sauverPartage(); indiquerPartage();
        toast("L'espace s'appelle maintenant « " + choix.nom + " ».");
        break;
      case "nom":
        await appelRpc("changer_mon_nom", { p_espace: esp.id, p_nom: choix.nom });
        esp.nomMembre = choix.nom; sauverPartage();
        toast("Votre prénom est maintenant « " + choix.nom + " ».");
        break;
      case "code": {
        const ok = await dialogue("Changer le code d'invitation ?", h("p", null, "L'ancien code et l'ancien lien ne fonctionneront plus. Les membres actuels restent dans l'espace."),
          [{ texte: "Annuler", valeur: false }, { texte: "Changer le code", valeur: true, classe: "btn-plein" }]);
        if (ok) { esp.code = await appelRpc("nouveau_code", { p_espace: esp.id }); sauverPartage(); toast("Nouveau code : " + codeLisible(esp.code) + "."); }
        break;
      }
    }
  } catch (e) { toast(e.message, "erreur"); }
  return ouvrirEspaceConnecte();
}
// Ce que la direction fait d'un membre : l'administration, un mot de passe provisoire, le retrait de l'espace.
async function actionMembre(action, m) {
  try {
    switch (action) {
      case "admin": case "membre":
        await appelRpc("changer_role", { p_espace: partage.espace.id, p_utilisateur: m.id, p_role: action });
        toast(m.nom + (action === "admin" ? " est administrateur." : " n'est plus administrateur."));
        return true;
      case "retirer": {
        const ok = await dialogue("Retirer " + m.nom + " de l'espace ?", h("p", null, "Il ne verra plus les données de l'équipe. Ses appels et rendez-vous passés restent dans l'espace."),
          [{ texte: "Annuler", valeur: false }, { texte: "Retirer", valeur: true, classe: "btn-danger" }]);
        if (ok) { await appelRpc("retirer_membre", { p_espace: partage.espace.id, p_utilisateur: m.id }); toast(m.nom + " ne fait plus partie de l'espace."); }
        return true;
      }
      case "mdp": {
        const ok = await dialogue("Remettre un mot de passe à " + m.nom + " ?", h("p", null, "Son mot de passe actuel ne fonctionnera plus. Vous recevez un mot de passe provisoire à lui transmettre."),
          [{ texte: "Annuler", valeur: false }, { texte: "Remettre un mot de passe", valeur: true, classe: "btn-plein" }]);
        if (!ok) return false;
        const r = await appelCompte({ action: "reinitialiser", espace: partage.espace.id, utilisateur: m.id }, true);
        await dialogue("Mot de passe provisoire de " + m.nom, h("div", { style: { display: "grid", gap: "10px" } },
          h("p", null, "Transmettez-le de vive voix ou par message privé. " + m.nom + " pourra le changer une fois connecté (« Mot de passe » dans l'espace d'équipe)."),
          h("p", { class: "code-invitation" }, r.motDePasse),
          h("div", { class: "actions", style: { justifyContent: "flex-start" } }, h("button", { class: "btn btn-petit", type: "button", onclick: async () => toast((await copierTexte(r.motDePasse)) ? "Mot de passe copié." : r.motDePasse) }, icone("copier"), "Copier"))),
          [{ texte: "C'est noté", valeur: true, classe: "btn-plein" }]);
        return true;
      }
    }
  } catch (e) { toast(e.message, "erreur"); }
  return false;
}
async function changerMotDePasse() {
  const n1 = h("input", { class: "saisie", type: "password", autocomplete: "new-password", "aria-label": "Nouveau mot de passe", placeholder: "8 caractères au moins" });
  const n2 = h("input", { class: "saisie", type: "password", autocomplete: "new-password", "aria-label": "Confirmer le nouveau mot de passe" });
  const ok = await dialogue("Changer mon mot de passe", h("div", { style: { display: "grid", gap: "12px" } },
    h("label", { class: "champ" }, h("span", null, "Nouveau mot de passe"), n1), h("label", { class: "champ" }, h("span", null, "Le même, une seconde fois"), n2)),
    [{ texte: "Annuler", valeur: false }, { texte: "Changer", valeur: true, classe: "btn-plein",
      verifier: () => n1.value.length < 8 ? "Le mot de passe doit faire au moins 8 caractères." : n1.value !== n2.value ? "Les deux saisies ne sont pas identiques." : null,
      agir: async () => { await appelAuth("user", { password: n1.value }, "PUT", await jetonValide()); return null; } }]);
  n1.value = ""; n2.value = "";
  if (ok) toast("Mot de passe changé.");
}

/* ---------- Au démarrage ---------- */
async function chargerPartage() {
  const g = await stock.lire("partage");
  if (g && g.session) {
    partage.session = g.session; partage.espace = g.espace || null; partage.curseur = g.curseur || null;
    partage.decalage = g.decalage || 0; partage.membres = g.membres || []; partage.derniere = g.derniere || 0;
    if (g.org && Array.isArray(g.org.regions) && Array.isArray(g.org.equipes)) partage.org = g.org;
    partage.typesConnus = g.typesConnus || "";
    if (g.agendas && typeof g.agendas === "object") Object.entries(g.agendas).forEach(([k, v]) => { if (v && +v.lu) partage.agendas.set(k, { lu: +v.lu, par: v.par || "" }); });
  }
  const s = await stock.lire("partage-sortants");
  if (Array.isArray(s)) s.forEach((x) => { if (x && x.type && x.cle) partage.sortants.set(x.type + "|" + x.cle, x); });
  perimetre.cle = (await stock.lire("perimetre")) || "";
}
let partagePret = false;
function preparerPartage() {
  if (partagePret) return;
  partagePret = true;
  const b = $("#b-equipe");
  if (b) b.addEventListener("click", () => ouvrirEspace());
  indiquerPartage(partage.espace ? "ok" : "");
  setInterval(() => { if (partageActif() && document.visibilityState === "visible") partageTirer(); }, 20000);
  setInterval(() => { if (partageActif() && document.visibilityState === "visible") actualiserMembres().catch(() => {}); }, 60000);
  setInterval(() => {
    if (!partageActif() || !partage.monVerrou) return;
    const v = partage.verrous.get(partage.monVerrou);
    if (v) { v.jusqua = horloge() + DUREE_VERROU; partageNoter("verrou", partage.monVerrou); }
  }, 60000);
  setInterval(() => { let change = false; partage.verrous.forEach((v, k) => { if (v.par !== monId() && v.jusqua <= horloge()) { partage.verrous.delete(k); change = true; } }); if (change && appPrete) recalculer("etat"); }, 15000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && partageActif()) { partageTirer(); partageEnvoyer(); if (!direct.ws) direct.ouvrir(); } });
  window.addEventListener("online", () => { if (partageActif()) { partageEnvoyer(); partageTirer(); direct.ouvrir(); } });
  window.addEventListener("offline", () => { if (partageActif()) indiquerPartage("hors-ligne", "Pas de réseau."); });
  window.addEventListener("pagehide", () => {
    // Libérer l'entreprise en cours d'appel, et envoyer ce qui attend encore, sans retenir la page.
    if (!partageActif()) return;
    if (partage.monVerrou) { partage.verrous.set(partage.monVerrou, { par: monId(), nom: monNom(), jusqua: 0 }); partageNoter("verrou", partage.monVerrou); partage.monVerrou = null; }
    const lot = Array.from(partage.sortants.values()).slice(0, 40);
    if (!lot.length || !partage.session) return;
    try {
      fetch(SERVEUR.url + "/rest/v1/rpc/envoyer", { method: "POST", keepalive: true,
        headers: { apikey: SERVEUR.cle, Authorization: "Bearer " + partage.session.access, "Content-Type": "application/json" },
        body: JSON.stringify({ p_espace: partage.espace.id, p_objets: lot.map((s) => ({ type: s.type, cle: s.cle, donnees: s.donnees, temps: s.temps })) }) });
    } catch (e) { /* rien */ }
  });
}
// Une version qui lit de nouveaux types d'objets (vues, périmètres…) reprend l'espace depuis le début, une fois :
// l'ancienne version les avait reçus sans les lire, et le curseur était passé dessus.
function typesLus() { return Object.keys(APPLIQUER).sort().join(","); }
function verifierTypesConnus() {
  const sig = typesLus();
  if (partage.typesConnus === sig) return;
  if (partage.curseur) partage.curseur = null;
  partage.typesConnus = sig;
  sauverPartage();
}
async function reprendrePartage() {
  if (!partageActif()) return;
  verifierTypesConnus();
  direct.ouvrir();
  partageEnvoyer();
  await partageTirer();
  actualiserMembres().then(() => setTimeout(inviterAChoisirPoste, 1500)).catch(() => {});
}
// Un lien d'invitation : #rejoindre=CODE dans l'adresse.
function codeInvitationDeLAdresse() {
  const m = /[#&]rejoindre=([A-Za-z0-9-]{12,20})/.exec(location.hash || "");
  if (!m) return "";
  const e = /[#&]equipe=([0-9a-f-]{36})/i.exec(location.hash || "");
  equipeInvitation = e ? e[1].toLowerCase() : "";
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* rien */ }
  return m[1].replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}
