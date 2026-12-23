/* Le démarrage : l'accueil, l'import des fichiers (prospects et rendez-vous), le placement sur la carte, le menu,
   l'apparence, la recherche rapide, la feuille glissante sur téléphone. Tout est réservé aux membres d'un espace. */

/* ---------- La feuille glissante (téléphone et tablette) ---------- */
const feuille = {
  position: "moitie", avant: "",
  actif() { return window.matchMedia && window.matchMedia("(max-width: 1000px)").matches; },
  hauteurs() {
    const p = $("#panneau"), H = p.offsetHeight, vh = window.innerHeight;
    // En bas, il reste la poignée et le titre ; au milieu, un peu moins de la moitié de l'écran, barre du bas comprise.
    return { bas: Math.max(0, H - 74), moitie: Math.max(0, H - Math.round(vh * .46)), haut: 0 };
  },
  // Un détail la monte en entier ; refermé, elle revient où elle était, sauf si on l'a déplacée entre-temps.
  ouvrirEnGrand() { if (!this.actif() || this.position === "haut") return; const avant = this.position; this.monter("haut"); this.avant = avant || "moitie"; },
  refermer() { if (!this.avant) return; const p = this.avant; this.position = ""; this.monter(p); },
  monter(pos, instantane) {
    this.avant = "";
    if (!this.actif()) { $("#panneau").style.removeProperty("--feuille"); return; }
    if (pos === "moitie" && this.position === "haut") return;
    this.position = pos;
    $("#app").dataset.feuille = pos;
    const p = $("#panneau");
    if (instantane) p.classList.add("glisse");
    p.style.setProperty("--feuille", this.hauteurs()[pos] + "px");
    if (instantane) requestAnimationFrame(() => p.classList.remove("glisse"));
  },
  // Montrer la carte : la feuille redescend à mi-hauteur, même si on l'avait montée.
  voirCarte() { if (!this.actif() || this.position === "bas") return; this.position = ""; this.monter("moitie"); },
  preparer() {
    const p = $("#panneau");
    let depart = null;
    $("#i-lieu").addEventListener("focus", () => { if (this.actif()) { this.position = ""; this.monter("bas"); } });
    const prise = [$("#poignee"), $("#panneau-tete")];
    const bas = (e) => {
      if (!this.actif() || (e.target.closest("button, input, a, select") && e.currentTarget !== $("#poignee"))) return;
      const y = this.hauteurs()[this.position] || 0;
      depart = { y0: e.clientY, y, t: performance.now(), id: e.pointerId, el: e.currentTarget };
      p.classList.add("glisse");
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (er) { /* rien */ }
    };
    const bouge = (e) => {
      if (!depart || e.pointerId !== depart.id) return;
      p.style.setProperty("--feuille", Math.max(0, depart.y + e.clientY - depart.y0) + "px");
    };
    const haut = (e) => {
      if (!depart || e.pointerId !== depart.id) return;
      const dy = e.clientY - depart.y0, v = dy / Math.max(1, performance.now() - depart.t);
      const y = Math.max(0, depart.y + dy), el = depart.el;
      depart = null;
      p.classList.remove("glisse");
      const hs = this.hauteurs();
      let cible;
      if (Math.abs(v) > .6) cible = v < 0 ? (this.position === "bas" ? "moitie" : "haut") : (this.position === "haut" ? "moitie" : "bas");
      else cible = Object.keys(hs).sort((a, b) => Math.abs(hs[a] - y) - Math.abs(hs[b] - y))[0];
      if (Math.abs(dy) < 6 && el === $("#poignee")) cible = this.position === "bas" ? "moitie" : this.position === "moitie" ? "haut" : "moitie";
      this.position = "";
      this.monter(cible || "moitie");
    };
    prise.forEach((el) => { el.addEventListener("pointerdown", bas); el.addEventListener("pointermove", bouge); el.addEventListener("pointerup", haut); el.addEventListener("pointercancel", haut); });
    // Faire défiler le contenu d'une feuille à mi-hauteur la monte en entier, comme dans une app de cartes.
    $$(".vue, .sous-vue").forEach((v) => v.addEventListener("scroll", () => { if (this.actif() && this.position !== "haut" && v.scrollTop > 4) this.monter("haut"); }, { passive: true }));
    window.addEventListener("resize", plusTard(() => this.monter(this.position || "moitie", true), 150));
  }
};

