/* L'espace Agenda : les rendez-vous à venir de chaque commercial, la route de la journée (temps de route de l'IGN),
   les marges et les retards, les créneaux libres et les prospects à voir en passant, la prise de rendez-vous
   avec les créneaux qui collent aux tournées déjà prévues, et l'équipe. */

const agendaUi = { plans: new Map(), dessine: "", cadre: "" };
const DUREES = [20, 30, 45, 60, 90, 120];
const AVANCE = 10;        // arriver dix minutes avant l'heure
const VISITE = 20;        // une visite en passant

// Le commercial affiché : celui choisi s'il est dans la liste, sinon soi-même si l'on va en rendez-vous, sinon le premier.
function commercialActif(liste) {
  const l = liste || etat.equipe.commerciaux;
  if (!l.length) return null;
  let c = l.find((x) => x.id === etat.agenda.commercial);
  if (!c) {
    const nom = normaliser(monNom());
    c = (partageActif() && l.find((x) => x.membre === monId() || (!x.membre && nom && normaliser(x.nom) === nom))) || l[0];
    etat.agenda.commercial = c.id;
  }
  return c;
}
function jourActif(c) {
  const auj = aujourdhui();
  if (!etat.agenda.date || etat.agenda.date < auj) {
    const prochain = c ? rdvsAVenir(c.id)[0] : null;
    etat.agenda.date = prochain && prochain.date <= ajouterJours(auj, 13) ? prochain.date : auj;
  }
  return etat.agenda.date;
}
const posDe = (x) => (x && x.lat !== null && x.lat !== undefined ? [x.lat, x.lon] : null);

/* ---------- Le plan d'une journée : les points, les trajets, les horaires ---------- */
function planDe(c, date) {
  const avecOccupes = rdvsDu(c.id, date), occupes = avecOccupes.filter((r) => r.type === "occupe"), tous = avecOccupes.filter((r) => r.type !== "occupe");
  const distance = c.canal === "distance";
  const places = distance ? [] : tous.filter((r) => posDe(r));
  const points = [], lieux = lieuxJournee(c, date);
  if (lieux.depart && places.length) points.push({ type: "depart", lat: lieux.depart.lat, lon: lieux.depart.lon, label: lieux.depart.label, lieu: lieux.depart.type });
  places.forEach((r) => points.push({ type: r.type === "visite" ? "visite" : "rdv", lat: r.lat, lon: r.lon, rdv: r }));
  if (lieux.retour && places.length) points.push({ type: "retour", lat: lieux.retour.lat, lon: lieux.retour.lon, label: lieux.retour.label, lieu: lieux.retour.type });
  const cle = points.map((x) => x.lat.toFixed(5) + "," + x.lon.toFixed(5)).join(";");
  let route = agendaUi.plans.get(cle);
  if (!route) {
    route = { cle, legs: points.slice(1).map((x, i) => trajetEstime([points[i].lat, points[i].lon], [x.lat, x.lon])), trace: null, estime: true, enCours: false, echec: false };
    agendaUi.plans.set(cle, route);
  }
  return { c, date, cle, points, lieux, legs: route.legs, trace: route.trace, estime: route.estime, route, sansPosition: distance ? [] : tous.filter((r) => !posDe(r)), tous, occupes,
    aDistance: distance ? tous.slice().sort((a, b) => minutesDe(a.heure) - minutesDe(b.heure)) : [] };
}
async function calculerRoute(plan) {
  const r = plan.route;
  if (!r.estime || r.enCours || r.echec || plan.points.length < 2) return false;
  r.enCours = true;
  try {
    const res = await aura.pendant(itineraire(plan.points.map((x) => [x.lat, x.lon])));
    if (res.legs.length === plan.points.length - 1) { r.legs = res.legs; r.trace = res.trace; r.estime = false; }
    else r.echec = true;
  } catch (e) { r.echec = true; }
  r.enCours = false;
  return !r.estime;
}
// Les horaires : partir à l'heure pour arriver dix minutes avant le premier rendez-vous, puis enchaîner.
function horaires(plan) {
  const P = plan.points, Lg = plan.legs, c = plan.c;
  const h_ = P.map(() => ({}));
  let fin = null, partir = null, km_ = 0, route = 0;
  for (let k = 0; k < P.length; k++) {
    const x = P[k], leg = k > 0 ? Lg[k - 1] : null;
    if (leg) { km_ += leg.distance; route += leg.duree; }
    if (x.type === "depart") continue;
    if (x.type === "retour") { h_[k] = { arrivee: fin + leg.duree }; continue; }
    const debut = minutesDe(x.rdv.heure);
    if (fin === null) {
      partir = leg ? debut - AVANCE - leg.duree : null;
      h_[k] = { arrivee: debut - AVANCE, marge: AVANCE, debut };
    } else {
      const arrivee = fin + (leg ? leg.duree : 0);
      h_[k] = { arrivee, marge: debut - arrivee, debut };
    }
    fin = debut + x.rdv.duree;
  }
  if (P.length && P[0].type === "depart") h_[0] = { partir };
  const dernier = h_[P.length - 1] || {};
  return { points: h_, km: km_, route, partir, retour: dernier.arrivee !== undefined && P[P.length - 1].type === "retour" ? dernier.arrivee : fin, debutJour: minutesDe(c.debut) || 510, finJour: minutesDe(c.fin) || 1110 };
}
// Les prospects à voir en passant entre deux points, si le temps libre le permet.
function visitesPossibles(a, b, libre, deja) {
  const cand = [];
  for (const p of etat.prospects) {
    if (p.lat === null || deja.has(p.id) || exclu(p)) continue;
    const st = etatDe(p).statut || "";
    if (st && st !== "injoignable" && st !== "rappeler") continue;
    if (km(a[0], a[1], p.lat, p.lon) > 30) continue;
    const tA = trajetEstime(a, [p.lat, p.lon]).duree, tB = b ? trajetEstime([p.lat, p.lon], b).duree : 0, tAB = b ? trajetEstime(a, b).duree : 0;
    const detour = Math.max(0, tA + tB - tAB);
    if (detour + VISITE + 5 > libre) continue;
    cand.push({ p, detour, tA, cout: detour - p.score * .35 });
  }
  return cand.sort((x, y) => x.cout - y.cout).slice(0, 3);
}

