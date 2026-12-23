/* Les prospects, au-delà de la liste : l'attribution à un membre, la vue tableau (colonnes au choix, tri, sélection multiple,
   actions en lot), les vues enregistrées et partagées, et la recherche en langage courant de la palette (Ctrl K). */

const DEPARTEMENTS = { "01": "Ain", "02": "Aisne", "03": "Allier", "04": "Alpes-de-Haute-Provence", "05": "Hautes-Alpes", "06": "Alpes-Maritimes", "07": "Ardèche",
  "08": "Ardennes", "09": "Ariège", "10": "Aube", "11": "Aude", "12": "Aveyron", "13": "Bouches-du-Rhône", "14": "Calvados", "15": "Cantal", "16": "Charente",
  "17": "Charente-Maritime", "18": "Cher", "19": "Corrèze", "2A": "Corse-du-Sud", "2B": "Haute-Corse", "21": "Côte-d'Or", "22": "Côtes-d'Armor", "23": "Creuse",
  "24": "Dordogne", "25": "Doubs", "26": "Drôme", "27": "Eure", "28": "Eure-et-Loir", "29": "Finistère", "30": "Gard", "31": "Haute-Garonne", "32": "Gers",
  "33": "Gironde", "34": "Hérault", "35": "Ille-et-Vilaine", "36": "Indre", "37": "Indre-et-Loire", "38": "Isère", "39": "Jura", "40": "Landes", "41": "Loir-et-Cher",
  "42": "Loire", "43": "Haute-Loire", "44": "Loire-Atlantique", "45": "Loiret", "46": "Lot", "47": "Lot-et-Garonne", "48": "Lozère", "49": "Maine-et-Loire",
  "50": "Manche", "51": "Marne", "52": "Haute-Marne", "53": "Mayenne", "54": "Meurthe-et-Moselle", "55": "Meuse", "56": "Morbihan", "57": "Moselle", "58": "Nièvre",
  "59": "Nord", "60": "Oise", "61": "Orne", "62": "Pas-de-Calais", "63": "Puy-de-Dôme", "64": "Pyrénées-Atlantiques", "65": "Hautes-Pyrénées",
  "66": "Pyrénées-Orientales", "67": "Bas-Rhin", "68": "Haut-Rhin", "69": "Rhône", "70": "Haute-Saône", "71": "Saône-et-Loire", "72": "Sarthe", "73": "Savoie",
  "74": "Haute-Savoie", "75": "Paris", "76": "Seine-Maritime", "77": "Seine-et-Marne", "78": "Yvelines", "79": "Deux-Sèvres", "80": "Somme", "81": "Tarn",
  "82": "Tarn-et-Garonne", "83": "Var", "84": "Vaucluse", "85": "Vendée", "86": "Vienne", "87": "Haute-Vienne", "88": "Vosges", "89": "Yonne",
  "90": "Territoire de Belfort", "91": "Essonne", "92": "Hauts-de-Seine", "93": "Seine-Saint-Denis", "94": "Val-de-Marne", "95": "Val-d'Oise",
  "971": "Guadeloupe", "972": "Martinique", "973": "Guyane", "974": "La Réunion", "976": "Mayotte" };
function nomDepartement(code) { return DEPARTEMENTS[code] ? DEPARTEMENTS[code] + " (" + code + ")" : code; }

/* ---------- L'attribution d'un prospect à un membre ---------- */
function responsableDe(p) { return etatDe(p).responsable || ""; }
function nomResponsable(id) { if (!id) return ""; const m = membreDe(id); return m ? m.nom : "Ancien membre"; }
// À qui l'on peut attribuer : soi-même et les membres qu'on gère (la direction BU, tout le monde).
function attribuables() {
  if (!partageActif() || !estGerant()) return [];
  return partage.membres.filter((m) => m.id === monId() || monNiveau() === "bu" || gereMembre(m))
    .sort((a, b) => String(a.nom).localeCompare(String(b.nom), "fr"));
}
// Dans la fiche : à qui le prospect est attribué ; l'encadrement le change d'un geste.
function blocAttribution(p) {
  if (!partageActif()) return null;
  const r = responsableDe(p), qui = attribuables();
  if (!qui.length) return r ? h("p", { class: "aide" }, "Attribué à " + nomResponsable(r) + (r === monId() ? " (vous)" : "") + ".") : null;
  const sel = h("select", { class: "saisie", "aria-label": "Attribué à", "data-k": "attribution", onchange: () => attribuer([p], sel.value) },
    h("option", { value: "", selected: !r || null }, "Personne"),
    qui.map((m) => h("option", { value: m.id, selected: m.id === r || null }, m.nom + (m.id === monId() ? " (vous)" : ""))),
    r && !qui.some((m) => m.id === r) ? h("option", { value: r, selected: true }, nomResponsable(r)) : null);
  return h("label", { class: "champ" }, h("span", null, "Attribué à"), sel);
}
function attribuer(liste, uid) {
  liste.forEach((p) => { if (responsableDe(p) !== (uid || "")) changerEtat(p, { responsable: uid || "", responsableLe: uid ? new Date().toISOString() : "", responsablePar: uid ? monNom() || "" : "" }); });
  toast(uid ? pluriel(liste.length, "prospect attribué", "prospects attribués") + " à " + nomResponsable(uid) + "." : pluriel(liste.length, "prospect", "prospects") + " sans attribution.");
}

