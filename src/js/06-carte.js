/* La carte : fond Plan IGN passé en monochrome, un point par prospect (sa couleur dit son statut, sa taille sa priorité),
   les zones (rayon, temps de route, lasso), la vague radar, le repère du prospect choisi, la route d'une journée
   et les contours des secteurs. */

const PALETTE_GROUPES = ["--bleu", "--orange", "--vert", "--violet", "--rouge", "--cyan", "#ff2d55", "--indigo", "#a2845e", "#00c7be", "#d4a200", "--gris"];
const TACTILE = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

const carte = {
  map: null, svg: null, points: new Map(), visibles: new Set(), couleurs: {}, palette: [], attenue: false,
  zoneCouche: null, journeeCouche: null, secteursCouche: null, lieuCouche: null, outil: "", lasso: null, lieu: null,

  init() {
    const m = this.map = L.map("plan", { zoomControl: false, preferCanvas: true, worldCopyJump: true, minZoom: 4, maxZoom: 19, zoomSnap: .5 });
    this.svg = L.svg({ padding: .5 });
    L.control.zoom({ position: "bottomright", zoomInTitle: "Zoom avant", zoomOutTitle: "Zoom arrière" }).addTo(m);
    L.tileLayer("https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}", {
      minZoom: 4, maxZoom: 19, attribution: "Fond : <a href=\"https://www.ign.fr/\" target=\"_blank\" rel=\"noopener\">IGN</a>, Plan IGN", crossOrigin: true
    }).addTo(m);
    m.attributionControl.setPrefix(false);
    m.setView([46.6, 2.4], 6);
    this.couchePoints = L.layerGroup().addTo(m);
    this.lireCouleurs();
    const mq = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
    if (mq && mq.addEventListener) mq.addEventListener("change", () => { this.lireCouleurs(); this.recolorer(); dessinerPerimetres(); });
    m.on("click", (e) => this.clic(e));
  },
  lireCouleurs() {
    const cs = getComputedStyle(document.documentElement), v = (n) => cs.getPropertyValue(n).trim();
    const c = this.couleurs = { bleu: v("--bleu") || "#0071e3", vert: v("--vert") || "#34c759", cyan: v("--cyan") || "#32ade6", indigo: v("--indigo") || "#5856d6",
      gris: v("--gris") || "#8e8e93", contour: v("--plein") || "#fff", texte: v("--texte") || "#1d1d1f" };
    STATUTS.forEach((s) => { c["statut" + s.code] = v(s.var) || "#888"; });
    this.palette = PALETTE_GROUPES.map((x) => (x.startsWith("--") ? v(x) || "#888" : x));
  },
  couleurGroupe(nom) { const i = nomsDeGroupes().indexOf(nom); return i < 0 ? this.couleurs.gris : this.palette[i % this.palette.length]; },
  couleurDe(p) {
    const c = this.couleurs, mode = etat.couleur;
    if (mode === "groupe") {
      const g = (this._groupesProvisoires && this._groupesProvisoires[p.id]) || etatDe(p).groupe;
      return g ? this.couleurGroupe(g) : c.gris;
    }
    if (mode === "age") {
      const m = p.mois;
      return m === null ? c.gris : m < 3 ? c.vert : m < 6 ? c.cyan : m < 12 ? c.bleu : m < 24 ? c.indigo : c.gris;
    }
    if (mode === "priorite") return p.niveau === "haute" ? c.bleu : p.niveau === "moyenne" ? c.cyan : c.gris;
    return c["statut" + (etatDe(p).statut || "")];
  },
  // La taille dit la priorité : un prospect prometteur se voit de loin.
  rayonDe(p) { const b = p.niveau === "haute" ? 7 : p.niveau === "moyenne" ? 5.5 : 4.5; return TACTILE ? b + 1 : b; },
  style(p) {
    return { radius: this.rayonDe(p), weight: 1.5, color: this.couleurs.contour, fillColor: this.couleurDe(p), fillOpacity: this.attenue ? .3 : .95, opacity: this.attenue ? .4 : 1 };
  },
  // Un point par prospect placé, créé une fois ; la sélection les ajoute ou les retire.
  construirePoints() {
    this.couchePoints.clearLayers(); this.points.clear(); this.visibles.clear();
    for (const p of etat.prospects) {
      if (p.lat === null) continue;
      const mk = L.circleMarker([p.lat, p.lon], Object.assign(this.style(p), { bubblingMouseEvents: false }));
      mk.on("click", () => { ouvrirFiche(p); this.signaler(p); });
      // Toujours un élément, jamais une chaîne : Leaflet lirait un nom d'entreprise comme du HTML.
      if (!TACTILE) mk.bindTooltip(() => h("span", null, nomAffiche(p)), { direction: "top", offset: [0, -6], opacity: 1 });
      this.points.set(p.id, mk);
    }
  },
  afficherSelection(vague) {
    const voulus = new Set(etat.selection.filter((p) => p.lat !== null).map((p) => p.id));
    for (const id of this.visibles) if (!voulus.has(id)) { this.couchePoints.removeLayer(this.points.get(id)); this.visibles.delete(id); }
    const nouveaux = [];
    for (const id of voulus) if (!this.visibles.has(id)) { const mk = this.points.get(id); if (mk) { this.couchePoints.addLayer(mk); this.visibles.add(id); nouveaux.push([id, mk]); } }
    if (vague && nouveaux.length) {
      const b = L.latLngBounds(nouveaux.map(([, m]) => m.getLatLng()));
      const c = b.getCenter();
      const pts = nouveaux.map(([id, mk]) => {
        const base = this.rayonDe(etat.parId.get(id));
        return { d: km(c.lat, c.lng, mk.getLatLng().lat, mk.getLatLng().lng), afficher: (k) => mk.setRadius(base * k), w: 0 };
      });
      anim.vague(this, pts, [c.lat, c.lng]);
    }
  },
  recolorer() {
    for (const [id, mk] of this.points) { const p = etat.parId.get(id); if (p) mk.setStyle(this.style(p)); }
    this.legende();
    if (affichage.pret) affichage.maj();
  },
  attenuer(oui) {
    if (this.attenue === !!oui) return;
    this.attenue = !!oui;
    this.recolorer();
  },
  cadrer(liste) {
    const l = (liste || etat.selection).filter((p) => p.lat !== null);
    if (!l.length) return;
    this.cadrerPoints(l.map((p) => [p.lat, p.lon]));
  },
  cadrerPoints(pts) {
    if (!pts.length) return;
    feuille.voirCarte();
    const b = L.latLngBounds(pts);
    if (REDUIT) this.map.fitBounds(b.pad(.08), this.marges());
    else this.map.flyToBounds(b.pad(.08), Object.assign({ duration: .8 }, this.marges()));
  },
  marges() {
    const large = window.innerWidth > 1000;
    return large ? { paddingTopLeft: [largeurPrise() + 18, 80], paddingBottomRight: [largeurTiroir() + 70, 70], maxZoom: 14 } : { paddingTopLeft: [20, 130], paddingBottomRight: [20, Math.round(window.innerHeight * .45)], maxZoom: 14 };
  },
  // L'onde radar de la vague : un cercle qui s'élargit et s'efface.
  anneau(centre) {
    const c = L.circle(centre, { radius: 10, renderer: this.svg, color: this.couleurs.bleu, weight: 2, fill: false, opacity: .9, interactive: false }).addTo(this.map);
    return { rayon: (k, o) => { c.setRadius(Math.max(10, k * 1000)); c.setStyle({ opacity: Math.max(0, o) * .9 }); }, retirer: () => c.remove() };
  },
  // Le repère : deux ondes autour du prospect choisi et son nom au-dessus, qui suivent la carte.
  signaler(p, texte) {
    if (!p || p.lat === null || p.lat === undefined) return;
    const conteneur = $("#plan");
    let v = $(".repere", conteneur);
    if (!v) { v = h("div", { class: "repere", "aria-hidden": "true" }, h("i"), h("i"), h("span")); conteneur.appendChild(v); }
    $("span", v).textContent = fr(texte || nomAffiche(p));
    const placer = () => { const pt = this.map.latLngToContainerPoint([p.lat, p.lon]); v.style.left = pt.x + "px"; v.style.top = pt.y + "px"; };
    placer();
    if (this._suivre) this.map.off("move zoom", this._suivre);
    this._suivre = placer;
    this.map.on("move zoom", placer);
    if (this._tl) this._tl.kill();
    this._tl = anim.repere(v);
    clearTimeout(this._fin);
    this._fin = setTimeout(() => { this.map.off("move zoom", placer); }, 4200);
  },
  allerA(p, zoom) {
    if (!p || p.lat === null || p.lat === undefined) return;
    feuille.voirCarte();
    const z = Math.max(this.map.getZoom(), zoom || 14);
    const large = window.innerWidth > 1000;
    // Le prospect au milieu de la partie visible de la carte : à droite du panneau sur ordinateur, au-dessus de la feuille sur téléphone.
    const pt = this.map.project([p.lat, p.lon], z).subtract(large ? [Math.round((largeurPrise() - largeurTiroir()) / 2), 0] : [0, -Math.round(window.innerHeight * .24)]);
    const cible = this.map.unproject(pt, z);
    const texte = p.titre || null;
    if (REDUIT) { this.map.setView(cible, z); this.signaler(p, texte); return; }
    this.map.flyTo(cible, z, { duration: .7 });
    this.map.once("moveend", () => this.signaler(p, texte));
  },

  /* ---------- Les zones ---------- */
  choisirOutil(type) {
    this.finLasso();
    this.outil = this.outil === type ? "" : type;
    $$(".outils-zone button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.zone === this.outil)));
    $("#app").classList.toggle("pointer", this.outil === "rayon" || this.outil === "temps" || this.outil === "point");
    $("#app").classList.toggle("lasso", this.outil === "lasso");
    if (this.outil === "lasso") this.debutLasso();
    reglageZone();
  },
  clic(e) {
    if (!this.outil && affichage.clic(e)) return;
    if (this.outil === "point" && this.surClic) { const fn = this.surClic; this.surClic = null; this.choisirOutil(""); fn(e.latlng); return; }
    if (this.outil === "rayon") { this.zoneRayon([e.latlng.lat, e.latlng.lng], etat.zone && etat.zone.type === "rayon" ? etat.zone.km : 10); this.choisirOutil(""); }
    else if (this.outil === "temps") { this.zoneTemps([e.latlng.lat, e.latlng.lng], etat.zone && etat.zone.type === "temps" ? etat.zone.minutes : 20); this.choisirOutil(""); }
  },
  zoneRayon(centre, kmv, lieu) {
    etat.zone = { type: "rayon", centre, km: kmv, lieu: lieu || "" };
    this.dessinerZone(true);
    recalculer("zone");
  },
  async zoneTemps(centre, minutes, lieu) {
    etat.zone = { type: "temps", centre, minutes, lieu: lieu || "", attente: true, geometrie: null };
    this.dessinerZone(false);
    reglageZone();
    try {
      const g = await aura.pendant(isochrone(centre[0], centre[1], minutes));
      if (!etat.zone || etat.zone.type !== "temps" || etat.zone.centre !== centre) return;
      etat.zone.geometrie = g; etat.zone.boite = boiteGeometrie(g); etat.zone.attente = false;
      this.dessinerZone(true);
      recalculer("zone");
    } catch (er) {
      toast(er.message, "erreur");
      if (etat.zone && etat.zone.type === "temps" && etat.zone.attente) { etat.zone = null; this.dessinerZone(); recalculer("zone"); }
    }
    reglageZone();
  },
  effacerZone() {
    etat.zone = null;
    this.dessinerZone();
    recalculer("zone");
    reglageZone();
  },
  dessinerZone(animer) {
    if (this.zoneCouche) { this.zoneCouche.remove(); this.zoneCouche = null; }
    const z = etat.zone;
    if (!z) return;
    const bleu = this.couleurs.bleu;
    const style = { renderer: this.svg, color: bleu, weight: 2, fillColor: bleu, fillOpacity: .07, interactive: false };
    const g = L.layerGroup();
    if (z.type === "rayon") g.addLayer(L.circle(z.centre, Object.assign({ radius: z.km * 1000 }, style)));
    else if (z.geometrie) g.addLayer(L.geoJSON(z.geometrie, { style: () => style, renderer: this.svg, interactive: false }));
    if (z.centre) g.addLayer(L.circleMarker(z.centre, { renderer: this.svg, radius: 6, color: this.couleurs.contour, weight: 2.5, fillColor: bleu, fillOpacity: 1, interactive: false }));
    this.zoneCouche = g.addTo(this.map);
    if (animer) {
      const chemins = [];
      g.eachLayer((c) => { if (c.eachLayer) c.eachLayer((x) => x._path && chemins.push(x._path)); else if (c._path && !(c instanceof L.CircleMarker && !(c instanceof L.Circle))) chemins.push(c._path); });
      anim.contour(chemins);
    }
  },
  // Le lasso : un tracé au doigt ou à la souris, fermé au relâché.
  debutLasso() {
    const el = $("#plan"), m = this.map;
    m.dragging.disable(); m.doubleClickZoom.disable();
    let trace = null, ligne = null;
    const pos = (ev) => m.mouseEventToLatLng(ev);
    const bas = (ev) => {
      if (ev.button !== undefined && ev.button !== 0) return;
      if (ev.target.closest && ev.target.closest(".leaflet-control")) return;
      ev.preventDefault();
      try { el.setPointerCapture(ev.pointerId); } catch (e) { /* rien */ }
      trace = [pos(ev)];
      ligne = L.polyline(trace, { renderer: this.svg, color: this.couleurs.bleu, weight: 3, dashArray: "6 6", interactive: false }).addTo(m);
    };
    const bouge = (ev) => { if (!trace) return; trace.push(pos(ev)); ligne.setLatLngs(trace); };
    const haut = () => {
      if (!trace) return;
      const t = trace; trace = null; ligne.remove();
      if (t.length < 4) return;
      const anneauGeo = t.map((p) => [p.lng, p.lat]); anneauGeo.push(anneauGeo[0]);
      const g = { type: "Polygon", coordinates: [anneauGeo] };
      etat.zone = { type: "lasso", geometrie: g, boite: boiteGeometrie(g), centre: null };
      this.choisirOutil("");
      this.dessinerZone(true);
      recalculer("zone");
    };
    el.addEventListener("pointerdown", bas); el.addEventListener("pointermove", bouge); el.addEventListener("pointerup", haut); el.addEventListener("pointercancel", haut);
    this.lasso = () => {
      el.removeEventListener("pointerdown", bas); el.removeEventListener("pointermove", bouge); el.removeEventListener("pointerup", haut); el.removeEventListener("pointercancel", haut);
      m.dragging.enable(); m.doubleClickZoom.enable();
      if (ligne) ligne.remove();
    };
  },
  finLasso() { if (this.lasso) { this.lasso(); this.lasso = null; } },

  // Ma position : un point bleu et le cercle de sa précision, comme dans une app de cartes.
  montrerPosition(p) {
    if (this.positionCouche) this.positionCouche.remove();
    if (!p) { this.positionCouche = null; return; }
    const c = [p.lat, p.lon], bleu = this.couleurs.bleu, g = L.layerGroup();
    if (p.precision > 25 && p.precision < 3000) g.addLayer(L.circle(c, { renderer: this.svg, radius: p.precision, stroke: false, fillColor: bleu, fillOpacity: .12, interactive: false }));
    g.addLayer(L.circleMarker(c, { renderer: this.svg, radius: 8, color: "#ffffff", weight: 3, fillColor: bleu, fillOpacity: 1, interactive: false }));
    this.positionCouche = g.addTo(this.map);
  },

  // Un lieu cherché : une épingle, et de quoi en faire une zone.
  epingler(lieu) {
    if (this.lieuCouche) this.lieuCouche.remove();
    this.lieuCouche = L.circleMarker([lieu.lat, lieu.lon], { renderer: this.svg, radius: 8, color: this.couleurs.contour, weight: 3, fillColor: this.couleurs.texte, fillOpacity: 1, interactive: false }).addTo(this.map);
    const z = Math.max(this.map.getZoom(), lieu.type === "municipality" ? 11 : 14);
    if (REDUIT) this.map.setView([lieu.lat, lieu.lon], z); else this.map.flyTo([lieu.lat, lieu.lon], z, { duration: .7 });
  },

  /* ---------- La route d'une journée ---------- */
  dessinerJournee(plan, animer) {
    if (this.journeeCouche) { this.journeeCouche.remove(); this.journeeCouche = null; }
    if (this.etapesCouche) { this.etapesCouche.remove(); this.etapesCouche = null; }
    this._planJournee = plan && plan.points.length ? plan : null;
    this._sigRdvs = "";
    if (!this._planJournee) return;
    const g = L.layerGroup();
    const latlngs = plan.trace && plan.trace.length > 1 ? plan.trace : plan.points.map((x) => [x.lat, x.lon]);
    let ligne = null;
    if (latlngs.length > 1 && !plan.sansRoute) {
      g.addLayer(L.polyline(latlngs, { renderer: this.svg, color: this.couleurs.contour, weight: 9, opacity: .95, lineCap: "round", lineJoin: "round", interactive: false }));
      ligne = L.polyline(latlngs, { renderer: this.svg, color: this.couleurs.bleu, weight: 5, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false, dashArray: plan.estime ? "1 9" : null });
      g.addLayer(ligne);
    }
    this.journeeCouche = g.addTo(this.map);
    const marqueurs = this.etapesJournee();
    if (!this._suivreJournee) { this._suivreJournee = () => { if (this._planJournee) this.etapesJournee(); }; this.map.on("zoomend", this._suivreJournee); }
    if (animer && ligne) anim.trace(ligne._path, marqueurs.map((m) => m._icon && m._icon.firstChild));
  },
  // Les rendez-vous du jour de toute l'équipe, sans route : où l'on se trouve aujourd'hui.
  montrerRdvs(rdvs) {
    const l = rdvs.filter((r) => posDe(r)), sig = l.length ? l.map((r) => r.id + r.heure + r.lat + r.lon).join("|") : "-";
    if (this._sigRdvs === sig) return;
    this.dessinerJournee(l.length ? { points: l.map((r) => ({ type: "rdv", lat: r.lat, lon: r.lon, rdv: r })), trace: null, estime: true, sansRoute: true } : null);
    this._sigRdvs = sig;
  },
  // Les étiquettes des étapes. Deux étapes trop proches à l'écran pour être lues partagent une étiquette (« 9 h 30, 11 h ») ;
  // au zoom, elles se séparent.
  etapesJournee() {
    if (this.etapesCouche) { this.etapesCouche.remove(); this.etapesCouche = null; }
    const plan = this._planJournee;
    if (!plan) return [];
    const groupes = [];
    const depart = plan.points.find((x) => x.type === "depart");
    const nomLieu = (x) => (x.lieu === "domicile" ? "Domicile" : x.lieu === "agence" ? "Agence" : "Départ");
    plan.points.forEach((x) => {
      if (x.type === "retour" && (!depart || depart.lieu === x.lieu || km(depart.lat, depart.lon, x.lat, x.lon) < .3)) return;
      const texte = x.type === "depart" ? nomLieu(x) : x.type === "retour" ? "Retour, " + nomLieu(x).toLowerCase() : heureTexte(minutesDe(x.rdv.heure));
      const px = this.map.latLngToLayerPoint([x.lat, x.lon]);
      const voisin = groupes.find((gr) => gr.px.distanceTo(px) < 64);
      if (voisin) { voisin.textes.push(texte); voisin.points.push(x); if (voisin.classe !== "bout" && x.type === "rdv") voisin.classe = "rdv"; return; }
      groupes.push({ lat: x.lat, lon: x.lon, px, textes: [texte], points: [x], classe: x.type === "depart" || x.type === "retour" ? "bout" : x.type === "visite" ? "visite" : "rdv" });
    });
    const g = L.layerGroup(), marqueurs = [];
    groupes.forEach((gr) => {
      const html = "<div class=\"etape-carte " + gr.classe + "\">" + fr(gr.textes.join(", ")).replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</div>";
      const mk = L.marker([gr.lat, gr.lon], { icon: L.divIcon({ className: "", html, iconSize: null }), keyboard: false, zIndexOffset: 500 });
      const premier = gr.points.find((x) => x.rdv);
      if (premier) mk.on("click", () => ouvrirRdvFiche(premier.rdv));
      g.addLayer(mk);
      marqueurs.push(mk);
    });
    this.etapesCouche = g.addTo(this.map);
    return marqueurs;
  },

  /* ---------- Les secteurs ---------- */
  dessinerSecteurs(groupes, animer) {
    if (this.secteursCouche) { this.secteursCouche.remove(); this.secteursCouche = null; }
    if (!groupes) return;
    const g = L.layerGroup(), chemins = [];
    groupes.forEach((gr, i) => {
      const pts = gr.prospects.filter((p) => p.lat !== null).map((p) => [p.lat, p.lon]);
      if (pts.length < 3) return;
      const coul = this.palette[i % this.palette.length];
      const poly = L.polygon(enveloppe(pts), { renderer: this.svg, color: coul, weight: 2, fillColor: coul, fillOpacity: .08, interactive: false });
      g.addLayer(poly);
      g.addLayer(L.tooltip({ permanent: true, direction: "center", className: "" }).setLatLng(poly.getBounds().getCenter()).setContent(h("span", null, gr.nom)));
    });
    this.secteursCouche = g.addTo(this.map);
    g.eachLayer((c) => { if (c._path) chemins.push(c._path); });
    if (animer) anim.contour(chemins);
  },

  legende() {
    const l = $("#legende");
    if (!l) return;
    if (affichage.mode === "densite") { densite.legende(); return; }
    vider(l);
    const choix = h("select", { "aria-label": "Couleur des points", onchange: (e) => { etat.couleur = e.target.value; this.recolorer(); enregistrerTout(); } },
      [["statut", "Statut"], ["priorite", "Priorité"], ["age", "Ancienneté"], ["groupe", "Secteur"]].map(([v, t]) => h("option", { value: v, selected: etat.couleur === v ? "selected" : null }, t)));
    ajouter(l, [h("span", null, affichage.mode === "bulles" ? "Anneau des bulles" : "Couleur", choix)]);
    const c = this.couleurs;
    let items = [];
    if (etat.couleur === "age") items = [[c.vert, "moins de 3 mois"], [c.cyan, "3 à 6 mois"], [c.bleu, "6 à 12 mois"], [c.indigo, "1 à 2 ans"], [c.gris, "plus ancien"]];
    else if (etat.couleur === "groupe") items = nomsDeGroupes().slice(0, 8).map((n) => [this.couleurGroupe(n), n]).concat([[c.gris, "sans secteur"]]);
    else if (etat.couleur === "priorite") items = [[c.bleu, "haute"], [c.cyan, "moyenne"], [c.gris, "basse"]];
    // Les statuts présents sur la carte, et eux seuls.
    else { const vus = new Set(etat.selection.map((p) => etatDe(p).statut || "")); items = STATUTS.filter((s) => vus.has(s.code)).map((s) => [c["statut" + s.code], s.nom]); }
    items.forEach(([coul, t]) => l.appendChild(h("span", null, h("i", { style: { background: coul } }), t)));
  }
};

// La largeur que le rail et le panneau prennent à gauche de la carte, en pixels.
// Ce que le panneau couvre de la carte, à gauche ; et ce que le tiroir en couvre, à droite.
function largeurPrise() { const p = $("#panneau"), m = $("#plan"); return p && m && $("#app").dataset.page !== "oui" ? Math.max(0, Math.round(p.getBoundingClientRect().right - m.getBoundingClientRect().left)) : 444; }
function largeurTiroir() { const t = $("#sous-vue"), m = $("#plan"); return t && m && !t.hidden && t.classList.contains("tiroir") ? Math.max(0, Math.round(m.getBoundingClientRect().right - t.getBoundingClientRect().left)) : 0; }

function nomsDeGroupes() {
  const s = new Set();
  if (etat.groupes) etat.groupes.forEach((g) => s.add(g.nom));
  Object.values(etat.etats).forEach((e) => { if (e.groupe) s.add(e.groupe); });
  return Array.from(s);
}
