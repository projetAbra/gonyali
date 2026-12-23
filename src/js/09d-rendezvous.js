/* Les rendez-vous en grand : la semaine avec ses heures, la liste par état, et les affaires qui en sortent, de la visite à la
   signature. Un seul état par rendez-vous, déduit de ce qui est noté : personne n'a de statut à tenir à jour en plus. */

/* ---------- L'état d'un rendez-vous ---------- */
const ETATS_RDV = [["avenir", "À venir", "--bleu"], ["confirmer", "À confirmer", "--orange"], ["noter", "À noter", "--rouge"], ["devis", "Devis envoyé", "--indigo"], ["relancer", "À relancer", "--violet"], ["vendu", "Vendu", "--vert"], ["sanssuite", "Sans suite", "--gris"], ["annule", "Annulé ou absent", "--gris"]];
const nomEtatRdv = (k) => (ETATS_RDV.find((x) => x[0] === k) || ["", ""])[1];
const couleurEtatRdv = (k) => "var(" + (ETATS_RDV.find((x) => x[0] === k) || ["", "", "--gris"])[2] + ")";
function etatRdv(r) {
  if (r.statut === "annule") return "annule";
  if (r.resultat) return r.resultat;
  const auj = aujourdhui();
  if (r.statut === "fait" || r.date < auj || (r.date === auj && minutesDe(r.heure) + r.duree < maintenantMinutes())) return "noter";
  return r.date === prochainJourOuvre() && !r.confirme && r.source !== "outlook" ? "confirmer" : "avenir";
}
function pastilleRdv(r) { const k = etatRdv(r); return h("span", { class: "pastille-rdv", style: "--c: " + couleurEtatRdv(k) }, r.statut === "annule" && r.absence ? "Client absent" : r.statut === "annule" ? "Annulé" : nomEtatRdv(k)); }
const montantDe = (r) => (r.montant === null || r.montant === undefined || r.montant === "" ? null : Number(r.montant) || 0);
function rdvsDuPerimetreAgenda(liste) { const ids = new Set(liste.map((c) => c.id)); return etat.rdvs.filter((r) => r.type === "rdv" && ids.has(r.commercial)); }

/* ---------- La barre commune : la vue, le commercial, ajouter ---------- */
// Sans choix encore fait, l'encadrement voit toute son équipe, et un commercial son propre agenda.
// Le jour où le résultat a été noté, à l'heure d'ici (l'horodatage est en temps universel).
const jourDuResultat = (r) => (r.resultatLe ? isoLocal(new Date(r.resultatLe)) : r.date);
const agendaDeTous = () => (typeof etat.agenda.tous === "boolean" ? etat.agenda.tous : estGerant());
function barreAgenda(v, liste, c) {
  const vue = etat.agenda.vue || "jour", tous = agendaDeTous();
  const choix = h("select", { class: "saisie select-perimetre", "data-k": "commercial", "aria-label": "Commercial", onchange: (e) => { etat.agenda.tous = !e.target.value; if (e.target.value) etat.agenda.commercial = e.target.value; enregistrerReglages(); rendreAgenda(true); } },
    h("option", { value: "", selected: tous || null }, "Tous les commerciaux"), liste.map((x) => h("option", { value: x.id, selected: (!tous && x.id === c.id) || null }, x.nom)));
  v.appendChild(h("div", { class: "barre-agenda" },
    h("div", { class: "segments vue-agenda", role: "group", "aria-label": "Vue de l'agenda" }, VUES_AGENDA.map(([k, t]) => h("button", { type: "button", "data-k": "vue:" + k, "aria-pressed": String(vue === k), onclick: () => montrerVueAgenda(k) }, t))),
    liste.length > 1 ? choix : null,
    h("button", { class: "btn btn-plein", type: "button", onclick: () => ouvrirPriseRdv(null, { commercial: c.id }) }, icone("plus"), "Rendez-vous")));
}
const commerciauxChoisis = (liste, c) => (agendaDeTous() ? liste : [c]);