/* ---------- La vue tableau (ordinateur) ---------- */
function dernierAppel(p) { const l = etatDe(p).appels || []; return l.length ? l[l.length - 1] : null; }
const COLONNES_TABLEAU = [
  { k: "nom", t: "Entreprise", v: (p) => nomAffiche(p), tri: (p) => normaliser(nomAffiche(p)), fixe: true },
  { k: "activite", t: "Activité", v: (p) => p.activite || (p.naf ? "NAF " + p.naf : ""), tri: (p) => normaliser(p.activite) },
  { k: "ville", t: "Ville", v: (p) => [p.cp, p.ville].filter(Boolean).join(" "), tri: (p) => normaliser(p.ville) },
  { k: "creation", t: "Créée le", v: (p) => (p.creation ? dateTexte(p.creation) : ""), tri: (p) => p.creation || "" },
  { k: "tel", t: "Téléphone", v: (p) => p.tel || "", tri: (p) => (p.tel ? 0 : 1) },
  { k: "statut", t: "Statut", v: (p) => statutDe(etatDe(p).statut).nom, tri: (p) => STATUTS.findIndex((s) => s.code === (etatDe(p).statut || "")), rendu: (p) => (etatDe(p).statut ? pastilleStatut(etatDe(p).statut) : h("span", { class: "aide" }, "À appeler")) },
  { k: "priorite", t: "Priorité", v: (p) => String(p.score), tri: (p) => -p.score, rendu: (p) => notePriorite(p, 28) },
  { k: "responsable", t: "Attribué à", v: (p) => nomResponsable(responsableDe(p)), tri: (p) => normaliser(nomResponsable(responsableDe(p)) || "~"), equipe: true },
  { k: "dernier", t: "Dernier appel", v: (p) => { const a = dernierAppel(p); return a ? dateTexte(a.le.slice(0, 10)) + (a.par ? ", " + a.par : "") : ""; }, tri: (p) => { const a = dernierAppel(p); return a ? "~" + (9e15 - Date.parse(a.le)) : "~~"; } },
  { k: "campagne", t: "Campagne", v: (p) => { const c = campagneDuProspect(p); return c ? c.nom : ""; } },
  { k: "effectif", t: "Effectif", v: (p) => p.effectif || "" },
  { k: "dirigeant", t: "Dirigeant", v: (p) => p.dirigeant || "" },
  { k: "mail", t: "E-mail", v: (p) => p.mail || "" },
  { k: "siret", t: "SIRET", v: (p) => p.siret || p.siren || "" }
];
const tableauUi = { colonnes: ["nom", "activite", "ville", "creation", "tel", "statut", "priorite", "responsable", "dernier"], tri: { k: "priorite", sens: 1 },
  choisis: new Set(), max: 200, lu: false, champ: null };
