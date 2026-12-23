/* Le terrain : une journée remise dans le meilleur ordre autour des rendez-vous fixes, et, sur le téléphone, ce qu'il y a
   d'intéressant autour de soi, avec le résultat de chaque visite noté en un geste. */

/* ---------- Le meilleur ordre des visites ----------
   Les rendez-vous ont une heure : ils ne bougent pas. Les visites se glissent entre eux, là où elles rallongent le moins la
   route, sans faire arriver en retard, et en évitant l'heure du déjeuner. */
const REPOS = [720, 810];       // de 12 h à 13 h 30, on ne démarre pas une visite
function deroulerVisites(depuis, position, visites) {
  // L'heure de fin et la route d'une suite de visites, en partant d'un endroit à une heure donnée.
  let t = depuis, pos = position, route = 0;
  const heures = [];
  for (const v of visites) {
    const d = pos ? trajetEstime(pos, posDe(v)).duree : 0;
    let arrivee = Math.ceil((t + d) / 5) * 5;
    if (arrivee > REPOS[0] - 10 && arrivee < REPOS[1]) arrivee = REPOS[1];
    heures.push(arrivee); route += d; t = arrivee + (v.duree || VISITE); pos = posDe(v);
  }
  return { fin: t, pos, route, heures };
}
// Les plages de la journée : avant le premier rendez-vous, entre deux, après le dernier.
function plagesDe(c, date) {
  const lieux = lieuxJournee(c, date), fixes = rdvsDu(c.id, date).filter((r) => r.type !== "visite" && r.duree < 1440), debut = minutesDe(c.debut) || 510, fin = minutesDe(c.fin) || 1110;
  const auj = date === aujourdhui() ? Math.ceil(maintenantMinutes() / 5) * 5 : 0, plages = [];
  let t = Math.max(debut, auj), pos = posDe(lieux.depart);
  fixes.forEach((r) => {
    const h0 = minutesDe(r.heure);
    if (h0 > t) plages.push({ de: t, a: h0, depuis: pos, vers: posDe(r) || pos, visites: [] });
    t = Math.max(t, h0 + r.duree); pos = posDe(r) || pos;
  });
  plages.push({ de: t, a: fin, depuis: pos, vers: posDe(lieux.retour), visites: [], derniere: true });
  return plages.filter((p) => p.a - p.de >= 20);
}
// La route d'une plage avec ses visites, ou null si elles n'y tiennent pas.
function routePlage(p, visites) {
  const x = deroulerVisites(p.de, p.depuis, visites), retour = p.vers && x.pos ? trajetEstime(x.pos, p.vers).duree : 0;
  if (x.fin + retour + (p.derniere ? 0 : 5) > p.a) return null;
  return { route: x.route + retour, heures: x.heures };
}
/* Toutes les combinaisons, sans les parcourir une à une : pour chaque plage et chaque groupe de visites, on ne garde que les suites
   qui peuvent encore gagner (la route la plus courte, ou l'heure la plus tôt), puis on répartit les groupes entre les plages.
   D'abord caser le plus de visites possible, ensuite rouler le moins. Quelques millisecondes jusqu'à dix visites. */