/* ---------- L'espace Agenda ---------- */
function rendreAgenda(ouverture) {
  const v = $("#v-agenda");
  if (v.hidden) return;
  const remettre = garderFocus(v);
  dessinerAgenda(v, ouverture);
  remettre();
}
function dessinerAgenda(v, ouverture) {
  const defilement = ouverture ? 0 : v.scrollTop, large = ouverture ? null : $(".colonnes-affaires, .calendrier", v), aGauche = large ? large.scrollLeft : 0;
  vider(v);
  // L'encadrement voit les commerciaux de son périmètre ; les autres voient toute l'équipe (pour poser des rendez-vous).
  const q = perimetreActuel();
  const liste = estGerant() ? etat.equipe.commerciaux.filter((x) => commercialDuPerimetre(x, q)) : etat.equipe.commerciaux;
  if (!liste.length && etat.equipe.commerciaux.length) {
    ajouter(v, h("div", { class: "campagne" }, h("h3", null, "Aucun commercial dans « " + q.nom + " »"),
      h("p", { class: "aide" }, "Les commerciaux reliés à un membre de ce périmètre apparaissent ici. Reliez-les dans l'équipe, ou choisissez un autre périmètre."),
      h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: ouvrirEquipe }, icone("groupe"), "L'équipe"))));
    carte.dessinerJournee(null);
    return;
  }
  if (!liste.length) {
    ajouter(v, [h("div", { class: "campagne" }, h("h3", null, "Votre équipe d'abord"),
      h("p", { class: "aide" }, "Ajoutez vos commerciaux, l'adresse de leur agence et, s'ils partent parfois de chez eux, celle de leur domicile : Gonyali calcule leurs journées. Les rendez-vous arrivent du phoning, d'un fichier Excel, ou se saisissent ici."),
      h("div", { class: "actions" }, h("button", { class: "btn btn-plein", type: "button", onclick: ouvrirEquipe }, icone("groupe"), "Ajouter l'équipe"),
        h("button", { class: "btn", type: "button", onclick: () => $("#f-import").click() }, icone("importer"), "Importer des rendez-vous")))]);
    carte.dessinerJournee(null);
    return;
  }
  const c = commercialActif(liste), date = jourActif(c), semaine = etat.agenda.vue === "semaine";
  // En grand : la semaine, la liste et les affaires prennent toute la page ; la journée se lit avec la carte.
  const vue = etat.agenda.vue || "jour";
  if (vue === "liste" || vue === "affaires" || (semaine && GRAND.matches)) {
    barreAgenda(v, liste, c);
    if (semaine) calendrierSemaine(v, c, date, liste); else if (vue === "liste") listeRdvs(v, c, liste); else affaires(v, c, liste);
    carte.dessinerJournee(null);
    v.scrollTop = defilement;
    if (aGauche) { const x = $(".colonnes-affaires, .calendrier", v); if (x) x.scrollLeft = aGauche; }
    return;
  }
  v.appendChild(h("div", { class: "segments vue-agenda", role: "group", "aria-label": "Vue de l'agenda" }, VUES_AGENDA.map(([k, t]) =>
    h("button", { type: "button", "aria-pressed": String(vue === k), onclick: () => montrerVueAgenda(k) }, t))));
  // Ce qui attend : confirmer la veille, noter les résultats, relancer, saisir dans le CRM. Les rappels sont dans le phoning.
  const taches = mesTaches(q).filter((t) => t.cle !== "rappels");
  if (taches.length) v.appendChild(listeTaches(taches));
  // Le commercial (et toute l'équipe, pour la semaine).
  if (liste.length > 1 || semaine) v.appendChild(h("div", { class: "puces defile", role: "group", "aria-label": "Commercial" }, liste.map((x) => puce(x.nom, x.id === c.id && !(semaine && agendaDeTous()), () => {
    etat.agenda.commercial = x.id; etat.agenda.tous = false; if (!semaine) etat.agenda.date = ""; enregistrerReglages(); rendreAgenda(true);
  }, compte(rdvsAVenir(x.id).length))), semaine && liste.length > 1 ? puce("Toute l'équipe", agendaDeTous(), () => { etat.agenda.tous = !agendaDeTous(); enregistrerReglages(); rendreAgenda(true); }) : null));
  if (semaine) {
    semaineAgenda(v, c, date, liste);
    v.appendChild(h("div", { class: "actions" }, h("button", { class: "btn btn-plein", type: "button", onclick: () => ouvrirPriseRdv(null, { commercial: c.id, date: date < aujourdhui() ? aujourdhui() : date }) }, icone("plus"), "Ajouter un rendez-vous"),
      etat.equipe.commerciaux.some((x) => x.ics) ? h("button", { class: "btn", type: "button", onclick: () => actualiserAgendasOutlook(true) }, icone("calendrier"), "Mettre à jour depuis Outlook") : null));
    carte.dessinerJournee(null);
    actualiserAgendasOutlook(false);
    return;
  }
  // Les quatorze prochains jours.
  const auj = aujourdhui(), jours = h("div", { class: "jours", role: "group", "aria-label": "Jour" });
  for (let j = 0; j < 14; j++) {
    const d = ajouterJours(auj, j), n = rdvsDu(c.id, d).filter((r) => r.type !== "occupe").length;
    jours.appendChild(h("button", { type: "button", class: d === auj ? "aujourdhui" : null, "aria-pressed": String(d === date), "aria-label": jourTexte(d) + ", " + pluriel(n, "rendez-vous", "rendez-vous"),
      onclick: () => { etat.agenda.date = d; enregistrerReglages(); rendreAgenda(true); } },
      h("small", null, jourOuvre(d) || [0, 6].includes(jourSemaine(d)) ? fmtJourCourt.format(dateLocale(d)).replace(".", "") : "férié"), h("b", null, String(dateLocale(d).getDate())), h("span", null, Array.from({ length: Math.min(3, n) }, () => h("i")))));
  }
  const autre = h("input", { class: "saisie autre-date", type: "date", value: date, "aria-label": "Aller à une autre date" });
  quandDate(autre, (d) => { if (d) { etat.agenda.date = d; enregistrerReglages(); rendreAgenda(true); } });
  v.appendChild(h("div", { class: "jours-bande" }, jours, autre));
  requestAnimationFrame(() => { const b = $("button[aria-pressed=true]", jours); if (b) jours.scrollLeft = Math.max(0, b.offsetLeft - 60); });
  // La journée.
  const plan = planDe(c, date), hor = horaires(plan);
  const rdvs = plan.tous.filter((r) => r.type !== "visite"), visites = plan.tous.filter((r) => r.type === "visite");
  ajouter(v, h("div", { class: "entete-vue" }, h("h3", { style: { fontSize: "21px", letterSpacing: "-0.025em" } }, majuscule(jourTexte(date)) + (date === auj ? ", aujourd'hui" : "")),
    plan.tous.length ? h("div", { class: "indic" }, h("span", null, h("b", null, fmt.format(rdvs.length)), rdvs.length > 1 ? " rendez-vous" : " rendez-vous"),
      visites.length ? h("span", null, h("b", null, fmt.format(visites.length)), visites.length > 1 ? " visites" : " visite") : null,
      plan.points.length > 1 ? h("span", null, h("b", null, fmt.format(Math.round(hor.km))), " km") : null,
      plan.points.length > 1 ? h("span", null, h("b", null, dureeTexte(hor.route)), " de route" + (plan.estime ? ", estimé" : "")) : null,
      hor.retour !== null && plan.points.length > 1 ? h("span", null, "retour vers ", h("b", null, heureTexte(hor.retour))) : null) : h("p", { class: "aide" }, "Aucun rendez-vous ce jour-là pour " + c.nom + ".")));
  if (c.agence && c.domicile && c.canal !== "distance") {
    const ch = choixJournee(c, date);
    const choix = (titre, cle, valeur) => [h("span", { class: "titre-section", style: { padding: "0" } }, titre),
      h("div", { class: "segments", role: "group", "aria-label": titre + " de la journée" }, LIEUX.map(([k, t]) =>
        h("button", { type: "button", "aria-pressed": String(valeur === k), onclick: () => { if (valeur !== k) changerJournee(c, date, { [cle]: k }); } }, t)))];
    v.appendChild(h("div", { class: "choix-journee" }, choix("Départ", "depart", ch.depart), choix("Retour", "retour", ch.retour)));
  }
  if (!lieuHabituel(c) && plan.tous.length && c.canal !== "distance") v.appendChild(h("div", { class: "alerte bleue" }, icone("position"), h("p", null, "Sans agence ni domicile pour " + c.nom + ", la journée commence au premier rendez-vous."),
    h("button", { class: "btn btn-petit", type: "button", onclick: ouvrirEquipe }, "Le régler")));
  if (plan.sansPosition.length) v.appendChild(h("div", { class: "alerte" }, icone("info"), h("p", null, pluriel(plan.sansPosition.length, "rendez-vous n'est pas encore placé", "rendez-vous ne sont pas encore placés") + " sur la carte."),
    h("button", { class: "btn btn-petit", type: "button", onclick: () => placerRdvs(true) }, "Les placer")));
  const ordre = visites.length ? blocMeilleurOrdre(c, date) : null;
  if (ordre) v.appendChild(ordre);
  if (plan.tous.length) v.appendChild(friseDe(plan, hor));
  if (plan.occupes.length) v.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Aussi dans l'agenda Outlook"), h("div", { class: "groupe-liste" }, plan.occupes.map((r) =>
    h("button", { class: "ligne", type: "button", onclick: () => ouvrirRdvFiche(r) }, icone("calendrier"), h("span", null, (r.duree >= 1440 ? "Toute la journée" : heureTexte(minutesDe(r.heure)) + " à " + heureTexte(minutesDe(r.heure) + r.duree)) + " : " + (r.titre || "Occupé")), h("span", { class: "fin" }, icone("chevron")))))));
  if (!plan.tous.length && c.canal !== "distance" && date >= aujourdhui() && jourOuvre(date)) v.appendChild(h("div", { class: "campagne" }, h("h3", null, "Une journée libre"),
    h("p", { class: "aide" }, "Préparez une tournée de prospection : de bons prospects proches les uns des autres, dans l'ordre, avec les heures de passage."),
    h("div", { class: "actions" }, h("button", { class: "btn btn-plein", type: "button", onclick: () => preparerTournee(c, date) }, icone("route"), "Préparer une tournée de prospection"))));
  v.appendChild(h("div", { class: "actions" },
    h("button", { class: "btn btn-plein", type: "button", onclick: () => ouvrirPriseRdv(null, { commercial: c.id, date: date < aujourdhui() ? aujourdhui() : date }) }, icone("plus"), "Ajouter un rendez-vous"),
    plan.points.length > 1 ? liensGoogleMaps(plan.points.map((x) => [x.lat, x.lon])).map((l, i, t) => h("a", { class: "btn", href: l.url, target: "_blank", rel: "noopener" }, icone("route"), t.length > 1 ? "Itinéraire, étapes " + l.de + " à " + l.a : "Itinéraire dans Google Maps")) : null,
    plan.tous.length ? h("button", { class: "btn", type: "button", onclick: () => exporterJournee(plan, horaires(plan)) }, icone("exporter"), "Exporter la journée") : null));
  // Les prochains jours chargés, pour se repérer.
  const avenir = rdvsAVenir(c.id).filter((r) => r.date !== date).slice(0, 6);
  if (avenir.length) v.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Ensuite"), h("div", { class: "groupe-liste" }, avenir.map((r) =>
    h("button", { class: "ligne", type: "button", onclick: () => { etat.agenda.date = r.date; rendreAgenda(true); } }, h("i", { style: { width: "9px", height: "9px", borderRadius: "50%", flex: "none", background: r.type === "visite" ? "var(--bleu)" : "var(--vert)" } }),
      h("span", { style: { display: "grid" } }, h("span", null, titreRdv(r)), h("span", { class: "aide" }, majuscule(jourTexte(r.date)) + ", " + heureTexte(minutesDe(r.heure)) + (r.ville ? ", " + nomLisible(r.ville) : ""))), h("span", { class: "fin" }, icone("chevron")))))));
  v.appendChild(h("div", { class: "actions" }, h("button", { class: "btn btn-petit", type: "button", onclick: ouvrirEquipe }, icone("groupe"), "Équipe"),
    h("button", { class: "btn btn-petit", type: "button", onclick: () => $("#f-import").click() }, icone("importer"), "Importer des rendez-vous"),
    etat.equipe.commerciaux.some((x) => x.ics) ? h("button", { class: "btn btn-petit", type: "button", onclick: () => actualiserAgendasOutlook(true) }, icone("calendrier"), "Mettre à jour depuis Outlook") : null,
    etat.rdvs.length ? h("button", { class: "btn btn-petit", type: "button", onclick: exporterAgenda }, icone("exporter"), "Exporter l'agenda") : null));
  // La carte : la route du jour, tracée quand elle change.
  const signature = plan.cle + (plan.estime ? "~" : "");
  if (agendaUi.dessine !== signature || ouverture) { carte.dessinerJournee(plan, !plan.estime && agendaUi.dessine !== signature); agendaUi.dessine = signature; }
  const cadre = c.id + date;
  if (plan.points.length && (agendaUi.cadre !== cadre || ouverture)) { carte.cadrerPoints(plan.points.map((x) => [x.lat, x.lon])); agendaUi.cadre = cadre; }
  if (defilement) v.scrollTop = defilement;
  if (plan.estime && plan.points.length > 1) calculerRoute(plan).then((ok) => { if (ok && ongletActuel === "agenda" && etat.agenda.date === date && etat.agenda.commercial === c.id) rendreAgenda(false); });
  actualiserAgendasOutlook(false);
}

