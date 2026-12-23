/* Les créations récentes : toutes les entreprises de France créées depuis moins de deux ans, d'après la base Sirene de
   l'Insee, gardées dans le coffre du serveur et remises à jour tous les quinze jours (outils/creations). La carte les charge zone par
   zone : de loin un compte par département, puis par secteur de la carte, et de près un point par entreprise. Les nouvelles
   de la dernière mise à jour portent une étincelle. Ajoutée aux prospects, une entreprise devient un prospect comme les
   autres : fiche, campagnes, tournées, partage avec l'équipe. */

const CREA_BASE = "/storage/v1/object/authenticated/creations/";
// Les données sont dans le coffre du serveur : il ne les donne qu'à un membre connecté.
async function lireCoffre(chemin, options, encore) {
  const jeton = await jetonValide();
  const r = await fetch(SERVEUR.url + CREA_BASE + chemin, Object.assign({ headers: { apikey: SERVEUR.cle, Authorization: "Bearer " + jeton } }, options || {}));
  if (!encore && (r.status === 401 || r.status === 403)) { await renouvelerSession(true); return lireCoffre(chemin, options, true); }
  return r;
}
const CREA_ZOOM_POINTS = 12;        // à partir de ce zoom, toujours un point par entreprise
const CREA_ZOOM_DEPS = 8;           // en dessous, un compte par département
const CREA_POINTS_MAX = 9000;       // entre les deux, des points seulement si la vue en compte moins
const CREA_AJOUT_MAX = 2000;        // au plus d'un coup dans les prospects
const CREA_TUILES_GARDEES = 90;
const TRANCHES_EFFECTIF = { NN: "Sans salarié", "00": "Sans salarié", "01": "1 ou 2 salariés", "02": "3 à 5 salariés", "03": "6 à 9 salariés",
  "11": "10 à 19 salariés", "12": "20 à 49 salariés", "21": "50 à 99 salariés", "22": "100 à 199 salariés", "31": "200 à 249 salariés",
  "32": "250 à 499 salariés", "41": "500 à 999 salariés", "42": "1 000 à 1 999 salariés", "51": "2 000 à 4 999 salariés",
  "52": "5 000 à 9 999 salariés", "53": "10 000 salariés et plus" };
const ECARTES_TEXTE = { i: "SCI ou location immobilière", h: "Holding ou fonds", a: "Association", p: "Production d'électricité", v: "Coursier ou vente à domicile" };
// Ce que les mises à jour révèlent : un déménagement, un établissement de plus, des premiers salariés (gardés six mois).
const SIGNAUX_CREA = {
  t: { titre: "A déménagé", signe: "déménagement récent", un: "déménagement", plusieurs: "déménagements" },
  o: { titre: "Nouvel établissement", signe: "nouvel établissement", un: "nouvel établissement", plusieurs: "nouveaux établissements" },
  s: { titre: "Premiers salariés", signe: "premiers salariés", un: "première embauche", plusieurs: "premières embauches" } };
// D'où vient un numéro (outils/creations/coordonnees.py).
const ORIGINES_TEL = { r: "liste RGE de l'ADEME", b: "Agence Bio", f: "FINESS", d: "annuaire des diagnostiqueurs", s: "OpenStreetMap (SIRET)",
  w: "site de l'entreprise", o: "OpenStreetMap (nom et lieu)", v: "Overture Maps (nom et lieu)" };
function telLisible(t) { return /^0\d{9}$/.test(t || "") ? t.replace(/(\d{2})(?=\d)/g, "$1 ") : t || ""; }
function lireSignauxCrea(t) {
  if (!t) return [];
  return t.split(",").map((m) => { const [code, d] = m.split(":"); return SIGNAUX_CREA[code] ? { code, date: isoCompact(d) } : null; }).filter(Boolean);
}

