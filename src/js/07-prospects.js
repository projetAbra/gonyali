/* Les espaces (Aujourd'hui, Prospects, Phoning, Agenda, Pilotage), leur rail, la tête du panneau et les sous-vues ; puis
   l'espace Prospects : la sélection, ses filtres, sa liste, la fiche d'une entreprise, la zone et la recherche sur la carte. */

const ONGLETS = [["aujourdhui", "Aujourd'hui", "soleil"], ["prospects", "Prospects", "position"], ["phoning", "Phoning", "telephone"], ["agenda", "Agenda", "calendrier"], ["pilotage", "Pilotage", "graphique"]];
let ongletActuel = "aujourdhui";
// Sur ordinateur, tout tient à l'écran : le menu, la page ou la carte, et le détail dans un tiroir à droite.
const GRAND = window.matchMedia("(min-width: 1001px)");

function preparerOnglets() {
  ONGLETS.forEach(([id, nom, ic]) => {
    const b = $("#o-" + id);
    ajouter(b, [h("span", { class: "tuile-ic " + id }, icone(ic)), h("span", { class: "nom" }, nom), h("span", { class: "badge-onglet", hidden: true })]);
    b.title = nom;
    b.addEventListener("click", () => montrerOnglet(id));
  });
  preparerMenu();
  document.addEventListener("pointerdown", (e) => { if (!e.button) pointeurBas = Date.now(); }, true);
  document.addEventListener("change", (e) => { if (e.target.tagName === "SELECT") listeReglee = e.target; }, true);
  ["pointerdown", "keydown"].forEach((n) => document.addEventListener(n, () => { listeReglee = null; }, true));
  document.addEventListener("dragstart", () => { pointeurBas = Infinity; }, true);
  ["pointerup", "pointercancel", "dragend"].forEach((n) => document.addEventListener(n, () => {
    if (n !== "dragend" && pointeurBas === Infinity) return;   // une carte qu'on glisse : le geste finit au lâcher
    pointeurBas = 0;
    if (enRetard.size) setTimeout(rattraper, 60);
  }, true));
  document.addEventListener("focusout", (e) => {
    if (!enRetard.size || gesteEnCours()) return;
    const z = e.target.closest && e.target.closest("#sous-vue, #tableau, .vue");
    if (!z || !e.relatedTarget || !z.contains(e.relatedTarget)) setTimeout(rattraper, 0);
  });
  // D'où vient le geste : depuis le tiroir, un détail s'empile et « Retour » y revient ; depuis la liste, il prend la place.
  ["pointerdown", "keydown"].forEach((n) => document.addEventListener(n, (e) => { origineGeste = e.target; gesteClavier = n === "keydown"; }, true));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !GRAND.matches || !sousVueActuelle || dialogueEstOuvert() || paletteOuverte || !$("#menu").hidden || !$("#appels").hidden) return;
    if (e.target.matches && e.target.matches("input, textarea, select")) { e.target.blur(); return; }
    fermerSousVue();
  });
  GRAND.addEventListener("change", () => { if (sousVueActuelle) placerSousVue(sousVueActuelle.cle); poserPage(); carte.map.invalidateSize(); });
}
function montrerOnglet(id) {
  fermerSousVue(true);
  fermerTableau();
  const avant = ongletActuel;
  ongletActuel = id;
  ONGLETS.forEach(([o]) => {
    const b = $("#o-" + o), v = $("#v-" + o), actif = o === id;
    if (actif) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    v.hidden = !actif;
  });
  $("#app").dataset.espace = id;
  poserPage();
  if (avant !== id) { anim.entree($("#v-" + id), { duree: .2 }); stock.ecrire("onglet", { id, jour: aujourdhui() }); }
  carte.attenuer(id === "agenda" || id === "aujourdhui");
  if (id !== "agenda" && id !== "aujourdhui") carte.dessinerJournee(null);
  rendreOnglet(true);
  // Le pilotage se lit en grand : sur téléphone, la feuille monte.
  feuille.monter(id === "pilotage" ? "haut" : "moitie");
}
// Une page prend toute la place ; les prospects et la journée d'un commercial se lisent avec la carte.
function enPage() { return ongletActuel === "aujourdhui" || ongletActuel === "phoning" || ongletActuel === "pilotage" || (ongletActuel === "agenda" && etat.agenda.vue !== "jour" && !!etat.agenda.vue); }
function poserPage() { $("#app").dataset.page = GRAND.matches && enPage() ? "oui" : "non"; }
/* Ce qu'on est en train de faire : un changement venu d'un collègue ne redessine ni le champ où l'on écrit, ni la liste déroulante
   qu'on vient d'ouvrir, ni le bouton sous le doigt, ni la carte qu'on glisse. La partie concernée attend la fin du geste. */