/* ---------- L'import : des prospects, des rendez-vous, ou les deux ---------- */
let importEnCours = false;
async function importer(fichiers) {
  if (!partageActif()) { toast("Connectez-vous pour importer des fichiers.", "erreur"); return; }
  fichiers = Array.from(fichiers || []);
  const sauvegardes = fichiers.filter((f) => /\.json$/i.test(f.name));
  if (sauvegardes.length) { await restaurerFichier(sauvegardes[0]); fichiers = fichiers.filter((f) => !sauvegardes.includes(f)); if (!fichiers.length) return; }
  const agendas = fichiers.filter((f) => /\.ics$/i.test(f.name));
  fichiers = fichiers.filter((f) => /\.(xlsx|xlsm|csv|txt)$/i.test(f.name));
  if (agendas.length) { for (const f of agendas) await importerFichierIcs(f); if (!fichiers.length) return; }
  if (!fichiers.length) { toast("Choisissez des fichiers Excel (.xlsx), CSV ou des agendas Outlook (.ics).", "erreur"); return; }
  if (importEnCours) return;
  importEnCours = true;
  const bouton = $("#b-importer");
  chargement(bouton, true);
  aura.debut();
  let total = 0, ajoutes = 0, completes = 0, rdvAjoutes = 0, rdvMajs = 0;
  const erreurs = [];
  try {
    for (const fichier of fichiers) {
      try {
        const feuilles = await lireFichier(fichier);
        const deRdv = feuilles.filter((f) => enteteRdv(f));
        const deProspects = feuilles.filter((f) => !deRdv.includes(f) && enteteProspects(f));
        if (!deRdv.length && !deProspects.length) { erreurs.push(fichier.name + " : aucune colonne reconnue. Pour des prospects, il faut au moins le nom et une adresse, une ville ou un code postal ; pour des rendez-vous, une date, une heure et l'entreprise ou l'adresse."); continue; }
        if (deRdv.length) { const r = importerRdvs(rdvsDuFichier(deRdv, fichier.name)); rdvAjoutes += r.ajoutes; rdvMajs += r.majs; }
        if (deProspects.length) {
          let choisies = null;
          if (deProspects.length > 1) {
            const cases = deProspects.map((f) => h("label", { class: "ligne" }, h("input", { type: "checkbox", checked: true, value: f.nom }), h("span", null, f.nom), h("span", { class: "fin" }, pluriel(Math.max(0, f.lignes.length - 1), "ligne"))));
            const ok = await dialogue("Quels onglets importer ?", h("div", { style: { display: "grid", gap: "10px" } }, h("p", { class: "aide" }, fichier.name + " contient plusieurs listes de prospects."), h("div", { class: "groupe-liste" }, cases)),
              [{ texte: "Annuler", valeur: false }, { texte: "Importer", valeur: true, classe: "btn-plein" }]);
            if (!ok) continue;
            choisies = cases.map((c) => $("input", c)).filter((i) => i.checked).map((i) => i.value);
          }
          const liste = prospectsDuFichier(deProspects, fichier.name, choisies);
          const r = fusionner(liste);
          total += liste.length; ajoutes += r.ajoutes; completes += r.completes;
          noterImport({ nom: fichier.name, lignes: liste.length, ajoutes: r.ajoutes, resume: resumeRecherche(feuilles) });
        } else noterImport({ nom: fichier.name, lignes: 0, ajoutes: 0, resume: "Rendez-vous" });
      } catch (e) {
        erreurs.push(fichier.name + " : " + (e && e.message ? e.message : "lecture impossible."));
      }
    }
    await enregistrerTout();
  } finally {
    importEnCours = false;
    chargement(bouton, false);
    aura.fin();
  }
  erreurs.forEach((e) => toast(e, "erreur"));
  if (!total && !rdvAjoutes && !rdvMajs) return;
  if (total) toast(pluriel(total, "ligne lue", "lignes lues") + " : " + pluriel(ajoutes, "nouveau prospect", "nouveaux prospects") + (completes ? ", " + pluriel(completes, "fiche complétée", "fiches complétées") : "") + ".");
  if (rdvAjoutes || rdvMajs) toast(pluriel(rdvAjoutes, "rendez-vous ajouté", "rendez-vous ajoutés") + (rdvMajs ? ", " + pluriel(rdvMajs, "mis à jour", "mis à jour") : "") + " dans l'agenda.");
  ouvrirApp(!!total);
  if (!total) montrerOnglet("agenda");
  placerManquants();
  placerRdvs();
  if (partageActif()) partageEnvoyer();
}
function noterImport(x) {
  const i = Object.assign({ id: nouvelId("i"), le: new Date().toISOString(), par: monNom() }, x);
  etat.imports.push(i);
  partageNoter("import", i.id);
  return i;
}

