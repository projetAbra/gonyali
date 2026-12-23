/* La page du jour : ce qu'il y a à faire maintenant, selon ce que chacun fait. Un téléprospecteur y trouve sa file et l'heure qui
   lui est favorable ; un commercial, son prochain rendez-vous et l'heure du départ ; l'encadrement, où en est le mois face à
   l'objectif, chaque agence, et ce qui mérite un coup d'œil. Une même personne qui a plusieurs missions voit les siennes réunies. */

const jourUi = { tousLesConstats: false, trajet: "" };

/* ---------- Qui je suis, pour l'outil ---------- */
function monCommercial() {
  if (!partageActif()) return etat.equipe.commerciaux.length === 1 ? etat.equipe.commerciaux[0] : null;
  const nom = normaliser(monNom());
  return etat.equipe.commerciaux.find((c) => c.membre === monId() || (!c.membre && nom && normaliser(c.nom) === nom)) || null;
}
function mesCampagnes() { const moi = monNom(); return etat.campagnes.filter((c) => !c.archivee && (!partageActif() || c.appelants.includes(moi))); }
// Ma file, toutes campagnes confondues : les rappels dus d'abord, puis chaque campagne à tour de rôle.
function maFile() {
  const pour = new Map(), files = mesCampagnes().map((c) => { const l = fileAppels(c, c.facon !== "partagee" && partageActif() && c.appelants.length > 1 ? monNom() : ""); l.forEach((p) => { if (!pour.has(p)) pour.set(p, c); }); return l; });
  const estRappel = (p) => etatDe(p).statut === "rappeler", rappels = [], suite = [];
  files.forEach((l) => l.filter((p) => estRappel(p) && rappelPourMoi(p, etatDe(p))).forEach((p) => { if (!rappels.includes(p)) rappels.push(p); }));
  const restes = files.map((l) => l.filter((p) => !estRappel(p))), vus = new Set(rappels);
  for (let i = 0; restes.some((l) => i < l.length); i++) restes.forEach((l) => { const p = l[i]; if (p && !vus.has(p)) { vus.add(p); suite.push(p); } });
  return { liste: rappels.concat(suite), rappels: rappels.length, campagnePour: (p) => pour.get(p) || null };
}
// Les métiers de la file que l'heure favorise.
function metiersDuMoment(liste) {
  const a = analyse(), hh = new Date().getHours(), n = {};
  liste.forEach((p) => { if (p.famille) n[p.famille] = (n[p.famille] || 0) + 1; });
  return Object.keys(n).map((k) => ({ k, n: n[k], cr: meilleurCreneau(a, k) })).filter((x) => x.cr && x.cr.source !== "equipe" && hh >= x.cr.de && hh < x.cr.a).sort((x, y) => y.n - x.n);
}

/* ---------- La carte du moment : une seule, en noir ---------- */
function carteInstant(titre, enfants, attrs) { return h("section", Object.assign({ class: "instant", "aria-label": titre }, attrs || {}), h("h3", null, titre), enfants); }

