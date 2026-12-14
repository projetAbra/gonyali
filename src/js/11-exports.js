/* Les fichiers Excel que Gonyali produit : la sélection, les secteurs (un onglet par secteur), une campagne
   (une liste par appelant), une journée de tournée, l'agenda. Chaque fichier porte la mention de l'outil et de son
   concepteur, et se réimporte tel quel : statuts, notes, rappels et secteurs pour les prospects, l'agenda pour les rendez-vous. */

const COLONNES_EXPORT = [
  { titre: "Priorité", largeur: 10 }, { titre: "Score", largeur: 8, type: "entier" }, { titre: "Statut", largeur: 16 }, { titre: "Rappel le", largeur: 11, type: "date" },
  { titre: "Note", largeur: 36 }, { titre: "Secteur", largeur: 16 },
  { titre: "Entreprise", largeur: 34 }, { titre: "Enseigne", largeur: 24 }, { titre: "Téléphone", largeur: 15 }, { titre: "Mail", largeur: 28, type: "lien" }, { titre: "Site web", largeur: 24, type: "lien" },
  { titre: "Activité", largeur: 40 }, { titre: "Code NAF", largeur: 9 }, { titre: "Créée le", largeur: 11, type: "date" }, { titre: "Effectif", largeur: 18 },
  { titre: "Dirigeant", largeur: 22 }, { titre: "Qualité", largeur: 18 }, { titre: "Adresse", largeur: 42 }, { titre: "Code postal", largeur: 11 }, { titre: "Ville", largeur: 22 },
  { titre: "Code commune", largeur: 12 }, { titre: "Département", largeur: 11 }, { titre: "Distance (km)", largeur: 12, type: "decimal" }, { titre: "Temps de route", largeur: 14 },
  { titre: "SIREN", largeur: 12 }, { titre: "SIRET", largeur: 17 }, { titre: "Signes repérés", largeur: 36 }, { titre: "Source des coordonnées", largeur: 24 },
  { titre: "Fiche de l'annuaire", largeur: 18, type: "lien" }, { titre: "Latitude", largeur: 11, type: "nombre" }, { titre: "Longitude", largeur: 11, type: "nombre" },
  { titre: "Position", largeur: 14 }, { titre: "Mis à jour le", largeur: 20 }];
const NIVEAU_TEXTE = { haute: "Haute", moyenne: "Moyenne", basse: "Basse" };
const POSITION_TEXTE = { fichier: "établissement", adresse: "adresse", commune: "commune", "": "non placée" };

