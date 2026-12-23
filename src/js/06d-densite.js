/* La densité : la carte en hexagones, pour voir d'un coup d'œil où se concentrent les prospects à appeler, les rendez-vous pris
   ou les créations récentes. Une seule mesure à la fois, une seule teinte, plus foncée quand il y en a plus. Toucher un
   hexagone en fait la zone de travail : la liste ne montre plus que ses entreprises. */

const DENSITE_RAYON = 27;     // le rayon d'un hexagone, en pixels : il garde sa taille à l'écran, le zoom affine
const MESURES_DENSITE = [["appeler", "Prospects à appeler", "à appeler"], ["rdv", "Rendez-vous pris", "rendez-vous"], ["tous", "Tous les prospects", "prospects"], ["creations", "Créations récentes", "créations"]];

const densite = {
  actif: false, mesure: "appeler", hex: [], seuils: [], total: 0, tete: 0, couche: null, survol: "", prospects: null,

  preparer() {
    const b = $("#b-densite");
    ajouter(b, [icone("hexagone"), h("span", null, "Densité")]);
    b.addEventListener("click", () => this.activer(!this.actif));
    // Les prospects pris en compte : les filtres et le périmètre, mais pas la zone, pour pouvoir passer d'un hexagone à l'autre.
    quandChange(() => { this.prospects = null; if (this.actif) affichage.maj(); });
    const m = carte.map;
    m.on("mousemove", (e) => this.survoler(e));
    m.on("mouseout movestart", () => this.quitter());
  },
  activer(oui) {
    this.actif = !!oui;
    $("#b-densite").setAttribute("aria-pressed", String(this.actif));
    if (this.actif && !this.couche) this.couche = new CoucheDensite().addTo(carte.map);
    if (!this.actif && this.couche) { this.couche.remove(); this.couche = null; this.quitter(); }
    affichage.maj();
  },
  liste() {
    if (this.prospects) return this.prospects;
    const z = etat.zone;
    etat.zone = null;
    try { this.prospects = etat.prospects.filter((p) => p.lat !== null && passe(p)); } finally { etat.zone = z; }
    return this.prospects;
  },
  // La case d'un point : des hexagones pointe en haut, ancrés sur la carte (ils ne glissent pas quand on la déplace).
  cle(pt) {
    const R = DENSITE_RAYON, q = (Math.sqrt(3) / 3 * pt.x - pt.y / 3) / R, r = (2 / 3 * pt.y) / R, s = -q - r;
    let rq = Math.round(q), rr = Math.round(r);
    const rs = Math.round(s), dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
    if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
    return [rq, rr];
  },
  centre(q, r) { return L.point(DENSITE_RAYON * Math.sqrt(3) * (q + r / 2), DENSITE_RAYON * 1.5 * r); },
  sommets(c, retrait) { const R = DENSITE_RAYON - (retrait || 0), l = []; for (let k = 0; k < 6; k++) { const a = Math.PI / 180 * (60 * k - 30); l.push([c.x + R * Math.cos(a), c.y + R * Math.sin(a)]); } return l; },
  calculer() {
    const m = carte.map, z = m.getZoom(), vue = m.getBounds().pad(.12), cases = new Map();
    const poser = (lat, lon, fn) => { const [q, r] = this.cle(m.project([lat, lon], z)), k = q + ":" + r; let c = cases.get(k); if (!c) cases.set(k, c = { k, q, r, n: 0, appeler: 0, rdv: 0, crea: 0 }); fn(c); };
    if (this.mesure === "creations") {
      if (creations.index) {
        const feuilles = creations.feuillesDans(vue);
        // De loin, chaque petite zone des créations compte à son centre ; de près, entreprise par entreprise.
        const cote = feuilles.length ? Math.abs(m.project([feuilles[0].nord, feuilles[0].ouest], z).x - m.project([feuilles[0].nord, feuilles[0].est], z).x) : 0;
        if (cote > DENSITE_RAYON * 1.6 && z >= CREA_ZOOM_DEPS + 1) { creations.charger(feuilles.map((t) => t.cle)).then(() => { if (this.actif && !this._relu) { this._relu = true; affichage.maj(); } }); creations.pointsDe(feuilles.map((t) => t.cle)).forEach((x) => { if (creations.passe(x) && vue.contains([x.lat, x.lon])) poser(x.lat, x.lon, (c) => { c.crea++; }); }); }
        else feuilles.forEach((t) => { const n = creations.combien(t); if (n) poser(t.lat, t.lon, (c) => { c.crea += n; }); });
        this._relu = !creations.enCours.size;
      } else if (creations.etat !== "chargement" && creations.etat !== "absent") creations.chargerIndex().then(() => { if (this.actif && creations.index) affichage.maj(); });
    } else this.liste().forEach((p) => {
      if (!vue.contains([p.lat, p.lon])) return;
      const st = etatDe(p).statut || "";
      poser(p.lat, p.lon, (c) => { c.n++; if (p.tel && !ISSUES_FINALES.includes(st)) c.appeler++; if (st === "rdv") c.rdv++; });
    });
    const valeur = (c) => (this.mesure === "creations" ? c.crea : this.mesure === "tous" ? c.n : c[this.mesure]);
    this.hex = Array.from(cases.values()).map((c) => Object.assign(c, { v: valeur(c) })).filter((c) => c.v > 0).sort((a, b) => a.v - b.v);
    const l = this.hex.map((c) => c.v), n = l.length;
    this.total = l.reduce((a, b) => a + b, 0);
    this.tete = l.slice(-5).reduce((a, b) => a + b, 0);
    // Cinq classes au plus : chacune compte à peu près autant d'hexagones, sans jamais séparer deux valeurs égales.
    this.seuils = Array.from(new Set([.3, .55, .75, .9].map((p) => l[Math.min(n - 1, Math.floor(n * p))]))).filter((x) => x > l[0]);
    this.legende();
  },
  classe(v) { let k = 0; while (k < this.seuils.length && v >= this.seuils[k]) k++; return this.seuils.length ? k / this.seuils.length : 1; },
  teinte(part) { return .16 + .72 * part; },
  trouver(latlng) { const [q, r] = this.cle(carte.map.project(latlng, carte.map.getZoom())); return this.hex.find((c) => c.q === q && c.r === r) || null; },
  survoler(e) {
    if (!this.actif || carte.outil || TACTILE) return;
    const c = this.trouver(e.latlng), k = c ? c.k : "";
    if (k !== this.survol) { this.survol = k; if (this.couche) this.couche.peindre(); }
    if (!c) { bulle.cacher(); return; }
    const o = e.originalEvent;
    bulle.montrer(o.clientX, o.clientY, c.crea ? "Créations récentes" : pluriel(c.n, "prospect"), c.crea ? [[fmt.format(c.crea), "entreprises de moins de deux ans"]] : [[fmt.format(c.appeler), "à appeler"], [fmt.format(c.rdv), "rendez-vous pris"]]);
  },
  quitter() { if (this.survol) { this.survol = ""; if (this.couche) this.couche.peindre(); } bulle.cacher(); },
  // Un hexagone touché devient la zone : la liste, la campagne et les tournées s'y limitent.
  clic(e) {
    if (!this.actif) return false;
    const c = this.trouver(e.latlng);
    bulle.cacher();
    if (!c) return true;
    const m = carte.map, z = m.getZoom(), l = this.sommets(this.centre(c.q, c.r)).map((s) => { const p = m.unproject(s, z); return [p.lng, p.lat]; });
    l.push(l[0]);
    const g = { type: "Polygon", coordinates: [l] };
    etat.zone = { type: "lasso", geometrie: g, boite: boiteGeometrie(g), centre: null, hexagone: true };
    carte.dessinerZone(true);
    recalculer("zone");
    reglageZone();
    if (c.crea) { if (!creations.actif) creations.activer(true); ouvrirCreations(); }
    else if (ongletActuel !== "prospects") montrerOnglet("prospects");
    return true;
  },
  legende() {
    const l = $("#legende");
    if (!l || !this.actif) return;
    vider(l);
    const mesures = MESURES_DENSITE.filter(([k]) => k !== "creations" || creations.etat !== "absent");
    const choix = h("select", { "aria-label": "Ce que montre la densité", onchange: (e) => { this.mesure = e.target.value; this._relu = false; affichage.maj(); } }, mesures.map(([k, t]) => h("option", { value: k, selected: k === this.mesure || null }, t)));
    const min = this.hex.length ? this.hex[0].v : 0, bornes = [min].concat(this.seuils), nb = this.seuils.length;
    ajouter(l, [choix, h("span", { class: "echelle-densite", role: "img", "aria-label": fr("De " + min + " à " + (this.hex.length ? this.hex[this.hex.length - 1].v : 0) + " par hexagone") },
      bornes.map((b, k) => h("span", null, h("i", { style: "background: color-mix(in srgb, var(--serie-1) " + Math.round(100 * this.teinte(nb ? k / nb : 1)) + "%, var(--plein))" }), court(b) + (k === bornes.length - 1 ? " et plus" : "")))),
      this.hex.length > 8 && this.total ? h("span", { class: "retenir-carte" }, pct(this.tete / this.total) + " tiennent dans les 5 hexagones les plus foncés.") : null]);
  }
};

