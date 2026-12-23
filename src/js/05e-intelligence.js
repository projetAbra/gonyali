/* Ce que Gonyali apprend des appels de l'équipe : quels prospects prennent des rendez-vous, à quelle heure chaque métier
   répond, où l'on en sera à la fin du mois, et ce qui mérite l'attention aujourd'hui.
   Rien de caché : des comptes réels, et chaque conseil montre ses chiffres. Un écart que le hasard suffit à expliquer ne pèse
   presque rien et ne se dit pas. Tant qu'il n'y a pas assez d'appels, rien ne change : les règles de départ s'appliquent seules.
   Ce fichier ne touche pas à l'écran ; il calcule, les vues affichent. */

const APPRENTISSAGE = {
  jours: 240,          // les appels plus anciens ne disent plus grand-chose
  appelsMin: 150,      // en dessous, on n'apprend rien
  rdvMin: 10,
  poidsRdv: [30, 4000],    // le poids de la moyenne, en appels, face à chaque groupe : entre ces bornes, les appels le règlent eux-mêmes
  poidsHeure: [12, 4000],
  amorti: .75,         // les critères se recoupent (un commerce a souvent une enseigne) : on n'additionne pas tout à plein
  bornes: [.35, 2.6]
};

/* ---------- Les métiers, en mots de terrain ---------- */
const FAMILLES = [
  ["resto", "Restauration", /^56/, "les restaurants"], ["heberg", "Hôtels et hébergement", /^55/, "les hôtels"],
  ["bouche", "Boulangeries et métiers de bouche", /^(10\.[17]|47\.2)/, "les boulangeries et métiers de bouche"],
  ["bati", "Artisans du bâtiment", /^4[123]/, "les artisans du bâtiment"], ["auto", "Garages et automobile", /^45/, "les garages"],
  ["gros", "Commerce de gros", /^46/, "le commerce de gros"], ["commerce", "Commerces", /^47/, "les commerces"],
  ["beaute", "Coiffure et beauté", /^96\.(02|2)/, "les coiffeurs et instituts"], ["sante", "Santé", /^(75|8[678])/, "les professions de santé"],
  ["immo", "Immobilier", /^68/, "l'immobilier"], ["finance", "Finance et assurance", /^6[456]/, "la finance et l'assurance"],
  ["numerique", "Informatique et création", /^(5[89]|6[0123])/, "l'informatique et la création"], ["nettoyage", "Nettoyage et espaces verts", /^81/, "le nettoyage et les espaces verts"],
  ["conseil", "Conseil et services aux entreprises", /^(69|7[0-48]|80|82)/, "le conseil et les services aux entreprises"],
  ["transport", "Transport et taxis", /^(49|5[0-3])/, "les transports et taxis"], ["formation", "Enseignement et formation", /^85/, "l'enseignement et la formation"],
  ["loisirs", "Sport, loisirs et culture", /^9[0-3]/, "le sport, les loisirs et la culture"], ["industrie", "Fabrication", /^([12]\d|3[0-3])/, "la fabrication"],
  ["agri", "Agriculture", /^0/, "les agriculteurs"], ["services", "Autres services", /^(3[5-9]|77|79|84|9\d)/, "les autres services"]];
function familleDe(naf) { const n = String(naf || ""); const f = n && FAMILLES.find((x) => x[2].test(n)); return f ? f[0] : ""; }
function nomFamille(k) { const f = FAMILLES.find((x) => x[0] === k); return f ? f[1] : ""; }
// Le métier dans une phrase : « les restaurants », « les garages ».
function phraseFamille(k) { const f = FAMILLES.find((x) => x[0] === k); return f ? f[3] : ""; }

