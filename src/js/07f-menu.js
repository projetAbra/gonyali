/* Le menu de gauche : les espaces, et sous l'espace ouvert tout ce qu'on peut y faire, nommé, avec ce qui attend. En bas, les
   notifications, les messages et la personne connectée. Sur téléphone, il ne reste que la barre des espaces. */

// Une rubrique : [clé, nom, action, active ?, nombre en attente, urgent ?]
const RUBRIQUES = {
  prospects: () => [
    ["carte", "Carte et liste", () => { fermerTableau(); fermerSousVue(); }, () => $("#tableau").hidden && !densite.actif],
    ["tableau", "Tableau", () => ouvrirTableau(), () => !$("#tableau").hidden],
    ["densite", "Densité", () => { fermerTableau(); densite.activer(!densite.actif); }, () => densite.actif && $("#tableau").hidden],
    ["creations", "Créations récentes", async () => { fermerTableau(); if (!creations.actif) await creations.activer(true); ouvrirCreations(); }, () => !!sousVueActuelle && sousVueActuelle.cle === "creations"],
    ["secteurs", "Secteurs", () => { fermerTableau(); ouvrirSecteurs(); }, () => !!sousVueActuelle && sousVueActuelle.cle === "secteurs"]],
  phoning: (n) => [
    ["campagnes", "Campagnes", () => { fermerSousVue(); }, () => !sousVueActuelle || !/^douteux/.test(sousVueActuelle.cle)],
    ["rappels", "Rappels à passer", () => appelerRappels(), () => false, n.rappels, true],
    ["douteux", "Numéros à corriger", () => ouvrirNumerosDouteux(), () => !!sousVueActuelle && sousVueActuelle.cle === "douteux", n.douteux]],
  agenda: (n) => VUES_AGENDA.map(([k, t]) => [k, t, () => montrerVueAgenda(k), () => (etat.agenda.vue || "jour") === k]).concat([
    ["confirmer", "À confirmer", () => ouvrirAConfirmer(), () => !!sousVueActuelle && /^liste:À confirmer/.test(sousVueActuelle.cle), n.confirmer],
    ["noter", "Résultats à noter", () => ouvrirANoter(), () => !!sousVueActuelle && sousVueActuelle.cle === "a-noter", n.noter, n.noterMien],
    ["relancer", "Relances", () => ouvrirARelancer(), () => !!sousVueActuelle && /^liste:Relances/.test(sousVueActuelle.cle), n.relancer, true],
    ["saisir", "À saisir dans le CRM", () => ouvrirASaisir(), () => !!sousVueActuelle && /^liste:À saisir/.test(sousVueActuelle.cle), n.saisir]]),
  pilotage: () => [
    ["ensemble", "Vue d'ensemble", () => { fermerSousVue(); $("#v-pilotage").scrollTop = 0; }, () => !sousVueActuelle],
    peutReglerObjectifs() ? ["objectifs", "Objectifs du mois", () => ouvrirObjectifs(), () => false] : null,
    partageActif() ? ["activite", "Activité de l'équipe", () => ouvrirActivite(), () => !!sousVueActuelle && sousVueActuelle.cle === "activite"] : null,
    partageActif() && estGerant() ? ["organisation", "Équipes et périmètres", () => ouvrirOrganisation(), () => !!sousVueActuelle && sousVueActuelle.cle === "organisation"] : null].filter(Boolean)
};
const VUES_AGENDA = [["jour", "Jour"], ["semaine", "Semaine"], ["liste", "Liste"], ["affaires", "Affaires"]];
function montrerVueAgenda(k) { etat.agenda.vue = k; enregistrerReglages(); fermerSousVue(true); rendreOnglet(true); }
// Les rappels dus : les miens si j'appelle, ceux de mon périmètre si j'encadre.
function rappelsAPasser() { return etat.prospects.filter((p) => { const e = etatDe(p); return e.statut === "rappeler" && rappelDu(e) && p.tel && dansLaSelectionDuPerimetre(p) && !exclu(p) && (estGerant() || rappelPourMoi(p, e)); }); }
function appelerRappels() {
  const l = rappelsAPasser().sort((a, b) => String(etatDe(a).rappel || "").localeCompare(String(etatDe(b).rappel || "")));
  if (!l.length) { toast("Aucun rappel à passer pour l'instant."); return; }
  modeAppels(l, { titre: "Rappels à passer", campagnePour: (p) => campagneDuProspect(p) });
}
function salutation() {
  const nom = partageActif() ? monNom() : "", hh = new Date().getHours();
  return (hh >= 18 || hh < 4 ? "Bonsoir" : "Bonjour") + (nom ? " " + nom : "");
}

