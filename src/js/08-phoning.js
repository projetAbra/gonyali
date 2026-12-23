/* L'espace Phoning : des campagnes d'appel tirées de la sélection, réparties entre les appelants, suivies en direct
   (anneaux : appelés, joints, rendez-vous), et le mode appel, un prospect à la fois, l'issue en un geste.
   Avec l'espace d'équipe, chacun voit ce que font les autres et une entreprise en cours d'appel est réservée. */

function rendrePhoning() {
  const v = $("#v-phoning");
  if (v.hidden) return;
  const haut = v.scrollTop, remettre = garderFocus(v);
  vider(v);
  const avecTel = etat.selection.filter((p) => p.tel && !ISSUES_FINALES.includes(etatDe(p).statut)).length;
  const moi = partageActif() ? monNom() : "", q = perimetreActuel();
  const miennes = (c) => (moi && c.appelants.includes(moi) ? 0 : 1);
  // L'encadrement voit les campagnes de son périmètre ; les autres, celles de leur équipe et celles où ils appellent.
  const visibles = estGerant() ? etat.campagnes.filter((c) => campagneDuPerimetre(c, q))
    : etat.campagnes.filter((c) => !partageActif() || miennes(c) === 0 || (c.equipe && c.equipe === partage.espace.equipe));
  const actives = visibles.filter((c) => !c.archivee).sort((a, b) => miennes(a) - miennes(b)), terminees = visibles.filter((c) => c.archivee);
  // D'abord ma propre file, si j'appelle ; sinon, les rappels dus des campagnes que je suis.
  if (partageActif() && mesCampagnes().length) v.appendChild(instantAppels());
  else {
    const dus = [];
    actives.forEach((c) => fileAppels(c).forEach((p) => { if (etatDe(p).statut === "rappeler" && !dus.some((x) => x.p === p)) dus.push({ p, c }); }));
    if (dus.length) v.appendChild(h("div", { class: "alerte" }, icone("horloge"), h("p", null, pluriel(dus.length, "rappel à faire", "rappels à faire") + " maintenant."),
      h("button", { class: "btn btn-petit", type: "button", onclick: () => modeAppels(dus.map((x) => x.p), { titre: "Rappels du jour", campagnePour: (p) => (dus.find((x) => x.p === p) || {}).c }) }, "Les appeler")));
  }
  const sansEquipe = partageActif() && estGerant() && monNiveau() !== "bu" && !equipesGerees().length;
  if (!estGerant()) {
    // Les IC et les téléprospecteurs appellent : les campagnes viennent de l'encadrement, la sélection s'appelle sans campagne.
    v.appendChild(h("div", { class: "actions" }, h("button", { class: "btn" + (actives.length ? "" : " btn-plein"), type: "button", disabled: !avecTel || null, onclick: () => appelerSelection() }, icone("telephone"),
      avecTel ? "Appeler ma sélection (" + fmt.format(avecTel) + ")" : "Aucun prospect à appeler dans la sélection"),
      actives.length ? null : h("span", { class: "aide" }, "Aucune campagne en cours : l'encadrement les lance, et elles apparaîtront ici.")));
  } else if (sansEquipe) {
    // Un manager sans équipe : sa direction l'y place, il lancera ensuite ses campagnes.
    v.appendChild(h("div", { class: "alerte bleue" }, icone("groupe"), h("p", null, "Vous n'êtes pas encore dans une équipe : votre direction vous y place, puis vous lancerez ses campagnes."),
      h("button", { class: "btn btn-petit", type: "button", onclick: () => ouvrirOrganisation() }, "Organisation")));
  } else if (!actives.length) {
    ajouter(v, [h("div", { class: "campagne" },
      h("h3", null, terminees.length ? "Une nouvelle campagne" : "Votre première campagne"),
      h("p", { class: "aide" }, "Choisissez des prospects sur la carte (une zone, quelques filtres), puis lancez la campagne : Gonyali répartit la liste entre vos appelants et compte chaque appel."),
      h("div", { class: "actions" }, h("button", { class: "btn btn-plein", type: "button", disabled: !avecTel || null, onclick: () => nouvelleCampagne() }, icone("telephone"),
        avecTel ? "Lancer avec " + pluriel(avecTel, "prospect") : "Aucun prospect avec téléphone")))]);
  }
  if (actives.length) v.appendChild(h("section", { class: "bloc" }, h("div", { class: "tete-bloc" }, h("h3", { class: "titre-bloc" }, actives.length > 1 ? "Campagnes en cours" : "Campagne en cours"),
    estGerant() && !sansEquipe ? h("button", { class: "btn btn-petit", type: "button", "data-k": "nouvelle-campagne", disabled: !avecTel || null, title: avecTel ? "Avec les " + pluriel(avecTel, "prospect") + " de la sélection qui ont un téléphone" : "La sélection n'a aucun prospect à appeler", onclick: () => nouvelleCampagne() }, icone("plus"), "Nouvelle campagne") : null),
    h("div", { class: "campagnes" }, actives.map((c) => carteCampagne(c)))));
  if (terminees.length) v.appendChild(plie("Campagnes terminées", fmt.format(terminees.length), h("div", { class: "campagnes" }, terminees.map(carteCampagne))));
  // Le direct de l'équipe, en bas : il informe, il ne passe pas devant le travail.
  const direct_ = blocDirect();
  if (direct_) v.appendChild(direct_);
  remettre();
  v.scrollTop = haut;
}

