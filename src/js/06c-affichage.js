/* L'affichage de la carte : une seule règle pour les prospects et pour les créations récentes.
   De loin, ou là où il y a trop à lire, tout se regroupe en bulles ; de près, tout redevient des points, au même zoom
   pour les deux. L'anneau d'une bulle de prospects montre la part de chaque couleur de la légende (statut, âge, priorité
   ou secteur). Les bulles des créations s'écartent de celles des prospects au lieu de passer dessous. */

const AFF_ZOOM_POINTS = 12;       // à partir de ce zoom, toujours des points
const AFF_ZOOM_BULLES = 8;        // en dessous, toujours des bulles
const AFF_SEUIL_POINTS = 2500;    // entre les deux : des points tant que la vue en montre moins, prospects et créations ensemble
const AFF_PAS = 84;               // la maille du regroupement, en pixels
const AFF_SERRE = 12;             // plus de points que cela par maille, en moyenne : ils se cachent les uns les autres

const affichage = {
  mode: "points", bulles: [], couche: null, pret: false,

  preparer() {
    if (this.pret || !carte.map) return;
    this.pret = true;
    this.couche = new CoucheBulles().addTo(carte.map);
    carte.map.on("moveend zoomend resize", () => this.maj());
    quandChange((r) => { if (r.has("filtres") || r.has("zone") || r.has("import") || r.has("placement") || r.has("etat") || r.has("ouverture") || r.has("campagnes") || r.has("perimetre")) this.maj(); });
    this.appliquer();
  },
  maj() { cancelAnimationFrame(this._rf); this._rf = requestAnimationFrame(() => this.appliquer()); },

  // Points ou bulles : de près des points, de loin des bulles, et entre les deux selon ce que la vue contient.
  decider() {
    if (densite.actif) return "densite";
    const m = carte.map, z = m.getZoom();
    if (z >= AFF_ZOOM_POINTS) return "points";
    if (z < AFF_ZOOM_BULLES) return "bulles";
    const b = m.getBounds(), mailles = new Set();
    let n = 0;
    for (const p of etat.selection) {
      if (p.lat === null || !b.contains([p.lat, p.lon])) continue;
      if (++n > AFF_SEUIL_POINTS) return "bulles";
      const pt = m.latLngToContainerPoint([p.lat, p.lon]);
      mailles.add(Math.floor(pt.x / AFF_PAS) + ":" + Math.floor(pt.y / AFF_PAS));
    }
    if (n > 150 && n / mailles.size > AFF_SERRE) return "bulles";
    if (creations.actif && creations.index) n += creations.estimer(b);
    return n > AFF_SEUIL_POINTS ? "bulles" : "points";
  },
  appliquer() {
    if (!carte.map || !this.couche) return;
    const mode = this.decider();
    if (mode !== this.mode) {
      this.mode = mode;
      if (mode !== "points") carte.map.removeLayer(carte.couchePoints);
      else carte.couchePoints.addTo(carte.map);
      carte.legende();
    }
    if (mode === "densite") { densite.calculer(); densite.couche.peindre(); }
    this.calculer();
    this.couche.peindre();
    if (creations.couche) creations.dessiner();
  },

  // Les bulles des prospects : une maille de la vue, puis les bulles qui se touchent n'en font qu'une.
  calculer() {
    this.bulles = [];
    if (this.mode !== "bulles") return;
    const m = carte.map, b = m.getBounds().pad(.25), cases = new Map();
    for (const p of etat.selection) {
      if (p.lat === null || !b.contains([p.lat, p.lon])) continue;
      const pt = m.latLngToContainerPoint([p.lat, p.lon]), k = Math.floor(pt.x / AFF_PAS) + ":" + Math.floor(pt.y / AFF_PAS);
      let g = cases.get(k);
      if (!g) cases.set(k, g = { x: 0, y: 0, n: 0, parts: new Map(), sud: 90, nord: -90, ouest: 180, est: -180 });
      g.x += pt.x; g.y += pt.y; g.n++;
      const c = carte.couleurDe(p);
      g.parts.set(c, (g.parts.get(c) || 0) + 1);
      g.sud = Math.min(g.sud, p.lat); g.nord = Math.max(g.nord, p.lat); g.ouest = Math.min(g.ouest, p.lon); g.est = Math.max(g.est, p.lon);
    }
    const placees = [];
    Array.from(cases.values()).map((g) => Object.assign(g, { x: g.x / g.n, y: g.y / g.n, r: rayonBulle(g.n) })).sort((a, c) => c.n - a.n).forEach((g) => {
      const v = placees.find((q) => (q.x - g.x) ** 2 + (q.y - g.y) ** 2 < ((q.r + g.r) * .92) ** 2);
      if (!v) { placees.push(g); return; }
      v.x = (v.x * v.n + g.x * g.n) / (v.n + g.n); v.y = (v.y * v.n + g.y * g.n) / (v.n + g.n); v.n += g.n; v.r = rayonBulle(v.n);
      g.parts.forEach((n, c) => v.parts.set(c, (v.parts.get(c) || 0) + n));
      v.sud = Math.min(v.sud, g.sud); v.nord = Math.max(v.nord, g.nord); v.ouest = Math.min(v.ouest, g.ouest); v.est = Math.max(v.est, g.est);
    });
    // Le centre en coordonnées : la bulle suit la carte quand on la fait glisser.
    this.bulles = placees.map((g) => ({ centre: m.containerPointToLatLng([g.x, g.y]), r: g.r, n: g.n, parts: Array.from(g.parts.entries()).sort((a, c) => c[1] - a[1]),
      boite: L.latLngBounds([g.sud, g.ouest], [g.nord, g.est]) }));
  },
  // Les bulles des prospects telles qu'elles sont à l'écran, pour que celles des créations s'en écartent.
  aLEcran() {
    const m = carte.map;
    return this.bulles.map((g) => { const p = m.latLngToContainerPoint(g.centre); return { x: p.x, y: p.y, r: g.r }; });
  },
  clic(e) {
    if (this.mode === "densite" && !carte.outil) return densite.clic(e);
    if (this.mode !== "bulles" || carte.outil) return false;
    const m = carte.map, p = m.latLngToContainerPoint(e.latlng);
    const g = this.bulles.find((x) => { const c = m.latLngToContainerPoint(x.centre); return (c.x - p.x) ** 2 + (c.y - p.y) ** 2 <= (x.r + 4) ** 2; });
    if (!g) return false;
    const vide = g.boite.getNorth() - g.boite.getSouth() < 1e-4 && g.boite.getEast() - g.boite.getWest() < 1e-4;
    if (vide) m.flyTo(g.centre, Math.min(AFF_ZOOM_POINTS, m.getZoom() + 3), { duration: REDUIT ? 0 : .6 });
    else m.flyToBounds(g.boite.pad(.15), Object.assign({ duration: REDUIT ? 0 : .7, maxZoom: AFF_ZOOM_POINTS + 1 }, carte.marges()));
    return true;
  }
};
// La taille d'une bulle : elle grandit avec le nombre, sans jamais masquer la carte.
function rayonBulle(n) { return Math.max(TACTILE ? 17 : 15, Math.min(36, 11 + 6.7 * Math.log10(n + 1) + (court(n).length > 3 ? 2 : 0))); }