const creations = {
  index: null, naf: {}, feuilles: [], tuiles: new Map(), enCours: new Map(), etat: "", actif: false,
  filtres: { nouvelles: false, section: "", ecartees: false, domiciliees: false, salaries: false, signaux: false, tels: false, dep: "", age: 0 },
  couche: null, mode: "", bulles: [], dessines: [], choisi: null, chargement: 0, prete: false,

  // Le bouton de la carte et les réglages gardés sur l'appareil.
  async preparer() {
    if (this.prete) return;
    this.prete = true;
    const b = $("#b-creations");
    ajouter(b, [icone("etincelle"), h("span", null, "Créations"), h("span", { class: "badge-creations", hidden: true })]);
    // Éteinte : on l'allume et on ouvre ses réglages. Allumée, réglages cachés : on les montre. Réglages sous les yeux : on l'éteint.
    b.addEventListener("click", () => {
      const ouverts = sousVueActuelle && sousVueActuelle.cle === "creations" && !(feuille.actif() && feuille.position === "bas");
      if (!this.actif) { this.activer(true); ouvrirCreations(); }
      else if (!ouverts) ouvrirCreations();
      else this.activer(false);
    });
    const r = (await stock.lire("creations")) || {};
    if (r.filtres) Object.assign(this.filtres, r.filtres);
    if (r.actif) this.activer(true);
  },
  enregistrer() { stock.ecrire("creations", { actif: this.actif, filtres: this.filtres }); },

  async activer(oui) {
    this.actif = !!oui;
    $("#b-creations").setAttribute("aria-pressed", String(this.actif));
    this.enregistrer();
    if (!this.actif) {
      if (this.couche) { this.couche.remove(); this.couche = null; }
      if (affichage.pret) affichage.maj();
      this.majPanneau();
      return;
    }
    if (!this.couche) this.couche = new CoucheCreations().addTo(carte.map);
    if (!this.index && this.etat !== "chargement") await this.chargerIndex();
    if (affichage.pret) affichage.maj(); else this.dessiner();
  },

  async chargerIndex() {
    this.etat = "chargement";
    this.majPanneau();
    try {
      const r = await lireCoffre("index.json", { cache: "no-cache" });
      if (r.status === 404 || r.status === 400) { this.etat = "absent"; this.majPanneau(); return; }
      if (!r.ok) throw new Error("HTTP " + r.status);
      const ix = await r.json();
      if (ix.format !== 1) throw new Error("format " + ix.format);
      if (typeof DecompressionStream === "undefined") { this.etat = "ancien"; this.majPanneau(); return; }
      const ct = ix.champsTuiles, cd = ix.champsDeps, k = (l, n) => l.indexOf(n);
      this.index = ix;
      this.dossier = ix.dossier ? "editions/" + ix.dossier + "/" : "";
      this.colonnes = Object.fromEntries(ix.colonnes.map((c, i) => [c, i]));
      this.feuilles = ix.tuiles.map((t) => {
        const z = t[k(ct, "z")], x = t[k(ct, "x")], y = t[k(ct, "y")], n = Math.pow(2, z);
        return { cle: z + "-" + x + "-" + y, z, n: t[k(ct, "n")], hc: t[k(ct, "ecartees")], dm: t[k(ct, "domiciliees")], nv: t[k(ct, "nouvellesCiblables")],
          nva: t[k(ct, "nouvelles")], lat: t[k(ct, "lat")], lon: t[k(ct, "lon")], sg: k(ct, "signaux") >= 0 ? t[k(ct, "signaux")] || 0 : 0, tl: k(ct, "tels") >= 0 ? t[k(ct, "tels")] || 0 : 0,
          ouest: x / n * 360 - 180, est: (x + 1) / n * 360 - 180, nord: latTuile(y, n), sud: latTuile(y + 1, n) };
      });
      this.deps = ix.deps.map((d) => ({ code: d[k(cd, "code")], n: d[k(cd, "n")], hc: d[k(cd, "ecartees")], dm: d[k(cd, "domiciliees")],
        nv: d[k(cd, "nouvellesCiblables")], nva: d[k(cd, "nouvelles")], lat: d[k(cd, "lat")], lon: d[k(cd, "lon")], sg: k(cd, "signaux") >= 0 ? d[k(cd, "signaux")] || 0 : 0, tl: k(cd, "tels") >= 0 ? d[k(cd, "tels")] || 0 : 0,
        boite: [[d[k(cd, "sud")], d[k(cd, "ouest")]], [d[k(cd, "nord")], d[k(cd, "est")]]] }));
      this.etat = "pret";
      this.badge();
      lireCoffre(this.dossier + "naf.json").then((x) => (x.ok ? x.json() : {})).then((j) => { this.naf = j || {}; }).catch(() => {});
    } catch (e) {
      console.warn("Créations récentes indisponibles", e);
      this.etat = "erreur";
    }
    this.majPanneau();
  },
  badge() {
    const b = $(".badge-creations", $("#b-creations"));
    if (!b || !this.index) return;
    b.hidden = !this.index.nouvelles;
    b.textContent = "+" + court(this.index.nouvelles);
    b.title = fr(pluriel(this.index.nouvelles, "nouvelle", "nouvelles") + " depuis le " + dateTexte(this.index.depuis));
  },

  // Ce que la vue montre : des départements, des bulles ou des points.
  combien(s) {
    const f = this.filtres;
    const n = f.signaux ? s.sg || 0 : f.nouvelles ? (f.ecartees && f.domiciliees ? s.nva : s.nv) : s.n - (f.ecartees ? 0 : s.hc) - (f.domiciliees ? 0 : s.dm);
    return f.tels ? Math.min(n, s.tl) : n;
  },
  // Ce que la vue montrerait avec les réglages : de quoi choisir entre points et bulles.
  estimer(b) { return this.index ? this.feuillesDans(b).reduce((s, t) => s + this.combien(t), 0) : 0; },
  feuillesDans(b) {
    const s = b.getSouth(), n = b.getNorth(), o = b.getWest(), e = b.getEast();
    return this.feuilles.filter((t) => t.nord >= s && t.sud <= n && t.est >= o && t.ouest <= e);
  },
  passe(x) {
    const f = this.filtres;
    if (etat.parId.has(x.siret)) return false;
    if (!f.ecartees && x.ec) return false;
    if (!f.domiciliees && x.dom) return false;
    if (f.nouvelles && !x.nouvelle) return false;
    if (f.signaux && !x.sg.length) return false;
    if (f.salaries && !x.emp) return false;
    if (f.tels && !x.tel) return false;
    if (f.section && sectionDe(x.naf) !== f.section) return false;
    if (f.dep && depCreation(x) !== f.dep) return false;
    if (f.age && (!x.creation || moisDepuis(x.creation) >= f.age)) return false;
    return true;
  },
  dessiner() {
    if (!this.couche || !this.index) { if (this.couche) this.couche.peindre(); return; }
    const m = carte.map, z = m.getZoom();
    const vue = m.getBounds().pad(.15);
    const visibles = this.feuillesDans(vue);
    const total = visibles.reduce((s, t) => s + this.combien(t), 0);
    // La même règle que les prospects : de loin des bulles (par département tout en haut), de près des points.
    this.mode = z < CREA_ZOOM_DEPS ? "deps" : affichage.pret ? (affichage.mode === "points" ? "points" : "bulles")
      : z >= CREA_ZOOM_POINTS || total <= CREA_POINTS_MAX ? "points" : "bulles";
    this.estimation = total;
    if (this.mode === "points") this.charger(visibles.map((t) => t.cle));
    this.couche.peindre();
    this.majPanneauBientot();
  },
  // Les tuiles d'une zone, six à la fois ; la carte se redessine à chaque arrivée.
  charger(cles, attendre) {
    const manquantes = cles.filter((c) => !this.tuiles.has(c) && !this.enCours.has(c));
    const promesses = cles.map((c) => this.enCours.get(c)).filter(Boolean);
    let i = 0;
    const suivante = () => {
      if (i >= manquantes.length) return Promise.resolve();
      const c = manquantes[i++];
      const p = this.lireTuile(c).then(() => { this.enCours.delete(c); if (this.couche) this.couche.peindre(); this.majPanneauBientot(); }, (e) => { this.enCours.delete(c); console.warn("Tuile", c, e); });
      this.enCours.set(c, p);
      return p.then(suivante);
    };
    const lots = [];
    for (let k = 0; k < Math.min(6, manquantes.length); k++) lots.push(suivante());
    this.chargement = this.enCours.size;
    const tout = Promise.all(lots.concat(promesses));
    if (attendre) return tout;
    tout.then(() => { this.chargement = 0; this.majPanneauBientot(); });
    return tout;
  },
  async lireTuile(cle) {
    const r = await lireCoffre(this.dossier + "t/" + cle + ".tsv.gz");
    if (!r.ok) throw new Error("HTTP " + r.status);
    const octets = new Uint8Array(await r.arrayBuffer());
    // Dans un fil à part si possible : la carte reste fluide pendant qu'une grosse tuile se lit.
    if (lecteurTuiles.pret()) {
      try { this.ranger(cle, await lecteurTuiles.lire(octets, this.colonnes, this.index.depuis)); return; }
      catch (e) { lecteurTuiles.echec = true; }
    }
    let texte;
    // Le serveur peut avoir déjà décompressé : on ne décompresse que ce qui commence par la signature gzip.
    if (octets[0] === 0x1f && octets[1] === 0x8b) texte = await new Response(new Blob([octets]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    else texte = new TextDecoder().decode(octets);
    const c = this.colonnes, depuis = this.index.depuis, points = [];
    for (const l of texte.split("\n")) {
      if (!l) continue;
      const v = l.split("\t");
      const d = v[c.drapeaux] || "", ap = isoCompact(v[c.apparition]);
      points.push({ siret: v[c.siret], nom: v[c.nom], enseigne: v[c.enseigne], naf: v[c.naf], creation: isoCompact(v[c.creation]),
        lat: +v[c.lat], lon: +v[c.lon], adresse: v[c.adresse], cp: v[c.cp], commune: v[c.commune], insee: v[c.insee], nature: v[c.nature],
        tranche: v[c.tranche], d, ec: v[c.ecarte] || "", apparition: ap, nouvelle: ap > depuis, dom: d.includes("d"), emp: d.includes("e"),
        sg: c.signaux === undefined ? [] : lireSignauxCrea(v[c.signaux]), tel: v[c.origine] === "a" ? "" : v[c.tel] || "", ligne: v[c.origine] === "a" ? v[c.tel] : "", mail: v[c.mail] || "", site: v[c.site] || "", origine: v[c.origine] === "a" ? "" : v[c.origine] || "" });
    }
    this.ranger(cle, points);
  },
  ranger(cle, points) {
    this.tuiles.set(cle, { points, vu: Date.now() });
    if (this.tuiles.size > CREA_TUILES_GARDEES) {
      const vieilles = Array.from(this.tuiles.entries()).sort((a, b) => a[1].vu - b[1].vu).slice(0, this.tuiles.size - CREA_TUILES_GARDEES);
      vieilles.forEach(([k]) => this.tuiles.delete(k));
    }
  },
  pointsDe(cles) {
    const l = [];
    cles.forEach((c) => { const t = this.tuiles.get(c); if (t) { t.vu = Date.now(); t.points.forEach((x) => l.push(x)); } });
    return l;
  },
  // Ce que vise l'ajout : la zone tracée s'il y en a une, sinon ce que montre la carte.
  cible() {
    const z = etat.zone;
    if (z && (z.type === "rayon" || z.geometrie)) {
      const b = z.type === "rayon" ? L.latLng(z.centre).toBounds(z.km * 2000) : L.latLngBounds([z.boite[0], z.boite[1]], [z.boite[2], z.boite[3]]);
      return { zone: true, bornes: b, dedans: (x) => dansZone(x) };
    }
    const b = carte.map.getBounds();
    return { zone: false, bornes: b, dedans: (x) => b.contains([x.lat, x.lon]) };
  },
  async ajouterCible() {
    const c = this.cible(), feuilles = this.feuillesDans(c.bornes);
    const estimation = feuilles.reduce((s, t) => s + this.combien(t), 0);
    if (estimation > CREA_AJOUT_MAX * 6) { toast("Trop d'entreprises d'un coup : resserrez la zone ou zoomez.", "erreur"); return; }
    aura.debut();
    try { await this.charger(feuilles.map((t) => t.cle), true); } finally { aura.fin(); }
    const liste = this.pointsDe(feuilles.map((t) => t.cle)).filter((x) => this.passe(x) && c.dedans(x));
    if (!liste.length) { toast("Aucune entreprise à ajouter ici avec ces réglages."); return; }
    if (liste.length > CREA_AJOUT_MAX) { toast(pluriel(liste.length, "entreprise") + " : c'est plus que les " + fmt.format(CREA_AJOUT_MAX) + " qu'on ajoute d'un coup. Resserrez la zone ou ajoutez un filtre.", "erreur"); return; }
    const ok = await dialogue("Ajouter " + pluriel(liste.length, "entreprise") + " à vos prospects ?",
      h("p", { class: "aide" }, (c.zone ? "Les créations récentes de la zone tracée" : "Les créations récentes affichées sur la carte") + ", avec vos réglages. "
        + (partageActif() ? "Elles seront aussi dans l'espace de votre équipe." : "Elles restent sur cet appareil.")),
      [{ texte: "Annuler", valeur: false }, { texte: "Ajouter", valeur: true, classe: "btn-plein" }]);
    if (!ok) return;
    const r = await ajouterCreations(liste);
    toast(pluriel(r.ajoutes, "entreprise ajoutée", "entreprises ajoutées") + " à vos prospects. Pour les appeler, créez une campagne dans Phoning.");
  },

  majPanneau() { if (sousVueActuelle && /^creation/.test(sousVueActuelle.cle)) dessinerSousVue(true); },
  majPanneauBientot: plusTard(() => creations.majPanneau(), 250),

  // Un clic sur la carte : une bulle se zoome, un point ouvre sa fiche.
  clic(e) {
    if (!this.actif || !this.couche || carte.outil) return;
    const m = carte.map, p = m.latLngToContainerPoint(e.latlng);
    if (this.mode === "points") {
      // Ce qui est sous le doigt, en partant du dessus ; sinon le point le plus proche, à une petite distance près.
      const tol = TACTILE ? 18 : 11, l = this.dessines;
      let best = null, d2 = tol * tol;
      for (let i = l.length - 1; i >= 0; i--) {
        const x = l[i], d = (x.px - p.x) ** 2 + (x.py - p.y) ** 2;
        if (d <= (x.r + 2) ** 2) { best = x.point; break; }
        if (d < d2) { d2 = d; best = x.point; }
      }
      if (best) ouvrirCreation(best);
      return;
    }
    const b = this.bulles.find((x) => (x.x - p.x) ** 2 + (x.y - p.y) ** 2 <= (x.r + 4) ** 2);
    if (!b) return;
    if (b.boite) m.flyToBounds(b.boite, Object.assign({ duration: REDUIT ? 0 : .7 }, carte.marges()));
    else m.flyTo(b.centre, Math.min(CREA_ZOOM_POINTS, m.getZoom() + 2), { duration: REDUIT ? 0 : .6 });
  }
};

// Le département d'une entreprise, d'après le code de sa commune (trois chiffres outre-mer, 2A et 2B en Corse).
function depCreation(x) { const c = x.insee || ""; return c.indexOf("97") === 0 ? c.slice(0, 3) : c.slice(0, 2); }
/* ---------- La lecture des tuiles dans un fil à part ----------
   Le code du fil est la fonction lireTuileTravail ci-dessous, envoyée telle quelle : elle ne dépend de rien d'autre. */
const lecteurTuiles = {
  w: null, n: 0, attente: new Map(), echec: false,
  pret() {
    if (this.w) return true;
    if (this.echec || typeof Worker === "undefined" || typeof Blob === "undefined") return false;
    try {
      const url = URL.createObjectURL(new Blob(["(" + lireTuileTravail.toString() + ")();"], { type: "text/javascript" }));
      this.w = new Worker(url);
      this.w.onmessage = (e) => {
        const p = this.attente.get(e.data.id);
        if (!p) return;
        this.attente.delete(e.data.id);
        if (e.data.erreur) p.non(new Error(e.data.erreur)); else p.oui(e.data.points);
      };
      this.w.onerror = () => { this.echec = true; this.w = null; this.attente.forEach((p) => p.non(new Error("fil de lecture indisponible"))); this.attente.clear(); };
    } catch (e) { this.echec = true; this.w = null; }
    return !!this.w;
  },
  lire(octets, colonnes, depuis) {
    return new Promise((oui, non) => {
      const id = ++this.n;
      this.attente.set(id, { oui, non });
      this.w.postMessage({ id, octets, colonnes, depuis }, [octets.buffer]);
    });
  }
};
function lireTuileTravail() {
  const iso = (c) => (c && c.length === 8 ? c.slice(0, 4) + "-" + c.slice(4, 6) + "-" + c.slice(6) : "");
  const codes = { t: 1, o: 1, s: 1 };
  self.onmessage = async (e) => {
    const { id, octets, colonnes: c, depuis } = e.data;
    try {
      let texte;
      if (octets[0] === 0x1f && octets[1] === 0x8b) texte = await new Response(new Blob([octets]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
      else texte = new TextDecoder().decode(octets);
      const points = [];
      for (const l of texte.split("\n")) {
        if (!l) continue;
        const v = l.split("\t");
        const d = v[c.drapeaux] || "", ap = iso(v[c.apparition]);
        const sg = c.signaux === undefined || !v[c.signaux] ? [] : v[c.signaux].split(",").map((m) => { const x = m.split(":"); return codes[x[0]] ? { code: x[0], date: iso(x[1]) } : null; }).filter(Boolean);
        points.push({ siret: v[c.siret], nom: v[c.nom], enseigne: v[c.enseigne], naf: v[c.naf], creation: iso(v[c.creation]),
          lat: +v[c.lat], lon: +v[c.lon], adresse: v[c.adresse], cp: v[c.cp], commune: v[c.commune], insee: v[c.insee], nature: v[c.nature],
          tranche: v[c.tranche], d, ec: v[c.ecarte] || "", apparition: ap, nouvelle: ap > depuis, dom: d.includes("d"), emp: d.includes("e"), sg,
          tel: v[c.origine] === "a" ? "" : v[c.tel] || "", ligne: v[c.origine] === "a" ? v[c.tel] : "", mail: v[c.mail] || "", site: v[c.site] || "", origine: v[c.origine] === "a" ? "" : v[c.origine] || "" });
      }
      self.postMessage({ id, points });
    } catch (er) { self.postMessage({ id, erreur: String(er && er.message || er) }); }
  };
}
function latTuile(y, n) { const t = Math.PI - 2 * Math.PI * y / n; return 180 / Math.PI * Math.atan(.5 * (Math.exp(t) - Math.exp(-t))); }
function isoCompact(c) { return c && c.length === 8 ? c.slice(0, 4) + "-" + c.slice(4, 6) + "-" + c.slice(6) : ""; }
function court(n) {
  if (n < 1000) return fmt.format(n);
  if (n < 100000) return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(n / 1000) + NBSP + "k";
  return fmt.format(Math.round(n / 1000)) + NBSP + "k";
}

/* ---------- Le calque : un canevas au-dessus du fond, sous les prospects ---------- */
const CoucheCreations = L.Layer.extend({
  onAdd(map) {
    if (!map.getPane("creations")) { const p = map.createPane("creations"); p.style.zIndex = 350; p.style.pointerEvents = "none"; }
    this._canevas = L.DomUtil.create("canvas", "couche-creations", map.getPane("creations"));
    this._redessiner = () => { if (affichage.pret) return; cancelAnimationFrame(this._rf); this._rf = requestAnimationFrame(() => creations.dessiner()); };
    this._cacher = () => { this._canevas.style.opacity = "0"; };
    map.on("moveend zoomend resize", this._redessiner);
    map.on("move", this._suivre = () => { cancelAnimationFrame(this._rp); this._rp = requestAnimationFrame(() => this.peindre()); });
    map.on("zoomstart", this._cacher);
    this._clic = (e) => creations.clic(e);
    map.on("click", this._clic);
    this.peindre();
  },
  onRemove(map) {
    map.off("moveend zoomend resize", this._redessiner);
    map.off("move", this._suivre);
    map.off("zoomstart", this._cacher);
    map.off("click", this._clic);
    L.DomUtil.remove(this._canevas);
  },
  peindre() {
    const m = this._map;
    if (!m) return;
    const cv = this._canevas, taille = m.getSize(), r = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(taille.x * r) || cv.height !== Math.round(taille.y * r)) {
      cv.width = Math.round(taille.x * r); cv.height = Math.round(taille.y * r);
      cv.style.width = taille.x + "px"; cv.style.height = taille.y + "px";
    }
    L.DomUtil.setPosition(cv, m.containerPointToLayerPoint([0, 0]));
    cv.style.opacity = "1";
    const ctx = cv.getContext("2d");
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ctx.clearRect(0, 0, taille.x, taille.y);
    creations.bulles = []; creations.dessines = [];
    // La densité remplace points et bulles : une seule façon de lire la carte à la fois.
    if (!creations.index || affichage.mode === "densite") return;
    const cs = getComputedStyle(document.documentElement), v = (n, d) => cs.getPropertyValue(n).trim() || d;
    const coul = { texte: v("--texte", "#1d1d1f"), plein: v("--plein", "#fff"), orange: v("--orange", "#ff9500"), violet: v("--violet", "#af52de"),
      gris: v("--gris", "#8e8e93"), bleu: v("--bleu", "#0071e3") };
    if (creations.mode === "points") this.points(ctx, m, taille, coul);
    else this.bulles(ctx, m, taille, coul);
  },
  bulles(ctx, m, taille, coul) {
    const groupes = [];
    if (creations.mode === "deps") {
      creations.deps.forEach((d) => {
        if (creations.filtres.dep && d.code !== creations.filtres.dep) return;
        const n = creations.combien(d), nv = creations.filtres.nouvelles ? n : d.nv;
        if (n) groupes.push({ lat: d.lat, lon: d.lon, n, nv, boite: d.boite });
      });
    } else {
      const pas = 84, cases = new Map();
      creations.feuillesDans(m.getBounds().pad(.2)).forEach((t) => {
        const n = creations.combien(t);
        if (!n) return;
        const p = m.latLngToContainerPoint([t.lat, t.lon]), k = Math.floor(p.x / pas) + ":" + Math.floor(p.y / pas);
        const g = cases.get(k) || { x: 0, y: 0, n: 0, nv: 0 };
        g.x += p.x * n; g.y += p.y * n; g.n += n; g.nv += creations.filtres.nouvelles ? n : t.nv;
        cases.set(k, g);
      });
      cases.forEach((g) => { const ll = m.containerPointToLatLng([g.x / g.n, g.y / g.n]); groupes.push({ lat: ll.lat, lon: ll.lng, n: g.n, nv: g.nv }); });
    }
    ctx.font = "600 12.5px Inter, -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const rayonDe = (n) => Math.max(15, Math.min(34, 11 + 6.7 * Math.log10(n + 1), ctx.measureText(court(n)).width / 2 + 9));
    // Deux bulles qui se chevauchent n'en font qu'une, la plus grosse d'abord : la carte reste lisible de loin.
    const placees = [];
    groupes.sort((a, b) => b.n - a.n).forEach((g) => {
      const p = m.latLngToContainerPoint([g.lat, g.lon]), r = rayonDe(g.n);
      const voisine = placees.find((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < ((q.r + r) * .92) ** 2);
      if (!voisine) { placees.push({ x: p.x, y: p.y, r, n: g.n, nv: g.nv, lat: g.lat, lon: g.lon, boite: g.boite ? L.latLngBounds(g.boite) : null }); return; }
      voisine.n += g.n; voisine.nv += g.nv; voisine.r = rayonDe(voisine.n);
      if (voisine.boite && g.boite) voisine.boite.extend(L.latLngBounds(g.boite));
      else if (voisine.boite) voisine.boite.extend([g.lat, g.lon]);
      voisine.fusion = true;
    });
    const prospects = affichage.pret && affichage.mode === "bulles" ? affichage.aLEcran() : [];
    const avecBadge = !creations.filtres.nouvelles;
    placees.forEach((g) => {
      prospects.forEach((q) => {
        // Assez loin pour que la pastille des nouvelles (en haut à droite) ne touche pas la bulle des prospects.
        const dx = g.x - q.x, dy = g.y - q.y, d = Math.hypot(dx, dy), min = g.r + q.r + 6 + (avecBadge && g.nv ? 16 : 0);
        if (d >= min) return;
        const ux = d > .5 ? dx / d : .7071, uy = d > .5 ? dy / d : -.7071;
        g.x = q.x + ux * min; g.y = q.y + uy * min;
        if (ux < 0) g.badgeGauche = true;   // la pastille passe du côté opposé à la bulle des prospects
      });
    });
    placees.sort((a, b) => a.n - b.n).forEach((g) => {
      const p = { x: g.x, y: g.y };
      if (p.x < -60 || p.y < -60 || p.x > taille.x + 60 || p.y > taille.y + 60) return;
      const t = court(g.n), r = g.r;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = coul.plein; ctx.globalAlpha = .94; ctx.fill(); ctx.globalAlpha = 1;
      ctx.lineWidth = 2; ctx.strokeStyle = coul.violet; ctx.stroke();
      ctx.fillStyle = coul.texte; ctx.fillText(t, p.x, p.y + .5);
      if (g.nv && !creations.filtres.nouvelles) {
        const tv = court(g.nv), l = ctx.measureText(tv).width + 22, x = g.badgeGauche ? p.x - r * .55 - l + 8 : p.x + r * .55, y = p.y - r * .78;
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - 4, y - 9, l, 18, 9) : ctx.rect(x - 4, y - 9, l, 18);
        ctx.fillStyle = coul.orange; ctx.fill();
        etincelle(ctx, x + 6, y, 5.5, coul.plein, null);
        ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.fillText(tv, x + 13, y + .5); ctx.textAlign = "center";
      }
      creations.bulles.push({ x: p.x, y: p.y, r, centre: [g.lat, g.lon], boite: g.boite || null, fusion: !!g.fusion });
    });
  },
  points(ctx, m, taille, coul) {
    const cles = creations.feuillesDans(m.getBounds().pad(.1)).map((t) => t.cle);
    const rayon = TACTILE ? 4.6 : 3.8;
    const normaux = [], nouveaux = [], autres = [];
    creations.pointsDe(cles).forEach((x) => {
      if (!creations.passe(x)) return;
      const p = m.latLngToContainerPoint([x.lat, x.lon]);
      if (p.x < -10 || p.y < -10 || p.x > taille.x + 10 || p.y > taille.y + 10) return;
      const o = { px: p.x, py: p.y, point: x, r: x.nouvelle ? (TACTILE ? 9 : 8) : rayon };
      (x.nouvelle ? nouveaux : x.ec || x.dom ? autres : normaux).push(o);
    });
    // Dans l'ordre du dessin : au clic, on cherche d'abord ce qui est au-dessus (les nouvelles).
    creations.dessines = autres.concat(normaux, nouveaux);
    // D'abord un halo clair sous tous les points, puis les points : là où ils se serrent, la couleur l'emporte.
    const disques = (liste, r) => { ctx.beginPath(); liste.forEach((o) => { ctx.moveTo(o.px + r, o.py); ctx.arc(o.px, o.py, r, 0, 2 * Math.PI); }); };
    const lot = (liste, fond, alpha, contour) => {
      if (!liste.length) return;
      disques(liste, rayon + 1.3); ctx.globalAlpha = .9; ctx.fillStyle = contour; ctx.fill();
      disques(liste, rayon); ctx.globalAlpha = alpha; ctx.fillStyle = fond; ctx.fill();
      ctx.globalAlpha = 1;
    };
    lot(autres, coul.gris, .55, coul.plein);
    lot(normaux, coul.violet, 1, coul.plein);
    // Les étincelles aussi en deux passes : tous les contours clairs, puis toutes les couleurs.
    nouveaux.forEach((o) => etincelle(ctx, o.px, o.py, o.r, null, coul.plein));
    nouveaux.forEach((o) => etincelle(ctx, o.px, o.py, o.r, coul.orange, null));
    // Un signal récent (déménagement, nouvel établissement, premiers salariés) : un anneau bleu.
    const signales = creations.dessines.filter((o) => o.point.sg.length);
    if (signales.length) {
      ctx.beginPath(); signales.forEach((o) => { const r = o.r + 3.2; ctx.moveTo(o.px + r, o.py); ctx.arc(o.px, o.py, r, 0, 2 * Math.PI); });
      ctx.lineWidth = 3.4; ctx.strokeStyle = coul.plein; ctx.stroke();
      ctx.lineWidth = 1.8; ctx.strokeStyle = coul.bleu; ctx.stroke();
    }
    const ch = creations.choisi && creations.dessines.find((o) => o.point.siret === creations.choisi);
    if (ch) { ctx.beginPath(); ctx.arc(ch.px, ch.py, 11, 0, 2 * Math.PI); ctx.lineWidth = 3; ctx.strokeStyle = coul.bleu; ctx.stroke(); }
  }
});
// L'étincelle des nouvelles : une étoile à quatre branches.
function etincelle(ctx, x, y, r, fond, contour) {
  const p = r * .34;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + p * .35, y - p * .35, x + r, y);
  ctx.quadraticCurveTo(x + p * .35, y + p * .35, x, y + r);
  ctx.quadraticCurveTo(x - p * .35, y + p * .35, x - r, y);
  ctx.quadraticCurveTo(x - p * .35, y - p * .35, x, y - r);
  ctx.closePath();
  if (contour) { ctx.lineWidth = 2.6; ctx.lineJoin = "round"; ctx.strokeStyle = contour; ctx.stroke(); }
  if (fond) { ctx.fillStyle = fond; ctx.fill(); }
}

/* ---------- Les fiches ---------- */
function libelleNaf(code) { return creations.naf[code] || ""; }
function effectifCreation(x) { return TRANCHES_EFFECTIF[x.tranche] && x.tranche !== "NN" && x.tranche !== "00" ? TRANCHES_EFFECTIF[x.tranche] : x.emp ? "Emploie des salariés" : TRANCHES_EFFECTIF[x.tranche] || ""; }
function formeCreation(x) {
  const n = x.nature || "";
  if (n.charAt(0) === "1") return "Entrepreneur individuel";
  if (/^654[0-4]$/.test(n) || n === "6521") return "Société civile immobilière";
  if (n.slice(0, 2) === "92") return "Association";
  if (/^54/.test(n)) return "SARL";
  if (/^57/.test(n)) return "SAS";
  if (/^55|^56/.test(n)) return "Société anonyme";
  return "Société";
}
function nomCreation(x) { return nomLisible(x.enseigne && normaliser(x.enseigne) !== normaliser(x.nom) ? x.enseigne : x.nom); }
function ilYaTexte(iso) {
  const j = Math.round((dateLocale(aujourdhui()) - dateLocale(iso)) / 864e5);
  if (j < 0) return "démarre le " + dateTexte(iso);
  if (j < 1) return "aujourd'hui";
  if (j < 60) return "il y a " + pluriel(j, "jour");
  const m = moisDepuis(iso);
  return m < 24 ? "il y a " + pluriel(m, "mois", "mois") : "il y a deux ans";
}
function signesCreation(x) {
  const s = [];
  if (x.enseigne) s.push("enseigne");
  if (x.emp) s.push("salariés");
  if (x.d.includes("l")) s.push("local ouvert récemment");
  if (x.ligne) s.push("ligne du local à vérifier : " + telLisible(x.ligne));
  x.sg.forEach((g) => s.push(SIGNAUX_CREA[g.code].signe + " (" + dateTexte(g.date) + ")"));
  return s.join(", ");
}
function prospectDeCreation(x) {
  const ei = (x.nature || "").charAt(0) === "1";
  return {
    nom: x.nom, enseigne: x.enseigne, siren: x.siret.slice(0, 9), siret: x.siret, tel: telLisible(x.tel), mail: x.mail || "", site: x.site ? "https://" + x.site : "",
    source: x.origine ? majuscule(ORIGINES_TEL[x.origine] || "") : "",
    creation: x.creation, activite: libelleNaf(x.naf), naf: x.naf, effectif: effectifCreation(x),
    dirigeant: ei ? x.nom.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (t, a, b) => a + b.toUpperCase()) : "", qualite: ei ? "Entrepreneur individuel" : "",
    adresse: x.adresse, cp: x.cp, ville: x.commune, insee: x.insee, lat: x.lat, lon: x.lon, geo: x.d.includes("c") ? "commune" : "fichier",
    etab: null, signes: signesCreation(x), tempsRoute: "",
    origines: ["Créations récentes" + (creations.index ? ", mise à jour du " + dateTexte(creations.index.edition) : "")]
  };
}
async function ajouterCreations(liste) {
  const r = fusionner(liste.map(prospectDeCreation));
  noterImport({ nom: "Créations récentes", lignes: liste.length, ajoutes: r.ajoutes, resume: "Ajoutées depuis la carte des créations récentes" });
  await enregistrerTout();
  carte.construirePoints();
  recalculer("import");
  if (creations.couche) creations.couche.peindre();
  if (liste.some((x) => x.d.includes("c"))) placerManquants();
  if (partageActif()) partageEnvoyer();
  return r;
}

/* Les prospects sans numéro que les créations récentes connaissent : on lit les tuiles où ils se trouvent, et on ne remplit que
   ce qui manque. Un numéro signalé faux ne revient pas. */
const prospectsSansNumero = () => etat.prospects.filter((p) => !p.tel && !p.telFaux && /^\d{14}$/.test(p.siret || "") && p.creation && moisDepuis(p.creation) < 25);
async function completerNumeros() {
  const manquants = prospectsSansNumero().filter((p) => p.lat !== null && p.lon !== null);
  const cles = new Set();
  manquants.forEach((p) => {
    // Une petite marge : la position d'un export et celle de la tuile peuvent différer d'un cheveu.
    const m = .004;
    creations.feuilles.forEach((t) => { if (p.lat >= t.sud - m && p.lat <= t.nord + m && p.lon >= t.ouest - m && p.lon <= t.est + m) cles.add(t.cle); });
  });
  const liste = Array.from(cles), parSiret = new Map(manquants.map((p) => [p.siret, p]));
  let tels = 0, autres = 0;
  aura.debut();
  try {
    for (let i = 0; i < liste.length; i += 24) {   // par paquets : la mémoire des tuiles est comptée
      const lot = liste.slice(i, i + 24);
      await creations.charger(lot, true);
      creations.pointsDe(lot).forEach((x) => {
        const p = parSiret.get(x.siret);
        if (!p || !(x.tel || x.mail || x.site)) return;
        parSiret.delete(x.siret);
        const y = prospectDeCreation(x), champs = [];
        ["tel", "mail", "site"].forEach((k) => { if (y[k] && !p[k] && !(k === "mail" && p.mailManuel)) { p[k] = y[k]; champs.push(k); } });
        if (!champs.length) return;
        if (champs.includes("tel")) tels++; else autres++;
        if (!p.mailManuel) { p.source = y.source; champs.push("source"); }
        enrichir(p);
        partageNoter("prospect", p.id, champs);
      });
    }
  } finally { aura.fin(); }
  if (tels || autres) { await enregistrerTout(); recalculer("import"); if (partageActif()) partageEnvoyer(); }
  return { tels, autres };
}

function ouvrirCreations() { ouvrirSousVue(construireCreations, "creations"); }
function construireCreations(el) {
  const c = creations, ix = c.index, f = c.filtres;
  const changer = () => { c.enregistrer(); c.dessiner(); dessinerSousVue(true); };
  const ligneCase = (texte, coche, fn, fin, avant) => h("label", { class: "ligne" }, h("input", { type: "checkbox", checked: coche, onchange: fn, "data-k": "c:" + texte }), avant || null, h("span", null, texte), fin ? h("span", { class: "fin" }, fin) : null);
  ajouter(el, h("div", { class: "entete-vue" }, h("h2", null, "Créations récentes"),
    h("p", { class: "aide" }, "Toutes les entreprises de France créées depuis moins de deux ans" + (ix ? ", mises à jour le " + dateTexte(ix.edition) + "." : "."))));
  el.appendChild(h("div", { class: "groupe-liste" }, ligneCase("Afficher sur la carte", c.actif, (e) => { c.activer(e.target.checked).then(() => dessinerSousVue(true)); })));
  if (c.etat === "chargement") { el.appendChild(h("p", { class: "aide" }, "Chargement…")); return; }
  if (c.etat === "absent" || c.etat === "erreur" || c.etat === "ancien") {
    el.appendChild(h("div", { class: "alerte" }, icone("info"), h("p", null, c.etat === "absent" ? "Les créations récentes ne sont pas encore publiées. Elles arrivent à la prochaine mise à jour."
      : c.etat === "ancien" ? "Ce navigateur est trop ancien pour lire la carte des créations. Mettez-le à jour (Safari 16.4, Chrome 80 ou plus récents)."
        : "Les créations récentes n'ont pas pu être chargées. Vérifiez la connexion, puis rouvrez cette page.")));
    return;
  }
  if (!ix) return;
  el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Afficher"),
    h("div", { class: "groupe-liste" },
      ligneCase("Seulement les nouvelles", f.nouvelles, (e) => { f.nouvelles = e.target.checked; changer(); }, fmt.format(ix.nouvelles), h("span", { class: "etincelle-legende", "aria-hidden": "true" }, icone("etincelle"))),
      ligneCase("Avec un signal récent", f.signaux, (e) => { f.signaux = e.target.checked; changer(); },
        ix.signaux ? fmt.format(Object.values(ix.signaux).reduce((a, b) => a + b, 0)) : null, h("span", { class: "anneau-legende", "aria-hidden": "true" })),
      ix.tels ? ligneCase("Avec un téléphone", f.tels, (e) => { f.tels = e.target.checked; changer(); }, fmt.format(Object.values(ix.tels).reduce((a, b) => a + b, 0)), h("span", { class: "tel-legende", "aria-hidden": "true" }, icone("telephone"))) : null,
      ligneCase("Avec des salariés", f.salaries, (e) => { f.salaries = e.target.checked; changer(); }),
      ligneCase("Profils écartés d'habitude", f.ecartees, (e) => { f.ecartees = e.target.checked; changer(); }, "SCI, holdings…"),
      ligneCase("Adresses de domiciliation", f.domiciliees, (e) => { f.domiciliees = e.target.checked; changer(); })),
    h("p", { class: "aide" }, "Les nouvelles, marquées d'une étincelle, sont celles arrivées depuis le " + dateTexte(ix.depuis) + ". Un anneau bleu signale ce que les mises à jour ont révélé depuis six mois : un déménagement, un établissement de plus, des premiers salariés." +
      (ix.signaux && Object.keys(ix.signaux).length ? " En ce moment : " + Object.entries(ix.signaux).filter(([k]) => SIGNAUX_CREA[k]).map(([k, n]) => fmt.format(n) + " " + (n > 1 ? SIGNAUX_CREA[k].plusieurs : SIGNAUX_CREA[k].un)).join(", ") + "." : ""))));
  const sansNumero = ix.tels ? prospectsSansNumero().length : 0;
  if (sansNumero) {
    el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Vos prospects sans numéro"),
      h("p", { class: "aide" }, pluriel(sansNumero, "jeune entreprise") + " de vos prospects " + (sansNumero > 1 ? "n'ont" : "n'a") + " pas de téléphone. Les numéros trouvés depuis peuvent les compléter, sans toucher à ce que vous avez saisi."),
      h("div", { class: "actions" }, h("button", { class: "btn", type: "button", "data-k": "completer-numeros", onclick: async (e) => {
        chargement(e.currentTarget, true);
        try {
          const r = await completerNumeros();
          toast(r.tels || r.autres ? pluriel(r.tels, "numéro ajouté", "numéros ajoutés") + (r.autres ? ", " + pluriel(r.autres, "mail ou site en plus", "mails ou sites en plus") : "") + "." : "Aucun nouveau numéro pour vos prospects.");
        } finally { dessinerSousVue(true); }
      } }, icone("telephone"), "Compléter les numéros"))));
  }
  const choixSection = h("select", { class: "saisie", "aria-label": "Secteur d'activité", "data-k": "secteur", onchange: (e) => { f.section = e.target.value; changer(); } },
    h("option", { value: "" }, "Tous les secteurs"), Object.keys(SECTIONS).map((k) => h("option", { value: k, selected: f.section === k ? "selected" : null }, SECTIONS[k])));
  el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Secteur d'activité"), choixSection));
  const choixDep = h("select", { class: "saisie", "aria-label": "Département", "data-k": "departement", onchange: (e) => {
    f.dep = e.target.value; changer();
    const d = f.dep && c.deps.find((y) => y.code === f.dep);
    if (d) carte.map.flyToBounds(d.boite, Object.assign({ duration: REDUIT ? 0 : .8 }, carte.marges()));
  } }, h("option", { value: "" }, "Toute la France"),
    c.deps.slice().sort((a, b) => a.code.localeCompare(b.code)).map((d) => h("option", { value: d.code, selected: f.dep === d.code ? "selected" : null }, nomDepartement(d.code))));
  el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Département"), choixDep));
  el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Créées depuis moins de"),
    h("div", { class: "puces" }, [[3, "3 mois"], [6, "6 mois"], [12, "1 an"]].map(([m, t]) => puce(t, f.age === m, () => { f.age = f.age === m ? 0 : m; changer(); })))));

  // Ce que montre la carte, et l'ajout aux prospects.
  const cible = c.cible();
  let texte, liste = [];
  if (!c.actif) texte = "Activez l'affichage pour voir les créations sur la carte.";
  else if (c.mode === "deps") {
    const n = c.deps.reduce((t, d) => t + (f.dep && d.code !== f.dep ? 0 : c.combien(d)), 0);
    texte = pluriel(n, "entreprise") + (f.dep ? " dans le département " + nomDepartement(f.dep) : " en France") + " avec ces réglages" + (n !== ix.total && !f.dep ? ", " + fmt.format(ix.total) + " en tout" : "")
      + (f.age || f.section || f.salaries ? " (avant les filtres d'ancienneté, de secteur et de salariés, appliqués de près)" : "") + ". Touchez une bulle pour vous en approcher.";
  }
  else if (c.mode === "bulles") texte = "Environ " + pluriel(c.estimation, "entreprise") + " dans cette vue" + (f.section || f.salaries || f.age || f.dep ? " (avant les filtres appliqués de près)" : "") + ". Zoomez pour les voir une à une.";
  else {
    liste = c.pointsDe(c.feuillesDans(carte.map.getBounds()).map((t) => t.cle)).filter((x) => c.passe(x) && cible.dedans(x));
    const nv = liste.filter((x) => x.nouvelle).length;
    texte = pluriel(liste.length, "entreprise") + (cible.zone ? " dans la zone tracée et à l'écran" : " à l'écran") + (nv && !f.nouvelles ? ", dont " + pluriel(nv, "nouvelle", "nouvelles") : "") + (c.chargement ? ". Chargement…" : ".");
  }
  el.appendChild(h("p", { class: "aide", role: "status", "data-k": "etat-creations" }, texte));
  if (c.actif && c.mode !== "deps") {
    el.appendChild(h("div", { class: "actions" }, h("button", { class: "btn btn-plein", type: "button", onclick: () => c.ajouterCible() }, icone("plus"),
      cible.zone ? "Ajouter celles de la zone à mes prospects" : "Ajouter celles de l'écran à mes prospects")));
  }
  if (liste.length) {
    liste.sort((a, b) => (b.nouvelle - a.nouvelle) || (a.creation < b.creation ? 1 : a.creation > b.creation ? -1 : 0));
    el.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Les plus récentes ici"),
      h("div", { class: "groupe-liste" }, liste.slice(0, 40).map((x) => h("button", { class: "rang rang-creation", type: "button", "data-k": "cr:" + x.siret, onclick: () => ouvrirCreation(x) },
        x.nouvelle ? h("span", { class: "etincelle-legende", "aria-label": "Nouvelle" }, icone("etincelle")) : h("i", { style: { background: "var(--violet)" } }),
        h("span", null, h("strong", null, nomCreation(x)), h("span", { class: "sous" }, [libelleNaf(x.naf), x.commune].filter(Boolean).join(", "))),
        h("span", { class: "droite aide" }, ilYaTexte(x.creation)))))));
  }
  el.appendChild(h("p", { class: "aide" }, "Source : " + (ix.source || "Insee, base Sirene") + ", stock du " + dateTexte(ix.stock) + ". Sans les entreprises qui ont refusé la prospection. Prochaine mise à jour vers le " + dateTexte(prochaineMiseAJour(ix.edition)) + "."
    + (ix.tels ? " Téléphones, mails et sites : © les contributeurs d'OpenStreetMap (ODbL), Overture Maps (Meta, Microsoft, Foursquare et autres, CDLA Permissive 2.0 et Apache 2.0), ADEME, Agence Bio, FINESS, annuaire des diagnostiqueurs (Licence Ouverte), et les sites des entreprises." : "")));
}
function prochaineMiseAJour(iso) {
  const d = dateLocale(iso) || new Date();
  const j = d.getDate();
  if (j < 16) return isoLocal(new Date(d.getFullYear(), d.getMonth(), 16));
  return isoLocal(new Date(d.getFullYear(), d.getMonth() + 1, 2));
}