function friseDe(plan, hor) {
  const ul = h("ol", { class: "frise" });
  const P = plan.points;
  const deja = new Set(plan.tous.map((r) => r.prospectId).filter(Boolean));
  const ligneTrajet = (leg, info) => ul.appendChild(h("li", { class: "trajet" + (info && info.retard ? " retard" : "") }, h("span"), h("span"),
    h("span", null, icone("voiture"), " " + dureeTexte(leg.duree) + ", " + fmt1.format(leg.distance) + " km" + (leg.estime ? " (estimé)" : "") + (info && info.texte ? ". " + info.texte : ""))));
  const ligneTrou = (titre, a, b, libre, apres) => {
    const props = visitesPossibles(a, b, libre, deja);
    if (!props.length) return;
    ul.appendChild(h("li", { class: "trou" }, h("span"), h("span"), h("div", null,
      h("span", { class: "sous" }, titre),
      h("div", { class: "propositions" }, props.map((x) => h("button", { type: "button", "aria-label": "Ajouter une visite : " + nomAffiche(x.p), onclick: () => ajouterVisite(plan, x.p, apres + x.tA) },
        icone("plus"), h("span", { class: "proposition" }, h("b", null, nomAffiche(x.p)),
          h("small", null, [x.detour < 1 ? "sur la route" : Math.round(x.detour) + " min de détour", x.p.ville, statutDe(etatDe(x.p).statut).nom.toLowerCase()].filter(Boolean).join(", "))) ))))));
  };
  P.forEach((x, k) => {
    const hx = hor.points[k] || {};
    if (k > 0) {
      const leg = plan.legs[k - 1];
      const info = {};
      if (hx.marge !== undefined && hx.marge < 0) { info.retard = true; info.texte = "Retard de " + dureeTexte(-hx.marge); }
      else if (hx.marge !== undefined && k > 1 && hx.marge >= 5) info.texte = dureeTexte(hx.marge) + " d'avance";
      ligneTrajet(leg, info);
      // Un trou entre deux rendez-vous : des prospects à voir en passant.
      if (x.rdv && P[k - 1].rdv && hx.marge >= 40) {
        const finPrec = minutesDe(P[k - 1].rdv.heure) + P[k - 1].rdv.duree;
        ligneTrou(dureeTexte(hx.marge) + " de libre avant " + heureTexte(hx.debut) + " : à voir en passant", [P[k - 1].lat, P[k - 1].lon], [x.lat, x.lon], hx.marge, finPrec);
      }
    }
    if (x.type === "depart") {
      ul.appendChild(h("li", { class: "bout" }, h("span", { class: "heure" }, hx.partir !== null && hx.partir !== undefined ? heureTexte(hx.partir) : ""), h("span", { class: "point" }),
        h("div", null, h("strong", null, x.lieu === "domicile" ? "Départ du domicile" : x.lieu === "agence" ? "Départ de l'agence" : "Départ"),
          h("span", { class: "sous" }, (hx.partir !== null && hx.partir !== undefined ? "Partir à " + heureTexte(hx.partir) + " pour arriver dix minutes avant. " : "") + (x.label || ""))), h("span")));
      // Avant le premier rendez-vous : le temps entre le début de journée et l'heure du départ.
      const premier = P[1] && P[1].rdv ? P[1] : null;
      if (premier && hx.partir !== null && hx.partir !== undefined) {
        const libre = hx.partir - hor.debutJour;
        if (libre >= 45) ligneTrou(dureeTexte(libre) + " avant de partir : à voir sur le chemin", [x.lat, x.lon], [premier.lat, premier.lon], libre, hor.debutJour);
      }
    } else if (x.type === "retour") {
      ul.appendChild(h("li", { class: "bout" }, h("span", { class: "heure" }, hx.arrivee !== undefined ? heureTexte(hx.arrivee) : ""), h("span", { class: "point" }),
        h("div", null, h("strong", null, x.lieu === "domicile" ? "Retour au domicile" : x.lieu === "agence" ? "Retour à l'agence" : "Retour"), h("span", { class: "sous" }, x.label || "")), h("span")));
    } else {
      const r = x.rdv, p = r.prospectId ? etat.parId.get(r.prospectId) : null;
      ul.appendChild(h("li", { class: x.type }, h("span", { class: "heure" }, heureTexte(minutesDe(r.heure))), h("span", { class: "point" }),
        h("div", null, h("strong", null, (r.type === "visite" ? "Visite : " : "") + titreRdv(r)),
          h("span", { class: "sous" }, [dureeTexte(r.duree), adresseDe(r), r.statut === "fait" ? "fait" : ""].filter(Boolean).join(", ")),
          r.tel || (p && p.tel) ? h("span", { class: "sous" }, h("a", { href: "tel:" + (r.tel || p.tel).replace(/\s/g, "") }, r.tel || p.tel)) : null),
        h("button", { class: "btn btn-rond btn-texte", type: "button", "aria-label": "Ouvrir le rendez-vous", onclick: () => ouvrirRdvFiche(r) }, icone("chevron"))));
    }
  });
  // Après le dernier rendez-vous, s'il reste du temps avant la fin de journée.
  const k = P.length - 1;
  if (k > 0 && P[k].type === "retour" && P[k - 1].rdv) {
    const finDernier = minutesDe(P[k - 1].rdv.heure) + P[k - 1].rdv.duree, libre = hor.finJour - (finDernier + plan.legs[k - 1].duree);
    if (libre >= 45) ligneTrou(dureeTexte(libre) + " avant la fin de journée : sur le chemin du retour", [P[k - 1].lat, P[k - 1].lon], [P[k].lat, P[k].lon], libre, finDernier);
  }
  plan.aDistance.forEach((r) => ul.appendChild(h("li", { class: "rdv" }, h("span", { class: "heure" }, heureTexte(minutesDe(r.heure))), h("span", { class: "point" }),
    h("div", null, h("strong", null, titreRdv(r)), h("span", { class: "sous" }, [dureeTexte(r.duree), "à distance", nomLisible(r.ville || "")].filter(Boolean).join(", ")),
      r.tel ? h("span", { class: "sous" }, h("a", { href: "tel:" + r.tel.replace(/\s/g, "") }, r.tel)) : null),
    h("button", { class: "btn btn-rond btn-texte", type: "button", "aria-label": "Ouvrir le rendez-vous", onclick: () => ouvrirRdvFiche(r) }, icone("chevron")))));
  plan.sansPosition.forEach((r) => ul.appendChild(h("li", { class: "rdv" }, h("span", { class: "heure" }, heureTexte(minutesDe(r.heure))), h("span", { class: "point" }),
    h("div", null, h("strong", null, titreRdv(r)), h("span", { class: "sous" }, "Pas encore placé sur la carte")),
    h("button", { class: "btn btn-rond btn-texte", type: "button", "aria-label": "Ouvrir le rendez-vous", onclick: () => ouvrirRdvFiche(r) }, icone("chevron")))));
  return ul;
}
function ajouterVisite(plan, p, minutes) {
  const heure = hhmm(Math.ceil(minutes / 5) * 5);
  ajouterRdv({ type: "visite", date: plan.date, heure, duree: VISITE, commercial: plan.c.id, prospectId: p.id, titre: nomAffiche(p), adresse: p.adresse, cp: p.cp, ville: p.ville, tel: p.tel,
    lat: p.lat, lon: p.lon, note: "", source: "suggestion" });
  toast("Visite ajoutée à " + heureTexte(minutesDe(heure)) + " : " + nomAffiche(p) + ".");
}
const enregistrerReglages = plusTard(() => stock.ecrire("reglages", { prioritaires: etat.prioritaires, exclusions: etat.exclusions, exemple: etat.exemple, couleur: etat.couleur, tri: etat.tri, agenda: etat.agenda }), 300);