function ligneExport(p) {
  const e = etatDe(p), d = distanceCentre(p);
  return [NIVEAU_TEXTE[p.niveau], p.score, e.statut ? statutDe(e.statut).nom : "", e.rappel || "", e.note || "", e.groupe || "",
    p.nom, p.enseigne, p.tel, p.mail ? { url: "mailto:" + p.mail, texte: p.mail } : "", p.site ? { url: p.site, texte: p.site.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "") } : "",
    p.activite, p.naf, p.creation, p.effectif, p.dirigeant, p.qualite, p.adresse, p.cp, p.ville, p.insee, p.dep, d !== null ? Math.round(d * 10) / 10 : null, p.tempsRoute || "",
    p.siren, p.siret, p.signes, p.source, p.siren ? { url: "https://annuaire-entreprises.data.gouv.fr/entreprise/" + p.siren, texte: "Voir la fiche" } : "",
    p.lat, p.lon, POSITION_TEXTE[p.geo || ""], e.maj || ""];
}
function feuilleInfos(lignes) {
  const maintenant = new Date();
  return { nom: "À propos", colonnes: [{ largeur: 26, type: "gras" }, { largeur: 100 }], entete: false,
    lignes: lignes.concat([["Extrait le", dateTexte(isoLocal(maintenant)) + " à " + heureTexte(maintenant.getHours() * 60 + maintenant.getMinutes())],
      ["Outil", NOM_OUTIL + ". " + SIGNATURE + "."],
      ["Réimporter", "Ce fichier se réimporte dans " + NOM_OUTIL + " : les statuts, notes, rappels et secteurs y reviennent, le plus récent l'emporte."],
      ["À savoir", "Les noms des dirigeants et les coordonnées d'un entrepreneur individuel sont des données personnelles : ce fichier sert à la prospection de votre équipe, il ne se diffuse pas. Une entreprise qui ne veut plus être appelée passe au statut « Ne plus appeler »."]]).map((l) => [fr(l[0]), fr(l[1])]) };
}
function descriptionSelection() {
  const f = etat.filtres, morceaux = [];
  if (etat.zone) morceaux.push(texteZone().replace(/\.$/, ""));
  if (f.age) morceaux.push("créées depuis moins de " + AGES.find((a) => a[0] === f.age)[1]);
  if (f.niveau) morceaux.push(f.niveau === "haute" ? "priorité haute" : "priorité moyenne et haute");
  if (f.coord) morceaux.push({ tel: "avec téléphone", contact: "avec un contact", sanstel: "sans téléphone" }[f.coord]);
  if (f.statuts.length) morceaux.push("statut : " + f.statuts.map((s) => statutDe(s).nom.toLowerCase()).join(", "));
  if (f.sections.length) morceaux.push(pluriel(f.sections.length, "secteur d'activité", "secteurs d'activité"));
  if (f.departements.length) morceaux.push("départements " + f.departements.join(", "));
  if (f.communes.length) morceaux.push(pluriel(f.communes.length, "commune"));
  if (f.tranches.length) morceaux.push("temps de route : " + f.tranches.join(", "));
  if (f.prioritaires) morceaux.push("communes prioritaires");
  if (f.groupe) morceaux.push("secteur " + f.groupe);
  if (f.campagne) { const c = campagneDe(f.campagne); if (c) morceaux.push("campagne " + c.nom); }
  if (f.texte) morceaux.push("recherche « " + f.texte + " »");
  return morceaux.length ? majuscule(morceaux.join(", ")) + "." : "Tous les prospects importés.";
}
function jourFichier() { return isoLocal(new Date()); }
function nomFeuille(t, pris) {
  let n = String(t).replace(/[:\\/?*\[\]]/g, " ").slice(0, 31).trim() || "Feuille";
  while (pris.has(n)) n = n.slice(0, 27) + " " + (pris.size + 1);
  pris.add(n);
  return n;
}
function livrer(nom, feuilles, message) {
  const classeur = classeurXlsx(feuilles);
  return remettreFichier(nomFichier(nom) + ".xlsx", new Blob([classeur], { type: TYPE_XLSX })).then((issue) => { if (issue !== "annule") toast(message); });
}