function ouvrirCreation(x) {
  creations.choisi = x.siret;
  if (creations.couche) creations.couche.peindre();
  ouvrirSousVue((el) => construireCreation(el, x), "creation:" + x.siret);
}
function construireCreation(el, x) {
  const deja = etat.parId.get(x.siret);
  const pseudo = { nom: x.nom, enseigne: x.enseigne, ville: x.commune, cp: x.cp, adresse: x.adresse };
  const lien = (href, texte) => h("a", { class: "btn btn-petit", href, target: "_blank", rel: "noopener" }, icone("lien"), texte);
  const lignes = [
    ["Créée le", dateTexte(x.creation) + ", " + ilYaTexte(x.creation)],
    ["Activité", [libelleNaf(x.naf), x.naf].filter(Boolean).join(", ")],
    ["Adresse", [adresseLisible(x.adresse), [x.cp, x.commune].filter(Boolean).join(" ")].filter(Boolean).join(", ") + (x.d.includes("c") ? " (position au centre de la commune)" : "")],
    ["Forme", formeCreation(x)],
    ["Effectif", effectifCreation(x) || "Non renseigné"],
    ["Établissement", x.d.includes("s") ? "Siège" + (x.d.includes("l") ? ", local ouvert récemment" : "") : "Établissement secondaire" + (x.d.includes("l") ? ", ouvert récemment" : "")],
    x.mail ? ["Mail", h("a", { href: "mailto:" + x.mail }, x.mail)] : null,
    x.site ? ["Site", h("a", { href: "https://" + x.site, target: "_blank", rel: "noopener" }, x.site)] : null,
    x.origine ? ["Coordonnées", majuscule(ORIGINES_TEL[x.origine] || "")] : null,
    ["SIRET", x.siret.replace(/^(\d{3})(\d{3})(\d{3})(\d{5})$/, "$1 $2 $3 $4")]
  ].filter(Boolean);
  x.sg.forEach((g) => lignes.push([SIGNAUX_CREA[g.code].titre, "repéré avec la mise à jour du " + dateTexte(g.date)]));
  if (x.dom) lignes.push(["À savoir", "Adresse partagée par de nombreuses jeunes entreprises : probablement une domiciliation"]);
  if (x.ec) lignes.push(["Profil", ECARTES_TEXTE[x.ec] + ", écarté d'habitude"]);
  ajouter(el, [
    h("div", { class: "entete-vue fiche" }, h("h2", null, nomCreation(x)),
      normaliser(nomCreation(x)) !== normaliser(x.nom) ? h("p", { class: "aide" }, nomLisible(x.nom)) : null,
      h("p", { class: "aide" }, [libelleNaf(x.naf), x.commune].filter(Boolean).join(", "))),
    x.nouvelle ? h("div", { class: "alerte nouvelle" }, h("span", { class: "etincelle-legende", "aria-hidden": "true" }, icone("etincelle")),
      h("p", null, "Nouvelle : arrivée avec la mise à jour du " + dateTexte(creations.index.edition) + ".")) : null,
    x.sg.length ? h("div", { class: "alerte bleue" }, h("span", { class: "anneau-legende", "aria-hidden": "true" }),
      h("p", null, x.sg.map((g) => SIGNAUX_CREA[g.code].titre).join(", ") + " : un bon moment pour appeler (nouvelle adresse, nouveau site ou nouvelle équipe à équiper).")) : null,
    h("dl", { class: "infos" }, lignes.map(([a, b]) => [h("dt", null, a), h("dd", null, b)])),
    x.tel ? h("div", { class: "actions" }, h("a", { class: "btn btn-plein", href: "tel:" + x.tel }, icone("telephone"), telLisible(x.tel))) : null,
    x.ligne ? h("p", { class: "aide" }, "Ligne du local, à vérifier : ", h("a", { href: "tel:" + x.ligne }, telLisible(x.ligne)), ". C'est celle d'un commerce du même métier à la même adresse sous un autre nom, souvent l'exploitant précédent.") : null,
    h("div", { class: "actions" }, deja
      ? h("button", { class: "btn btn-plein", type: "button", onclick: () => ouvrirFiche(deja) }, "Ouvrir sa fiche prospect")
      : h("button", { class: "btn btn-plein", type: "button", onclick: async (e) => {
        chargement(e.currentTarget, true);
        await ajouterCreations([x]);
        const p = etat.parId.get(x.siret);
        toast(nomCreation(x) + " est dans vos prospects.");
        if (p) ouvrirFiche(p);
      } }, icone("plus"), "Ajouter à mes prospects")),
    h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, x.tel ? "Vérifier son numéro" : "Trouver son numéro"),
      h("div", { class: "actions" }, recherchesNumero(pseudo).map((r) => lien(r.url, r.texte)))),
    h("div", { class: "actions" },
      lien("https://annuaire-entreprises.data.gouv.fr/etablissement/" + x.siret, "Annuaire des entreprises"),
      lien("https://www.google.com/maps/dir/?api=1&destination=" + x.lat + "," + x.lon, "Y aller"))
  ]);
}