// Où va une campagne : le rythme des dix derniers jours ouvrés, l'objectif, et ce qui reste à appeler.
function avanceeCampagne(c, s) {
  if (c.archivee) return "";
  if (c.objectif && s.rdv >= c.objectif) return "Objectif atteint" + (s.file ? ", et il reste " + pluriel(s.file, "prospect") + " dans la file." : ".");
  const auj = aujourdhui(), lancee = isoLocal(new Date(c.creeLe)), jours = joursOuvres(lancee > ajouterJours(auj, -20) ? lancee : ajouterJours(auj, -20), auj).slice(-10);
  if (!s.tentatives) return s.file ? "Pas encore commencée : " + pluriel(s.file, "prospect attend", "prospects attendent") + "." : "";
  if (jours.length < 3) return "";
  let n = 0, rdv = 0;
  c.ids.forEach((id) => { const e = etat.etats[id]; if (e && e.appels) e.appels.forEach((a) => { if (a.campagne === c.id && !a.importe && a.le && isoLocal(new Date(a.le)) >= jours[0]) { n++; if (a.issue === "rdv") rdv++; } }); });
  if (n < 10) return s.file ? "Presque aucun appel depuis " + (jours.length < 10 ? "son lancement" : "deux semaines") + " : " + pluriel(s.file, "prospect attend", "prospects attendent") + "." : "";
  // Un prospect prend en moyenne plusieurs appels : la file se vide moins vite que les appels ne s'enchaînent.
  const essais = Math.max(1, s.appeles ? s.tentatives / s.appeles : 1), joursFile = s.file * essais / (n / jours.length), avant = s.file ? "La file dure encore " + (joursFile < 1.5 ? "une journée" : joursFile > 60 ? "plus de deux mois" : "environ " + pluriel(Math.round(joursFile), "jour")) + "." : "La file est vide : ajoutez des prospects.";
  if (!c.objectif || !rdv) return avant;
  const reste = Math.ceil((c.objectif - s.rdv) / (rdv / jours.length));
  if (reste > 90) return "Au rythme actuel, l'objectif est hors de portée. " + avant;
  let d = auj;
  for (let k = 0; k < reste; k++) { d = ajouterJours(d, 1); while (!jourOuvre(d)) d = ajouterJours(d, 1); }
  const quand = dateTexte(d).replace(/ \d{4}$/, d.slice(0, 4) === auj.slice(0, 4) ? "" : "$&");
  return joursFile < reste * .8 ? "Au rythme actuel, il faudrait aller jusqu'au " + quand + " pour les " + fmt.format(c.objectif) + " rendez-vous. " + avant : "Au rythme actuel, les " + fmt.format(c.objectif) + " rendez-vous seront pris vers le " + quand + ".";
}
function carteCampagne(c) {
  const s = statsCampagne(c);
  const seg = (n, coul) => (n > 0 ? h("i", { style: { width: (100 * n / Math.max(1, s.total)) + "%", background: "var(" + coul + ")" } }) : null);
  const moi = partageActif() && monNom() ? bilanDuJour(monNom(), monId()) : null, phrase = avanceeCampagne(c, s);
  return h("article", { class: "campagne" + (c.archivee ? " terminee" : ""), "data-campagne": c.id },
    h("div", { class: "campagne-tete" }, h("div", null, h("h3", null, c.nom), h("p", { class: "aide" }, [partageActif() && partage.org.equipes.length ? nomEquipe(c.equipe) : "", c.appelants.length ? enListe(c.appelants) : "", (c.archivee ? "terminée, " : "") + "lancée le " + dateTexte(c.creeLe.slice(0, 10)).replace(/ \d{4}$/, "")].filter(Boolean).join(", "))),
      c.archivee ? null : h("button", { class: "btn btn-plein btn-petit", type: "button", "data-k": "appeler:" + c.id, disabled: !s.file || null, onclick: () => appelerCampagne(c) }, icone("telephone"), "Appeler")),
    h("div", { class: "progres-segments", role: "img", "aria-label": fr(pluriel(s.appeles, "appelé") + " sur " + s.total + ", dont " + s.rdv + " RDV") },
      seg(s.rdv, "--vert"), seg(s.joints - s.rdv, "--cyan"), seg(s.appeles - s.joints, "--orange")),
    h("div", { class: "indic" }, h("span", null, h("b", null, fmt.format(s.appeles)), (s.appeles > 1 ? " appelés sur " : " appelé sur ") + fmt.format(s.total)),
      h("span", null, h("b", null, fmt.format(s.rdv)), " RDV" + (c.objectif ? " sur " + fmt.format(c.objectif) + " visés" : "")),
      h("span", null, h("b", null, fmt.format(s.file)), " dans la file"),
      moi && !c.archivee && c.objectifAppels && c.appelants.includes(monNom()) ? h("span", null, "vous : ", h("b", null, fmt.format(moi.appels)), (moi.appels > 1 ? " appels" : " appel") + " aujourd'hui sur " + fmt.format(c.objectifAppels)) : null),
    h("div", { class: "campagne-pied" }, h("p", { class: "campagne-phrase" }, phrase), h("button", { class: "btn btn-petit btn-texte", type: "button", "data-k": "suivi:" + c.id, onclick: () => ouvrirCampagne(c) }, "Suivi détaillé")));
}

