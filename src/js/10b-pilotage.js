/* L'espace Pilotage, en grand sur ordinateur : le mois face à l'objectif, la période face à la précédente, le détail jour par
   jour, ce qui marche (métier, ancienneté, effectif, heure), quand on joint, chaque appelant et chaque commercial, les
   objections et la qualité des rendez-vous. Chaque bloc commence par ce qu'il faut en retenir, et s'ouvre en tableau.
   L'export vers Excel reprend tout, pour le point d'équipe. */

const pilotageUi = { periode: "30", qui: "", critere: "famille" };
const PERIODES = [["jour", "Jour"], ["7", "7 jours"], ["30", "30 jours"], ["90", "90 jours"], ["tout", "Tout"]];
// Les bornes d'une période (« fin » exclue) ; « avant » : la période juste avant, de même longueur.
// Un mois se compare au même nombre de jours du mois d'avant ; des dates libres, à la même durée juste avant.
const moisPlus = (mois, n) => { const d = dateLocale(mois + "-01"); return isoLocal(new Date(d.getFullYear(), d.getMonth() + n, 1)); };
function bornes(jour, fin) { return { iso: dateLocale(jour).toISOString(), jour, isoFin: fin ? dateLocale(fin).toISOString() : "", jourFin: fin || "" }; }
function debutPeriode(k, avant) {
  if (k === "tout") return { iso: "", jour: "", isoFin: "", jourFin: "" };
  const auj = aujourdhui();
  if (k.startsWith("mois:")) {
    const mois = k.slice(5), debut = mois + "-01", suivant = moisPlus(mois, 1), enCours = suivant > auj;
    if (!avant) return bornes(debut, enCours ? "" : suivant);
    const avantDebut = moisPlus(mois, -1);
    return bornes(avantDebut, enCours ? [ajouterJours(avantDebut, Number(auj.slice(8))), debut].sort()[0] : debut);
  }
  if (k === "libre") {
    const de = pilotageUi.de || ajouterJours(auj, -29), a = pilotageUi.a && pilotageUi.a >= de ? pilotageUi.a : auj, n = Math.round((dateLocale(a) - dateLocale(de)) / 864e5) + 1;
    return avant ? bornes(ajouterJours(de, -n), de) : bornes(de, a >= auj ? "" : ajouterJours(a, 1));
  }
  const n = k === "jour" ? 1 : Number(k), jour = ajouterJours(aujourdhui(), -(n - 1) - (avant ? n : 0)), fin = avant ? ajouterJours(jour, n) : "";
  return { iso: dateLocale(jour).toISOString(), jour, isoFin: fin ? dateLocale(fin).toISOString() : "", jourFin: fin };
}
// Ce que chacun voit : l'encadrement, son périmètre (toute la BU, une région, une équipe), ou une personne de ce périmètre ;
// les IC et les téléprospecteurs, leurs propres chiffres (leurs appels, les rendez-vous qu'ils ont pris ou reçus).
function chiffresDe(uid, nom) {
  const n = normaliser(nom), commerciaux = new Set(etat.equipe.commerciaux.filter((c) => (uid && c.membre === uid) || (!c.membre && n && normaliser(c.nom) === n)).map((c) => c.id));
  return { uid, nom: n, commerciaux, appel: (a) => (a.uid && uid ? a.uid === uid : !!n && normaliser(a.par || "") === n), rdv: (r) => commerciaux.has(r.commercial) || (!!n && normaliser(r.prisPar || "") === n) };
}
function perimetrePilotage() {
  if (!estGerant()) return chiffresDe(monId(), monNom());
  if (pilotageUi.qui) { const m = membreDe(pilotageUi.qui); return Object.assign(chiffresDe(m ? m.id : "", pilotageUi.qui), { equipe: true, nomPerimetre: pilotageUi.qui, personne: pilotageUi.qui }); }
  const q = perimetreActuel();
  if (q.tout) return null;
  return { equipe: true, nomPerimetre: q.nom, commerciaux: new Set(etat.equipe.commerciaux.filter((c) => commercialDuPerimetre(c, q)).map((c) => c.id)),
    appel: (a) => appelDuPerimetre(a, q), rdv: (r) => rdvDuPerimetre(r, q) };
}
function nomPeriode() {
  const k = pilotageUi.periode, p = PERIODES.find((x) => x[0] === k);
  if (p) return p[1];
  if (k.startsWith("mois:")) return majuscule(moisTexte(k.slice(5) + "-01"));
  const d = debutPeriode("libre");
  return "Du " + dateTexte(d.jour) + " au " + dateTexte(d.jourFin ? ajouterJours(d.jourFin, -1) : aujourdhui());
}
// Les mois où il s'est passé quelque chose, un an au plus.
function moisConnus() {
  let premier = moisActuel();
  tousLesAppels((a) => !a.importe && a.le).forEach((a) => { const m = a.le.slice(0, 7); if (m < premier) premier = m; });
  const l = [];
  for (let m = moisActuel(), i = 0; i < 12 && m >= premier; i++, m = moisPlus(m, -1).slice(0, 7)) l.push(m);
  return l;
}
function chiffresPilotage(k, avant) {
  const d = debutPeriode(k, avant), auj = aujourdhui(), q = perimetrePilotage();
  const dans = (iso) => (!d.iso || (iso || "") >= d.iso) && (!d.isoFin || (iso || "") < d.isoFin), dansJour = (j) => (!d.jour || j >= d.jour) && (!d.jourFin || j < d.jourFin);
  const appels = tousLesAppels((a) => !a.importe && dans(a.le) && (!q || q.appel(a)));
  const rdvs = etat.rdvs.filter((r) => r.type === "rdv" && r.source !== "outlook" && (!q || q.rdv(r)));
  // Les rendez-vous que l'équipe a posés : au phoning ou à la main (pas ceux importés d'un fichier ou d'Outlook).
  const pris = rdvs.filter((r) => (r.source === "phoning" || r.source === "manuel" || (r.source === "exemple" && r.campagne)) && dans(r.creeLe));
  const faits = etat.rdvs.filter((r) => r.type === "rdv" && r.statut === "fait" && dansJour(r.date) && r.date <= auj && (!q || q.rdv(r)));
  const ventes = etat.rdvs.filter((r) => r.resultat === "vendu" && dans(r.resultatLe || (r.date + "T12:00:00")) && (!q || q.rdv(r)));
  const joints = appels.filter((a) => JOINTS.includes(a.issue)).length;
  // Les appelants : appels, joints, rendez-vous pris, et leur rythme jour par jour.
  const parAppelant = new Map();
  appels.forEach((a) => {
    const n = a.par || "Sans nom", x = parAppelant.get(n) || { nom: n, appels: 0, joints: 0, rdv: 0, parJour: {} }, j = isoLocal(new Date(a.le));
    x.appels++; if (JOINTS.includes(a.issue)) x.joints++; if (a.issue === "rdv") x.rdv++;
    x.parJour[j] = (x.parJour[j] || 0) + 1;
    parAppelant.set(n, x);
  });
  const appelants = Array.from(parAppelant.values()).sort((a, b) => b.rdv - a.rdv || b.joints - a.joints || b.appels - a.appels);
  // Les commerciaux : à venir, faits, ventes, chiffre.
  const commerciaux = etat.equipe.commerciaux.filter((c) => !q || q.commerciaux.has(c.id)).map((c) => {
    const f = faits.filter((r) => r.commercial === c.id), v = ventes.filter((r) => r.commercial === c.id);
    return { c, avenir: rdvs.filter((r) => r.commercial === c.id && r.statut === "prevu" && r.date >= auj).length, pris: pris.filter((r) => r.commercial === c.id).length,
      faits: f.length, ventes: v.length, ca: v.reduce((s, r) => s + (Number(r.montant) || 0), 0), devis: etat.rdvs.filter((r) => r.commercial === c.id && r.resultat === "devis").length };
  }).filter((x) => x.avenir || x.pris || x.faits || x.ventes);
  return { d, q, appels, joints, pris, faits, ventes, ca: ventes.reduce((s, r) => s + (Number(r.montant) || 0), 0), appelants, commerciaux, perso: !!q && !q.equipe, nomPerimetre: q && q.nomPerimetre };
}
const fmtEuros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const partDe = (a, b) => (b ? fmtPct.format(a / b) : "0 %");

