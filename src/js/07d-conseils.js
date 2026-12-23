/* Les conseils sur une entreprise : pourquoi l'appeler, à quel moment, et quel créneau lui proposer. Chaque phrase dit sur quoi
   elle s'appuie (05e-intelligence.js) ; sans assez d'appels, l'outil le dit et s'en tient aux règles connues. */

/* ---------- Le moment ---------- */
const plageTexte = (cr) => "entre " + cr.de + " h et " + cr.a + " h";
function momentPour(p, quand) {
  const cr = meilleurCreneau(analyse(), p.famille || "");
  if (!cr) return null;
  const d = quand || new Date(), hh = d.getHours(), ouvre = jourOuvre(isoLocal(d)), maintenant = ouvre && hh >= cr.de && hh < cr.a;
  const qui = phraseFamille(p.famille);
  let texte;
  if (cr.source === "usage") texte = "Plutôt " + plageTexte(cr) + ", " + cr.texte + ".";
  else texte = "On joint le mieux " + (cr.source === "metier" ? qui + " " : "") + plageTexte(cr) + " : " + fmtPct.format(cr.taux) + " de réponse, contre " + fmtPct.format(cr.reste) + " le reste du temps.";
  // Ce qu'on en fait maintenant : c'est l'heure, elle arrive, ou il faut attendre demain.
  const court_ = maintenant ? "C'est le bon moment" : ouvre && hh < cr.de ? "Mieux à partir de " + cr.de + " h" : "Mieux " + plageTexte(cr);
  return { cr, maintenant, texte, court: court_ };
}
// Le prochain passage de la bonne heure, sur un jour ouvré : { date, minutes }.
function prochainBonMoment(p, apresJours) {
  const cr = meilleurCreneau(analyse(), p.famille || ""), auj = aujourdhui(), m = maintenantMinutes();
  const de = cr ? cr.de * 60 + 30 : 600;
  let d = ajouterJours(auj, apresJours || 0);
  if (!apresJours && de < m + 45) d = ajouterJours(auj, 1);
  while (!jourOuvre(d)) d = ajouterJours(d, 1);
  return { date: d, minutes: de };
}
// Les rappels proposés pendant l'appel : dans une heure s'il est encore temps, puis à la bonne heure du métier.
function rappelsProposes(p) {
  const m = maintenantMinutes(), auj = aujourdhui(), l = [];
  const ajoute = (texte, date, minutes) => { if (!l.some((x) => x.date === date && Math.abs(x.minutes - minutes) < 30)) l.push({ texte, date, minutes }); };
  if (jourOuvre(auj) && m >= 480 && m + 60 <= 1110) ajoute("Dans une heure", auj, Math.ceil((m + 60) / 5) * 5);
  const b = prochainBonMoment(p, 0), nomJour = (d) => (d === auj ? "Aujourd'hui" : d === ajouterJours(auj, 1) ? "Demain" : majuscule(jourTexte(d).split(" ")[0]));
  ajoute(nomJour(b.date) + " " + heureTexte(b.minutes), b.date, b.minutes);
  const s = prochainBonMoment(p, 7);
  ajoute("Dans une semaine", s.date, s.minutes);
  return l;
}

/* ---------- Le créneau à proposer ---------- */
// Les commerciaux qui iraient chez cette entreprise : ceux de l'équipe dont le périmètre la couvre, sinon tous.
function commerciauxPour(p) {
  const tous = etat.equipe.commerciaux;
  if (!partageActif() || !tous.length) return tous;
  const eqs = equipesDuProspect(p);
  const l = tous.filter((c) => { const m = c.membre ? membreDe(c.membre) : null; return m && m.equipe && eqs.includes(m.equipe); });
  return l.length ? l : tous;
}
// Au plus deux créneaux, sans grand détour : un rendez-vous de plus là où l'on passe déjà.
function creneauxAProposer(p, duree) {
  if (!etat.equipe.commerciaux.length || p.lat === null || p.lat === undefined) return [];
  const l = creneauxConseilles({ lat: p.lat, lon: p.lon }, duree || 60, commerciauxPour(p));
  return l.filter((x) => x.distance || (x.detour <= 75 && (x.dist === null || x.dist <= 90))).slice(0, 2);
}
function pourquoiCreneau(x) {
  if (x.distance) return "à distance, avec " + x.c.nom;
  if (x.prev) return x.c.nom + " est déjà " + (x.dist < 1 ? "à côté" : "à " + fmt1.format(x.dist) + " km") + ", son rendez-vous de " + heureTexte(minutesDe(x.prev.heure)) + " finit avant";
  return "avec " + x.c.nom + (x.dist !== null ? ", à " + fmt1.format(x.dist) + " km de " + (x.lieu === "domicile" ? "chez lui" : "l'agence") : "");
}