function instantAppels() {
  const f = maFile(), j = bilanDuJour(monNom(), monId()), objectif = Math.max(0, ...mesCampagnes().map((c) => c.objectifAppels || 0)), moment = metiersDuMoment(f.liste)[0], cr = meilleurCreneau(analyse(), "");
  const hh = new Date().getHours();
  let phrase = "";
  if (moment) phrase = "C'est la bonne heure pour " + phraseFamille(moment.k) + " (" + moment.cr.de + " h à " + moment.cr.a + " h) : " + (moment.n > 1 ? fmt.format(moment.n) + " passent" : "1 passe") + " en tête de votre liste.";
  else if (cr && hh >= cr.de && hh < cr.a) phrase = "C'est la meilleure heure de la journée : " + pct(cr.taux) + " de réponse " + plageTexte(cr) + ", contre " + pct(cr.reste) + " le reste du temps.";
  else if (cr && hh < cr.de) phrase = "La meilleure heure arrive : " + pct(cr.taux) + " de réponse " + plageTexte(cr) + ".";
  const reste = Math.max(0, objectif - j.appels);
  return carteInstant("Vos appels du jour", [
    h("div", { class: "instant-corps" }, objectif ? anneauProgres(j.appels / objectif, { centre: fmt.format(j.appels), texte: j.appels + " appels sur " + objectif }) : h("p", { class: "instant-chiffre" }, fmt.format(j.appels)),
      h("div", { class: "instant-texte" }, h("p", { class: "fort" }, objectif ? (reste ? (reste > 1 ? "Encore " + fmt.format(reste) + " appels" : "Encore un appel") + " pour vos " + fmt.format(objectif) : "Objectif du jour atteint") : j.appels > 1 ? "appels passés" : "appel passé"),
        h("p", null, pluriel(j.joints, "joint") + ", " + pluriel(j.rdv, "rendez-vous pris", "rendez-vous pris") + "."))),
    phrase ? h("p", { class: "instant-conseil" }, icone("etincelle"), h("span", null, phrase)) : null,
    h("div", { class: "actions" }, f.liste.length ? h("button", { class: "btn btn-plein btn-grand", type: "button", onclick: () => modeAppels(f.liste, { titre: "Vos appels", campagnePour: f.campagnePour }) }, icone("telephone"), f.rappels ? "Commencer par " + pluriel(f.rappels, "rappel") : "Appeler")
      : h("button", { class: "btn", type: "button", onclick: () => montrerOnglet("prospects") }, "Choisir des prospects"),
      h("span", { class: "aide" }, f.liste.length ? fmt.format(f.liste.length) + " dans la file" : "Votre file est vide."))
  ]);
}

