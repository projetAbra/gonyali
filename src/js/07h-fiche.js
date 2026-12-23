/* La fiche d'une entreprise : où l'on en est avec elle, la prochaine chose à faire, puis le détail en quatre onglets. Rien à saisir
   pour savoir quoi faire : la prochaine action se déduit des appels, des rendez-vous et des dates. */

const ficheUi = { onglet: "ensemble", pour: "" };
function ouvrirFiche(p, onglet) {
  if (onglet) ficheUi.onglet = onglet; else if (ficheUi.pour !== p.id) ficheUi.onglet = "ensemble";
  ficheUi.pour = p.id;
  ouvrirSousVue((el) => construireFiche(el, p), "fiche:" + p.id);
}
// Ouvrir une fiche d'où l'on est : l'espace ne change pas, et la carte suit quand elle est là.
function voirFiche(p) { ouvrirFiche(p); if (GRAND.matches ? $("#app").dataset.page !== "oui" && $("#tableau").hidden : ongletActuel === "prospects") carte.allerA(p); }
function campagneDuProspect(p) { return etat.campagnes.find((c) => ensembleCampagne(c).has(p.id)) || null; }
const tousRdvs = (p) => etat.rdvs.filter((r) => r.prospectId === p.id && r.type === "rdv").sort(triRdv);

/* ---------- Le parcours ---------- */
function parcoursDe(p) {
  const e = etatDe(p), appels = e.appels || [], rdvs = tousRdvs(p), actifs = rdvs.filter((r) => r.statut !== "annule");
  const passe = [appels.length > 0, appels.some((a) => JOINTS.includes(a.issue)) || JOINTS.includes(e.statut), actifs.length > 0 || e.statut === "rdv", rdvs.some((r) => r.statut === "fait"), e.statut === "client" || rdvs.some((r) => r.resultat === "vendu")];
  const dernier = passe.lastIndexOf(true), arret = e.statut === "refus" ? "Pas intéressé" : e.statut === "opposition" ? "Ne plus appeler" : "";
  return { arret, etapes: ["Appelé", "Joint", "Rendez-vous", "Rencontré", "Client"].map((t, i) => ({ t, etat: i <= dernier ? "fait" : i === dernier + 1 && !arret ? "suivant" : "avenir" })) };
}
function blocParcours(p) {
  const x = parcoursDe(p), faits = x.etapes.filter((s) => s.etat === "fait").length;
  return h("ol", { class: "parcours" + (x.arret ? " arrete" : ""), "aria-label": fr("Parcours : " + (faits ? x.etapes[faits - 1].t.toLowerCase() : "pas encore appelé") + (x.arret ? ", " + x.arret.toLowerCase() : "")) },
    x.etapes.map((s, i) => h("li", { class: s.etat }, h("i", null, s.etat === "fait" ? icone("coche") : String(i + 1)), h("span", { class: s.t === "Rendez-vous" ? "long" : null }, s.t), s.t === "Rendez-vous" ? h("span", { class: "court" }, "RDV") : null)));
}

