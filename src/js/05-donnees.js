/* Les données : les prospects importés et leur état (statut, note, rappel, secteur, appels), les filtres, la zone,
   les campagnes de phoning, l'équipe et les rendez-vous. */

const STATUTS = [
  { code: "", nom: "À appeler", var: "--bleu" },
  { code: "injoignable", nom: "Pas joignable", var: "--orange" },
  { code: "rappeler", nom: "À rappeler", var: "--violet" },
  { code: "rdv", nom: "RDV pris", var: "--vert" },
  { code: "refus", nom: "Pas intéressé", var: "--gris" },
  { code: "opposition", nom: "Ne plus appeler", var: "--rouge" },
  { code: "client", nom: "Déjà client", var: "--indigo" }
];
STATUTS.forEach((s) => { LIBELLES_STATUT[normaliser(s.nom)] = s.code; });
const statutDe = (code) => STATUTS.find((s) => s.code === (code || "")) || STATUTS[0];
// Les statuts qui sortent une entreprise des listes, sauf si on les demande.
const STATUTS_FERMES = ["opposition", "client"];
// Une issue d'appel où quelqu'un a répondu.
const JOINTS = ["rappeler", "rdv", "refus", "opposition", "client"];
// Une issue qui clôt la prospection au téléphone.
const ISSUES_FINALES = ["rdv", "refus", "opposition", "client"];

const SECTIONS = { A: "Agriculture, sylviculture et pêche", B: "Industries extractives", C: "Industrie manufacturière", D: "Électricité, gaz, vapeur",
  E: "Eau, assainissement, déchets", F: "Construction", G: "Commerce, réparation automobile", H: "Transports et entreposage", I: "Hébergement et restauration",
  J: "Information et communication", K: "Finance et assurance", L: "Activités immobilières", M: "Activités spécialisées, scientifiques et techniques",
  N: "Services administratifs et de soutien", O: "Administration publique", P: "Enseignement", Q: "Santé humaine et action sociale",
  R: "Arts, spectacles et loisirs", S: "Autres activités de services", T: "Ménages employeurs", U: "Activités extra-territoriales" };
const DIVISIONS = [[1, 3, "A"], [5, 9, "B"], [10, 33, "C"], [35, 35, "D"], [36, 39, "E"], [41, 43, "F"], [45, 47, "G"], [49, 53, "H"], [55, 56, "I"], [58, 63, "J"],
  [64, 66, "K"], [68, 68, "L"], [69, 75, "M"], [77, 82, "N"], [84, 84, "O"], [85, 85, "P"], [86, 88, "Q"], [90, 93, "R"], [94, 96, "S"], [97, 98, "T"], [99, 99, "U"]];
function sectionDe(naf) {
  const d = parseInt(String(naf || "").slice(0, 2), 10);
  if (!isFinite(d)) return "";
  const x = DIVISIONS.find((r) => d >= r[0] && d <= r[1]);
  return x ? x[2] : "";
}
const EFFECTIFS = [["0", "Sans salarié"], ["1-9", "1 à 9"], ["10-49", "10 à 49"], ["50+", "50 et plus"], ["?", "Non renseigné"]];
function groupeEffectif(t) {
  const s = normaliser(t);
  if (!s || /non renseign|inconnu/.test(s)) return "?";
  if (/sans salari|^0\b|aucun/.test(s)) return "0";
  const n = parseInt((s.match(/\d+/) || [])[0], 10);
  if (!isFinite(n)) return "?";
  return n === 0 ? "0" : n < 10 ? "1-9" : n < 50 ? "10-49" : "50+";
}
function departementDe(p) {
  if (p.insee) return /^97/.test(p.insee) ? p.insee.slice(0, 3) : p.insee.slice(0, 2);
  if (p.cp) return /^97/.test(p.cp) ? p.cp.slice(0, 3) : /^20/.test(p.cp) ? (Number(p.cp) < 20200 ? "2A" : "2B") : p.cp.slice(0, 2);
  return "";
}
const AGES = [[3, "3 mois"], [6, "6 mois"], [12, "1 an"], [24, "2 ans"]];
function rangTemps(t) {
  const s = normaliser(t);
  if (!s) return null;
  if (/^moins/.test(s)) return 0;
  const m = /(\d+)\s*(h|min)?\s*(\d+)?/.exec(s);
  if (!m) return null;
  return m[2] === "h" ? Number(m[1]) * 60 + Number(m[3] || 0) : Number(m[1]);
}
function tranchesDuFichier() {
  const vues = new Map();
  etat.prospects.forEach((p) => { if (p.tempsRoute && !vues.has(p.tempsRoute)) vues.set(p.tempsRoute, p.rangTemps); });
  return Array.from(vues.entries()).sort((a, b) => (a[1] ?? 999) - (b[1] ?? 999)).map((x) => x[0]);
}