/* ---------- Lancer une campagne ---------- */
// Appeler une sélection sans campagne : pour qui n'en lance pas, ou pour une séance rapide.
function appelerSelection(source, titre) {
  const l = (source || etat.selection).filter((p) => p.tel && !ISSUES_FINALES.includes(etatDe(p).statut) && !exclu(p));
  if (!l.length) { toast("Aucun prospect à appeler dans la sélection.", "erreur"); return; }
  modeAppels(l.slice(0, 500), { titre: titre || "Ma sélection" });
}
async function nouvelleCampagne(source, nomDefaut) {
  if (reserveEncadrement("Lancer une campagne")) return;
  if (partageActif()) { try { await actualiserMembres(); } catch (e) { /* la liste connue suffit */ } }
  // L'équipe de la campagne : celle du périmètre en cours si on la gère, sinon la sienne.
  const equipes = partageActif() ? equipesGerees() : [], bu = monNiveau() === "bu";
  if (partageActif() && !bu && !equipes.length) { toast("Vous n'êtes pas encore dans une équipe : votre direction vous y place, puis vous lancerez ses campagnes.", "erreur"); return; }
  const q = perimetreActuel(), duPerimetre = q.cle.indexOf("e:") === 0 ? q.cle.slice(2) : "";
  const parDefaut = equipes.some((e) => e.id === duPerimetre) ? duPerimetre : equipes.some((e) => e.id === partage.espace.equipe) ? partage.espace.equipe : bu ? "" : equipes[0].id;
  const choixEquipe = equipes.length ? h("select", { class: "saisie", "aria-label": "Équipe de la campagne" },
    bu ? h("option", { value: "", selected: !parDefaut || null }, "Toute la BU") : null,
    equipes.map((e) => h("option", { value: e.id, selected: e.id === parDefaut || null }, e.nom + (regionOrg(e.region) ? ", " + regionOrg(e.region).nom : "")))) : null;
  const tous = (source || etat.selection).filter((p) => !ISSUES_FINALES.includes(etatDe(p).statut) && !exclu(p));
  const avecTel = tous.filter((p) => p.tel);
  if (!tous.length) { toast("La sélection ne contient aucun prospect à appeler.", "erreur"); return; }
  const jour = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  const lieu = nomDefaut ? nomDefaut + ", " : etat.zone && etat.zone.lieu ? etat.zone.lieu + ", " : "";
  const nom = h("input", { class: "saisie", value: majuscule(lieu + "campagne du " + jour), "aria-label": "Nom de la campagne" });
  const appelants = h("input", { class: "saisie", value: etat.equipe.appelants.join(", "), placeholder: "Prénoms, séparés par des virgules", "aria-label": "Appelants" });
  const liste = () => appelants.value.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).filter((x, i, l) => l.indexOf(x) === i);
  // Les membres de l'espace d'équipe (ou les appelants connus) s'ajoutent d'un geste.
  const proposes = membresPossibles(choixEquipe ? choixEquipe.value : "");
  const choixMembres = h("div", { class: "puces" });
  const dessinerMembres = () => {
    vider(choixMembres);
    proposes.forEach((n) => choixMembres.appendChild(puce(n, liste().includes(n), () => {
      const l = liste();
      appelants.value = (l.includes(n) ? l.filter((x) => x !== n) : l.concat(n)).join(", ");
      dessinerMembres();
    })));
  };
  appelants.addEventListener("input", dessinerMembres);
  dessinerMembres();
  const objectif = h("input", { class: "saisie", type: "number", min: 0, step: 1, value: Math.max(1, Math.round(avecTel.length * .06)), "aria-label": "Objectif de rendez-vous" });
  const parJour = h("input", { class: "saisie", type: "number", min: 0, step: 5, value: 0, "aria-label": "Appels par jour et par appelant" });
  const seulTel = h("input", { type: "checkbox", checked: true });
  // Les prospects déjà dans une autre campagne en cours : on les écarte, sauf avis contraire.
  const ailleurs = (p) => etat.campagnes.some((c) => !c.archivee && ensembleCampagne(c).has(p.id));
  const doublons = tous.filter(ailleurs);
  const ecarter = h("input", { type: "checkbox", checked: true });
  let facon = "secteur";
  const choixFacon = h("div", { class: "puces" });
  const explication = h("p", { class: "aide" });
  const dessinerFacon = () => {
    vider(choixFacon);
    [["secteur", "Par secteur"], ["equilibre", "Même part de bons prospects"], ["partagee", "Une liste partagée"]].forEach(([k, t]) =>
      choixFacon.appendChild(puce(t, facon === k, () => { facon = k; dessinerFacon(); })));
    explication.textContent = fr({ secteur: "Chaque appelant reçoit une zone d'un seul tenant : il connaît vite son terrain.",
      equilibre: "Les prospects sont distribués à tour de rôle, des mieux notés aux moins bien notés : chacun a ses chances.",
      partagee: "Tout le monde pioche dans la même file, dans l'ordre des priorités" + (partageActif() ? " ; une entreprise en cours d'appel est réservée à son appelant." : ".") }[facon]);
  };
  dessinerFacon();
  const script = h("textarea", { class: "saisie", rows: 4, "aria-label": "Script d'appel", placeholder: "Le fil de l'appel. {prenom}, {entreprise}, {dirigeant} et {ville} se remplacent tout seuls." });
  const questions = editeurQuestions([]);
  const objections = editeurObjections(OBJECTIONS_DEFAUT);
  const retenus = () => (seulTel.checked ? avecTel : tous).filter((p) => !(ecarter.checked && ailleurs(p)));
  const choix = await dialogue("Lancer une campagne", h("div", { style: { display: "grid", gap: "14px" } },
    h("p", { class: "aide" }, pluriel(tous.length, "prospect à appeler", "prospects à appeler") + " dans la sélection, dont " + fmt.format(avecTel.length) + " avec un téléphone. Les rendez-vous déjà pris, les refus et les clients sont écartés."),
    h("label", { class: "champ" }, h("span", null, "Nom"), nom),
    choixEquipe ? h("label", { class: "champ" }, h("span", null, "Équipe"), choixEquipe, h("p", { class: "aide" }, "Qui gère cette équipe gère la campagne. Les appelants peuvent venir d'autres équipes.")) : null,
    h("div", { class: "champ" }, h("span", null, "Appelants"), appelants, proposes.length ? choixMembres : null),
    h("div", { class: "champ" }, h("span", null, "Répartition"), choixFacon, explication),
    h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Rendez-vous visés"), objectif), h("label", { class: "champ" }, h("span", null, "Appels par jour et par appelant"), parJour)),
    h("label", { class: "ligne", style: { padding: "0" } }, seulTel, h("span", null, "Seulement les prospects qui ont un téléphone")),
    doublons.length ? h("label", { class: "ligne", style: { padding: "0" } }, ecarter, h("span", null, "Écarter les " + pluriel(doublons.length, "prospect", "prospects") + " déjà dans une autre campagne en cours")) : null,
    h("details", { class: "bloc" }, h("summary", { class: "titre-section", style: { cursor: "pointer", listStyle: "revert" } }, "Script, questions et objections (facultatif)"),
      h("div", { style: { display: "grid", gap: "10px", marginTop: "8px" } }, blocModeles(script, questions), script, h("span", { class: "titre-section", style: { padding: "0" } }, "Questions"), questions.el,
        h("span", { class: "titre-section", style: { padding: "0" } }, "Objections et réponses"), objections.el))),
    [{ texte: "Annuler", valeur: false }, { texte: "Lancer la campagne", valeur: true, classe: "btn-plein",
      verifier: () => !nom.value.trim() ? "Donnez un nom à la campagne." : !retenus().length ? (seulTel.checked ? "Aucun prospect avec téléphone à appeler dans la sélection." : "Aucun prospect à appeler.") : null }]);
  if (!choix) return;
  const prospects = retenus();
  const qui = liste();
  const c = creerCampagne({ nom: nom.value.trim(), objectif: Math.max(0, Number(objectif.value) || 0), objectifAppels: Math.max(0, Number(parJour.value) || 0), appelants: qui, facon: qui.length > 1 ? facon : "partagee", prospects,
    equipe: choixEquipe ? choixEquipe.value : "",
    description: source ? "Secteur " + (nomDefaut || "") + "." : descriptionSelection(), script: script.value.trim(), questions: questions.valeur(), objections: objections.valeur() });
  const parAppelant = qui.length > 1 && facon !== "partagee" ? qui.map((a) => a + " " + fmt.format(idsDe(c, a).length)).join(", ") : "";
  toast("Campagne lancée : " + pluriel(prospects.length, "prospect") + (parAppelant ? " (" + parAppelant + ")" : "") + ".");
  montrerOnglet("phoning");
  ouvrirCampagne(c);
}