// Le prochain rendez-vous d'un commercial, et quand partir.
function prochainRdv(c) {
  const auj = aujourdhui(), m = maintenantMinutes();
  return etat.rdvs.filter((r) => r.commercial === c.id && r.type !== "occupe" && r.statut === "prevu" && (r.date > auj || (r.date === auj && minutesDe(r.heure) + r.duree > m))).sort(triRdv)[0] || null;
}
function instantRdv(c) {
  const r = prochainRdv(c), auj = aujourdhui();
  if (!r) return carteInstant("Prochain rendez-vous", [h("p", { class: "fort" }, "Aucun rendez-vous à venir."), h("p", { class: "instant-conseil" }, icone("route"), h("span", null, "Une journée libre se remplit vite : Gonyali prépare une tournée de bons prospects, proches les uns des autres.")),
    h("div", { class: "actions" }, c.canal === "distance" ? h("button", { class: "btn btn-plein btn-grand", type: "button", onclick: () => appelerSelection() }, icone("telephone"), "Appeler des prospects")
      : h("button", { class: "btn btn-plein btn-grand", type: "button", onclick: () => { let d = auj; while (!jourOuvre(d)) d = ajouterJours(d, 1); etat.agenda.commercial = c.id; etat.agenda.date = d; montrerOnglet("agenda"); preparerTournee(c, d); } }, icone("route"), "Préparer une tournée"))]);
  const p = r.prospectId ? etat.parId.get(r.prospectId) : null, tel = r.tel || (p && p.tel);
  let quand = "";
  if (c.canal !== "distance" && posDe(r)) {
    const plan = planDe(c, r.date), hor = horaires(plan), k = plan.points.findIndex((x) => x.rdv === r);
    if (k > 0) {
      const leg = plan.legs[k - 1], avant = plan.points[k - 1], env = plan.estime ? "environ " : "";
      if (avant.type === "depart") quand = "Partir à " + heureTexte(hor.partir) + " : " + env + dureeTexte(leg.duree) + " de route depuis " + (avant.lieu === "domicile" ? "chez vous" : "l'agence") + ".";
      else quand = (hor.points[k].marge < 0 ? "Attention, " + dureeTexte(-hor.points[k].marge) + " de retard prévus : " : "") + env + dureeTexte(leg.duree) + " de route après " + (nomLisible(avant.rdv.titre) || "le rendez-vous précédent") + ".";
      // Les vrais temps de route arrivent de l'IGN, puis la carte se met à jour.
      if (plan.estime && jourUi.trajet !== plan.cle) { jourUi.trajet = plan.cle; calculerRoute(plan).then((ok) => { if (ok && ongletActuel === "aujourdhui") rendreAujourdhui(); }); }
    }
  } else if (c.canal === "distance") quand = "À distance, par téléphone ou en visio.";
  const pas = r.passation && r.passation.besoin ? "Besoin : " + r.passation.besoin : r.note || "";
  const dans = r.date === auj ? "Aujourd'hui" : r.date === ajouterJours(auj, 1) ? "Demain" : majuscule(jourTexte(r.date));
  return carteInstant("Prochain rendez-vous", [
    h("div", { class: "instant-rdv" }, h("p", { class: "instant-chiffre" }, heureTexte(minutesDe(r.heure))), h("div", { class: "instant-texte" }, h("p", { class: "fort" }, titreRdv(r)), h("p", null, [dans, r.ville].filter(Boolean).join(", ")))),
    quand ? h("p", { class: "instant-conseil" }, icone(c.canal === "distance" ? "telephone" : "voiture"), h("span", null, quand)) : null,
    pas ? h("p", { class: "instant-conseil" }, icone("bulle"), h("span", null, pas)) : null,
    h("div", { class: "actions" }, c.canal !== "distance" && posDe(r) ? h("a", { class: "btn btn-plein btn-grand", href: "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" + r.lat.toFixed(6) + "," + r.lon.toFixed(6), target: "_blank", rel: "noopener" }, icone("route"), "Y aller") : null,
      tel ? h("a", { class: "btn" + (c.canal === "distance" ? " btn-plein btn-grand" : ""), href: "tel:" + tel.replace(/[^\d+]/g, "") }, icone("telephone"), "Appeler") : null,
      h("button", { class: "btn", type: "button", onclick: () => ouvrirRdvFiche(r) }, "Préparer"))
  ]);
}
// Sur le terrain : ce qu'il y a à voir autour de soi, entre deux rendez-vous.
function entreeTerrain() {
  return h("div", { class: "groupe-liste" }, h("button", { class: "ligne depart", type: "button", "data-k": "terrain", onclick: ouvrirTerrain }, h("span", { class: "rond" }, icone("viser")),
    h("span", { class: "personne-texte" }, h("b", null, "Autour de moi"), h("small", null, "Les prospects à voir d'ici, et le résultat de chaque visite en un geste.")), h("span", { class: "fin" }, icone("chevron"))));
}

// Le mois de l'équipe : ce qui est pris, où l'on arrive, et ce qu'il faut par jour pour tenir l'objectif.
function phraseProjection(pr) {
  if (!pr.fait && pr.rythme === null) return "La projection arrive après cinq jours d'appels.";
  if (pr.atteint) return "L'objectif est atteint" + (pr.attendu !== null && pr.haut > pr.fait ? ", et le mois finirait entre " + fmt.format(pr.bas) + " et " + fmt.format(pr.haut) + "." : ".");
  if (pr.attendu === null) return pr.objectif && pr.besoin ? "Il faut " + fmt1.format(pr.besoin) + " rendez-vous par jour ouvré pour tenir l'objectif." : "La projection arrive après cinq jours d'appels.";
  const fin = "À ce rythme, " + (pr.bas === pr.haut ? pluriel(pr.haut, "rendez-vous", "rendez-vous") : "entre " + fmt.format(pr.bas) + " et " + fmt.format(pr.haut) + " rendez-vous") + " le " + dateLocale(pr.fin).getDate() + ".";
  if (!pr.objectif) return fin;
  if (pr.restants < .3) return fin;
  if (pr.rythme >= pr.besoin) return fin + " L'objectif est à portée.";
  return fin + " Pour l'objectif, il en faudrait " + fmt1.format(pr.besoin) + " par jour ouvré ; l'équipe en prend " + fmt1.format(pr.rythme) + ".";
}
function instantMois(q) {
  const mois = moisActuel(), objectif = objectifDuPerimetre(q, mois), pr = projeterMois(rdvsPrisLe(q), objectif);
  return carteInstant("Rendez-vous pris en " + nomMois(mois) + (q.tout ? "" : ", " + q.nom), [
    h("div", { class: "instant-mois" }, h("p", { class: "instant-chiffre" }, fmt.format(pr.fait)), objectif ? h("p", { class: "sur" }, "sur " + fmt.format(objectif) + " visés") : null),
    graphMois(pr, { hauteur: 124 }),
    h("p", { class: "instant-phrase" }, phraseProjection(pr)),
    h("div", { class: "actions" }, h("button", { class: "btn btn-plein", type: "button", onclick: () => montrerOnglet("pilotage") }, icone("graphique"), "Voir le pilotage"),
      peutReglerObjectifs() ? h("button", { class: "btn", type: "button", onclick: ouvrirObjectifs }, objectif ? "Objectifs" : "Fixer un objectif") : null)
  ]);
}

