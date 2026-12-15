/* Le démarrage : l'accueil, l'import des fichiers (prospects et rendez-vous), le placement sur la carte, le menu,
   l'apparence, la recherche rapide, la feuille glissante sur téléphone, et l'exemple. */

/* ---------- La feuille glissante (téléphone et tablette) ---------- */
const feuille = {
  position: "moitie",
  actif() { return window.matchMedia && window.matchMedia("(max-width: 1000px)").matches; },
  hauteurs() {
    const p = $("#panneau"), H = p.offsetHeight, vh = window.innerHeight;
    return { bas: Math.max(0, H - 150), moitie: Math.max(0, H - Math.round(vh * .52)), haut: 0 };
  },
  monter(pos, instantane) {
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
    const prise = [$("#poignee"), $("#panneau-tete"), $("#onglets")];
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
    if (etat.exemple) { await toutEffacer(true); etat.exemple = false; agendaUi.plans.clear(); }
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
  const acc = $("#accueil"), app = $("#app");
  if (scene.quitter) { scene.quitter(); scene.quitter = null; }
  if (!appPrete) {
    app.hidden = false;
    carte.init();
    affichage.preparer();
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
  } else app.hidden = false;
  if (!acc.hidden) anim.sortie(acc, { duree: .25 }).then(() => { acc.hidden = true; });
  $("#bandeau-exemple").hidden = !etat.exemple;
  $("#panneau").classList.toggle("exemple", !!etat.exemple);
  carte.lireCouleurs();
  carte.construirePoints();
  carte.legende();
  requestAnimationFrame(() => {
    carte.map.invalidateSize();
    feuille.monter("moitie", true);
    anim.pouce($("#pouce"), $("#o-" + ongletActuel), true);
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
  if (r("etat") || r("placement") || r("campagnes") || r("ouverture")) carte.recolorer();
  const sel = etat.selection, c = $("#compteur");
  vider(c);
  ajouter(c, [h("b", null, fmt.format(sel.length)), sel.length > 1 ? " prospects" : " prospect", ", ", h("b", null, fmt.format(sel.filter((p) => p.tel).length)), " avec téléphone"]);
  if (r("zone") || r("filtres")) anim.eclat(c);
  if (!$("#b-importer").firstChild) $("#b-importer").replaceChildren(icone("importer"));
  rendreOnglet(r("ouverture"));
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
  ajouter(m, [
    item("groupe", partage.espace ? "Espace d'équipe : " + partage.espace.nom : "Partager avec l'équipe", () => ouvrirEspace()),
    partage.espace ? item("horloge", "Activité de l'équipe", () => { montrerOnglet("phoning"); ouvrirActivite(); }) : null,
    partage.espace ? item("groupe", "Organisation : régions, équipes, postes", () => ouvrirOrganisation()) : null,
    h("hr"),
    item("importer", "Importer des fichiers", () => $("#f-import").click()),
    item("exporter", "Exporter la sélection (Excel)", () => exporterSelection()),
    etat.rdvs.length ? item("calendrier", "Exporter l'agenda (Excel)", () => exporterAgenda()) : null,
    h("hr"),
    item("groupe", "L'équipe", () => ouvrirEquipe()),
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
    item("poubelle", partage.espace ? "Effacer les données de cet appareil" : "Effacer toutes les données", () => effacerTout()),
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
  if (partage.espace) {
    const ok = await dialogue("Effacer les données de cet appareil ?", h("p", null, "Les données de l'espace « " + partage.espace.nom + " » restent dans l'espace : elles reviennent sur cet appareil dans la foulée. Utile si l'appareil affiche des données incohérentes."),
      [{ texte: "Annuler", valeur: false }, { texte: "Effacer et recharger", valeur: true, classe: "btn-danger" }]);
    if (!ok) return;
    await toutEffacer(true);
    location.reload();
    return;
  }
  const ok = await dialogue("Effacer toutes les données ?", h("p", null, "Les prospects importés, leurs statuts et notes, les campagnes, l'équipe et l'agenda seront effacés de cet appareil. Vos fichiers Excel ne sont pas touchés. Pensez à exporter d'abord ce que vous voulez garder, ou à sauvegarder toutes les données."),
    [{ texte: "Annuler", valeur: false }, { texte: "Tout effacer", valeur: true, classe: "btn-danger" }]);
  if (!ok) return;
  await toutEffacer();
  location.reload();
}

/* ---------- La recherche rapide (Ctrl K ou ⌘ K) ---------- */
function ouvrirPalette() {
  const pal = $("#palette"), v = $("#voile");
  if (!appPrete || !pal.hidden) return;
  vider(pal);
  const champ = h("input", { type: "search", placeholder: "Un prospect, une action, ou « boulangeries Caen moins de 6 mois »", "aria-label": "Recherche rapide" });
  const ul = h("ul", { role: "listbox" });
  let choix = [], i = 0;
  const actions = [
    estGerant() ? ["Lancer une campagne avec la sélection", "telephone", () => nouvelleCampagne()] : ["Appeler la sélection", "telephone", () => appelerSelection()], ["Ajouter un rendez-vous", "calendrier", () => { montrerOnglet("agenda"); ouvrirPriseRdv(null, {}); }],
    ["Voir l'agenda", "calendrier", () => montrerOnglet("agenda")], ["Voir les campagnes", "telephone", () => montrerOnglet("phoning")],
    ["Importer des fichiers", "importer", () => $("#f-import").click()], ["Exporter la sélection", "exporter", () => exporterSelection()],
    ["Tracer un rayon", "rayon", () => carte.choisirOutil("rayon")], ["Zone en temps de route", "temps", () => carte.choisirOutil("temps")], ["Tracer au lasso", "lasso", () => carte.choisirOutil("lasso")],
    ["Effacer la zone", "croix", () => carte.effacerZone()], ["Découper en secteurs", "groupe", () => { montrerOnglet("prospects"); ouvrirSecteurs(); }],
    ["L'équipe", "groupe", () => ouvrirEquipe()], ["Tous les filtres", "filtre", () => { montrerOnglet("prospects"); ouvrirFiltres(); }],
    ["Espace d'équipe", "groupe", () => ouvrirEspace()], ["Organisation de l'espace", "groupe", () => ouvrirOrganisation()], ["Copie pour le CRM", "copier", () => ouvrirModeleCrm()], ["Pilotage", "graphique", () => montrerOnglet("pilotage")], ["Activité de l'équipe", "horloge", () => { montrerOnglet("phoning"); ouvrirActivite(); }],
    ["Sauvegarder toutes les données", "sauvegarde", () => sauvegarderTout()],
    ["Réinitialiser les filtres", "filtre", () => { etat.filtres = filtresVides(); recalculer(); }]];
  const fermer = () => { document.removeEventListener("keydown", clavier, true); anim.sortie(pal, { y: -6 }).then(() => { pal.hidden = true; }); anim.sortie(v).then(() => { if (!dialogueEstOuvert()) v.hidden = true; }); };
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
      etat.prospects.filter((p) => mots.every((m) => p.cherche.includes(m))).slice(0, 6).forEach((p) => choix.push({ t: nomAffiche(p), s: [p.activite, p.ville].filter(Boolean).join(", "), ic: "fiche", fn: () => { montrerOnglet("prospects"); ouvrirFiche(p); carte.allerA(p); } }));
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

/* ---------- L'exemple : des prospects, une équipe, une campagne et un agenda, tous fictifs, autour de Caen ---------- */
function prospectsExemple() {
  const al = alea(14);
  const villes = [["Caen", "14000", 49.1829, -0.3707, 34], ["Hérouville-Saint-Clair", "14200", 49.2047, -0.3267, 10], ["Ifs", "14123", 49.1395, -0.3485, 7], ["Mondeville", "14120", 49.1745, -0.3225, 7],
    ["Bayeux", "14400", 49.2765, -0.7024, 12], ["Lisieux", "14100", 49.1466, 0.2259, 12], ["Falaise", "14700", 48.8952, -0.194, 8], ["Ouistreham", "14150", 49.2794, -0.2589, 7],
    ["Vire Normandie", "14500", 48.8386, -0.8889, 8], ["Honfleur", "14600", 49.419, 0.233, 6], ["Cabourg", "14390", 49.2833, -0.1167, 5], ["Courseulles-sur-Mer", "14470", 49.3333, -0.45, 4],
    ["Bretteville-sur-Odon", "14760", 49.1667, -0.4167, 4], ["Argences", "14370", 49.1333, -0.1667, 3]];
  const metiers = [["Boulangerie", "10.71C", "Boulangerie et boulangerie-pâtisserie"], ["Garage", "45.20A", "Entretien et réparation de véhicules automobiles légers"], ["Salon de coiffure", "96.02A", "Coiffure"],
    ["Plomberie", "43.22A", "Travaux d'installation d'eau et de gaz en tous locaux"], ["Restaurant", "56.10A", "Restauration traditionnelle"], ["Cabinet comptable", "69.20Z", "Activités comptables"],
    ["Électricité", "43.21A", "Travaux d'installation électrique dans tous locaux"], ["Institut de beauté", "96.02B", "Soins de beauté"], ["Agence immobilière", "68.31Z", "Agences immobilières"],
    ["Conseil", "70.22Z", "Conseil pour les affaires et autres conseils de gestion"], ["Fleuriste", "47.76Z", "Commerce de détail de fleurs, plantes, graines, engrais"], ["Menuiserie", "43.32A", "Travaux de menuiserie bois et PVC"],
    ["Café", "56.30Z", "Débits de boissons"], ["Taxi", "49.32Z", "Transports de voyageurs par taxis"], ["Kinésithérapie", "86.90E", "Activités des professionnels de la rééducation"]];
  const noms = ["Martin", "Lefèvre", "Duval", "Leroy", "Moreau", "Simon", "Laurent", "Michel", "Garcia", "Bernard", "Petit", "Roux", "Fournier", "Girard", "Bonnet", "Lambert", "Fontaine", "Rousseau", "Vincent", "Muller", "Lemoine", "Marie", "Hébert", "Lecomte"];
  const prenoms = ["Camille", "Julien", "Sophie", "Thomas", "Laura", "Nicolas", "Emma", "Hugo", "Léa", "Antoine", "Chloé", "Maxime", "Manon", "Lucas", "Inès"];
  const effectifs = ["Sans salarié", "Sans salarié", "1 ou 2 salariés", "3 à 5 salariés", "6 à 9 salariés", "10 à 19 salariés", "Non renseigné"];
  const l = [];
  let k = 0;
  const auj = new Date();
  villes.forEach(([ville, cp, lat, lon, n]) => {
    for (let i = 0; i < n; i++) {
      const m = metiers[Math.floor(al() * metiers.length)], nom = noms[Math.floor(al() * noms.length)];
      const age = Math.floor(Math.pow(al(), 1.3) * 30);
      const d = new Date(auj.getFullYear(), auj.getMonth() - age, 1 + Math.floor(al() * 27));
      const enseigne = al() < .4 ? m[0] + " " + nom : "";
      const sig = [enseigne ? "enseigne" : "", al() < .3 ? "salariés" : "", al() < .2 ? "local ouvert en " + fmtMois.format(new Date(d.getFullYear(), d.getMonth() + 1, 1)) : ""].filter(Boolean);
      const tel = al() < .62 ? "06 39 98 " + String(10 + (k % 90)).padStart(2, "0") + " " + String(10 + Math.floor(k / 90) * 7 % 90).padStart(2, "0") : "";
      l.push({ nom: (m[0] === "Conseil" ? "SAS " : "") + (al() < .5 ? nom.toUpperCase() + " " + m[0].toUpperCase() : m[0].toUpperCase() + " " + nom.toUpperCase()) + " EXEMPLE",
        enseigne, siren: String(900100000 + k * 37).slice(0, 9), siret: "", tel, mail: tel && al() < .4 ? "contact@" + normaliser(nom).replace(/\s/g, "") + "-exemple.fr" : "", site: "", source: tel ? "Données d'exemple" : "",
        creation: isoLocal(d), activite: m[2], naf: m[1], effectif: effectifs[Math.floor(al() * effectifs.length)], dirigeant: prenoms[Math.floor(al() * prenoms.length)] + " " + nom, qualite: "Gérant",
        adresse: (1 + Math.floor(al() * 80)) + " rue de l'Exemple " + cp + " " + ville.toUpperCase(), cp, ville, insee: "",
        lat: lat + (al() - .5) * .035, lon: lon + (al() - .5) * .05, geo: "fichier", etab: 1, signes: majuscule(sig.join(", ")), origines: ["Exemple"] });
      k++;
    }
  });
  return l;
}
function equipeEtAgendaExemple() {
  const al = alea(21);
  const agence = { label: "Agence de Caen (exemple)", lat: 49.1829, lon: -0.3707 };
  const camille = { id: "v-exemple-1", nom: "Camille", agence: Object.assign({}, agence), domicile: { label: "Domicile à Ouistreham (exemple)", lat: 49.2794, lon: -0.2589 }, habituel: "agence", debut: "08:30", fin: "18:30" };
  const hugo = { id: "v-exemple-2", nom: "Hugo", agence: Object.assign({}, agence), domicile: { label: "Domicile à Bayeux (exemple)", lat: 49.2765, lon: -0.7024 }, habituel: "domicile", debut: "08:30", fin: "18:00" };
  const base = (com) => lieuDe(com, lieuHabituel(com));
  etat.equipe = { commerciaux: [camille, hugo], appelants: ["Inès", "Nathan"] };
  etat.journees = {};
  // La campagne : les créations de moins d'un an avec un téléphone, réparties par secteur.
  const cibles = etat.prospects.filter((p) => p.tel && p.mois !== null && p.mois < 12).sort((a, b) => b.score - a.score).slice(0, 72);
  const c = { id: "c-exemple", nom: "Créations récentes, Calvados", creeLe: new Date(Date.now() - 3 * 86400000).toISOString(), objectif: 10, appelants: ["Inès", "Nathan"], facon: "secteur",
    ids: cibles.map((p) => p.id), attribution: repartir(cibles, ["Inès", "Nathan"], "secteur"), description: "Données d'exemple." };
  etat.campagnes = [c];
  // Des appels déjà passés, sur les trois derniers jours.
  const issues = ["injoignable", "rdv", "rappeler", "refus", "injoignable", "rdv", "injoignable", "refus", "rappeler", "rdv", "injoignable", "opposition", "rdv", "injoignable",
    "refus", "rappeler", "rdv", "injoignable", "refus", "rdv", "injoignable", "rappeler", "refus", "injoignable", "rdv", "injoignable", "refus", "injoignable"];
  const appeles = cibles.slice().sort(() => al() - .5).slice(0, issues.length);
  const quand = (jours, minutes) => {
    const d = new Date(); d.setDate(d.getDate() - jours); d.setHours(9, 0, 0, 0); d.setMinutes(d.getMinutes() + minutes);
    if (d.getTime() > Date.now() - 600000) d.setTime(Date.now() - 600000 - minutes * 1000);
    return d.toISOString();
  };
  const auj = aujourdhui();
  const pris = [];
  appeles.forEach((p, i) => {
    const issue = issues[i], jours = i % 3 === 0 ? 0 : 1 + (i % 3), le = quand(jours, 20 + (i * 17) % 400);
    const e = { statut: issue, appels: [{ le, issue, par: c.attribution[p.id] || "", campagne: c.id }], maj: le, rappel: "", note: "" };
    if (issue === "rappeler") e.rappel = i % 2 ? auj : ajouterJours(auj, 2);
    if (issue === "injoignable" && i % 4 === 0) e.appels.unshift({ le: quand(jours + 1, 30), issue: "injoignable", par: c.attribution[p.id] || "", campagne: c.id });
    if (issue === "rdv") { e.note = "Intéressé, à voir sur place."; pris.push(p); }
    etat.etats[p.id] = e;
  });
  // L'agenda : les rendez-vous pris au phoning, plus quelques autres, sur les prochains jours ouvrés.
  const jours = [];
  for (let j = 0; jours.length < 6 && j < 14; j++) { const d = ajouterJours(auj, j), js = jourSemaine(d); if (js > 0 && js < 6 && !(j === 0 && maintenantMinutes() > 15 * 60)) jours.push(d); }
  const autres = etat.prospects.filter((p) => p.tel && !etat.etats[p.id]);
  const loin = (p, x) => km(p.lat, p.lon, x.lat, x.lon);
  // Chaque rendez-vous pris au phoning va au commercial le plus proche ; le reste de ses journées se remplit autour.
  const reserves = new Map([[camille.id, []], [hugo.id, []]]);
  pris.forEach((p) => reserves.get(loin(p, base(camille)) <= loin(p, base(hugo)) ? camille.id : hugo.id).push(p));
  const utilises = new Set();
  const modeles = [["09:30", "11:00", "14:30"], ["10:00", "14:00", "16:00"], ["09:00", "15:30"]];
  const rdvs = [];
  jours.forEach((d, j) => [camille, hugo].forEach((com, k) => {
    const heures = modeles[(j + k) % modeles.length];
    const reserve = reserves.get(com.id).filter((p) => !utilises.has(p.id));
    const voisins = autres.filter((p) => !utilises.has(p.id)).sort((a, b) => loin(a, base(com)) - loin(b, base(com))).slice(0, 40);
    const ancre = reserve[0] || voisins[Math.floor(al() * Math.min(12, voisins.length))];
    if (!ancre) return;
    const autour = reserve.slice(1).concat(voisins).filter((p) => p !== ancre).sort((a, b) => loin(a, ancre) - loin(b, ancre));
    const choisis = [ancre].concat(autour.slice(0, heures.length - 1));
    // Dans l'ordre de passage le plus court depuis le départ.
    const ordre = ordreCourt([[base(com).lat, base(com).lon]].concat(choisis.map((p) => [p.lat, p.lon])), true).slice(1).map((x) => choisis[x - 1]);
    ordre.forEach((p, i) => {
      utilises.add(p.id);
      rdvs.push({ id: "r-exemple-" + rdvs.length, type: "rdv", date: d, heure: heures[i], duree: 60, commercial: com.id, prospectId: p.id, titre: nomAffiche(p), adresse: p.adresse, cp: p.cp, ville: p.ville, tel: p.tel,
        lat: p.lat, lon: p.lon, note: i === 0 ? "Présenter l'offre, apporter la plaquette." : "", statut: "prevu", source: "exemple", campagne: pris.includes(p) ? c.id : "", creeLe: new Date().toISOString() });
      if (!etat.etats[p.id]) etat.etats[p.id] = { statut: "rdv", maj: new Date().toISOString() };
    });
  }));
  etat.rdvs = rdvs;
  etat.agenda = { commercial: camille.id, date: jours[0] || auj };
}
async function lancerExemple() {
  await toutEffacer(true);
  agendaUi.plans.clear();
  // L'exemple reste sur cet appareil : il ne part jamais dans l'espace d'équipe.
  etat.exemple = true;
  fusionner(prospectsExemple());
  equipeEtAgendaExemple();
  etat.imports.push({ id: "i-exemple", nom: "Exemple", le: new Date().toISOString(), lignes: etat.prospects.length, ajoutes: etat.prospects.length, resume: "Données fictives autour de Caen" });
  await enregistrerTout();
  ouvrirApp(true);
}

/* ---------- Démarrer ---------- */
async function demarrer() {
  appliquerTheme((await stock.lire("theme")) || "auto");
  await chargerPartage();
  preparerPartage();
  preparerRappels();
  enregistrerApplication();
  const invitation = codeInvitationDeLAdresse();
  $("#b-equipe-accueil").addEventListener("click", () => ouvrirEspace(partage.espace ? "" : "rejoindre"));
  $("#b-creations-accueil").addEventListener("click", async () => {
    ouvrirApp(false);
    await creations.pret;
    if (!creations.actif) await creations.activer(true);
    ouvrirCreations();
  });
  $("#f-import").addEventListener("change", (e) => { const f = Array.from(e.target.files || []); e.target.value = ""; importer(f); });
  $("#b-exemple").addEventListener("click", lancerExemple);
  $("#b-menu").replaceChildren(icone("menu"));
  $("#b-menu").addEventListener("click", ouvrirMenu);
  $("#b-importer").replaceChildren(icone("importer"));
  $("#b-importer").addEventListener("click", () => $("#f-import").click());
  // Déposer des fichiers n'importe où.
  let survols = 0;
  const marquer = (oui) => { $("#accueil").classList.toggle("survol", oui); };
  window.addEventListener("dragenter", (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) { survols++; marquer(true); } });
  window.addEventListener("dragleave", () => { survols = Math.max(0, survols - 1); if (!survols) marquer(false); });
  window.addEventListener("dragover", (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) e.preventDefault(); });
  window.addEventListener("drop", (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault(); survols = 0; marquer(false);
    importer(e.dataTransfer.files);
  });
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); ouvrirPalette(); }
    if (e.key === "Escape" && carte.outil) carte.choisirOutil("");
  });
  const deja = await chargerTout();
  await chargerVues();
  await chargerTerritoires();
  await chargerReglagesEspace();
  const couche = (await stock.lire("creations")) || {};
  if (deja) {
    ouvrirApp(false);
    // Connecté à un espace, on laisse d'abord arriver les positions trouvées par les autres.
    if (partageActif()) setTimeout(placerManquants, 45000); else placerManquants();
    placerRdvs();
  } else if (couche.actif) {
    // Rien d'importé, mais la carte des créations était ouverte : on y revient directement.
    ouvrirApp(false);
  } else {
    $("#accueil").hidden = false;
    requestAnimationFrame(accueilScene);
  }
  if (partageActif()) { reprendrePartage(); assurerContoursBientot(); }
  if (invitation) setTimeout(() => ouvrirEspace("rejoindre", invitation), deja ? 400 : 900);
  repriseRadar();
}
demarrer();