// Placer sur la carte ce que le fichier ne place pas (anciens exports, autres fichiers), avec le géocodage de l'IGN.
// D'abord le centre de chaque commune (une requête par commune) : la carte est utilisable tout de suite.
// Ensuite chaque adresse, cinq à la fois, en tâche de fond ; le cache garde tout, une reprise repart d'où elle en était.
let placement = null;
async function placerManquants() {
  if (placement) return;
  const sansPosition = etat.prospects.filter((p) => p.lat === null && !p.geoEchec && (p.adresse || p.cp || p.ville));
  const aPreciser = () => etat.prospects.filter((p) => p.geo === "commune" && p.adresse && !p.adresseEchec);
  if (!sansPosition.length && !aPreciser().length) return;
  const cache = (await stock.lire("geocache")) || {};
  placement = { etape: "communes", fait: 0, total: 0, arret: false, places: 0, precises: 0 };
  const suivi = h("div", { class: "toast progres", role: "status", style: { pointerEvents: "auto", minWidth: "290px" } });
  const majSuivi = () => {
    vider(suivi);
    ajouter(suivi, [h("span", null, (placement.etape === "communes" ? "Placement des communes : " : "Adresses précisées : ") + fmt.format(placement.fait) + " sur " + fmt.format(placement.total)),
      h("div", { class: "piste" }, h("i", { style: { transform: "scaleX(" + (placement.total ? placement.fait / placement.total : 1) + ")" } })),
      h("button", { class: "btn btn-petit", type: "button", onclick: () => { placement.arret = true; } }, "Arrêter")]);
  };
  $("#toasts").appendChild(suivi);
  anim.entree(suivi, { y: 12 });
  aura.debut();
  let derniereMaj = 0, depuisSauvegarde = 0;
  const sauver = async (force) => { if (force || depuisSauvegarde >= 400) { depuisSauvegarde = 0; await stock.ecrire("geocache", cache); } };
  const parallele = async (liste, fn) => {
    let i = 0;
    const travail = async () => { while (i < liste.length && !placement.arret) { const x = liste[i++]; await fn(x); placement.fait++; depuisSauvegarde++;
      if (performance.now() - derniereMaj > 600) { derniereMaj = performance.now(); majSuivi(); await sauver(false); } } };
    await Promise.all([travail(), travail(), travail(), travail(), travail()]);
  };
  try {
    // 1. Les communes.
    const communes = new Map();
    sansPosition.forEach((p) => { const k = "c|" + normaliser(p.cp + "|" + p.ville); if (!communes.has(k)) communes.set(k, []); communes.get(k).push(p); });
    placement.total = communes.size; majSuivi();
    await parallele(Array.from(communes.entries()), async ([cle, liste]) => {
      let r = cache[cle];
      if (r === undefined) { try { r = await geocoderCommune(liste[0].cp, liste[0].ville); } catch (e) { r = undefined; } if (r !== undefined) cache[cle] = r; }
      liste.forEach((p) => {
        if (r) { p.lat = r.lat; p.lon = r.lon; p.geo = "commune"; if (!p.insee && r.insee) { p.insee = r.insee; enrichir(p); } placement.places++; partageNoter("prospect", p.id, ["lat", "lon", "geo", "insee"]); }
        else if (r === null && !p.adresse) { p.geoEchec = true; partageNoter("prospect", p.id, ["geoEchec"]); }
      });
    });
    if (placement.places) {
      marquerPrioritaires();
      carte.construirePoints();
      recalculer("placement");
      if (!etat.zone) carte.cadrer(etat.prospects);
      toast(pluriel(placement.places, "prospect placé", "prospects placés") + " sur la carte, au centre de leur commune. Les adresses se précisent.");
    }
    // 2. Les adresses.
    if (!placement.arret) {
      const liste = aPreciser();
      placement.etape = "adresses"; placement.fait = 0; placement.total = liste.length; majSuivi();
      let lot = 0;
      await parallele(liste, async (p) => {
        const cle = "a|" + normaliser([p.adresse, p.cp, p.ville].join("|"));
        let r = cache[cle];
        if (r === undefined) { try { r = await geocoderAdresse(p); } catch (e) { r = undefined; } if (r !== undefined) cache[cle] = r; }
        if (r) {
          p.lat = r.lat; p.lon = r.lon; p.geo = "adresse"; placement.precises++;
          partageNoter("prospect", p.id, ["lat", "lon", "geo"]);
          const mk = carte.points.get(p.id);
          if (mk) mk.setLatLng([p.lat, p.lon]);
          if (++lot >= 300) { lot = 0; recalculer("placement"); }
        } else if (r === null) { p.adresseEchec = true; partageNoter("prospect", p.id, ["adresseEchec"]); }
      });
    }
  } finally { aura.fin(); }
  anim.sortie(suivi, { y: 8 }).then(() => suivi.remove());
  const arrete = placement.arret, restants = aPreciser().length, sansLieu = etat.prospects.filter((p) => p.lat === null).length, precises = placement.precises;
  placement = null;
  marquerPrioritaires();
  await sauver(true);
  await enregistrerTout();
  carte.construirePoints();
  recalculer("placement");
  if (precises) toast(pluriel(precises, "adresse précisée", "adresses précisées") + " sur la carte"
    + (arrete && restants ? ", " + fmt.format(restants) + " restent au centre de leur commune (relancez depuis le menu)" : "") + ".");
  if (sansLieu) toast(pluriel(sansLieu, "prospect reste", "prospects restent") + " hors de la carte : commune introuvable.");
}