const etat = {
  prospects: [], parId: new Map(), etats: {}, imports: [], exemple: false,
  prioritaires: null,   // { nom, codes: [] } : des communes (codes INSEE) à travailler d'abord
  exclusions: null,     // { nom, sirens: [], sirets: [], noms: [] } : des entreprises à ne pas appeler
  filtres: null, zone: null, selection: [], groupes: null, couleur: "statut", tri: "priorite",
  campagnes: [],        // { id, nom, creeLe, objectif, appelants: [], facon, ids: [], attribution: { id: appelant } }
  rdvs: [],             // { id, type, date, heure, duree, commercial, prospectId, titre, adresse, cp, ville, tel, lat, lon, note, statut, source, campagne }
  equipe: { commerciaux: [], appelants: [] },  // commerciaux : { id, nom, agence, domicile ({ label, lat, lon }), habituel, debut, fin }
  journees: {},         // « commercial|AAAA-MM-JJ » : { depart: "agence" ou "domicile", retour: idem }, le choix d'une journée
  agenda: { commercial: "", date: "" }
};
function filtresVides() {
  return { texte: "", age: null, niveau: "", coord: "", statuts: [], sections: [], effectifs: [], departements: [], communes: [], tranches: [], prioritaires: false, masquer: true, groupe: "", rappels: false, campagne: "", responsable: "", horsPerimetre: false };
}
etat.filtres = filtresVides();
const ecouteurs = new Set();
function quandChange(fn) { ecouteurs.add(fn); }
let calculEnAttente = 0, raisonsEnAttente = new Set();
function recalculer(raison) {
  raisonsEnAttente.add(raison || "filtres");
  cancelAnimationFrame(calculEnAttente);
  calculEnAttente = requestAnimationFrame(() => {
    const raisons = raisonsEnAttente;
    raisonsEnAttente = new Set();
    majSelectionPerimetre();
    etat.selection = etat.prospects.filter(passe);
    trier(etat.selection);
    ecouteurs.forEach((fn) => fn(raisons));
  });
}