/* ---------- Le suivi d'une campagne ---------- */
function anneauxSvg(valeurs) {
  const s = h("svg:svg", { class: "anneaux", viewBox: "0 0 128 128", role: "img", "aria-hidden": "true" });
  const cercles = [];
  valeurs.forEach(([v, coul], i) => {
    const r = 57 - i * 15, C = 2 * Math.PI * r;
    s.appendChild(h("svg:circle", { cx: 64, cy: 64, r, "stroke-width": 12, style: "stroke: var(" + coul + "); opacity: .2" }));
    const c = h("svg:circle", { cx: 64, cy: 64, r, "stroke-width": 12, transform: "rotate(-90 64 64)", style: "stroke: var(" + coul + ")", "stroke-dasharray": C.toFixed(2) });
    c.dataset.longueur = C.toFixed(2);
    c.dataset.cible = (C * (1 - Math.max(0, Math.min(1, v)))).toFixed(2);
    c.style.strokeDashoffset = c.dataset.cible;
    if (v <= 0) c.style.display = "none";
    s.appendChild(c);
    cercles.push(c);
  });
  return { svg: s, cercles };
}
function ouvrirCampagne(c) {
  let premiere = true;
  ouvrirSousVue((el) => {
    if (!campagneDe(c.id)) { el.appendChild(h("p", { class: "aide" }, "Cette campagne a été supprimée.")); return; }
    const s = statsCampagne(c);
    const pct = (a, b) => (b ? fmtPct.format(a / b) : "0 %");
    const r = anneauxSvg([[s.total ? s.appeles / s.total : 0, "--bleu"], [s.appeles ? s.joints / s.appeles : 0, "--cyan"], [c.objectif ? s.rdv / c.objectif : (s.joints ? s.rdv / s.joints : 0), "--vert"]]);
    ajouter(el, [
      h("div", { class: "entete-vue" }, h("h2", null, c.nom), h("p", { class: "aide" }, (c.archivee ? "Terminée. " : "") + (partageActif() && partage.org.equipes.length ? "Équipe : " + nomEquipe(c.equipe) + ". " : "") + "Lancée le " + dateTexte(c.creeLe.slice(0, 10)) + (c.creePar ? " par " + c.creePar : "") + ". " + ({ secteur: "Une zone par appelant.", equilibre: "Même part de bons prospects pour chacun.", partagee: "Une file partagée." }[c.facon] || "") + (c.description ? " " + c.description : ""))),
      h("div", { class: "anneaux-bloc" }, r.svg, h("div", { class: "kpi" },
        h("div", null, h("b", null, h("i", { style: { background: "var(--bleu)" } }), fmt.format(s.appeles) + " sur " + fmt.format(s.total)), h("span", null, s.appeles ? (s.appeles > 1 ? "appelés, " : "appelé, ") + pct(s.appeles, s.total) : "appelé")),
        h("div", null, h("b", null, h("i", { style: { background: "var(--cyan)" } }), fmt.format(s.joints)), h("span", null, (s.joints > 1 ? "joints" : "joint") + (s.appeles ? ", " + pct(s.joints, s.appeles) + " des appelés" : ""))),
        h("div", null, h("b", null, h("i", { style: { background: "var(--vert)" } }), fmt.format(s.rdv) + (c.objectif ? " sur " + fmt.format(c.objectif) : "")), h("span", null, "rendez-vous" + (s.joints ? ", " + pct(s.rdv, s.joints) + " des joints" : ""))))),
      h("div", { class: "indic" }, h("span", null, h("b", null, fmt.format(s.file)), " dans la file"), h("span", null, h("b", null, fmt.format(s.rappelsDus)), s.rappelsDus > 1 ? " rappels dus" : " rappel dû"),
        s.appeles ? h("span", null, h("b", null, fmt1.format(s.tentatives / s.appeles)), (s.tentatives >= 2 * s.appeles ? " essais" : " essai") + " par appelé en moyenne") : null)
    ]);
    // L'encadrement suit chaque appelant ; un appelant suit sa propre liste.
    const suivis = gereEquipe(c.equipe || null) ? c.appelants : c.appelants.filter((a) => normaliser(a) === normaliser(monNom()));
    if (suivis.length) {
      el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, estGerant() ? "Appelants" : "Votre liste"), h("div", { class: "groupe-liste" }, suivis.map((a) => {
        const x = statsCampagne(c, a), j = bilanDuJour(a);
        return h("div", { class: "ligne" }, h("span", { class: "avatar" + (partage.membres.some((m) => m.nom === a && enLigne(m)) ? " en-ligne" : "") }, initiale(a)),
          h("span", { style: { display: "grid" } }, h("b", { style: { fontWeight: 600 } }, a), h("span", { class: "aide" }, fmt.format(x.file) + " dans la file, " + pluriel(x.appeles, "appelé") + ", " + pluriel(x.rdv, "RDV", "RDV")),
            h("span", { class: "aide" }, "Aujourd'hui : " + pluriel(j.appels, "appel") + (c.objectifAppels ? " sur " + fmt.format(c.objectifAppels) : "") + ", " + pluriel(j.rdv, "RDV", "RDV"))),
          h("span", { class: "fin" }, c.archivee ? null : h("button", { class: "btn btn-petit", type: "button", disabled: !x.file || null, onclick: () => modeAppels(fileAppels(c, a), { campagne: c, appelant: a }) }, icone("telephone"), "Appeler")));
      }))));
    }
    const file = fileAppels(c).slice(0, 8);
    if (file.length && !c.archivee) el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Prochains appels"), h("div", { class: "groupe-liste" }, file.map(rangDe))));
    el.appendChild(blocHeures(tousLesAppels((a) => a.campagne === c.id), "Les meilleures heures pour cette campagne"));
    const objCampagne = blocStatsObjections(tousLesAppels((a) => a.campagne === c.id), "Objections de la campagne");
    if (objCampagne) el.appendChild(objCampagne);
    if (c.script || (c.questions && c.questions.length)) el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Script et qualification"),
      h("p", { class: "aide" }, [c.script ? "un script d'appel" : "", c.questions && c.questions.length ? pluriel(c.questions.length, "question", "questions") + " : " + c.questions.map((q) => q.texte).join(", ") : ""].filter(Boolean).join(" ; ") + ".")));
    el.appendChild(h("div", { class: "actions" },
      c.archivee ? null : h("button", { class: "btn btn-plein", type: "button", disabled: !s.file || null, onclick: () => appelerCampagne(c) }, icone("telephone"), "Appeler"),
      gereEquipe(c.equipe || null) ? h("button", { class: "btn", type: "button", onclick: () => modifierCampagne(c) }, "Modifier") : null,
      h("button", { class: "btn", type: "button", onclick: () => { etat.filtres.campagne = c.id; recalculer(); montrerOnglet("prospects"); carte.cadrer(c.ids.map((id) => etat.parId.get(id)).filter(Boolean)); } }, icone("carte"), "Sur la carte"),
      h("button", { class: "btn", type: "button", onclick: () => exporterCampagne(c) }, icone("exporter"), "Exporter"),
      gereEquipe(c.equipe || null) ? h("button", { class: "btn", type: "button", onclick: () => { majCampagne(c, { archivee: !c.archivee }); toast(c.archivee ? "Campagne terminée : elle passe dans « Campagnes terminées »." : "Campagne reprise."); } }, c.archivee ? "Reprendre" : "Terminer") : null,
      !gereEquipe(c.equipe || null) ? null : h("button", { class: "btn btn-danger", type: "button", onclick: async () => {
        const ok = await dialogue("Supprimer la campagne ?", h("p", null, "Les prospects gardent leurs statuts, notes et rendez-vous ; seuls la campagne et son suivi disparaissent" + (partageActif() ? ", pour toute l'équipe." : ".")),
          [{ texte: "Annuler", valeur: false }, { texte: "Supprimer", valeur: true, classe: "btn-danger" }]);
        if (!ok) return;
        supprimerCampagne(c); fermerSousVue(); toast("Campagne supprimée.");
      } }, "Supprimer")));
    if (premiere) { premiere = false; requestAnimationFrame(() => anim.anneaux(r.cercles)); }
  }, "campagne:" + c.id);
}
async function appelerCampagne(c) {
  let appelant = "";
  const moi = partageActif() ? monNom() : "";
  if (c.facon !== "partagee" && c.appelants.length > 1 && moi && c.appelants.includes(moi)) appelant = moi;
  else if (c.facon !== "partagee" && c.appelants.length > 1) {
    appelant = await dialogue("Qui appelle ?", h("p", { class: "aide" }, "Chaque appelant a sa propre liste dans cette campagne."),
      [{ texte: "Annuler", valeur: null }].concat(c.appelants.map((a) => ({ texte: a + " (" + fileAppels(c, a).length + ")", valeur: a, classe: "btn-plein" }))));
    if (!appelant) return;
  } else if (c.appelants.length === 1) appelant = c.appelants[0];
  const file = fileAppels(c, appelant);
  if (!file.length) { toast("Plus personne à appeler dans cette liste pour l'instant."); return; }
  modeAppels(file, { campagne: c, appelant });
}