/* ---------- L'outil ---------- */
let appPrete = false;
function ouvrirApp(vague) {
  if (!partageActif()) { montrerAccueil(); return; }
  const acc = $("#accueil"), app = $("#app");
  if (scene.quitter) { scene.quitter(); scene.quitter = null; }
  if (!appPrete) {
    app.hidden = false;
    carte.init();
    affichage.preparer();
    densite.preparer();
    creations.pret = creations.preparer();
    preparerOnglets();
    preparerRechercheLieu();
    feuille.preparer();
    $$(".outils-zone button").forEach((b) => {
      const t = { rayon: ["rayon", "Rayon"], temps: ["temps", "Temps de route"], lasso: ["lasso", "Lasso"] }[b.dataset.zone];
      ajouter(b, [icone(t[0]), h("span", null, t[1])]);
      b.addEventListener("click", () => { carte.choisirOutil(b.dataset.zone); if (carte.outil) feuille.monter("bas"); });
    });
    carte.map.on("dragstart", () => { if (feuille.actif() && feuille.position !== "bas") feuille.monter("bas"); });
    quandChange(majVues);
    appPrete = true;
    app.dataset.espace = ongletActuel;
    ONGLETS.forEach(([o]) => { const b = $("#o-" + o); if (o === ongletActuel) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); $("#v-" + o).hidden = o !== ongletActuel; });
    carte.attenuer(ongletActuel === "agenda" || ongletActuel === "aujourdhui");
  } else app.hidden = false;
  if (!acc.hidden) anim.sortie(acc, { duree: .25 }).then(() => { acc.hidden = true; });
  carte.lireCouleurs();
  carte.construirePoints();
  carte.legende();
  requestAnimationFrame(() => {
    carte.map.invalidateSize();
    feuille.monter("moitie", true);
    poserPage();
    majSelectionPerimetre();
    etat.selection = etat.prospects.filter(passe); trier(etat.selection);
    // La carte s'ouvre sur le périmètre en cours (la France pour toute la BU), sinon sur les prospects.
    const cadre = cadreDuPerimetre();
    if (cadre) carte.map.fitBounds(cadre, carte.marges());
    else if (etat.prospects.some((p) => p.lat !== null)) {
      const b = L.latLngBounds(etat.prospects.filter((p) => p.lat !== null).map((p) => [p.lat, p.lon]));
      carte.map.fitBounds(b.pad(.08), carte.marges());
    }
    setTimeout(() => carte.afficherSelection(!!vague), 60);
    ecouteurs.forEach((fn) => fn(new Set(["ouverture"])));
  });
}
function majVues(raisons) {
  const r = (x) => raisons.has(x);
  if (!r("ouverture")) carte.afficherSelection(false);
  if (r("etat") || r("placement") || r("campagnes") || r("ouverture") || r("priorites")) carte.recolorer(); else carte.legende();
  const sel = etat.selection, c = $("#compteur");
  vider(c);
  ajouter(c, [h("b", null, fmt.format(sel.length)), sel.length > 1 ? " prospects" : " prospect", ", ", h("b", null, fmt.format(sel.filter((p) => p.tel).length)), " avec téléphone"]);
  if (r("zone") || r("filtres")) anim.eclat(c);
  if (!$("#b-importer").firstChild) $("#b-importer").replaceChildren(icone("importer"));
  if (r("ouverture")) rendreOnglet(true); else rafraichirOnglet();
  rafraichirSousVue();
  reglageZone();
}

/* ---------- L'apparence ---------- */
const THEMES = [["auto", "automatique"], ["light", "claire"], ["dark", "sombre"]];
let theme = "auto";
function appliquerTheme(t) {
  theme = THEMES.some((x) => x[0] === t) ? t : "auto";
  document.documentElement.dataset.theme = theme;
  const meta = $("meta[name=theme-color]");
  if (meta) meta.setAttribute("content", theme === "light" ? "#f5f5f7" : "#000000");
  if (appPrete) { carte.lireCouleurs(); carte.recolorer(); dessinerPerimetres(); agendaUi.dessine = ""; rendreOnglet(false); }
}