/* ---------- Pourquoi cette entreprise ---------- */
// Ce que les appels ont appris d'abord, puis les règles : la plus parlante en premier.
function raisonsDe(p) {
  const l = (p.apprises || []).map((r) => ({ texte: r.texte + " : " + mesure(r, analyse()), preuve: preuve(r), bon: r.valeur >= 1, appris: true }));
  (p.raisons || []).forEach((r) => l.push({ texte: majuscule(r), preuve: "", bon: !/écarté/.test(r), appris: false }));
  return l;
}
// Une ligne pour les listes d'appel : la raison la plus forte, puis le moment.
function raisonCourte(p) {
  const r = (p.apprises || []).find((x) => x.valeur > 1), m = momentPour(p), l = [];
  if (m && m.maintenant && m.cr.source !== "equipe") l.push("C'est la bonne heure");
  if (r) l.push(r.texte + " : " + pourCent(r.r, r.n) + " rendez-vous pour 100 appels");
  else if (p.raisons && p.raisons.length) l.push(l.length ? p.raisons[0] : majuscule(p.raisons[0]));
  return l.join(", ");
}

/* ---------- La note, en anneau ---------- */
// Un nombre se compare d'une ligne à l'autre. En noir et gris : la couleur reste au statut.
// « couleur » : celle de la carte (le statut, le plus souvent), dans les listes où l'anneau remplace le point.
function notePriorite(p, taille, couleur) {
  const T = taille || 32, texte = "Priorité " + p.niveau + ", " + p.score + " sur 100";
  const svg = anneauProgres(p.score / 100, { taille: T, trait: T > 40 ? 5 : 3, centre: String(p.score), corps: T * .36, couleur: couleur || (p.niveau === "haute" ? "var(--texte)" : p.niveau === "moyenne" ? "var(--texte-2)" : "var(--texte-3)"), texte });
  return h("span", { class: "note-priorite " + p.niveau, title: texte }, svg);
}

/* ---------- Le bloc de conseil d'une fiche ou d'un appel ---------- */
function blocConseil(p, o) {
  o = o || {};
  const e = etatDe(p), ferme = ISSUES_FINALES.includes(e.statut), lignes = [];
  const ligne = (ic, titre, texte, action, classe) => lignes.push(h("div", { class: "ligne-conseil" + (classe ? " " + classe : "") }, icone(ic), h("div", null, h("b", null, titre), texte ? h("p", null, texte) : null), action || null));
  const douteux = numeroDouteux(p);
  if (douteux) ligne("info", "Ce numéro ne répond jamais", pluriel(douteux.essais, "essai", "essais") + " à " + douteux.moments + " moments différents, personne. Cherchez-en un autre avant de le rappeler.", null, "attention");
  else if (!ferme && p.tel && o.moment !== false) {
    const m = momentPour(p);
    if (m) ligne("horloge", m.court, m.texte, null, m.maintenant ? "bon" : "");
  }
  const raisons = raisonsDe(p).slice(0, o.raisons === undefined ? 2 : o.raisons);
  if (raisons.length) {
    const apprises = raisons.filter((r) => r.appris), premiere = raisons[0];
    ligne("etincelle", premiere.texte + ".", [apprises.length && premiere.appris ? majuscule(premiere.preuve) + "." : "", raisons.slice(1).map((r) => r.texte + (r.preuve ? " (" + r.preuve + ")" : "")).join(". ") + (raisons.length > 1 ? "." : "")].filter(Boolean).join(" "));
  }
  if (!ferme && o.creneau !== false && !rdvsDuProspect(p).some((r) => r.statut === "prevu")) {
    const cr = creneauxAProposer(p);
    cr.slice(0, o.creneaux || 1).forEach((x, i) => ligne("calendrier", (i ? "Ou " : "À proposer : ") + jourTexte(x.date) + ", " + heureTexte(x.minutes), majuscule(pourquoiCreneau(x)) + ".",
      h("button", { class: "btn btn-petit", type: "button", "aria-label": "Prendre ce créneau : " + jourTexte(x.date) + ", " + heureTexte(x.minutes), onclick: () => (o.prendre ? o.prendre(x) : ouvrirPriseRdv(p, { campagne: (campagneDuProspect(p) || {}).id || "", creneau: x })) }, "Prendre")));
  }
  return lignes.length ? h("div", { class: "conseil" }, lignes) : null;
}