/* ---------- Le calque des bulles de prospects : un canevas au-dessus des créations ---------- */
const CoucheBulles = L.Layer.extend({
  onAdd(map) {
    if (!map.getPane("bulles")) { const p = map.createPane("bulles"); p.style.zIndex = 370; p.style.pointerEvents = "none"; }
    this._canevas = L.DomUtil.create("canvas", "couche-bulles", map.getPane("bulles"));
    this._suivre = () => { cancelAnimationFrame(this._rp); this._rp = requestAnimationFrame(() => this.peindre()); };
    this._cacher = () => { this._canevas.style.opacity = "0"; };
    map.on("move", this._suivre);
    map.on("zoomstart", this._cacher);
    this.peindre();
  },
  onRemove(map) {
    map.off("move", this._suivre);
    map.off("zoomstart", this._cacher);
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
    if (affichage.mode !== "bulles" || !affichage.bulles.length) return;
    const cs = getComputedStyle(document.documentElement), v = (n, d) => cs.getPropertyValue(n).trim() || d;
    const plein = v("--plein", "#fff"), texte = v("--texte", "#1d1d1f"), attenue = carte.attenue;
    ctx.font = "600 12.5px Inter, -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    affichage.bulles.slice().sort((a, b) => a.n - b.n).forEach((g) => {
      const p = m.latLngToContainerPoint(g.centre);
      if (p.x < -60 || p.y < -60 || p.x > taille.x + 60 || p.y > taille.y + 60) return;
      ctx.globalAlpha = attenue ? .45 : 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, g.r, 0, 2 * Math.PI);
      ctx.fillStyle = plein; ctx.fill();
      // L'anneau : la part de chaque couleur de la légende, en partant du haut.
      let a = -Math.PI / 2;
      const ecart = g.parts.length > 1 ? .04 : 0;
      g.parts.forEach(([c, n]) => {
        const da = 2 * Math.PI * n / g.n;
        ctx.beginPath(); ctx.arc(p.x, p.y, g.r - 2, a + ecart / 2, a + Math.max(ecart, da - ecart / 2));
        ctx.lineWidth = 4; ctx.lineCap = "butt"; ctx.strokeStyle = c; ctx.stroke();
        a += da;
      });
      ctx.fillStyle = texte; ctx.fillText(court(g.n), p.x, p.y + .5);
      ctx.globalAlpha = 1;
    });
  }
});
