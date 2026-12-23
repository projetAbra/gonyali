/* Les espaces (Aujourd'hui, Prospects, Phoning, Agenda, Pilotage), leur rail, la tête du panneau et les sous-vues ; puis
   l'espace Prospects : la sélection, ses filtres, sa liste, la fiche d'une entreprise, la zone et la recherche sur la carte. */

const ONGLETS = [["aujourdhui", "Aujourd'hui", "soleil"], ["prospects", "Prospects", "position"], ["phoning", "Phoning", "telephone"], ["agenda", "Agenda", "calendrier"], ["pilotage", "Pilotage", "graphique"]];
let ongletActuel = "aujourdhui";

function preparerOnglets() {
  ONGLETS.forEach(([id, nom, ic]) => {
    const b = $("#o-" + id);
    ajouter(b, [icone(ic), h("span", null, nom), h("span", { class: "badge-onglet", hidden: true })]);
    b.addEventListener("click", () => montrerOnglet(id));
  });
  $("#onglets").addEventListener("keydown", (e) => {
    const sens = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!sens) return;
    e.preventDefault();
    const i = ONGLETS.findIndex((o) => o[0] === ongletActuel), j = (i + sens + ONGLETS.length) % ONGLETS.length;
    montrerOnglet(ONGLETS[j][0]); $("#o-" + ONGLETS[j][0]).focus();
  });
  requestAnimationFrame(() => anim.pouce($("#pouce"), $("#o-" + ongletActuel), true));
  window.addEventListener("resize", plusTard(() => anim.pouce($("#pouce"), $("#o-" + ongletActuel), true), 120));
}
function montrerOnglet(id) {
  fermerSousVue(true);
  const avant = ongletActuel;
  ongletActuel = id;
  ONGLETS.forEach(([o]) => {
    const b = $("#o-" + o), v = $("#v-" + o), actif = o === id;
    b.setAttribute("aria-selected", String(actif)); b.tabIndex = actif ? 0 : -1;
    v.hidden = !actif;
  });
  $("#app").dataset.espace = id;
  anim.pouce($("#pouce"), $("#o-" + id));
  if (avant !== id) { anim.entree($("#v-" + id), { duree: .2 }); stock.ecrire("onglet", { id, jour: aujourdhui() }); }
  carte.attenuer(id === "agenda" || id === "aujourdhui");
  if (id !== "agenda" && id !== "aujourdhui") carte.dessinerJournee(null);
  rendreOnglet(true);
  // Le pilotage se lit en grand : sur téléphone, la feuille monte.
  feuille.monter(id === "pilotage" ? "haut" : "moitie");
}
function rendreOnglet(ouverture) {
  majTete();
  if (ongletActuel === "aujourdhui") rendreAujourdhui();
  else if (ongletActuel === "prospects") rendreProspects();
  else if (ongletActuel === "phoning") rendrePhoning();
  else if (ongletActuel === "pilotage") rendrePilotage();
  else rendreAgenda(ouverture);
}
// La tête du panneau : l'espace où l'on est, une ligne qui le situe, et le périmètre que tout ce qui suit respecte.
const SOUS_TITRES = {
  aujourdhui: () => majuscule(jourTexte(aujourdhui())),
  prospects: () => "",
  phoning: () => { const q = perimetreActuel(), auj = aujourdhui(), l = tousLesAppels((a) => !a.importe && a.le && isoLocal(new Date(a.le)) === auj && appelDuPerimetre(a, q)); return pluriel(l.length, "appel") + " aujourd'hui, " + pluriel(l.filter((a) => a.issue === "rdv").length, "rendez-vous", "rendez-vous") + (partageActif() && !q.tout && q.cle !== "moi" ? " dans ce périmètre" : ""); },
  agenda: () => { const l = etat.rdvs.filter((r) => r.type === "rdv" && r.statut === "prevu" && r.date >= aujourdhui() && rdvDuPerimetre(r, perimetreActuel())); return l.length ? pluriel(l.length, "rendez-vous à venir", "rendez-vous à venir") : "Aucun rendez-vous à venir"; },
  pilotage: () => (partageActif() ? (estGerant() ? "À jour en direct" : "Vos chiffres, à jour en direct") : "L'activité de cet appareil")
};
function majTete() {
  const o = ONGLETS.find((x) => x[0] === ongletActuel), sous = SOUS_TITRES[ongletActuel]();
  $("#titre-espace").textContent = fr(o[1]);
  $("#sous-titre-espace").textContent = fr(sous);
  $("#sous-titre-espace").hidden = !sous;
  // Le choix du périmètre ne se redessine que s'il change : un menu ouvert reste ouvert quand l'équipe envoie ses actions.
  const z = $("#tete-perimetre"), l = perimetresPossibles(), sig = l.length < 2 ? "" : perimetreActuel().cle + "|" + l.map((p) => p.cle + p.nom).join(",");
  if (z.dataset.sig !== sig) { z.dataset.sig = sig; vider(z); if (sig) z.appendChild(selecteurPerimetre()); z.hidden = !sig; }
  majBadges();
}
// Les pastilles du rail : ce qui m'attend au téléphone et à l'agenda.
const majBadges = plusTard(() => {
  if (!appPrete || $("#app").hidden) return;
  const taches = mesTaches(perimetreActuel()), n = (cles) => taches.filter((t) => cles.includes(t.cle) && t.urgent).reduce((s, t) => s + t.n, 0);
  const poser = (id, v, texte) => { const b = $("#o-" + id + " .badge-onglet"); if (!b) return; b.hidden = !v; b.textContent = v > 99 ? "99+" : String(v); b.setAttribute("aria-label", v ? fr(texte) : ""); };
  const r = n(["rappels"]), a = n(["confirmer", "noter", "relancer"]);
  poser("phoning", r, pluriel(r, "rappel") + " à passer");
  poser("agenda", a, pluriel(a, "action") + " en attente");
}, 350);