/* ---------- La semaine, heure par heure ---------- */
const HAUTEUR_HEURE = 58;
function calendrierSemaine(v, c, date, liste) {
  const lundi = lundiDe(date), ids = new Set(commerciauxChoisis(liste, c).map((x) => x.id)), auj = aujourdhui();
  const deLaSemaine = etat.rdvs.filter((r) => ids.has(r.commercial) && r.statut !== "annule" && r.date >= lundi && r.date <= ajouterJours(lundi, 6));
  const jours = [0, 1, 2, 3, 4, 5, 6].map((k) => ajouterJours(lundi, k)).filter((d, k) => k < 5 || deLaSemaine.some((r) => r.date === d));
  const heures = deLaSemaine.filter((r) => r.duree < 1440), de = Math.min(8, ...heures.map((r) => Math.floor(minutesDe(r.heure) / 60))), a = Math.max(19, ...heures.map((r) => Math.ceil((minutesDe(r.heure) + r.duree) / 60)));
  const aller = (d) => { etat.agenda.date = d; enregistrerReglages(); rendreAgenda(true); };
  const fin = jours[jours.length - 1], pris = deLaSemaine.filter((r) => r.type === "rdv");
  v.appendChild(h("div", { class: "semaine-tete" }, h("div", { class: "actions" }, h("button", { class: "btn btn-rond", type: "button", "aria-label": "Semaine précédente", onclick: () => aller(ajouterJours(lundi, -7)) }, icone("fleche")),
    h("button", { class: "btn btn-rond", type: "button", "aria-label": "Semaine suivante", onclick: () => aller(ajouterJours(lundi, 7)) }, icone("chevron")),
    lundi !== lundiDe(auj) ? h("button", { class: "btn btn-petit", type: "button", onclick: () => aller(auj) }, "Cette semaine") : null),
    h("h3", null, "Du " + dateLocale(lundi).getDate() + (lundi.slice(5, 7) === fin.slice(5, 7) ? "" : " " + nomMois(lundi.slice(0, 7))) + " au " + dateLocale(fin).getDate() + " " + nomMois(fin.slice(0, 7))),
    h("span", { class: "aide" }, pris.length ? pluriel(pris.length, "rendez-vous", "rendez-vous") : "Aucun rendez-vous cette semaine")));
  const col = jours.map((d) => {
    const l = heures.filter((r) => r.date === d).sort(triRdv), entiers = deLaSemaine.filter((r) => r.date === d && r.duree >= 1440);
    // Deux rendez-vous à la même heure se partagent la largeur.
    const files = []; let groupe = [], finGroupe = -1;
    const clore = () => { groupe.forEach((x) => { x.sur = files.length; }); groupe = []; files.length = 0; };
    const poses = l.map((r) => {
      const t = minutesDe(r.heure), f = t + Math.max(r.duree, 25);
      if (t >= finGroupe) { clore(); finGroupe = -1; }
      let k = files.findIndex((x) => x <= t); if (k < 0) { k = files.length; files.push(f); } else files[k] = f;
      const x = { r, t, f, k, sur: 1 }; groupe.push(x); finGroupe = Math.max(finGroupe, f);
      return x;
    });
    clore();
    const corps = h("div", { class: "jour-heures" + (d === auj ? " aujourdhui" : "") + (jourOuvre(d) ? "" : " ferme"), style: "height: " + (a - de) * HAUTEUR_HEURE + "px" });
    corps.addEventListener("click", (e) => {
      if (e.target !== corps || d < auj) return;
      const m = Math.round((de * 60 + (e.clientY - corps.getBoundingClientRect().top) / HAUTEUR_HEURE * 60 - 15) / 30) * 30;
      ouvrirPriseRdv(null, { commercial: c.id, date: d, heure: hhmm(Math.max(de * 60, Math.min(a * 60 - 30, m))) });
    });
    poses.forEach((x) => {
      const r = x.r, com = commercialDe(r.commercial), k = r.type === "rdv" ? etatRdv(r) : r.type;
      corps.appendChild(h("button", { type: "button", class: "bloc-heure " + k, "data-k": "rdv:" + r.id, title: titreRdv(r), onclick: () => ouvrirRdvFiche(r),
        style: "--c: " + (r.type === "rdv" ? couleurEtatRdv(k) : r.type === "visite" ? "var(--cyan)" : "var(--gris)") + "; top: " + (x.t - de * 60) / 60 * HAUTEUR_HEURE + "px; height: " + Math.max(24, (x.f - x.t) / 60 * HAUTEUR_HEURE - 3) + "px; left: calc(" + 100 * x.k / x.sur + "% + 2px); width: calc(" + 100 / x.sur + "% - 5px)" },
        h("b", null, titreRdv(r)), h("small", null, heureTexte(x.t) + (ids.size > 1 && com ? ", " + com.nom : "") + (r.type === "rdv" ? "" : r.type === "visite" ? ", visite" : ", occupé"))));
    });
    if (d === auj && maintenantMinutes() > de * 60 && maintenantMinutes() < a * 60) corps.appendChild(h("i", { class: "trait-maintenant", style: "top: " + (maintenantMinutes() - de * 60) / 60 * HAUTEUR_HEURE + "px" }));
    return { d, corps, entiers };
  });
  v.appendChild(h("div", { class: "calendrier", style: "--jours: " + jours.length }, h("div", { class: "cal-tete" }, h("span"), col.map(({ d, entiers }) => h("button", { type: "button", class: d === auj ? "aujourdhui" : null, "aria-label": "Voir la journée du " + jourTexte(d), onclick: () => { etat.agenda.date = d; montrerVueAgenda("jour"); } },
      h("small", null, jourOuvre(d) || [0, 6].includes(jourSemaine(d)) ? fmtJourCourt.format(dateLocale(d)).replace(".", "") : "férié"), h("b", null, String(dateLocale(d).getDate())), entiers.length ? h("small", { class: "journee" }, entiers.map((r) => titreRdv(r)).join(", ")) : null))),
    h("div", { class: "cal-corps" }, h("div", { class: "cal-heures" }, Array.from({ length: a - de }, (_, k) => h("span", { style: "height: " + HAUTEUR_HEURE + "px" }, k ? de + k + " h" : ""))), col.map((x) => x.corps))));
}

