/* L'espace Phoning : des campagnes d'appel tirées de la sélection, réparties entre les appelants, suivies en direct
   (anneaux : appelés, joints, rendez-vous), et le mode appel, un prospect à la fois, l'issue en un geste. */

function rendrePhoning() {
  const v = $("#v-phoning");
  if (v.hidden) return;
  vider(v);
  const avecTel = etat.selection.filter((p) => p.tel && !ISSUES_FINALES.includes(etatDe(p).statut)).length;
  ajouter(v, h("div", { class: "entete-vue" }, h("h2", null, "Phoning"),
    h("p", { class: "aide" }, "Des campagnes tirées de votre sélection sur la carte. Chaque appelant a sa file, les rappels reviennent le bon jour, les rendez-vous partent dans l'agenda.")));
  // Les rappels du jour, toutes campagnes confondues.
  const dus = [];
  etat.campagnes.forEach((c) => fileAppels(c).forEach((p) => { const e = etatDe(p); if (e.statut === "rappeler" && !dus.some((x) => x.p === p)) dus.push({ p, c }); }));
  if (dus.length) v.appendChild(h("div", { class: "alerte" }, icone("horloge"), h("p", null, pluriel(dus.length, "rappel à faire", "rappels à faire") + " aujourd'hui."),
    h("button", { class: "btn btn-petit", type: "button", onclick: () => modeAppels(dus.map((x) => x.p), { titre: "Rappels du jour", campagnePour: (p) => (dus.find((x) => x.p === p) || {}).c }) }, "Les appeler")));
  if (!etat.campagnes.length) {
    ajouter(v, [h("div", { class: "campagne" },
      h("h3", null, "Votre première campagne"),
      h("p", { class: "aide" }, "Choisissez des prospects sur la carte (une zone, quelques filtres), puis lancez la campagne : Gonyali répartit la liste entre vos appelants et compte chaque appel."),
      h("div", { class: "actions" }, h("button", { class: "btn btn-plein", type: "button", disabled: !avecTel || null, onclick: () => nouvelleCampagne() }, icone("telephone"),
        avecTel ? "Lancer avec " + pluriel(avecTel, "prospect") : "Aucun prospect avec téléphone")))]);
    return;
  }
  v.appendChild(h("div", { class: "actions" }, h("button", { class: "btn btn-plein", type: "button", disabled: !avecTel || null, onclick: () => nouvelleCampagne() }, icone("plus"), "Nouvelle campagne"),
    h("span", { class: "aide" }, avecTel ? "Avec les " + pluriel(avecTel, "prospect") + " de la sélection qui ont un téléphone." : "La sélection n'a aucun prospect à appeler.")));
  etat.campagnes.forEach((c) => v.appendChild(carteCampagne(c)));
}

function carteCampagne(c) {
  const s = statsCampagne(c);
  const seg = (n, coul) => (n > 0 ? h("i", { style: { width: (100 * n / Math.max(1, s.total)) + "%", background: "var(" + coul + ")" } }) : null);
  return h("div", { class: "campagne", "data-campagne": c.id },
    h("div", null, h("h3", null, c.nom), h("p", { class: "aide" }, "Lancée le " + dateTexte(c.creeLe.slice(0, 10)) + ", " + pluriel(s.total, "prospect") + (c.appelants.length ? ", " + enListe(c.appelants) : ""))),
    h("div", { class: "progres-segments", role: "img", "aria-label": fr(s.appeles + " appelés sur " + s.total + ", dont " + s.rdv + " RDV") },
      seg(s.rdv, "--vert"), seg(s.joints - s.rdv, "--cyan"), seg(s.appeles - s.joints, "--orange")),
    h("div", { class: "indic" }, h("span", null, h("b", null, fmt.format(s.appeles)), " appelés sur " + fmt.format(s.total)),
      h("span", null, h("b", null, fmt.format(s.rdv)), " RDV" + (c.objectif ? " sur " + fmt.format(c.objectif) + " visés" : "")),
      h("span", null, h("b", null, fmt.format(s.file)), " dans la file")),
    h("div", { class: "actions" },
      h("button", { class: "btn btn-plein btn-petit", type: "button", disabled: !s.file || null, onclick: () => appelerCampagne(c) }, icone("telephone"), "Appeler"),
      h("button", { class: "btn btn-petit", type: "button", onclick: () => ouvrirCampagne(c) }, "Suivi détaillé")));
}