/* ---------- Les sous-vues : une fiche, un détail, un réglage, par-dessus l'espace en cours ---------- */
let sousVueActuelle = null;
function ouvrirSousVue(construire, cle) {
  const el = $("#sous-vue"), deja = !el.hidden;
  sousVueActuelle = { construire, cle };
  $("#panneau").classList.add("detail");
  dessinerSousVue(false);
  el.hidden = false;
  $(".vues").classList.add("sous-ouverte");
  if (!deja) anim.entree(el, { x: 18 });
  feuille.monter("moitie");
}
function dessinerSousVue(garderDefilement) {
  const el = $("#sous-vue"), s = sousVueActuelle;
  if (!s) return;
  const haut = el.scrollTop, a = document.activeElement, cle = a && el.contains(a) && a.dataset ? a.dataset.k : null;
  vider(el);
  el.appendChild(h("button", { class: "btn btn-texte btn-petit retour", type: "button", onclick: () => fermerSousVue() }, icone("fleche"), "Retour"));
  s.construire(el);
  el.scrollTop = garderDefilement ? haut : 0;
  if (cle) { const x = $$("[data-k]", el).find((y) => y.dataset.k === cle); if (x) x.focus({ preventScroll: true }); }
}
function rafraichirSousVue() {
  const el = $("#sous-vue");
  if (!sousVueActuelle || el.hidden) return;
  const a = document.activeElement;
  if (a && el.contains(a) && a.matches("input:not([type=checkbox]):not([type=radio]), textarea, select")) return;
  dessinerSousVue(true);
}
function fermerSousVue(instantane) {
  const el = $("#sous-vue");
  if (el.hidden) return;
  // Quitter « Autour de moi » arrête le suivi de la position.
  if (sousVueActuelle && sousVueActuelle.cle === "terrain") { arreterSuivi(); carte.montrerPosition(null); }
  sousVueActuelle = null;
  $("#panneau").classList.remove("detail");
  $(".vues").classList.remove("sous-ouverte");
  if (instantane) { el.hidden = true; vider(el); return; }
  anim.sortie(el, { x: 14 }).then(() => { if (!sousVueActuelle) { el.hidden = true; vider(el); } });
  rendreOnglet(false);
}