/* ---------- La liste, par état ---------- */
const listeRdvUi = { etat: "", texte: "", max: 60, redessiner: null };
function listeRdvs(v, c, liste) {
  const n = {}, limite = ajouterJours(aujourdhui(), -180), lire = () => rdvsDuPerimetreAgenda(commerciauxChoisis(liste, c)).filter((r) => r.date >= limite);
  let recents = lire();
  recents.forEach((r) => { const k = etatRdv(r); n[k] = (n[k] || 0) + 1; });
  if (listeRdvUi.etat && !n[listeRdvUi.etat]) listeRdvUi.etat = "";
  let mots = [];
  const garde = (r) => { const p = r.prospectId ? etat.parId.get(r.prospectId) : null, t = normaliser([r.titre, r.ville, r.prisPar, (commercialDe(r.commercial) || {}).nom, p && p.dirigeant].filter(Boolean).join(" ")); return mots.every((m) => t.includes(m)); };
  const champ = h("input", { class: "saisie", type: "search", value: listeRdvUi.texte, placeholder: "Entreprise, ville, commercial, téléprospecteur", "aria-label": "Chercher un rendez-vous", "data-k": "cherche-rdv" });
  v.appendChild(h("div", { class: "filtres-rdv" }, h("div", { class: "puces defile", role: "group", "aria-label": "État" }, puce("Tous", !listeRdvUi.etat, () => { listeRdvUi.etat = ""; rendreAgenda(true); }, compte(recents.length)),
    ETATS_RDV.filter(([k]) => n[k]).map(([k, t]) => puce(t, listeRdvUi.etat === k, () => { listeRdvUi.etat = listeRdvUi.etat === k ? "" : k; rendreAgenda(true); }, [h("i", { style: { background: couleurEtatRdv(k) } }), compte(n[k])]))), champ));
  const zone = h("div", { class: "zone-rdv" });
  v.appendChild(zone);
  const dessiner = () => {
    vider(zone);
    mots = normaliser(listeRdvUi.texte).split(" ").filter(Boolean);
    const auj = aujourdhui(), tri = (x, y) => (x.date >= auj) === (y.date >= auj) ? (x.date >= auj ? triRdv(x, y) : triRdv(y, x)) : x.date >= auj ? -1 : 1;
    const m = recents.filter((r) => (!listeRdvUi.etat || etatRdv(r) === listeRdvUi.etat) && garde(r)).sort(tri);
    if (!m.length) { zone.appendChild(h("p", { class: "aide" }, recents.length ? "Aucun rendez-vous ne répond à ces critères." : "Aucun rendez-vous sur les six derniers mois.")); return; }
    const quand = (r) => majuscule(jourTexte(r.date)) + ", " + heureTexte(minutesDe(r.heure));
    if (GRAND.matches) zone.appendChild(h("table", { class: "tableau tableau-rdv" }, h("thead", null, h("tr", null, ["Entreprise", "Quand", "Commercial", "Pris par", "État", "Montant"].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, m.slice(0, listeRdvUi.max).map((r) => h("tr", { class: etatRdv(r) === "noter" ? "a-faire" : null, onclick: () => ouvrirRdvFiche(r) }, h("th", { scope: "row" }, h("button", { class: "lien-nom", type: "button", onclick: (e) => { e.stopPropagation(); ouvrirRdvFiche(r); } }, titreRdv(r)), r.ville ? h("small", null, nomLisible(r.ville)) : null),
        h("td", null, quand(r)), h("td", null, (commercialDe(r.commercial) || {}).nom || ""), h("td", null, r.prisPar || ""), h("td", null, pastilleRdv(r)), h("td", null, montantDe(r) !== null ? fmtEuros.format(montantDe(r)) : ""))))));
    else zone.appendChild(h("div", { class: "groupe-liste" }, m.slice(0, listeRdvUi.max).map((r) => h("button", { class: "ligne", type: "button", onclick: () => ouvrirRdvFiche(r) }, h("span", { class: "personne-texte" }, h("b", null, titreRdv(r)), h("small", null, quand(r) + (commercialDe(r.commercial) ? ", avec " + commercialDe(r.commercial).nom : ""))), h("span", { class: "fin" }, pastilleRdv(r))))));
    if (m.length > listeRdvUi.max) zone.appendChild(h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: () => { listeRdvUi.max += 120; dessiner(); } }, "Voir plus (" + fmt.format(m.length - listeRdvUi.max) + ")")));
  };
  quandRecherche(champ, () => listeRdvUi.texte, (t) => { listeRdvUi.texte = t; listeRdvUi.max = 60; dessiner(); });
  listeRdvUi.redessiner = () => { if (!zone.isConnected) { listeRdvUi.redessiner = null; return; } recents = lire(); dessiner(); };
  dessiner();
}