/* ---------- Les constats de l'équipe, en phrases ---------- */
const pct = (x) => fmtPct.format(x);
function texteConstat(x) {
  if (x.cle === "porteur") {
    const liste = etat.prospects.filter((p) => p.famille === x.g.k && p.tel && dansLaSelectionDuPerimetre(p) && !exclu(p) && !etatDe(p).statut && !(etatDe(p).appels || []).length);
    return { icone: "etincelle", ton: "bon", titre: nomFamille(x.g.k) + " : " + mesure(x.g, analyse()) + ".", detail: "Il en reste " + fmt.format(x.g.reste) + " jamais appelés, avec un téléphone.",
      action: estGerant() ? { texte: "En faire une campagne", fn: () => nouvelleCampagne(liste, nomFamille(x.g.k)) } : { texte: "Les appeler", fn: () => appelerSelection(liste.sort((a, b) => b.score - a.score), nomFamille(x.g.k)) } };
  }
  if (x.cle === "faible") return { icone: "graphique", ton: "", titre: pct(x.g.part) + " des appels vont vers " + phraseFamille(x.g.k) + " : " + mesure(x.g, analyse()) + ".", detail: "Sur les deux dernières semaines. Leur priorité a baissé dans les listes.", action: { texte: "Ce qui marche", fn: () => { pilotageUi.critere = "famille"; montrerOnglet("pilotage"); } } };
  if (x.cle === "creneau") return { icone: "horloge", ton: "bon", titre: "On joint le mieux " + plageTexte(x.cr) + " : " + pct(x.cr.taux) + " de réponse, contre " + pct(x.cr.reste) + ".", detail: "Seulement " + pct(x.part) + " des appels des deux dernières semaines y passent.", action: { texte: "Voir la semaine", fn: () => { montrerOnglet("pilotage"); allerAuBloc("bloc-heures"); } } };
  if (x.cle === "rythme") return { icone: "personne", ton: "attention", titre: x.nom + " passe " + fmt.format(Math.round(x.maintenant)) + " appels par jour, contre " + fmt.format(Math.round(x.habitude)) + " d'habitude.", detail: "Sur les cinq derniers jours ouvrés, comparés aux quatre semaines d'avant.", action: { texte: "Voir ses chiffres", fn: () => { pilotageUi.qui = x.nom; pilotageUi.periode = "30"; montrerOnglet("pilotage"); } } };
  if (x.cle === "epuisee") {
    const jours = x.parJour ? x.file / x.parJour : 0;
    return { icone: "telephone", ton: "attention", titre: "« " + x.c.nom + " » n'a presque plus personne à appeler.", detail: (x.file ? pluriel(x.file, "prospect") + " dans la file, " + (jours < 1 ? "moins d'une journée" : pluriel(Math.round(jours), "jour")) + " au rythme actuel." : "La file est vide."), action: { texte: "Voir la campagne", fn: () => ouvrirCampagne(x.c) } };
  }
  if (x.cle === "arret") return { icone: "telephone", ton: "attention", titre: "Aucun appel depuis deux semaines.", detail: pluriel(x.n, "prospect avec téléphone n'a jamais été appelé", "prospects avec téléphone n'ont jamais été appelés") + ".",
    action: { texte: "Voir les campagnes", fn: () => montrerOnglet("phoning") } };
  if (x.cle === "dormante") return { icone: "position", ton: "", titre: x.e.nom + " : " + pluriel(x.aAppeler, "prospect") + " avec téléphone, aucun appel depuis deux semaines.", detail: "", action: { texte: "Les voir", fn: () => { choisirPerimetre("e:" + x.e.id); montrerOnglet("prospects"); } } };
  if (x.cle === "resultats") return { icone: "calendrier", ton: "attention", titre: pluriel(x.l.length, "rendez-vous passé n'a pas de résultat", "rendez-vous passés n'ont pas de résultat") + ".", detail: "Sans eux, les ventes et la qualité des rendez-vous sont sous-estimées" + (x.qui ? ". Surtout chez " + x.qui : "") + ".", action: { texte: "Les noter", fn: () => ouvrirANoter() } };
  if (x.cle === "rappels") return { icone: "horloge", ton: "attention", titre: pluriel(x.n, "rappel en retard", "rappels en retard") + " dans l'équipe.", detail: x.qui ? "Dont " + fmt.format(x.part) + " chez " + x.qui + "." : "", action: { texte: "Les voir", fn: () => { etat.filtres = Object.assign(filtresVides(), { rappels: true }); etat.zone = null; carte.dessinerZone(); listeMax = 50; recalculer(); montrerOnglet("prospects"); } } };
  if (x.cle === "numeros") return { icone: "info", ton: "", titre: pluriel(x.l.length, "numéro ne répond jamais", "numéros ne répondent jamais") + ".", detail: "Au moins quatre essais, à des moments différents. Un autre numéro vaut mieux qu'un cinquième appel.", action: { texte: "Les corriger", fn: () => ouvrirNumerosDouteux() } };
  if (x.cle === "perimetres") return { icone: "cible", ton: "", titre: (x.l.length > 1 ? enListe(x.l.map((e) => e.nom)) + " n'ont" : x.l[0].nom + " n'a") + " pas de périmètre.", detail: "Sans lui, " + (x.l.length > 1 ? "ces équipes voient" : "cette équipe voit") + " tous les prospects de l'espace.", action: { texte: "Le définir", fn: () => (x.l.length === 1 ? ouvrirPerimetreEquipe(x.l[0]) : ouvrirOrganisation()) } };
  if (x.cle === "qualite") return { icone: "bulle", ton: "", titre: fmt.format(x.q.moyen + x.q.mauvais) + " rendez-vous sur " + fmt.format(x.q.notes) + " pris par " + x.q.nom + " jugés mal qualifiés.", detail: x.raison ? "Ce qui revient le plus : " + x.raison.toLowerCase() + "." : "D'après le retour des commerciaux.", action: { texte: "Voir la qualité", fn: () => { montrerOnglet("pilotage"); allerAuBloc("bloc-qualite"); } } };
  return null;
}
function allerAuBloc(id) { requestAnimationFrame(() => { const b = $("#" + id); if (b) { b.scrollIntoView({ block: "start", behavior: REDUIT ? "auto" : "smooth" }); anim.eclat(b); } }); }