function preparerMenu() {
  const r = $("#b-recherche");
  ajouter(r, [icone("recherche"), h("span", { class: "nom" }, "Rechercher"), h("kbd", null, /Mac|iPhone|iPad/.test(navigator.platform || "") ? "⌘K" : "Ctrl K")]);
  r.addEventListener("click", () => ouvrirPalette());
  quandChange(() => majBadges());
}
let signatureMenu = "";
function majMenu(taches) {
  if (!appPrete) return;
  if (!GRAND.matches) { const b = $("#b-menu"); if (nonLues() + messagesNonLus()) b.dataset.neuf = "oui"; else delete b.dataset.neuf; return; }
  const n = {};
  (taches || []).forEach((t) => { n[t.cle] = t.n; });
  if (ongletActuel === "phoning") { n.rappels = rappelsAPasser().length; n.douteux = etat.prospects.filter((p) => dansLaSelectionDuPerimetre(p) && !ISSUES_FINALES.includes(etatDe(p).statut) && numeroDouteux(p)).length; }
  // Les résultats qui attendent : en rouge pour qui doit les noter, en simple compte pour qui encadre.
  if (ongletActuel === "agenda") { n.noterMien = !!n.noter; if (!n.noter) n.noter = aNoter().length; }
  const l = RUBRIQUES[ongletActuel] ? RUBRIQUES[ongletActuel](n) : [], nn = nonLues(), m = messagesNonLus();
  // Un seul endroit à la fois : un détail ouvert par-dessus une vue l'emporte sur elle.
  const ici = l.map((x) => !!x[3]()).lastIndexOf(true);
  const signature = ongletActuel + "|" + ici + "|" + l.map((x) => x[0] + ":" + (x[4] || 0) + (x[5] ? "!" : "")).join(",") + "|" + nn + "|" + m + "|" + (partageActif() ? monNom() + monPoste() + partage.statut : "");
  if (signature === signatureMenu) return;
  const change = signatureMenu.split("|")[0] !== ongletActuel;
  signatureMenu = signature;
  Object.keys(RUBRIQUES).forEach((k) => {
    const z = $("#s-" + k);
    z.hidden = k !== ongletActuel;
    vider(z);
    if (k !== ongletActuel) return;
    l.forEach(([cle, nom, fn, , nb, urgent], i) => z.appendChild(h("button", { type: "button", "data-k": "menu:" + cle, "aria-current": i === ici ? "true" : null, onclick: async () => { await fn(); majBadges(); } }, h("span", null, nom),
      nb ? h("b", { class: "compte-menu" + (urgent ? " urgent" : "") }, nb > 999 ? "999+" : fmt.format(nb)) : null)));
    if (change) anim.entree(z, { y: -6, duree: .22 });
  });
  dessinerBasDuMenu(nn, m);
}
function dessinerBasDuMenu(nn, m) {
  const z = vider($("#rail-bas"));
  if (!partageActif()) return;
  const ligne = (id, ic, nom, nb, fn) => h("button", { type: "button", id, class: "ligne-menu", onclick: fn }, h("span", { class: "tuile-ic discret" }, icone(ic)), h("span", { class: "nom" }, nom), nb ? h("b", { class: "compte-menu urgent" }, nb > 99 ? "99+" : String(nb)) : null);
  const moi = membreDe(monId());
  ajouter(z, [ligne("b-notifs", "cloche", "Notifications", nn, ouvrirNotifications), ligne("b-messages", "bulle", "Messages", m, () => ouvrirMessages()),
    h("button", { type: "button", id: "b-profil", class: "profil", onclick: () => ouvrirEspace(), title: "Mon compte et l'équipe" }, h("span", { class: "avatar" + (partage.statut === "hors-ligne" || partage.statut === "erreur" ? "" : " en-ligne") }, initiale(monNom())),
      h("span", { class: "nom" }, h("b", null, monNom() || "Moi"), h("small", null, moi && moi.poste ? nomPoste(moi.poste) : partage.espace.nom)))]);
}