/* ---------- Les critères comparés ---------- */
const TRANCHES_AGE = [["a3", 3, "Moins de 3 mois d'existence"], ["a6", 6, "3 à 6 mois d'existence"], ["a12", 12, "6 mois à un an"], ["a24", 24, "1 à 2 ans d'existence"], ["a99", Infinity, "Plus de 2 ans d'existence"]];
function trancheAge(mois) { if (mois === null || mois === undefined || !isFinite(mois)) return ""; return TRANCHES_AGE.find((t) => mois < t[1])[0]; }
const CRITERES = [
  { cle: "famille", nom: "Métier", de: (p) => p.famille || "", texte: nomFamille },
  { cle: "age", nom: "Ancienneté", de: (p, mois) => trancheAge(mois), texte: (k) => (TRANCHES_AGE.find((t) => t[0] === k) || [])[2] || "" },
  { cle: "salaries", nom: "Effectif", de: (p) => (p.effectifG === "0" ? "non" : ["1-9", "10-49", "50+"].includes(p.effectifG) ? "oui" : ""), texte: (k) => (k === "oui" ? "Avec des salariés" : "Sans salarié") },
  { cle: "enseigne", nom: "Enseigne", de: (p) => (p.enseigne || /enseigne/i.test(p.signes || "") ? "oui" : "non"), texte: (k) => (k === "oui" ? "Avec une enseigne" : "Sans enseigne") },
  { cle: "ligne", nom: "Téléphone", de: (p) => { const t = String(p.tel || "").replace(/\D/g, "").replace(/^(0033|33)(?=\d{9}$)/, "0"); return /^0[67]/.test(t) ? "mobile" : /^0[1-59]/.test(t) ? "fixe" : ""; }, texte: (k) => (k === "mobile" ? "Avec un numéro de mobile" : "Avec un numéro fixe") }
];
const ESSAIS = [["e1", "Premier appel"], ["e2", "Deuxième essai"], ["e3", "Troisième essai"], ["e4", "Quatrième essai et plus"], ["rappel", "Rappel convenu"]];
// Où l'on en est avec une entreprise : jamais appelée, un, deux, trois essais sans réponse, ou un rappel convenu.
function rangEssai(appels) {
  if (!appels.length) return "e1";
  const der = appels[appels.length - 1].issue;
  if (der === "rappeler") return "rappel";
  if (der !== "injoignable") return "";
  let k = 0;
  for (let i = appels.length - 1; i >= 0 && appels[i].issue === "injoignable"; i--) k++;
  return "e" + Math.min(4, k + 1);
}
CRITERES.push({ cle: "essai", nom: "Essai", de: (p, mois, rang) => (rang === undefined ? rangEssai((etat.etats[p.id] || {}).appels || []) : rang), texte: (k) => (ESSAIS.find((x) => x[0] === k) || [])[1] || "" });
const moisEntre = (isoJour, date) => { const d = dateLocale(isoJour); return d ? (date - d) / 2629800000 : null; };

/* ---------- Le hasard ----------
   Deux garde-fous. Le poids de la moyenne : très lourd quand les groupes ne se distinguent pas plus que des tirages au sort, léger
   quand ils diffèrent vraiment (la méthode de DerSimonian et Laird). Et le seuil à partir duquel un écart se dit : comparer dix
   groupes, c'est dix occasions de voir une différence qui n'existe pas, alors plus il y en a, plus on est exigeant. */
function poidsMoyenne(groupes, bornes) {   // groupes : [{ n, k, e }], k réussites sur n appels, là où l'on en attendait une part e
  let Q = 0, N = 0, N2 = 0, V = 0, nb = 0;
  groupes.forEach((g) => {
    if (!g.n) return;
    const e = Math.max(.01, Math.min(.99, g.e)), v = e * (1 - e);
    Q += g.n * Math.pow(g.k / g.n - e, 2) / v; N += g.n; N2 += g.n * g.n; V += g.n * v; nb++;
  });
  if (nb < 2) return bornes[1];
  const variance = V / N, entreGroupes = (Q - (nb - 1)) * variance / (N - N2 / N);
  return entreGroupes > 0 ? Math.max(bornes[0], Math.min(bornes[1], variance / entreGroupes)) : bornes[1];
}
// Une fausse annonce sur vingt au plus, quand on retient le meilleur de k groupes : le seuil, en écarts types.
function seuilNet(k) {
  const t = Math.sqrt(-2 * Math.log(.05 / Math.max(1, k)));
  return t - (2.515517 + .802853 * t + .010328 * t * t) / (1 + 1.432788 * t + .189269 * t * t + .001308 * t * t * t);
}

/* ---------- L'analyse ----------
   « appels » : [{ p, le (Date), issue, rang }]. Rend la base, les groupes, les heures. */