/* ---------- Petits éléments communs ---------- */
// Une puce : la pastille de couleur avant le texte, le compte après.
function puce(texte, actif, onclick, extra) {
  const avant = [], apres = [];
  [extra].flat().filter(Boolean).forEach((e) => (e.classList && e.classList.contains("compte") ? apres : avant).push(e));
  return h("button", { class: "puce", type: "button", "aria-pressed": String(!!actif), "data-k": "p:" + texte, onclick }, avant, texte, apres);
}
function compte(n) { return h("span", { class: "compte" }, fmt.format(n)); }
function pastilleStatut(code) { const s = statutDe(code); return h("span", { class: "pastille" }, h("i", { style: { background: "var(" + s.var + ")" } }), s.nom); }
function compter(cle) {
  const n = {};
  for (const p of etat.prospects) { const k = p[cle] || ""; n[k] = (n[k] || 0) + 1; }
  return n;
}
function basculer(liste, valeur) { const i = liste.indexOf(valeur); if (i >= 0) liste.splice(i, 1); else liste.push(valeur); }
/* ---------- L'espace Prospects ---------- */
const prospectsUi = { pret: false, rouleau: null, legende: null, indic: null, champ: null, filtres: null, reste: null };
let listeMax = 50;
function rendreProspects() {
  const v = $("#v-prospects"), f = etat.filtres, u = prospectsUi;
  if (v.hidden) return;
  if (!u.pret) {
    vider(v);
    u.rouleau = h("span", { class: "rouleau" });
    u.legende = h("p", { class: "aide" });
    u.indic = h("div", { class: "indic" });
    u.champ = h("input", { class: "saisie", type: "search", placeholder: "Nom, activité, ville, dirigeant, SIREN", "aria-label": "Chercher dans les prospects" });
    u.champ.addEventListener("input", plusTard(() => { etat.filtres.texte = u.champ.value; listeMax = 50; recalculer(); }, 180));
    u.filtres = h("button", { class: "btn", type: "button", "data-k": "filtres", onclick: ouvrirFiltres });
    u.reste = h("div", { style: { display: "grid", gap: "14px" } });
    ajouter(v, [h("div", { class: "entete-prospects" }, h("div", { class: "entete-compte" }, h("div", { class: "grand-chiffre" }, u.rouleau), u.legende), u.indic), h("div", { class: "recherche-collee" }, u.champ, u.filtres), u.reste]);
    u.pret = true;
  }
  if (document.activeElement !== u.champ && u.champ.value !== f.texte) u.champ.value = f.texte;
  const sel = etat.selection, total = totalDuPerimetre();
  anim.compteur(u.rouleau, sel.length);
  u.legende.textContent = fr((sel.length > 1 ? "prospects" : "prospect") + (sel.length !== total ? " sur " + fmt.format(total) : " dans la sélection"));
  const nonPlaces = sel.filter((p) => p.lat === null).length;
  vider(u.indic);
  ajouter(u.indic, [h("span", null, h("b", null, fmt.format(sel.filter((p) => p.tel).length)), " avec téléphone"),
    h("span", null, h("b", null, fmt.format(sel.filter((p) => p.niveau === "haute").length)), " en priorité haute"),
    nonPlaces ? h("span", null, h("b", null, fmt.format(nonPlaces)), " pas encore sur la carte") : null]);
  const n = nbFiltresActifs();
  vider(u.filtres).append(icone("filtre"), ...(n ? [document.createTextNode(String(n))] : []));
  u.filtres.setAttribute("aria-label", n ? "Filtres (" + n + ")" : "Tous les filtres");
  u.filtres.setAttribute("aria-pressed", String(n > 0));
  const r = u.reste, actif = document.activeElement, cleFocus = actif && r.contains(actif) && actif.dataset ? actif.dataset.k : null;
  const defile = $(".defile", r), aGauche = defile ? defile.scrollLeft : 0;
  vider(r);
  if (cleFocus) requestAnimationFrame(() => { const x = $$("[data-k]", r).find((y) => y.dataset.k === cleFocus); if (x) x.focus({ preventScroll: true }); });
  // Les choix rapides, sur une rangée qui défile : les filtres courants, les vues enregistrées, les créations récentes.
  const changer = (fn) => () => { fn(); listeMax = 50; recalculer(); };
  const proches = tranchesDuFichier().filter((x) => (rangTemps(x) ?? 999) < 30);
  const prochesActif = proches.length && f.tranches.length === proches.length && proches.every((x) => f.tranches.includes(x));
  const dus = etat.prospects.filter((p) => { const e = etatDe(p); return e.statut === "rappeler" && e.rappel && e.rappel <= aujourdhui(); }).length;
  const jamais = f.statuts.length === 1 && f.statuts[0] === "", ix = creations.index;
  const rangee = h("div", { class: "puces defile", role: "group", "aria-label": "Filtres rapides et vues" },
    puce("Priorité haute", f.niveau === "haute", changer(() => { f.niveau = f.niveau === "haute" ? "" : "haute"; })),
    puce("Avec téléphone", f.coord === "tel", changer(() => { f.coord = f.coord === "tel" ? "" : "tel"; })),
    puce("Jamais appelés", jamais, changer(() => { f.statuts = jamais ? [] : [""]; })),
    dus || f.rappels ? puce("Rappels dus", f.rappels, () => { const oui = !f.rappels; etat.filtres = oui ? Object.assign(filtresVides(), { rappels: true }) : filtresVides(); if (oui) { etat.zone = null; carte.dessinerZone(); } listeMax = 50; recalculer(); }, compte(dus)) : null,
    puce("Moins de 6 mois", f.age === 6, changer(() => { f.age = f.age === 6 ? null : 6; })),
    proches.length ? puce("Moins de 30 min de route", prochesActif, changer(() => { f.tranches = prochesActif ? [] : proches.slice(); })) : null,
    partageActif() && etat.prospects.some((p) => responsableDe(p) === monId()) ? puce("Attribués à moi", f.responsable === "moi", changer(() => { f.responsable = f.responsable === "moi" ? "" : "moi"; })) : null,
    h("button", { class: "puce", type: "button", "data-k": "entree-creations", title: ix && ix.nouvelles ? pluriel(ix.nouvelles, "nouvelle création", "nouvelles créations") + " depuis le " + dateTexte(ix.depuis) : null,
      onclick: async () => { if (!creations.actif) await creations.activer(true); ouvrirCreations(); } }, h("span", { class: "etincelle-legende", "aria-hidden": "true" }, icone("etincelle")), "Créations récentes"),
    pucesVues(n > 0 || !!etat.zone));
  r.appendChild(rangee);
  rangee.scrollLeft = aGauche;
  // Ce qui restreint la liste en plus des filtres : une campagne, une zone tracée, le périmètre d'une équipe.
  if (f.campagne) {
    const c = campagneDe(f.campagne);
    r.appendChild(h("div", { class: "zone-pill" }, icone("telephone"), h("p", null, "Seulement la campagne « " + (c ? c.nom : "supprimée") + " »."),
      h("button", { class: "btn btn-petit", type: "button", onclick: () => { f.campagne = ""; recalculer(); } }, "Retirer")));
  }
  if (etat.zone) r.appendChild(h("div", { class: "zone-pill" }, icone("cible"), h("p", null, texteZone()), h("button", { class: "btn btn-petit", type: "button", onclick: () => carte.effacerZone() }, "Effacer")));
  const perim = blocPerimetre();
  if (perim) r.appendChild(perim);
  // Ce qu'on fait de la sélection.
  const avecTel = sel.filter((p) => p.tel).length;
  const outil = (texte, ic, fn, inactif, classe) => h("button", { class: "btn btn-outil" + (classe ? " " + classe : ""), type: "button", disabled: inactif || null, "aria-label": texte, title: texte, onclick: fn }, icone(ic));
  r.appendChild(h("div", { class: "actions actions-selection" },
    estGerant() ? h("button", { class: "btn btn-plein", type: "button", disabled: !avecTel || null, onclick: () => nouvelleCampagne() }, icone("telephone"), "Lancer une campagne")
      : h("button", { class: "btn btn-plein", type: "button", disabled: !avecTel || null, onclick: () => appelerSelection() }, icone("telephone"), "Appeler la sélection"),
    outil("Tableau", "liste", () => ouvrirTableau(), !sel.length, "seulement-large"),
    outil("Secteurs", "groupe", () => ouvrirSecteurs(), sel.length < 2),
    outil("Exporter", "exporter", () => exporterSelection(), !sel.length)));
  // La liste.
  if (!sel.length) {
    r.appendChild(h("p", { class: "aide" }, total ? "Aucun prospect ne passe les filtres. Élargissez la zone ou retirez un filtre." : "Importez un export Excel de prospects, ou ajoutez des créations récentes depuis la carte."));
    return;
  }
  const tri = h("select", { class: "select-tri", "aria-label": "Trier la liste",
    onchange: (e) => { etat.tri = e.target.value; trier(etat.selection); listeMax = 50; rendreProspects(); enregistrerTout(); } },
    TRIS.filter(([k]) => k !== "distance" || (etat.zone && etat.zone.centre)).map(([k, t]) => h("option", { value: k, selected: etat.tri === k ? "selected" : null }, t)));
  const groupe = h("div", { class: "groupe-liste liste-prospects" }, sel.slice(0, listeMax).map(rangDe));
  r.appendChild(h("div", { class: "bloc" }, h("label", { class: "tri" }, h("span", null, "Trier par"), tri), groupe));
  if (sel.length > listeMax) {
    // La suite arrive toute seule en défilant ; le bouton reste pour le clavier.
    const plus = h("button", { class: "btn", type: "button", onclick: () => { listeMax += 200; rendreProspects(); } }, "Afficher " + fmt.format(Math.min(200, sel.length - listeMax)) + " de plus");
    r.appendChild(plus);
    if ("IntersectionObserver" in window) {
      const obs = new IntersectionObserver((e) => {
        if (!e[0].isIntersecting || prospectsUi.listeVue !== groupe) return;
        const de = listeMax;
        listeMax = Math.min(sel.length, listeMax + 200);
        sel.slice(de, listeMax).forEach((p) => groupe.appendChild(rangDe(p)));
        if (listeMax >= sel.length) { obs.disconnect(); plus.remove(); }
        else plus.textContent = fr("Afficher " + fmt.format(Math.min(200, sel.length - listeMax)) + " de plus");
      }, { root: $("#v-prospects"), rootMargin: "800px" });
      obs.observe(plus);
    }
  }
  prospectsUi.listeVue = groupe;
}
function rangDe(p) {
  const e = etatDe(p), d = distanceCentre(p);
  const sous = [p.activite || (p.naf ? "NAF " + p.naf : ""), [p.ville, d !== null ? "(" + (d < 1 ? "moins d'1" : fmt1.format(d)) + " km)" : p.tempsRoute ? "(" + p.tempsRoute + ")" : ""].filter(Boolean).join(" "),
    p.creation ? (p.aVenir ? "démarre en " : "créée en ") + moisTexte(p.creation) : ""].filter(Boolean).join(", ");
  return h("div", { class: "rang", role: "button", tabindex: 0, "data-id": p.id, onclick: () => { ouvrirFiche(p); carte.allerA(p); },
    onkeydown: (ev) => { if (ev.key === "Enter") { ouvrirFiche(p); carte.allerA(p); } } },
    notePriorite(p, 36, carte.couleurDe(p)),
    h("div", null, h("strong", null, nomAffiche(p)), h("span", { class: "sous" }, sous),
      p.tel ? h("div", { class: "liens" }, h("a", { href: "tel:" + p.tel.replace(/\s/g, ""), onclick: (ev) => ev.stopPropagation() }, icone("telephone"), p.tel)) : null),
    h("div", { class: "droite" }, verrouDe(p.id) ? h("span", { class: "pastille en-appel", title: verrouDe(p.id).nom + " l'appelle en ce moment" }, icone("verrou"), verrouDe(p.id).nom) : e.statut ? pastilleStatut(e.statut) : null,
      e.responsable && partageActif() ? h("span", { class: "avatar avatar-mini", title: "Attribué à " + nomResponsable(e.responsable) }, initiale(nomResponsable(e.responsable))) : null));
}
function texteZone() {
  const z = etat.zone;
  if (!z) return "Toute la carte. Tracez une zone : un rayon, un temps de route ou un lasso.";
  if (z.type === "rayon") return "À moins de " + z.km + " km" + (z.lieu ? " de " + z.lieu : " du point choisi") + ".";
  if (z.type === "temps") return z.attente ? "Calcul des " + z.minutes + " minutes de route…" : "À moins de " + dureeTexte(z.minutes) + " de route en voiture" + (z.lieu ? " de " + z.lieu : "") + ".";
  return z.hexagone ? "Dans l'hexagone choisi sur la carte." : "Dans la zone tracée au lasso.";
}