async function lireReglagesTableau() {
  if (tableauUi.lu) return;
  tableauUi.lu = true;
  const r = await stock.lire("tableau");
  if (r && Array.isArray(r.colonnes)) tableauUi.colonnes = r.colonnes.filter((k) => COLONNES_TABLEAU.some((c) => c.k === k));
  if (r && r.tri && COLONNES_TABLEAU.some((c) => c.k === r.tri.k)) tableauUi.tri = r.tri;
}
const enregistrerTableau = plusTard(() => stock.ecrire("tableau", { colonnes: tableauUi.colonnes, tri: tableauUi.tri }), 300);
function colonnesVisibles() {
  return COLONNES_TABLEAU.filter((c) => (c.fixe || tableauUi.colonnes.includes(c.k)) && (!c.equipe || partageActif()));
}
function lignesTableau() {
  const c = COLONNES_TABLEAU.find((x) => x.k === tableauUi.tri.k) || COLONNES_TABLEAU[0], s = tableauUi.tri.sens;
  const cle = c.tri || ((p) => normaliser(c.v(p)));
  return etat.selection.map((p) => [cle(p), p]).sort((a, b) => (a[0] < b[0] ? -s : a[0] > b[0] ? s : 0)).map((x) => x[1]);
}
let sortieTableau = 0;
async function ouvrirTableau() {
  await lireReglagesTableau();
  const ecran = $("#tableau");
  sortieTableau = 0;
  tableauUi.max = 200;
  ecran.hidden = false;
  dessinerTableau(true);
  anim.entree(ecran, { y: 10 });
  document.addEventListener("keydown", clavierTableau, true);
}
function fermerTableau() {
  const ecran = $("#tableau");
  if (ecran.hidden || sortieTableau) return;
  const cle = sortieTableau = Date.now();
  document.removeEventListener("keydown", clavierTableau, true);
  if (sousVueActuelle && sousVueActuelle.cle === "filtres") fermerSousVue(true);
  // Rouvert avant la fin du fondu : il reste.
  anim.sortie(ecran, { y: 8 }).then(() => { if (sortieTableau !== cle) return; sortieTableau = 0; ecran.hidden = true; vider(ecran); majBadges(); });
}
// Échap ferme d'abord la fiche ouverte par-dessus, puis le tableau.
function clavierTableau(e) { if (e.key === "Escape" && !dialogueEstOuvert() && $("#menu").hidden && !paletteOuverte && !sousVueActuelle) { e.preventDefault(); fermerTableau(); } }
// La tête du tableau reste en place d'un dessin à l'autre : on y écrit sans être interrompu.
function teteTableau(ecran) {
  const deja = $(".tableau-haut", ecran), champ = tableauUi.champ;
  if (deja) { if (document.activeElement !== champ && champ.value !== etat.filtres.texte) champ.value = etat.filtres.texte; return deja; }
  const c = tableauUi.champ = h("input", { class: "saisie", type: "search", value: etat.filtres.texte || "", placeholder: "Nom, activité, ville, dirigeant, SIREN", "aria-label": "Chercher dans le tableau" });
  quandRecherche(c, () => etat.filtres.texte || "", (t) => { etat.filtres.texte = t; tableauUi.max = 200; recalculer(); });
  return vider(ecran).appendChild(h("div", { class: "tableau-haut" }, h("span", { class: "tuile-ic prospects", "aria-hidden": "true" }, icone("liste")),
    h("div", { class: "tableau-titre" }, h("h2", null, "Tableau"), h("p", { class: "aide" })), c, h("div", { class: "tableau-outils" }),
    h("button", { class: "btn btn-rond btn-texte", type: "button", "aria-label": "Fermer le tableau", onclick: fermerTableau }, icone("croix"))));
}
// Les statuts, avec leur compte dans la sélection : un geste garde les prospects « À appeler », ou ceux à rappeler.
function pucesStatuts() {
  const f = etat.filtres, n = {};
  let l = etat.selection;
  if (f.statuts.length) { etat.filtres = Object.assign({}, f, { statuts: [] }); try { l = etat.prospects.filter(passe); } finally { etat.filtres = f; } }
  l.forEach((p) => { const s = etatDe(p).statut || ""; n[s] = (n[s] || 0) + 1; });
  const garder = (s) => () => { f.statuts = s; tableauUi.max = 200; listeMax = 50; recalculer(); };
  return h("div", { class: "tableau-puces puces", role: "group", "aria-label": "Statut" }, puce("Tous", !f.statuts.length, garder([]), compte(l.length)),
    STATUTS.filter((s) => n[s.code] || f.statuts.includes(s.code)).map((s) => { const actif = f.statuts.includes(s.code); return puce(s.nom, actif, garder(actif && f.statuts.length === 1 ? [] : [s.code]), [h("i", { style: { background: "var(" + s.var + ")" } }), compte(n[s.code] || 0)]); }));
}
function dessinerTableau(ouverture) {
  const ecran = $("#tableau");
  enRetard.delete("tableau");
  if (ecran.hidden) return;
  const corpsAvant = $(".tableau-corps", ecran), haut = corpsAvant ? corpsAvant.scrollTop : 0, aGauche = corpsAvant ? corpsAvant.scrollLeft : 0;
  const menuOuvert = !!$(".menu-colonnes[open]", ecran);   // une synchronisation ne referme pas ce qu'on est en train de régler
  const tete = teteTableau(ecran);
  Array.from(ecran.children).forEach((x) => { if (x !== tete) x.remove(); });
  const lignes = lignesTableau(), cols = colonnesVisibles(), choisis = tableauUi.choisis;
  // Ce qui n'est plus dans la sélection ne reste pas coché.
  const ids = new Set(lignes.map((p) => p.id));
  Array.from(choisis).forEach((id) => { if (!ids.has(id)) choisis.delete(id); });
  const listeChoisie = () => lignes.filter((p) => choisis.has(p.id));
  const tous = h("input", { type: "checkbox", "aria-label": "Tout sélectionner", checked: lignes.length && choisis.size === lignes.length ? true : null });
  tous.indeterminate = choisis.size > 0 && choisis.size < lignes.length;
  tous.addEventListener("change", () => { if (tous.checked) lignes.forEach((p) => choisis.add(p.id)); else choisis.clear(); dessinerTableau(); });
  // Les colonnes : une case par colonne, gardée sur l'appareil.
  const menuColonnes = h("details", { class: "menu-colonnes", open: menuOuvert || null }, h("summary", { class: "btn btn-petit" }, icone("reglages"), "Colonnes"),
    h("div", { class: "liste-colonnes" }, COLONNES_TABLEAU.filter((c) => !c.fixe && (!c.equipe || partageActif())).map((c) => h("label", { class: "ligne" },
      h("input", { type: "checkbox", checked: tableauUi.colonnes.includes(c.k) || null, onchange: (ev) => {
        tableauUi.colonnes = ev.target.checked ? tableauUi.colonnes.concat(c.k) : tableauUi.colonnes.filter((k) => k !== c.k);
        enregistrerTableau(); dessinerTableau(); $(".menu-colonnes", ecran).open = true;
      } }), h("span", null, c.t)))));
  // Les actions sur les lignes cochées.
  const actions = [];
  if (choisis.size) {
    const qui = attribuables();
    if (qui.length) actions.push(h("select", { class: "saisie select-poste", "aria-label": "Attribuer les prospects cochés", onchange: (ev) => {
      const v = ev.target.value;
      if (v === "-") return;
      attribuer(listeChoisie(), v === "_" ? "" : v);
    } }, h("option", { value: "-" }, "Attribuer à…"), qui.map((m) => h("option", { value: m.id }, m.nom + (m.id === monId() ? " (vous)" : ""))), h("option", { value: "_" }, "Personne")));
    const campagnes = etat.campagnes.filter((c) => !c.archivee && gereEquipe(c.equipe || null));
    if (campagnes.length && estGerant()) actions.push(h("select", { class: "saisie select-poste", "aria-label": "Ajouter les prospects cochés à une campagne", onchange: (ev) => {
      const c = campagneDe(ev.target.value);
      if (c) ajouterACampagne(c, listeChoisie());
    } }, h("option", { value: "" }, "Ajouter à une campagne…"), campagnes.map((c) => h("option", { value: c.id }, c.nom))));
    actions.push(h("select", { class: "saisie select-poste", "aria-label": "Changer le statut des prospects cochés", onchange: (ev) => {
      const v = ev.target.value;
      if (v === "-") return;
      const l = listeChoisie();
      l.forEach((p) => changerEtat(p, { statut: v }));
      toast(pluriel(l.length, "prospect", "prospects") + " : " + statutDe(v).nom + ".");
    } }, h("option", { value: "-" }, "Changer le statut…"), STATUTS.map((s) => h("option", { value: s.code }, s.nom))));
    actions.push(h("button", { class: "btn btn-petit", type: "button", onclick: () => completerLot(listeChoisie()).then(() => dessinerTableau()) }, icone("fiche"), "Compléter avec l'annuaire"));
    actions.push(h("button", { class: "btn btn-petit", type: "button", onclick: () => exporterSelection(listeChoisie(), "selection") }, icone("exporter"), "Exporter"));
    actions.push(h("button", { class: "btn btn-petit btn-texte", type: "button", onclick: () => { choisis.clear(); dessinerTableau(); } }, "Tout décocher"));
  }
  const total = totalDuPerimetre(), nf = nbFiltresActifs();
  $(".aide", tete).textContent = fr(pluriel(lignes.length, "prospect", "prospects") + (lignes.length !== total ? " sur " + fmt.format(total) : "") + (etat.zone ? ", dans la zone tracée sur la carte" : ""));
  ajouter(vider($(".tableau-outils", tete)), [h("button", { class: "btn btn-petit", type: "button", "aria-pressed": String(nf > 0), onclick: () => ouvrirFiltres() }, icone("filtre"), nf ? "Filtres (" + fmt.format(nf) + ")" : "Filtres"), menuColonnes]);
  const barre = h("div", { class: "tableau-actions", hidden: !choisis.size || null }, h("b", null, pluriel(choisis.size, "prospect coché", "prospects cochés")), actions);
  // Le tableau : les en-têtes trient, une ligne ouvre la fiche.
  const th = (c) => {
    const actif = tableauUi.tri.k === c.k;
    return h("th", { scope: "col", "aria-sort": actif ? (tableauUi.tri.sens > 0 ? "ascending" : "descending") : "none" },
      h("button", { type: "button", class: "tri-colonne", onclick: () => { tableauUi.tri = { k: c.k, sens: actif ? -tableauUi.tri.sens : 1 }; enregistrerTableau(); dessinerTableau(); } },
        c.t, actif ? h("span", { class: "sens", "aria-hidden": "true" }, tableauUi.tri.sens > 0 ? "▲" : "▼") : null));
  };
  const tbody = h("tbody");
  const ligne = (p) => {
    const coche = h("input", { type: "checkbox", "aria-label": "Cocher " + nomAffiche(p), checked: choisis.has(p.id) || null });
    coche.addEventListener("click", (ev) => ev.stopPropagation());
    coche.addEventListener("change", () => { if (coche.checked) choisis.add(p.id); else choisis.delete(p.id); dessinerTableau(); });
    return h("tr", { "data-id": p.id, class: choisis.has(p.id) ? "cochee" : null, onclick: () => ouvrirFiche(p) },
      h("td", { class: "case" }, coche),
      cols.map((c) => h(c.fixe ? "th" : "td", c.fixe ? { scope: "row" } : null, c.rendu ? c.rendu(p) : c.k === "tel" && p.tel ? h("a", { href: "tel:" + p.tel.replace(/\s/g, ""), onclick: (ev) => ev.stopPropagation() }, p.tel) : c.v(p))));
  };
  const ajouterLignes = (de, a) => { lignes.slice(de, a).forEach((p) => tbody.appendChild(ligne(p))); };
  ajouterLignes(0, tableauUi.max);
  const table = h("table", { class: "tableau tableau-prospects" }, h("thead", null, h("tr", null, h("th", { class: "case", scope: "col" }, tous), cols.map(th))), tbody);
  const fin = h("div", { class: "tableau-fin aide" }, lignes.length > tableauUi.max ? "…" : lignes.length ? "" : "Aucun prospect ne passe les filtres.");
  const corps = h("div", { class: "tableau-corps" }, table, fin);
  ajouter(ecran, [pucesStatuts(), barre, corps]);
  // Les lignes suivantes arrivent en défilant.
  if (lignes.length > tableauUi.max && "IntersectionObserver" in window) {
    const obs = new IntersectionObserver((e) => {
      if (!e[0].isIntersecting) return;
      const de = tableauUi.max;
      tableauUi.max += 300;
      ajouterLignes(de, tableauUi.max);
      if (tableauUi.max >= lignes.length) { obs.disconnect(); fin.textContent = ""; }
    }, { root: corps, rootMargin: "600px" });
    obs.observe(fin);
  }
  if (!ouverture) { corps.scrollTop = haut; corps.scrollLeft = aGauche; }
}
// Le tableau suit les changements : un statut, une attribution, un appel d'un collègue.
function rafraichirTableau() {
  const t = $("#tableau");
  if (!t || t.hidden) return;
  if (occupe(t) && (document.activeElement !== tableauUi.champ || gesteEnCours())) enRetard.add("tableau"); else dessinerTableau();
}
quandChange(rafraichirTableau);
// Ajouter des prospects à une campagne : ceux qui n'y sont pas, répartis entre ses appelants.
function ajouterACampagne(c, liste) {
  if (!gereEquipe(c.equipe || null)) { toast("Cette campagne est gérée par l'encadrement de son équipe.", "erreur"); return; }
  const deja = ensembleCampagne(c), nouveaux = liste.filter((p) => !deja.has(p.id) && !ISSUES_FINALES.includes(etatDe(p).statut) && !exclu(p));
  if (!nouveaux.length) { toast("Ces prospects sont déjà dans « " + c.nom + " », ou ne sont plus à appeler."); return; }
  majCampagne(c, { ids: c.ids.concat(nouveaux.map((p) => p.id)), attribution: Object.assign({}, c.attribution, repartir(nouveaux, c.appelants, c.appelants.length > 1 ? c.facon : "partagee")) });
  toast(pluriel(nouveaux.length, "prospect ajouté", "prospects ajoutés") + " à « " + c.nom + " ».");
}