function analyserAppels(appels) {
  const vide = () => ({ n: 0, j: 0, r: 0 });
  const base = vide(), groupes = {}, heures = {}, semaine = {}, parFamille = {};
  CRITERES.forEach((c) => { groupes[c.cle] = {}; });
  for (const { p, le, issue, rang } of appels) {
    const j = JOINTS.includes(issue) ? 1 : 0, r = issue === "rdv" ? 1 : 0, hh = le.getHours();
    base.n++; base.j += j; base.r += r;
    const mois = p.creation ? Math.max(0, moisEntre(p.creation, le)) : null;
    CRITERES.forEach((c) => {
      const k = c.de(p, mois, rang || "");
      if (!k) return;
      const g = groupes[c.cle][k] || (groupes[c.cle][k] = vide());
      g.n++; g.j += j; g.r += r;
    });
    const x = heures[hh] || (heures[hh] = vide());
    x.n++; x.j += j; x.r += r;
    const s = le.getDay() + ":" + hh, y = semaine[s] || (semaine[s] = vide());
    y.n++; y.j += j; y.r += r;
    if (p.famille) {
      const f = parFamille[p.famille] || (parFamille[p.famille] = { n: 0, j: 0, heures: {} });
      f.n++; f.j += j;
      const z = f.heures[hh] || (f.heures[hh] = vide());
      z.n++; z.j += j;
    }
  }
  const a = { base, groupes, heures, semaine, parFamille };
  a.tauxRdv = base.n ? base.r / base.n : 0;
  a.tauxJoint = base.n ? base.j / base.n : 0;
  // La confiance monte peu à peu, avec les rendez-vous et avec les appels : jamais de bascule d'un coup.
  const monte = (x, de, vers) => Math.max(0, Math.min(1, (x - de) / (vers - de)));
  a.confiance = base.n < APPRENTISSAGE.appelsMin || base.r < APPRENTISSAGE.rdvMin ? 0 : Math.min(monte(base.r, APPRENTISSAGE.rdvMin - 4, 32), monte(base.n, APPRENTISSAGE.appelsMin - 60, 360));
  // Ce que vaut chaque groupe face à la moyenne, ramené vers elle quand il y a peu d'appels.
  CRITERES.forEach((c) => {
    const l = Object.values(groupes[c.cle]), m = poidsMoyenne(l.map((g) => ({ n: g.n, k: g.r, e: a.tauxRdv })), APPRENTISSAGE.poidsRdv), seuil = seuilNet(l.filter((g) => g.n >= 30).length);
    l.forEach((g) => {
      g.valeur = a.tauxRdv ? ((g.r + m * a.tauxRdv) / (g.n + m)) / a.tauxRdv : 1;
      // L'écart au reste des appels : « sur » quand il se dit (30 appels au moins, et le hasard ne l'explique pas).
      g.net = g.n >= 30 && base.n > g.n ? ecartNet(g.r, g.n, base.r - g.r, base.n - g.n) : 0;
      g.sur = Math.abs(g.net) >= seuil;
    });
  });
  // Les heures : d'abord celles de toute l'équipe, puis celles de chaque métier face à elles.
  const joints = (l) => l.map((x) => ({ n: x.n, k: x.j, e: a.tauxJoint }));
  a.poidsHeure = poidsMoyenne(joints(Object.values(heures)), APPRENTISSAGE.poidsHeure);
  a.poidsMetier = poidsMoyenne(joints(Object.values(parFamille)), APPRENTISSAGE.poidsHeure);
  Object.values(parFamille).forEach((f) => { f.poids = poidsMoyenne(Object.keys(f.heures).map((hh) => ({ n: f.heures[hh].n, k: f.heures[hh].j, e: attenduHeure(a, f, hh) })), APPRENTISSAGE.poidsHeure); });
  return a;
}