/* ---------- Tous les filtres ---------- */
const plisOuverts = new Set();
let filtreCommunesTexte = "";
function ouvrirFiltres() { ouvrirSousVue(construireFiltres, "filtres"); }
function construireFiltres(el) {
  const f = etat.filtres;
  const changer = () => { listeMax = 50; recalculer(); };
  const ligneCase = (texte, coche, fn, nb, avant) => h("label", { class: "ligne" }, h("input", { type: "checkbox", checked: coche, onchange: fn, "data-k": "c:" + texte }), avant || null, h("span", null, texte), nb !== undefined ? h("span", { class: "fin" }, fmt.format(nb)) : null);
  const section = (titre, contenu) => h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, titre), contenu);
  ajouter(el, [h("div", { class: "entete-vue" }, h("h2", null, "Filtres"), h("p", { class: "aide" }, pluriel(etat.selection.length, "prospect retenu", "prospects retenus") + " sur " + fmt.format(totalDuPerimetre()) + "."))]);
  el.appendChild(section("Créées depuis moins de", h("div", { class: "puces" }, AGES.map(([m, t]) => puce(t, f.age === m, () => { f.age = f.age === m ? null : m; changer(); })))));
  el.appendChild(section("Priorité", h("div", { class: "puces" },
    puce("Haute", f.niveau === "haute", () => { f.niveau = f.niveau === "haute" ? "" : "haute"; changer(); }),
    puce("Moyenne et haute", f.niveau === "moyenne", () => { f.niveau = f.niveau === "moyenne" ? "" : "moyenne"; changer(); }))));
  el.appendChild(section("Coordonnées", h("div", { class: "puces" },
    [["tel", "Avec téléphone"], ["contact", "Avec un contact"], ["sanstel", "Sans téléphone"]].map(([k, t]) => puce(t, f.coord === k, () => { f.coord = f.coord === k ? "" : k; changer(); })))));
  const parStatut = {};
  etat.prospects.forEach((p) => { const st = etatDe(p).statut || ""; parStatut[st] = (parStatut[st] || 0) + 1; });
  el.appendChild(section("Statut", h("div", { class: "groupe-liste" },
    STATUTS.filter((st) => parStatut[st.code] || st.code === "").map((st) => ligneCase(st.nom, f.statuts.includes(st.code), () => { basculer(f.statuts, st.code); changer(); }, parStatut[st.code] || 0,
      h("i", { class: "pastille-couleur", style: { width: "10px", height: "10px", borderRadius: "50%", background: "var(" + st.var + ")", flex: "none" } }))),
    ligneCase("Masquer « Ne plus appeler », les clients" + (etat.exclusions ? " et la liste d'exclusion" : ""), f.masquer, (e) => { f.masquer = e.target.checked; changer(); }))));
  if (etat.campagnes.length) el.appendChild(section("Campagne", h("div", { class: "puces" },
    etat.campagnes.map((c) => puce(c.nom, f.campagne === c.id, () => { f.campagne = f.campagne === c.id ? "" : c.id; changer(); }, compte(c.ids.length))))));
  const parSection = compter("section");
  const sections = Object.keys(parSection).filter(Boolean).sort((a, b) => parSection[b] - parSection[a]);
  if (sections.length) el.appendChild(plie("Secteurs d'activité", f.sections.length ? fmt.format(f.sections.length) + " choisis" : "", h("div", { class: "groupe-liste" },
    sections.map((x) => ligneCase(SECTIONS[x] || x, f.sections.includes(x), () => { basculer(f.sections, x); changer(); }, parSection[x])))));
  const tranches = tranchesDuFichier();
  if (tranches.length) {
    const parTranche = compter("tempsRoute");
    el.appendChild(section("Temps de route (donné par le fichier)", h("div", { class: "puces" },
      tranches.map((x) => puce(x, f.tranches.includes(x), () => { basculer(f.tranches, x); changer(); }, compte(parTranche[x] || 0))))));
  }
  const parEff = compter("effectifG");
  el.appendChild(section("Effectif", h("div", { class: "puces" },
    EFFECTIFS.filter(([k]) => parEff[k]).map(([k, t]) => puce(t, f.effectifs.includes(k), () => { basculer(f.effectifs, k); changer(); }, compte(parEff[k]))))));
  const parDep = compter("dep");
  const deps = Object.keys(parDep).filter(Boolean).sort();
  if (deps.length > 1) el.appendChild(section("Départements", h("div", { class: "puces" },
    deps.map((d) => puce(d, f.departements.includes(d), () => { basculer(f.departements, d); changer(); }, compte(parDep[d]))))));
  const communes = {};
  etat.prospects.forEach((p) => { const k = p.cleCommune; if (!communes[k]) communes[k] = { nom: p.ville || p.cp || "Sans commune", cp: p.cp, n: 0 }; communes[k].n++; });
  const cles = Object.keys(communes).sort((a, b) => communes[b].n - communes[a].n);
  const filtreCommunes = h("input", { class: "saisie", type: "search", placeholder: "Filtrer les communes", "aria-label": "Filtrer les communes", value: filtreCommunesTexte });
  const listeCommunes = h("div", { class: "groupe-liste" });
  const remplir = () => {
    vider(listeCommunes);
    const q = normaliser(filtreCommunes.value);
    cles.filter((k) => !q || normaliser(communes[k].nom + " " + communes[k].cp).includes(q)).slice(0, 200).forEach((k) => listeCommunes.appendChild(
      ligneCase(communes[k].nom + (communes[k].cp ? " (" + communes[k].cp + ")" : ""), f.communes.includes(k), () => { basculer(f.communes, k); changer(); }, communes[k].n)));
  };
  filtreCommunes.addEventListener("input", () => { filtreCommunesTexte = filtreCommunes.value; remplir(); });
  remplir();
  el.appendChild(plie("Communes", f.communes.length ? fmt.format(f.communes.length) + " choisies" : fmt.format(cles.length), [filtreCommunes, listeCommunes]));
  if (etat.prioritaires) {
    const n = etat.prospects.filter((p) => p.prioritaire).length;
    el.appendChild(section("Communes prioritaires", h("div", { class: "groupe-liste" },
      ligneCase("Seulement les " + pluriel(n, "prospect", "prospects") + " de ces " + fmt.format(etat.prioritaires.codes.length) + " communes", f.prioritaires, (e) => { f.prioritaires = e.target.checked; changer(); }))));
  }
  const groupes = nomsDeGroupes().filter((g) => Object.values(etat.etats).some((e) => e.groupe === g));
  if (groupes.length) el.appendChild(section("Secteur attribué", h("div", { class: "puces" },
    groupes.map((g) => puce(g, f.groupe === g, () => { f.groupe = f.groupe === g ? "" : g; changer(); }, h("i", { style: { background: carte.couleurGroupe(g) } }))))));
  el.appendChild(h("div", { class: "actions" },
    h("button", { class: "btn btn-plein", type: "button", onclick: () => fermerSousVue() }, "Voir les " + pluriel(etat.selection.length, "prospect")),
    h("button", { class: "btn", type: "button", onclick: () => { etat.filtres = filtresVides(); changer(); } }, "Tout réinitialiser")));
}
function plie(titre, resume, contenu) {
  const d = h("details", { class: "bloc", open: plisOuverts.has(titre) ? "" : null },
    h("summary", { class: "titre-section", style: { cursor: "pointer", listStyle: "revert" } }, titre, resume ? h("span", { style: { fontWeight: 500 } }, ", " + resume) : null),
    h("div", { style: { display: "grid", gap: "8px", marginTop: "8px" } }, contenu));
  d.addEventListener("toggle", () => { if (d.open) plisOuverts.add(titre); else plisOuverts.delete(titre); });
  return d;
}