/* ---------- Lancer une campagne ---------- */
async function nouvelleCampagne(source, nomDefaut) {
  const tous = (source || etat.selection).filter((p) => !ISSUES_FINALES.includes(etatDe(p).statut) && !exclu(p));
  const avecTel = tous.filter((p) => p.tel);
  if (!tous.length) { toast("La sélection ne contient aucun prospect à appeler.", "erreur"); return; }
  const jour = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  const lieu = nomDefaut ? nomDefaut + ", " : etat.zone && etat.zone.lieu ? etat.zone.lieu + ", " : "";
  const nom = h("input", { class: "saisie", value: majuscule(lieu + "campagne du " + jour), "aria-label": "Nom de la campagne" });
  const appelants = h("input", { class: "saisie", value: etat.equipe.appelants.join(", "), placeholder: "Prénoms, séparés par des virgules", "aria-label": "Appelants" });
  const objectif = h("input", { class: "saisie", type: "number", min: 0, step: 1, value: Math.max(1, Math.round(avecTel.length * .06)), "aria-label": "Objectif de rendez-vous" });
  const seulTel = h("input", { type: "checkbox", checked: true });
  let facon = "secteur";
  const choixFacon = h("div", { class: "puces" });
  const explication = h("p", { class: "aide" });
  const dessinerFacon = () => {
    vider(choixFacon);
    [["secteur", "Par secteur"], ["equilibre", "Même part de bons prospects"], ["partagee", "Une liste partagée"]].forEach(([k, t]) =>
      choixFacon.appendChild(puce(t, facon === k, () => { facon = k; dessinerFacon(); })));
    explication.textContent = fr({ secteur: "Chaque appelant reçoit une zone d'un seul tenant : il connaît vite son terrain.",
      equilibre: "Les prospects sont distribués à tour de rôle, des mieux notés aux moins bien notés : chacun a ses chances.",
      partagee: "Tout le monde pioche dans la même file, dans l'ordre des priorités." }[facon]);
  };
  dessinerFacon();
  const liste = () => appelants.value.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).filter((x, i, l) => l.indexOf(x) === i);
  const choix = await dialogue("Lancer une campagne", h("div", { style: { display: "grid", gap: "14px" } },
    h("p", { class: "aide" }, pluriel(tous.length, "prospect à appeler", "prospects à appeler") + " dans la sélection, dont " + fmt.format(avecTel.length) + " avec un téléphone. Les rendez-vous déjà pris, les refus et les clients sont écartés."),
    h("label", { class: "champ" }, h("span", null, "Nom"), nom),
    h("label", { class: "champ" }, h("span", null, "Appelants"), appelants),
    h("div", { class: "champ" }, h("span", null, "Répartition"), choixFacon, explication),
    h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Rendez-vous visés"), objectif)),
    h("label", { class: "ligne", style: { padding: "0" } }, seulTel, h("span", null, "Seulement les prospects qui ont un téléphone"))),
    [{ texte: "Annuler", valeur: false }, { texte: "Lancer la campagne", valeur: true, classe: "btn-plein",
      verifier: () => !nom.value.trim() ? "Donnez un nom à la campagne." : !(seulTel.checked ? avecTel : tous).length ? "Aucun prospect avec téléphone dans la sélection." : null }]);
  if (!choix) return;
  const prospects = seulTel.checked ? avecTel : tous;
  const qui = liste();
  const c = creerCampagne({ nom: nom.value.trim(), objectif: Math.max(0, Number(objectif.value) || 0), appelants: qui, facon: qui.length > 1 ? facon : "partagee", prospects, description: source ? "Secteur " + (nomDefaut || "") + "." : descriptionSelection() });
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
      h("div", { class: "entete-vue" }, h("h2", null, c.nom), h("p", { class: "aide" }, "Lancée le " + dateTexte(c.creeLe.slice(0, 10)) + ". " + ({ secteur: "Une zone par appelant.", equilibre: "Même part de bons prospects pour chacun.", partagee: "Une file partagée." }[c.facon] || "") + (c.description ? " " + c.description : ""))),
      h("div", { class: "anneaux-bloc" }, r.svg, h("div", { class: "kpi" },
        h("div", null, h("b", null, h("i", { style: { background: "var(--bleu)" } }), fmt.format(s.appeles) + " sur " + fmt.format(s.total)), h("span", null, "appelés, " + pct(s.appeles, s.total))),
        h("div", null, h("b", null, h("i", { style: { background: "var(--cyan)" } }), fmt.format(s.joints)), h("span", null, "joints, " + pct(s.joints, s.appeles) + " des appelés")),
        h("div", null, h("b", null, h("i", { style: { background: "var(--vert)" } }), fmt.format(s.rdv) + (c.objectif ? " sur " + fmt.format(c.objectif) : "")), h("span", null, "rendez-vous, " + pct(s.rdv, s.joints) + " des joints")))),
      h("div", { class: "indic" }, h("span", null, h("b", null, fmt.format(s.file)), " dans la file"), h("span", null, h("b", null, fmt.format(s.rappelsDus)), " rappels dus"),
        h("span", null, h("b", null, s.appeles ? fmt1.format(s.tentatives / s.appeles) : "0"), " essai par appelé en moyenne"))
    ]);
    if (c.appelants.length) {
      el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Appelants"), h("div", { class: "groupe-liste" }, c.appelants.map((a) => {
        const x = statsCampagne(c, a);
        return h("div", { class: "ligne" }, h("span", { style: { display: "grid", placeItems: "center", width: "32px", height: "32px", borderRadius: "50%", background: "var(--remplissage)", fontWeight: 700, fontSize: "14px", flex: "none" } }, a.charAt(0).toUpperCase()),
          h("span", { style: { display: "grid" } }, h("b", { style: { fontWeight: 600 } }, a), h("span", { class: "aide" }, fmt.format(x.file) + " dans la file, " + fmt.format(x.appeles) + " appelés, " + pluriel(x.rdv, "RDV", "RDV"))),
          h("span", { class: "fin" }, h("button", { class: "btn btn-petit", type: "button", disabled: !x.file || null, onclick: () => modeAppels(fileAppels(c, a), { campagne: c, appelant: a }) }, icone("telephone"), "Appeler")));
      }))));
    }
    const file = fileAppels(c).slice(0, 8);
    if (file.length) el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Prochains appels"), h("div", { class: "groupe-liste" }, file.map(rangDe))));
    el.appendChild(h("div", { class: "actions" },
      h("button", { class: "btn btn-plein", type: "button", disabled: !s.file || null, onclick: () => appelerCampagne(c) }, icone("telephone"), "Appeler"),
      h("button", { class: "btn", type: "button", onclick: () => { etat.filtres.campagne = c.id; recalculer(); montrerOnglet("prospects"); carte.cadrer(c.ids.map((id) => etat.parId.get(id)).filter(Boolean)); } }, icone("carte"), "Sur la carte"),
      h("button", { class: "btn", type: "button", onclick: () => exporterCampagne(c) }, icone("exporter"), "Exporter"),
      h("button", { class: "btn btn-danger", type: "button", onclick: async () => {
        const ok = await dialogue("Supprimer la campagne ?", h("p", null, "Les prospects gardent leurs statuts, notes et rendez-vous ; seuls la campagne et son suivi disparaissent."),
          [{ texte: "Annuler", valeur: false }, { texte: "Supprimer", valeur: true, classe: "btn-danger" }]);
        if (!ok) return;
        supprimerCampagne(c); fermerSousVue(); toast("Campagne supprimée.");
      } }, "Supprimer")));
    if (premiere) { premiere = false; requestAnimationFrame(() => anim.anneaux(r.cercles)); }
  }, "campagne:" + c.id);
}
async function appelerCampagne(c) {
  let appelant = "";
  if (c.facon !== "partagee" && c.appelants.length > 1) {
    appelant = await dialogue("Qui appelle ?", h("p", { class: "aide" }, "Chaque appelant a sa propre liste dans cette campagne."),
      [{ texte: "Annuler", valeur: null }].concat(c.appelants.map((a) => ({ texte: a + " (" + fileAppels(c, a).length + ")", valeur: a, classe: "btn-plein" }))));
    if (!appelant) return;
  } else if (c.appelants.length === 1) appelant = c.appelants[0];
  const file = fileAppels(c, appelant);
  if (!file.length) { toast("Plus personne à appeler dans cette liste pour aujourd'hui."); return; }
  modeAppels(file, { campagne: c, appelant });
}