/* ---------- Ce que vaut un prospect, d'après les appels ---------- */
// Un multiplicateur de la priorité : 1 pour un prospect dans la moyenne. Avec les raisons, de la plus forte à la moins forte.
function valeurApprise(p, a) {
  if (!a || !a.confiance) return { facteur: 1, raisons: [] };
  let somme = 0;
  const raisons = [];
  CRITERES.forEach((c) => {
    const k = c.de(p, p.mois), g = k && a.groupes[c.cle][k];
    if (!g) return;
    somme += Math.log(g.valeur);
    if (g.sur) raisons.push({ critere: c.cle, cle: k, texte: c.texte(k), valeur: g.valeur, n: g.n, r: g.r });
  });
  const brut = Math.exp(APPRENTISSAGE.amorti * somme), [bas, haut] = APPRENTISSAGE.bornes;
  raisons.sort((x, y) => Math.abs(Math.log(y.valeur)) - Math.abs(Math.log(x.valeur)));
  return { facteur: 1 + a.confiance * (Math.max(bas, Math.min(haut, brut)) - 1), raisons };
}
// Ce qui s'affiche, ce sont les chiffres constatés, pas la note calculée : « 15 rendez-vous pour 100 appels, contre 9,6 en moyenne ».
const pourCent = (r, n) => { const v = n ? 100 * r / n : 0; return v >= 10 ? fmt.format(Math.round(v)) : fmt1.format(v); };
function mesure(g, a) { return pourCent(g.r, g.n) + " rendez-vous pour 100 appels, contre " + pourCent(a.base.r, a.base.n) + " en moyenne"; }
function preuve(g) { return pluriel(g.r, "rendez-vous", "rendez-vous") + " sur " + pluriel(g.n, "appel"); }