/* ---------- Ce qui attend une action de ma part ---------- */
// Un rendez-vous me concerne : j'y vais, je l'ai pris, ou il est dans le périmètre que j'encadre.
function rdvMeConcerne(r, q) {
  if (!partageActif()) return true;
  if (estGerant()) return rdvDuPerimetre(r, q || perimetreActuel());
  const c = commercialDe(r.commercial), nom = normaliser(monNom());
  return !!(c && (c.membre === monId() || (!c.membre && nom && normaliser(c.nom) === nom))) || (!!nom && normaliser(r.prisPar || "") === nom);
}
// Les rendez-vous passés dont on ne sait pas ce qu'ils ont donné : ni vendu, ni devis, ni sans suite, ni annulé.
function aNoter() {
  const auj = aujourdhui(), limite = ajouterJours(auj, -45), m = maintenantMinutes(), q = perimetreActuel(), moi = monCommercial();
  return etat.rdvs.filter((r) => r.type === "rdv" && r.source !== "outlook" && r.source !== "import" && r.statut !== "annule" && !r.resultat && r.date >= limite
    && (r.date < auj || (r.date === auj && minutesDe(r.heure) + r.duree < m)) && (estGerant() ? rdvMeConcerne(r, q) : !!moi && r.commercial === moi.id)).sort((a, b) => triRdv(b, a));
}
// Un geste par rendez-vous : le résultat se note depuis la liste.
function ouvrirANoter() {
  ouvrirSousVue((el) => {
    const l = aNoter();
    ajouter(el, [h("div", { class: "entete-vue" }, h("h2", null, "Résultats à noter"), h("p", { class: "aide" }, "Un geste par rendez-vous. C'est ce qui permet de savoir quels prospects deviennent des clients.")),
      l.length ? h("div", { class: "groupe-liste" }, l.map((r) => {
        const com = commercialDe(r.commercial);
        return h("div", { class: "ligne", style: { display: "grid", gap: "8px" } },
          h("button", { class: "lien-rdv", type: "button", onclick: () => ouvrirRdvFiche(r) }, h("b", null, titreRdv(r)), h("span", { class: "aide" }, majuscule(jourTexte(r.date)) + ", " + heureTexte(minutesDe(r.heure)) + (com ? ", avec " + com.nom : ""))),
          h("div", { class: "puces", role: "group", "aria-label": "Résultat : " + titreRdv(r) }, RESULTATS.map(([k, t]) => puce(t, false, () => noterResultat(r, k))),
            puce("Pas eu lieu", false, () => { majRdv(r, { statut: "annule" }); toast("Rendez-vous retiré de l'agenda : il n'a pas eu lieu."); })));
      })) : h("p", { class: "aide" }, "Tout est noté.")]);
  }, "a-noter");
}
function ouvrirNumerosDouteux() {
  ouvrirSousVue((el) => {
    const l = etat.prospects.filter((p) => dansLaSelectionDuPerimetre(p) && !ISSUES_FINALES.includes(etatDe(p).statut) && numeroDouteux(p)).sort((a, b) => b.score - a.score).slice(0, 100);
    ajouter(el, [h("div", { class: "entete-vue" }, h("h2", null, "Numéros qui ne répondent jamais"), h("p", { class: "aide" }, "Quatre essais ou plus à des moments différents, sans une seule réponse. Les meilleurs prospects d'abord : ouvrez la fiche pour chercher un autre numéro.")),
      l.length ? h("div", { class: "groupe-liste" }, l.map(rangDe)) : h("p", { class: "aide" }, "Aucun numéro douteux.")]);
  }, "douteux");
}
// Les constats, complétés par ce qui se voit dans l'agenda et l'organisation. Du plus utile au moins utile.
function constatsDuJour(q, perso) {
  const a = analyse(), l = constater(q, a, { perso });
  if (!perso) {
    const auj = aujourdhui();
    const noter_ = aNoter().filter((r) => r.date < auj);
    if (noter_.length >= 3) { const p = premierDe(noter_.map((r) => (commercialDe(r.commercial) || {}).nom)); l.push({ cle: "resultats", poids: 75, l: noter_, qui: p.n >= noter_.length / 2 && p.n > 1 ? p.nom : "" }); }
    const retard = [];
    etat.prospects.forEach((p) => { const e = etat.etats[p.id]; if (!e || e.statut !== "rappeler" || !e.rappel || e.rappel >= auj) return; const der = (e.appels || []).slice(-1)[0]; if (der ? appelDuPerimetre(der, q) : q.tout) retard.push(der ? der.par : ""); });
    if (retard.length >= 5) { const p = premierDe(retard); l.push({ cle: "rappels", poids: 80, n: retard.length, qui: p.nom, part: p.n }); }
    if (partageActif() && partage.org.equipes.length > 1) {
      const sans = partage.org.equipes.filter((e) => (q.tout || (q.equipes && q.equipes.has(e.id))) && gereEquipe(e.id) && !territoireDe(e.id));
      if (sans.length && sans.length < partage.org.equipes.length + 1) l.push({ cle: "perimetres", poids: 35, l: sans });
    }
    qualiteParAppelant(etat.rdvs.filter((r) => r.type === "rdv" && r.date >= ajouterJours(auj, -60) && rdvDuPerimetre(r, q))).filter((x) => x.notes >= 8 && (x.moyen + x.mauvais) / x.notes >= .5)
      .slice(0, 1).forEach((x) => { const r = Array.from(x.raisons.entries()).sort((u, v) => v[1] - u[1])[0]; l.push({ cle: "qualite", poids: 45, q: x, raison: r ? r[0] : "" }); });
  }
  const douteux = etat.prospects.filter((p) => dansLaSelectionDuPerimetre(p) && !ISSUES_FINALES.includes(etatDe(p).statut) && numeroDouteux(p));
  if (douteux.length >= 5) l.push({ cle: "numeros", poids: 30, l: douteux });
  return l.sort((x, y) => y.poids - x.poids).map((x) => Object.assign(texteConstat(x) || {}, { cle: x.cle })).filter((x) => x.titre);
}
function premierDe(noms) {
  const m = new Map();
  noms.filter(Boolean).forEach((n) => m.set(n, (m.get(n) || 0) + 1));
  const x = Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0];
  return x ? { nom: x[0], n: x[1] } : { nom: "", n: 0 };
}
