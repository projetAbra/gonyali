/* Les périmètres des équipes : la zone que couvre chaque agence (un temps de route ou un rayon autour d'une adresse,
   des départements, ou une zone tracée sur la carte). La sélection de chacun suit le périmètre de son équipe ;
   l'encadrement voit celui qu'il choisit : toute la BU, une région, une équipe. Seul qui gère une équipe règle son
   périmètre, et le serveur refuse le reste : c'est un objet d'encadrement « territoire », de clé eq:<équipe>. */

let territoires = {};          // id d'équipe -> { equipe, zone, geometrie, geoPour, maj }
let versionTerritoires = 0;    // change avec les périmètres et l'organisation : les appartenances se recalculent
let selectionPerimetre = null; // { equipes } : les équipes du périmètre en cours qui en ont un ; null : aucune restriction
const FRANCE = [[41.3, -5.3], [51.2, 9.7]];

async function chargerTerritoires() {
  const t = await stock.lire("territoires");
  territoires = t && typeof t === "object" && !Array.isArray(t) ? t : {};
  versionTerritoires++;
}
const enregistrerTerritoires = plusTard(() => stock.ecrire("territoires", territoires), 300);
function equipeDeCle(cle) { return String(cle).replace(/^eq:/, ""); }
function cleTerritoire(equipe) { return "eq:" + equipe; }
PORTEES.territoire = (cle) => ({ equipe: equipeDeCle(cle) });
APPLIQUER.territoire = (cle, d, supprime) => {
  const eq = equipeDeCle(cle);
  if (supprime) delete territoires[eq];
  else {
    const t = territoires[eq] || {};
    Object.keys(d).forEach((k) => { t[k] = d[k]; });
    t.equipe = eq;
    territoires[eq] = t;
  }
  enregistrerTerritoires();
  recepteur.territoires = true;
};
function valeursTerritoire(cle) {
  const t = territoires[equipeDeCle(cle)];
  return t ? { equipe: t.equipe, zone: t.zone || null, geometrie: t.geometrie || null, geoPour: t.geoPour || "", maj: t.maj || null } : null;
}

/* ---------- Ce que couvre un périmètre ---------- */
function signatureZone(z) {
  return z ? [z.type, z.centre ? z.centre.map((x) => Number(x).toFixed(5)).join(",") : "", z.minutes || "", z.km || ""].join("|") : "";
}
function territoireDe(equipe) {
  const t = equipe ? territoires[equipe] : null;
  return t && t.zone && t.zone.type && equipeOrg(equipe) ? t : null;
}
// Le contour d'un périmètre : celui de sa zone tracée, ou celui de son temps de route une fois calculé.
function geometrieDe(t) {
  if (!t || !t.zone) return null;
  if (t.zone.type === "lasso") return t.zone.geometrie || null;
  if (t.zone.type === "temps") return t.geometrie && t.geoPour === signatureZone(t.zone) ? t.geometrie : null;
  return null;
}
const boitesGeo = new WeakMap();
function boiteDe(g) { let b = boitesGeo.get(g); if (!b) { b = boiteGeometrie(g); boitesGeo.set(g, b); } return b; }
function dansTerritoire(t, p) {
  const z = t.zone;
  if (z.type === "departements") return !!p.dep && (z.departements || []).includes(p.dep);
  if (p.lat === null || p.lat === undefined) return false;
  if (z.type === "rayon") return km(z.centre[0], z.centre[1], p.lat, p.lon) <= z.km;
  const g = geometrieDe(t);
  if (!g) return true;   // un temps de route pas encore calculé ne retire rien
  const b = boiteDe(g);
  if (p.lat < b[0] || p.lat > b[2] || p.lon < b[1] || p.lon > b[3]) return false;
  return dansGeometrie(p.lat, p.lon, g);
}
// Les équipes dont le périmètre couvre un prospect, gardées tant que rien ne bouge.
const appartenances = new WeakMap();
function equipesDuProspect(p) {
  const cle = versionTerritoires + "|" + p.lat + "|" + p.lon + "|" + p.dep;
  const a = appartenances.get(p);
  if (a && a.cle === cle) return a.equipes;
  const equipes = [];
  for (const eq of Object.keys(territoires)) { const t = territoireDe(eq); if (t && dansTerritoire(t, p)) equipes.push(eq); }
  appartenances.set(p, { cle, equipes });
  return equipes;
}