/* ---------- Les blocs ---------- */
// Un bloc : son titre, ce qu'il faut en retenir, le graphique, et le tableau derrière.
function blocPilotage(id, titre, phrase, contenu, coin) {
  return h("section", { class: "bloc carte-pilotage", id }, h("div", { class: "tete-bloc" }, h("h3", { class: "titre-bloc" }, titre), coin || null), phrase ? h("p", { class: "retenir" }, phrase) : null, contenu);
}
// Une mesure face à la période d'avant : l'écart, en mots quand il est nul.
// La couleur ne vient que si l'écart dépasse ce que le hasard donne d'une période à l'autre ; sinon le chiffre reste gris.
function ecart(n, avant, o) {
  o = o || {};
  if (avant === null || avant === undefined) return null;
  if (!avant && !n) return null;
  const v = o.points ? n - avant : avant ? (n - avant) / avant : null;
  if (v === null) return h("small", { class: "ecart" }, "aucun avant");
  const nul = o.points ? Math.abs(v) < .005 : Math.abs(v) < .01, texte = nul ? "comme avant" : (v > 0 ? "+" : "-") + (o.points ? fmt1.format(Math.abs(v) * 100) + (Math.abs(v) * 100 < 2 ? " point" : " points") : fmtPct.format(Math.abs(v)));
  const z = o.z !== undefined ? o.z : (n - avant) / Math.sqrt(n + avant || 1), net = Math.abs(z) >= seuilNet(1);
  return h("small", { class: "ecart" + (nul || !net ? "" : v > 0 ? " hausse" : " baisse"), title: nul ? null : "Face à la période d'avant." + (net ? "" : " Un écart de cette taille peut venir du hasard.") }, texte);
}
function phraseJours(x, y, jours) {
  const ouvres = jours.filter(jourOuvre).length || 1, n = x.appels.length / ouvres;
  if (!x.appels.length) return "Aucun appel sur la période.";
  const debut = fmt1.format(n) + " appels et " + fmt1.format(x.pris.length / ouvres) + " rendez-vous par jour ouvré";
  if (!y || !y.appels.length) return debut + ".";
  // Les rendez-vous n'entrent dans la phrase que si l'écart dépasse ce que le hasard donne ; appels et rendez-vous peuvent diverger.
  const v = (x.appels.length - y.appels.length) / y.appels.length, stable = Math.abs(v) < .04, r = x.pris.length, s = y.pris.length;
  const w = s && Math.abs(r - s) / Math.sqrt(r + s) >= seuilNet(1) ? (r - s) / s : 0, part = (k) => fmtPct.format(Math.abs(k));
  if (!w) return debut + (stable ? ", au même rythme que la période d'avant." : ", " + part(v) + (v > 0 ? " d'appels de plus" : " d'appels de moins") + " que la période d'avant.");
  const rdvs = r ? part(w) + " de rendez-vous en " + (w > 0 ? "plus" : "moins") : "aucun rendez-vous, contre " + fmt.format(s);
  if (stable) return debut + ". Autant d'appels que la période d'avant, mais " + rdvs + ".";
  return debut + ". Face à la période d'avant : " + part(v) + " d'appels en " + (v > 0 ? "plus" : "moins") + (v * w < 0 ? ", mais " : " et ") + rdvs + ".";
}
// Le jour par jour : deux rangées, le même axe. Au-delà de trois mois, semaine par semaine.
function serieJours(x) {
  const auj = aujourdhui(), parJ = {}, parR = {};
  x.appels.forEach((a) => { const j = isoLocal(new Date(a.le)); parJ[j] = (parJ[j] || 0) + 1; });
  x.pris.forEach((r) => { const j = isoLocal(new Date(r.creeLe)); parR[j] = (parR[j] || 0) + 1; });
  const dernierJour = x.d.jourFin ? ajouterJours(x.d.jourFin, -1) : auj;
  const connus = Object.keys(parJ).concat(Object.keys(parR)).sort(), debut = x.d.jour || (connus[0] && connus[0] > ajouterJours(auj, -119) ? connus[0] : ajouterJours(auj, -119)), jours = [];
  // Les samedis et dimanches sans rien ne prennent pas de place.
  for (let d = debut; d <= dernierJour; d = ajouterJours(d, 1)) if (parJ[d] || parR[d] || ![0, 6].includes(jourSemaine(d))) jours.push(d);
  return { jours, appels: jours.map((d) => parJ[d] || 0), rdvs: jours.map((d) => parR[d] || 0) };
}
const ORDRE_CRITERE = { essai: ESSAIS.map((e) => e[0]), age: TRANCHES_AGE.map((t) => t[0]), salaries: ["non", "oui"], enseigne: ["non", "oui"], ligne: ["fixe", "mobile"] };
// Ce qui marche : les rendez-vous pour cent appels de chaque groupe, face à la moyenne.
function groupesDe(a, critere) {
  if (critere === "heure") return HEURES_APPEL.filter((hh) => a.heures[hh]).map((hh) => ({ cle: String(hh), nom: hh + " h", n: a.heures[hh].n, r: a.heures[hh].r }));
  const c = CRITERES.find((x) => x.cle === critere), g = a.groupes[critere] || {}, l = Object.keys(g).map((k) => ({ cle: k, nom: c.texte(k), n: g[k].n, r: g[k].r, valeur: g[k].valeur }));
  return ORDRE_CRITERE[critere] ? l.sort((x, y) => ORDRE_CRITERE[critere].indexOf(x.cle) - ORDRE_CRITERE[critere].indexOf(y.cle)) : l.sort((x, y) => y.r / y.n - x.r / x.n);
}
function phraseGroupes(a, critere) {
  if (a.base.r < 5) return "Il faut au moins cinq rendez-vous pris au téléphone pour comparer les métiers, les heures et les essais.";
  // Le groupe dont l'écart à la moyenne est le plus sûr, pas celui qui a la plus grande barre avec dix appels.
  const l = groupesDe(a, critere).filter((g) => g.n >= 25).map((g) => Object.assign(g, { v: ecartNet(g.r, g.n, a.base.r - g.r, a.base.n - g.n) })).sort((x, y) => y.v - x.v), haut = l[0], bas = l[l.length - 1], seuil = seuilNet(l.length);
  const nom = (g) => (critere === "heure" ? "À " + g.nom : g.nom);
  const phrases = [];
  if (haut && haut.v >= seuil) phrases.push(nom(haut) + " : " + mesure(haut, a) + ".");
  if (bas && bas !== haut && bas.v <= -seuil) phrases.push(nom(bas) + (phrases.length ? " : " + pourCent(bas.r, bas.n) + " seulement." : " : " + mesure(bas, a) + "."));
  return phrases.length ? phrases.join(" ") : "Pas d'écart net entre les groupes : la moyenne est de " + pourCent(a.base.r, a.base.n) + " rendez-vous pour 100 appels.";
}
const CRITERES_PILOTAGE = [["famille", "Métier"], ["age", "Ancienneté"], ["salaries", "Effectif"], ["heure", "Heure"], ["essai", "Essai"]];
function blocMarche(x) {
  const a = analyserAppels(appelsAAnalyser((c) => (!x.d.iso || c.le >= x.d.iso) && (!x.q || x.q.appel(c)))), k = pilotageUi.critere;
  const choix = h("div", { class: "segments", role: "group", "aria-label": "Comparer par" }, CRITERES_PILOTAGE.map(([c, t]) => h("button", { type: "button", "data-k": "critere:" + c, "aria-pressed": String(c === k), onclick: () => { pilotageUi.critere = c; rendrePilotage(); } }, t)));
  const l = groupesDe(a, k), assez = l.filter((g) => g.n >= 8), moy = 100 * a.tauxRdv;
  const contenu = assez.length ? [graphBarres(assez.slice(0, 14).map((g) => ({ nom: g.nom, valeur: 100 * g.r / g.n, detail: preuve(g), peu: g.n < 25 })), { moyenne: moy, titre: "Rendez-vous pour 100 appels", unite: "rendez-vous pour 100 appels" }),
    h("p", { class: "legende-graphique" }, h("i", { class: "trait-repere" }), "Moyenne : " + fmt1.format(moy) + " rendez-vous pour 100 appels." + (assez.some((g) => g.n < 25) ? " En clair : moins de 25 appels, à lire avec prudence." : "")),
    tableauDe("Rendez-vous pour 100 appels", [CRITERES_PILOTAGE.find((c) => c[0] === k)[1], "Appels", "Rendez-vous", "Pour 100 appels"], l.map((g) => [g.nom, fmt.format(g.n), fmt.format(g.r), fmt1.format(100 * g.r / g.n)]))]
    : h("p", { class: "aide" }, "Pas encore assez d'appels sur cette période pour comparer.");
  return blocPilotage("bloc-marche", "Ce qui marche", phraseGroupes(a, k), a.base.n < 8 ? null : [choix, contenu]);
}
function blocSemaine(x) {
  const a = analyserAppels(appelsAAnalyser((c) => (!x.d.iso || c.le >= x.d.iso) && (!x.q || x.q.appel(c)))), cases = {}, cr = meilleurCreneau(a, "");
  Object.keys(a.semaine).forEach((k) => { const [j, hh] = k.split(":"); (cases[j] = cases[j] || {})[hh] = a.semaine[k]; });
  const JOURS = [["1", "Lundi"], ["2", "Mardi"], ["3", "Mercredi"], ["4", "Jeudi"], ["5", "Vendredi"]], heures = HEURES_APPEL.filter((hh) => hh >= 8 && hh <= 18);
  const part = cr ? cr.part : 0;
  // Quand l'équipe n'a pas d'heure à elle, chaque métier a souvent la sienne.
  const metiers = Object.keys(a.parFamille).map((k) => ({ k, cr: meilleurCreneau(a, k), n: a.parFamille[k].n })).filter((m) => m.cr && m.cr.source === "metier").sort((m, o) => o.cr.taux / o.cr.reste - m.cr.taux / m.cr.reste).slice(0, 2);
  const parMetier = metiers.length ? " Mais chaque métier a la sienne : " + enListe(metiers.map((m) => phraseFamille(m.k) + " " + plageTexte(m.cr))) + "." : "";
  const phrase = a.base.n < 40 ? "Encore " + pluriel(40 - a.base.n, "appel") + " et Gonyali montrera à quelle heure on joint le mieux."
    : cr ? "On joint le mieux " + plageTexte(cr) + " : " + pct(cr.taux) + " de réponse, contre " + pct(cr.reste) + " le reste du temps. " + majuscule(pct(part)) + " des appels y passent."
      : "On joint " + pct(a.tauxJoint) + " des entreprises, sans heure nettement meilleure pour toute l'équipe." + parMetier;
  return blocPilotage("bloc-heures", "Quand on joint", phrase, a.base.n < 40 ? null : [graphSemaine(cases, heures),
    h("p", { class: "legende-graphique" }, h("span", null, "Moins de réponse"), h("i", { class: "degrade" }), h("span", null, "plus de réponse")),
    tableauDe("Part des appels qui aboutissent", ["Heure"].concat(JOURS.map((j) => j[1])), heures.map((hh) => [hh + " h"].concat(JOURS.map(([j]) => { const c = (cases[j] || {})[hh]; return c && c.n ? pct(c.j / c.n) + " (" + c.n + ")" : ""; }))))]);
}
// Du premier appel à la vente : un ruban qui s'amincit. Sa hauteur suit le nombre, l'anneau dit la part qui passe à l'étape d'après,
// et sous chaque étape, le temps qu'il a fallu pour y arriver (la médiane : un cas extrême ne la déplace pas).
const mediane = (l) => { if (!l.length) return null; const t = l.slice().sort((a, b) => a - b), m = t.length >> 1; return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2; };
const dureeJours = (j) => (j < 1 / 24 ? "dans l'heure" : j < 1 ? Math.round(j * 24) + " h après" : fmt.format(Math.round(j)) + " j après");
function etapesEntonnoir(x) {
  const vues = new Map(), jours = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  tousLesAppelsAvecProspect(x.appels).forEach(([a, p]) => { const id = p ? p.id : a.id, e = vues.get(id) || { n: 0, joint: false }; e.n++; if (JOINTS.includes(a.issue)) e.joint = true; vues.set(id, e); });
  const jointes = Array.from(vues.values()).filter((e) => e.joint).length, premierAppel = (r) => { const l = r.prospectId && etat.etats[r.prospectId] ? etat.etats[r.prospectId].appels || [] : []; return l.length ? l[0].le : null; };
  const pris = x.pris.map((r) => { const a = premierAppel(r); return a && r.creeLe ? jours(a, r.creeLe) : null; }).filter((v) => v !== null && v >= 0);
  const tenus = x.faits.filter((r) => r.creeLe).map((r) => jours(r.creeLe, r.date + "T" + (r.heure || "09:00") + ":00")).filter((v) => v >= 0);
  const vendus = x.ventes.filter((r) => r.resultatLe).map((r) => jours(r.date + "T" + (r.heure || "09:00") + ":00", r.resultatLe)).filter((v) => v >= 0);
  const delai = (l, court) => (l.length >= 3 ? dureeJours(mediane(l)) + (court || "") : "");
  const auj = aujourdhui(), avenir = x.pris.filter((r) => r.statut === "prevu" && r.date >= auj).length;   // pas encore passés : ni gagnés, ni perdus
  return [{ t: "Entreprises appelées", c: "Appelées", n: vues.size, d: vues.size ? fmt1.format(x.appels.length / vues.size) + " appel" + (x.appels.length / vues.size >= 2 ? "s" : "") + " chacune" : "" }, { t: "Jointes", c: "Jointes", n: jointes, d: jointes ? "une réponse sur " + fmt1.format(x.appels.length / Math.max(1, x.joints)) + " appels" : "" },
    { t: "Rendez-vous pris", c: "RDV pris", n: x.pris.length, d: delai(pris, " le premier appel") }, { t: "Rendez-vous tenus", c: "RDV tenus", n: x.faits.length, d: delai(tenus, " la prise") || (avenir ? fmt.format(avenir) + " encore à venir" : ""), avenir, rien: avenir >= x.pris.length }, { t: "Ventes", c: "Ventes", n: x.ventes.length, d: delai(vendus, " le rendez-vous") }];
}
function blocEntonnoir(x) {
  const l = etapesEntonnoir(x), max = Math.max(1, ...l.map((e) => e.n));
  const phrase = x.ventes.length && l[0].n ? "Une vente demande " + fmt.format(Math.round(l[0].n / x.ventes.length)) + " entreprises appelées et " + fmt1.format(x.pris.length / x.ventes.length) + " rendez-vous pris."
    : x.pris.length && l[0].n ? "Un rendez-vous demande " + fmt1.format(l[0].n / x.pris.length) + " entreprises appelées." : "";
  // Sans appel, un ruban ne dirait rien de juste : les comptes suffisent.
  const tete = h("div", { class: "ruban-tete" }, l.map((e) => h("div", null, h("span", { class: "long" }, e.t), h("span", { class: "court" }, e.c), h("b", null, fmt.format(e.n)), e.d ? h("small", null, icone("horloge"), e.d) : null)));
  if (!l[0].n) return blocPilotage("bloc-entonnoir", "Du premier appel à la vente", "Le ruban se dessine dès les premiers appels notés sur la période.", tete);
  const texte = l.map((e, i) => e.t + " : " + fmt.format(e.n) + (i && l[i - 1].n && e.n <= l[i - 1].n ? " (" + pct(e.n / l[i - 1].n) + " de l'étape d'avant)" : "")).join(" ; ") + ".";
  const ruban = graphique(128, (W, H) => {
    const N = l.length, pas = W / N, X = (i) => pas * (i + .5), h_ = (i) => Math.max(l[i].n ? 3 : 1, (H - 12) * l[i].n / max), C = H / 2;
    const bord = (sens) => { let d = "", y = (i) => C + sens * h_(i) / 2; const ordre = sens < 0 ? l.map((_, i) => i) : l.map((_, i) => N - 1 - i);
      ordre.forEach((i, k) => { const x0 = sens < 0 ? pas * i : pas * (i + 1), x1 = sens < 0 ? pas * (i + 1) : pas * i; if (!k) d += (sens < 0 ? "M" : "L") + x0 + " " + y(i); d += "L" + (X(i) + sens * -1 * pas * .16) + " " + y(i); if (k < N - 1) { const j = ordre[k + 1], xj = X(j) - sens * -1 * pas * .16, m = (X(i) + X(j)) / 2; d += "C" + m + " " + y(i) + " " + m + " " + y(j) + " " + xj + " " + y(j); } else d += "L" + x1 + " " + y(i); }); return d; };
    const svg = s_("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": fr(texte) });
    svg.appendChild(s_("path", { d: bord(-1) + bord(1) + "Z", class: "gr-ruban" }));
    l.forEach((e, i) => {
      if (!i || !l[i - 1].n || e.n > l[i - 1].n || e.rien) return;
      const part = e.n / l[i - 1].n, cx = pas * i, R = Math.min(23, pas * .3), P = 2 * Math.PI * (R - 3.5);
      const g = s_("g", { transform: "translate(" + cx + " " + C + ")" }, s_("circle", { r: R, class: "gr-rond" }), s_("circle", { r: R - 3.5, class: "gr-piste" }), s_("circle", { r: R - 3.5, class: "gr-part", "stroke-dasharray": P * part + " " + P, transform: "rotate(-90)" }), s_("text", { y: 4, class: "gr-texte fort", "text-anchor": "middle" }, pct(part)));
      g.addEventListener("mousemove", (ev) => bulle.montrer(ev.clientX, ev.clientY, l[i - 1].t + ", puis " + e.t.toLowerCase(), [[fmt.format(e.n), "sur " + fmt.format(l[i - 1].n)], [pct(part), "passent à l'étape d'après"]].concat(e.avenir ? [[fmt.format(e.avenir), "encore à venir"]] : [])));
      g.addEventListener("mouseleave", () => bulle.cacher());
      svg.appendChild(g);
    });
    return svg;
  });
  return blocPilotage("bloc-entonnoir", "Du premier appel à la vente", phrase, [tete, ruban]);
}
function blocAppelants(x, jours) {
  if (!x.appelants.length || pilotageUi.qui) return null;
  const ouvres = jours.filter(jourOuvre).slice(-30), n = Math.max(1, ouvres.length), moy = x.appels.length ? 100 * x.appels.filter((a) => a.issue === "rdv").length / x.appels.length : 0, actifs = x.appelants.filter((a) => a.appels >= 30);
  // Comparer des personnes demande encore plus de prudence : un écart ne se dit que si le hasard ne suffit pas à l'expliquer.
  const total = actifs.reduce((s, a) => ({ n: s.n + a.appels, r: s.r + a.rdv }), { n: 0, r: 0 }), premier = actifs.slice().sort((a, b) => b.rdv / b.appels - a.rdv / a.appels)[0];
  const net = actifs.length > 1 && ecartNet(premier.rdv, premier.appels, total.r - premier.rdv, total.n - premier.appels) >= seuilNet(actifs.length);
  const phrase = net ? premier.nom + " obtient " + fmt1.format(100 * premier.rdv / premier.appels) + " rendez-vous pour 100 appels, contre " + fmt1.format(moy) + " en moyenne."
    : actifs.length > 1 ? "Aucun écart net entre les appelants : à " + fmt1.format(moy) + " rendez-vous pour 100 appels en moyenne, ces différences peuvent venir du hasard." : "";
  const ouvrir = (nom) => { if (!estGerant()) return; pilotageUi.qui = nom; rendrePilotage(); $("#v-pilotage").scrollTop = 0; };
  return blocPilotage("bloc-appelants", x.perso ? "Vos appels" : "Appelants", phrase, h("div", { class: "defile-x" }, h("table", { class: "tableau tableau-equipe" },
    h("thead", null, h("tr", null, h("th", { scope: "col" }, "Appelant"), h("th", { scope: "col" }, "Rythme"), h("th", { scope: "col" }, "Appels"), h("th", { scope: "col" }, "Par jour"), h("th", { scope: "col" }, "Joints"), h("th", { scope: "col" }, "RDV"), h("th", { scope: "col" }, "Pour 100 appels"))),
    h("tbody", null, x.appelants.map((a) => h("tr", estGerant() ? { class: "cliquable", onclick: () => ouvrir(a.nom) } : null, h("th", { scope: "row" }, estGerant() ? h("button", { class: "lien-nom", type: "button", onclick: (e) => { e.stopPropagation(); ouvrir(a.nom); } }, a.nom) : a.nom),
      h("td", null, tendance(ouvres.map((d) => a.parJour[d] || 0), { largeur: 96, texte: "Appels par jour ouvré : " + ouvres.map((d) => a.parJour[d] || 0).join(", ") })),
      h("td", null, fmt.format(a.appels)), h("td", null, fmt1.format(a.appels / n)), h("td", null, partDe(a.joints, a.appels)), h("td", null, fmt.format(a.rdv)), h("td", null, a.appels ? fmt1.format(100 * a.rdv / a.appels) : "0")))))));
}
function blocCommerciaux(x) {
  if (!x.commerciaux.length) return null;
  const l = x.commerciaux.filter((c) => c.faits >= 5).sort((a, b) => b.ventes / b.faits - a.ventes / a.faits), v = l[0], t = l.reduce((s, c) => ({ f: s.f + c.faits, v: s.v + c.ventes }), { f: 0, v: 0 });
  const net = l.length > 1 && v.ventes && ecartNet(v.ventes, v.faits, t.v - v.ventes, t.f - v.faits) >= seuilNet(l.length);
  const phrase = net ? v.c.nom + " vend une fois sur " + fmt1.format(v.faits / v.ventes) + ", contre une fois sur " + fmt1.format(t.f / t.v) + " en moyenne." : t.v && !x.perso ? "Une vente pour " + fmt1.format(t.f / t.v) + " rendez-vous faits en moyenne" + (l.length > 1 ? ", sans écart net entre les commerciaux." : ".") : "";
  return blocPilotage("bloc-commerciaux", x.perso ? "Vos rendez-vous" : "Commerciaux", phrase, h("div", { class: "defile-x" }, h("table", { class: "tableau" },
    h("thead", null, h("tr", null, h("th", { scope: "col" }, "Commercial"), h("th", { scope: "col" }, "RDV reçus"), h("th", { scope: "col" }, "À venir"), h("th", { scope: "col" }, "Faits"), h("th", { scope: "col" }, "Ventes"), h("th", { scope: "col" }, "Chiffre"))),
    h("tbody", null, x.commerciaux.map((c) => h("tr", null, h("th", { scope: "row" }, c.c.nom), h("td", null, fmt.format(c.pris)), h("td", null, fmt.format(c.avenir)), h("td", null, fmt.format(c.faits)),
      h("td", null, fmt.format(c.ventes) + (c.ventes && c.faits ? " (" + partDe(c.ventes, c.faits) + ")" : "")), h("td", null, c.ca ? fmtEuros.format(c.ca) : "")))))));
}
// La période face à celle d'avant : quatre mesures, l'écart, et la tendance des douze dernières semaines ou des derniers jours.
function blocChiffres(x, y, serie) {
  const tuile = (n, titre, sous, e, valeurs) => h("div", { class: "tuile" }, h("span", null, titre), h("b", null, n), h("div", { class: "tuile-pied" }, sous ? h("small", null, sous) : null, e),
    valeurs && valeurs.length > 4 && valeurs.some(Boolean) ? tendance(valeurs.slice(-24), { largeur: 160, hauteur: 26, plein: true, texte: titre + " par jour" }) : null);
  const taux = x.appels.length ? x.joints / x.appels.length : 0, tauxY = y && y.appels.length ? y.joints / y.appels.length : null;
  return h("div", { class: "tuiles" },
    tuile(fmt.format(x.appels.length), "Appels", x.appels.length ? pluriel(x.joints, "joint") : "", ecart(x.appels.length, y && y.appels.length), serie.appels),
    tuile(x.appels.length ? partDe(x.joints, x.appels.length) : "…", "Taux de réponse", x.appels.length ? "des appels aboutissent" : "aucun appel sur la période", y && tauxY !== null ? ecart(taux, tauxY, { points: true, z: ecartNet(x.joints, x.appels.length, y.joints, y.appels.length) }) : null),
    tuile(fmt.format(x.pris.length), "Rendez-vous pris", x.appels.length ? fmt1.format(100 * x.appels.filter((a) => a.issue === "rdv").length / x.appels.length) + " pour 100 appels" : "", ecart(x.pris.length, y && y.pris.length), serie.rdvs),
    tuile(fmt.format(x.ventes.length), "Ventes", x.ca ? fmtEuros.format(x.ca) : x.faits.length ? partDe(x.ventes.length, x.faits.length) + " des rendez-vous faits" : "", ecart(x.ventes.length, y && y.ventes.length)));
}