/* ---------- Les affaires : de la visite à la signature ---------- */
const COLONNES_AFFAIRES = [["avenir", "À venir"], ["noter", "À noter"], ["devis", "Devis envoyé"], ["relancer", "À relancer"], ["vendu", "Vendu"], ["sanssuite", "Sans suite"]];
function colonneAffaire(r) { const k = etatRdv(r); return k === "confirmer" ? "avenir" : k; }
function affaires(v, c, liste) {
  const auj = aujourdhui(), l = rdvsDuPerimetreAgenda(commerciauxChoisis(liste, c)).filter((r) => r.statut !== "annule" && (!["vendu", "sanssuite"].includes(r.resultat) || jourDuResultat(r) >= ajouterJours(auj, -90)) && (r.resultat || r.date >= ajouterJours(auj, -90)));
  const par = {}; COLONNES_AFFAIRES.forEach(([k]) => { par[k] = []; });
  l.forEach((r) => { const k = colonneAffaire(r); if (par[k]) par[k].push(r); });
  const somme = (x) => x.reduce((s, r) => s + (montantDe(r) || 0), 0), enCours = par.devis.concat(par.relancer), mois = moisActuel(), duMois = par.vendu.filter((r) => jourDuResultat(r).slice(0, 7) === mois), sansMontant = enCours.filter((r) => montantDe(r) === null).length;
  const duJourA = enCours.filter((r) => r.relance === auj).length;
  v.appendChild(h("div", { class: "tuiles trois" }, tuileChiffre("graphique", "En cours", fmtEuros.format(somme(enCours)), (enCours.length ? pluriel(enCours.length, "affaire") : "aucune affaire") + (sansMontant ? ", dont " + fmt.format(sansMontant) + " sans montant" : ""), "--indigo"),
    tuileChiffre("coche", "Vendu en " + nomMois(mois), fmtEuros.format(somme(duMois)), duMois.length ? pluriel(duMois.length, "vente") : "aucune vente", "--vert"),
    tuileChiffre("horloge", "Relances en retard", fmt.format(enCours.filter((r) => r.relance && r.relance < auj).length), (duJourA ? fmt.format(duJourA) : "aucune") + " à passer aujourd'hui", "--orange")));
  par.avenir.sort(triRdv); par.noter.sort(triRdv);
  ["devis", "relancer"].forEach((k) => par[k].sort((a, b) => String(a.relance || "9").localeCompare(String(b.relance || "9"))));
  ["vendu", "sanssuite"].forEach((k) => par[k].sort((a, b) => String(b.resultatLe || b.date).localeCompare(String(a.resultatLe || a.date))));
  let tenu = null;
  const plusieurs = commerciauxChoisis(liste, c).length > 1;   // un seul commercial choisi : inutile de répéter son nom
  v.appendChild(h("div", { class: "colonnes-affaires" }, COLONNES_AFFAIRES.map(([k, t]) => {
    const x = par[k], total = somme(x), z = h("section", { class: "colonne-affaires", "aria-label": t, style: "--c: " + couleurEtatRdv(k) }, h("div", { class: "tete-affaires" }, h("i"), h("b", null, t), h("span", null, fmt.format(x.length)), total ? h("small", null, fmtEuros.format(total)) : null),
      x.length ? x.slice(0, 40).map((r) => {
        const com = commercialDe(r.commercial), m = montantDe(r), retard = r.relance && r.relance < auj && ["devis", "relancer"].includes(k);
        const carteA = h("button", { class: "affaire", type: "button", draggable: GRAND.matches ? "true" : null, "data-k": "affaire:" + r.id, onclick: () => ouvrirRdvFiche(r) }, h("b", null, titreRdv(r)), h("small", null, (k === "avenir" ? majuscule(jourTexte(r.date)) + ", " + heureTexte(minutesDe(r.heure)) : "Vu le " + dateTexte(r.date).replace(/ \d{4}$/, "")) + (com && plusieurs ? ", " + com.nom : "")),
          m !== null || k === "devis" ? h("span", { class: "montant" + (m === null ? " vide" : "") }, m === null ? "Montant à renseigner" : fmtEuros.format(m)) : null,
          r.relance && ["devis", "relancer"].includes(k) ? h("small", { class: retard ? "retard" : null }, retard ? "Relance en retard de " + pluriel(joursEntre(r.relance, auj), "jour") : "Relance le " + dateTexte(r.relance).replace(/ \d{4}$/, "")) : null);
        carteA.addEventListener("dragstart", (e) => { tenu = r; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", titreRdv(r)); carteA.classList.add("tenue"); });
        carteA.addEventListener("dragend", () => { tenu = null; carteA.classList.remove("tenue"); $$(".colonne-affaires.dessus").forEach((y) => y.classList.remove("dessus")); });
        return carteA;
      }) : h("p", { class: "aide" }, { avenir: "Aucun rendez-vous à venir.", noter: "Tout est noté.", devis: "Aucun devis en attente.", relancer: "Personne à relancer.", vendu: "Pas encore de vente.", sanssuite: "Rien ici." }[k]), x.length > 40 ? h("p", { class: "aide" }, "Et " + fmt.format(x.length - 40) + " de plus dans la liste.") : null);
    z.addEventListener("dragover", (e) => { if (!tenu || k === "avenir" || k === "noter" || colonneAffaire(tenu) === k) return; e.preventDefault(); z.classList.add("dessus"); });
    z.addEventListener("dragleave", (e) => { if (!z.contains(e.relatedTarget)) z.classList.remove("dessus"); });
    z.addEventListener("drop", (e) => { e.preventDefault(); z.classList.remove("dessus"); if (tenu) deplacerAffaire(tenu, k); });
    return z;
  })));
  if (GRAND.matches) v.appendChild(h("p", { class: "aide" }, "Glissez une carte d'une colonne à l'autre pour noter son résultat. Les ventes et les affaires sans suite restent affichées 90 jours."));
}
async function deplacerAffaire(r, k) {
  const avant = { resultat: r.resultat || "", resultatLe: r.resultatLe || "", relance: r.relance || "", montant: montantDe(r), statut: r.statut };
  const p = r.prospectId ? etat.parId.get(r.prospectId) : null, statut = p ? etatDe(p).statut || "" : "";
  if ((k === "devis" || k === "vendu") && montantDe(r) === null) {
    const champ = h("input", { class: "saisie", type: "number", min: 0, step: 10, inputmode: "decimal", placeholder: "En euros", "aria-label": "Montant (euros)" });
    const ok = await dialogue(k === "vendu" ? "Vendu : quel montant ?" : "Devis envoyé : quel montant ?", h("div", { style: { display: "grid", gap: "10px" } }, h("p", { class: "aide" }, titreRdv(r) + ". Le montant peut aussi se renseigner plus tard."), champ), [{ texte: "Annuler", valeur: false }, { texte: "Enregistrer", valeur: true, classe: "btn-plein" }]);
    if (!ok) return;
    if (champ.value !== "") majRdv(r, { montant: Math.max(0, Number(champ.value) || 0) });
  }
  noterResultat(r, k, true);
  const client = p && (etatDe(p).statut || "") !== statut;
  toast(titreRdv(r) + " : " + nomEtatRdv(k).toLowerCase() + (client ? ", et déjà client" : "") + ".", null, { texte: "Annuler", fn: () => { majRdv(r, avant); if (client) changerEtat(p, { statut }); } });
}

/* ---------- Une carte de chiffre, partout la même ---------- */
function tuileChiffre(ic, titre, valeur, detail, couleur, fn) {
  return h(fn ? "button" : "div", { class: "tuile chiffre" + (fn ? " cliquable" : ""), type: fn ? "button" : null, onclick: fn || null, style: couleur ? "--c: var(" + couleur + ")" : null }, h("span", null, titre), h("span", { class: "tuile-ic claire" }, icone(ic)), h("b", null, valeur), h("small", null, detail || ""));
}

/* ---------- Le rendez-vous, étape par étape ---------- */
function etapesRdv(r) {
  // Le jour même, tout peut se noter : une visite commence parfois plus tôt que prévu.
  const auj = aujourdhui(), jour = r.date <= auj, passe = r.date < auj || (r.date === auj && minutesDe(r.heure) <= maintenantMinutes());
  const bouton = (nom, actif, fn, ton) => h("button", { type: "button", class: "choix-etape " + (ton || ""), "aria-pressed": String(!!actif), onclick: fn }, nom);
  const etatActuel = r.statut === "annule" ? (r.absence ? "absent" : "annule") : r.statut === "fait" || r.resultat ? "tenu" : "";
  const poser = (k) => {
    if (k === etatActuel) { majRdv(r, { statut: "prevu", absence: false, resultat: "", resultatLe: "" }); toast("Rendez-vous de nouveau prévu."); return; }
    if (k === "tenu") { majRdv(r, { statut: "fait", absence: false }); toast("Rendez-vous tenu. Que s'est-il passé ?"); }
    if (k === "absent") { majRdv(r, { statut: "annule", absence: true }); toast("Client absent. Vous pouvez reporter le rendez-vous.", null, { texte: "Reporter", fn: () => reporterRdv(r) }); }
    if (k === "annule") { majRdv(r, { statut: "annule", absence: false }); toast("Rendez-vous annulé."); }
  };
  const lieu = h("section", { class: "etape-rdv" }, h("h3", null, h("i", null, "1"), passe ? "A-t-il eu lieu ?" : "Un changement ?"),
    h("div", { class: "choix-etapes", role: "group", "aria-label": "État du rendez-vous" }, jour || etatActuel === "tenu" ? bouton("Tenu", etatActuel === "tenu", () => poser("tenu"), "bon") : null, jour || etatActuel === "absent" ? bouton("Client absent", etatActuel === "absent", () => poser("absent"), "mauvais") : null,
      bouton("Reporter", false, () => reporterRdv(r)), bouton("Annulé", etatActuel === "annule", () => poser("annule"))));
  if (r.type === "visite" || etatActuel !== "tenu") return [lieu];
  return [lieu, blocResultat(r), blocRetour(r)];
}
// Reporter : les meilleurs créneaux du même commercial, ou une date libre. S'il était déjà dans le CRM, il y retourne à saisir.
async function reporterRdv(r) {
  const c = commercialDe(r.commercial), l = c && posDe(r) ? creneauxConseilles(r, r.duree, [c]) : [];
  let choisi = null;
  const date = h("input", { class: "saisie", type: "date", value: "", min: aujourdhui(), "aria-label": "Nouvelle date" }), heure = h("input", { class: "saisie", type: "time", step: 300, value: r.heure, "aria-label": "Nouvelle heure" });
  const zone = h("div", { class: "groupe-liste" }), dessiner = () => { vider(zone); l.forEach((x) => { const t = texteCreneau(x); zone.appendChild(h("button", { class: "ligne", type: "button", "aria-pressed": String(choisi === x), onclick: () => { choisi = x; date.value = x.date; heure.value = hhmm(x.minutes); dessiner(); } }, icone(choisi === x ? "coche" : "eclair"), h("span", { class: "personne-texte" }, h("b", null, t.titre), h("small", null, t.sous)))); }); };
  dessiner();
  const ok = await dialogue("Reporter le rendez-vous", h("div", { style: { display: "grid", gap: "12px" } }, h("p", { class: "aide" }, titreRdv(r) + ", prévu " + jourTexte(r.date) + " à " + heureTexte(minutesDe(r.heure)) + "."), l.length ? zone : null,
    h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Date"), date), h("label", { class: "champ" }, h("span", null, "Heure"), heure))), [{ texte: "Annuler", valeur: false }, { texte: "Reporter", valeur: true, classe: "btn-plein", verifier: () => (!date.value || !heure.value ? "Choisissez une date et une heure." : null) }]);
  if (!ok) return;
  deplacerRdv(r, { date: date.value, heure: heure.value, statut: "prevu", absence: false, resultat: "", resultatLe: "", reports: (r.reports || 0) + 1 }, "Reporté");
}
// Un autre jour ou une autre heure : le client doit confirmer de nouveau, et le CRM n'est plus à jour.
function deplacerRdv(r, o, mot) {
  const dansCrm = !!r.crm;
  majRdv(r, Object.assign({}, o, r.confirme ? { confirme: false } : null, dansCrm ? { crm: false } : null));
  if (mot || dansCrm) toast((mot || "Déplacé") + " " + jourTexte(r.date) + " à " + heureTexte(minutesDe(r.heure)) + (dansCrm ? ". Pensez à le changer dans le CRM : il revient dans « À saisir »." : "."));
}