/* ---------- Ce qui m'attend ---------- */
function mesTaches(q) {
  const l = [], ajoute = (cle, n, ic, texte, fn, urgent) => { if (n) l.push({ cle, n, ic, texte, fn, urgent }); };
  const com = monCommercial(), gerant = estGerant() && partageActif(), m = maintenantMinutes();
  const dansMaListe = (r) => rdvMeConcerne(r, q);
  if (!gerant || mesCampagnes().length) { const f = maFile(); ajoute("rappels", f.rappels, "horloge", f.rappels > 1 ? "Rappels à passer" : "Rappel à passer", () => modeAppels(f.liste.slice(0, f.rappels), { titre: "Rappels du jour", campagnePour: f.campagnePour }), true); }
  const conf = aConfirmer().filter(dansMaListe), saisir = aSaisir().filter(dansMaListe), rel = com || gerant ? aRelancer().filter((r) => (gerant ? dansMaListe(r) : r.commercial === com.id)) : [];
  ajoute("confirmer", conf.length, "bulle", "À confirmer pour " + jourTexte(prochainJourOuvre()), ouvrirAConfirmer, m > 840);
  if (com) ajoute("noter", aNoter().length, "coche", "Résultats de rendez-vous à noter", ouvrirANoter, true);
  ajoute("relancer", rel.length, "annuler", rel.length > 1 ? "Relances à faire" : "Relance à faire", ouvrirARelancer, true);
  ajoute("saisir", saisir.length, "copier", "À saisir dans le CRM", ouvrirASaisir);
  return l;
}
function listeTaches(l) {
  return h("div", { class: "groupe-liste taches" }, l.map((x) => h("button", { class: "ligne tache", type: "button", "data-k": "tache:" + x.cle, onclick: x.fn }, icone(x.ic), h("span", null, x.texte),
    h("span", { class: "fin" }, h("b", { class: "nombre" + (x.urgent ? " urgent" : "") }, fmt.format(x.n)), icone("chevron")))));
}

/* ---------- À regarder : les constats, chacun avec son geste ---------- */
function blocConstats(q, perso) {
  const l = constatsDuJour(q, perso);
  if (!l.length) return null;
  const montres = jourUi.tousLesConstats ? l : l.slice(0, 3);
  return h("section", { class: "bloc" }, h("div", { class: "tete-bloc" }, h("h3", { class: "titre-bloc" }, "À regarder"), l.length > 3 ? h("button", { class: "btn btn-petit btn-texte", type: "button", "data-k": "constats", "aria-expanded": String(jourUi.tousLesConstats), onclick: () => { jourUi.tousLesConstats = !jourUi.tousLesConstats; rendreAujourdhui(); } }, jourUi.tousLesConstats ? "Réduire" : "Tout voir (" + l.length + ")") : null),
    h("div", { class: "groupe-liste constats" }, montres.map((c) => h("article", { class: "constat " + (c.ton || ""), "data-constat": c.cle }, h("span", { class: "rond" }, icone(c.icone)),
      h("div", null, h("p", { class: "fort" }, c.titre), c.detail ? h("p", { class: "aide" }, c.detail) : null, c.action ? h("button", { class: "btn btn-petit", type: "button", "data-k": "constat:" + c.cle, onclick: c.action.fn }, c.action.texte) : null)))));
}