const CoucheDensite = L.Layer.extend({
  onAdd(map) {
    if (!map.getPane("densite")) { const p = map.createPane("densite"); p.style.zIndex = 355; p.style.pointerEvents = "none"; }
    this._canevas = L.DomUtil.create("canvas", "couche-densite", map.getPane("densite"));
    this._suivre = () => { cancelAnimationFrame(this._rp); this._rp = requestAnimationFrame(() => this.peindre()); };
    this._cacher = () => { this._canevas.style.opacity = "0"; };
    map.on("move", this._suivre);
    map.on("zoomstart", this._cacher);
  },
  onRemove(map) { map.off("move", this._suivre); map.off("zoomstart", this._cacher); L.DomUtil.remove(this._canevas); },
  peindre() {
    const m = this._map;
    if (!m) return;
    const cv = this._canevas, taille = m.getSize(), r = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(taille.x * r) || cv.height !== Math.round(taille.y * r)) { cv.width = Math.round(taille.x * r); cv.height = Math.round(taille.y * r); cv.style.width = taille.x + "px"; cv.style.height = taille.y + "px"; }
    L.DomUtil.setPosition(cv, m.containerPointToLayerPoint([0, 0]));
    cv.style.opacity = "1";
    const ctx = cv.getContext("2d");
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ctx.clearRect(0, 0, taille.x, taille.y);
    if (!densite.actif) return;
    const cs = getComputedStyle(document.documentElement), v = (n, d) => cs.getPropertyValue(n).trim() || d, serie = v("--serie-1", "#0071e3"), texte = v("--texte", "#1d1d1f"), sombre = cs.colorScheme.includes("dark");
    const origine = m.getPixelBounds().min;
    ctx.font = "600 12px Inter, -apple-system, BlinkMacSystemFont, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    densite.hex.forEach((c) => {
      const w = densite.centre(c.q, c.r), p = { x: w.x - origine.x, y: w.y - origine.y };
      if (p.x < -40 || p.y < -40 || p.x > taille.x + 40 || p.y > taille.y + 40) return;
      const part = densite.classe(c.v), a = densite.teinte(part), vu = c.k === densite.survol;
      ctx.beginPath();
      densite.sommets(p, 1).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.globalAlpha = Math.min(1, a + (vu ? .1 : 0)); ctx.fillStyle = serie; ctx.fill();
      ctx.globalAlpha = 1;
      if (vu) { ctx.lineWidth = 2; ctx.strokeStyle = texte; ctx.stroke(); }
      // Le nombre, là où il y en a le plus : le reste se lit au survol.
      if (part >= .7 || vu) { ctx.fillStyle = a > .55 ? "#fff" : sombre ? "#fff" : texte; ctx.fillText(court(c.v), p.x, p.y + .5); }
    });
  }
});