/* ---------- Le menu ---------- */
function ouvrirMenu() {
  const m = $("#menu"), b = $("#b-menu");
  // Un menu en train de se fermer compte comme fermé : le bouton le rouvre aussitôt.
  if (!m.hidden && m.dataset.ferme !== "1") { fermerMenu(); return; }
  m.dataset.ferme = "";
  vider(m);
  const item = (ic, texte, fn) => h("button", { type: "button", role: "menuitem", onclick: () => { fermerMenu(); fn(); } }, icone(ic), texte);
  const t = THEMES.findIndex((x) => x[0] === theme);
  const nn = nonLues(), nm = messagesNonLus();
  ajouter(m, [
    partage.espace && !GRAND.matches ? item("cloche", "Notifications" + (nn ? " (" + fmt.format(nn) + ")" : ""), () => ouvrirNotifications()) : null,
    partage.espace && !GRAND.matches ? item("bulle", "Messages" + (nm ? " (" + fmt.format(nm) + ")" : ""), () => ouvrirMessages()) : null,
    partage.espace && !GRAND.matches ? h("hr") : null,
    item("groupe", partage.espace ? "Espace d'équipe : " + partage.espace.nom : "Partager avec l'équipe", () => ouvrirEspace()),
    partage.espace ? item("horloge", "Activité de l'équipe", () => ouvrirActivite()) : null,
    partage.espace ? item("groupe", "Organisation : régions, équipes, postes", () => ouvrirOrganisation()) : null,
    h("hr"),
    item("importer", "Importer des fichiers", () => $("#f-import").click()),
    item("exporter", "Exporter la sélection (Excel)", () => exporterSelection()),
    etat.rdvs.length ? item("calendrier", "Exporter l'agenda (Excel)", () => exporterAgenda()) : null,
    h("hr"),
    item("groupe", "L'équipe", () => ouvrirEquipe()),
    estGerant() ? item("graphique", "Objectifs du mois", () => ouvrirObjectifs()) : null,
    item("copier", "Copie pour le CRM", () => ouvrirModeleCrm()),
    item("etoile", etat.prioritaires ? "Communes prioritaires (" + fmt.format(etat.prioritaires.codes.length) + ")" : "Ajouter des communes prioritaires", () => listeAnnexe("prioritaires")),
    item("croix", etat.exclusions ? "Liste d'exclusion (" + fmt.format(etat.exclusions.sirens.length + etat.exclusions.sirets.length + etat.exclusions.noms.length) + ")" : "Ajouter une liste d'exclusion", () => listeAnnexe("exclusions")),
    extractionDisponible ? item("importer", "Reprendre la dernière extraction", importerExtraction) : null,
    item("fiche", "Fichiers importés", () => historique()),
    item("sauvegarde", "Sauvegarder toutes les données", () => sauvegarderTout()),
    item("importer", "Restaurer une sauvegarde", () => restaurerSauvegarde()),
    etat.prospects.some((p) => (p.lat === null && !p.geoEchec) || (p.geo === "commune" && p.adresse && !p.adresseEchec)) ? item("position", "Placer et préciser les adresses", () => placerManquants()) : null,
    h("hr"),
    item("reglages", "Apparence : " + THEMES[t][1], () => { const s = THEMES[(t + 1) % THEMES.length][0]; appliquerTheme(s); stock.ecrire("theme", s); toast("Apparence " + THEMES[(t + 1) % THEMES.length][1] + "."); }),
    item("recherche", "Recherche rapide (Ctrl K)", () => ouvrirPalette()),
    item("poubelle", "Effacer les données de cet appareil", () => effacerTout()),
    h("hr"),
    h("p", { class: "signature" }, NOM_OUTIL + ". " + SIGNATURE + ".")
  ]);
  const r = b.getBoundingClientRect();
  m.style.left = Math.round(Math.max(12, Math.min(window.innerWidth - 312, r.right - 300))) + "px";
  m.hidden = false; b.setAttribute("aria-expanded", "true");
  // Le menu tient dans l'écran : sous le bouton s'il y a la place, sinon remonté, et il défile s'il est trop long.
  const haut = Math.min(m.scrollHeight, window.innerHeight - 24);
  m.style.top = Math.round(Math.max(12, Math.min(r.bottom + 8, window.innerHeight - haut - 12))) + "px";
  anim.entree(m, { y: -6, echelle: .98 });
  const premier = $("button", m); if (premier) premier.focus();
  setTimeout(() => document.addEventListener("click", fermerMenuDehors), 0);
}
function fermerMenuDehors(e) { if (!$("#menu").contains(e.target) && !$("#b-menu").contains(e.target)) fermerMenu(); }
function fermerMenu() {
  const m = $("#menu");
  document.removeEventListener("click", fermerMenuDehors);
  if (m.hidden || m.dataset.ferme === "1") return;
  m.dataset.ferme = "1";
  $("#b-menu").setAttribute("aria-expanded", "false");
  anim.sortie(m, { y: -4 }).then(() => { if (m.dataset.ferme === "1") m.hidden = true; });
}