/* ---------- La prochaine action ---------- */
// Une seule, la plus utile : { ton, titre, detail, texte, fn }. « retard » : elle aurait dû être faite.
const joursEntre = (a, b) => Math.round((dateLocale(b) - dateLocale(a)) / 864e5);
const depuisJours = (n) => (n <= 0 ? "aujourd'hui" : n === 1 ? "depuis hier" : "depuis " + pluriel(n, "jour"));
function prochaineAction(p) {
  const e = etatDe(p), auj = aujourdhui(), rdvs = tousRdvs(p), pris = verrouDe(p.id), c = campagneDuProspect(p);
  const appeler = { texte: "Appeler", ic: "telephone", fn: () => modeAppels([p], { titre: nomAffiche(p), campagnePour: () => c }) };
  if (pris) return { ton: "attention", ic: "verrou", titre: pris.nom + " l'appelle en ce moment", detail: "Attendez la fin de son appel." };
  const passe = rdvs.filter((r) => r.statut !== "annule" && !r.resultat && (r.statut === "fait" || r.date < auj || (r.date === auj && minutesDe(r.heure) + r.duree < maintenantMinutes()))).pop();
  if (passe) return { ton: "retard", ic: "coche", titre: "Noter ce qu'a donné le rendez-vous", detail: majuscule(jourTexte(passe.date)) + ", il attend " + depuisJours(joursEntre(passe.date, auj)) + ".", texte: "Noter", fn: () => ouvrirRdvFiche(passe) };
  const venir = rdvs.find((r) => r.statut === "prevu");
  if (venir) {
    const com = commercialDe(venir.commercial), demain = venir.date === prochainJourOuvre();
    return { ton: "bon", ic: "calendrier", titre: "Rendez-vous " + jourTexte(venir.date) + " à " + heureTexte(minutesDe(venir.heure)), detail: (com ? "Avec " + com.nom + ". " : "") + (venir.confirme ? "Confirmé au client." : demain ? "Pas encore confirmé au client." : ""), texte: demain && !venir.confirme ? "Confirmer" : "Ouvrir", fn: () => ouvrirRdvFiche(venir) };
  }
  const suite = rdvs.filter((r) => ["devis", "relancer"].includes(r.resultat)).pop();
  if (suite && e.statut !== "client") {
    const n = suite.relance ? joursEntre(suite.relance, auj) : 0;
    return { ton: n > 0 ? "retard" : "", ic: "annuler", titre: suite.resultat === "devis" ? "Relancer le devis" + (suite.montant ? " de " + fmtEuros.format(suite.montant) : "") : "Relancer", detail: !suite.relance ? "Aucune date de relance : fixez-en une." : n > 0 ? "Prévu le " + dateTexte(suite.relance) + ", en retard de " + pluriel(n, "jour") + "." : n === 0 ? "Prévu aujourd'hui." : "Prévu le " + dateTexte(suite.relance) + ".", texte: "Ouvrir", fn: () => ouvrirRdvFiche(suite) };
  }
  if (e.statut === "client") return { ton: "bon", ic: "coche", titre: "C'est un client", detail: "Rien à faire de ce côté." };
  if (e.statut === "opposition") return { ton: "", ic: "info", titre: "Ne plus l'appeler", detail: "L'entreprise l'a demandé : elle sort de toutes les listes." };
  if (e.statut === "refus") return { ton: "", ic: "info", titre: "Pas intéressé pour l'instant", detail: "Aucune action prévue." };
  if (e.statut === "rdv") {
    const der = rdvs[rdvs.length - 1];
    if (!der) return { ton: "attention", ic: "calendrier", titre: "Mettre le rendez-vous dans l'agenda", detail: "Le statut dit « RDV pris », mais aucun rendez-vous n'est enregistré.", texte: "L'ajouter", fn: () => ouvrirPriseRdv(p, { campagne: c ? c.id : "" }) };
    if (der.statut === "annule") return { ton: "attention", ic: "calendrier", titre: "Proposer une nouvelle date", detail: (der.absence ? "Le client n'était pas là " : "Annulé, il était prévu ") + jourTexte(der.date) + ".", texte: "Reporter", fn: () => reporterRdv(der) };
    if (der.resultat === "sanssuite") return { ton: "", ic: "info", titre: "Sans suite après le rendez-vous", detail: "Vu " + jourTexte(der.date) + ". Aucune action prévue." };
  }
  if (!p.tel) return { ton: "attention", ic: "recherche", titre: "Trouver son numéro", detail: "La recherche est prête juste au-dessus : Google, Pages Jaunes, le dirigeant." };
  if (numeroDouteux(p)) return { ton: "attention", ic: "recherche", titre: "Trouver un autre numéro", detail: "Celui-ci n'a jamais répondu, à des moments différents." };
  if (e.statut === "rappeler") {
    const n = e.rappel ? joursEntre(e.rappel, auj) : 0, quand = e.rappel ? jourTexte(e.rappel) + (e.rappelHeure ? " à " + heureTexte(minutesDe(e.rappelHeure)) : "") : "";
    if (rappelDu(e)) return Object.assign({ ton: n > 0 ? "retard" : "attention", titre: "Rappeler maintenant", detail: n > 0 ? "Prévu " + quand + ", en retard de " + pluriel(n, "jour") + "." : quand ? "Prévu " + (e.rappelHeure ? "à " + heureTexte(minutesDe(e.rappelHeure)) : "aujourd'hui") + "." : "Le rappel n'a pas de date." }, appeler);
    return Object.assign({ ton: "", titre: "Rappeler " + quand, detail: "D'ici là, il ne passe pas dans les files." }, appeler);
  }
  const m = momentPour(p), appels = e.appels || [], der = appels[appels.length - 1];
  if (der && der.le && isoLocal(new Date(der.le)) === auj) { const b = prochainBonMoment(p, 1); return Object.assign({ ton: "", titre: "Réessayer " + jourTexte(b.date) + ", vers " + heureTexte(b.minutes), detail: "Déjà appelé aujourd'hui." }, appeler); }
  return Object.assign({ ton: m && m.maintenant ? "bon" : "", titre: appels.length ? "Réessayer" + (m && !m.maintenant ? ", " + m.court.charAt(0).toLowerCase() + m.court.slice(1) : "") : "Passer le premier appel", detail: m ? (m.maintenant ? m.court + ". " : "") + m.texte : appels.length ? pluriel(appels.length, "essai", "essais") + " jusqu'ici." : "Personne ne l'a encore appelé." }, appeler);
}
function blocProchaine(p) {
  const x = prochaineAction(p);
  return h("section", { class: "prochaine " + (x.ton || ""), "aria-label": "Prochaine action" }, h("span", { class: "tuile-ic claire" }, icone(x.ic || "telephone")),
    h("div", null, h("small", null, x.ton === "retard" ? "Prochaine action, en retard" : "Prochaine action"), h("p", { class: "fort" }, x.titre), x.detail ? h("p", { class: "aide" }, x.detail) : null),
    x.fn ? h("button", { class: "btn btn-plein", type: "button", "data-k": "prochaine", onclick: x.fn }, x.ic === "telephone" ? icone("telephone") : null, x.texte) : null);
}