/* ---------- La fiche d'une entreprise ---------- */
function ouvrirFiche(p) { ouvrirSousVue((el) => construireFiche(el, p), "fiche:" + p.id); }
function campagneDuProspect(p) { return etat.campagnes.find((c) => ensembleCampagne(c).has(p.id)) || null; }
function construireFiche(el, p) {
  const e = etatDe(p);
  const lien = (href, ic, texte, externe) => h("a", { class: "btn btn-petit", href, target: externe ? "_blank" : null, rel: externe ? "noopener" : null }, icone(ic), texte);
  const notes = h("textarea", { class: "saisie", placeholder: "Ce qu'il faut retenir de l'appel ou de la visite", "aria-label": "Note" });
  notes.value = e.note || "";
  notes.addEventListener("input", plusTard(() => changerEtat(p, { note: notes.value.trim() }), 500));
  const rappel = h("input", { class: "saisie", type: "date", value: e.rappel || "", "aria-label": "Date du rappel" });
  rappel.addEventListener("change", () => changerEtat(p, { rappel: rappel.value }));
  const rappelHeure = h("input", { class: "saisie", type: "time", step: 300, value: e.rappelHeure || "", "aria-label": "Heure du rappel" });
  rappelHeure.addEventListener("change", () => { changerEtat(p, { rappelHeure: rappelHeure.value }); if (rappelHeure.value) demanderNotifications(); });
  const pris = verrouDe(p.id);
  const c = campagneDuProspect(p);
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
  const precision = { fichier: "Position de l'établissement, donnée par le fichier", adresse: "Placée à son adresse (IGN)", commune: "Placée au centre de sa commune (IGN)", "": "Pas encore placée sur la carte" }[p.geo || ""];
  const d = distanceCentre(p);
  const rdvs = rdvsDuProspect(p);
  const appels = (e.appels || []).slice(-8).reverse();
  ajouter(el, [
    h("div", { class: "entete-vue fiche" }, h("div", { class: "fiche-tete" }, h("div", null, h("h2", null, nomAffiche(p)),
      p.enseigne && normaliser(p.enseigne) !== normaliser(p.nom) ? h("p", { class: "aide" }, nomLisible(p.nom)) : null,
      h("p", { class: "aide" }, [p.activite, p.ville].filter(Boolean).join(", "))), notePriorite(p, 54)),
      e.statut ? h("div", { class: "actions" }, pastilleStatut(e.statut)) : null),
    pris ? h("div", { class: "alerte rouge" }, icone("verrou"), h("p", null, pris.nom + " appelle cette entreprise en ce moment.")) : null,
    blocCoordonnees(p, { mail: true }),
    blocConseil(p),
    h("div", { class: "liens-fiche" },
      h("button", { class: "btn btn-petit", type: "button", onclick: () => ouvrirPriseRdv(p, { campagne: c ? c.id : "", par: c ? (c.attribution[p.id] || "") : "" }) }, icone("calendrier"), "Prendre un RDV"),
      p.site ? lien(/^https?:/i.test(p.site) ? p.site : "https://" + p.site, "site", "Site", true) : null,
      p.lat !== null ? h("button", { class: "btn btn-petit", type: "button", onclick: () => carte.allerA(p, 16) }, icone("carte"), "Sur la carte") : null),
    h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Statut"), statuts,
      e.statut === "rappeler" ? h("div", { class: "champ" }, h("span", null, "À rappeler le"), h("div", { class: "rappel-quand" }, rappel, rappelHeure)) : null),
    blocAttribution(p),
    h("label", { class: "champ" }, h("span", null, "Note"), notes),
    blocReponses(e),
    rdvs.length ? h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Rendez-vous"), h("div", { class: "groupe-liste" }, rdvs.map((r) => {
      const com = commercialDe(r.commercial);
      return h("button", { class: "ligne", type: "button", onclick: () => ouvrirRdvFiche(r) }, icone("calendrier"),
        h("span", null, majuscule(jourTexte(r.date)) + ", " + heureTexte(minutesDe(r.heure)) + (com ? ", avec " + com.nom : "")), h("span", { class: "fin" }, r.statut === "fait" ? "Fait" : "", icone("chevron")));
    }))) : null,
    appels.length ? h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Derniers appels"), h("div", { class: "groupe-liste" }, appels.map((a) => {
      const k = campagneDe(a.campagne), dt = new Date(a.le);
      return h("div", { class: "ligne" }, h("i", { style: { width: "9px", height: "9px", borderRadius: "50%", flex: "none", background: "var(" + statutDe(a.issue).var + ")" } }),
        h("span", { class: "personne-texte" }, h("span", null, statutDe(a.issue).nom), h("small", null, majuscule(jourTexte(isoLocal(dt))) + " à " + heureTexte(dt.getHours() * 60 + dt.getMinutes())
          + (a.par ? ", par " + a.par : "") + (k ? ", campagne " + k.nom : ""))));
    }))) : null,
    blocAnnuaire(p),
    h("dl", { class: "infos" },
      p.dirigeant ? [h("dt", null, "Dirigeant"), h("dd", null, p.dirigeant + (p.qualite ? ", " + p.qualite.toLowerCase() : ""))] : null,
      p.creation ? [h("dt", null, p.aVenir ? "Démarre le" : "Créée le"), h("dd", null, dateTexte(p.creation) + (p.aVenir ? " (date de début d'activité déclarée, à venir)" : p.mois !== null ? " (" + (p.mois < 1 ? "ce mois-ci" : p.mois < 24 ? "il y a " + pluriel(p.mois, "mois", "mois") : "il y a " + Math.floor(p.mois / 12) + " ans") + ")" : ""))] : null,
      p.tempsRoute ? [h("dt", null, "Temps de route"), h("dd", null, p.tempsRoute + ", depuis le centre de la recherche du fichier")] : null,
      p.naf ? [h("dt", null, "Activité"), h("dd", null, (p.activite ? p.activite + ", " : "") + "NAF " + p.naf)] : null,
      p.effectif ? [h("dt", null, "Effectif"), h("dd", null, p.effectif)] : null,
      p.adresse || p.ville ? [h("dt", null, "Adresse"), h("dd", null, adresseDe(p))] : null,
      d !== null ? [h("dt", null, "Distance"), h("dd", null, fmt1.format(d) + " km du centre de la zone, à vol d'oiseau")] : null,
      p.siren ? [h("dt", null, "SIREN"), h("dd", { class: "chiffres" }, p.siren + (p.siret ? ", SIRET " + p.siret : ""))] : null,
      p.signes ? [h("dt", null, "Signes repérés"), h("dd", null, p.signes)] : null,
      p.source ? [h("dt", null, "Coordonnées"), h("dd", null, p.source)] : null,
      c ? [h("dt", null, "Campagne"), h("dd", null, c.nom + (c.attribution[p.id] ? ", liste de " + c.attribution[p.id] : ""))] : null,
      e.groupe ? [h("dt", null, "Secteur"), h("dd", null, e.groupe)] : null,
      [h("dt", null, "Position"), h("dd", null, precision)],
      [h("dt", null, "Fichier"), h("dd", null, p.origines.join(", "))]),
    raisonsDe(p).length ? h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Priorité " + p.niveau + ", " + p.score + " sur 100"),
      h("ul", { class: "raisons" }, raisonsDe(p).map((r) => h("li", null, r.texte + (r.preuve ? " (" + r.preuve + ")" : "") + "."))),
      h("p", { class: "aide" }, analyse().confiance ? "La note part de règles simples (ancienneté, enseigne, salariés, téléphone), corrigées par les " + pluriel(analyse().base.n, "appel") + " de l'équipe." : "La note suit des règles simples. Elle se corrigera avec les résultats dès que l'équipe aura assez d'appels.")) : null
  ]);
}