function meilleurOrdre(c, date) {
  const visites = rdvsDu(c.id, date).filter((r) => r.type === "visite" && r.statut === "prevu" && posDe(r));
  if (!visites.length || c.canal === "distance") return null;
  const plages = plagesDe(c, date);
  if (visites.length > 10) return ordreApproche(visites, plages);
  const n = visites.length, tous = (1 << n) - 1, pos = visites.map(posDe), entre = pos.map((a) => pos.map((b) => trajetEstime(a, b).duree));
  const groupes = plages.map((p) => {
    const depuis = pos.map((x) => (p.depuis ? trajetEstime(p.depuis, x).duree : 0)), vers = pos.map((x) => (p.vers ? trajetEstime(x, p.vers).duree : 0));
    const suites = new Array((tous + 1) * n), best = new Array(tous + 1).fill(null);
    best[0] = { route: p.depuis && p.vers ? trajetEstime(p.depuis, p.vers).duree : 0, fin: null };
    const ajoute = (avant, k) => {
      const d = avant ? entre[avant.k][k] : depuis[k];
      let h0 = Math.ceil(((avant ? avant.t : p.de) + d) / 5) * 5;
      if (h0 > REPOS[0] - 10 && h0 < REPOS[1]) h0 = REPOS[1];
      return { k, h0, t: h0 + (visites[k].duree || VISITE), route: (avant ? avant.route : 0) + d, avant };
    };
    for (let g = 1; g <= tous; g++) for (let k = 0; k < n; k++) {
      if (!(g & (1 << k))) continue;
      const reste = g ^ (1 << k);
      let l = [];
      if (!reste) l.push(ajoute(null, k));
      else for (let j = 0; j < n; j++) if (reste & (1 << j)) (suites[reste * n + j] || []).forEach((x) => l.push(ajoute(x, k)));
      l = l.filter((x) => x.t + vers[k] + (p.derniere ? 0 : 5) <= p.a).sort((x, y) => x.route - y.route || x.t - y.t);
      const garde = [];
      l.forEach((x) => { if (!garde.length || x.t < garde[garde.length - 1].t) garde.push(x); });
      suites[g * n + k] = garde;
      if (garde.length && (!best[g] || garde[0].route + vers[k] < best[g].route)) best[g] = { route: garde[0].route + vers[k], fin: garde[0] };
    }
    return best;
  });
  let table = new Array(tous + 1).fill(null);
  table[0] = { route: 0, suites: [] };
  groupes.forEach((best) => {
    const apres = new Array(tous + 1).fill(null);
    for (let g = 0; g <= tous; g++) for (let x = g; ; x = (x - 1) & g) {
      const a = table[g ^ x], b = best[x];
      if (a && b && (!apres[g] || a.route + b.route < apres[g].route - 1e-9)) apres[g] = { route: a.route + b.route, suites: a.suites.concat([b.fin]) };
      if (!x) break;
    }
    table = apres;
  });
  const combien = (g) => { let k = 0; for (; g; g &= g - 1) k++; return k; };
  let choix = 0;
  for (let g = 1; g <= tous; g++) if (table[g] && (combien(g) > combien(choix) || (combien(g) === combien(choix) && table[g].route < table[choix].route))) choix = g;
  const places = [];
  table[choix].suites.forEach((x) => { for (; x; x = x.avant) places.push({ v: visites[x.k], minutes: x.h0 }); });
  return { places: places.sort((a, b) => a.minutes - b.minutes), dehors: visites.filter((v, k) => !(choix & (1 << k))) };
}
// Une journée de plus de dix visites : on case chacune là où elle coûte le moins, puis on améliore de proche en proche.
function ordreApproche(visites, plages) {
  const dehors = [];
  const cout = (p) => { const x = routePlage(p, p.visites); return x ? x.route : Infinity; };
  // Chaque visite va d'abord là où elle coûte le moins ; les plus difficiles à caser passent en premier.
  const inserer = (v) => {
    let best = null;
    plages.forEach((p) => { const base = cout(p); for (let k = 0; k <= p.visites.length; k++) { const l = p.visites.slice(); l.splice(k, 0, v); const x = routePlage(p, l); if (x && (!best || x.route - base < best.plus)) best = { p, k, plus: x.route - base }; } });
    return best;
  };
  let reste = visites.slice();
  while (reste.length) {
    const choix = reste.map((v) => ({ v, b: inserer(v) })).sort((x, y) => (y.b ? y.b.plus : 1e9) - (x.b ? x.b.plus : 1e9))[0];
    if (choix.b) choix.b.p.visites.splice(choix.b.k, 0, choix.v); else dehors.push(choix.v);
    reste = reste.filter((v) => v !== choix.v);
  }
  // Puis on déplace les visites une à une tant que la route raccourcit.
  for (let tour = 0, mieux = true; mieux && tour < 30; tour++) {
    mieux = false;
    for (const p of plages) for (const v of p.visites.slice()) {
      const avant = plages.reduce((s, x) => s + cout(x), 0), i = p.visites.indexOf(v);
      p.visites.splice(i, 1);
      const b = inserer(v);
      if (b) { b.p.visites.splice(b.k, 0, v); if (plages.reduce((s, x) => s + cout(x), 0) < avant - .5) { mieux = true; continue; } b.p.visites.splice(b.p.visites.indexOf(v), 1); }
      p.visites.splice(i, 0, v);
    }
  }
  const places = [];
  plages.forEach((p) => { const x = routePlage(p, p.visites); if (x) p.visites.forEach((v, k) => places.push({ v, minutes: x.heures[k] })); });
  return { places: places.sort((a, b) => a.minutes - b.minutes), dehors };
}
// La route d'une journée telle qu'elle est posée, avec les mêmes estimations : de quoi comparer sans tricher.
function routeJournee(c, date, heures) {
  const lieux = lieuxJournee(c, date), l = rdvsDu(c.id, date).filter((r) => r.type !== "occupe" && posDe(r)).map((r) => ({ r, t: heures && heures.has(r) ? heures.get(r) : minutesDe(r.heure) })).sort((a, b) => a.t - b.t);
  let pos = posDe(lieux.depart), route = 0, retards = 0, fin = null;
  l.forEach(({ r, t }) => { const d = pos ? trajetEstime(pos, posDe(r)).duree : 0; if (fin !== null && fin + d > t + 1) retards++; route += d; pos = posDe(r); fin = t + r.duree; });
  if (lieux.retour && pos && l.length) route += trajetEstime(pos, posDe(lieux.retour)).duree;
  return { route, retards };
}
// Un meilleur ordre existe-t-il ? Seulement s'il se voit : six minutes de route, ou un retard évité.
function conseilOrdre(c, date) {
  if (date < aujourdhui()) return null;
  const o = meilleurOrdre(c, date);
  if (!o || !o.places.length) return null;
  const avant = routeJournee(c, date), apres = routeJournee(c, date, new Map(o.places.map((x) => [x.v, x.minutes])));
  if (o.dehors.length && !avant.retards) return null;
  const gain = avant.route - apres.route;
  if (gain < 6 && !(avant.retards > apres.retards)) return null;
  return Object.assign(o, { gain, retards: avant.retards - apres.retards, avant, apres });
}
function blocMeilleurOrdre(c, date) {
  const o = conseilOrdre(c, date);
  if (!o) return null;
  const titre = o.gain >= 6 ? dureeTexte(o.gain) + " de route en moins avec un autre ordre" : "Un autre ordre évite " + (o.retards > 1 ? "les retards" : "un retard");
  return h("div", { class: "conseil" }, h("div", { class: "ligne-conseil" }, icone("route"), h("div", null, h("b", null, titre), h("p", null, "Les rendez-vous gardent leur heure ; seules les visites bougent.")),
    h("button", { class: "btn btn-petit", type: "button", onclick: () => proposerOrdre(c, date) }, "Voir")));
}
async function proposerOrdre(c, date) {
  const o = conseilOrdre(c, date);
  if (!o) { toast("L'ordre actuel est déjà le bon."); return; }
  const ok = await dialogue("Le meilleur ordre, " + jourTexte(date), h("div", { style: { display: "grid", gap: "12px" } },
    h("p", { class: "aide" }, (o.gain >= 1 ? "Environ " + dureeTexte(o.gain) + " de route en moins" : "La même route") + (o.retards > 0 ? ", et " + pluriel(o.retards, "retard évité", "retards évités") : "") + ". Les temps de route sont estimés ; l'agenda calcule les vrais ensuite."),
    h("div", { class: "groupe-liste" }, rdvsDu(c.id, date).filter((r) => r.type !== "occupe" && !o.dehors.includes(r)).map((r) => { const x = o.places.find((y) => y.v === r); return { r, m: x ? x.minutes : minutesDe(r.heure), change: x && x.minutes !== minutesDe(r.heure) }; }).sort((a, b) => a.m - b.m)
      .map((x) => h("div", { class: "ligne" }, h("b", { class: "heure-rdv" }, heureTexte(x.m)), h("span", { class: "personne-texte" }, h("span", null, titreRdv(x.r)), h("small", null, x.r.type === "visite" ? (x.change ? "au lieu de " + heureTexte(minutesDe(x.r.heure)) : "à la même heure") : "rendez-vous, heure fixe"))))),
    o.dehors.length ? h("p", { class: "aide" }, pluriel(o.dehors.length, "visite ne tient pas", "visites ne tiennent pas") + " dans la journée : " + enListe(o.dehors.map((v) => nomLisible(v.titre))) + ". Elle" + (o.dehors.length > 1 ? "s restent" : " reste") + " à l'heure prévue, à vous de décider.") : null),
    [{ texte: "Garder l'ordre actuel", valeur: false }, { texte: "Appliquer", valeur: true, classe: "btn-plein" }]);
  if (!ok) return;
  o.places.forEach((x) => { if (x.minutes !== minutesDe(x.v.heure)) majRdv(x.v, { heure: hhmm(x.minutes) }); });
  agendaUi.plans.clear(); agendaUi.dessine = "";
  toast("Journée réorganisée" + (o.gain >= 6 ? " : environ " + dureeTexte(o.gain) + " de route en moins." : "."));
  rendreAgenda(true);
}