/* ---------- La chronologie ---------- */
function chronologieDe(p) {
  const l = [], e = etatDe(p), ajoute = (le, o) => { if (le) l.push(Object.assign({ le }, o)); };
  (e.appels || []).forEach((a) => {
    const c = campagneDe(a.campagne), s = statutDe(a.issue);
    ajoute(a.le, { couleur: "var(" + s.var + ")", titre: "Appel : " + s.nom.toLowerCase(), detail: [a.par ? "Par " + a.par : a.importe ? "Repris d'un fichier" : "", c ? "campagne " + c.nom : "", (a.objections || []).length ? "objections : " + enListe(a.objections.map((x) => String(x.texte || x).toLowerCase())) : ""].filter(Boolean).join(", ") });
  });
  tousRdvs(p).forEach((r) => {
    const com = commercialDe(r.commercial), ouvrir = () => ouvrirRdvFiche(r), res = RESULTATS.find((x) => x[0] === r.resultat);
    ajoute(r.creeLe || r.date + "T00:00:00", { couleur: "var(--vert)", titre: "Rendez-vous pris pour " + jourTexte(r.date) + " à " + heureTexte(minutesDe(r.heure)), detail: [r.prisPar ? "Par " + r.prisPar : "", com ? "avec " + com.nom : ""].filter(Boolean).join(", "), ouvrir });
    if (r.statut === "annule") ajoute(r.date + "T" + (r.heure || "09:00") + ":00", { couleur: "var(--gris)", titre: r.absence ? "Le client n'était pas là" : "Rendez-vous annulé", detail: "", ouvrir });
    else if (r.statut === "fait" || res) ajoute(r.resultatLe || r.date + "T" + (r.heure || "09:00") + ":00", { couleur: r.resultat === "vendu" ? "var(--vert)" : "var(--bleu)", titre: res ? res[1] : "Rendez-vous tenu", detail: [r.montant ? fmtEuros.format(r.montant) : "", com ? com.nom : ""].filter(Boolean).join(", "), ouvrir });
  });
  messagesDuFil("p:" + p.id).forEach((m) => ajoute(m.le, { couleur: "var(--cyan)", titre: (m.uid === monId() ? "Vous avez" : (m.par || "Un collègue") + " a") + " écrit", detail: m.texte, ouvrir: () => ouvrirFiche(p, "echanges") }));
  if (e.responsable && e.responsableLe) ajoute(e.responsableLe, { couleur: "var(--indigo)", titre: "Confié à " + nomResponsable(e.responsable), detail: e.responsablePar ? "Par " + e.responsablePar : "" });
  if (p.annuaire && p.annuaire.le) ajoute(p.annuaire.le, { couleur: "var(--gris)", titre: "Fiche complétée avec l'annuaire", detail: "" });
  if (p.creation) ajoute(p.creation + "T00:00:00", { couleur: "var(--gris)", titre: p.aVenir ? "Début d'activité" : "Création de l'entreprise", detail: "", jourSeul: true });
  return l.sort((a, b) => Date.parse(b.le) - Date.parse(a.le));
}
function listeChronologie(l) {
  const cette = new Date().getFullYear();
  return h("ol", { class: "chronologie" }, l.map((x) => {
    const d = new Date(x.le), an = d.getFullYear() !== cette ? " " + d.getFullYear() : "";
    const quand = d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }).replace(".", "") + an + (x.jourSeul ? "" : ", " + heureTexte(d.getHours() * 60 + d.getMinutes()));
    const texte = [h("p", { class: "fort" }, x.titre), x.detail ? h("p", { class: "aide" }, x.detail) : null];
    return h("li", null, h("i", { style: { background: x.couleur } }), x.ouvrir ? h("button", { type: "button", onclick: x.ouvrir }, texte) : h("div", null, texte), h("time", { datetime: x.le }, quand));
  }));
}