function etatDe(p) { return etat.etats[p.id] || {}; }
function exclu(p) {
  const x = etat.exclusions;
  if (!x) return false;
  if (p.siret && x.sirets.includes(p.siret)) return true;
  if (p.siren && x.sirens.includes(p.siren)) return true;
  return x.noms.includes(normaliser(p.nom) + "|" + (p.cp || "")) || x.noms.includes(normaliser(p.nom) + "|");
}
// Les registres écrivent tout en capitales : à l'écran, un nom se lit mieux comme on l'écrirait. Les sigles gardent leurs capitales.
const SIGLES = new Set(["SAS", "SASU", "SARL", "EURL", "SCI", "SA", "SNC", "SELARL", "SELAS", "SELASU", "EI", "EIRL", "GAEC", "EARL", "SCEA", "SCM", "SCP", "GIE", "BTP", "TP", "VTC", "ZA", "ZI", "II", "III", "IV", "IT", "RH", "DJ", "TV"]);
const PETITS_MOTS = new Set(["de", "du", "des", "la", "le", "les", "et", "a", "à", "au", "aux", "en", "sur", "sous", "chez", "pour", "par", "un", "une", "ou"]);
function nomLisible(t) {
  t = String(t || "").trim();
  if (t.length < 4 || t !== t.toLocaleUpperCase("fr") || !/[A-ZÀ-Ý]{4}/.test(t)) return t;
  let premier = true;
  return t.replace(/[A-ZÀ-ÝŒÆ0-9]+/g, (m, i) => {
    const debut = premier, bas = m.toLocaleLowerCase("fr");
    premier = false;
    if (SIGLES.has(m) || /\d/.test(m) || (m.length <= 4 && !/[AEIOUYÀ-Ý]/.test(m) && m.length > 1)) return m;
    // « L'ATELIER », « D'ARGENT » : l'article élidé en minuscule, sauf en tête.
    if (m.length === 1) return /^['’]/.test(t.slice(i + 1)) && !debut ? bas : m;
    if (!debut && PETITS_MOTS.has(bas)) return bas;
    return m.charAt(0) + bas.slice(1);
  });
}
// Une adresse, elle aussi telle qu'on l'écrirait : « 5 rue des Essais », pas « 5 RUE DES ESSAIS ».
const VOIES = /(^|\d\s*(?:bis|ter|quater|[a-d])?,?\s+)(Rue|Avenue|Boulevard|Place|Chemin|Route|Impasse|All[ée]e|Quai|Square|Cours|Passage|Sentier|R[ée]sidence|Lotissement|Zone|Parc|Villa|Hameau|Promenade|Esplanade|Faubourg|Sente|Ruelle)(?=\s)/gi;
function adresseLisible(t) { t = String(t || ""); const l = nomLisible(t); return l === t ? t : l.replace(VOIES, (m, avant, voie) => avant.replace(/bis|ter|quater/i, (x) => x.toLowerCase()) + voie.toLocaleLowerCase("fr")); }
function adresseDe(x) {
  const rue = adresseLisible(x.adresse), lieu = [x.cp, nomLisible(x.ville)].filter(Boolean).join(" ");
  // La commune manque parfois à l'adresse importée : on l'ajoute, sauf si le code postal ou son nom y est déjà.
  return !rue ? lieu : !x.ville || (x.cp && rue.includes(x.cp)) || normaliser(rue).includes(normaliser(x.ville)) ? rue : rue + ", " + lieu;
}
// Le titre d'un rendez-vous, tel qu'on l'écrirait : les exports et la copie pour le CRM gardent le nom du registre.
function titreRdv(r) { return nomLisible(r.titre) || "Rendez-vous"; }
function nomAffiche(p) {
  const brut = p.enseigne && normaliser(p.enseigne) !== normaliser(p.nom) ? p.enseigne : p.nom;
  if (p._brut !== brut) { p._brut = brut; p._lisible = nomLisible(brut); }
  return p._lisible;
}

// Ce qui se calcule une fois par entreprise : secteur, département, commune, âge, priorité et ses raisons.
function enrichir(p) {
  p.section = sectionDe(p.naf);
  p.famille = familleDe(p.naf);
  p.effectifG = groupeEffectif(p.effectif);
  p.dep = departementDe(p);
  p.cleCommune = p.insee || (p.cp + "|" + normaliser(p.ville));
  p.mois = p.creation ? moisDepuis(p.creation) : null;
  // Une date de création à venir : l'activité démarre bientôt (souvent le 1er janvier). Elle compte comme toute récente.
  p.aVenir = !!(p.creation && p.creation > aujourdhui());
  if (p.aVenir) p.mois = 0;
  p.rangTemps = rangTemps(p.tempsRoute);
  p.cherche = normaliser([p.nom, p.enseigne, p.activite, p.dirigeant, p.ville, p.cp, p.siren, p.naf].join(" "));
  noter(p);
}
function noter(p) {
  let s = 0;
  const r = [];
  const m = p.mois;
  if (m !== null) {
    if (p.aVenir) { s += 25; r.push("une activité qui démarre le " + dateTexte(p.creation)); }
    else if (m < 3) { s += 25; r.push("créée il y a moins de 3 mois"); }
    else if (m < 6) { s += 21; r.push("créée il y a moins de 6 mois"); }
    else if (m < 12) { s += 16; r.push("créée il y a moins d'un an"); }
    else if (m < 24) { s += 10; r.push("créée il y a moins de 2 ans"); }
    else s += 3;
  }
  const sg = normaliser(p.signes);
  if (p.enseigne || /enseigne/.test(sg)) { s += 12; r.push("une enseigne, donc un commerce ou un local"); }
  if (/salari/.test(sg) || p.effectifG === "1-9" || p.effectifG === "10-49" || p.effectifG === "50+") { s += 12; r.push("des salariés"); }
  if (/local ouvert/.test(sg)) { s += 10; r.push("un local ouvert récemment"); }
  if (/demenagement recent|nouvel etablissement|premiers salaries/.test(sg)) { s += 8; r.push("un changement récent : déménagement, nouveau site ou premiers salariés"); }
  if (/offre possible jusqu.au (\d{1,2}) (\S+) (\d{4})/.test(sg)) { s += 6; r.push("une offre encore possible"); }
  if (p.tel) { s += 15; r.push("un téléphone connu"); }
  else if (p.mail || p.site) { s += 5; r.push("un mail ou un site connu"); }
  if (p.prioritaire) { s += 15; r.push("une commune prioritaire"); }
  if (/ecarte d.habitude|deja suivie|deja transmise|ne veut plus/.test(sg)) { s -= 25; r.push("un profil écarté d'habitude, ou déjà pris"); }
  if (numeroDouteux(p)) { s -= 25; r.push("un numéro qui ne répond jamais, à corriger"); }
  p.score = Math.max(0, Math.min(100, s));
  // Les règles donnent la note de départ ; les appels de l'équipe la corrigent dès qu'il y en a assez (05e-intelligence.js).
  appliquerApprentissage(p);
  p.niveau = p.score >= 50 ? "haute" : p.score >= 30 ? "moyenne" : "basse";
  p.raisons = r;
}
function marquerPrioritaires() {
  const codes = new Set(etat.prioritaires ? etat.prioritaires.codes : []);
  etat.prospects.forEach((p) => { p.prioritaire = !!(p.insee && codes.has(p.insee)); noter(p); });
}

function passe(p) {
  const f = etat.filtres, e = etatDe(p);
  // Le périmètre de l'équipe (ou celui que l'encadrement a choisi) ; « hors périmètre » montre ce qu'aucune équipe ne couvre.
  if (f.horsPerimetre) { if (equipesDuProspect(p).length) return false; }
  else if (selectionPerimetre && !dansLaSelectionDuPerimetre(p)) return false;
  if (f.masquer && (STATUTS_FERMES.includes(e.statut) || exclu(p))) return false;
  if (f.statuts.length && !f.statuts.includes(e.statut || "")) return false;
  if (f.rappels && !(e.statut === "rappeler" && e.rappel && e.rappel <= aujourdhui())) return false;
  if (f.age && (p.mois === null || p.mois >= f.age)) return false;
  if (f.niveau === "haute" && p.niveau !== "haute") return false;
  if (f.niveau === "moyenne" && p.niveau === "basse") return false;
  if (f.coord === "tel" && !p.tel) return false;
  if (f.coord === "contact" && !p.tel && !p.mail && !p.site) return false;
  if (f.coord === "sanstel" && p.tel) return false;
  if (f.sections.length && !f.sections.includes(p.section)) return false;
  if (f.effectifs.length && !f.effectifs.includes(p.effectifG)) return false;
  if (f.departements.length && !f.departements.includes(p.dep)) return false;
  if (f.communes.length && !f.communes.includes(p.cleCommune)) return false;
  if (f.tranches.length && !f.tranches.includes(p.tempsRoute || "")) return false;
  if (f.prioritaires && !p.prioritaire) return false;
  if (f.groupe && (e.groupe || "") !== f.groupe) return false;
  if (f.responsable && (f.responsable === "moi" ? (e.responsable || "") !== monId() : f.responsable === "aucun" ? !!e.responsable : (e.responsable || "") !== f.responsable)) return false;
  if (f.campagne) { const c = campagneDe(f.campagne); if (!c || !ensembleCampagne(c).has(p.id)) return false; }
  if (f.texte) { const mots = normaliser(f.texte).split(" "); if (!mots.every((m) => p.cherche.includes(m))) return false; }
  if (etat.zone && !dansZone(p)) return false;
  return true;
}
function nbFiltresActifs() {
  const f = etat.filtres;
  return [f.age, f.niveau, f.coord, f.prioritaires, f.groupe, f.rappels, f.campagne, f.horsPerimetre].filter(Boolean).length
    + [f.statuts, f.sections, f.effectifs, f.departements, f.communes, f.tranches].filter((l) => l.length).length + (f.masquer ? 0 : 1);
}
function dansZone(p) {
  const z = etat.zone;
  if (!z) return true;
  if (p.lat === null) return false;
  if (z.type === "rayon") return km(z.centre[0], z.centre[1], p.lat, p.lon) <= z.km;
  if (!z.geometrie) return true;
  if (z.boite && (p.lat < z.boite[0] || p.lat > z.boite[2] || p.lon < z.boite[1] || p.lon > z.boite[3])) return false;
  return dansGeometrie(p.lat, p.lon, z.geometrie);
}
function distanceCentre(p) {
  const c = etat.zone && etat.zone.centre;
  return c && p.lat !== null ? km(c[0], c[1], p.lat, p.lon) : null;
}
const TRIS = [["priorite", "Priorité"], ["distance", "Distance au centre de la zone"], ["creation", "Les plus récentes"], ["nom", "Nom"], ["ville", "Ville"]];
function trier(l) {
  const t = etat.tri;
  if (t === "distance" && etat.zone && etat.zone.centre) l.sort((a, b) => (distanceCentre(a) ?? 1e9) - (distanceCentre(b) ?? 1e9));
  else if (t === "creation") l.sort((a, b) => (b.creation || "").localeCompare(a.creation || ""));
  else if (t === "nom") l.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  else if (t === "ville") l.sort((a, b) => (a.ville || "").localeCompare(b.ville || "", "fr") || b.score - a.score);
  // Par priorité : ce qu'il reste à prospecter d'abord ; les rendez-vous pris, les refus et les clients ensuite.
  else {
    const fini = new Map(l.map((p) => [p, ISSUES_FINALES.includes(etatDe(p).statut) ? 1 : 0]));
    l.sort((a, b) => fini.get(a) - fini.get(b) || b.score - a.score || (b.creation || "").localeCompare(a.creation || ""));
  }
  return l;
}

/* ---------- L'état d'une entreprise : statut, note, rappel, secteur, journal des appels ---------- */
const enregistrerEtats = plusTard(() => stock.ecrire("etats", etat.etats), 300);
function changerEtat(p, champs) {
  const e = Object.assign({}, etat.etats[p.id] || {}, champs, { maj: new Date().toISOString() });
  Object.keys(e).forEach((k) => { if (e[k] === undefined) delete e[k]; });
  rangerEtat(p.id, e);
  enregistrerEtats();
  partageNoter("etat", p.id, Object.keys(champs).filter((k) => CHAMPS_ETAT.includes(k)).concat("maj"));
  recalculer("etat");
}
// Un rappel est dû : le jour est passé, ou c'est aujourd'hui et l'heure prévue arrive (dix minutes avant).
function rappelDu(e) {
  const auj = aujourdhui();
  if (!e.rappel || e.rappel < auj) return true;
  if (e.rappel > auj) return false;
  return !e.rappelHeure || minutesDe(e.rappelHeure) <= maintenantMinutes() + 10;
}
// Qui appelle : le membre connecté à l'espace d'équipe, sinon l'appelant de la liste.
function appelantActuel(parDefaut) { return (partageActif() && monNom()) || parDefaut || ""; }
// Un appel passé : son issue devient le statut, et il s'inscrit au journal (avec la campagne et l'appelant).
// Renvoie de quoi l'annuler : l'appel sort du journal et la fiche reprend son état d'avant.
function noterAppel(p, issue, ctx) {
  ctx = ctx || {};
  const avant = Object.assign({}, etatDe(p));
  const a = { id: nouvelId("a"), le: new Date().toISOString(), issue: issue, par: appelantActuel(ctx.par), uid: monId(), campagne: ctx.campagne || "" };
  if (ctx.objections && ctx.objections.length) a.objections = ctx.objections.slice();
  const appels = (avant.appels || []).slice(-59).concat([a]);
  const champs = { statut: issue, appels: appels, rappel: issue === "rappeler" ? (ctx.rappel || ajouterJours(aujourdhui(), 1)) : "",
    rappelHeure: issue === "rappeler" ? (ctx.rappelHeure || "") : "" };
  if (ctx.note !== undefined) champs.note = ctx.note;
  partageNoterAppel(p.id, a);
  changerEtat(p, champs);
  noter(p);
  actualiserAnalyseBientot();
  return () => {
    partageNoterAppel(p.id, a, true);
    const retour = { statut: avant.statut || "", rappel: avant.rappel || "", rappelHeure: avant.rappelHeure || "", appels: (etatDe(p).appels || []).filter((x) => x.id !== a.id) };
    if (ctx.note !== undefined) retour.note = avant.note || "";
    changerEtat(p, retour);
  };
}

/* ---------- Les campagnes de phoning ---------- */
const enregistrerCampagnes = plusTard(() => stock.ecrire("campagnes", etat.campagnes), 300);
function campagneDe(id) { return etat.campagnes.find((c) => c.id === id) || null; }
const idsCampagne = new Map();
function ensembleCampagne(c) {
  let s = idsCampagne.get(c.id);
  if (!s || s.taille !== c.ids.length) { s = new Set(c.ids); s.taille = c.ids.length; idsCampagne.set(c.id, s); }
  return s;
}
function appelsDans(e, c) { return (e.appels || []).filter((a) => a.campagne === c.id); }
function idsDe(c, appelant) {
  if (!appelant || c.facon === "partagee") return c.ids;
  return c.ids.filter((id) => (c.attribution[id] || "") === appelant);
}
// Les chiffres d'une campagne, ou d'un appelant dans la campagne.
function statsCampagne(c, appelant) {
  const ids = idsDe(c, appelant);
  const s = { total: 0, appeles: 0, joints: 0, rdv: 0, tentatives: 0, injoignables: 0, rappels: 0, refus: 0, file: 0, rappelsDus: 0 };
  const parAppelant = appelant && c.facon === "partagee";
  for (const id of ids) {
    const p = etat.parId.get(id);
    if (!p) continue;
    s.total++;
    const e = etat.etats[id] || {};
    let a = appelsDans(e, c);
    if (parAppelant) a = a.filter((x) => x.par === appelant);
    s.tentatives += a.length;
    if (a.length) {
      s.appeles++;
      if (a.some((x) => JOINTS.includes(x.issue))) s.joints++;
      if (a.some((x) => x.issue === "rdv")) s.rdv++;
      const der = a[a.length - 1].issue;
      if (der === "injoignable") s.injoignables++;
      if (der === "refus" || der === "opposition") s.refus++;
    }
    if (e.statut === "rappeler") { s.rappels++; if (rappelDu(e)) s.rappelsDus++; }
  }
  s.file = fileAppels(c, appelant).length;
  return s;
}
// La file d'appel : les rappels dus d'abord, puis les jamais appelés (les mieux notés, et ceux que l'heure favorise), puis
// les relances des injoignables (moins de trois essais, pas deux fois le même jour).
function fileAppels(c, appelant) {
  const auj = aujourdhui();
  const rappels = [], neufs = [], relances = [];
  for (const id of idsDe(c, appelant)) {
    const p = etat.parId.get(id);
    if (!p || exclu(p)) continue;
    const e = etat.etats[id] || {};
    if (ISSUES_FINALES.includes(e.statut) || verrouDe(id)) continue;
    if (e.statut === "rappeler") { if (rappelDu(e)) rappels.push(p); continue; }
    const a = appelsDans(e, c), tout = e.appels || [], dernier = tout[tout.length - 1];
    // Appelé sans réponse aujourd'hui, depuis sa fiche ou une autre campagne : on laisse passer la journée.
    if (!a.length) { if (!dernier || dernier.issue !== "injoignable" || !dernier.le || isoLocal(new Date(dernier.le)) < auj) neufs.push(p); continue; }
    const der = a[a.length - 1];
    if (der.issue === "injoignable" && a.length < 3 && isoLocal(new Date(der.le)) < auj) relances.push(p);
  }
  rappels.sort((x, y) => ((etatDe(x).rappel || "") + (etatDe(x).rappelHeure || "")).localeCompare((etatDe(y).rappel || "") + (etatDe(y).rappelHeure || "")) || y.score - x.score);
  // Les meilleurs d'abord, et à note proche ceux qui répondent le mieux à cette heure-ci.
  const heure = new Date(), interet = new Map(), vaut = (p) => { let v = interet.get(p); if (v === undefined) interet.set(p, v = p.score * interetMaintenant(p, analyse(), heure)); return v; };
  neufs.sort((x, y) => vaut(y) - vaut(x) || y.score - x.score);
  relances.sort((x, y) => appelsDans(etatDe(x), c).length - appelsDans(etatDe(y), c).length || vaut(y) - vaut(x));
  return rappels.concat(neufs, relances);
}
// Répartir une liste entre des appelants : par secteur géographique, à part égale de bons prospects, ou en liste partagée.
function repartir(prospects, appelants, facon) {
  const attribution = {};
  if (facon === "partagee" || appelants.length < 2) { prospects.forEach((p) => { attribution[p.id] = appelants.length === 1 ? appelants[0] : ""; }); return attribution; }
  const n = appelants.length;
  if (facon === "secteur") {
    const places = prospects.filter((p) => p.lat !== null), autres = prospects.filter((p) => p.lat === null);
    secteurs(places.map((p) => [p.lat, p.lon]), n).forEach((idx, k) => idx.forEach((i) => { attribution[places[i].id] = appelants[k]; }));
    autres.forEach((p, i) => { attribution[p.id] = appelants[i % n]; });
  } else {
    prospects.slice().sort((a, b) => b.score - a.score).forEach((p, i) => {
      const tour = Math.floor(i / n), r = i % n;
      attribution[p.id] = appelants[tour % 2 ? n - 1 - r : r];
    });
  }
  return attribution;
}
function creerCampagne(o) {
  const c = { id: nouvelId("c"), nom: o.nom, creeLe: new Date().toISOString(), objectif: o.objectif || 0, appelants: o.appelants.slice(), facon: o.facon,
    ids: o.prospects.map((p) => p.id), attribution: repartir(o.prospects, o.appelants, o.facon), description: o.description || "",
    script: o.script || "", questions: o.questions || [], objectifAppels: o.objectifAppels || 0, creePar: monNom(), maj: new Date().toISOString(), equipe: o.equipe || "" };
  if (Array.isArray(o.objections)) c.objections = o.objections;
  etat.campagnes.unshift(c);
  const avant = etat.equipe.appelants.length;
  o.appelants.forEach((a) => { if (!etat.equipe.appelants.includes(a)) etat.equipe.appelants.push(a); });
  if (etat.equipe.appelants.length !== avant) partageNoter("equipe", "appelants");
  partageNoter("campagne", c.id);
  enregistrerCampagnes();
  enregistrerAgenda();
  recalculer("campagnes");
  return c;
}
// Changer une campagne : ses champs partent à l'équipe.
function majCampagne(c, champs) {
  Object.assign(c, champs, { maj: new Date().toISOString() });
  idsCampagne.delete(c.id);
  partageNoter("campagne", c.id, Object.keys(champs).concat("maj"));
  enregistrerCampagnes();
  recalculer("campagnes");
}
function supprimerCampagne(c) {
  etat.campagnes = etat.campagnes.filter((x) => x !== c);
  if (etat.filtres.campagne === c.id) etat.filtres.campagne = "";
  partageSupprimer("campagne", c.id);
  enregistrerCampagnes();
  recalculer("campagnes");
}

/* ---------- L'équipe et les rendez-vous ---------- */
const enregistrerAgenda = plusTard(() => { stock.ecrire("rdvs", etat.rdvs); stock.ecrire("equipe", etat.equipe); stock.ecrire("journees", etat.journees); }, 300);
function commercialDe(id) { return etat.equipe.commerciaux.find((c) => c.id === id) || null; }
function commercialParNom(nom, creer) {
  const n = normaliser(nom);
  if (!n) return null;
  let c = etat.equipe.commerciaux.find((x) => normaliser(x.nom) === n);
  if (!c && creer) {
    c = { id: nouvelId("v"), nom: majuscule(String(nom).trim()), agence: null, domicile: null, habituel: "agence", debut: "08:30", fin: "18:30", maj: new Date().toISOString() };
    etat.equipe.commerciaux.push(c);
    partageNoter("commercial", c.id);
  }
  return c;
}
/* Les lieux d'un commercial : son agence et son domicile. Chaque journée part de l'un et rentre à l'un des deux ;
   sans choix pour ce jour-là, c'est son lieu habituel. */
const LIEUX = [["agence", "Agence"], ["domicile", "Domicile"]];
const lieuDe = (c, type) => (type === "domicile" ? c.domicile : type === "agence" ? c.agence : null) || null;
function lieuHabituel(c) {
  if (c.habituel === "domicile" && c.domicile) return "domicile";
  return c.agence ? "agence" : c.domicile ? "domicile" : "";
}
function choixJournee(c, date) {
  const j = etat.journees[c.id + "|" + date] || {}, defaut = lieuHabituel(c);
  const valable = (t) => (t && lieuDe(c, t) ? t : "");
  const depart = valable(j.depart) || defaut;
  return { depart, retour: valable(j.retour) || depart, choisi: !!(j.depart || j.retour) };
}
function lieuxJournee(c, date) {
  const ch = choixJournee(c, date);
  const avec = (t) => { const l = lieuDe(c, t); return l ? Object.assign({ type: t }, l) : null; };
  return { depart: avec(ch.depart), retour: avec(ch.retour), choix: ch };
}
function changerJournee(c, date, champs) {
  const k = c.id + "|" + date;
  etat.journees[k] = Object.assign({}, etat.journees[k] || {}, champs);
  partageNoter("journee", k);
  enregistrerAgenda();
  recalculer("agenda");
}
// Les fiches d'équipe d'avant (un seul point de départ) deviennent une agence.
function normaliserEquipe() {
  etat.equipe.commerciaux.forEach((c) => {
    if (c.depart && !c.agence && !c.domicile) c.agence = c.depart;
    delete c.depart;
    if (c.agence === undefined) c.agence = null;
    if (c.domicile === undefined) c.domicile = null;
    if (!c.habituel) c.habituel = c.agence ? "agence" : "domicile";
  });
  // Les choix des journées passées depuis plus d'un mois ne servent plus.
  const limite = ajouterJours(aujourdhui(), -31);
  Object.keys(etat.journees).forEach((k) => { if (k.slice(-10) < limite) delete etat.journees[k]; });
}
const triRdv = (a, b) => (a.date + a.heure).localeCompare(b.date + b.heure);
function rdvsDu(commercialId, date) {
  return etat.rdvs.filter((r) => r.commercial === commercialId && r.date === date && r.statut !== "annule").sort(triRdv);
}
function rdvsAVenir(commercialId) {
  const auj = aujourdhui();
  return etat.rdvs.filter((r) => r.date >= auj && r.statut === "prevu" && r.type !== "occupe" && (!commercialId || r.commercial === commercialId)).sort(triRdv);
}
function rdvsDuProspect(p) { return etat.rdvs.filter((r) => r.prospectId === p.id && r.statut !== "annule").sort(triRdv); }
function ajouterRdv(r) {
  r.id = r.id || nouvelId("r");
  r.statut = r.statut || "prevu";
  r.creeLe = r.creeLe || new Date().toISOString();
  r.maj = new Date().toISOString();
  if (r.prisPar === undefined) r.prisPar = monNom();
  etat.rdvs.push(r);
  partageNoter("rdv", r.id);
  enregistrerAgenda();
  recalculer("agenda");
  return r;
}
function majRdv(r, champs) {
  Object.assign(r, champs, { maj: new Date().toISOString() });
  partageNoter("rdv", r.id, Object.keys(champs).concat("maj"));
  enregistrerAgenda();
  recalculer("agenda");
}
function supprimerRdv(r) { etat.rdvs = etat.rdvs.filter((x) => x !== r); partageSupprimer("rdv", r.id); enregistrerAgenda(); recalculer("agenda"); }
// Le prospect d'un rendez-vous importé : par SIRET, SIREN, ou nom et code postal.
function prospectDuRdv(r) {
  if (r.siret && r.siret.length === 14) { const p = etat.parId.get(r.siret) || etat.prospects.find((x) => x.siret === r.siret); if (p) return p; }
  if (r.siren && r.siren.length === 9) { const p = etat.prospects.find((x) => x.siren === r.siren); if (p) return p; }
  const n = normaliser(r.titre);
  if (!n) return null;
  return etat.prospects.find((x) => (normaliser(x.nom) === n || normaliser(x.enseigne) === n) && (!r.cp || !x.cp || x.cp === r.cp)) || null;
}

/* ---------- L'import : fusion par entreprise, sans doublon ---------- */
const CHAMPS_TEXTE = ["enseigne", "siren", "siret", "tel", "mail", "site", "source", "creation", "activite", "naf", "effectif", "dirigeant", "qualite", "adresse", "cp", "ville", "insee", "signes", "tempsRoute"];
function fusionner(nouveaux) {
  let ajoutes = 0, completes = 0;
  const neufs = [], changes = new Map();
  for (const p of nouveaux) {
    p.id = idProspect(p);
    const ancien = etat.parId.get(p.id);
    if (!ancien) {
      etat.prospects.push(p); etat.parId.set(p.id, p); ajoutes++; neufs.push(p.id);
    } else {
      const champs = [];
      for (const k of CHAMPS_TEXTE) {
        if (!(p[k] && p[k] !== ancien[k] && (!ancien[k] || ["tel", "mail", "site", "signes", "source"].includes(k)))) continue;
        if ((k === "tel" && ancien.telManuel) || (k === "mail" && ancien.mailManuel) || (k === "source" && (ancien.telManuel || ancien.mailManuel))) continue;
        ancien[k] = p[k]; champs.push(k);
      }
      if (p.geo === "fichier" && ancien.geo !== "fichier") { ancien.lat = p.lat; ancien.lon = p.lon; ancien.geo = "fichier"; champs.push("lat", "lon", "geo"); }
      if (champs.length) completes++;
      for (const o of p.origines) if (!ancien.origines.includes(o)) { ancien.origines.push(o); if (!champs.includes("origines")) champs.push("origines"); }
      if (champs.length) changes.set(p.id, champs);
    }
    if (p.etatImporte) {
      const x = p.etatImporte, cible = etat.parId.get(p.id), actuel = etat.etats[p.id];
      if (!actuel || (x.maj && (!actuel.maj || x.maj > actuel.maj))) {
        const e = Object.assign({}, actuel || {}, { statut: x.statut, note: x.note, rappel: x.rappel, groupe: x.groupe, maj: x.maj || new Date().toISOString() });
        // Une issue venue d'une liste d'appel exportée : elle s'inscrit au journal de la campagne la plus récente qui contient l'entreprise.
        if (x.statut && x.statut !== ((actuel || {}).statut || "")) {
          const c = etat.campagnes.find((k) => ensembleCampagne(k).has(cible.id));
          if (c) {
            const a = { id: nouvelId("a"), le: e.maj, issue: x.statut, par: c.attribution[cible.id] || "", campagne: c.id, importe: true };
            e.appels = ((actuel && actuel.appels) || []).concat([a]);
            partageNoterAppel(cible.id, a);
          }
        }
        if (e.statut || e.note || e.rappel || e.groupe || (e.appels && e.appels.length)) { etat.etats[cible.id] = e; partageNoter("etat", cible.id, ["statut", "note", "rappel", "groupe", "maj"]); }
      }
      delete p.etatImporte;
    }
  }
  etat.prospects.forEach(enrichir);
  marquerPrioritaires();
  neufs.forEach((id) => partageNoter("prospect", id));
  changes.forEach((champs, id) => partageNoter("prospect", id, champs));
  return { ajoutes, completes };
}

async function enregistrerTout() {
  const ok = await stock.ecrire("prospects", etat.prospects.map((p) => {
    const o = {};
    for (const k of ["id"].concat(CHAMPS_PROSPECT)) if (p[k] !== undefined) o[k] = p[k];
    return o;
  }));
  await stock.ecrire("etats", etat.etats);
  await stock.ecrire("imports", etat.imports);
  await stock.ecrire("campagnes", etat.campagnes);
  await stock.ecrire("rdvs", etat.rdvs);
  await stock.ecrire("equipe", etat.equipe);
  await stock.ecrire("journees", etat.journees);
  await stock.ecrire("reglages", { prioritaires: etat.prioritaires, exclusions: etat.exclusions, exemple: etat.exemple, couleur: etat.couleur, tri: etat.tri, agenda: etat.agenda });
  return ok;
}
async function chargerTout() {
  const l = await stock.lire("prospects");
  etat.campagnes = (await stock.lire("campagnes")) || [];
  etat.rdvs = (await stock.lire("rdvs")) || [];
  etat.equipe = (await stock.lire("equipe")) || { commerciaux: [], appelants: [] };
  etat.journees = (await stock.lire("journees")) || {};
  normaliserEquipe();
  const r = (await stock.lire("reglages")) || {};
  etat.prioritaires = r.prioritaires || null; etat.exclusions = r.exclusions || null; etat.exemple = !!r.exemple;
  etat.couleur = r.couleur || "statut"; etat.tri = r.tri || "priorite"; etat.agenda = r.agenda || { commercial: "", date: "" };
  etat.etats = (await stock.lire("etats")) || {};
  etat.imports = (await stock.lire("imports")) || [];
  if (!Array.isArray(l) || !l.length) return etat.rdvs.length > 0;
  etat.prospects = l; etat.parId = new Map(l.map((p) => [p.id, p]));
  etat.prospects.forEach(enrichir);
  refaireAnalyse(true);
  marquerPrioritaires();
  return true;
}
// Effacer les données de l'appareil. Avec garderPartage, la connexion à l'espace d'équipe reste : tout en revient au prochain tirage.
async function toutEffacer(garderPartage) {
  await stock.effacer(garderPartage ? ["partage", "partage-sortants", "theme"] : ["theme"]);
  partage.curseur = null; partage.verrous.clear(); partage.monVerrou = null;
  if (garderPartage) await sauverPartageMaintenant();
  else { partage.session = null; partage.espace = null; partage.membres = []; partage.sortants.clear(); }
  etat.prospects = []; etat.parId = new Map(); etat.etats = {}; etat.imports = []; etat.prioritaires = null; etat.exclusions = null;
  etat.zone = null; etat.groupes = null; etat.exemple = false; etat.filtres = filtresVides();
  etat.campagnes = []; etat.rdvs = []; etat.equipe = { commerciaux: [], appelants: [] }; etat.journees = {}; etat.agenda = { commercial: "", date: "" };
  idsCampagne.clear();
  // Les vues et les périmètres d'un espace ne passent pas dans un autre.
  vuesEnregistrees = []; territoires = {}; versionTerritoires++; selectionPerimetre = null; reglagesEspace = {};
  messages.clear(); oublierLus(); lusMessages.depuis = new Date().toISOString();
}

/* ---------- Les listes annexes : communes prioritaires, entreprises à exclure ---------- */
function codesInseeDe(feuilles) {
  const codes = new Set();
  for (const f of feuilles) {
    const entete = (f.lignes[0] || []).map(cleTitre);
    const col = entete.findIndex((t) => /insee|code commune|code_commune|codgeo|depcom/.test(t));
    f.lignes.forEach((l, r) => {
      if (!l) return;
      const cellules = col >= 0 ? [l[col]] : l;
      for (const c of cellules) { const x = inseeDe(c); if (x && !(r === 0 && col < 0 && /[a-z]/i.test(brut(c)))) codes.add(x); }
    });
  }
  return Array.from(codes);
}
function exclusionsDe(feuilles) {
  const sirens = new Set(), sirets = new Set(), noms = new Set();
  for (const f of feuilles) {
    const e = enteteProspects(f) || { ligne: 0, idx: colonnesDe(f.lignes[0] || []) };
    f.lignes.forEach((l, r) => {
      if (!l || r <= e.ligne) return;
      for (const c of l) {
        const d = chiffres(brut(c));
        if (d.length === 14) sirets.add(d); else if (d.length === 9) sirens.add(d);
      }
      if (e.idx.nom !== undefined) {
        const n = normaliser(brut(l[e.idx.nom]));
        if (n) { let cp = e.idx.cp !== undefined ? chiffres(brut(l[e.idx.cp])) : ""; if (cp.length === 4) cp = "0" + cp; noms.add(n + "|" + (cp.length === 5 ? cp : "")); }
      }
    });
  }
  return { sirens: Array.from(sirens), sirets: Array.from(sirets), noms: Array.from(noms) };
}