/* ---------- Les vues enregistrées ----------
   Une vue garde les filtres, la zone, la position de la carte et les réglages des créations récentes. Une vue « pour moi »
   suit son auteur sur tous ses appareils ; l'encadrement peut en partager avec son équipe ou toute la BU. */
let vuesEnregistrees = [];
async function chargerVues() { const l = await stock.lire("vues"); vuesEnregistrees = Array.isArray(l) ? l : []; }
const enregistrerVues = plusTard(() => stock.ecrire("vues", vuesEnregistrees), 300);
function cleVue(v) { return (v.portee === "moi" ? (v.par || monId()) + ":" : "eq:") + v.id; }
function vueDeCle(cle) { return vuesEnregistrees.find((v) => cleVue(v) === cle) || null; }
PORTEES.vue = (cle) => { const v = vueDeCle(cle); return v ? { portee: v.portee, equipe: v.equipe || "" } : null; };
// Les vues que je vois : les miennes, celles de mon équipe (ou des équipes que je gère), celles de toute la BU.
function vuesVisibles() {
  return vuesEnregistrees.filter((v) => {
    if (v.portee === "bu") return true;
    if (v.portee === "equipe") return !partageActif() || v.equipe === partage.espace.equipe || gereEquipe(v.equipe || null);
    return !partageActif() || !v.par || v.par === monId();
  }).sort((a, b) => ({ moi: 0, equipe: 1, bu: 2 }[a.portee] - { moi: 0, equipe: 1, bu: 2 }[b.portee]) || String(a.nom).localeCompare(String(b.nom), "fr"));
}
function etatActuelVue(avecCarte, avecCreations) {
  const c = carte.map ? carte.map.getCenter() : null;
  return { filtres: copieProfonde(etat.filtres), zone: copieProfonde(etat.zone), tri: etat.tri,
    carte: avecCarte && c ? { lat: +c.lat.toFixed(5), lon: +c.lng.toFixed(5), z: carte.map.getZoom() } : null,
    creations: avecCreations ? { actif: creations.actif, filtres: copieProfonde(creations.filtres) } : null };
}
async function enregistrerVue() {
  const nom = h("input", { class: "saisie", maxlength: 60, placeholder: "Par exemple : boulangeries de Caen, moins de 6 mois", "aria-label": "Nom de la vue" });
  const gerees = partageActif() ? equipesGerees() : [];
  const portee = h("select", { class: "saisie", "aria-label": "Pour qui" }, h("option", { value: "moi" }, "Pour moi"),
    gerees.map((e) => h("option", { value: "e:" + e.id }, "Pour l'équipe « " + e.nom + " »")),
    partageActif() && monNiveau() === "bu" ? h("option", { value: "bu" }, "Pour toute la BU") : null);
  const garderCarte = h("input", { type: "checkbox", checked: true });
  const garderCrea = h("input", { type: "checkbox", checked: creations.actif || null });
  const ok = await dialogue("Enregistrer la vue", h("div", { style: { display: "grid", gap: "12px" } },
    h("p", { class: "aide" }, descriptionSelection() + "."),
    h("label", { class: "champ" }, h("span", null, "Nom"), nom),
    partageActif() && portee.options.length > 1 ? h("label", { class: "champ" }, h("span", null, "Pour qui"), portee) : null,
    h("label", { class: "ligne", style: { padding: "0" } }, garderCarte, h("span", null, "Revenir aussi à cet endroit de la carte")),
    h("label", { class: "ligne", style: { padding: "0" } }, garderCrea, h("span", null, "Avec les réglages des créations récentes"))),
    [{ texte: "Annuler", valeur: false }, { texte: "Enregistrer", valeur: true, classe: "btn-plein", verifier: () => (nom.value.trim() ? null : "Donnez un nom à la vue.") }]);
  if (!ok) return;
  const p = portee.value, v = Object.assign({ id: nouvelId("w"), nom: nom.value.trim(), portee: p === "moi" ? "moi" : p === "bu" ? "bu" : "equipe", equipe: p.indexOf("e:") === 0 ? p.slice(2) : "",
    par: monId(), parNom: monNom(), le: new Date().toISOString() }, etatActuelVue(garderCarte.checked, garderCrea.checked));
  vuesEnregistrees.push(v);
  enregistrerVues();
  partageNoter("vue", cleVue(v));
  toast("Vue « " + v.nom + " » enregistrée" + (v.portee === "moi" ? "." : v.portee === "bu" ? " pour toute la BU." : " pour l'équipe « " + nomEquipe(v.equipe) + " »."));
  recalculer("vues");
}
function appliquerVue(v) {
  etat.filtres = Object.assign(filtresVides(), copieProfonde(v.filtres || {}));
  etat.zone = v.zone ? copieProfonde(v.zone) : null;
  if (v.tri) etat.tri = v.tri;
  carte.dessinerZone();
  if (v.creations) {
    Object.assign(creations.filtres, v.creations.filtres || {});
    creations.enregistrer();
    if (v.creations.actif !== creations.actif) creations.activer(v.creations.actif);
    else creations.dessiner();
  }
  if (v.carte && carte.map) carte.map.setView([v.carte.lat, v.carte.lon], v.carte.z, { animate: !REDUIT });
  listeMax = 50;
  recalculer("filtres");
  toast("Vue « " + v.nom + " ».");
}
function supprimerVue(v) {
  vuesEnregistrees = vuesEnregistrees.filter((x) => x !== v);
  enregistrerVues();
  partageSupprimer("vue", cleVue(v));
  recalculer("vues");
}
function peutModifierVue(v) { return v.portee === "moi" ? !partageActif() || !v.par || v.par === monId() : gereEquipe(v.portee === "bu" ? null : v.equipe || null); }
// Les vues dans la rangée des filtres rapides : un geste pour revenir à une sélection. Enregistrer se propose quand il y a
// quelque chose à garder : un filtre ou une zone.
function pucesVues(aGarder) {
  const l = vuesVisibles();
  return [l.slice(0, 8).map((v) => h("button", { class: "puce", type: "button", "data-k": "vue:" + v.id, title: v.portee === "moi" ? "Votre vue" : v.portee === "bu" ? "Vue de toute la BU" : "Vue de l'équipe « " + nomEquipe(v.equipe) + " »", onclick: () => appliquerVue(v) },
    icone(v.portee === "moi" ? "etoile" : "groupe"), v.nom)),
  aGarder ? h("button", { class: "puce", type: "button", "data-k": "vue-enregistrer", onclick: enregistrerVue }, icone("plus"), "Enregistrer cette vue") : null,
  l.length ? h("button", { class: "puce", type: "button", "data-k": "vues-gerer", onclick: ouvrirVues }, "Gérer les vues") : null];
}
function ouvrirVues() {
  ouvrirSousVue((el) => {
    const l = vuesVisibles();
    ajouter(el, h("div", { class: "entete-vue" }, h("h2", null, "Vues enregistrées"),
      h("p", { class: "aide" }, "Une vue garde les filtres, la zone, l'endroit de la carte et les réglages des créations récentes. Les vues de l'équipe sont partagées par son encadrement.")));
    if (!l.length) { el.appendChild(h("p", { class: "aide" }, "Aucune vue pour l'instant.")); return; }
    el.appendChild(h("div", { class: "groupe-liste" }, l.map((v) => h("div", { class: "ligne" },
      h("span", { style: { display: "grid", minWidth: "0" } }, h("b", { style: { fontWeight: 600 } }, v.nom),
        h("span", { class: "aide" }, (v.portee === "moi" ? "Pour vous" : v.portee === "bu" ? "Toute la BU" : "Équipe « " + nomEquipe(v.equipe) + " »") + (v.parNom && v.par !== monId() ? ", par " + v.parNom : "") + (v.le ? ", le " + dateTexte(v.le.slice(0, 10)) : ""))),
      h("span", { class: "fin" }, h("button", { class: "btn btn-petit", type: "button", onclick: () => { fermerSousVue(); appliquerVue(v); } }, "Voir"),
        peutModifierVue(v) ? h("button", { class: "btn btn-petit btn-texte btn-danger", type: "button", "aria-label": "Supprimer la vue " + v.nom, onclick: async () => {
          const ok = await dialogue("Supprimer la vue « " + v.nom + " » ?", h("p", null, v.portee === "moi" ? "Elle disparaît de vos appareils." : "Elle disparaît pour toute l'équipe."),
            [{ texte: "Annuler", valeur: false }, { texte: "Supprimer", valeur: true, classe: "btn-danger" }]);
          if (ok) { supprimerVue(v); rafraichirSousVue(); }
        } }, icone("poubelle")) : null)))));
  }, "vues");
}