/* ---------- Le réglage de la zone, sous la barre de la carte ---------- */
function reglageZone() {
  const r = $("#reglage-zone"), z = etat.zone, outil = carte.outil;
  if (!r) return;
  vider(r);
  const annuler = (fn) => h("div", { class: "actions" }, h("button", { class: "btn btn-petit", type: "button", onclick: fn || (() => carte.choisirOutil("")) }, "Annuler"));
  if (outil === "point") {
    ajouter(r, [h("p", null, "Touchez la carte à l'endroit voulu."), annuler(() => { carte.surClic = null; carte.choisirOutil(""); })]);
  } else if (outil === "rayon" || outil === "temps") {
    ajouter(r, [h("p", null, "Touchez la carte pour placer le centre" + (outil === "temps" ? " : la zone suivra les routes." : ".")), annuler()]);
  } else if (outil === "lasso") {
    ajouter(r, [h("p", null, "Entourez la zone d'un seul trait, puis relâchez."), annuler()]);
  } else if (z && z.type === "rayon") {
    const sortie = h("b", { class: "chiffres" }, z.km + " km");
    const c = h("input", { class: "curseur", type: "range", min: 1, max: 100, step: 1, value: z.km, "aria-label": "Rayon en kilomètres" });
    c.addEventListener("input", () => { z.km = Number(c.value); sortie.textContent = z.km + " km"; carte.dessinerZone(); recalculer("zone"); });
    ajouter(r, [h("div", { class: "ligne-reglage" }, h("span", null, "Rayon" + (z.lieu ? " autour de " + z.lieu : "")), sortie), c,
      h("div", { class: "actions" }, h("button", { class: "btn btn-petit", type: "button", onclick: () => carte.zoneTemps(z.centre, 20, z.lieu) }, icone("temps"), "En temps de route"),
        h("button", { class: "btn btn-petit", type: "button", onclick: () => carte.effacerZone() }, "Effacer la zone"))]);
  } else if (z && z.type === "temps") {
    ajouter(r, [h("div", { class: "ligne-reglage" }, h("span", null, "Temps de route en voiture" + (z.lieu ? " depuis " + z.lieu : "")), z.attente ? h("span", { class: "aide" }, "Calcul…") : null),
      h("div", { class: "puces" }, [10, 15, 20, 30, 45, 60, 90, 120].map((m) => puce(dureeTexte(m), z.minutes === m, () => carte.zoneTemps(z.centre, m, z.lieu)))),
      h("div", { class: "actions" }, h("button", { class: "btn btn-petit", type: "button", onclick: () => carte.effacerZone() }, "Effacer la zone"))]);
  } else if (z && z.type === "lasso") {
    ajouter(r, [h("div", { class: "ligne-reglage" }, h("span", null, z.hexagone ? "Hexagone choisi" : "Zone tracée au lasso"), h("button", { class: "btn btn-petit", type: "button", onclick: () => carte.effacerZone() }, "Effacer"))]);
  } else if (carte.lieu) {
    const l = carte.lieu;
    ajouter(r, [h("div", { class: "ligne-reglage" }, h("b", null, l.titre || l.label), h("button", { class: "btn btn-rond btn-texte", type: "button", "aria-label": "Fermer", onclick: () => { carte.lieu = null; if (carte.lieuCouche) carte.lieuCouche.remove(); reglageZone(); } }, icone("croix"))),
      h("div", { class: "actions" },
        h("button", { class: "btn btn-petit", type: "button", onclick: () => carte.zoneRayon([l.lat, l.lon], 10, l.ville || l.label) }, icone("rayon"), "10 km autour"),
        h("button", { class: "btn btn-petit", type: "button", onclick: () => carte.zoneTemps([l.lat, l.lon], 20, l.ville || l.label) }, icone("temps"), "20 min de route"))]);
  }
  r.hidden = !r.firstChild;
  if (!r.hidden && !r._vu) anim.entree(r, { y: -6 });
  r._vu = !r.hidden;
}

