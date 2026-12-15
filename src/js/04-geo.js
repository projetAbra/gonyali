/* La géographie : services gratuits de l'IGN (Géoplateforme : géocodage, temps de route, itinéraires) et calculs locaux
   (distances, points dans une zone, ordre de passage, découpage en secteurs). */

const IGN = "https://data.geopf.fr";

async function lireJson(url, ms) {
  // Quand le service demande de ralentir (429) ou souffle (503), on attend un peu et on réessaie, deux fois au plus.
  for (let essai = 0; ; essai++) {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms || 15000);
    try {
      const r = await fetch(url, { signal: c.signal });
      if ((r.status === 429 || r.status === 503) && essai < 2) { await new Promise((ok) => setTimeout(ok, 1200 * (essai + 1))); continue; }
      if (!r.ok) { const e = new Error("HTTP " + r.status); e.statut = r.status; throw e; }
      return await r.json();
    } finally { clearTimeout(t); }
  }
}

// Un service public partagé : au plus vingt-cinq demandes de géocodage par seconde, même quand cinq placements tournent.
const debitIgn = { prochain: 0 };
async function tourIgn(ecartMs) {
  const maintenant = performance.now(), t = Math.max(maintenant, debitIgn.prochain);
  debitIgn.prochain = t + ecartMs;
  if (t > maintenant) await new Promise((ok) => setTimeout(ok, t - maintenant));
}

// Des lieux pour une adresse, une ville ou un code postal. Filtres possibles : type (municipality, housenumber…), postcode,
// et complet (une adresse entière, pas une saisie en cours : l'IGN ne complète alors pas les mots).
async function chercherLieux(q, limite, filtres) {
  const f = filtres || {};
  await tourIgn(40);
  const j = await lireJson(IGN + "/geocodage/search?q=" + encodeURIComponent(q) + "&limit=" + (limite || 5)
    + (f.type ? "&type=" + f.type : "") + (f.postcode ? "&postcode=" + f.postcode : "") + (f.complet ? "&autocomplete=0" : ""), 10000);
  return (j.features || []).map((x) => {
    const p = x.properties || {}, c = (x.geometry || {}).coordinates || [];
    return { label: p.label || p.name || q, lat: c[1], lon: c[0], cp: p.postcode || "", ville: p.city || "", insee: p.citycode || "", type: p.type || "", score: p.score || 0, contexte: p.context || "" };
  }).filter((x) => isFinite(x.lat) && isFinite(x.lon));
}

// Le centre d'une commune, par son nom et son code postal.
async function geocoderCommune(cp, ville) {
  const q = [ville, cp].filter(Boolean).join(" ");
  if (!q) return null;
  let r = await chercherLieux(q, 1, { type: "municipality", postcode: cp && /^\d{5}$/.test(cp) ? cp : "", complet: true });
  if (!r.length && cp) r = await chercherLieux(q, 1, { type: "municipality", complet: true });
  const f = r[0];
  if (f && (!cp || f.cp === cp || normaliser(f.ville) === normaliser(ville))) return { lat: f.lat, lon: f.lon, insee: f.insee, geo: "commune" };
  return null;
}
// Une adresse précise : le numéro dans la rue, ou la rue, dans le bon code postal.
async function geocoderAdresse(p) {
  const n = normaliser(p.adresse);
  const adr = [p.adresse, p.cp && !n.includes(p.cp) ? p.cp : "", p.ville && !n.includes(normaliser(p.ville)) ? p.ville : ""].filter(Boolean).join(" ");
  if (!p.adresse || adr.length < 6) return null;
  const r = await chercherLieux(adr, 1, { postcode: p.cp && /^\d{5}$/.test(p.cp) ? p.cp : "", complet: true });
  const f = r[0];
  if (f && f.score >= 0.45 && f.type !== "municipality" && (!p.cp || f.cp === p.cp || (p.insee && f.insee === p.insee))) return { lat: f.lat, lon: f.lon, insee: f.insee, geo: "adresse" };
  return null;
}
// Placer une entreprise d'un coup : son adresse d'abord, sinon le centre de sa commune.
async function geocoderProspect(p) {
  return (await geocoderAdresse(p)) || (await geocoderCommune(p.cp, p.ville));
}

// La zone atteinte en voiture en N minutes (isochrone de l'IGN, réseau routier de la BD TOPO).
async function isochrone(lat, lon, minutes) {
  let derniere = null;
  for (const res of ["bdtopo-valhalla", "bdtopo-pgr"]) {
    try {
      const j = await lireJson(IGN + "/navigation/isochrone?resource=" + res + "&point=" + lon + "," + lat + "&costType=time&costValue=" + minutes
        + "&timeUnit=minute&profile=car&direction=departure&geometryFormat=geojson", 25000);
      const g = j.geometry;
      if (g && (g.type === "Polygon" || g.type === "MultiPolygon")) return g;
    } catch (e) { derniere = e; }
  }
  throw new Error("Le calcul du temps de route de l'IGN ne répond pas pour l'instant. Réessayez dans un instant, ou tracez un rayon.");
}