/* ---------- La sélection de chacun ---------- */
// Les équipes dont le périmètre fait la sélection : celles du périmètre choisi par l'encadrement, sinon la sienne.
function equipesDuPerimetre() {
  if (!partageActif() || !partage.org.equipes.length) return null;
  if (!estGerant()) { const e = partage.espace.equipe; return e && equipeOrg(e) ? [e] : null; }
  const q = perimetreActuel();
  return q.equipes ? Array.from(q.equipes) : null;
}
function majSelectionPerimetre() {
  const eqs = equipesDuPerimetre(), avec = eqs ? eqs.filter((e) => territoireDe(e)) : [];
  selectionPerimetre = avec.length ? { equipes: avec } : null;
}
function dansLaSelectionDuPerimetre(p) {
  const s = selectionPerimetre;
  if (!s) return true;
  const eqs = equipesDuProspect(p);
  for (const e of s.equipes) if (eqs.includes(e)) return true;
  return false;
}
function perimetresConnus() { return Object.keys(territoires).filter((e) => territoireDe(e)); }
// Combien de prospects le périmètre en cours contient, filtres mis à part.
function totalDuPerimetre() {
  if (etat.filtres.horsPerimetre) return etat.prospects.filter((p) => !equipesDuProspect(p).length).length;
  return selectionPerimetre ? etat.prospects.filter(dansLaSelectionDuPerimetre).length : etat.prospects.length;
}

/* ---------- Les mots ---------- */
function dureeRoute(m) { m = Math.round(m); return m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + String(m % 60).padStart(2, "0") : ""); }
function nomDep(c) { return typeof DEPARTEMENTS !== "undefined" && DEPARTEMENTS[c] ? DEPARTEMENTS[c] + " (" + c + ")" : c; }
function texteZonePerimetre(z) {
  if (!z) return "";
  if (z.type === "temps") return dureeRoute(z.minutes) + " de route autour de " + (z.lieu || "son centre");
  if (z.type === "rayon") return fmt.format(z.km) + " km autour de " + (z.lieu || "son centre");
  if (z.type === "departements") return enListe((z.departements || []).map(nomDep)) || "aucun département";
  return "une zone tracée sur la carte";
}