/* ---------- Les agences face à leur objectif ---------- */
function blocAgences(q) {
  if (!partageActif()) return null;
  const mois = moisActuel(), eqs = partage.org.equipes.filter((e) => q.tout || (q.equipes && q.equipes.has(e.id)));
  if (eqs.length < 2) return null;
  const l = eqs.map((e) => {
    const qe = { tout: false, equipes: new Set([e.id]), membres: new Set(partage.membres.filter((m) => m.equipe === e.id).map((m) => m.id)) };
    return { e, pr: projeterMois(rdvsPrisLe(qe), objectifFixe(mois, e.id).rdv) };
  }).filter((x) => x.pr.objectif || x.pr.fait);
  if (l.length < 2) return null;
  l.sort((a, b) => (b.pr.objectif ? b.pr.fait / b.pr.objectif : 0) - (a.pr.objectif ? a.pr.fait / a.pr.objectif : 0) || b.pr.fait - a.pr.fait);
  const max = Math.max(...l.map((x) => Math.max(x.pr.objectif, x.pr.fait)));
  return h("section", { class: "bloc" }, h("h3", { class: "titre-bloc" }, "Agence par agence"),
    h("div", { class: "groupe-liste agences" }, l.map(({ e, pr }) => {
      const but = pr.objectif || max, enTete = pr.attendu !== null && pr.objectif ? (pr.fait >= pr.objectif ? "Objectif atteint" : pr.haut < pr.objectif ? fmt.format(pr.haut) + " au mieux" : pr.bas >= pr.objectif ? "En avance" : "À portée") : "";
      return h("button", { class: "ligne agence", type: "button", "data-k": "agence:" + e.id, onclick: () => { choisirPerimetre("e:" + e.id); }, "aria-label": fr(e.nom + " : " + pr.fait + " rendez-vous" + (pr.objectif ? " sur " + pr.objectif : "") + (enTete ? ", " + enTete.toLowerCase() : "")) },
        h("span", { class: "agence-nom" }, h("b", null, e.nom), enTete ? h("small", { class: pr.objectif && pr.attendu !== null && pr.haut < pr.objectif && pr.fait < pr.objectif ? "retard" : "" }, enTete) : null),
        h("span", { class: "jauge" }, h("i", { style: { transform: "scaleX(" + Math.min(1, pr.fait / but) + ")" } })), h("span", { class: "agence-chiffre" }, h("b", null, fmt.format(pr.fait)), pr.objectif ? " / " + fmt.format(pr.objectif) : ""));
    })));
}