/* ---------- La recherche en langage courant ----------
   « boulangeries Caen moins de 6 mois avec téléphone » devient des filtres, sans intelligence artificielle :
   des règles simples sur les mots, les communes et les départements connus. Avec « créations », les réglages vont
   à la carte des créations récentes. */
const MOTS_VIDES = new Set(["de", "des", "du", "la", "le", "les", "l", "d", "a", "au", "aux", "en", "et", "sur", "dans", "pour", "par", "qui", "ont", "sont", "un", "une",
  "entreprise", "entreprises", "societe", "societes", "prospect", "prospects", "tous", "toutes", "mes", "mon", "ma", "autour", "pres", "vers", "cote", "ville"]);
const SECTEURS_MOTS = { batiment: "F", btp: "F", construction: "F", artisans: "F", restaurant: "I", restaurants: "I", restauration: "I", hotel: "I", hotels: "I", hotellerie: "I",
  commerce: "G", commerces: "G", magasin: "G", magasins: "G", boutique: "G", boutiques: "G", garage: "G", garages: "G", transport: "H", transports: "H", taxi: "H", taxis: "H",
  informatique: "J", numerique: "J", immobilier: "L", immobiliere: "L", sante: "Q", medical: "Q", medecin: "Q", medecins: "Q", infirmier: "Q", enseignement: "P", formation: "P",
  agriculture: "A", agricole: "A", industrie: "C", industriel: "C", conseil: "M", juridique: "M", avocat: "M", avocats: "M", architecte: "M", nettoyage: "N", securite: "N" };