const CHAMPS = "input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select";
const enRetard = new Set();
let listeReglee = null;
let pointeurBas = 0;   // depuis quand le doigt ou la souris appuie ; sans nouvelles au bout de trois secondes, on n'attend plus
const gesteEnCours = () => pointeurBas > 0 && (pointeurBas === Infinity || Date.now() - pointeurBas < 3000);
function occupe(el) {
  const a = document.activeElement, o = origineGeste;
  if (el && o && el.contains(o) && gesteEnCours()) return true;
  if (a && a === listeReglee) return false;   // le choix est fait dans la liste déroulante : plus rien à protéger
  if (!a || !el || !el.contains(a) || !a.matches(CHAMPS)) return false;
  if (!o || o === a || !el.contains(o)) return true;
  const etiquette = o.closest && o.closest("label");
  return !!etiquette && etiquette.contains(a);
}
function rattraper() {
  if (enRetard.has("vue")) rafraichirOnglet();
  if (enRetard.has("tableau")) rafraichirTableau();
  if (enRetard.has("detail")) rafraichirSousVue();
}
// Le même espace, à jour : la recherche des prospects se gère seule, celle des rendez-vous garde son champ.
function rafraichirOnglet() {
  if (!occupe($("#v-" + ongletActuel)) || (document.activeElement === prospectsUi.champ && !gesteEnCours())) { rendreOnglet(false); return; }
  enRetard.add("vue");
  majTete();
  if (listeRdvUi.redessiner) listeRdvUi.redessiner();
}
function rendreOnglet(ouverture) {
  enRetard.delete("vue");
  poserPage();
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
  // Qui n'encadre pas lit d'abord ses propres chiffres : ses appels, ses rendez-vous.
  phoning: () => {
    const q = perimetreActuel(), auj = aujourdhui(), tous = tousLesAppels((a) => !a.importe && a.le && isoLocal(new Date(a.le)) === auj && appelDuPerimetre(a, q)), seul = partageActif() && !estGerant();
    const miens = seul ? tous.filter((a) => a.uid === monId()) : [], moi = seul && (miens.length > 0 || monPoste() === "teleprospecteur"), l = moi ? miens : tous;
    if (!l.length) return seul && !moi ? "Aucun appel de l'équipe aujourd'hui" : "Aucun appel aujourd'hui" + (!seul && partageActif() && !q.tout && q.cle !== "moi" ? " dans ce périmètre" : "");
    return pluriel(l.length, "appel") + " aujourd'hui, " + pluriel(l.filter((a) => a.issue === "rdv").length, "rendez-vous", "rendez-vous") + (moi ? "" : seul ? ", toute l'équipe" : partageActif() && !q.tout && q.cle !== "moi" ? " dans ce périmètre" : "");
  },
  agenda: () => {
    const com = estGerant() ? null : monCommercial(), l = etat.rdvs.filter((r) => r.type === "rdv" && r.statut === "prevu" && r.date >= aujourdhui() && (com ? r.commercial === com.id : rdvDuPerimetre(r, perimetreActuel())));
    return l.length ? pluriel(l.length, "rendez-vous à venir", "rendez-vous à venir") + (com ? " pour vous" : "") : "Aucun rendez-vous à venir";
  },
  pilotage: () => (partageActif() ? (estGerant() ? "À jour en direct" : "Vos chiffres, à jour en direct") : "L'activité de cet appareil")
};
function majTete() {
  const o = ONGLETS.find((x) => x[0] === ongletActuel), sous = SOUS_TITRES[ongletActuel]();
  $("#titre-espace").textContent = fr(ongletActuel === "aujourdhui" ? salutation() : o[1]);
  const t = $("#tuile-espace");
  if (t.dataset.espace !== ongletActuel) { t.dataset.espace = ongletActuel; t.className = "tuile-espace tuile-ic " + ongletActuel; vider(t).appendChild(icone(o[2])); }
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
  majMenu(taches);
}, 350);