/* ---------- Un rendez-vous ---------- */
function ouvrirRdvFiche(r) {
  ouvrirSousVue((el) => {
    if (!etat.rdvs.includes(r)) { el.appendChild(h("p", { class: "aide" }, "Ce rendez-vous a été supprimé.")); return; }
    const p = r.prospectId ? etat.parId.get(r.prospectId) : null;
    const choixCom = h("select", { class: "saisie", "aria-label": "Commercial" }, etat.equipe.commerciaux.map((x) => h("option", { value: x.id, selected: x.id === r.commercial ? "selected" : null }, x.nom)));
    choixCom.addEventListener("change", () => {
      const dansCrm = !!r.crm;
      majRdv(r, Object.assign({ commercial: choixCom.value }, dansCrm ? { crm: false } : null));
      dessinerHaut();
      if (dansCrm) toast("Confié à " + (commercialDe(r.commercial) || { nom: "un autre commercial" }).nom + ". Pensez à le changer dans le CRM : il revient dans « À saisir ».");
    });
    const date = h("input", { class: "saisie", type: "date", value: r.date, "aria-label": "Date" });
    const heure = h("input", { class: "saisie", type: "time", step: 300, value: r.heure, "aria-label": "Heure" });
    // L'en-tête et les étapes suivent la date, l'heure et le commercial, sans toucher au champ où l'on écrit.
    const tete = h("div", { class: "entete-vue" }), etapes = h("div", { style: { display: "contents" } });
    const dessinerHaut = () => {
      const com = commercialDe(r.commercial);
      ajouter(vider(tete), [h("h2", null, (r.type === "visite" ? "Visite : " : occupe ? "Occupé : " : "") + titreRdv(r)),
        h("p", { class: "aide" }, majuscule(jourTexte(r.date)) + ", " + (r.duree >= 1440 ? "toute la journée" : "de " + heureTexte(minutesDe(r.heure)) + " à " + heureTexte(minutesDe(r.heure) + r.duree)) + (com ? ", avec " + com.nom : "")),
        h("p", { class: "aide" }, adresseDe(r)), occupe || r.type === "visite" ? null : h("div", { class: "actions" }, pastilleRdv(r))]);
      ajouter(vider(etapes), occupe ? null : etapesRdv(r));
    };
    const deplacer = () => { if (!date.value || !heure.value || (date.value === r.date && heure.value === r.heure)) return; deplacerRdv(r, { date: date.value, heure: heure.value }); dessinerHaut(); };
    quandDate(date, deplacer);
    quandDate(heure, deplacer);
    const duree = h("select", { class: "saisie", "aria-label": "Durée" }, DUREES.concat(DUREES.includes(r.duree) ? [] : [r.duree]).sort((a, b) => a - b).map((d) => h("option", { value: d, selected: d === r.duree ? "selected" : null }, dureeTexte(d))));
    duree.addEventListener("change", () => { majRdv(r, { duree: Number(duree.value) }); dessinerHaut(); });
    const note = h("textarea", { class: "saisie", placeholder: "Objet, contexte, ce qu'il faut apporter", "aria-label": "Note" });
    note.value = r.note || "";
    note.addEventListener("input", plusTard(() => majRdv(r, { note: note.value.trim() }), 500));
    const tel = r.tel || (p && p.tel);
    const occupe = r.type === "occupe";
    dessinerHaut();
    ajouter(el, [
      tete,
      h("div", { class: "liens-fiche" },
        tel ? h("a", { class: "btn btn-plein btn-petit", href: "tel:" + tel.replace(/[^\d+]/g, "") }, icone("telephone"), tel) : null,
        liensNavigation(r),
        posDe(r) ? h("button", { class: "btn btn-petit", type: "button", onclick: () => { if ($("#app").dataset.page === "oui") { etat.agenda.commercial = r.commercial || etat.agenda.commercial; etat.agenda.date = r.date; etat.agenda.vue = "jour"; montrerOnglet("agenda"); ouvrirRdvFiche(r); } carte.allerA({ lat: r.lat, lon: r.lon, titre: nomLisible(r.titre) }, 15); } }, icone("carte"), "Sur la carte") : null,
        p ? h("button", { class: "btn btn-petit", type: "button", onclick: () => ouvrirFiche(p) }, icone("fiche"), "La fiche") : null),
      etapes,
      occupe ? null : h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "CRM"),
        h("div", { class: "actions" }, h("button", { class: "btn btn-petit" + (r.crm ? "" : " btn-plein"), type: "button", onclick: () => copierPourCrm(r) }, icone("copier"), "Copier pour le CRM"),
          h("button", { class: "btn btn-petit", type: "button", "aria-pressed": String(!!r.crm), onclick: () => majRdv(r, { crm: !r.crm, crmPar: monNom() || "", crmLe: new Date().toISOString() }) }, icone("coche"), r.crm ? "Saisi dans le CRM" + (r.crmPar ? " (" + r.crmPar + ")" : "") : "Marquer saisi"),
          h("button", { class: "btn btn-petit btn-texte", type: "button", onclick: () => ouvrirModeleCrm() }, "Modèle de copie"))),
      occupe ? null : blocPassation(r),
      occupe || r.statut === "annule" || r.date < aujourdhui() ? null : h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Confirmer au client"),
        h("p", { class: "aide" }, messageConfirmation(r)), h("div", { class: "actions" }, liensConfirmation(r))),
      h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Commercial"), choixCom), h("label", { class: "champ" }, h("span", null, "Durée"), duree)),
      h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Date"), date), h("label", { class: "champ" }, h("span", null, "Heure"), heure)),
      h("label", { class: "champ" }, h("span", null, "Note"), note),
      h("p", { class: "aide" }, ({ phoning: "Pris au phoning", import: "Importé d'un fichier", manuel: "Saisi à la main", suggestion: "Ajouté en passant", exemple: "Donnée d'exemple", outlook: "Venu de l'agenda Outlook", tournee: "Tournée de prospection", terrain: "Noté sur le terrain" }[r.source] || "Rendez-vous")
        + (r.prisPar ? " par " + r.prisPar : "") + (r.creeLe ? ", le " + dateTexte(isoLocal(new Date(r.creeLe))) : "") + "."),
      h("div", { class: "actions" }, h("button", { class: "btn btn-danger", type: "button", onclick: async () => {
        const ok = await dialogue("Supprimer ce rendez-vous ?", h("p", null, "Il disparaît de l'agenda. Le prospect garde son statut et ses notes."), [{ texte: "Annuler", valeur: false }, { texte: "Supprimer", valeur: true, classe: "btn-danger" }]);
        if (!ok) return;
        supprimerRdv(r); fermerSousVue(); toast("Rendez-vous supprimé.");
      } }, icone("poubelle"), "Supprimer"))
    ]);
  }, "rdv:" + r.id);
}