function interpreterRecherche(texte) {
  let q = " " + normaliser(texte).replace(/[’']/g, " ").replace(/[,;.!?]/g, " ") + " ";
  const f = {}, morceaux = [];
  const prendre = (re, fn) => { const m = re.exec(q); if (m) { q = q.replace(m[0], " "); fn(m); } };
  const creationsVisees = /\b(creations?|nouvelles entreprises|jeunes entreprises)\b/.test(q);
  q = q.replace(/\b(creations? recentes?|creations?|nouvelles entreprises|jeunes entreprises)\b/g, " ");
  prendre(/\b(?:(?:creees?|crees?)\s+)?(?:il y a\s+|depuis\s+|de\s+)?moins (?:de|d)\s+(\d{1,2})\s*(mois|ans?)\b/, (m) => {
    const mois = Number(m[1]) * (m[2].indexOf("an") === 0 ? 12 : 1);
    if (mois > 0 && mois <= 48) { f.age = mois; morceaux.push("moins de " + (m[2].indexOf("an") === 0 ? pluriel(Number(m[1]), "an") : m[1] + " mois")); }
  });
  prendre(/\bsans (?:telephone|tel|numero)\b/, () => { f.coord = "sanstel"; morceaux.push("sans téléphone"); });
  prendre(/\b(?:avec )?(?:un |le )?(?:telephone|tel|numero)\b/, () => { f.coord = "tel"; morceaux.push("avec téléphone"); });
  prendre(/\bavec (?:un )?contact\b/, () => { f.coord = "contact"; morceaux.push("avec un contact"); });
  prendre(/\b(?:en )?priorite haute\b|\bhaute priorite\b/, () => { f.niveau = "haute"; morceaux.push("priorité haute"); });
  prendre(/\bjamais appeles?\b|\bpas encore appeles?\b|\ba appeler\b/, () => { f.statuts = [""]; morceaux.push("jamais appelés"); });
  prendre(/\ba rappeler\b|\brappels?\b/, () => { f.statuts = ["rappeler"]; morceaux.push("à rappeler"); });
  prendre(/\bpas joignables?\b|\binjoignables?\b/, () => { f.statuts = ["injoignable"]; morceaux.push("pas joignables"); });
  prendre(/\bsans salaries?\b/, () => { f.effectifs = ["0"]; morceaux.push("sans salarié"); });
  prendre(/\b(?:avec (?:des )?)?(?:salaries|employeurs?|qui emploient)\b/, () => { f.effectifs = ["1-9", "10-49", "50+"]; f.salaries = true; morceaux.push("avec des salariés"); });
  prendre(/\b(?:attribues? a moi|mes prospects|pour moi)\b/, () => { f.responsable = "moi"; morceaux.push("attribués à vous"); });
  prendre(/\b(?:avec un )?signal(?:aux)?(?: recents?)?\b|\bont demenage\b|\bdemenagements?\b/, () => { f.signaux = true; morceaux.push("avec un signal récent"); });
  prendre(/\bnouvelles\b/, () => { f.nouvelles = true; morceaux.push("nouvelles"); });
  // Un département : son nom, ou son numéro (« dans le 14 », « (14) »).
  const noms = Object.entries(DEPARTEMENTS).map(([c, n]) => [c, " " + normaliser(n).replace(/-/g, " ") + " "]).sort((a, b) => b[1].length - a[1].length);
  q = q.replace(/-/g, " ");
  for (const [c, n] of noms) if (q.includes(n)) { q = q.replace(n, " "); f.departements = [c]; morceaux.push(DEPARTEMENTS[c]); break; }
  if (!f.departements) prendre(/\b(?:departement|dans le|le|du)\s+(\d{2}|2a|2b|97[1-6])\b|\((\d{2}|2a|2b)\)/, (m) => { const c = (m[1] || m[2]).toUpperCase(); if (DEPARTEMENTS[c]) { f.departements = [c]; morceaux.push(DEPARTEMENTS[c]); } });
  // Une commune des prospects : son nom entier, ou son premier mot quand il est assez parlant (« Cherbourg » pour
  // Cherbourg-en-Cotentin) ; la plus longue trouvée dans la phrase l'emporte.
  const communes = new Map();
  etat.prospects.forEach((p) => {
    if (!p.ville) return;
    const entier = normaliser(p.ville).replace(/-/g, " "), premier = entier.split(" ")[0];
    [entier].concat(premier.length >= 5 && premier !== entier && !/^(saint|sainte|le|la|les)$/.test(premier) ? [premier] : []).forEach((n) => {
      const k = " " + n + " ";
      if (!communes.has(k)) communes.set(k, { nom: p.ville, cles: new Set() });
      communes.get(k).cles.add(p.cleCommune);
    });
  });
  const trouvee = Array.from(communes.keys()).filter((n) => n.trim().length >= 3 && q.includes(n)).sort((a, b) => b.length - a.length)[0];
  if (trouvee) { q = q.replace(trouvee, " "); f.communes = Array.from(communes.get(trouvee).cles); morceaux.push(communes.get(trouvee).nom); }
  // Le reste : un secteur connu, sinon des mots cherchés dans le nom et l'activité (au singulier).
  const reste = q.split(" ").filter((m) => m && !MOTS_VIDES.has(m) && m.length >= 3);
  const mots = [];
  reste.forEach((m) => {
    if (SECTEURS_MOTS[m] && !f.sections) { f.sections = [SECTEURS_MOTS[m]]; morceaux.push(SECTIONS[SECTEURS_MOTS[m]]); return; }
    mots.push(m.length > 4 && /[sx]$/.test(m) ? m.slice(0, -1) : m);   // boulangeries, restaurants, bureaux : au singulier
  });
  if (mots.length) { f.texte = mots.join(" "); morceaux.unshift(mots.join(" ")); }
  return { filtres: f, morceaux, creations: creationsVisees, compris: morceaux.length > 0 };
}
// Les filtres compris, appliqués aux prospects (le nombre se calcule sans rien changer).
function filtresDeRecherche(r) {
  const f = filtresVides(), x = r.filtres;
  ["texte", "age", "coord", "niveau", "statuts", "effectifs", "departements", "communes", "sections", "responsable"].forEach((k) => { if (x[k] !== undefined) f[k] = copieProfonde(x[k]); });
  return f;
}
function compterAvec(filtres) {
  const avant = etat.filtres;
  etat.filtres = filtres;
  try { return etat.prospects.filter(passe).length; } finally { etat.filtres = avant; }
}
function appliquerRecherche(r) {
  if (r.creations) {
    const x = r.filtres, cf = creations.filtres;
    Object.assign(cf, { nouvelles: !!x.nouvelles, salaries: !!x.salaries || (x.effectifs && x.effectifs[0] !== "0") || false, signaux: !!x.signaux,
      section: x.sections ? x.sections[0] : "", dep: x.departements ? x.departements[0] : "", age: x.age || 0 });
    creations.enregistrer();
    (creations.actif ? Promise.resolve() : creations.activer(true)).then(() => {
      const d = cf.dep && creations.deps ? creations.deps.find((y) => y.code === cf.dep) : null;
      if (d) carte.map.flyToBounds(d.boite, Object.assign({ duration: REDUIT ? 0 : .8 }, carte.marges()));
      creations.dessiner();
      ouvrirCreations();
    });
    toast("Créations récentes : " + r.morceaux.join(", ") + ".");
    return;
  }
  etat.filtres = filtresDeRecherche(r);
  listeMax = 50;
  montrerOnglet("prospects");
  recalculer("filtres");
  const l = etat.prospects.filter(passe);
  if (l.some((p) => p.lat !== null)) carte.cadrer(l);
}