function rendrePilotage() {
  const v = $("#v-pilotage");
  if (!v || v.hidden) return;
  const haut = v.scrollTop, remettre = garderFocus(v);
  bulle.cacher();
  const x = chiffresPilotage(pilotageUi.periode), y = pilotageUi.periode === "tout" ? null : chiffresPilotage(pilotageUi.periode, true), serie = serieJours(x);
  vider(v);
  // Une rangée de réglages, qui vaut pour tout ce qui suit.
  const gerant = estGerant() && partageActif(), q = perimetreActuel();
  const gens = gerant ? Array.from(new Set(tousLesAppels((a) => !a.importe && a.par && appelDuPerimetre(a, q)).map((a) => a.par).concat(etat.equipe.commerciaux.filter((c) => commercialDuPerimetre(c, q)).map((c) => c.nom)))).sort((a, b) => a.localeCompare(b, "fr")) : [];
  if (pilotageUi.qui && gerant && !gens.includes(pilotageUi.qui)) gens.push(pilotageUi.qui);
  v.appendChild(h("div", { class: "reglages-pilotage" },
    h("div", { class: "segments", role: "group", "aria-label": "Période" }, PERIODES.map(([k, t]) => h("button", { type: "button", "data-k": "periode:" + k, "aria-pressed": String(pilotageUi.periode === k), onclick: () => { pilotageUi.periode = k; rendrePilotage(); } }, t))),
    h("select", { class: "saisie select-perimetre" + (/^mois:|^libre/.test(pilotageUi.periode) ? " choisi" : ""), "data-k": "mois", "aria-label": "Par mois ou dates libres", onchange: (e) => { if (e.target.value) { pilotageUi.periode = e.target.value; rendrePilotage(); } } },
      h("option", { value: "", selected: !/^mois:|^libre/.test(pilotageUi.periode) || null }, "Par mois"), moisConnus().map((m) => h("option", { value: "mois:" + m, selected: pilotageUi.periode === "mois:" + m || null }, majuscule(moisTexte(m + "-01")))), h("option", { value: "libre", selected: pilotageUi.periode === "libre" || null }, "Dates libres")),
    pilotageUi.periode === "libre" ? h("span", { class: "dates-libres" }, ["de", "a"].map((c) => { const d = debutPeriode("libre"), i = h("input", { class: "saisie", type: "date", max: aujourdhui(), value: c === "de" ? d.jour : d.jourFin ? ajouterJours(d.jourFin, -1) : aujourdhui(), "aria-label": c === "de" ? "Du" : "Au", "data-k": "date:" + c }); quandDate(i, (v) => { if (v) { pilotageUi[c] = v; rendrePilotage(); } }); return i; })) : null,
    gens.length > 1 ? h("select", { class: "saisie select-perimetre", "data-k": "qui", "aria-label": "De qui", onchange: (e) => { pilotageUi.qui = e.target.value; rendrePilotage(); } }, h("option", { value: "", selected: !pilotageUi.qui || null }, "Toute l'équipe"),
      gens.map((n) => h("option", { value: n, selected: n === pilotageUi.qui || null }, n))) : null,
    h("div", { class: "fin" }, partage.espace ? h("button", { class: "btn btn-petit seulement-large", type: "button", onclick: ouvrirActivite }, icone("horloge"), "Activité") : null,
      h("button", { class: "btn btn-petit", type: "button", disabled: (!x.appels.length && !x.pris.length) || null, "aria-label": "Exporter le pilotage", onclick: () => exporterPilotage(x) }, icone("exporter"), "Exporter"))));
  // Le mois en cours : la projection ne dépend pas de la période choisie.
  const mois = moisActuel(), qui = x.q && (x.perso || x.q.personne) ? x.q : null;
  const joursPris = qui ? etat.rdvs.filter((r) => r.type === "rdv" && r.creeLe && (r.source === "phoning" || r.source === "manuel") && qui.rdv(r)).map((r) => isoLocal(new Date(r.creeLe))) : rdvsPrisLe(q);
  const objectif = qui ? 0 : objectifDuPerimetre(q, mois), pr = projeterMois(joursPris, objectif);
  const leMois = h("section", { class: "instant carte-mois", "aria-label": "Le mois" }, h("h3", null, "Rendez-vous pris en " + nomMois(mois) + (x.perso ? "" : x.nomPerimetre ? ", " + x.nomPerimetre : "")),
    h("div", { class: "instant-mois" }, h("p", { class: "instant-chiffre" }, fmt.format(pr.fait)), objectif ? h("p", { class: "sur" }, "sur " + fmt.format(objectif) + " visés") : null),
    pr.fait || objectif ? graphMois(pr, { hauteur: 150 }) : null, h("p", { class: "instant-phrase" }, phraseProjection(pr)),
    !qui && peutReglerObjectifs() ? h("div", { class: "actions" }, h("button", { class: "btn btn-petit", type: "button", onclick: ouvrirObjectifs }, objectif ? "Objectifs du mois" : "Fixer un objectif")) : null);
  const detail = pilotageUi.periode === "jour" ? null : blocPilotage("bloc-jours", "Jour par jour", phraseJours(x, y, serie.jours), !x.appels.length && !x.pris.length ? null : [
    graphJours(serie.jours, [{ nom: "Appels", valeurs: serie.appels, couleur: "var(--serie-1)" }, { nom: "Rendez-vous pris", valeurs: serie.rdvs, couleur: "var(--serie-2)" }], { hauteurRangee: 108 }),
    tableauDe("Jour par jour", ["Jour", "Appels", "Rendez-vous pris"], serie.jours.map((d, i) => [majuscule(jourTexte(d)), fmt.format(serie.appels[i]), fmt.format(serie.rdvs[i])]).reverse())]);
  const qualite = blocQualiteRdv(x.pris), objections = blocStatsObjections(x.appels, "Objections entendues");
  if (qualite) { qualite.id = "bloc-qualite"; qualite.classList.add("carte-pilotage"); }
  if (objections) { objections.id = "bloc-objections"; objections.classList.add("carte-pilotage"); }
  ajouter(v, [x.perso ? h("p", { class: "aide" }, "Vos chiffres : vos appels, les rendez-vous que vous avez pris ou reçus.") : null,
    h("div", { class: "grille-pilotage" }, h("div", { class: "moitie-large" }, leMois), h("div", { class: "moitie" }, blocChiffres(x, y, serie)), h("div", { class: "pleine" }, blocEntonnoir(x)),
      h("div", { class: "moitie-large colonne" }, detail, blocMarche(x), blocAppelants(x, serie.jours), qualite),
      h("div", { class: "moitie colonne" }, blocSemaine(x), blocCommerciaux(x), blocCampagnesPilotage(q), objections))]);
  remettre();
  v.scrollTop = haut;
}
function blocCampagnesPilotage(q) {
  const actives = etat.campagnes.filter((c) => !c.archivee && (!estGerant() || campagneDuPerimetre(c, q)));
  if (!actives.length || pilotageUi.qui) return null;
  return blocPilotage("bloc-campagnes", "Campagnes en cours", "", h("div", { class: "groupe-liste" }, actives.map((c) => {
    const s = statsCampagne(c), phrase = avanceeCampagne(c, s);
    return h("button", { class: "ligne", type: "button", onclick: () => ouvrirCampagne(c) },
      h("span", { class: "personne-texte" }, h("b", null, c.nom), h("small", null, pluriel(s.appeles, "appelé") + " sur " + fmt.format(s.total) + ", " + pluriel(s.rdv, "RDV", "RDV") + (c.objectif ? " sur " + fmt.format(c.objectif) + " visés" : "") + ". " + phrase)),
      h("span", { class: "fin" }, icone("chevron")));
  })));
}
function exporterPilotage(x) {
  const feuilles = [
    { nom: "Synthèse", colonnes: [{ titre: "Indicateur", largeur: 26 }, { titre: "Valeur", largeur: 14, type: "nombre" }],
      lignes: [["Appels", x.appels.length], ["Joints", x.joints], ["Rendez-vous pris", x.pris.length], ["Rendez-vous faits", x.faits.length], ["Ventes", x.ventes.length], ["Chiffre des ventes (euros)", x.ca]] },
    { nom: "Appelants", colonnes: [{ titre: "Rang", largeur: 7, type: "entier" }, { titre: "Appelant", largeur: 20 }, { titre: "Appels", largeur: 9, type: "entier" }, { titre: "Joints", largeur: 9, type: "entier" }, { titre: "RDV", largeur: 8, type: "entier" }, { titre: "RDV pour 100 appels", largeur: 18, type: "decimal" }],
      lignes: x.appelants.map((a, i) => [i + 1, a.nom, a.appels, a.joints, a.rdv, a.appels ? Math.round(1000 * a.rdv / a.appels) / 10 : 0]) },
    { nom: "Commerciaux", colonnes: [{ titre: "Commercial", largeur: 20 }, { titre: "RDV reçus", largeur: 11, type: "entier" }, { titre: "À venir", largeur: 9, type: "entier" }, { titre: "Faits", largeur: 8, type: "entier" }, { titre: "Ventes", largeur: 8, type: "entier" }, { titre: "Chiffre (euros)", largeur: 14, type: "nombre" }],
      lignes: x.commerciaux.map((c) => [c.c.nom, c.pris, c.avenir, c.faits, c.ventes, c.ca]) },
    { nom: "Objections", colonnes: [{ titre: "Objection", largeur: 26 }, { titre: "Entendue", largeur: 11, type: "entier" }, { titre: "RDV malgré tout", largeur: 16, type: "entier" }, { titre: "Taux de RDV (%)", largeur: 15, type: "decimal" }],
      lignes: statsObjections(x.appels).map((o) => [o.texte, o.n, o.rdv, Math.round(1000 * o.rdv / o.n) / 10]) },
    { nom: "Qualité RDV", colonnes: [{ titre: "Appelant", largeur: 20 }, { titre: "RDV notés", largeur: 11, type: "entier" }, { titre: "Bien qualifiés", largeur: 14, type: "entier" }, { titre: "À moitié", largeur: 10, type: "entier" }, { titre: "Pas qualifiés", largeur: 13, type: "entier" }],
      lignes: qualiteParAppelant(x.pris).map((q) => [q.nom, q.notes, q.bon, q.moyen, q.mauvais]) },
    { nom: "Appels", colonnes: [{ titre: "Le", largeur: 18 }, { titre: "Appelant", largeur: 16 }, { titre: "Issue", largeur: 16 }, { titre: "Entreprise", largeur: 34 }, { titre: "Ville", largeur: 20 }, { titre: "Campagne", largeur: 30 }],
      lignes: tousLesAppelsAvecProspect(x.appels).map(([a, p]) => [new Date(a.le).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }), a.par || "", statutDe(a.issue).nom, p ? nomAffiche(p) : "", p ? p.ville : "", (campagneDe(a.campagne) || {}).nom || ""]) },
    { nom: "Rendez-vous", colonnes: [{ titre: "Date", largeur: 11, type: "date" }, { titre: "Heure", largeur: 8 }, { titre: "Commercial", largeur: 16 }, { titre: "Entreprise", largeur: 34 }, { titre: "Pris par", largeur: 14 }, { titre: "État", largeur: 10 }, { titre: "Résultat", largeur: 14 }, { titre: "Montant (euros)", largeur: 14, type: "nombre" }, { titre: "Saisi dans le CRM", largeur: 16 }],
      lignes: x.pris.concat(x.faits.filter((r) => !x.pris.includes(r))).sort(triRdv).map((r) => [r.date, r.heure, (commercialDe(r.commercial) || {}).nom || "", r.titre, r.prisPar || "", { prevu: "Prévu", fait: "Fait", annule: "Annulé" }[r.statut] || "",
        (RESULTATS.find((y) => y[0] === r.resultat) || ["", ""])[1], r.montant === null || r.montant === undefined || r.montant === "" ? null : Number(r.montant), r.crm ? "Oui" : "Non"]) },
    feuilleInfos([["Période", nomPeriode() + (x.d.jour ? ", depuis le " + dateTexte(x.d.jour) : "")], ["Espace", partage.espace ? partage.espace.nom : "Cet appareil"]])
  ];
  livrer("Gonyali pilotage " + jourFichier(), feuilles, "Pilotage exporté vers Excel.");
}
function tousLesAppelsAvecProspect(appels) {
  const ids = new Set(appels.map((a) => a.id || a.le + a.par));
  const l = [];
  for (const id in etat.etats) for (const a of etat.etats[id].appels || []) if (ids.has(a.id || a.le + a.par)) l.push([a, etat.parId.get(id)]);
  return l.sort((x, y) => String(y[0].le).localeCompare(String(x[0].le)));
}