/* ---------- Prendre un rendez-vous ---------- */
// Les meilleurs créneaux des deux prochaines semaines : le moins de route en plus, le plus tôt, sans trou inutile.
function creneauxConseilles(cible, duree, commerciaux) {
  const res = [];
  const places = posDe(cible);
  const auj = aujourdhui(), maintenant = maintenantMinutes();
  for (let j = 0; j < 14; j++) {
    const date = ajouterJours(auj, j);
    if (!jourOuvre(date)) continue;
    for (const c of commerciaux) {
      const distance = c.canal === "distance";
      if (!distance && !places) continue;
      const debutJ = minutesDe(c.debut) || 510, finJ = minutesDe(c.fin) || 1110;
      const rdvs = rdvsDu(c.id, date);
      let meilleur = null;
      for (let s = Math.ceil((debutJ + 30) / 30) * 30; s + duree <= finJ; s += 30) {
        if (j === 0 && s < maintenant + 90) continue;
        if (rdvs.some((r) => { const a = minutesDe(r.heure); return s < a + r.duree + (distance ? 10 : 0) && a < s + duree + (distance ? 10 : 0); })) continue;
        if (distance) {
          // À distance : le premier créneau libre hors de la pause de midi, en regroupant les rendez-vous de la journée.
          const cout = j * 4 + (s >= 720 && s < 810 ? 25 : 0) + (rdvs.length ? 0 : 6) + (s - debutJ) / 600;
          if (!meilleur || cout < meilleur.cout) meilleur = { date, minutes: s, c, cout, detour: 0, prev: null, lieu: "", dist: null, distance: true };
          continue;
        }
        const prev = rdvs.filter((r) => minutesDe(r.heure) + r.duree <= s).pop() || null;
        const next = rdvs.find((r) => minutesDe(r.heure) >= s + duree) || null;
        const lieux = lieuxJournee(c, date);
        const a = posDe(prev) || posDe(lieux.depart), b = posDe(next) || posDe(lieux.retour), x = posDe(cible);
        const tA = a ? trajetEstime(a, x).duree : 25, tB = b ? trajetEstime(x, b).duree : 25, tAB = a && b ? trajetEstime(a, b).duree : 0;
        const libreDepuis = prev ? minutesDe(prev.heure) + prev.duree : debutJ;
        if (libreDepuis + tA + 5 > s) continue;
        if (next && s + duree + tB + 5 > minutesDe(next.heure)) continue;
        const detour = Math.max(0, tA + tB - tAB), attente = s - (libreDepuis + tA);
        const cout = detour + j * 4 + Math.min(attente, 180) / 8 + (s >= 720 && s < 810 ? 25 : 0) + (rdvs.length ? 0 : 10);
        if (!meilleur || cout < meilleur.cout) meilleur = { date, minutes: s, c, cout, detour, prev, lieu: lieux.depart ? lieux.depart.type : "", dist: a ? km(a[0], a[1], x[0], x[1]) : null };
      }
      if (meilleur) res.push(meilleur);
    }
  }
  return res.sort((a, b) => a.cout - b.cout).slice(0, 3);
}
function texteCreneau(x) {
  if (x.distance) return { titre: majuscule(jourTexte(x.date)) + ", " + heureTexte(x.minutes), sous: "avec " + x.c.nom + ", à distance (téléphone ou visio)" };
  const lien = x.prev ? "à " + fmt1.format(x.dist) + " km de son rendez-vous de " + heureTexte(minutesDe(x.prev.heure))
    : x.dist !== null ? "à " + fmt1.format(x.dist) + " km de " + (x.lieu === "domicile" ? "chez lui" : "son agence") : "";
  return { titre: majuscule(jourTexte(x.date)) + ", " + heureTexte(x.minutes), sous: "avec " + x.c.nom + (lien ? ", " + lien : "") + ", " + (x.detour < 2 ? "presque pas de route en plus" : Math.round(x.detour) + " min de route en plus") };
}
// La fenêtre de prise de rendez-vous. Avec un prospect (depuis un appel ou sa fiche) ou sans (on cherche l'entreprise ou l'adresse).
function ouvrirPriseRdv(p, ctx) {
  ctx = ctx || {};
  let cible = p ? { lat: p.lat, lon: p.lon, titre: nomAffiche(p), adresse: p.adresse, cp: p.cp, ville: p.ville, tel: p.tel, prospect: p } : null;
  const com = etat.equipe.commerciaux;
  const choixCom = h("select", { class: "saisie", "aria-label": "Commercial" },
    com.map((x) => h("option", { value: x.id, selected: x.id === (ctx.commercial || etat.agenda.commercial) ? "selected" : null }, x.nom)), h("option", { value: "+" }, "Nouveau commercial…"));
  const nouveau = h("input", { class: "saisie", placeholder: "Prénom du commercial", "aria-label": "Prénom du nouveau commercial", hidden: com.length ? true : null });
  if (!com.length) choixCom.hidden = true;
  choixCom.addEventListener("change", () => { nouveau.hidden = choixCom.value !== "+"; if (!nouveau.hidden) nouveau.focus(); });
  const date = h("input", { class: "saisie", type: "date", value: ctx.date || ajouterJours(aujourdhui(), 1), min: aujourdhui(), "aria-label": "Date" });
  const heure = h("input", { class: "saisie", type: "time", step: 300, value: ctx.heure || "10:00", "aria-label": "Heure" });
  const duree = h("select", { class: "saisie", "aria-label": "Durée" }, DUREES.map((d) => h("option", { value: d, selected: d === 60 ? "selected" : null }, dureeTexte(d))));
  const note = h("textarea", { class: "saisie", placeholder: "Objet du rendez-vous, interlocuteur, besoin", "aria-label": "Note" });
  note.value = ctx.note || "";
  // La passation au commercial : qui sera là, ce qui l'intéresse, à quoi faire attention. Les objections de l'appel suivent.
  const passInterlocuteur = h("input", { class: "saisie", value: p ? p.contact || p.dirigeant || "" : "", placeholder: "Nom et fonction", "aria-label": "Interlocuteur au rendez-vous" });
  const passBesoin = h("input", { class: "saisie", placeholder: "Ce qui l'intéresse, ce qui déclenche le rendez-vous", "aria-label": "Besoin exprimé" });
  const passAttention = h("input", { class: "saisie", placeholder: "Concurrent en place, horaires, documents à apporter", "aria-label": "Points d'attention" });
  const objectionsAppel = Array.isArray(ctx.objections) ? ctx.objections.slice() : [];
  const passation = h("details", { class: "bloc passation", open: ctx.campagne ? "" : null }, h("summary", { class: "titre-section", style: { cursor: "pointer", listStyle: "revert" } }, "Passation au commercial"),
    h("div", { style: { display: "grid", gap: "10px", marginTop: "8px" } },
      h("label", { class: "champ" }, h("span", null, "Interlocuteur au rendez-vous"), passInterlocuteur),
      h("label", { class: "champ" }, h("span", null, "Besoin exprimé"), passBesoin),
      h("label", { class: "champ" }, h("span", null, "Points d'attention"), passAttention),
      objectionsAppel.length ? h("p", { class: "aide" }, "Objections levées à l'appel : " + enListe(objectionsAppel) + ".") : null));
  const creneaux = h("div", { class: "creneaux" });
  let touche = false;
  [choixCom, date, heure].forEach((x) => x.addEventListener("change", () => { touche = true; $$("button", creneaux).forEach((b) => b.setAttribute("aria-pressed", "false")); }));
  const dessinerCreneaux = () => {
    vider(creneaux);
    if (!cible) return;
    if (!com.length) { creneaux.appendChild(h("p", { class: "aide" }, "Ajoutez un commercial pour voir les créneaux conseillés.")); return; }
    if (!posDe(cible) && !com.some((x) => x.canal === "distance")) { creneaux.appendChild(h("p", { class: "aide" }, "Cette entreprise n'est pas encore placée sur la carte : pas de créneau conseillé.")); return; }
    const l = creneauxConseilles(cible, Number(duree.value), p ? commerciauxPour(p) : com), voulu = ctx.creneau;
    if (voulu && !l.some((x) => x.date === voulu.date && x.minutes === voulu.minutes && x.c.id === voulu.c.id)) l.unshift(voulu);
    if (!l.length) { creneaux.appendChild(h("p", { class: "aide" }, "Aucun créneau libre dans les deux prochaines semaines.")); return; }
    creneaux.appendChild(h("span", { class: "titre-section", style: { padding: "0" } }, "Créneaux conseillés"));
    const poser = (x) => { choixCom.value = x.c.id; nouveau.hidden = true; date.value = x.date; heure.value = hhmm(x.minutes); };
    // Tant qu'on n'a rien changé à la main, la fenêtre s'ouvre sur le créneau voulu, ou sur le meilleur.
    const dEntree = voulu ? l.find((x) => x.date === voulu.date && x.minutes === voulu.minutes && x.c.id === voulu.c.id) : !ctx.date && !touche ? l[0] : null;
    l.slice(0, 3).forEach((x) => {
      const t = texteCreneau(x);
      creneaux.appendChild(h("button", { type: "button", "aria-pressed": String(x === dEntree), onclick: (ev) => {
        $$("button", creneaux).forEach((b) => b.setAttribute("aria-pressed", "false"));
        ev.currentTarget.setAttribute("aria-pressed", "true");
        touche = true; poser(x);
      } }, icone("eclair"), h("span", { style: { display: "grid" } }, h("b", { style: { fontWeight: 600 } }, t.titre), h("small", { style: { marginLeft: 0 } }, t.sous))));
    });
    if (dEntree) poser(dEntree);
  };
  duree.addEventListener("change", dessinerCreneaux);
  // Sans prospect : chercher une entreprise de la liste ou une adresse.
  let recherche = null;
  if (!p) {
    const champ = h("input", { class: "saisie", type: "search", placeholder: "Une entreprise de vos listes, ou une adresse", "aria-label": "Avec qui", autofocus: true });
    const resultats = h("div", { class: "groupe-liste", hidden: true });
    const choisi = h("p", { class: "aide", hidden: true });
    let demande = 0;
    champ.addEventListener("input", plusTard(async () => {
      const q = champ.value.trim(), n = ++demande;
      vider(resultats);
      if (q.length < 2) { resultats.hidden = true; return; }
      const mots = normaliser(q).split(" ");
      const locaux = etat.prospects.filter((x) => mots.every((m) => x.cherche.includes(m))).slice(0, 4);
      let lieux = [];
      if (q.length >= 4) { try { lieux = await chercherLieux(q, 3); } catch (e) { lieux = []; } }
      if (n !== demande) return;
      const prendre = (c, texte) => { cible = c; champ.value = c.titre; resultats.hidden = true; choisi.hidden = false; choisi.textContent = fr(texte); dessinerCreneaux(); };
      locaux.forEach((x) => resultats.appendChild(h("button", { class: "ligne", type: "button", onclick: () => prendre({ lat: x.lat, lon: x.lon, titre: nomAffiche(x), adresse: x.adresse, cp: x.cp, ville: x.ville, tel: x.tel, prospect: x }, "Prospect : " + [x.activite, x.ville].filter(Boolean).join(", ")) },
        icone("fiche"), h("span", null, nomAffiche(x)), h("span", { class: "fin" }, x.ville || ""))));
      lieux.forEach((l) => resultats.appendChild(h("button", { class: "ligne", type: "button", onclick: () => prendre({ lat: l.lat, lon: l.lon, titre: l.label, adresse: l.label, cp: l.cp, ville: l.ville, tel: "" }, "Adresse : " + l.label) },
        icone("position"), h("span", null, l.label))));
      resultats.hidden = !resultats.firstChild;
    }, 250));
    recherche = h("div", { class: "champ" }, h("span", null, "Avec qui"), champ, resultats, choisi);
  }
  dessinerCreneaux();
  const corps = h("div", { style: { display: "grid", gap: "14px" } },
    p ? h("p", { class: "aide" }, [p.activite, adresseDe(p)].filter(Boolean).join(", ")) : recherche,
    creneaux,
    h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Commercial"), choixCom, nouveau), h("label", { class: "champ" }, h("span", null, "Durée"), duree)),
    h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Date"), date), h("label", { class: "champ" }, h("span", null, "Heure"), heure)),
    h("label", { class: "champ" }, h("span", null, "Note"), note),
    p ? passation : null);
  return dialogue(p ? "Rendez-vous avec " + nomAffiche(p) : "Ajouter un rendez-vous", corps, [{ texte: "Annuler", valeur: false }, { texte: "Enregistrer le rendez-vous", valeur: true, classe: "btn-plein",
    verifier: () => {
      if (!cible) return "Choisissez l'entreprise ou l'adresse du rendez-vous.";
      if ((!com.length || choixCom.value === "+") && !nouveau.value.trim()) return "Indiquez le commercial qui ira au rendez-vous.";
      if (!date.value || !heure.value) return "Indiquez la date et l'heure.";
      return null;
    } }]).then((ok) => {
    if (!ok) return false;
    const c = !com.length || choixCom.value === "+" ? commercialParNom(nouveau.value, true) : commercialDe(choixCom.value);
    const r = ajouterRdv({ type: "rdv", date: date.value, heure: heure.value, duree: Number(duree.value), commercial: c.id, prospectId: cible.prospect ? cible.prospect.id : "",
      titre: cible.titre, adresse: cible.adresse || "", cp: cible.cp || "", ville: cible.ville || "", tel: cible.tel || "", lat: posDe(cible) ? cible.lat : null, lon: posDe(cible) ? cible.lon : null,
      note: note.value.trim(), source: ctx.campagne ? "phoning" : "manuel", campagne: ctx.campagne || "", prisPar: appelantActuel(ctx.par),
      passation: p ? { interlocuteur: passInterlocuteur.value.trim(), besoin: passBesoin.value.trim(), attention: passAttention.value.trim(), objections: objectionsAppel } : null });
    if (cible.prospect) noterAppel(cible.prospect, "rdv", { campagne: ctx.campagne || "", par: ctx.par || "", note: ctx.note !== undefined ? ctx.note : undefined, objections: objectionsAppel });
    enregistrerAgenda();
    toast("Rendez-vous le " + jourTexte(r.date) + " à " + heureTexte(minutesDe(r.heure)) + " avec " + c.nom + ".", null, { texte: "Copier pour le CRM", fn: () => copierPourCrm(r) });
    return true;
  });
}