/* ---------- Les contours sur la carte ---------- */
const perimetresCarte = { couche: null, signature: "", rendu: null };
function equipesDessinees() {
  if (!partageActif()) return [];
  if (etat.filtres.horsPerimetre) return perimetresConnus();
  if (selectionPerimetre) return selectionPerimetre.equipes;
  return estGerant() && !equipesDuPerimetre() ? perimetresConnus() : [];
}
function dessinerPerimetres() {
  if (!appPrete || !carte.map) return;
  const eqs = equipesDessinees().filter((e) => { const t = territoireDe(e); return t && (t.zone.type === "rayon" || geometrieDe(t)); });
  // Les noms des équipes : dès qu'il y a plusieurs contours, et toujours sur la vue de toute la BU.
  const nommer = eqs.length > 1 || (estGerant() && !equipesDuPerimetre());
  const sig = eqs.map((e) => e + ":" + nomEquipe(e) + ":" + signatureZone(territoires[e].zone) + ":" + (geometrieDe(territoires[e]) ? territoires[e].geoPour || "z" : "")).join(",")
    + "|" + carte.couleurs.texte + "|" + nommer;
  if (sig === perimetresCarte.signature && (!eqs.length || perimetresCarte.couche)) return;
  perimetresCarte.signature = sig;
  if (perimetresCarte.couche) { perimetresCarte.couche.remove(); perimetresCarte.couche = null; }
  if (!eqs.length) return;
  const m = carte.map;
  if (!m.getPane("perimetres")) {
    const pane = m.createPane("perimetres");
    pane.style.zIndex = 360; pane.style.pointerEvents = "none";
    perimetresCarte.rendu = L.svg({ pane: "perimetres", padding: .5 });
  }
  const style = { renderer: perimetresCarte.rendu, color: carte.couleurs.texte, weight: 1.6, opacity: .5, dashArray: "6 6", fill: false, interactive: false };
  const g = L.layerGroup();
  eqs.forEach((e) => {
    const t = territoires[e], z = t.zone, geo = geometrieDe(t);
    g.addLayer(z.type === "rayon" ? L.circle(z.centre, Object.assign({ radius: z.km * 1000 }, style)) : L.geoJSON(geo, Object.assign({ style: () => style }, style)));
    // Le nom de l'équipe au-dessus de son contour, là où il ne gêne pas les bulles de l'agence.
    if (nommer) {
      const b = geo ? boiteDe(geo) : null;
      const pos = z.type === "rayon" ? [z.centre[0] + z.km / 111.2, z.centre[1]] : b ? [b[2], (b[1] + b[3]) / 2] : null;
      if (pos) g.addLayer(L.marker(pos, { pane: "perimetres", interactive: false, keyboard: false,
        icon: L.divIcon({ className: "etiquette-perimetre", html: h("span", null, nomEquipe(e)), iconSize: null }) }));
    }
  });
  perimetresCarte.couche = g.addTo(m);
}
quandChange((r) => { if (r.has("perimetre") || r.has("ouverture") || r.has("filtres") || r.has("vues")) dessinerPerimetres(); });

/* ---------- Le cadrage ---------- */
function boitePerimetres(eqs) {
  let b = null;
  const etendre = (x) => { if (!x) return; b = b ? b.extend(x) : L.latLngBounds(x.getSouthWest(), x.getNorthEast()); };
  eqs.forEach((e) => {
    const t = territoireDe(e);
    if (!t) return;
    const z = t.zone, g = geometrieDe(t);
    if (z.type === "rayon") etendre(L.latLng(z.centre).toBounds(z.km * 2000));
    else if (g) { const x = boiteDe(g); etendre(L.latLngBounds([x[0], x[1]], [x[2], x[3]])); }
    else if (z.type === "temps" && z.centre) etendre(L.latLng(z.centre).toBounds(z.minutes * 2000));
    else if (z.type === "departements") {
      const pts = etat.prospects.filter((p) => p.lat !== null && (z.departements || []).includes(p.dep)).map((p) => [p.lat, p.lon]);
      if (pts.length) etendre(L.latLngBounds(pts));
    }
  });
  return b;
}
// Ce que montre la carte à l'ouverture et quand le périmètre change : le périmètre en cours, la France pour toute la BU.
function cadreDuPerimetre() {
  if (selectionPerimetre) return boitePerimetres(selectionPerimetre.equipes);
  if (partageActif() && monNiveau() === "bu" && !equipesDuPerimetre() && perimetresConnus().length) return L.latLngBounds(FRANCE);
  return null;
}
function cadrerPerimetre() {
  const b = cadreDuPerimetre();
  if (!b || !appPrete || !carte.map) return false;
  if (REDUIT) carte.map.fitBounds(b, carte.marges());
  else carte.map.flyToBounds(b, Object.assign({ duration: .8 }, carte.marges()));
  return true;
}