/* ---------- Le mode appel ---------- */
function modeAppels(liste, ctx) {
  ctx = ctx || {};
  const file = liste.slice();
  const bilan = { appels: 0 };
  let i = 0;
  const zone = $("#appels");
  const campagneDe_ = (p) => ctx.campagne || (ctx.campagnePour ? ctx.campagnePour(p) : null) || campagneDuProspect(p);
  const fermer = () => { document.removeEventListener("keydown", clavier); anim.sortie(zone).then(() => { zone.hidden = true; vider(zone); }); recalculer("etat"); };
  const enregistrer = async (statut) => {
    const p = file[i];
    if (!p) return;
    const c = campagneDe_(p);
    const contexte = { campagne: c ? c.id : "", par: ctx.appelant || (c ? c.attribution[p.id] || "" : ""), note: ($("#appel-note") || {}).value, rappel: ($("#appel-rappel") || {}).value };
    if (contexte.note !== undefined) contexte.note = contexte.note.trim();
    if (statut === "rdv") {
      const ok = await ouvrirPriseRdv(p, contexte);
      if (!ok) return;
    } else noterAppel(p, statut, contexte);
    bilan.appels++; bilan[statut] = (bilan[statut] || 0) + 1;
    suivant(1);
  };
  const suivant = (sens) => {
    const carteAppel = $(".appel", zone);
    const aller = () => { i = Math.max(0, Math.min(file.length, i + sens)); rendre(sens); };
    if (carteAppel) anim.sortie(carteAppel, { x: sens > 0 ? -24 : 24 }).then(aller); else aller();
  };
  function clavier(e) {
    if (!$("#dialogue").hidden) return;
    if (e.target.matches("textarea, input")) return;
    const touches = { "1": "injoignable", "2": "rappeler", "3": "rdv", "4": "refus", "5": "opposition" };
    if (touches[e.key] && file[i]) { e.preventDefault(); enregistrer(touches[e.key]); }
    else if (e.key === "ArrowRight") { e.preventDefault(); suivant(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); suivant(-1); }
    else if (e.key === "Escape") { e.preventDefault(); fermer(); }
  }
  const titre = ctx.campagne ? ctx.campagne.nom + (ctx.appelant ? ", liste de " + ctx.appelant : "") : (ctx.titre || "Appels");
  function rendre(sens) {
    vider(zone);
    const p = file[i];
    const prog = h("div", { class: "progression" }, h("i", { style: { transform: "scaleX(" + (file.length ? Math.min(1, i / file.length) : 1) + ")" } }));
    ajouter(zone, h("div", { class: "appels-haut" }, h("span", { class: "marque" }, logoSvg()),
      h("div", { style: { display: "grid", minWidth: "0" } }, h("p", null, p ? "Appel " + fmt.format(i + 1) + " sur " + fmt.format(file.length) : "Liste terminée"), h("span", { class: "aide", style: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, titre)),
      prog, h("button", { class: "btn btn-petit", type: "button", onclick: fermer }, "Quitter")));
    const corps = h("div", { class: "appels-corps" });
    zone.appendChild(corps);
    if (!p) {
      const t = [["rdv", "rendez-vous"], ["rappeler", "à rappeler"], ["injoignable", "pas joignables"], ["refus", "pas intéressés"], ["opposition", "ne plus appeler"]]
        .filter(([k]) => bilan[k]).map(([k, mot]) => fmt.format(bilan[k]) + " " + mot);
      corps.appendChild(h("div", { class: "appel" }, h("h2", null, "Liste terminée."),
        h("p", { class: "chapo", style: { fontSize: "19px", color: "var(--texte-2)" } }, bilan.appels ? pluriel(bilan.appels, "appel noté", "appels notés") + " : " + enListe(t) + "." : "Aucun appel noté."),
        h("div", { class: "actions" }, h("button", { class: "btn btn-plein", type: "button", onclick: fermer }, "Revenir"))));
      return;
    }
    const e = etatDe(p), c = campagneDe_(p);
    const essais = c ? appelsDans(e, c).length : (e.appels || []).length;
    const note = h("textarea", { class: "saisie", id: "appel-note", placeholder: "Une note sur cet appel" }); note.value = e.note || "";
    const rappel = h("input", { class: "saisie", id: "appel-rappel", type: "date", value: e.rappel || ajouterJours(aujourdhui(), 1), "aria-label": "Rappeler le" });
    const bouton = (statut, texte, touche) => h("button", { class: "btn", type: "button", "data-issue": statut, onclick: () => enregistrer(statut) },
      h("i", { style: { background: "var(" + statutDe(statut).var + ")" } }), texte, touche ? h("kbd", null, touche) : null);
    const carteAppel = h("div", { class: "appel" },
      h("div", { style: { display: "grid", gap: "6px" } }, h("p", { class: "aide" }, [p.activite, p.ville, p.creation ? (p.aVenir ? "démarre en " : "créée en ") + moisTexte(p.creation) : ""].filter(Boolean).join(", ")),
        h("h2", null, nomAffiche(p)),
        p.dirigeant ? h("p", { class: "aide", style: { fontSize: "16px" } }, "Dirigeant : " + p.dirigeant + (p.qualite ? ", " + p.qualite.toLowerCase() : "")) : null,
        essais || e.statut === "rappeler" ? h("div", { class: "actions" }, e.statut ? pastilleStatut(e.statut) : null, essais ? h("span", { class: "aide" }, "Essai n° " + (essais + 1)) : null,
          e.statut === "rappeler" && e.rappel ? h("span", { class: "aide" }, "rappel prévu le " + dateTexte(e.rappel)) : null) : null),
      p.tel ? h("a", { class: "btn btn-plein tel", href: "tel:" + p.tel.replace(/\s/g, "") }, icone("telephone"), p.tel)
        : h("a", { class: "btn tel", href: "https://www.google.com/search?q=" + encodeURIComponent(p.nom + " " + (p.ville || "") + " téléphone"), target: "_blank", rel: "noopener" }, icone("recherche"), "Chercher le numéro"),
      h("div", { class: "actions" }, p.mail ? h("a", { class: "btn btn-petit", href: "mailto:" + p.mail }, icone("mail"), p.mail) : null, p.site ? h("a", { class: "btn btn-petit", href: p.site, target: "_blank", rel: "noopener" }, icone("site"), "Site") : null,
        p.siren ? h("a", { class: "btn btn-petit", href: "https://annuaire-entreprises.data.gouv.fr/entreprise/" + p.siren, target: "_blank", rel: "noopener" }, icone("fiche"), "Annuaire") : null),
      p.raisons.length ? h("p", { class: "aide" }, "Priorité " + p.niveau + " : " + p.raisons.join(", ") + ".") : null,
      note,
      h("div", { class: "issues" }, bouton("injoignable", "Pas joignable", "1"), h("div", { style: { display: "grid", gap: "6px" } }, bouton("rappeler", "À rappeler", "2"), rappel),
        bouton("rdv", "RDV pris", "3"), bouton("refus", "Pas intéressé", "4"), bouton("opposition", "Ne plus appeler", "5")),
      h("div", { class: "actions" }, h("button", { class: "btn", type: "button", disabled: i === 0 || null, onclick: () => suivant(-1) }, "Précédent"),
        h("button", { class: "btn", type: "button", onclick: () => suivant(1) }, "Passer sans noter")),
      h("p", { class: "aide" }, "Raccourcis : 1 à 5 pour l'issue, flèches pour passer. Le numéro lance l'appel si votre téléphonie (3CX, Teams, smartphone) ouvre les liens d'appel."));
    corps.appendChild(carteAppel);
    if (sens) anim.entree(carteAppel, { x: sens > 0 ? 24 : -24 });
  }
  zone.hidden = false;
  rendre(0);
  anim.entree(zone);
  document.addEventListener("keydown", clavier);
}