// Un itinéraire en voiture par des points donnés dans l'ordre : les temps et distances de chaque trajet, et le tracé.
async function itineraire(points) {
  const legs = [], trace = [];
  const MAX = 12;
  for (let i = 0; i < points.length - 1; i += MAX - 1) {
    const morceau = points.slice(i, i + MAX);
    const debut = morceau[0], fin = morceau[morceau.length - 1], milieu = morceau.slice(1, -1);
    const base = IGN + "/navigation/itineraire?resource=bdtopo-osrm&start=" + debut[1] + "," + debut[0] + "&end=" + fin[1] + "," + fin[0]
      + (milieu.length ? "&intermediates=" + encodeURIComponent(milieu.map((p) => p[1] + "," + p[0]).join("|")) : "")
      + "&profile=car&optimization=fastest&geometryFormat=geojson";
    let j;
    try { j = await lireJson(base + "&getSteps=false", 30000); }
    catch (e) { if (e.statut === 400) j = await lireJson(base, 30000); else throw e; }
    const portions = j.portions || [];
    if (portions.length === morceau.length - 1) portions.forEach((po) => legs.push({ duree: po.duration / 60, distance: po.distance / 1000 }));
    else {
      // Les portions manquent : le temps total se répartit au prorata des distances à vol d'oiseau.
      const d = morceau.slice(1).map((p, k) => km(morceau[k][0], morceau[k][1], p[0], p[1]));
      const somme = d.reduce((a, b) => a + b, 0) || 1;
      d.forEach((x) => legs.push({ duree: (j.duration || 0) / 60 * x / somme, distance: (j.distance || 0) / 1000 * x / somme }));
    }
    const coords = (j.geometry && j.geometry.coordinates) || [];
    coords.forEach((c) => trace.push([c[1], c[0]]));
  }
  return { legs, trace };
}

/* ---------- Calculs locaux ---------- */
function km(aLat, aLon, bLat, bLon) {
  const r = Math.PI / 180, x = Math.sin((bLat - aLat) * r / 2), y = Math.sin((bLon - aLon) * r / 2);
  return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(aLat * r) * Math.cos(bLat * r) * y * y));
}
// Un trajet estimé quand l'IGN ne répond pas : 1,3 fois le vol d'oiseau, à 55 km/h de moyenne.
function trajetEstime(a, b) { const d = km(a[0], a[1], b[0], b[1]) * 1.3; return { duree: d / 55 * 60, distance: d, estime: true }; }