/* ---------- Ce qui change ---------- */
function perimetresChanges() {
  versionTerritoires++;
  if (!appPrete) return;
  recalculer("perimetre");
}
// Un temps de route reçu sans son contour (ou réglé sur un autre appareil) : le contour se calcule ici. Qui gère
// l'équipe le partage, les autres le gardent pour eux en attendant.
const calculsPerimetre = new Set();
async function assurerContours() {
  for (const eq of Object.keys(territoires)) {
    const t = territoireDe(eq);
    if (!t || t.zone.type !== "temps" || !t.zone.centre || geometrieDe(t) || calculsPerimetre.has(eq)) continue;
    calculsPerimetre.add(eq);
    const pour = signatureZone(t.zone);
    try {
      const g = simplifierGeometrie(await isochrone(t.zone.centre[0], t.zone.centre[1], t.zone.minutes));
      const actuel = territoires[eq];
      if (actuel && signatureZone(actuel.zone) === pour) {
        actuel.geometrie = g; actuel.geoPour = pour;
        enregistrerTerritoires();
        if (partageActif() && gereEquipe(eq)) partageNoter("territoire", cleTerritoire(eq), ["geometrie", "geoPour"]);
        perimetresChanges();
      }
    } catch (e) { /* l'IGN ne répond pas : le prochain passage réessaie ; d'ici là, ce périmètre ne retire rien */ }
    finally { calculsPerimetre.delete(eq); }
  }
}
const assurerContoursBientot = plusTard(() => { assurerContours(); }, 600);

/* ---------- Dans l'espace Prospects ---------- */
function blocPerimetre() {
  if (!partageActif() || !partage.org.equipes.length) return null;
  const f = etat.filtres, gerant = estGerant(), eqs = equipesDuPerimetre(), n = monNiveau();
  const avec = partage.org.equipes.filter((e) => territoireDe(e.id));
  const actions = [];
  let texte;
  if (f.horsPerimetre) texte = "Les prospects qu'aucun périmètre d'équipe ne couvre.";
  else if (!eqs) {
    if (!gerant) return null;
    texte = avec.length ? "Toute la BU : chaque équipe a sa sélection, dans son périmètre." : "Toute la BU. Donnez un périmètre à chaque agence : la sélection de son équipe le suivra.";
    if (!avec.length && (n === "bu" || n === "region")) actions.push(h("button", { class: "btn btn-petit", type: "button", onclick: () => ouvrirOrganisation() }, icone("groupe"), "Organisation"));
  } else if (eqs.length === 1) {
    const t = territoireDe(eqs[0]), nom = nomEquipe(eqs[0]);
    if (!t && !gerant) return null;
    texte = (gerant ? "« " + nom + " » : " : "Votre équipe, « " + nom + " » : ") + (t ? texteZonePerimetre(t.zone) + "." : "pas encore de périmètre, tous les prospects de l'espace.");
    if (gereEquipe(eqs[0])) actions.push(h("button", { class: "btn btn-petit", type: "button", onclick: () => ouvrirPerimetreEquipe(equipeOrg(eqs[0])) }, icone("cible"), t ? "Modifier le périmètre" : "Définir le périmètre"));
  } else {
    const k = eqs.filter((e) => territoireDe(e)).length;
    texte = k ? "Les périmètres de " + pluriel(k, "équipe") + " réunis." : "Aucune de ces équipes n'a encore de périmètre : tous les prospects de l'espace.";
  }
  // La répartition de la sélection : par équipe, et ce qu'aucun périmètre ne couvre.
  let repartition = null;
  if (gerant && avec.length && !f.horsPerimetre && (!eqs || eqs.length > 1)) {
    const compteEq = new Map();
    let hors = 0;
    etat.selection.forEach((p) => { const l = equipesDuProspect(p); if (!l.length) hors++; l.forEach((e) => compteEq.set(e, (compteEq.get(e) || 0) + 1)); });
    const possibles = new Set(perimetresPossibles().map((x) => x.cle));
    const puces = avec.filter((e) => !eqs || eqs.includes(e.id)).map((e) => {
      const b = puce(e.nom, false, () => choisirPerimetre("e:" + e.id), compte(compteEq.get(e.id) || 0));
      if (!possibles.has("e:" + e.id)) b.disabled = true;
      return b;
    });
    if (n === "bu" && !eqs && hors) puces.push(puce("Hors périmètre", false, () => { f.horsPerimetre = true; listeMax = 50; recalculer(); }, compte(hors)));
    repartition = h("div", { class: "puces", role: "group", "aria-label": "La sélection par équipe" }, puces);
  }
  if (f.horsPerimetre) actions.push(h("button", { class: "btn btn-petit", type: "button", onclick: () => { f.horsPerimetre = false; listeMax = 50; recalculer(); } }, "Revenir aux périmètres"));
  return h("div", { class: "perimetre-bloc" }, gerant ? selecteurPerimetre() : null, h("p", null, texte), repartition,
    actions.length ? h("div", { class: "actions", style: { justifyContent: "flex-start" } }, actions) : null);
}