/* ---------- L'heure : quand un métier répond ---------- */
const HEURES_APPEL = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
// La chance de joindre à une heure : celle du métier, ramenée vers celle de l'équipe, elle-même ramenée vers la moyenne.
function heureEquipe(a, hh) { const x = a.heures[hh] || { n: 0, j: 0 }; return (x.j + a.poidsHeure * a.tauxJoint) / (x.n + a.poidsHeure); }
function attenduHeure(a, f, hh) { return Math.min(.95, heureEquipe(a, hh) * ((f.j + a.poidsMetier * a.tauxJoint) / (f.n + a.poidsMetier)) / (a.tauxJoint || 1)); }
function chanceJoindre(a, famille, hh) {
  if (!a || !a.base.n) return 0;
  const f = famille && a.parFamille[famille];
  if (!f) return heureEquipe(a, hh);
  const y = f.heures[hh] || { n: 0, j: 0 };
  return (y.j + f.poids * attenduHeure(a, f, hh)) / (y.n + f.poids);
}
// L'écart entre deux parts, en écarts types : en dessous de deux environ, le hasard suffit à l'expliquer.
function ecartNet(r1, n1, r2, n2) {
  if (!n1 || !n2) return 0;
  const p = (r1 + r2) / (n1 + n2), s = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  return s ? (r1 / n1 - r2 / n2) / s : 0;
}
// Ce que tout le monde sait d'un métier, tant que les appels ne disent rien. Présenté comme un usage, jamais comme une mesure.
const USAGES = { resto: { de: 14, a: 17, eviter: [11, 12, 13, 19, 20], texte: "entre les deux services" }, bati: { de: 17, a: 19, eviter: [], texte: "après le chantier" } };
// Le meilleur moment pour joindre un métier : deux ou trois heures qui se suivent. « source » : metier, equipe ou usage.
function meilleurCreneau(a, famille) {
  const f = famille && a && a.parFamille[famille];
  const duMetier = !!(f && f.n >= 60), deLEquipe = !!(a && a.base.n >= APPRENTISSAGE.appelsMin);
  if (!duMetier && !deLEquipe) { const u = USAGES[famille]; return u ? { de: u.de, a: u.a, source: "usage", texte: u.texte } : null; }
  // Comme on retient le meilleur créneau parmi une dizaine, métier par métier, on est exigeant sur l'écart.
  const propre = duMetier ? creneauNet(a, famille, f.heures, 6, 10 * Object.values(a.parFamille).filter((x) => x.n >= 60).length) : null;
  if (propre) return Object.assign(propre, { source: "metier" });
  // Un métier sans heure à lui suit celle de toute l'équipe, sauf si ses propres appels disent le contraire.
  const commun = deLEquipe ? creneauNet(a, "", a.heures, 20, 10) : null;
  if (!commun) return null;
  if (duMetier) { const x = dansLeCreneau(f.heures, commun.de, commun.a); if (x.dedans.n >= 10 && x.dehors.n && x.dedans.j / x.dedans.n < x.dehors.j / x.dehors.n) return null; }
  return Object.assign(commun, { source: "equipe" });
}
function dansLeCreneau(heures, de, fin) {
  const dedans = { n: 0, j: 0 }, dehors = { n: 0, j: 0 };
  Object.keys(heures).forEach((hh) => { const x = +hh >= de && +hh < fin ? dedans : dehors; x.n += heures[hh].n; x.j += heures[hh].j; });
  return { dedans, dehors };
}
function creneauNet(a, famille, heures, assez, compares) {
  const taux = HEURES_APPEL.map((hh) => chanceJoindre(a, famille, hh)), nb = (k) => (heures[HEURES_APPEL[k]] || { n: 0 }).n;
  // Tout ce qui n'a presque pas été essayé reste hors jeu : on ne conseille pas une heure qu'on ne connaît pas.
  let i = -1;
  taux.forEach((t, k) => { if (nb(k) >= assez && (i < 0 || t > taux[i])) i = k; });
  if (i < 0) return null;
  let de = i, fin = i;
  while (fin - de < 2) {
    const g = de > 0 && nb(de - 1) >= assez ? taux[de - 1] : -1, d = fin < taux.length - 1 && nb(fin + 1) >= assez ? taux[fin + 1] : -1;
    if (Math.max(g, d) < taux[i] * .82) break;
    if (g >= d) de--; else fin++;
  }
  const { dedans, dehors } = dansLeCreneau(heures, HEURES_APPEL[de], HEURES_APPEL[fin] + 1);
  if (dedans.n < 20 || !dehors.n) return null;
  const t = dedans.j / dedans.n, reste = dehors.j / dehors.n;
  if (t < reste * 1.18 || ecartNet(dedans.j, dedans.n, dehors.j, dehors.n) < seuilNet(compares)) return null;
  return { de: HEURES_APPEL[de], a: HEURES_APPEL[fin] + 1, taux: t, reste, n: dedans.n, part: dedans.n / (dedans.n + dehors.n) };
}
// L'intérêt d'appeler maintenant plutôt qu'à un autre moment de la journée : 1 en moyenne.
function interetMaintenant(p, a, quand) {
  const d = quand || new Date(), hh = d.getHours();
  let v = 1;
  const f = p.famille && a && a.parFamille[p.famille];
  if (a && a.base.n >= APPRENTISSAGE.appelsMin) {
    const cle = f && f.n >= 60 ? p.famille : "", memo = a.memo || (a.memo = {}), k = cle + "|" + hh;
    if (memo[k] === undefined) {
      const moyenne = HEURES_APPEL.slice(1, 10).reduce((s, x) => s + chanceJoindre(a, cle, x), 0) / 9;
      memo[k] = moyenne > 0 ? Math.max(.5, Math.min(1.7, chanceJoindre(a, cle, hh) / moyenne)) : 1;
    }
    v = memo[k];
  } else if (USAGES[p.famille] && USAGES[p.famille].eviter.includes(hh)) v = .6;
  // Déjà essayé sans réponse à la même demi-journée, et jamais à l'autre : autant changer.
  const e = etat.etats[p.id], sansReponse = e && e.appels ? e.appels.filter((x) => x.issue === "injoignable" && x.le) : [];
  if (sansReponse.length) {
    const matin = sansReponse.filter((x) => new Date(x.le).getHours() < 13).length, apres = sansReponse.length - matin;
    if (hh < 13 ? matin > apres : apres > matin) v *= .8;
  }
  return v;
}
// Un numéro qui ne répond jamais, à des moments différents : il est sans doute mauvais.
function numeroDouteux(p) {
  const e = etat.etats[p.id];
  if (!p.tel || !e || !e.appels || p.telManuel) return null;
  const l = e.appels.filter((x) => x.le && !x.importe);
  if (l.length < 4 || l.some((x) => x.issue !== "injoignable")) return null;
  const moments = new Set(l.map((x) => { const d = new Date(x.le); return isoLocal(d) + (d.getHours() < 13 ? "m" : "a"); }));
  return moments.size >= 3 ? { essais: l.length, moments: moments.size } : null;
}