function dansAnneau(x, y, anneau) {
  let dedans = false;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const xi = anneau[i][0], yi = anneau[i][1], xj = anneau[j][0], yj = anneau[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
// Une géométrie GeoJSON (longitude, latitude), trous compris.
function dansGeometrie(lat, lon, g) {
  const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
  for (const poly of polys) {
    if (!poly.length || !dansAnneau(lon, lat, poly[0])) continue;
    if (!poly.slice(1).some((trou) => dansAnneau(lon, lat, trou))) return true;
  }
  return false;
}
function boiteGeometrie(g) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  polys.forEach((p) => (p[0] || []).forEach((c) => { b[0] = Math.min(b[0], c[1]); b[1] = Math.min(b[1], c[0]); b[2] = Math.max(b[2], c[1]); b[3] = Math.max(b[3], c[0]); }));
  return b;
}
// Distance d'un point à un segment, en km (projection locale, suffisante à l'échelle d'une tournée).
function distanceSegment(p, a, b) {
  const kx = 111.32 * Math.cos(p[0] * Math.PI / 180), ky = 110.574;
  const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky, bx = (b[1] - p[1]) * kx, by = (b[0] - p[0]) * ky;
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

// L'ordre de passage le plus court entre un départ et une arrivée fixes : plus proche voisin, puis 2-opt.
function ordreCourt(points, ouvert) {
  const n = points.length;
  if (n <= 3) return points.map((_, i) => i);
  const d = (i, j) => km(points[i][0], points[i][1], points[j][0], points[j][1]);
  const dernier = ouvert ? null : n - 1;
  const libres = new Set(points.map((_, i) => i).filter((i) => i !== 0 && i !== dernier));
  const ordre = [0];
  while (libres.size) {
    const a = ordre[ordre.length - 1];
    let meilleur = null, dm = Infinity;
    for (const j of libres) { const x = d(a, j); if (x < dm) { dm = x; meilleur = j; } }
    ordre.push(meilleur); libres.delete(meilleur);
  }
  if (dernier !== null) ordre.push(dernier);
  let ameliore = true, tours = 0;
  const fin = dernier !== null ? ordre.length - 1 : ordre.length;
  while (ameliore && tours++ < 60) {
    ameliore = false;
    for (let i = 1; i < fin - 1; i++) {
      for (let k = i + 1; k < fin; k++) {
        const a = ordre[i - 1], b = ordre[i], c = ordre[k], e = k + 1 < ordre.length ? ordre[k + 1] : null;
        const avant = d(a, b) + (e !== null ? d(c, e) : 0), apres = d(a, c) + (e !== null ? d(b, e) : 0);
        if (apres + 1e-9 < avant) { ordre.splice(i, k - i + 1, ...ordre.slice(i, k + 1).reverse()); ameliore = true; }
      }
    }
  }
  return ordre;
}

// Découper des points en n groupes compacts et de taille égale : bissections successives le long du côté le plus long.
function secteurs(points, n) {
  const groupes = [];
  function couper(idx, k) {
    if (k <= 1 || idx.length <= 1) { groupes.push(idx); return; }
    let la = [Infinity, -Infinity], lo = [Infinity, -Infinity];
    idx.forEach((i) => { const p = points[i]; la[0] = Math.min(la[0], p[0]); la[1] = Math.max(la[1], p[0]); lo[0] = Math.min(lo[0], p[1]); lo[1] = Math.max(lo[1], p[1]); });
    const kx = Math.cos((la[0] + la[1]) / 2 * Math.PI / 180);
    const axe = (lo[1] - lo[0]) * kx > la[1] - la[0] ? 1 : 0;
    const tri = idx.slice().sort((a, b) => points[a][axe] - points[b][axe]);
    const k1 = Math.floor(k / 2), coupe = Math.round(tri.length * k1 / k);
    couper(tri.slice(0, coupe), k1);
    couper(tri.slice(coupe), k - k1);
  }
  couper(points.map((_, i) => i), n);
  while (groupes.length < n) groupes.push([]);
  return groupes;
}

// Une géométrie allégée (Douglas-Peucker, tolérance en degrés, environ 3 m par défaut) et arrondie au mètre : le contour
// d'un temps de route perd ses points alignés sans s'écarter de celui de l'IGN, et se partage sans peser.
// Un anneau qui deviendrait dégénéré garde ses points.
function simplifierAnneau(a, tol) {
  const n = a.length;
  if (n <= 8) return a.map((c) => [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5]);
  const garder = new Uint8Array(n), t2 = tol * tol, pile = [[0, n - 1]];
  garder[0] = 1; garder[n - 1] = 1;
  while (pile.length) {
    const [i, j] = pile.pop();
    const ax = a[i][0], ay = a[i][1], dx = a[j][0] - ax, dy = a[j][1] - ay, l = dx * dx + dy * dy;
    let max = 0, k = -1;
    for (let m = i + 1; m < j; m++) {
      const px = a[m][0] - ax, py = a[m][1] - ay;
      const t = l ? Math.max(0, Math.min(1, (px * dx + py * dy) / l)) : 0;
      const qx = px - t * dx, qy = py - t * dy, d = qx * qx + qy * qy;
      if (d > max) { max = d; k = m; }
    }
    if (k > 0 && max > t2) { garder[k] = 1; pile.push([i, k], [k, j]); }
  }
  const r = [];
  for (let m = 0; m < n; m++) if (garder[m]) r.push([Math.round(a[m][0] * 1e5) / 1e5, Math.round(a[m][1] * 1e5) / 1e5]);
  return r.length >= 4 ? r : a;
}
function simplifierGeometrie(g, tol) {
  const t = tol || 0.00003;
  if (!g) return g;
  if (g.type === "Polygon") return { type: "Polygon", coordinates: g.coordinates.map((a) => simplifierAnneau(a, t)) };
  if (g.type === "MultiPolygon") return { type: "MultiPolygon", coordinates: g.coordinates.map((p) => p.map((a) => simplifierAnneau(a, t))) };
  return g;
}

// L'enveloppe convexe d'un groupe (pour dessiner un secteur).
function enveloppe(pts) {
  const p = pts.map((x) => [x[1], x[0]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return pts;
  const x = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const bas = [], haut = [];
  for (const q of p) { while (bas.length >= 2 && x(bas[bas.length - 2], bas[bas.length - 1], q) <= 0) bas.pop(); bas.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (haut.length >= 2 && x(haut[haut.length - 2], haut[haut.length - 1], q) <= 0) haut.pop(); haut.push(q); }
  return bas.slice(0, -1).concat(haut.slice(0, -1)).map((q) => [q[1], q[0]]);
}

// Les liens Google Maps d'une tournée : 9 étapes au plus par lien, au-delà la suite continue sur le lien suivant.
function liensGoogleMaps(points) {
  const liens = [];
  for (let i = 0; i < points.length - 1; i += 10) {
    const morceau = points.slice(i, i + 11);
    const o = morceau[0], d = morceau[morceau.length - 1], w = morceau.slice(1, -1);
    liens.push({ de: i + 1, a: i + morceau.length, url: "https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=" + o[0].toFixed(6) + "," + o[1].toFixed(6)
      + "&destination=" + d[0].toFixed(6) + "," + d[1].toFixed(6) + (w.length ? "&waypoints=" + encodeURIComponent(w.map((p) => p[0].toFixed(6) + "," + p[1].toFixed(6)).join("|")) : "") });
  }
  return liens;
}