/* ---------- Les sous-vues : une fiche, un détail, un réglage, par-dessus l'espace en cours ---------- */
let sousVueActuelle = null, origineGeste = null, gesteClavier = false, ouvreurSousVue = null;
const pileSousVues = [];
// Ce qui se lit avec la carte reste dans le panneau ; tout le reste s'ouvre dans le tiroir, la liste gardant sa place.
const AVEC_LA_CARTE = /^(creations|creation:|terrain|secteurs|filtres|perimetre)/;
function placerSousVue(cle) {
  const el = $("#sous-vue"), tiroir = GRAND.matches && (!AVEC_LA_CARTE.test(cle || "") || (cle === "filtres" && !$("#tableau").hidden)), hote = tiroir ? $("#app") : $(".vues");
  if (el.parentNode !== hote) hote.appendChild(el);
  el.classList.toggle("tiroir", tiroir);
  $("#app").dataset.tiroir = tiroir ? "oui" : "non";
  $("#panneau").classList.toggle("detail", !tiroir);
  $(".vues").classList.toggle("sous-ouverte", !tiroir);
  return tiroir;
}
function ouvrirSousVue(construire, cle) {
  const el = $("#sous-vue"), deja = !el.hidden;
  if (deja && sousVueActuelle && sousVueActuelle.cle !== cle) {
    // Une création touchée sur la carte, puis sa fiche une fois ajoutée : « Retour » ramène à la liste des créations.
    if (/^creation:/.test(sousVueActuelle.cle) && /^(fiche|creation):/.test(cle)) { /* elle prend la place de la précédente */ }
    else if ((origineGeste && el.contains(origineGeste)) || (sousVueActuelle.cle === "creations" && /^creation:/.test(cle))) { pileSousVues.push(Object.assign({}, sousVueActuelle, { haut: el.scrollTop })); if (pileSousVues.length > 8) pileSousVues.shift(); }
    else pileSousVues.length = 0;
  } else if (!deja) pileSousVues.length = 0;
  if (GRAND.matches && AVEC_LA_CARTE.test(cle || "")) { if ($("#app").dataset.page === "oui") montrerOnglet("prospects"); else if (cle !== "filtres") fermerTableau(); }
  sousVueActuelle = { construire, cle };
  if (!deja) ouvreurSousVue = document.activeElement;
  const tiroir = placerSousVue(cle);
  dessinerSousVue(false);
  el.hidden = false;
  if (!deja) anim.entree(el, { x: tiroir ? 46 : 18 });
  // Sur téléphone, ce qui se lit avec la carte s'ouvre à mi-hauteur ; un message ou un rendez-vous prend toute la feuille.
  if (AVEC_LA_CARTE.test(cle || "") || (ongletActuel === "prospects" && /^fiche:/.test(cle || ""))) feuille.monter("moitie"); else feuille.ouvrirEnGrand();
  // Au clavier, le détail prend la main ; en le fermant, on revient à la ligne d'où l'on vient.
  if (gesteClavier && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  majBadges();
}
// Revenir au détail d'avant, sinon refermer.
function retourSousVue() {
  const x = pileSousVues.pop();
  if (!x) { fermerSousVue(); return; }
  sousVueActuelle = x;
  placerSousVue(x.cle);
  dessinerSousVue(false);
  $("#sous-vue").scrollTop = x.haut || 0;
}
function dessinerSousVue(garderDefilement) {
  const el = $("#sous-vue"), s = sousVueActuelle;
  enRetard.delete("detail");
  if (!s) return;
  const haut = el.scrollTop, remettre = garderFocus(el);
  vider(el);
  el.appendChild(h("div", { class: "tete-sous-vue" }, h("button", { class: "btn btn-texte btn-petit retour", type: "button", onclick: () => retourSousVue() }, icone("fleche"), "Retour"),
    h("button", { class: "btn btn-rond btn-petit fermer-tiroir", type: "button", "aria-label": "Fermer le détail", onclick: () => fermerSousVue() }, icone("croix"))));
  s.construire(el);
  el.scrollTop = garderDefilement ? haut : 0;
  remettre();
}
function rafraichirSousVue() {
  const el = $("#sous-vue");
  if (!sousVueActuelle || el.hidden) return;
  if (occupe(el)) { enRetard.add("detail"); return; }
  dessinerSousVue(true);
}
function fermerSousVue(instantane) {
  const el = $("#sous-vue");
  if (el.hidden) return;
  // Quitter « Autour de moi » arrête le suivi de la position.
  if (sousVueActuelle && sousVueActuelle.cle === "terrain") { arreterSuivi(); carte.montrerPosition(null); }
  sousVueActuelle = null;
  pileSousVues.length = 0;
  $("#app").dataset.tiroir = "non";
  $("#panneau").classList.remove("detail");
  $(".vues").classList.remove("sous-ouverte");
  feuille.refermer();
  if (instantane) { el.hidden = true; vider(el); return; }
  const o = gesteClavier && el.contains(document.activeElement) ? ouvreurSousVue : null, d = o && o.dataset ? o.dataset : {};
  anim.sortie(el, { x: 14 }).then(() => { if (!sousVueActuelle) { el.hidden = true; vider(el); } });
  rendreOnglet(false);
  if (o) { const x = o.isConnected ? o : d.id || d.k ? $$(d.id ? ".vues [data-id]" : ".vues [data-k]").find((y) => (d.id ? y.dataset.id === d.id : y.dataset.k === d.k)) : null; if (x) x.focus({ preventScroll: true }); }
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
const prospectsUi = { pret: false, rouleau: null, legende: null, indic: null, champ: null, filtres: null, reste: null, demande: "" };
let listeMax = 50;
function rendreProspects() {
  const v = $("#v-prospects"), u = prospectsUi;
  if (v.hidden) return;
  // La même demande garde sa place : un appel noté ici ou par un collègue ne remonte pas la liste. Un autre filtre repart du haut.
  const demande = JSON.stringify([etat.filtres, etat.tri, etat.zone && [etat.zone.type, etat.zone.km, etat.zone.minutes, etat.zone.lieu]]);
  const haut = demande === u.demande ? v.scrollTop : 0, remettre = garderFocus(v);
  u.demande = demande;
  dessinerProspects(v, etat.filtres, u);
  if (v.scrollTop !== haut) v.scrollTop = haut;
  remettre();
}
function dessinerProspects(v, f, u) {
  if (!u.pret) {
    vider(v);
    u.rouleau = h("span", { class: "rouleau" });
    u.legende = h("p", { class: "aide" });
    u.indic = h("div", { class: "indic" });
    u.champ = h("input", { class: "saisie", type: "search", placeholder: "Nom, activité, ville, dirigeant, SIREN", "aria-label": "Chercher dans les prospects" });
    quandRecherche(u.champ, () => etat.filtres.texte || "", (t) => { etat.filtres.texte = t; listeMax = 50; recalculer(); });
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
  const r = u.reste, defile = $(".defile", r), aGauche = defile ? defile.scrollLeft : 0;
  vider(r);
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