/* ---------- Le calendrier : les jours ouvrés ---------- */
function joursFeries(annee) {
  // Pâques (méthode de Meeus) ; les lundis de Pâques et de Pentecôte, l'Ascension, et les dates fixes.
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const hh = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - hh - k) % 7, m = Math.floor((a + 11 * hh + 22 * l) / 451);
  const mois = Math.floor((hh + l - 7 * m + 114) / 31), jour = ((hh + l - 7 * m + 114) % 31) + 1;
  const paques = annee + "-" + String(mois).padStart(2, "0") + "-" + String(jour).padStart(2, "0");
  return new Set([1, 39, 50].map((n) => ajouterJours(paques, n)).concat(["01-01", "05-01", "05-08", "07-14", "08-15", "11-01", "11-11", "12-25"].map((x) => annee + "-" + x)));
}
const feriesConnus = {};
function jourOuvre(iso) {
  const j = jourSemaine(iso), an = +iso.slice(0, 4);
  if (j === 0 || j === 6) return false;
  return !(feriesConnus[an] || (feriesConnus[an] = joursFeries(an))).has(iso);
}
function joursOuvres(de, a) { const l = []; for (let d = de; d <= a; d = ajouterJours(d, 1)) if (jourOuvre(d)) l.push(d); return l; }

/* ---------- La projection de fin de mois ----------
   « jours » : une date (AAAA-MM-JJ) par rendez-vous pris. Le rythme est celui des vingt derniers jours ouvrés, les plus récents
   comptant davantage ; la fourchette contient le résultat huit fois sur dix si le rythme tient. */
function projeterMois(jours, objectif, o) {
  o = o || {};
  const auj = o.aujourdhui || aujourdhui(), minutes = o.minutes === undefined ? maintenantMinutes() : o.minutes;
  const debut = auj.slice(0, 8) + "01", fin = (() => { const d = dateLocale(debut); return isoLocal(new Date(d.getFullYear(), d.getMonth() + 1, 0)); })();
  const parJour = {};
  jours.forEach((d) => { parJour[d] = (parJour[d] || 0) + 1; });
  const duMois = joursOuvres(debut, fin), fait = jours.filter((d) => d >= debut && d <= auj).length;
  // La part de la journée déjà passée, entre 9 h et 18 h.
  const partJour = jourOuvre(auj) ? Math.max(0, Math.min(1, (minutes - 540) / 540)) : 1;
  const restants = duMois.filter((d) => d > auj).length + (jourOuvre(auj) ? 1 - partJour : 0);
  const premier = jours.length ? jours.reduce((a, b) => (a < b ? a : b)) : null;
  const passes = premier ? joursOuvres(ajouterJours(auj, -45), ajouterJours(auj, -1)).filter((d) => d >= premier).slice(-20) : [];
  const r = { debut, fin, fait, objectif: objectif || 0, restants, joursDuMois: duMois, parJour, rythme: null, attendu: null, bas: null, haut: null, besoin: null, atteint: !!objectif && fait >= objectif };
  if (objectif && restants > 0) r.besoin = Math.max(0, objectif - fait) / restants;
  if (passes.length < 5) return r;
  let somme = 0, poids = 0, carres = 0;
  passes.forEach((d, i) => { const w = Math.pow(.95, passes.length - 1 - i); somme += w * (parJour[d] || 0); poids += w; carres += w * w; });
  const rythme = somme / poids;
  const variance = passes.reduce((s, d) => s + Math.pow((parJour[d] || 0) - rythme, 2), 0) / passes.length;
  const dispersion = rythme > 0 ? Math.max(1, Math.min(4, variance / rythme)) : 1, neff = poids * poids / carres;
  const ecart = Math.sqrt(dispersion * rythme * restants + restants * restants * dispersion * rythme / neff);
  r.rythme = rythme;
  r.attendu = fait + rythme * restants;
  r.bas = Math.max(fait, Math.floor(r.attendu - 1.28 * ecart));
  r.haut = Math.max(r.bas, Math.ceil(r.attendu + 1.28 * ecart));
  return r;
}