/* ---------- L'équipe aujourd'hui ---------- */
function blocEquipeDuJour(q) {
  if (!partageActif()) return null;
  const auj = aujourdhui(), jours = joursOuvres(ajouterJours(auj, -22), auj).slice(-12), depuis = jours[0], m = new Map();
  const personne = (uid, nom) => { const cle = uid || normaliser(nom); if (!m.has(cle)) m.set(cle, { nom, uid, parJour: {}, appels: 0, rdv: 0 }); return m.get(cle); };
  partage.membres.filter((x) => x.poste === "teleprospecteur" && membreDuPerimetre(q, x.id)).forEach((x) => personne(x.id, x.nom));
  appelsAAnalyser((a) => a.le.slice(0, 10) >= ajouterJours(depuis, -1) && appelDuPerimetre(a, q)).forEach(({ a, le }) => {
    const p = personne(a.uid || (membreDe(a.par) || {}).id || "", a.par || "Sans nom"), j = isoLocal(le);
    p.parJour[j] = (p.parJour[j] || 0) + 1;
    if (j === auj) { p.appels++; if (a.issue === "rdv") p.rdv++; }
  });
  const l = Array.from(m.values()).sort((a, b) => b.appels - a.appels || Object.values(b.parJour).reduce((s, x) => s + x, 0) - Object.values(a.parJour).reduce((s, x) => s + x, 0)).slice(0, 8);
  if (!l.length) return null;
  const objectif = (nom) => Math.max(0, ...etat.campagnes.filter((c) => !c.archivee && c.appelants.includes(nom)).map((c) => c.objectifAppels || 0));
  return h("section", { class: "bloc" }, h("h3", { class: "titre-bloc" }, "Les appels de l'équipe aujourd'hui"),
    h("div", { class: "groupe-liste" }, l.map((x) => {
      const mb = membreDe(x.uid || x.nom), obj = objectif(x.nom);
      return h("button", { class: "ligne personne", type: "button", "data-k": "personne:" + x.nom, onclick: () => { pilotageUi.qui = x.nom; pilotageUi.periode = "30"; montrerOnglet("pilotage"); } },
        h("span", { class: "avatar" + (enLigne(mb) ? " en-ligne" : "") }, initiale(x.nom)),
        h("span", { class: "personne-texte" }, h("b", null, x.nom), h("small", null, x.appels || x.rdv ? pluriel(x.appels, "appel") + (obj ? " sur " + fmt.format(obj) : "") + ", " + pluriel(x.rdv, "rendez-vous", "rendez-vous") : "Pas encore d'appel")),
        tendance(jours.map((j) => x.parJour[j] || 0), { texte: "Appels par jour ouvré depuis le " + jourCourt(depuis) + " : " + jours.map((j) => x.parJour[j] || 0).join(", ") }));
    })));
}

/* ---------- Les rendez-vous du jour, et sur la carte ---------- */
function rdvsDuJour(q) {
  const auj = aujourdhui();
  return etat.rdvs.filter((r) => r.type === "rdv" && r.date === auj && r.statut !== "annule" && rdvMeConcerne(r, q)).sort(triRdv);
}
function blocRdvsDuJour(l, seul) {
  if (!l.length) return null;
  const m = maintenantMinutes();
  return h("section", { class: "bloc" }, h("div", { class: "tete-bloc" }, h("h3", { class: "titre-bloc" }, pluriel(l.length, "rendez-vous aujourd'hui", "rendez-vous aujourd'hui")), h("button", { class: "btn btn-petit btn-texte", type: "button", onclick: () => montrerOnglet("agenda") }, "L'agenda")),
    h("div", { class: "groupe-liste" }, l.slice(0, 6).map((r) => {
      const com = commercialDe(r.commercial), passe = minutesDe(r.heure) + r.duree < m;
      return h("button", { class: "ligne rdv-jour" + (passe ? " passe" : ""), type: "button", "data-k": "rdv:" + r.id, onclick: () => ouvrirRdvFiche(r) }, h("b", { class: "heure-rdv" }, heureTexte(minutesDe(r.heure))),
        h("span", { class: "personne-texte" }, h("span", null, titreRdv(r)), h("small", null, [r.ville, seul || !com ? "" : "avec " + com.nom].filter(Boolean).join(", "))), h("span", { class: "fin" }, icone("chevron")));
    })), l.length > 6 ? h("p", { class: "aide" }, "Et " + fmt.format(l.length - 6) + " de plus dans l'agenda.") : null);
}
function blocDirectCourt() {
  if (!partage.espace) return null;
  const l = activiteEquipe(3);
  if (!l.length) return null;
  return h("section", { class: "bloc direct" }, h("div", { class: "tete-bloc" }, h("h3", { class: "titre-bloc" }, "En direct"), h("button", { class: "btn btn-petit btn-texte", type: "button", onclick: ouvrirActivite }, "Toute l'activité")),
    h("div", { class: "groupe-liste" }, l.map(ligneActivite)));
}