/* ---------- Autour de moi ---------- */
const terrain = { pos: null, etat: "", suivi: 0, rayon: 3, note: "", vus: new Set() };
function localiser() {
  if (!navigator.geolocation) { terrain.etat = "Cet appareil ne donne pas sa position."; rafraichirTerrain(); return; }
  if (!terrain.pos) terrain.etat = "attente";
  rafraichirTerrain();
  const recu = (p) => {
    const avant = terrain.pos;
    terrain.pos = { lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy || 0, le: Date.now() };
    terrain.etat = "";
    carte.montrerPosition(terrain.pos);
    // Le classement ne bouge que si l'on s'est déplacé d'une centaine de mètres : la liste ne saute pas sous le doigt.
    if (!avant || km(avant.lat, avant.lon, terrain.pos.lat, terrain.pos.lon) > .1) { if (!avant) carte.map.setView([terrain.pos.lat, terrain.pos.lon], Math.max(14, carte.map.getZoom()), { animate: !REDUIT }); rafraichirTerrain(); }
  };
  const refus = (e) => { if (terrain.pos) return; terrain.etat = e && e.code === 1 ? "La position est refusée pour ce site : autorisez-la dans les réglages du navigateur, puis réessayez." : "Position introuvable pour l'instant. Réessayez à découvert."; rafraichirTerrain(); };
  arreterSuivi();
  terrain.suivi = navigator.geolocation.watchPosition(recu, refus, { enableHighAccuracy: true, maximumAge: 20000, timeout: 20000 });
}
function arreterSuivi() { if (terrain.suivi && navigator.geolocation) navigator.geolocation.clearWatch(terrain.suivi); terrain.suivi = 0; }
function rafraichirTerrain() { if (sousVueActuelle && sousVueActuelle.cle === "terrain") rafraichirSousVue(); }
// Les prospects à voir d'ici : une centaine de mètres de plus se paie par une meilleure note.
function autourDeMoi() {
  const o = terrain.pos;
  if (!o) return [];
  const l = [];
  for (const p of etat.prospects) {
    if (p.lat === null || exclu(p) || verrouDe(p.id)) continue;
    const st = etatDe(p).statut || "";
    if (st && st !== "injoignable" && st !== "rappeler") continue;
    const d = km(o.lat, o.lon, p.lat, p.lon);
    if (d <= 15) l.push({ p, d, cout: d + (100 - p.score) * .012 });
  }
  l.sort((a, b) => a.cout - b.cout);
  const proches = l.filter((x) => x.d <= terrain.rayon);
  return (proches.length >= 5 ? proches : l).slice(0, 25);
}
const distanceTexte = (d) => (d < .095 ? "à deux pas" : d < 1 ? "à " + fmt.format(Math.round(d * 20) * 50) + " m" : "à " + fmt1.format(d) + " km");
// Une visite faite : elle s'inscrit dans l'agenda du commercial, et son issue devient le statut du prospect.
const ISSUES_VISITE = [["absent", "Personne sur place"], ["rappeler", "À revoir"], ["rdv", "RDV pris"], ["refus", "Pas intéressé"], ["client", "Déjà client"]];
function noterVisite(p, issue) {
  const com = monCommercial(), quand = new Date(), nom = nomAffiche(p);
  if (issue === "rdv") { ouvrirPriseRdv(p, { commercial: com ? com.id : "" }).then((ok) => { if (ok) { terrain.note = ""; rafraichirTerrain(); } }); return; }
  if (com) ajouterRdv({ type: "visite", date: isoLocal(quand), heure: hhmm(quand.getHours() * 60 + quand.getMinutes()), duree: VISITE, commercial: com.id, prospectId: p.id, titre: nom, adresse: p.adresse, cp: p.cp, ville: p.ville, tel: p.tel, lat: p.lat, lon: p.lon,
    note: ISSUES_VISITE.find((x) => x[0] === issue)[1], statut: "fait", source: "terrain" });
  if (issue === "rappeler") { const b = prochainBonMoment(p, 2); changerEtat(p, { statut: "rappeler", rappel: b.date, rappelHeure: "" }); }
  else if (issue !== "absent") changerEtat(p, { statut: issue });
  terrain.vus.add(p.id);
  terrain.note = "";
  toast(nom + " : " + ISSUES_VISITE.find((x) => x[0] === issue)[1].toLowerCase() + ".");
  rafraichirTerrain();
}
function ouvrirTerrain() {
  if (ongletActuel === "pilotage") montrerOnglet("aujourdhui");
  ouvrirSousVue(construireTerrain, "terrain");
  localiser();
}
function construireTerrain(el) {
  const com = monCommercial(), r = com ? prochainRdv(com) : null, o = terrain.pos;
  ajouter(el, h("div", { class: "entete-vue" }, h("h2", null, "Autour de moi"), h("p", { class: "aide" }, o ? "Les prospects à voir d'ici, les plus proches et les mieux notés d'abord. La liste suit vos déplacements." : "Gonyali a besoin de votre position. Elle reste sur cet appareil : l'équipe ne la voit pas.")));
  // Le prochain rendez-vous reste sous les yeux : combien de temps avant de devoir partir.
  if (r && r.date === aujourdhui() && posDe(r) && com.canal !== "distance") {
    const route = o ? trajetEstime([o.lat, o.lon], posDe(r)) : null, dans = minutesDe(r.heure) - AVANCE - maintenantMinutes() - (route ? route.duree : 0);
    el.appendChild(h("div", { class: "conseil" }, h("div", { class: "ligne-conseil" + (route && dans < 10 ? " attention" : "") }, icone("calendrier"), h("div", null, h("b", null, heureTexte(minutesDe(r.heure)) + ", " + (nomLisible(r.titre) || "rendez-vous")),
      h("p", null, route ? (dans > 0 ? "Vous avez " + dureeTexte(dans) + " avant de partir (environ " + dureeTexte(route.duree) + " de route)." : "C'est l'heure de partir : environ " + dureeTexte(route.duree) + " de route.") : [adresseDe(r)].filter(Boolean).join(""))),
      h("a", { class: "btn btn-petit", href: "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" + r.lat.toFixed(6) + "," + r.lon.toFixed(6), target: "_blank", rel: "noopener" }, "Y aller"))));
  }
  if (!o) {
    el.appendChild(terrain.etat === "attente" ? h("p", { class: "aide" }, "Recherche de votre position…")
      : h("div", { class: "campagne" }, terrain.etat ? h("p", null, terrain.etat) : null, h("div", { class: "actions" }, h("button", { class: "btn btn-plein", type: "button", onclick: localiser }, icone("viser"), terrain.etat ? "Réessayer" : "Me localiser"))));
    return;
  }
  const l = autourDeMoi().filter((x) => !terrain.vus.has(x.p.id));
  if (!l.length) { el.appendChild(h("p", { class: "aide" }, "Aucun prospect à voir à moins de quinze kilomètres. Les créations récentes de la carte peuvent en apporter.")); return; }
  el.appendChild(h("div", { class: "groupe-liste liste-terrain" }, l.map(({ p, d }) => {
    const ouvert = terrain.note === p.id, tel = p.tel ? "tel:" + p.tel.replace(/[^\d+]/g, "") : "";
    return h("article", { class: "terrain" },
      h("button", { class: "terrain-tete", type: "button", "data-k": "terrain:" + p.id, onclick: () => ouvrirFiche(p) }, notePriorite(p, 36, carte.couleurDe(p)), h("span", { class: "personne-texte" }, h("b", null, nomAffiche(p)), h("small", null, [distanceTexte(d), p.activite].filter(Boolean).join(", ")))),
      h("div", { class: "actions" }, h("a", { class: "btn btn-petit", href: "https://www.google.com/maps/dir/?api=1&destination=" + p.lat.toFixed(6) + "," + p.lon.toFixed(6) + (d < 1.2 ? "&travelmode=walking" : "&travelmode=driving"), target: "_blank", rel: "noopener" }, icone("route"), "Y aller"),
        tel ? h("a", { class: "btn btn-petit", href: tel }, icone("telephone"), "Appeler") : null,
        h("button", { class: "btn btn-petit", type: "button", "data-k": "visite:" + p.id, "aria-expanded": String(ouvert), "aria-label": "Noter la visite", onclick: () => { terrain.note = ouvert ? "" : p.id; dessinerSousVue(true); } }, icone("coche"), "Noter")),
      ouvert ? h("div", { class: "puces", role: "group", "aria-label": "Résultat de la visite : " + nomAffiche(p) }, ISSUES_VISITE.map(([k, t]) => puce(t, false, () => noterVisite(p, k)))) : null);
  })));
}