/* ---------- L'analyse en cours : une par espace, refaite quand il y a du nouveau, sans bousculer les listes ---------- */
const intelligence = { a: null, le: 0, n: 0, signature: "" };
function appelsAAnalyser(filtre) {
  const limite = Date.now() - APPRENTISSAGE.jours * 864e5, l = [];
  for (const p of etat.prospects) {
    const e = etat.etats[p.id];
    if (!e || !e.appels) continue;
    e.appels.forEach((a, i) => {
      if (a.importe || !a.le || !a.issue) return;
      const t = Date.parse(a.le);
      if (!(t >= limite) || (filtre && !filtre(a, p))) return;
      l.push({ p, le: new Date(t), issue: a.issue, a, rang: rangEssai(e.appels.slice(0, i)) });
    });
  }
  return l;
}
function analyse() {
  if (!intelligence.a) refaireAnalyse();
  return intelligence.a;
}
// Refaite à l'ouverture, puis au plus toutes les deux minutes quand des appels arrivent : l'ordre des listes ne saute pas à chaque
// appel. Quand beaucoup d'appels arrivent d'un coup (la première réception), elle se refait sans attendre.
function nbAppels() { let n = 0; for (const id in etat.etats) n += (etat.etats[id].appels || []).length; return n; }
function refaireAnalyse(force) {
  const n = nbAppels();
  if (!force && intelligence.a && Date.now() - intelligence.le < 120000 && n <= intelligence.n * 1.15 + 3) return false;
  const l = appelsAAnalyser();
  intelligence.n = n;
  const signature = l.length + ":" + l.reduce((m, x) => Math.max(m, +x.le), 0);
  intelligence.le = Date.now();
  if (intelligence.a && signature === intelligence.signature) return false;
  intelligence.signature = signature;
  intelligence.a = analyserAppels(l);
  return true;
}
// La priorité d'un prospect tient compte de ce qu'on a appris ; appelé à chaque calcul de note (05-donnees.js).
function appliquerApprentissage(p) {
  const a = intelligence.a;
  p.scoreRegles = p.score;
  p.apprises = [];
  p.facteur = 1;
  if (!a || !a.confiance) return;
  const v = valeurApprise(p, a);
  p.facteur = v.facteur;
  p.apprises = v.raisons;
  // La note se corrige comme une cote : un excellent prospect monte encore, sans que tous finissent à 100.
  const s = Math.max(1, Math.min(96, p.score)) / 100, cote = s / (1 - s) * v.facteur;
  p.score = Math.round(100 * cote / (1 + cote));
}
const actualiserAnalyseBientot = plusTard(() => {
  if (!etat.prospects.length || !refaireAnalyse()) return;
  etat.prospects.forEach(noter);
  recalculer("priorites");
}, 4000);

/* ---------- Les constats : ce qui mérite l'attention ----------
   Chacun repose sur un minimum d'appels ; la vue « Aujourd'hui » les met en mots et propose le geste qui va avec. */