/* ---------- La recherche sur la carte : des prospects et des lieux ---------- */
// Les lieux de l'équipe, sans doublon : les agences, et le domicile de chaque commercial.
function lieuxEquipe() {
  const l = [];
  etat.equipe.commerciaux.forEach((c) => LIEUX.forEach(([k]) => {
    const x = lieuDe(c, k);
    if (!x) return;
    const deja = l.find((y) => km(y.lat, y.lon, x.lat, x.lon) < .05);
    if (deja) { if (k === "agence" && deja.cle === "agence" && !deja.noms.includes(c.nom)) deja.noms.push(c.nom); return; }
    l.push({ cle: k, noms: [c.nom], label: x.label, lat: x.lat, lon: x.lon, type: "equipe" });
  }));
  return l.map((x) => Object.assign(x, {
    titre: x.cle === "agence" ? "Agence de " + enListe(x.noms) : "Domicile de " + x.noms[0],
    // Le nom du lieu tel qu'il suit « de » : « à moins de 10 km de l'agence de Camille », « de chez Hugo ».
    ville: x.cle === "agence" ? "l'agence de " + enListe(x.noms) : "chez " + x.noms[0]
  }));
}
function preparerRechercheLieu() {
  const champ = $("#i-lieu"), liste = $("#l-lieu"), form = $("#f-lieu");
  let demande = 0;
  const fermer = () => { liste.hidden = true; vider(liste); };
  const choisirLieu = (l) => { fermer(); champ.value = l.titre || l.label; carte.lieu = l; carte.epingler(l); reglageZone(); };
  const montrerEquipe = (q) => {
    const l = lieuxEquipe().filter((x) => !q || normaliser(x.titre + " " + x.label).includes(q));
    if (!l.length) return;
    liste.appendChild(h("li", { class: "titre-section", role: "presentation" }, "Lieux de l'équipe"));
    l.forEach((x) => liste.appendChild(h("li", null, h("button", { type: "button", "data-type": "equipe", onclick: () => choisirLieu(x) }, x.titre, h("small", null, x.label)))));
  };
  champ.addEventListener("focus", () => {
    if (champ.value.trim()) return;
    vider(liste);
    montrerEquipe("");
    liste.hidden = !liste.firstChild;
  });
  const chercher = plusTard(async () => {
    const q = champ.value.trim();
    const n = ++demande;
    if (q.length < 2) { fermer(); return; }
    const mots = normaliser(q).split(" ");
    const equipe = lieuxEquipe().filter((x) => mots.every((m) => normaliser(x.titre + " " + x.label).includes(m)));
    const locaux = etat.prospects.filter((p) => mots.every((m) => p.cherche.includes(m))).slice(0, 4);
    let lieux = [];
    if (q.length >= 3) { try { lieux = await chercherLieux(q, 5); } catch (e) { lieux = []; } }
    if (n !== demande) return;
    vider(liste);
    if (equipe.length) {
      liste.appendChild(h("li", { class: "titre-section", role: "presentation" }, "Lieux de l'équipe"));
      equipe.forEach((x) => liste.appendChild(h("li", null, h("button", { type: "button", "data-type": "equipe", onclick: () => choisirLieu(x) }, x.titre, h("small", null, x.label)))));
    }
    if (lieux.length) {
      liste.appendChild(h("li", { class: "titre-section", role: "presentation" }, "Lieux"));
      lieux.forEach((l) => liste.appendChild(h("li", null, h("button", { type: "button", "data-type": "lieu", onclick: () => choisirLieu(l) },
        l.label, h("small", null, l.contexte || l.type)))));
    }
    if (locaux.length) {
      liste.appendChild(h("li", { class: "titre-section", role: "presentation" }, "Prospects"));
      locaux.forEach((p) => liste.appendChild(h("li", null, h("button", { type: "button", "data-type": "prospect", onclick: () => { fermer(); champ.value = ""; ouvrirFiche(p); carte.allerA(p); } },
        nomAffiche(p), h("small", null, [p.activite, p.ville].filter(Boolean).join(", "))))));
    }
    liste.hidden = !liste.firstChild;
  }, 220);
  champ.addEventListener("input", chercher);
  champ.addEventListener("keydown", (e) => {
    if (e.key === "Escape") fermer();
    if (e.key === "ArrowDown") { const b = $("button", liste); if (b) { e.preventDefault(); b.focus(); } }
  });
  liste.addEventListener("keydown", (e) => {
    const bs = $$("button", liste), i = bs.indexOf(document.activeElement);
    if (e.key === "ArrowDown" && i < bs.length - 1) { e.preventDefault(); bs[i + 1].focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); (i > 0 ? bs[i - 1] : champ).focus(); }
    if (e.key === "Escape") { fermer(); champ.focus(); }
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); const b = $("button", liste); if (b) b.click(); });
  document.addEventListener("click", (e) => { if (!form.contains(e.target)) fermer(); });
}