/* ---------- Régler le périmètre d'une équipe ---------- */
const MINUTES_PERIMETRE = [15, 20, 30, 45, 60, 75, 90, 120];
function codeDepartement(x) {
  let c = String(x || "").trim().toUpperCase();
  if (/^\d$/.test(c)) c = "0" + c;
  return typeof DEPARTEMENTS !== "undefined" && DEPARTEMENTS[c] ? c : "";
}
async function ouvrirPerimetreEquipe(e) {
  if (!e || !gereEquipe(e.id)) return;
  const ancien = territoireDe(e.id), z0 = ancien ? ancien.zone : null;
  const zoneCarte = etat.zone && (etat.zone.type === "rayon" || etat.zone.geometrie) ? etat.zone : null;
  const choix = {
    type: z0 ? (z0.type === "lasso" ? "carte" : z0.type) : "temps",
    lieu: z0 && z0.centre ? { label: z0.lieu || "", lat: z0.centre[0], lon: z0.centre[1] } : null,
    minutes: z0 && z0.minutes ? z0.minutes : 60, km: z0 && z0.km ? z0.km : 30,
    deps: z0 && z0.departements ? z0.departements.slice() : []
  };
  const types = [["temps", "Temps de route"], ["rayon", "Rayon"], ["departements", "Départements"]];
  if (zoneCarte || (z0 && z0.type === "lasso")) types.push(["carte", zoneCarte ? "Zone de la carte" : "Zone tracée"]);
  // L'adresse : celle des agences connues en un geste, ou une adresse cherchée à l'IGN.
  const champ = h("input", { class: "saisie", type: "search", value: choix.lieu ? choix.lieu.label : "", placeholder: "Adresse de l'agence ou ville", "aria-label": "Autour de" });
  const sugg = h("div", { class: "groupe-liste", hidden: true });
  let demande = 0;
  const prendre = (x) => { choix.lieu = { label: x.label, lat: x.lat, lon: x.lon }; champ.value = x.label; sugg.hidden = true; };
  champ.addEventListener("input", () => { if (!choix.lieu || champ.value !== choix.lieu.label) choix.lieu = null; });
  champ.addEventListener("input", plusTard(async () => {
    const q = champ.value.trim(), k = ++demande;
    vider(sugg);
    if (q.length < 3 || choix.lieu) { sugg.hidden = true; return; }
    let l = [];
    try { l = await chercherLieux(q, 4); } catch (er) { l = []; }
    if (k !== demande) return;
    l.forEach((x) => sugg.appendChild(h("button", { class: "ligne", type: "button", onclick: () => prendre(x) }, icone("position"), h("span", null, x.label))));
    sugg.hidden = !sugg.firstChild;
  }, 250));
  const agences = [];
  etat.equipe.commerciaux.forEach((c) => {
    const m = c.membre ? membreDe(c.membre) : membreDe(c.nom);
    if (!c.agence || (m && m.equipe && m.equipe !== e.id)) return;
    if (!agences.some((a) => a.label === c.agence.label)) agences.push(c.agence);
  });
  const raccourcis = agences.length ? h("div", { class: "puces", role: "group", "aria-label": "Adresses des agences" },
    agences.slice(0, 3).map((a) => puce(a.ville ? "Agence de " + a.ville : a.label.split(",")[0], false, () => prendre(a)))) : null;
  const minutes = h("select", { class: "saisie", "aria-label": "Durée de route" },
    MINUTES_PERIMETRE.map((m) => h("option", { value: m, selected: m === choix.minutes || null }, dureeRoute(m))));
  minutes.addEventListener("change", () => { choix.minutes = Number(minutes.value); });
  const rayon = h("input", { class: "saisie", type: "number", min: 1, max: 200, step: 1, value: choix.km, "aria-label": "Rayon en kilomètres" });
  rayon.addEventListener("input", () => { choix.km = Number(rayon.value); });
  // Les départements : ceux des prospects en un geste, les autres par leur numéro.
  const parDep = new Map();
  etat.prospects.forEach((p) => { if (p.dep) parDep.set(p.dep, (parDep.get(p.dep) || 0) + 1); });
  const zoneDeps = h("div", { style: { display: "grid", gap: "10px" } });
  const autres = h("input", { class: "saisie", placeholder: "Numéros, par exemple 14, 50, 61", "aria-label": "Numéros des départements" });
  const retenus = h("p", { class: "aide" });
  const dessinerDeps = () => {
    vider(zoneDeps);
    const frequents = Array.from(parDep.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10).map((x) => x[0]);
    choix.deps.forEach((c) => { if (!frequents.includes(c)) frequents.push(c); });
    ajouter(zoneDeps, [frequents.length ? h("div", { class: "puces", role: "group", "aria-label": "Départements des prospects" }, frequents.map((c) =>
      puce(nomDep(c), choix.deps.includes(c), () => { basculer(choix.deps, c); dessinerDeps(); }, parDep.get(c) ? compte(parDep.get(c)) : null))) : null,
    h("label", { class: "champ" }, h("span", null, "Ajouter des départements"), autres)]);
    retenus.textContent = fr(choix.deps.length ? "Retenus : " + enListe(choix.deps.map(nomDep)) + "." : "Aucun département retenu.");
    zoneDeps.appendChild(retenus);
  };
  autres.addEventListener("change", () => {
    autres.value.split(/[\s,;]+/).map(codeDepartement).filter(Boolean).forEach((c) => { if (!choix.deps.includes(c)) choix.deps.push(c); });
    autres.value = "";
    dessinerDeps();
  });
  dessinerDeps();
  // Le temps de route et le rayon partagent le champ d'adresse ; chaque type garde ce qu'on y a réglé.
  const champMinutes = h("label", { class: "champ" }, h("span", null, "Durée de route en voiture"), minutes);
  const champRayon = h("label", { class: "champ" }, h("span", null, "Rayon en kilomètres"), rayon);
  const texteCarte = h("p", { class: "aide" }, zoneCarte ? "La zone tracée sur la carte : " + texteZone().replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase()) + "." : "La zone tracée garde son contour.");
  const zoneChoix = h("div");
  const dessiner = () => {
    vider(zoneChoix);
    if (choix.type === "temps" || choix.type === "rayon") zoneChoix.appendChild(h("div", { style: { display: "grid", gap: "12px" } },
      h("div", { class: "champ" }, h("span", null, "Autour de"), champ, sugg, raccourcis), choix.type === "temps" ? champMinutes : champRayon));
    else zoneChoix.appendChild(choix.type === "departements" ? zoneDeps : texteCarte);
  };
  const seg = h("div", { class: "segments", role: "group", "aria-label": "Type de périmètre" }, types.map(([k, t]) =>
    h("button", { type: "button", "aria-pressed": String(choix.type === k), "data-type": k, onclick: (ev) => {
      choix.type = k;
      $$("button", seg).forEach((b) => b.setAttribute("aria-pressed", String(b === ev.currentTarget)));
      dessiner();
    } }, t)));
  dessiner();
  let nouveau = null;
  const preparer = async () => {
    nouveau = null;
    if (choix.type === "departements") {
      if (!choix.deps.length) return "Retenez au moins un département.";
      nouveau = { zone: { type: "departements", departements: choix.deps.slice().sort() }, geometrie: null, geoPour: "" };
      return null;
    }
    if (choix.type === "carte") {
      const z = zoneCarte;
      if (!z) { nouveau = { zone: z0, geometrie: null, geoPour: "" }; return null; }
      if (z.type === "rayon") nouveau = { zone: { type: "rayon", centre: z.centre.slice(), km: z.km, lieu: z.lieu || "" }, geometrie: null, geoPour: "" };
      else if (z.type === "temps") {
        const zone = { type: "temps", centre: z.centre.slice(), minutes: z.minutes, lieu: z.lieu || "" };
        nouveau = { zone, geometrie: simplifierGeometrie(z.geometrie), geoPour: signatureZone(zone) };
      } else nouveau = { zone: { type: "lasso", geometrie: simplifierGeometrie(z.geometrie) }, geometrie: null, geoPour: "" };
      return null;
    }
    let lieu = choix.lieu;
    if (!lieu) {
      const q = champ.value.trim();
      if (!q) return "Indiquez l'adresse de l'agence ou une ville.";
      let l = [];
      try { l = await chercherLieux(q, 1); } catch (er) { return "La recherche d'adresse de l'IGN ne répond pas. Réessayez dans un instant."; }
      if (!l.length) return "Adresse introuvable : choisissez-la dans la liste.";
      lieu = { label: l[0].label, lat: l[0].lat, lon: l[0].lon };
    }
    if (choix.type === "rayon") {
      if (!(choix.km >= 1 && choix.km <= 200)) return "Un rayon entre 1 et 200 km.";
      nouveau = { zone: { type: "rayon", centre: [lieu.lat, lieu.lon], km: Math.round(choix.km), lieu: lieu.label }, geometrie: null, geoPour: "" };
      return null;
    }
    const zone = { type: "temps", centre: [lieu.lat, lieu.lon], minutes: choix.minutes, lieu: lieu.label };
    const avant = ancien && signatureZone(ancien.zone) === signatureZone(zone) ? geometrieDe(ancien) : null;
    let g = avant;
    if (!g) { try { g = simplifierGeometrie(await isochrone(lieu.lat, lieu.lon, choix.minutes)); } catch (er) { return er.message; } }
    nouveau = { zone, geometrie: g, geoPour: signatureZone(zone) };
    return null;
  };
  const r = await dialogue("Périmètre de « " + e.nom + " »", h("div", { style: { display: "grid", gap: "16px" } },
    h("p", { class: "aide" }, "La sélection de l'équipe suit son périmètre : ses membres y voient leurs prospects, l'encadrement retrouve l'équipe sur la carte."),
    seg, zoneChoix),
  [{ texte: "Annuler", valeur: null }, ancien ? { texte: "Retirer", valeur: "retirer", classe: "btn-danger" } : null,
    { texte: "Enregistrer", valeur: "ok", classe: "btn-plein", agir: preparer }]);
  if (r === "retirer") {
    partageSupprimer("territoire", cleTerritoire(e.id));
    delete territoires[e.id];
    enregistrerTerritoires();
    perimetresChanges();
    toast("« " + e.nom + " » n'a plus de périmètre : son équipe voit tous les prospects de l'espace.");
    rafraichirSousVue();
    return;
  }
  if (r !== "ok" || !nouveau) return;
  territoires[e.id] = Object.assign({ equipe: e.id, maj: new Date().toISOString() }, nouveau);
  partageNoter("territoire", cleTerritoire(e.id));
  enregistrerTerritoires();
  perimetresChanges();
  toast("Périmètre de « " + e.nom + " » : " + texteZonePerimetre(nouveau.zone) + ".");
  rafraichirSousVue();
}
// Voir le périmètre d'une équipe : l'encadrement s'y place, la carte le cadre.
function voirPerimetreEquipe(e) {
  const cle = "e:" + e.id;
  if (sousVueActuelle) fermerSousVue();
  montrerOnglet("prospects");
  if (estGerant() && perimetresPossibles().some((x) => x.cle === cle)) choisirPerimetre(cle);
  else {
    const b = boitePerimetres([e.id]);
    if (b) carte.map.flyToBounds(b, Object.assign({ duration: .8 }, carte.marges()));
  }
  feuille.voirCarte();
}