// Une liste annexe : des communes à travailler d'abord, ou des entreprises à ne pas appeler.
async function listeAnnexe(type) {
  const prio = type === "prioritaires";
  if (reserveEncadrement(prio ? "Les communes prioritaires" : "La liste d'exclusion")) return;
  const actuelle = etat[type];
  const choix = await dialogue(prio ? "Communes prioritaires" : "Liste d'exclusion",
    h("div", { style: { display: "grid", gap: "10px" } },
      h("p", null, prio ? "Un fichier Excel ou CSV avec une colonne de codes INSEE de communes (par exemple une liste de zones à conquérir). Leurs prospects gagnent en priorité et se filtrent d'un geste."
        : "Un fichier Excel ou CSV de clients, de prospects déjà suivis ou d'entreprises qui ne veulent plus être appelées. Gonyali les reconnaît par SIREN, SIRET, ou par nom et code postal, et les retire des listes."),
      actuelle ? h("p", { class: "aide" }, "Liste actuelle : " + actuelle.nom + ".") : null),
    [actuelle ? { texte: "Retirer la liste", valeur: "retirer", classe: "btn-danger" } : null, { texte: "Annuler", valeur: null }, { texte: "Choisir un fichier", valeur: "choisir", classe: "btn-plein" }]);
  if (choix === "retirer") {
    etat[type] = null;
    if (prio) { etat.filtres.prioritaires = false; marquerPrioritaires(); }
    partageNoter("liste", type);
    await enregistrerTout(); recalculer("etat"); toast("Liste retirée."); return;
  }
  if (choix !== "choisir") return;
  const entree = $("#f-liste");
  entree.value = "";
  entree.onchange = async () => {
    const f = entree.files[0];
    if (!f) return;
    try {
      const feuilles = await lireFichier(f);
      if (prio) {
        const codes = codesInseeDe(feuilles);
        if (!codes.length) { toast("Aucun code INSEE de commune trouvé dans ce fichier.", "erreur"); return; }
        etat.prioritaires = { nom: f.name, codes };
        marquerPrioritaires();
        toast(pluriel(codes.length, "commune prioritaire", "communes prioritaires") + ", " + pluriel(etat.prospects.filter((p) => p.prioritaire).length, "prospect concerné", "prospects concernés") + ".");
      } else {
        const x = exclusionsDe(feuilles);
        const n = x.sirens.length + x.sirets.length + x.noms.length;
        if (!n) { toast("Aucune entreprise reconnue dans ce fichier (SIREN, SIRET ou nom).", "erreur"); return; }
        etat.exclusions = Object.assign({ nom: f.name }, x);
        toast(pluriel(etat.prospects.filter(exclu).length, "prospect exclu", "prospects exclus") + " des listes grâce à " + f.name + ".");
      }
      partageNoter("liste", type);
      await enregistrerTout();
      recalculer("etat");
    } catch (e) { toast(f.name + " : " + e.message, "erreur"); }
  };
  entree.click();
}
function historique() {
  const l = etat.imports.slice().reverse();
  dialogue("Fichiers importés", h("div", { style: { display: "grid", gap: "10px" } },
    l.length ? h("div", { class: "groupe-liste" }, l.map((x) => h("div", { class: "ligne", style: { display: "grid", gap: "2px" } }, h("b", { style: { fontWeight: 600 } }, x.nom),
      h("span", { class: "aide" }, (x.lignes ? pluriel(x.lignes, "ligne") + ", " + pluriel(x.ajoutes, "nouveau prospect", "nouveaux prospects") + ", " : "") + "le " + dateTexte(x.le.slice(0, 10)) + (x.resume ? ". " + x.resume : ""))))) : h("p", null, "Aucun fichier pour l'instant."),
    h("p", { class: "aide" }, "Au total : " + pluriel(etat.prospects.length, "prospect") + ", dont " + fmt.format(etat.prospects.filter((p) => p.lat !== null).length) + " sur la carte, et " + pluriel(etat.rdvs.length, "rendez-vous", "rendez-vous") + " dans l'agenda.")));
}
async function effacerTout() {
  const ok = await dialogue("Effacer les données de cet appareil ?", h("p", null, "Les données de l'espace « " + partage.espace.nom + " » restent dans l'espace : elles reviennent sur cet appareil dans la foulée. Utile si l'appareil affiche des données incohérentes."),
    [{ texte: "Annuler", valeur: false }, { texte: "Effacer et recharger", valeur: true, classe: "btn-danger" }]);
  if (!ok) return;
  await toutEffacer(true);
  location.reload();
}