function constater(q, a, o) {
  o = o || {};
  const l = [], auj = aujourdhui(), dansQ = (x) => q.tout || appelDuPerimetre(x, q);
  const quinze = Date.now() - 14 * 864e5;
  const recents = appelsAAnalyser((x) => Date.parse(x.le) >= quinze && dansQ(x));
  const prospectsQ = etat.prospects.filter((p) => dansLaSelectionDuPerimetre(p) && !exclu(p));
  const jamais = (p) => p.tel && !etatDe(p).statut && !(etatDe(p).appels || []).length;
  // 1. Un métier qui prend des rendez-vous, et qu'on n'a pas fini d'appeler.
  if (a && a.confiance >= .3) {
    const bons = Object.keys(a.groupes.famille).map((k) => Object.assign({ k }, a.groupes.famille[k])).filter((g) => g.n >= 40 && g.r >= 4 && g.valeur >= 1.15 && g.sur && g.net > 0)
      .map((g) => Object.assign(g, { reste: prospectsQ.filter((p) => p.famille === g.k && jamais(p)).length })).filter((g) => g.reste >= 8)
      .sort((x, y) => y.valeur * Math.min(60, y.reste) - x.valeur * Math.min(60, x.reste));
    if (bons.length) l.push({ cle: "porteur", ton: "occasion", poids: 90, g: bons[0] });
    // 2. Un métier qui prend beaucoup d'appels pour peu de rendez-vous.
    if (recents.length >= 60) {
      const parF = {};
      recents.forEach((x) => { if (x.p.famille) parF[x.p.famille] = (parF[x.p.famille] || 0) + 1; });
      const faibles = Object.keys(parF).map((k) => Object.assign({ k, part: parF[k] / recents.length, recents: parF[k] }, a.groupes.famille[k])).filter((g) => g.n >= 60 && g.valeur <= .8 && g.sur && g.net < 0 && g.part >= .08).sort((x, y) => y.part - x.part);
      if (faibles.length) l.push({ cle: "faible", ton: "info", poids: 40, g: faibles[0] });
    }
  }
  // 3. L'heure où l'on joint le mieux, et la part des appels qui y passent.
  const cr = a ? meilleurCreneau(a, "") : null;
  if (cr && recents.length >= 40) {
    const part = recents.filter((x) => x.le.getHours() >= cr.de && x.le.getHours() < cr.a).length / recents.length;
    if (part < .45) l.push({ cle: "creneau", ton: "occasion", poids: 60, cr, part });
  }
  // 4. Le rythme d'un appelant qui baisse nettement, face à lui-même.
  if (!o.perso) {
    const ouvres = joursOuvres(ajouterJours(auj, -45), ajouterJours(auj, -1)), semaine = new Set(ouvres.slice(-5)), avant = new Set(ouvres.slice(-25, -5)), parQui = new Map();
    appelsAAnalyser((x) => dansQ(x) && !!x.par).forEach((x) => {
      const jour = isoLocal(x.le), y = parQui.get(x.a.par) || { nom: x.a.par, semaine: 0, avant: 0, jours: new Set() };
      if (semaine.has(jour)) y.semaine++; else if (avant.has(jour)) { y.avant++; y.jours.add(jour); }
      parQui.set(x.a.par, y);
    });
    parQui.forEach((y) => {
      if (y.jours.size < 8) return;
      const habitude = y.avant / y.jours.size, maintenant = y.semaine / 5;
      if (habitude >= 8 && maintenant < habitude * .6) l.push({ cle: "rythme", ton: "alerte", poids: 70, nom: y.nom, habitude, maintenant });
    });
    // 5. Une campagne qui s'épuise.
    etat.campagnes.filter((c) => !c.archivee && campagneDuPerimetre(c, q) && gereEquipe(c.equipe || null)).forEach((c) => {
      const file = fileAppels(c).length, parJour = recents.filter((x) => x.a.campagne === c.id).length / Math.max(1, joursOuvres(ajouterJours(auj, -13), auj).length);
      if (parJour >= 4 && file < parJour * 2) l.push({ cle: "epuisee", ton: "alerte", poids: 85, c, file, parJour });
    });
    // 6. Plus personne n'appelle : une seule phrase, plutôt qu'une par agence. Avant le tout premier appel, la page du jour dit par où commencer.
    const attendent = recents.length || !appelsAAnalyser(dansQ).length ? 0 : prospectsQ.filter(jamais).length;
    if (attendent >= 20) l.push({ cle: "arret", ton: "info", poids: 58, n: attendent });
    // 7. Une agence qui a des prospects à appeler et n'appelle plus, quand les autres appellent.
    if (recents.length && partageActif() && (q.tout || (q.equipes && q.equipes.size > 1))) {
      partage.org.equipes.filter((e) => (q.tout || q.equipes.has(e.id)) && gereEquipe(e.id)).forEach((e) => {
        const cle = { cle: "e:" + e.id, nom: e.nom, equipes: new Set([e.id]), membres: new Set(partage.membres.filter((m) => m.equipe === e.id).map((m) => m.id)), tout: false };
        const aAppeler = etat.prospects.filter((p) => !exclu(p) && jamais(p) && prospectDeLEquipe(p, e)).length;
        if (aAppeler >= 40 && !recents.some((x) => appelDuPerimetre(x.a, cle))) l.push({ cle: "dormante", ton: "info", poids: 55, e, aAppeler });
      });
    }
  }
  return l.sort((x, y) => y.poids - x.poids);
}
// Un prospect relève d'une équipe : par son périmètre, sinon par sa commune si l'équipe en porte le nom.
function prospectDeLEquipe(p, e) {
  if (territoireDe(e.id)) return equipesDuProspect(p).includes(e.id);
  return normaliser(p.ville) === normaliser(e.nom);
}