/* ---------- L'équipe ---------- */
async function ouvrirEquipe() {
  const cloner = (l) => (l ? Object.assign({}, l) : null);
  const copie = etat.equipe.commerciaux.map((c) => Object.assign({}, c, { agence: cloner(c.agence), domicile: cloner(c.domicile), habituel: c.habituel || "agence" }));
  const saisies = [];   // les champs d'adresse, pour vérifier qu'une adresse tapée a bien été choisie dans la liste
  const liste = h("div", { style: { display: "grid", gap: "12px" } });
  const appelants = h("input", { class: "saisie", value: etat.equipe.appelants.join(", "), placeholder: "Prénoms, séparés par des virgules", "aria-label": "Appelants" });
  // Un champ d'adresse : on tape, l'IGN propose, on choisit. Vider le champ retire l'adresse.
  const champAdresse = (c, cle, titre, aide) => {
    const qui = c.nom ? " de " + c.nom : " de ce commercial";
    const champ = h("input", { class: "saisie", type: "search", value: c[cle] ? c[cle].label : "", placeholder: cle === "agence" ? "Adresse de l'agence" : c[cle] && c[cle].approche ? "Commune connue de l'équipe ; l'adresse exacte se saisit sur son appareil" : "Adresse du domicile",
      "aria-label": (cle === "agence" ? "Adresse de l'agence" : "Adresse du domicile") + qui });
    const sugg = h("div", { class: "groupe-liste", hidden: true });
    saisies.push({ c, cle, champ, titre });
    let demande = 0;
    champ.addEventListener("input", plusTard(async () => {
      const q = champ.value.trim(), n = ++demande;
      if (!q) c[cle] = null;
      vider(sugg);
      if (q.length < 3) { sugg.hidden = true; return; }
      let l = [];
      try { l = await chercherLieux(q, 4); } catch (e) { l = []; }
      if (n !== demande) return;
      l.forEach((x) => sugg.appendChild(h("button", { class: "ligne", type: "button", onclick: () => { c[cle] = { label: x.label, lat: x.lat, lon: x.lon, ville: x.ville || "" }; champ.value = x.label; sugg.hidden = true; } },
        icone("position"), h("span", null, x.label))));
      sugg.hidden = !sugg.firstChild;
    }, 250));
    return h("div", { class: "champ" }, h("span", null, titre), champ, sugg, aide ? h("p", { class: "aide" }, aide) : null);
  };
  const gerant = estGerant();
  const aMoi = (c) => partageActif() && (c.membre === monId() || (!c.membre && !!monNom() && normaliser(c.nom) === normaliser(monNom())));
  // Chacun règle sa fiche ; l'encadrement, celles des commerciaux qu'il gère (la direction BU, toutes).
  const geree = (c) => monNiveau() === "bu" || (c.membre ? gereMembre(membreDe(c.membre)) : gerant);
  const modifiable = (c) => aMoi(c) || geree(c);
  // Les IC de l'espace, gérés à son niveau, qui ne sont pas encore dans la liste des commerciaux.
  const icAbsents = () => (partageActif() ? partage.membres.filter((m) => (m.poste === "ic_terrain" || m.poste === "ic_vad") && (monNiveau() === "bu" || gereMembre(m))
    && !copie.some((c) => c.membre === m.id || (!c.membre && normaliser(c.nom) === normaliser(m.nom)))) : []);
  const nouveauCommercial = (o) => Object.assign({ id: nouvelId("v"), nom: "", agence: null, domicile: null, habituel: "agence", debut: "08:30", fin: "18:30", canal: "terrain" }, o);
  const dessiner = () => {
    vider(liste);
    saisies.length = 0;
    copie.forEach((c, i) => {
      if (!modifiable(c)) {
        liste.appendChild(h("div", { class: "ligne" }, h("span", { class: "avatar" }, initiale(c.nom)), h("span", null, c.nom),
          h("span", { class: "aide fin" }, c.canal === "distance" ? "à distance" : c.agence ? c.agence.label.split(",")[0] : "")));
        return;
      }
      const nom = h("input", { class: "saisie", value: c.nom, placeholder: "Prénom", "aria-label": "Prénom du commercial " + (i + 1), readonly: geree(c) ? null : true });
      nom.addEventListener("input", () => { c.nom = nom.value; });
      const debut = h("input", { class: "saisie", type: "time", step: 900, value: c.debut || "08:30", "aria-label": "Début de journée" });
      debut.addEventListener("change", () => { c.debut = debut.value || "08:30"; });
      const fin = h("input", { class: "saisie", type: "time", step: 900, value: c.fin || "18:30", "aria-label": "Fin de journée" });
      fin.addEventListener("change", () => { c.fin = fin.value || "18:30"; });
      const ics = h("input", { class: "saisie", type: "url", value: c.ics || "", placeholder: "https://outlook.office365.com/owa/calendar/…/calendar.ics", "aria-label": "Agenda Outlook publié" + (c.nom ? " de " + c.nom : "") });
      ics.addEventListener("input", () => { c.ics = ics.value.trim(); });
      const habituel = h("div", { class: "segments", role: "group", "aria-label": "Départ habituel" + (c.nom ? " de " + c.nom : "") });
      const dessinerHabituel = () => {
        vider(habituel);
        LIEUX.forEach(([k, t]) => habituel.appendChild(h("button", { type: "button", "aria-pressed": String(c.habituel === k), onclick: () => { c.habituel = k; dessinerHabituel(); } }, t)));
      };
      dessinerHabituel();
      // Sur place (IC terrain) ou à distance (IC VAD : téléphone ou visio, pas de route).
      const canal = h("div", { class: "segments", role: "group", "aria-label": "Rendez-vous" + (c.nom ? " de " + c.nom : "") });
      const dessinerCanal = () => {
        vider(canal);
        [["terrain", "Sur place"], ["distance", "À distance"]].forEach(([k, t]) => canal.appendChild(h("button", { type: "button", "aria-pressed": String((c.canal || "terrain") === k), onclick: () => { c.canal = k; dessinerCanal(); } }, t)));
      };
      dessinerCanal();
      liste.appendChild(h("div", { class: "campagne", style: { background: "var(--remplissage-2)" } },
        h("div", { style: { display: "flex", gap: "8px", alignItems: "center" } }, nom, geree(c) ? h("button", { class: "btn btn-rond btn-texte btn-danger", type: "button", "aria-label": "Retirer " + (c.nom || "ce commercial"),
          onclick: () => { copie.splice(i, 1); dessiner(); } }, icone("poubelle")) : null),
        h("div", { class: "champ" }, h("span", null, "Rendez-vous"), canal, h("p", { class: "aide" }, "À distance : par téléphone ou en visio, sans route à calculer.")),
        champAdresse(c, "agence", "Agence"),
        champAdresse(c, "domicile", "Domicile", "Pour les jours où il part de chez lui. L'adresse exacte reste sur cet appareil ; l'équipe n'en voit que la commune."),
        h("div", { class: "champ" }, h("span", null, "Départ habituel"), habituel, h("p", { class: "aide" }, "Chaque jour de l'agenda peut partir de l'autre lieu, et rentrer à l'un ou à l'autre.")),
        h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Début"), debut), h("label", { class: "champ" }, h("span", null, "Fin"), fin)),
        h("details", { class: "champ" }, h("summary", { style: { cursor: "pointer" } }, c.ics ? "Agenda Outlook publié : relié" : "Relier son agenda Outlook (facultatif)"),
          h("div", { style: { display: "grid", gap: "6px", marginTop: "6px" } }, ics,
            h("p", { class: "aide" }, "Les rendez-vous posés dans le CRM arrivent dans son Outlook : avec ce lien, Gonyali les lit tout seul. Dans Outlook sur le web : Paramètres, Calendrier, Calendriers partagés, Publier un calendrier, puis copiez le lien ICS. « Peut afficher les titres et les lieux » suffit. Si votre entreprise ne l'autorise pas, importez un fichier .ics exporté d'Outlook.")))));
    });
    const absents = gerant ? icAbsents() : [];
    if (gerant) liste.appendChild(h("div", { class: "actions", style: { justifyContent: "flex-start" } },
      h("button", { class: "btn", type: "button", onclick: () => { copie.push(nouveauCommercial()); dessiner(); const champs = $$("input[aria-label^='Prénom du commercial']", liste); if (champs.length) champs[champs.length - 1].focus(); } }, icone("plus"), "Ajouter un commercial"),
      absents.length ? h("button", { class: "btn", type: "button", onclick: () => { absents.forEach((m) => copie.push(nouveauCommercial({ nom: m.nom, membre: m.id, canal: m.poste === "ic_vad" ? "distance" : "terrain" }))); dessiner(); } },
        icone("groupe"), "Ajouter les IC de l'espace (" + absents.length + ")") : null));
    else if (partageActif() && !copie.some(aMoi) && (monPoste() === "ic_terrain" || monPoste() === "ic_vad"))
      liste.appendChild(h("button", { class: "btn", type: "button", onclick: () => { copie.push(nouveauCommercial({ nom: monNom(), membre: monId(), canal: monPoste() === "ic_vad" ? "distance" : "terrain" })); dessiner(); } }, icone("plus"), "M'ajouter comme commercial"));
  };
  dessiner();
  const ok = await dialogue("L'équipe", h("div", { style: { display: "grid", gap: "16px" } },
    h("p", { class: "aide" }, "Les commerciaux qui vont aux rendez-vous : leur agence, leur domicile s'ils partent parfois de chez eux, et leurs heures. Les appelants passent les campagnes de phoning."),
    h("div", { class: "champ" }, h("span", null, "Commerciaux"), liste),
    gerant ? h("label", { class: "champ" }, h("span", null, "Appelants"), appelants) : h("p", { class: "aide" }, "Votre fiche se règle ici ; le reste de l'équipe, c'est l'encadrement.")),
    [{ texte: "Annuler", valeur: false }, { texte: "Enregistrer", valeur: true, classe: "btn-plein", verifier: () => {
      if (copie.some((c) => !c.nom.trim())) return "Chaque commercial a besoin d'un prénom.";
      const enSuspens = saisies.find((s) => s.champ.value.trim() && (!s.c[s.cle] || s.c[s.cle].label !== s.champ.value.trim()));
      if (enSuspens) return "Choisissez l'adresse « " + enSuspens.titre.toLowerCase() + " » de " + (enSuspens.c.nom.trim() || "ce commercial") + " dans la liste proposée.";
      return null;
    } }]);
  if (!ok) return;
  const gardes = new Set(copie.map((c) => c.id));
  const retires = etat.equipe.commerciaux.filter((c) => !gardes.has(c.id));
  if (retires.length && etat.rdvs.some((r) => retires.some((c) => c.id === r.commercial))) {
    const suite = await dialogue("Des rendez-vous restent attribués", h("p", null, "Les rendez-vous de " + enListe(retires.map((c) => c.nom)) + " passent au premier commercial de la liste."), [{ texte: "Annuler", valeur: false }, { texte: "D'accord", valeur: true, classe: "btn-plein" }]);
    if (!suite) return;
    if (!copie.length) { toast("Gardez au moins un commercial pour ces rendez-vous.", "erreur"); return; }
    etat.rdvs.forEach((r) => { if (retires.some((c) => c.id === r.commercial)) r.commercial = copie[0].id; });
  }
  const avant = new Map(etat.equipe.commerciaux.map((c) => [c.id, JSON.stringify(commercialPartage(c))]));
  const appelantsAvant = etat.equipe.appelants.join("|");
  etat.equipe.commerciaux = copie.map((c) => Object.assign(c, { nom: c.nom.trim() }));
  etat.equipe.appelants = appelants.value.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  etat.equipe.commerciaux.forEach((c) => { if (avant.get(c.id) !== JSON.stringify(commercialPartage(c))) { c.maj = new Date().toISOString(); partageNoter("commercial", c.id); } });
  retires.forEach((c) => partageSupprimer("commercial", c.id));
  etat.rdvs.forEach((r) => { if (retires.some((c) => c.id === r.commercial)) partageNoter("rdv", r.id, ["commercial"]); });
  if (appelantsAvant !== etat.equipe.appelants.join("|")) partageNoter("equipe", "appelants");
  agendaUi.plans.clear(); agendaUi.dessine = "";
  enregistrerAgenda();
  recalculer("agenda");
  toast("Équipe enregistrée.");
  if (etat.equipe.commerciaux.some((c) => c.ics)) actualiserAgendasOutlook(true);
}