/* ---------- Pour un appelant : les prochains ---------- */
function blocProchains() {
  const f = maFile(), l = f.liste.slice(0, 4);
  if (!l.length) return null;
  return h("section", { class: "bloc" }, h("h3", { class: "titre-bloc" }, "Les prochains à appeler"),
    h("div", { class: "groupe-liste" }, l.map((p) => h("button", { class: "ligne personne", type: "button", "data-k": "prochain:" + p.id, onclick: () => modeAppels([p].concat(f.liste.filter((x) => x !== p)), { titre: "Vos appels", campagnePour: f.campagnePour }) }, notePriorite(p),
      h("span", { class: "personne-texte" }, h("b", null, nomAffiche(p)), h("small", null, etatDe(p).statut === "rappeler" ? "Rappel prévu" + (etatDe(p).rappelHeure ? " à " + heureTexte(minutesDe(etatDe(p).rappelHeure)) : "") : raisonCourte(p) || p.activite)), h("span", { class: "fin" }, icone("telephone"))))));
}

/* ---------- Un espace encore vide : par où commencer ---------- */
function blocDepart() {
  const etapes = [
    ["importer", "Importer vos prospects", "Un export Excel ou CSV : Gonyali reconnaît les colonnes et place chaque entreprise sur la carte.", () => $("#f-import").click()],
    ["etincelle", "Partir des créations récentes", "Les entreprises de France créées depuis moins de deux ans, avec leur téléphone quand il est connu.", async () => { if (!creations.actif) await creations.activer(true); montrerOnglet("prospects"); ouvrirCreations(); }],
    estGerant() ? ["groupe", "Organiser l'équipe", "Les régions, les équipes, et le périmètre que chacune couvre.", () => (partageActif() ? ouvrirOrganisation() : ouvrirEquipe())] : null].filter(Boolean);
  return h("section", { class: "bloc" }, h("h3", { class: "titre-bloc" }, "Par où commencer"), h("div", { class: "groupe-liste" }, etapes.map(([ic, t, d, fn]) => h("button", { class: "ligne depart", type: "button", onclick: fn }, h("span", { class: "rond" }, icone(ic)),
    h("span", { class: "personne-texte" }, h("b", null, t), h("small", null, d)), h("span", { class: "fin" }, icone("chevron"))))));
}

/* ---------- La page ---------- */
function rendreAujourdhui() {
  const v = $("#v-aujourdhui");
  if (!v || v.hidden) return;
  const q = perimetreActuel(), gerant = estGerant(), com = monCommercial(), appelle = mesCampagnes().length > 0 || monPoste() === "teleprospecteur";
  const actif = document.activeElement, cle = actif && v.contains(actif) && actif.dataset ? actif.dataset.k : null, haut = v.scrollTop;
  vider(v);
  if (!etat.prospects.length && !etat.rdvs.length) { v.appendChild(blocDepart()); carte.dessinerJournee(null); return; }
  const taches = mesTaches(q), duJour = rdvsDuJour(q);
  // Une seule carte noire : celle du métier principal.
  const principal = gerant ? instantMois(q) : com ? instantRdv(com) : appelle ? instantAppels() : null;
  ajouter(v, [principal,
    com && com.canal !== "distance" && !gerant ? entreeTerrain() : null,
    taches.length ? h("section", { class: "bloc" }, h("h3", { class: "titre-bloc" }, "À faire"), listeTaches(taches)) : null,
    gerant ? blocConstats(q, false) : null,
    gerant ? blocAgences(q) : null,
    gerant ? blocEquipeDuJour(q) : null,
    !gerant && appelle ? blocProchains() : null,
    blocRdvsDuJour(com && !gerant ? duJour.filter((r) => r.date !== aujourdhui() || r !== prochainRdv(com)) : duJour, !!com && !gerant),
    !gerant ? blocConstats(q, true) : null,
    com && com.canal !== "distance" && gerant ? entreeTerrain() : null,
    blocDirectCourt(),
    h("p", { class: "signature signature-page" }, NOM_OUTIL + ". " + SIGNATURE + ".")]);
  if (cle) { const x = $$("[data-k]", v).find((y) => y.dataset.k === cle); if (x) x.focus({ preventScroll: true }); }
  v.scrollTop = haut;
  carte.montrerRdvs(duJour);
}