/* ---------- La fiche ---------- */
function construireFiche(el, p) {
  if (ficheUi.pour !== p.id) { ficheUi.pour = p.id; ficheUi.onglet = "ensemble"; }   // « Retour » vers une autre fiche
  const e = etatDe(p), c = campagneDuProspect(p), rdvs = tousRdvs(p), histo = chronologieDe(p), nbMessages = messagesDuFil("p:" + p.id).length;
  const notes = h("textarea", { class: "saisie", placeholder: "Ce qu'il faut retenir de l'appel ou de la visite", "aria-label": "Note" });
  notes.value = e.note || "";
  notes.addEventListener("input", plusTard(() => changerEtat(p, { note: notes.value.trim() }), 500));
  const rappel = h("input", { class: "saisie", type: "date", value: e.rappel || "", "aria-label": "Date du rappel" });
  quandDate(rappel, (v) => changerEtat(p, { rappel: v }));
  const rappelHeure = h("input", { class: "saisie", type: "time", step: 300, value: e.rappelHeure || "", "aria-label": "Heure du rappel" });
  quandDate(rappelHeure, (v) => { changerEtat(p, { rappelHeure: v }); if (v) demanderNotifications(); });
  const choisir = (code) => {
    if (code === "rdv") { ouvrirPriseRdv(p, { campagne: c ? c.id : "", par: c ? (c.attribution[p.id] || "") : "", note: notes.value.trim() }); return; }
    if (["injoignable", "rappeler", "refus", "opposition"].includes(code)) {
      const annuler = noterAppel(p, code, { campagne: c ? c.id : "", par: c ? (c.attribution[p.id] || "") : "", rappel: rappel.value, rappelHeure: rappelHeure.value, note: notes.value.trim() });
      toast(statutDe(code).nom + " : appel noté.", null, { texte: "Annuler", fn: annuler });
    }
    else changerEtat(p, { statut: code, rappel: "" });
  };
  const statuts = h("div", { class: "statuts", role: "group", "aria-label": "Statut" }, STATUTS.map((s) => h("button", { type: "button", "data-k": "s:" + s.code, "aria-pressed": String((e.statut || "") === s.code), onclick: () => choisir(s.code) },
    h("i", { style: { background: "var(" + s.var + ")" } }), s.nom)));
  // Trois faits, toujours les mêmes, pour comparer deux fiches d'un coup d'œil.
  const appels = e.appels || [], der = appels[appels.length - 1], vendu = rdvs.filter((r) => r.resultat === "vendu").reduce((s, r) => s + (Number(r.montant) || 0), 0), devis = rdvs.filter((r) => r.resultat === "devis").reduce((s, r) => s + (Number(r.montant) || 0), 0);
  const fait = (titre, valeur, detail) => h("div", { class: "un-fait" }, h("small", null, titre), h("b", null, valeur), h("span", null, detail));
  const faits = h("div", { class: "faits" },
    fait("Dernier échange", der && der.le ? majuscule(ilYa(Date.parse(der.le))) : "Aucun", der ? statutDe(der.issue).nom + (der.par ? ", " + der.par : "") : "jamais appelé"),
    fait("Appels", fmt.format(appels.length), pluriel(appels.filter((a) => JOINTS.includes(a.issue)).length, "réponse")),
    vendu || devis ? fait(vendu ? "Vendu" : "Devis", fmtEuros.format(vendu || devis), pluriel(rdvs.length, "rendez-vous", "rendez-vous"))
      : fait("Ancienneté", p.creation && p.mois !== null && !p.aVenir ? (p.mois < 1 ? "Ce mois-ci" : p.mois < 24 ? pluriel(p.mois, "mois", "mois") : pluriel(Math.floor(p.mois / 12), "an")) : p.aVenir ? "À venir" : "Inconnue", p.effectif ? p.effectif.toLowerCase() : "effectif inconnu"));
  const ONGLETS_FICHE = [["ensemble", "Vue d'ensemble", 0], ["historique", "Historique", histo.length], ["entreprise", "Entreprise", 0], partageActif() ? ["echanges", "Échanges", nbMessages] : null].filter(Boolean);
  if (!ONGLETS_FICHE.some((x) => x[0] === ficheUi.onglet)) ficheUi.onglet = "ensemble";
  const versCarte = () => { if ($("#app").dataset.page === "oui" || !$("#tableau").hidden) { const garde = ficheUi.onglet; fermerTableau(); montrerOnglet("prospects"); ouvrirFiche(p, garde); } carte.allerA(p, 16); };
  ajouter(el, [
    h("div", { class: "entete-vue fiche" }, h("div", { class: "fiche-tete" }, h("div", null, h("h2", null, nomAffiche(p)),
      p.enseigne && normaliser(p.enseigne) !== normaliser(p.nom) ? h("p", { class: "aide" }, nomLisible(p.nom)) : null,
      h("p", { class: "aide" }, [p.activite, p.ville].filter(Boolean).join(", "))), notePriorite(p, 58))),
    blocParcours(p),
    blocCoordonnees(p, { mail: true }),
    blocProchaine(p),
    faits,
    h("div", { class: "liens-fiche" },
      h("button", { class: "btn btn-petit", type: "button", onclick: () => ouvrirPriseRdv(p, { campagne: c ? c.id : "", par: c ? (c.attribution[p.id] || "") : "" }) }, icone("calendrier"), "Prendre un RDV"),
      p.site ? h("a", { class: "btn btn-petit", href: /^https?:/i.test(p.site) ? p.site : "https://" + p.site, target: "_blank", rel: "noopener" }, icone("site"), "Site") : null,
      p.lat !== null ? h("button", { class: "btn btn-petit", type: "button", onclick: versCarte }, icone("carte"), "Sur la carte") : null),
    h("div", { class: "onglets-fiche", role: "group", "aria-label": "Parties de la fiche" }, ONGLETS_FICHE.map(([k, t, n]) => h("button", { type: "button", "data-k": "of:" + k, "aria-pressed": String(ficheUi.onglet === k), onclick: () => { ficheUi.onglet = k; dessinerSousVue(true); } }, t, n ? h("span", { class: "compte" }, fmt.format(n)) : null)))
  ]);
  if (ficheUi.onglet === "ensemble") ajouter(el, [
    blocConseil(p, { moment: false }),
    h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Statut"), statuts,
      e.statut === "rappeler" ? h("div", { class: "champ" }, h("span", null, "À rappeler le"), h("div", { class: "rappel-quand" }, rappel, rappelHeure)) : null),
    h("label", { class: "champ" }, h("span", null, "Note"), notes),
    blocAttribution(p),
    blocReponses(e),
    histo.length ? h("div", { class: "bloc" }, h("div", { class: "tete-bloc" }, h("h3", { class: "titre-section" }, "Derniers échanges"), histo.length > 3 ? h("button", { class: "btn btn-petit btn-texte", type: "button", onclick: () => { ficheUi.onglet = "historique"; dessinerSousVue(true); } }, "Tout l'historique") : null), listeChronologie(histo.slice(0, 3))) : null]);
  else if (ficheUi.onglet === "historique") ajouter(el, histo.length ? listeChronologie(histo) : h("p", { class: "aide" }, "Rien pour l'instant : le premier appel ouvrira l'histoire."));
  else if (ficheUi.onglet === "echanges") ajouter(el, blocFil("p:" + p.id, { invite: "Un mot pour vos collègues sur cette entreprise", vide: "Aucun échange sur cette entreprise. Écrivez ici ce que le prochain doit savoir ; choisissez qui prévenir." }));
  else ajouter(el, ficheEntreprise(p, e, c));
}
function ficheEntreprise(p, e, c) {
  const precision = { fichier: "Position de l'établissement, donnée par le fichier", adresse: "Placée à son adresse (IGN)", commune: "Placée au centre de sa commune (IGN)", "": "Pas encore placée sur la carte" }[p.geo || ""], d = distanceCentre(p);
  const info = (t, v, attrs) => (v ? [h("dt", null, t), h("dd", attrs || null, v)] : null);
  return [blocAnnuaire(p),
    h("dl", { class: "infos" },
      info("Dirigeant", p.dirigeant ? p.dirigeant + (p.qualite ? ", " + p.qualite.toLowerCase() : "") : ""),
      p.creation ? info(p.aVenir ? "Démarre le" : "Créée le", dateTexte(p.creation) + (p.aVenir ? " (date de début d'activité déclarée, à venir)" : p.mois !== null ? " (" + (p.mois < 1 ? "ce mois-ci" : p.mois < 24 ? "il y a " + pluriel(p.mois, "mois", "mois") : "il y a " + pluriel(Math.floor(p.mois / 12), "an")) + ")" : "")) : null,
      info("Temps de route", p.tempsRoute ? p.tempsRoute + ", depuis le centre de la recherche du fichier" : ""),
      info("Activité", p.naf ? (p.activite ? p.activite + ", " : "") + "NAF " + p.naf : ""),
      info("Effectif", p.effectif), p.adresse || p.ville ? info("Adresse", adresseDe(p)) : null,
      info("Distance", d !== null ? fmt1.format(d) + " km du centre de la zone, à vol d'oiseau" : ""),
      info("SIREN", p.siren ? p.siren + (p.siret ? ", SIRET " + p.siret : "") : "", { class: "chiffres" }),
      info("Signes repérés", p.signes), info("Coordonnées", p.source),
      info("Campagne", c ? c.nom + (c.attribution[p.id] ? ", liste de " + c.attribution[p.id] : "") : ""), info("Secteur", e.groupe), info("Position", precision), info("Fichier", p.origines.join(", "))),
    raisonsDe(p).length ? h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Priorité " + p.niveau + ", " + p.score + " sur 100"),
      h("ul", { class: "raisons" }, raisonsDe(p).map((r) => h("li", null, r.texte + (r.preuve ? " (" + r.preuve + ")" : "") + "."))),
      h("p", { class: "aide" }, analyse().confiance ? "La note part de règles simples (ancienneté, enseigne, salariés, téléphone), corrigées par les " + pluriel(analyse().base.n, "appel") + " de l'équipe." : "La note suit des règles simples. Elle se corrigera avec les résultats dès que l'équipe aura passé assez d'appels.")) : null];
}