/* ---------- Les rendez-vous importés ---------- */
function importerRdvs(liste) {
  let ajoutes = 0, majs = 0;
  for (const x of liste) {
    const c = commercialParNom(x.commercialNom || "À attribuer", true);
    const cle = x.date + "|" + x.heure + "|" + c.id + "|" + normaliser(x.titre || x.adresse);
    const p = prospectDuRdv(x);
    const champs = { type: x.type, date: x.date, heure: x.heure, duree: x.duree, commercial: c.id, titre: x.titre || (p ? nomAffiche(p) : "") || x.adresse || "Rendez-vous",
      adresse: x.adresse || (p ? p.adresse : ""), cp: x.cp || (p ? p.cp : ""), ville: x.ville || (p ? p.ville : ""), tel: x.tel || (p ? p.tel : ""),
      lat: x.lat !== null ? x.lat : (p ? p.lat : null), lon: x.lon !== null ? x.lon : (p ? p.lon : null), note: x.note, statut: x.statut, source: "import", prospectId: p ? p.id : "" };
    const existant = etat.rdvs.find((r) => r.date + "|" + r.heure + "|" + r.commercial + "|" + normaliser(r.titre || r.adresse) === cle);
    if (existant) { Object.assign(existant, champs, { maj: new Date().toISOString() }); partageNoter("rdv", existant.id); majs++; }
    else { const r = Object.assign({ id: nouvelId("r"), creeLe: new Date().toISOString(), maj: new Date().toISOString(), prisPar: "" }, champs); etat.rdvs.push(r); partageNoter("rdv", r.id); ajoutes++; }
    if (p && x.statut !== "annule" && !["rdv", "client"].includes(etatDe(p).statut)) { etat.etats[p.id] = Object.assign({}, etatDe(p), { statut: "rdv", maj: new Date().toISOString() }); partageNoter("etat", p.id, ["statut", "maj"]); }
  }
  agendaUi.plans.clear(); agendaUi.dessine = "";
  enregistrerAgenda();
  enregistrerEtats();
  return { ajoutes, majs };
}
// Placer les rendez-vous importés sans position : géocodage IGN de leur adresse.
let placementRdv = false;
async function placerRdvs(annoncer) {
  const manquants = etat.rdvs.filter((r) => !posDe(r) && !r.geoEchec && r.type !== "occupe" && r.statut !== "annule" && (r.adresse || r.cp || r.ville));
  if (!manquants.length || placementRdv) return;
  placementRdv = true;
  let n = 0;
  aura.debut();
  try {
    for (const r of manquants) {
      let x = null;
      try { x = await geocoderProspect({ adresse: r.adresse, cp: r.cp, ville: r.ville, insee: "" }); } catch (e) { x = undefined; }
      if (x) { r.lat = x.lat; r.lon = x.lon; n++; partageNoter("rdv", r.id, ["lat", "lon"]); } else if (x === null) { r.geoEchec = true; partageNoter("rdv", r.id, ["geoEchec"]); }
    }
  } finally { aura.fin(); placementRdv = false; }
  agendaUi.plans.clear(); agendaUi.dessine = "";
  enregistrerAgenda();
  recalculer("agenda");
  if (annoncer || n) toast(pluriel(n, "rendez-vous placé", "rendez-vous placés") + " sur la carte.");
}