/* ---------- La recherche rapide (Ctrl K ou ⌘ K) ---------- */
let paletteOuverte = false;
function ouvrirPalette() {
  const pal = $("#palette"), v = $("#voile");
  if (!appPrete || !partageActif() || paletteOuverte) return;
  paletteOuverte = true;
  vider(pal);
  const champ = h("input", { type: "search", placeholder: "Un prospect, une action, ou « boulangeries Caen moins de 6 mois »", "aria-label": "Recherche rapide" });
  const ul = h("ul", { role: "listbox" });
  let choix = [], i = 0;
  // Une action qui se lit sur la carte y ramène d'abord.
  const surLaCarte = (fn) => () => { if ($("#app").dataset.page === "oui" || !$("#tableau").hidden) montrerOnglet("prospects"); fn(); };
  const actions = [
    estGerant() ? ["Lancer une campagne avec la sélection", "telephone", () => nouvelleCampagne()] : ["Appeler la sélection", "telephone", () => appelerSelection()], ["Ajouter un rendez-vous", "calendrier", () => { montrerOnglet("agenda"); ouvrirPriseRdv(null, {}); }],
    ["La page du jour", "soleil", () => montrerOnglet("aujourdhui")], ["Autour de moi", "viser", () => ouvrirTerrain()], ["Densité sur la carte", "hexagone", () => densite.activer(!densite.actif)], ["Voir l'agenda", "calendrier", () => montrerOnglet("agenda")], ["Voir les campagnes", "telephone", () => montrerOnglet("phoning")],
    ["Importer des fichiers", "importer", () => $("#f-import").click()], ["Exporter la sélection", "exporter", () => exporterSelection()],
    ["Tracer un rayon", "rayon", surLaCarte(() => carte.choisirOutil("rayon"))], ["Zone en temps de route", "temps", surLaCarte(() => carte.choisirOutil("temps"))], ["Tracer au lasso", "lasso", surLaCarte(() => carte.choisirOutil("lasso"))],
    ["Effacer la zone", "croix", () => carte.effacerZone()], ["Découper en secteurs", "groupe", () => { montrerOnglet("prospects"); ouvrirSecteurs(); }],
    ["L'équipe", "groupe", () => ouvrirEquipe()], ["Tous les filtres", "filtre", () => { montrerOnglet("prospects"); ouvrirFiltres(); }], GRAND.matches ? ["Tableau des prospects", "liste", () => { montrerOnglet("prospects"); ouvrirTableau(); }] : null,
    ["Espace d'équipe", "groupe", () => ouvrirEspace()], ["Organisation de l'espace", "groupe", () => ouvrirOrganisation()], ["Copie pour le CRM", "copier", () => ouvrirModeleCrm()], ["Pilotage", "graphique", () => montrerOnglet("pilotage")], ["Messages", "bulle", () => ouvrirMessages()], ["Notifications", "cloche", () => ouvrirNotifications()], ["Suivi des affaires", "graphique", () => { etat.agenda.vue = "affaires"; montrerOnglet("agenda"); }], ["Semaine", "calendrier", () => { etat.agenda.vue = "semaine"; montrerOnglet("agenda"); }], estGerant() ? ["Objectifs du mois", "graphique", () => ouvrirObjectifs()] : null, ["Activité de l'équipe", "horloge", () => ouvrirActivite()],
    ["Sauvegarder toutes les données", "sauvegarde", () => sauvegarderTout()],
    ["Réinitialiser les filtres", "filtre", () => { etat.filtres = filtresVides(); recalculer(); }]].filter(Boolean);
  const fermer = () => { document.removeEventListener("keydown", clavier, true); paletteOuverte = false; if (pal.contains(document.activeElement)) document.activeElement.blur(); anim.sortie(pal, { y: -6 }).then(() => { if (!paletteOuverte) pal.hidden = true; }); anim.sortie(v).then(() => { if (!dialogueEstOuvert() && !paletteOuverte) v.hidden = true; }); };
  const remplir = () => {
    const q = normaliser(champ.value), mots = q.split(" ").filter(Boolean);
    choix = [];
    actions.filter((a) => !q || normaliser(a[0]).includes(q)).slice(0, q ? 4 : 8).forEach((a) => choix.push({ t: a[0], s: "Action", ic: a[1], fn: a[2] }));
    if (q) {
      // Une phrase comprise devient des filtres : on la propose en premier, avec le nombre de prospects qu'elle donne.
      const r = mots.length >= 2 ? interpreterRecherche(champ.value) : null;
      if (r && r.compris && (r.morceaux.length >= 2 || r.creations)) {
        const n = r.creations ? null : compterAvec(filtresDeRecherche(r));
        choix.unshift({ t: (r.creations ? "Créations récentes : " : "Filtrer : ") + r.morceaux.join(", "), s: n === null ? "Sur la carte" : pluriel(n, "prospect"), ic: "filtre", fn: () => appliquerRecherche(r) });
      }
      etat.prospects.filter((p) => mots.every((m) => p.cherche.includes(m))).slice(0, 6).forEach((p) => choix.push({ t: nomAffiche(p), s: [p.activite, p.ville].filter(Boolean).join(", "), ic: "fiche", fn: () => voirFiche(p) }));
      const communes = {};
      etat.prospects.forEach((p) => { if (p.ville && normaliser(p.ville).includes(q)) { const k = p.cleCommune; communes[k] = communes[k] || { nom: p.ville, cp: p.cp, n: 0 }; communes[k].n++; } });
      Object.keys(communes).slice(0, 4).forEach((k) => choix.push({ t: communes[k].nom + (communes[k].cp ? " (" + communes[k].cp + ")" : ""), s: pluriel(communes[k].n, "prospect"), ic: "cible",
        fn: () => { montrerOnglet("prospects"); etat.filtres.communes = [k]; recalculer(); carte.cadrer(etat.prospects.filter((p) => p.cleCommune === k)); } }));
    }
    i = 0; dessiner();
  };
  const dessiner = () => {
    vider(ul);
    choix.forEach((c, k) => ul.appendChild(h("li", null, h("button", { type: "button", role: "option", "aria-selected": String(k === i), onclick: () => { fermer(); c.fn(); } }, icone(c.ic), c.t, h("small", null, c.s)))));
  };
  function clavier(e) {
    if (e.key === "Escape") { e.preventDefault(); fermer(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); i = Math.min(choix.length - 1, i + 1); dessiner(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); i = Math.max(0, i - 1); dessiner(); }
    else if (e.key === "Enter" && choix[i]) { e.preventDefault(); fermer(); choix[i].fn(); }
  }
  champ.addEventListener("input", remplir);
  ajouter(pal, [champ, ul]);
  pal.hidden = false; v.hidden = false;
  v.onclick = fermer;
  anim.entree(v); anim.entree(pal, { y: -8 });
  document.addEventListener("keydown", clavier, true);
  remplir();
  champ.focus();
}

