/* L'espace Pilotage : ce que l'équipe a produit sur la période (appels, joints, rendez-vous pris, faits, ventes),
   le classement des appelants, les résultats des commerciaux, l'avancée des campagnes, les meilleures heures,
   et l'export de tout cela vers Excel pour le point d'équipe. */

const pilotageUi = { periode: "7" };
const PERIODES = [["jour", "Aujourd'hui"], ["7", "7 jours"], ["30", "30 jours"], ["tout", "Tout"]];
function debutPeriode(k) {
  if (k === "tout") return { iso: "", jour: "" };
  const jour = ajouterJours(aujourdhui(), k === "jour" ? 0 : -(Number(k) - 1));
  return { iso: dateLocale(jour).toISOString(), jour };
}
// Ce que chacun voit : l'encadrement, toute l'équipe ; les IC et les téléprospecteurs, leurs propres chiffres
// (leurs appels, les rendez-vous qu'ils ont pris, et ceux qu'ils ont reçus s'ils vont en rendez-vous).
// L'encadrement voit son périmètre (toute la BU, une région, une équipe).
function perimetrePilotage() {
  if (estGerant()) {
    const q = perimetreActuel();
    if (q.tout) return null;
    return { equipe: true, nomPerimetre: q.nom, commerciaux: new Set(etat.equipe.commerciaux.filter((c) => commercialDuPerimetre(c, q)).map((c) => c.id)),
      appel: (a) => appelDuPerimetre(a, q), rdv: (r) => rdvDuPerimetre(r, q) };
  }
  const uid = monId(), nom = normaliser(monNom());
  const commerciaux = new Set(etat.equipe.commerciaux.filter((c) => c.membre === uid || (!c.membre && nom && normaliser(c.nom) === nom)).map((c) => c.id));
  return { uid, nom, commerciaux,
    appel: (a) => (a.uid ? a.uid === uid : !!nom && normaliser(a.par || "") === nom),
    rdv: (r) => commerciaux.has(r.commercial) || (!!nom && normaliser(r.prisPar || "") === nom) };
}
function chiffresPilotage(k) {
  const d = debutPeriode(k), auj = aujourdhui(), q = perimetrePilotage();
  const dans = (iso) => !d.iso || (iso || "") >= d.iso;
  const appels = tousLesAppels((a) => !a.importe && dans(a.le) && (!q || q.appel(a)));
  const rdvs = etat.rdvs.filter((r) => r.type === "rdv" && r.source !== "outlook" && (!q || q.rdv(r)));
  // Les rendez-vous que l'équipe a posés : au phoning ou à la main (pas ceux importés d'un fichier ou d'Outlook).
  const pris = rdvs.filter((r) => (r.source === "phoning" || r.source === "manuel" || (r.source === "exemple" && r.campagne)) && dans(r.creeLe));
  const faits = etat.rdvs.filter((r) => r.type === "rdv" && r.statut === "fait" && (!d.jour || r.date >= d.jour) && r.date <= auj && (!q || q.rdv(r)));
  const ventes = etat.rdvs.filter((r) => r.resultat === "vendu" && dans(r.resultatLe || (r.date + "T12:00:00")) && (!q || q.rdv(r)));
  const joints = appels.filter((a) => JOINTS.includes(a.issue)).length;
  // Les appelants : appels, joints, rendez-vous pris.
  const parAppelant = new Map();
  appels.forEach((a) => {
    const n = a.par || "Sans nom", x = parAppelant.get(n) || { nom: n, appels: 0, joints: 0, rdv: 0 };
    x.appels++; if (JOINTS.includes(a.issue)) x.joints++; if (a.issue === "rdv") x.rdv++;
    parAppelant.set(n, x);
  });
  const appelants = Array.from(parAppelant.values()).sort((a, b) => b.rdv - a.rdv || b.joints - a.joints || b.appels - a.appels);
  // Les commerciaux : à venir, faits, ventes, chiffre.
  const commerciaux = etat.equipe.commerciaux.filter((c) => !q || q.commerciaux.has(c.id)).map((c) => {
    const f = faits.filter((r) => r.commercial === c.id), v = ventes.filter((r) => r.commercial === c.id);
    return { c, avenir: rdvs.filter((r) => r.commercial === c.id && r.statut === "prevu" && r.date >= auj).length, pris: pris.filter((r) => r.commercial === c.id).length,
      faits: f.length, ventes: v.length, ca: v.reduce((s, r) => s + (Number(r.montant) || 0), 0), devis: etat.rdvs.filter((r) => r.commercial === c.id && r.resultat === "devis").length };
  }).filter((x) => x.avenir || x.pris || x.faits || x.ventes);
  return { d, appels, joints, pris, faits, ventes, ca: ventes.reduce((s, r) => s + (Number(r.montant) || 0), 0), appelants, commerciaux, perso: !!q && !q.equipe, nomPerimetre: q && q.nomPerimetre };
}
const fmtEuros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
function rendrePilotage() {
  const v = $("#v-pilotage");
  if (!v || v.hidden) return;
  vider(v);
  const x = chiffresPilotage(pilotageUi.periode);
  ajouter(v, h("div", { class: "entete-vue" }, h("h2", null, "Pilotage"),
    h("p", { class: "aide" }, x.perso ? "Vos chiffres dans l'espace « " + partage.espace.nom + " », à jour en direct : vos appels, les rendez-vous que vous avez pris ou reçus."
      : x.nomPerimetre ? "L'activité de « " + x.nomPerimetre + " », à jour en direct."
        : partage.espace ? "Toute l'activité de l'espace « " + partage.espace.nom + " », à jour en direct." : "L'activité enregistrée sur cet appareil. Avec l'espace d'équipe, celle de toute l'équipe.")));
  const choixPerimetre = selecteurPerimetre();
  if (choixPerimetre) v.appendChild(choixPerimetre);
  v.appendChild(h("div", { class: "segments", role: "group", "aria-label": "Période" }, PERIODES.map(([k, t]) =>
    h("button", { type: "button", "aria-pressed": String(pilotageUi.periode === k), onclick: () => { pilotageUi.periode = k; rendrePilotage(); } }, t))));
  const taux = (a, b) => (b ? fmtPct.format(a / b) : "0 %");
  const tuile = (n, titre, sous, coul) => h("div", { class: "tuile" }, h("b", null, n), h("span", null, h("i", { style: { background: "var(" + coul + ")" } }), titre), sous ? h("small", null, sous) : null);
  v.appendChild(h("div", { class: "tuiles" },
    tuile(fmt.format(x.appels.length), "appels", "", "--bleu"),
    tuile(fmt.format(x.joints), "joints", taux(x.joints, x.appels.length) + " des appels", "--cyan"),
    tuile(fmt.format(x.pris.length), "rendez-vous pris", x.appels.length ? fmt1.format(100 * x.appels.filter((a) => a.issue === "rdv").length / x.appels.length) + " pour 100 appels" : "", "--vert"),
    tuile(fmt.format(x.faits.length), "rendez-vous faits", "", "--indigo"),
    tuile(fmt.format(x.ventes.length), x.ventes.length > 1 ? "ventes" : "vente", x.ca ? fmtEuros.format(x.ca) : x.faits.length ? taux(x.ventes.length, x.faits.length) + " des rendez-vous faits" : "", "--orange")));
  // L'entonnoir.
  const etapes = [["Appels", x.appels.length, "--bleu"], ["Joints", x.joints, "--cyan"], ["Rendez-vous pris", x.pris.length, "--vert"], ["Rendez-vous faits", x.faits.length, "--indigo"], ["Ventes", x.ventes.length, "--orange"]];
  const max = Math.max(1, ...etapes.map((e) => e[1]));
  v.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Du premier appel à la vente"),
    h("div", { class: "entonnoir" }, etapes.map(([t, n, coul]) => h("div", { class: "etape-entonnoir" }, h("span", null, t),
      h("span", { class: "barre" }, h("i", { style: { transform: "scaleX(" + Math.max(.01, n / max) + ")", background: "var(" + coul + ")" } })), h("b", null, fmt.format(n)))))));
  // Le classement des appelants.
  if (x.appelants.length) v.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Appelants"),
    h("table", { class: "tableau" }, h("thead", null, h("tr", null, h("th", { scope: "col" }, "Rang"), h("th", { scope: "col" }, "Appelant"), h("th", { scope: "col" }, "Appels"), h("th", { scope: "col" }, "Joints"), h("th", { scope: "col" }, "RDV"), h("th", { scope: "col" }, "Pour 100 appels"))),
      h("tbody", null, x.appelants.map((a, i) => h("tr", null, h("td", null, String(i + 1)), h("th", { scope: "row" }, a.nom), h("td", null, fmt.format(a.appels)), h("td", null, fmt.format(a.joints) + " (" + taux(a.joints, a.appels) + ")"),
        h("td", null, fmt.format(a.rdv)), h("td", null, a.appels ? fmt1.format(100 * a.rdv / a.appels) : "0")))))));
  // Les commerciaux.
  if (x.commerciaux.length) v.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Commerciaux"),
    h("table", { class: "tableau" }, h("thead", null, h("tr", null, h("th", { scope: "col" }, "Commercial"), h("th", { scope: "col" }, "RDV reçus"), h("th", { scope: "col" }, "À venir"), h("th", { scope: "col" }, "Faits"), h("th", { scope: "col" }, "Ventes"), h("th", { scope: "col" }, "Chiffre"))),
      h("tbody", null, x.commerciaux.map((c) => h("tr", null, h("th", { scope: "row" }, c.c.nom), h("td", null, fmt.format(c.pris)), h("td", null, fmt.format(c.avenir)), h("td", null, fmt.format(c.faits)),
        h("td", null, fmt.format(c.ventes) + (c.faits ? " (" + taux(c.ventes, c.faits) + ")" : "")), h("td", null, c.ca ? fmtEuros.format(c.ca) : "")))))));
  // La qualité des rendez-vous selon les commerciaux, et ce que les objections laissent en rendez-vous.
  const qualite = blocQualiteRdv(x.pris);
  if (qualite) v.appendChild(qualite);
  const objections = blocStatsObjections(x.appels, "Objections entendues");
  if (objections) v.appendChild(objections);
  // Les campagnes en cours.
  const actives = etat.campagnes.filter((c) => !c.archivee);
  if (actives.length) v.appendChild(h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Campagnes en cours"), h("div", { class: "groupe-liste" }, actives.map((c) => {
    const s = statsCampagne(c);
    return h("button", { class: "ligne", type: "button", onclick: () => { montrerOnglet("phoning"); ouvrirCampagne(c); } },
      h("span", { style: { display: "grid", minWidth: "0" } }, h("b", { style: { fontWeight: 600 } }, c.nom),
        h("span", { class: "aide" }, fmt.format(s.appeles) + " appelés sur " + fmt.format(s.total) + ", " + pluriel(s.rdv, "RDV", "RDV") + (c.objectif ? " sur " + fmt.format(c.objectif) + " visés" : "") + ", " + fmt.format(s.file) + " dans la file")),
      h("span", { class: "fin" }, icone("chevron")));
  }))));
  v.appendChild(blocHeures(x.appels, "Les meilleures heures pour joindre"));
  v.appendChild(h("div", { class: "actions" }, h("button", { class: "btn", type: "button", disabled: !x.appels.length && !x.pris.length || null, onclick: () => exporterPilotage(x) }, icone("exporter"), "Exporter le pilotage"),
    partage.espace ? h("button", { class: "btn", type: "button", onclick: ouvrirActivite }, icone("horloge"), "Activité de l'équipe") : null));
}
function exporterPilotage(x) {
  const nomPeriode = PERIODES.find((p) => p[0] === pilotageUi.periode)[1];
  const feuilles = [
    { nom: "Synthèse", colonnes: [{ titre: "Indicateur", largeur: 26 }, { titre: "Valeur", largeur: 14, type: "nombre" }],
      lignes: [["Appels", x.appels.length], ["Joints", x.joints], ["Rendez-vous pris", x.pris.length], ["Rendez-vous faits", x.faits.length], ["Ventes", x.ventes.length], ["Chiffre des ventes (euros)", x.ca]] },
    { nom: "Appelants", colonnes: [{ titre: "Rang", largeur: 7, type: "entier" }, { titre: "Appelant", largeur: 20 }, { titre: "Appels", largeur: 9, type: "entier" }, { titre: "Joints", largeur: 9, type: "entier" }, { titre: "RDV", largeur: 8, type: "entier" }, { titre: "RDV pour 100 appels", largeur: 18, type: "decimal" }],
      lignes: x.appelants.map((a, i) => [i + 1, a.nom, a.appels, a.joints, a.rdv, a.appels ? Math.round(1000 * a.rdv / a.appels) / 10 : 0]) },
    { nom: "Commerciaux", colonnes: [{ titre: "Commercial", largeur: 20 }, { titre: "RDV reçus", largeur: 11, type: "entier" }, { titre: "À venir", largeur: 9, type: "entier" }, { titre: "Faits", largeur: 8, type: "entier" }, { titre: "Ventes", largeur: 8, type: "entier" }, { titre: "Chiffre (euros)", largeur: 14, type: "nombre" }],
      lignes: x.commerciaux.map((c) => [c.c.nom, c.pris, c.avenir, c.faits, c.ventes, c.ca]) },
    { nom: "Objections", colonnes: [{ titre: "Objection", largeur: 26 }, { titre: "Entendue", largeur: 11, type: "entier" }, { titre: "RDV malgré tout", largeur: 16, type: "entier" }, { titre: "Taux de RDV (%)", largeur: 15, type: "decimal" }],
      lignes: statsObjections(x.appels).map((o) => [o.texte, o.n, o.rdv, Math.round(1000 * o.rdv / o.n) / 10]) },
    { nom: "Qualité RDV", colonnes: [{ titre: "Appelant", largeur: 20 }, { titre: "RDV notés", largeur: 11, type: "entier" }, { titre: "Bien qualifiés", largeur: 14, type: "entier" }, { titre: "À moitié", largeur: 10, type: "entier" }, { titre: "Pas qualifiés", largeur: 13, type: "entier" }],
      lignes: qualiteParAppelant(x.pris).map((q) => [q.nom, q.notes, q.bon, q.moyen, q.mauvais]) },
    { nom: "Appels", colonnes: [{ titre: "Le", largeur: 18 }, { titre: "Appelant", largeur: 16 }, { titre: "Issue", largeur: 16 }, { titre: "Entreprise", largeur: 34 }, { titre: "Ville", largeur: 20 }, { titre: "Campagne", largeur: 30 }],
      lignes: tousLesAppelsAvecProspect(x.appels).map(([a, p]) => [new Date(a.le).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }), a.par || "", statutDe(a.issue).nom, p ? nomAffiche(p) : "", p ? p.ville : "", (campagneDe(a.campagne) || {}).nom || ""]) },
    { nom: "Rendez-vous", colonnes: [{ titre: "Date", largeur: 11, type: "date" }, { titre: "Heure", largeur: 8 }, { titre: "Commercial", largeur: 16 }, { titre: "Entreprise", largeur: 34 }, { titre: "Pris par", largeur: 14 }, { titre: "État", largeur: 10 }, { titre: "Résultat", largeur: 14 }, { titre: "Montant (euros)", largeur: 14, type: "nombre" }, { titre: "Saisi dans le CRM", largeur: 16 }],
      lignes: x.pris.concat(x.faits.filter((r) => !x.pris.includes(r))).sort(triRdv).map((r) => [r.date, r.heure, (commercialDe(r.commercial) || {}).nom || "", r.titre, r.prisPar || "", { prevu: "Prévu", fait: "Fait", annule: "Annulé" }[r.statut] || "",
        (RESULTATS.find((y) => y[0] === r.resultat) || ["", ""])[1], r.montant === null || r.montant === undefined || r.montant === "" ? null : Number(r.montant), r.crm ? "Oui" : "Non"]) },
    feuilleInfos([["Période", nomPeriode + (x.d.jour ? ", depuis le " + dateTexte(x.d.jour) : "")], ["Espace", partage.espace ? partage.espace.nom : "Cet appareil"]])
  ];
  livrer("Gonyali pilotage " + jourFichier(), feuilles, "Pilotage exporté vers Excel.");
}
function tousLesAppelsAvecProspect(appels) {
  const ids = new Set(appels.map((a) => a.id || a.le + a.par));
  const l = [];
  for (const id in etat.etats) for (const a of etat.etats[id].appels || []) if (ids.has(a.id || a.le + a.par)) l.push([a, etat.parId.get(id)]);
  return l.sort((x, y) => String(y[0].le).localeCompare(String(x[0].le)));
}
