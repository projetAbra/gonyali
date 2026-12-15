/* Les secteurs : découper la sélection en groupes compacts et de taille égale (un par commercial, ou un par jour),
   les voir sur la carte, les attribuer, en faire des campagnes, les exporter un onglet par secteur. */

const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const decoupe = { n: 3, mode: "commerciaux", facon: "secteur", noms: [] };

function nomsParDefaut(n, mode) {
  const com = etat.equipe.commerciaux.map((c) => c.nom);
  return Array.from({ length: n }, (_, i) => mode === "jours" ? (JOURS[i] || "Jour " + (i + 1)) : (com[i] || "Secteur " + (i + 1)));
}
function decouper() {
  const sel = etat.selection.filter((p) => p.lat !== null);
  if (sel.length < decoupe.n) { toast("Il faut au moins " + decoupe.n + " prospects placés sur la carte pour faire " + decoupe.n + " secteurs."); return; }
  if (decoupe.noms.length !== decoupe.n) decoupe.noms = nomsParDefaut(decoupe.n, decoupe.mode);
  let paquets;
  if (decoupe.facon === "secteur") paquets = secteurs(sel.map((p) => [p.lat, p.lon]), decoupe.n).map((idx) => idx.map((i) => sel[i]));
  else {
    // À tour de rôle, des mieux notés aux moins bien notés : chaque groupe a la même part de bons prospects.
    paquets = Array.from({ length: decoupe.n }, () => []);
    sel.slice().sort((a, b) => b.score - a.score).forEach((p, i) => {
      const tour = Math.floor(i / decoupe.n), r = i % decoupe.n;
      paquets[tour % 2 ? decoupe.n - 1 - r : r].push(p);
    });
  }
  etat.groupes = paquets.map((l, i) => ({ nom: decoupe.noms[i], prospects: l }));
  etat.couleur = "groupe";
  const provisoires = {};
  etat.groupes.forEach((g) => g.prospects.forEach((p) => { provisoires[p.id] = g.nom; }));
  carte._groupesProvisoires = provisoires;
  carte.recolorer();
  carte.dessinerSecteurs(etat.groupes, true);
  rafraichirSousVue();
}
function attribuerGroupes() {
  if (!etat.groupes) return;
  etat.groupes.forEach((g) => g.prospects.forEach((p) => {
    etat.etats[p.id] = Object.assign({}, etat.etats[p.id] || {}, { groupe: g.nom, maj: new Date().toISOString() });
  }));
  enregistrerEtats();
  carte._groupesProvisoires = null;
  toast("Secteurs attribués : chaque prospect garde le sien, filtrable et exporté avec lui.");
  recalculer("etat");
}
function retirerGroupes() {
  etat.groupes = null;
  carte._groupesProvisoires = null;
  carte.dessinerSecteurs(null);
  carte.recolorer();
  rafraichirSousVue();
}