/* ---------- Réservé aux membres ----------
   Sans compte dans un espace, Gonyali ne montre que sa page de présentation. Les données, elles, sont gardées par le serveur :
   il ne répond qu'aux membres (l'espace d'équipe comme la carte des créations récentes). */
function montrerAccueil() {
  if (appPrete) {
    fermerMenu();
    ["#appels", "#tableau", "#palette", "#app"].forEach((x) => { $(x).hidden = true; });
  }
  const acc = $("#accueil");
  if (window.gsap) gsap.set(acc, { clearProps: "all" });
  if (!acc.hidden && scene.quitter) return;
  acc.hidden = false;
  requestAnimationFrame(accueilScene);
}
function preparerAccueil() {
  $("#b-connexion").addEventListener("click", () => ouvrirEspace("connexion"));
  $("#b-equipe-accueil").addEventListener("click", () => ouvrirEspace("rejoindre"));
  let message = "";
  try { message = sessionStorage.getItem("gonyali-message") || ""; sessionStorage.removeItem("gonyali-message"); } catch (e) { /* rien */ }
  if (message) toast(message, "erreur");
}

/* ---------- Démarrer ---------- */
async function demarrer() {
  appliquerTheme((await stock.lire("theme")) || "auto");
  await chargerPartage();
  preparerPartage();
  preparerRappels();
  enregistrerApplication();
  const invitation = codeInvitationDeLAdresse();
  preparerAccueil();
  $("#f-import").addEventListener("change", (e) => { const f = Array.from(e.target.files || []); e.target.value = ""; importer(f); });
  $("#b-menu").replaceChildren(icone("menu"));
  $("#b-menu").addEventListener("click", ouvrirMenu);
  $("#b-importer").replaceChildren(icone("importer"));
  $("#b-importer").addEventListener("click", () => $("#f-import").click());
  // Déposer des fichiers n'importe où.
  window.addEventListener("dragover", (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) e.preventDefault(); });
  window.addEventListener("drop", (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    importer(e.dataTransfer.files);
  });
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); ouvrirPalette(); }
    if (e.key === "Escape" && carte.outil) carte.choisirOutil("");
  });
  // La première ouverture de la journée montre la page du jour ; ensuite, on revient où l'on était.
  const dernier = await stock.lire("onglet");
  if (dernier && dernier.jour === aujourdhui() && ONGLETS.some((o) => o[0] === dernier.id)) ongletActuel = dernier.id;
  const deja = await chargerTout();
  await chargerVues();
  await chargerTerritoires();
  await chargerReglagesEspace();
  await chargerObjectifs();
  await chargerMessages();
  // Des données d'exemple d'une ancienne version : elles s'en vont, l'outil ne s'ouvre qu'avec un espace.
  if (etat.exemple) await toutEffacer(true);
  if (partageActif()) {
    ouvrirApp(false);
    // On laisse d'abord arriver les positions trouvées par les autres.
    setTimeout(placerManquants, 45000);
    placerRdvs();
  } else {
    if (deja && etat.prospects.length) {
      const l = $("#accueil-local");
      l.textContent = fr(pluriel(etat.prospects.length, "prospect enregistré", "prospects enregistrés") + " sur cet appareil : connectez-vous pour " + (etat.prospects.length > 1 ? "les" : "le") + " retrouver.");
      l.hidden = false;
    }
    montrerAccueil();
  }
  if (partageActif()) { reprendrePartage(); assurerContoursBientot(); }
  if (invitation) setTimeout(() => ouvrirEspace("rejoindre", invitation), 900);
  else if (!partageActif() && /^#creer-espace$/.test(location.hash)) setTimeout(() => ouvrirEspace("creer"), 400);
  if (partageActif()) repriseRadar();
}
demarrer();