/* ---------- Le mode appel ---------- */
let appelsEnCours = null;
function modeAppels(liste, ctx) {
  ctx = ctx || {};
  const file = liste.slice();
  const bilan = { appels: 0 };
  const debut = new Date().toISOString();
  const entendues = new Set();   // les objections entendues pendant l'appel en cours
  let i = 0;
  const zone = $("#appels");
  const campagneDe_ = (p) => ctx.campagne || (ctx.campagnePour ? ctx.campagnePour(p) : null) || campagneDuProspect(p);
  // Déjà pris par quelqu'un d'autre pendant la séance : en cours d'appel, ou appelé depuis.
  const dejaPris = (p) => {
    const v = verrouDe(p.id);
    if (v) return v.nom + " l'appelle en ce moment";
    const der = (etatDe(p).appels || []).slice(-1)[0];
    if (der && der.le > debut && der.uid !== monId() && (der.uid || der.par !== appelantActuel(ctx.appelant))) return (der.par || "Quelqu'un") + " vient de l'appeler (" + statutDe(der.issue).nom.toLowerCase() + ")";
    return "";
  };
  const fermer = () => {
    document.removeEventListener("keydown", clavier);
    liberer();
    appelsEnCours = null;
    anim.sortie(zone).then(() => { zone.hidden = true; vider(zone); });
    recalculer("etat");
  };
  const enregistrer = async (statut, creneau) => {
    const p = file[i];
    if (!p) return;
    const c = campagneDe_(p);
    const contexte = { campagne: c ? c.id : "", par: ctx.appelant || (c ? c.attribution[p.id] || "" : ""), note: ($("#appel-note") || {}).value,
      rappel: ($("#appel-rappel") || {}).value, rappelHeure: ($("#appel-rappel-heure") || {}).value || "", objections: Array.from(entendues) };
    if (contexte.note !== undefined) contexte.note = contexte.note.trim();
    if (statut === "rdv") {
      if (creneau) contexte.creneau = creneau;
      const ok = await ouvrirPriseRdv(p, contexte);
      if (!ok) return;
    } else {
      if (statut === "rappeler" && contexte.rappelHeure) demanderNotifications();
      const annuler = noterAppel(p, statut, contexte), ici = i;
      toast(statutDe(statut).nom + " : " + nomAffiche(p) + ".", null, { texte: "Annuler", fn: () => {
        annuler();
        bilan.appels--; bilan[statut]--;
        if (appelsEnCours && !zone.hidden) { i = ici; rendre(-1); }
      } });
    }
    bilan.appels++; bilan[statut] = (bilan[statut] || 0) + 1;
    suivant(1);
  };
  const suivant = (sens) => {
    const carteAppel = $(".appel", zone);
    const aller = () => {
      i = Math.max(0, Math.min(file.length, i + sens));
      // En avançant, on saute ce que d'autres ont pris entre-temps.
      const sautes = [];
      while (sens > 0 && file[i] && dejaPris(file[i])) { sautes.push(nomAffiche(file[i])); i++; }
      if (sautes.length) toast(sautes.length === 1 ? sautes[0] + " est déjà pris par l'équipe : au suivant." : pluriel(sautes.length, "entreprise déjà prise", "entreprises déjà prises") + " par l'équipe : au suivant.");
      rendre(sens);
    };
    if (carteAppel) anim.sortie(carteAppel, { x: sens > 0 ? -24 : 24 }).then(aller); else aller();
  };
  function clavier(e) {
    if (!$("#dialogue").hidden) return;
    if (e.target.matches("textarea, input, select")) return;
    const touches = { "1": "injoignable", "2": "rappeler", "3": "rdv", "4": "refus", "5": "opposition" };
    if (touches[e.key] && file[i]) { e.preventDefault(); enregistrer(touches[e.key]); }
    else if (e.key === "ArrowRight") { e.preventDefault(); suivant(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); suivant(-1); }
    else if (e.key === "Escape") { e.preventDefault(); fermer(); }
  }
  const titre = ctx.campagne ? ctx.campagne.nom + (ctx.appelant ? ", liste de " + ctx.appelant : "") : (ctx.titre || "Appels");
  const objectifJour = ctx.campagne ? ctx.campagne.objectifAppels || 0 : 0;
  function texteJour() {
    const j = bilanDuJour(appelantActuel(ctx.appelant), partageActif() ? monId() : "");
    return "Aujourd'hui : " + pluriel(j.appels, "appel") + (objectifJour ? " sur " + fmt.format(objectifJour) : "") + ", " + pluriel(j.rdv, "RDV", "RDV");
  }
  function alerteDe(p) {
    const x = dejaPris(p);
    return x ? h("div", { class: "alerte rouge", id: "appel-alerte" }, icone("verrou"), h("p", null, x + "."), h("button", { class: "btn btn-petit", type: "button", onclick: () => suivant(1) }, "Passer à la suivante"))
      : h("div", { id: "appel-alerte", hidden: true });
  }
  // Aller droit à une entreprise de la suite.
  const allerA = (k) => { const pas = k - i; if (!pas) return; i = k; anim.sortie($(".appel", zone), { x: pas > 0 ? -24 : 24 }).then(() => rendre(pas)); };
  function finDeListe(corps) {
    const t = [["rdv", "rendez-vous"], ["rappeler", "à rappeler"], ["injoignable", "pas joignables"], ["refus", "pas intéressés"], ["opposition", "ne plus appeler"]]
      .filter(([k]) => bilan[k] > 0).map(([k, mot]) => fmt.format(bilan[k]) + " " + mot);
    // La séance face à la moyenne de l'équipe : seulement quand il y a de quoi comparer.
    const joints = bilan.appels - (bilan.injoignable || 0), a = analyse();
    const face = bilan.appels >= 8 && a.base.n >= APPRENTISSAGE.appelsMin ? "Vous avez joint " + pct(joints / bilan.appels) + " des entreprises appelées ; la moyenne de l'équipe est de " + pct(a.tauxJoint) + "." : "";
    corps.appendChild(h("div", { class: "appel fini" }, h("h2", null, "Liste terminée."),
      h("p", { class: "chapo" }, bilan.appels ? pluriel(bilan.appels, "appel noté", "appels notés") + " : " + enListe(t) + "." : "Aucun appel noté."),
      face ? h("p", null, face) : null, h("p", { class: "aide" }, texteJour() + "."),
      h("div", { class: "actions" }, h("button", { class: "btn btn-plein btn-grand", type: "button", onclick: fermer }, "Revenir"))));
  }
  function rendre(sens) {
    vider(zone);
    entendues.clear();
    const p = file[i];
    if (p) verrouiller(p); else liberer();
    const prog = h("div", { class: "progression" }, h("i", { style: { transform: "scaleX(" + (file.length ? Math.min(1, i / file.length) : 1) + ")" } }));
    ajouter(zone, h("div", { class: "appels-haut" }, h("span", { class: "marque" }, logoSvg()),
      h("div", { class: "appels-titre" }, h("p", null, p ? "Appel " + fmt.format(i + 1) + " sur " + fmt.format(file.length) : "Liste terminée"), h("span", { class: "aide" }, titre)),
      prog, h("span", { class: "aide appels-jour", id: "appel-jour" }, texteJour()), h("button", { class: "btn btn-petit", type: "button", onclick: fermer }, "Quitter")));
    const corps = h("div", { class: "appels-corps" });
    zone.appendChild(corps);
    if (!p) { finDeListe(corps); return; }
    const e = etatDe(p), c = campagneDe_(p);
    const essais = c ? appelsDans(e, c).length : (e.appels || []).length;
    const note = h("textarea", { class: "saisie", id: "appel-note", placeholder: "Une note sur cet appel", "aria-label": "Note de l'appel" }); note.value = e.note || "";
    const rappel = h("input", { class: "saisie", id: "appel-rappel", type: "date", value: e.rappel && e.rappel >= aujourdhui() ? e.rappel : ajouterJours(aujourdhui(), 1), min: aujourdhui(), "aria-label": "Rappeler le" });
    const rappelHeure = h("input", { class: "saisie", id: "appel-rappel-heure", type: "time", step: 300, value: e.rappelHeure || "", "aria-label": "Rappeler à (heure, facultatif)" });
    const bouton = (statut, texte, touche) => h("button", { class: "btn" + (statut === "rdv" ? " btn-vert" : ""), type: "button", "data-issue": statut, onclick: () => enregistrer(statut) },
      statut === "rdv" ? icone("calendrier") : h("i", { style: { background: "var(" + statutDe(statut).var + ")" } }), h("span", null, texte), touche ? h("kbd", null, touche) : null);
    const dernier = (e.appels || []).slice(-1)[0];
    // Trois rappels tout prêts : un geste pose la date, l'heure et l'issue.
    const rapides = h("div", { class: "puces", role: "group", "aria-label": "Rappels proposés" }, rappelsProposes(p).map((x) => puce(x.texte, false, () => { rappel.value = x.date; rappelHeure.value = hhmm(x.minutes); enregistrer("rappeler"); })));
    const ensuite = file.slice(i + 1, i + 4);
    const gauche = h("div", { class: "appel-gauche" },
      alerteDe(p),
      h("div", { class: "appel-tete" }, h("p", { class: "aide" }, [p.activite, p.ville, p.creation ? (p.aVenir ? "démarre en " : "créée en ") + moisTexte(p.creation) : ""].filter(Boolean).join(", ")),
        h("h2", null, nomAffiche(p)),
        p.dirigeant ? h("p", { class: "appel-dirigeant" }, "Dirigeant : " + p.dirigeant + (p.qualite ? ", " + p.qualite.toLowerCase() : "")) : null,
        essais || e.statut === "rappeler" || dernier ? h("div", { class: "actions" }, e.statut ? pastilleStatut(e.statut) : null, essais ? h("span", { class: "aide" }, "Essai n° " + (essais + 1)) : null,
          e.statut === "rappeler" && e.rappel ? h("span", { class: "aide" }, "rappel prévu le " + dateTexte(e.rappel) + (e.rappelHeure ? " à " + heureTexte(minutesDe(e.rappelHeure)) : "")) : null,
          dernier ? h("span", { class: "aide" }, "dernier appel " + ilYa(Date.parse(dernier.le)) + (dernier.par ? " par " + dernier.par : "")) : null) : null),
      blocCoordonnees(p, { grand: true }),
      blocConseil(p, { creneaux: 2, prendre: (x) => enregistrer("rdv", x) }),
      blocScript(p, c, appelantActuel(ctx.appelant)),
      blocObjections(c, entendues),
      blocQualification(p, c),
      blocReponsesAutres(e, c),
      p.site ? h("div", { class: "actions" }, h("a", { class: "btn btn-petit", href: /^https?:/i.test(p.site) ? p.site : "https://" + p.site, target: "_blank", rel: "noopener" }, icone("site"), "Site")) : null,
      blocAnnuaireAppel(p));
    const droite = h("aside", { class: "appel-droite", "aria-label": "Noter l'appel" },
      h("div", { class: "issues", role: "group", "aria-label": "Issue de l'appel" }, bouton("injoignable", "Pas joignable", "1"), bouton("rappeler", "À rappeler", "2"),
        bouton("rdv", "RDV pris", "3"), bouton("refus", "Pas intéressé", "4"), bouton("opposition", "Ne plus appeler", "5")),
      h("div", { class: "champ rappel-bloc" }, h("span", null, "Rappeler"), rapides, h("div", { class: "rappel-quand" }, rappel, rappelHeure)),
      h("label", { class: "champ" }, h("span", null, "Note"), note),
      h("div", { class: "actions appel-nav" }, h("button", { class: "btn btn-petit", type: "button", disabled: i === 0 || null, onclick: () => suivant(-1) }, "Précédent"),
        h("button", { class: "btn btn-petit", type: "button", onclick: () => suivant(1) }, "Passer sans noter")),
      ensuite.length ? h("div", { class: "bloc appel-ensuite" }, h("h3", { class: "titre-section" }, "Ensuite"), h("div", { class: "groupe-liste" }, ensuite.map((x, k) => h("button", { class: "ligne personne", type: "button", onclick: () => allerA(i + 1 + k) }, notePriorite(x, 28),
        h("span", { class: "personne-texte" }, h("b", null, nomAffiche(x)), h("small", null, [x.activite, x.ville].filter(Boolean).join(", "))))))) : null,
      h("p", { class: "aide raccourcis" }, "Clavier : 1 à 5 pour l'issue, flèches pour passer. Le numéro lance l'appel si votre téléphonie ouvre les liens d'appel."));
    const carteAppel = h("div", { class: "appel" }, gauche, droite);
    corps.appendChild(carteAppel);
    if (sens) anim.entree(carteAppel, { x: sens > 0 ? 24 : -24 });
  }
  appelsEnCours = { courant: () => file[i], alerte: () => { const p = file[i], a = $("#appel-alerte", zone); if (p && a) a.replaceWith(alerteDe(p)); const j = $("#appel-jour", zone); if (j) j.textContent = fr(texteJour()); } };
  zone.hidden = false;
  while (file[i] && dejaPris(file[i])) i++;
  rendre(0);
  anim.entree(zone);
  document.addEventListener("keydown", clavier);
}
// Les réponses déjà notées par d'autres sur une autre campagne : visibles pendant l'appel.
function blocReponsesAutres(e, c) {
  if (!e.qualif) return null;
  const ids = new Set(((c && c.questions) || []).map((q, i) => idQuestion(q, i)));
  const autres = Object.keys(e.qualif).filter((k) => !ids.has(k) && e.qualif[k] && e.qualif[k].r).map((k) => e.qualif[k]);
  if (!autres.length) return null;
  return h("p", { class: "aide" }, "Déjà noté : " + autres.map((x) => x.q + " : " + x.r).join(" ; ") + ".");
}
// Après une réception de l'espace d'équipe : l'entreprise affichée a-t-elle été prise par quelqu'un ?
function rafraichirAppels() { if (appelsEnCours && !$("#appels").hidden) appelsEnCours.alerte(); }