function exporterSelection(liste, titre) {
  const l = liste || etat.selection;
  if (!l.length) return;
  livrer("Gonyali " + (titre || "selection") + " " + jourFichier(), [{ nom: "Prospects", colonnes: COLONNES_EXPORT, lignes: l.map(ligneExport) },
    feuilleInfos([["Sélection", descriptionSelection()], ["Prospects", fmt.format(l.length) + " (" + fmt.format(l.filter((p) => p.tel).length) + " avec téléphone)"], ["Ordre", TRIS.find((t) => t[0] === etat.tri)[1]]])],
    pluriel(l.length, "prospect exporté", "prospects exportés") + " vers Excel.");
}
function exporterGroupes(groupes) {
  const pris = new Set();
  const feuilles = groupes.map((g) => ({ nom: nomFeuille(g.nom, pris), colonnes: COLONNES_EXPORT, lignes: trier(g.prospects.slice()).map((p) => { const l = ligneExport(p); if (!l[5]) l[5] = g.nom; return l; }) }));
  feuilles.push({ nom: nomFeuille("Synthèse", pris), colonnes: [{ titre: "Secteur", largeur: 22 }, { titre: "Prospects", largeur: 11, type: "entier" }, { titre: "Avec téléphone", largeur: 15, type: "entier" }, { titre: "Priorité haute", largeur: 14, type: "entier" }, { titre: "Villes principales", largeur: 60 }],
    lignes: groupes.map((g) => {
      const v = {};
      g.prospects.forEach((p) => { if (p.ville) v[p.ville] = (v[p.ville] || 0) + 1; });
      return [g.nom, g.prospects.length, g.prospects.filter((p) => p.tel).length, g.prospects.filter((p) => p.niveau === "haute").length, Object.keys(v).sort((a, b) => v[b] - v[a]).slice(0, 5).join(", ")];
    }) });
  feuilles.push(feuilleInfos([["Sélection", descriptionSelection()], ["Découpage", pluriel(groupes.length, "secteur") + (decoupe.facon === "secteur" ? ", par zone géographique" : ", même part de bons prospects")]]));
  livrer("Gonyali secteurs " + jourFichier(), feuilles, pluriel(groupes.length, "secteur exporté", "secteurs exportés") + ", un onglet chacun.");
}
// Une campagne : la file de chaque appelant dans l'ordre d'appel, et la synthèse.
function exporterCampagne(c) {
  const pris = new Set();
  const colonnes = [{ titre: "Ordre d'appel", largeur: 9, type: "entier" }, { titre: "Appelant", largeur: 14 }, { titre: "Essais", largeur: 8, type: "entier" }, { titre: "Dernier appel", largeur: 18 }].concat(COLONNES_EXPORT);
  const qui = c.facon === "partagee" || !c.appelants.length ? [""] : c.appelants;
  const feuilles = qui.map((a) => {
    const file = fileAppels(c, a), dans = new Set(file.map((p) => p.id));
    const reste = idsDe(c, a).map((id) => etat.parId.get(id)).filter((p) => p && !dans.has(p.id));
    const lignes = file.concat(reste).map((p, i) => {
      const ap = appelsDans(etatDe(p), c), der = ap[ap.length - 1];
      return [dans.has(p.id) ? i + 1 : null, a || c.attribution[p.id] || "", ap.length, der ? new Date(der.le).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : ""].concat(ligneExport(p));
    });
    return { nom: nomFeuille(a || "Liste", pris), colonnes, lignes };
  });
  const s = statsCampagne(c);
  feuilles.push({ nom: nomFeuille("Synthèse", pris), colonnes: [{ titre: "Appelant", largeur: 18 }, { titre: "Prospects", largeur: 11, type: "entier" }, { titre: "Appelés", largeur: 10, type: "entier" }, { titre: "Joints", largeur: 10, type: "entier" },
    { titre: "RDV", largeur: 8, type: "entier" }, { titre: "Dans la file", largeur: 12, type: "entier" }, { titre: "Essais", largeur: 9, type: "entier" }],
    lignes: (c.appelants.length ? c.appelants : [""]).map((a) => { const x = statsCampagne(c, a); return [a || "Tous", x.total, x.appeles, x.joints, x.rdv, x.file, x.tentatives]; })
      .concat(c.appelants.length > 1 ? [["Total", s.total, s.appeles, s.joints, s.rdv, s.file, s.tentatives]] : []) });
  feuilles.push(feuilleInfos([["Campagne", c.nom + ", lancée le " + dateTexte(c.creeLe.slice(0, 10))], ["Objectif", c.objectif ? pluriel(c.objectif, "rendez-vous", "rendez-vous") : "aucun"],
    ["Bilan", fmt.format(s.appeles) + " appelés sur " + fmt.format(s.total) + ", " + fmt.format(s.joints) + " joints, " + pluriel(s.rdv, "rendez-vous", "rendez-vous")]]));
  livrer("Gonyali campagne " + c.nom + " " + jourFichier(), feuilles, "Campagne exportée : une liste par appelant, dans l'ordre d'appel.");
}
function lienItineraire(a, b) {
  return { url: "https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=" + a.lat.toFixed(6) + "," + a.lon.toFixed(6) + "&destination=" + b.lat.toFixed(6) + "," + b.lon.toFixed(6), texte: "Y aller" };
}
// Une journée : l'ordre de passage, les heures, les trajets.
function exporterJournee(plan, hor) {
  const colonnes = [{ titre: "Ordre", largeur: 7 }, { titre: "Heure", largeur: 9 }, { titre: "Type", largeur: 12 }, { titre: "Entreprise ou lieu", largeur: 34 }, { titre: "Adresse", largeur: 44 },
    { titre: "Téléphone", largeur: 15 }, { titre: "Durée", largeur: 9 }, { titre: "Note", largeur: 40 }, { titre: "Trajet depuis l'étape précédente", largeur: 24 }, { titre: "Itinéraire", largeur: 12, type: "lien" }];
  let n = 0;
  const lignes = plan.points.map((x, k) => {
    const leg = k > 0 ? plan.legs[k - 1] : null, hx = hor.points[k] || {}, prec = k > 0 ? plan.points[k - 1] : null;
    const trajet = leg ? dureeTexte(leg.duree) + ", " + fmt1.format(leg.distance) + " km" + (leg.estime ? " (estimé)" : "") : "";
    const lieu = x.lieu === "domicile" ? " (domicile)" : x.lieu === "agence" ? " (agence)" : "";
    if (x.type === "depart") return ["D", hx.partir !== null && hx.partir !== undefined ? heureTexte(hx.partir) : "", "Départ" + lieu, x.label || "", x.label || "", "", "", "", "", ""];
    if (x.type === "retour") return ["A", hx.arrivee !== undefined ? heureTexte(hx.arrivee) : "", "Retour" + lieu, x.label || "", x.label || "", "", "", "", trajet, prec ? lienItineraire(prec, x) : ""];
    const r = x.rdv;
    return [String(++n), heureTexte(minutesDe(r.heure)), r.type === "visite" ? "Visite" : "Rendez-vous", r.titre, r.adresse || [r.cp, r.ville].filter(Boolean).join(" "), r.tel, dureeTexte(r.duree), r.note || "", trajet, prec ? lienItineraire(prec, x) : ""];
  }).concat(plan.sansPosition.map((r) => ["", heureTexte(minutesDe(r.heure)), "Rendez-vous", r.titre, r.adresse || [r.cp, r.ville].filter(Boolean).join(" "), r.tel, dureeTexte(r.duree), r.note || "", "Pas placé sur la carte", ""]));
  const infos = [["Journée", majuscule(jourTexte(plan.date)) + ", " + plan.c.nom]];
  if (plan.points.length > 1) infos.push(["Bilan", fmt.format(Math.round(hor.km)) + " km, " + dureeTexte(hor.route) + " de route" + (hor.retour !== null ? ", retour vers " + heureTexte(hor.retour) : "")]);
  infos.push(["Temps de route", plan.estime ? "Estimés à vol d'oiseau (1,3 fois la distance, 55 km/h)" : "Calcul d'itinéraire de l'IGN (BD TOPO), sans le trafic du moment"]);
  livrer("Gonyali journee " + plan.c.nom + " " + plan.date, [{ nom: "Journée", colonnes, lignes }, feuilleInfos(infos)], "Journée exportée vers Excel.");
}
// L'agenda : tous les rendez-vous à venir, dans un fichier qui se réimporte.
function exporterAgenda() {
  const auj = aujourdhui();
  const l = etat.rdvs.filter((r) => r.date >= auj).sort(triRdv);
  if (!l.length) { toast("Aucun rendez-vous à venir à exporter."); return; }
  const colonnes = [{ titre: "Date", largeur: 11, type: "date" }, { titre: "Heure", largeur: 8 }, { titre: "Durée (min)", largeur: 11, type: "entier" }, { titre: "Commercial", largeur: 16 }, { titre: "Type", largeur: 12 },
    { titre: "État", largeur: 10 }, { titre: "Entreprise", largeur: 34 }, { titre: "Adresse", largeur: 44 }, { titre: "Code postal", largeur: 11 }, { titre: "Ville", largeur: 22 }, { titre: "Téléphone", largeur: 15 },
    { titre: "Note", largeur: 40 }, { titre: "SIRET", largeur: 17 }, { titre: "Latitude", largeur: 11, type: "nombre" }, { titre: "Longitude", largeur: 11, type: "nombre" }];
  const lignes = l.map((r) => {
    const c = commercialDe(r.commercial), p = r.prospectId ? etat.parId.get(r.prospectId) : null;
    return [r.date, r.heure, r.duree, c ? c.nom : "", r.type === "visite" ? "Visite" : "Rendez-vous", { prevu: "Prévu", fait: "Fait", annule: "Annulé" }[r.statut] || "", r.titre, r.adresse, r.cp, r.ville, r.tel, r.note || "",
      p && p.siret ? p.siret : "", posDe(r) ? r.lat : null, posDe(r) ? r.lon : null];
  });
  livrer("Gonyali agenda " + jourFichier(), [{ nom: "Agenda", colonnes, lignes }, feuilleInfos([["Agenda", pluriel(l.length, "rendez-vous à venir", "rendez-vous à venir") + ", " + pluriel(etat.equipe.commerciaux.length, "commercial", "commerciaux")]])],
    pluriel(l.length, "rendez-vous exporté", "rendez-vous exportés") + " vers Excel.");
}