function ouvrirSecteurs() { ouvrirSousVue(construireSecteurs, "secteurs"); }
function construireSecteurs(v) {
  const sel = etat.selection.filter((p) => p.lat !== null);
  const sortie = h("b", { class: "chiffres", style: { fontSize: "28px", letterSpacing: "-0.03em", minWidth: "1.4em", textAlign: "center" } }, String(decoupe.n));
  const moins = h("button", { class: "btn btn-rond", type: "button", "aria-label": "Un secteur de moins", onclick: () => { decoupe.n = Math.max(2, decoupe.n - 1); decoupe.noms = []; rafraichirSousVue(); } }, "−");
  const plus = h("button", { class: "btn btn-rond", type: "button", "aria-label": "Un secteur de plus", onclick: () => { decoupe.n = Math.min(12, decoupe.n + 1); decoupe.noms = []; rafraichirSousVue(); } }, icone("plus"));
  ajouter(v, [h("div", { class: "entete-vue" }, h("h2", null, "Secteurs"), h("p", { class: "aide" }, pluriel(sel.length, "prospect placé", "prospects placés") + " sur la carte, à partager en secteurs compacts et de taille égale.")),
    h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Pour"), h("div", { class: "puces" },
      puce("Des commerciaux", decoupe.mode === "commerciaux", () => { decoupe.mode = "commerciaux"; decoupe.noms = []; rafraichirSousVue(); }),
      puce("Des jours de tournée", decoupe.mode === "jours", () => { decoupe.mode = "jours"; decoupe.noms = []; rafraichirSousVue(); }))),
    h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Nombre de secteurs"), h("div", { class: "actions" }, moins, sortie, plus)),
    h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Façon"), h("div", { class: "puces" },
      puce("Par zone géographique", decoupe.facon === "secteur", () => { decoupe.facon = "secteur"; rafraichirSousVue(); }),
      puce("Même part de bons prospects", decoupe.facon === "equilibre", () => { decoupe.facon = "equilibre"; rafraichirSousVue(); })),
      h("p", { class: "aide" }, decoupe.facon === "secteur" ? "Chaque secteur est une zone d'un seul tenant : idéal pour des tournées ou des secteurs fixes." : "Les prospects sont distribués à tour de rôle, des mieux notés aux moins bien notés : idéal pour des listes équitables.")),
    h("button", { class: "btn btn-plein", type: "button", disabled: sel.length < 2 || null, onclick: decouper }, icone("groupe"), "Découper en " + decoupe.n + " secteurs")]);
  if (etat.groupes) {
    const liste = h("div", { class: "groupe-liste" });
    etat.groupes.forEach((g, i) => {
      const nom = h("input", { value: g.nom, "aria-label": "Nom du secteur " + (i + 1) });
      nom.addEventListener("change", () => { g.nom = nom.value.trim() || g.nom; decoupe.noms[i] = g.nom; const pr = {}; etat.groupes.forEach((x) => x.prospects.forEach((p) => { pr[p.id] = x.nom; })); carte._groupesProvisoires = pr; carte.recolorer(); carte.dessinerSecteurs(etat.groupes, false); });
      const villes = {};
      g.prospects.forEach((p) => { if (p.ville) villes[p.ville] = (villes[p.ville] || 0) + 1; });
      const principales = Object.keys(villes).sort((a, b) => villes[b] - villes[a]).slice(0, 3);
      liste.appendChild(h("div", { class: "groupe-secteur" }, h("i", { style: { background: carte.palette[i % carte.palette.length] } }),
        h("div", null, nom,
          h("p", { class: "sous" }, pluriel(g.prospects.length, "prospect") + ", " + fmt.format(g.prospects.filter((p) => p.tel).length) + " avec téléphone, " + fmt.format(g.prospects.filter((p) => p.niveau === "haute").length) + " en priorité haute"),
          principales.length ? h("p", { class: "sous" }, "Autour de " + enListe(principales)) : null,
          h("div", { class: "actions" },
            h("button", { class: "btn btn-petit", type: "button", onclick: () => carte.cadrer(g.prospects) }, icone("carte"), "Voir"),
            h("button", { class: "btn btn-petit", type: "button", disabled: !g.prospects.some((p) => p.tel) || null, onclick: () => (estGerant() ? nouvelleCampagne(g.prospects, g.nom) : appelerSelection(g.prospects, g.nom)) }, icone("telephone"), estGerant() ? "Campagne" : "Appeler")))));
    });
    ajouter(v, [liste, h("div", { class: "actions" },
      h("button", { class: "btn btn-plein", type: "button", onclick: attribuerGroupes }, icone("coche"), "Attribuer ces secteurs"),
      h("button", { class: "btn", type: "button", onclick: () => exporterGroupes(etat.groupes) }, icone("exporter"), "Un onglet par secteur"),
      h("button", { class: "btn", type: "button", onclick: retirerGroupes }, "Effacer"))]);
  }
  const attribues = nomsDeGroupes().filter((n) => Object.values(etat.etats).some((e) => e.groupe === n));
  if (attribues.length) {
    ajouter(v, h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Secteurs déjà attribués"), h("p", { class: "aide" }, enListe(attribues) + ". Filtrez par secteur dans « Tous les filtres ». Pour tout réattribuer, découpez à nouveau puis attribuez."),
      h("button", { class: "btn btn-petit", type: "button", onclick: async () => {
        const ok = await dialogue("Retirer les secteurs attribués ?", h("p", null, "Les prospects gardent leur statut et leurs notes ; seul leur secteur est retiré."), [{ texte: "Annuler", valeur: false }, { texte: "Retirer", valeur: true, classe: "btn-danger" }]);
        if (!ok) return;
        Object.keys(etat.etats).forEach((id) => { const e = etat.etats[id]; if (e.groupe) { delete e.groupe; if (!e.statut && !e.note && !e.rappel && !(e.appels && e.appels.length)) delete etat.etats[id]; } });
        enregistrerEtats(); etat.filtres.groupe = ""; recalculer("etat");
      } }, "Retirer les secteurs")));
  }
}
