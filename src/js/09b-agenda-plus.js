/* L'agenda relié au reste : les rendez-vous posés dans le CRM arrivent dans Outlook, Gonyali les lit (fichier .ics ou
   agenda publié), les reconnaît et ne les double pas ; ceux pris au phoning se copient pour le CRM en un geste.
   Et pour le terrain : confirmer au client par SMS ou mail, noter le résultat, relancer, voir la semaine,
   et bâtir une journée de prospection quand l'agenda est vide. */

/* ---------- Lire un agenda au format ICS ---------- */
function texteIcs(v) { return String(v || "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim(); }
function dateIcs(x) {
  if (!x) return null;
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/.exec(x.val || "");
  if (!m) return null;
  if (!m[4] || (x.p.VALUE || "").toUpperCase() === "DATE") return { jour: m[1] + "-" + m[2] + "-" + m[3], journee: true };
  // En UTC : converti à l'heure de l'appareil. Avec un fuseau (TZID) ou sans : l'heure locale, telle qu'écrite.
  const d = m[7] ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))) : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  return { d, jour: isoLocal(d), minutes: d.getHours() * 60 + d.getMinutes() };
}
function dureeIcs(v) {
  const m = /^-?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(v || "");
  return m ? ((+m[1] || 0) * 7 * 1440 + (+m[2] || 0) * 1440 + (+m[3] || 0) * 60 + (+m[4] || 0)) : 0;
}
function evenementsIcs(texte) {
  const lignes = String(texte || "").replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const l = [];
  let ev = null, profondeur = 0;
  for (const ligne of lignes) {
    if (/^BEGIN:VEVENT$/i.test(ligne)) { ev = {}; profondeur = 0; continue; }
    if (!ev) continue;
    if (/^BEGIN:/i.test(ligne)) { profondeur++; continue; }
    if (/^END:VEVENT$/i.test(ligne)) { l.push(ev); ev = null; continue; }
    if (/^END:/i.test(ligne)) { profondeur--; continue; }
    if (profondeur) continue;   // une alarme (VALARM) dans l'événement
    const i = ligne.indexOf(":");
    if (i < 0) continue;
    const tete = ligne.slice(0, i).split(";"), nom = tete[0].toUpperCase(), p = {};
    tete.slice(1).forEach((x) => { const j = x.indexOf("="); if (j > 0) p[x.slice(0, j).toUpperCase()] = x.slice(j + 1).replace(/^"|"$/g, ""); });
    if (nom === "EXDATE") { (ev.EXDATE = ev.EXDATE || []).push(...ligne.slice(i + 1).split(",").map((v) => ({ val: v, p }))); continue; }
    ev[nom] = { val: ligne.slice(i + 1), p };
  }
  return l;
}
// Les occurrences d'un événement dans la fenêtre : une fois, ou chaque jour, ou chaque semaine (les cas courants).
function occurrencesIcs(ev, debutFenetre, finFenetre) {
  const d = dateIcs(ev.DTSTART);
  if (!d) return [];
  const fin = dateIcs(ev.DTEND);
  let duree = ev.DURATION ? dureeIcs(ev.DURATION.val) : fin && d.d && fin.d ? Math.round((fin.d - d.d) / 60000) : 60;
  if (d.journee) duree = 1440;
  const base = { jour: d.jour, minutes: d.journee ? 0 : d.minutes, duree: Math.max(5, Math.min(1440, duree || 60)), journee: !!d.journee };
  const rr = ev.RRULE ? Object.fromEntries(ev.RRULE.val.split(";").map((x) => x.split("=")).map(([k, v]) => [k.toUpperCase(), v || ""])) : null;
  if (!rr) return base.jour >= debutFenetre && base.jour <= finFenetre ? [base] : [];
  if (!["DAILY", "WEEKLY"].includes(rr.FREQ)) return base.jour >= debutFenetre && base.jour <= finFenetre ? [base] : [];
  const exclus = new Set((ev.EXDATE || []).map((x) => (dateIcs(x) || {}).jour).filter(Boolean));
  const jusqua = rr.UNTIL ? (dateIcs({ val: rr.UNTIL, p: {} }) || {}).jour || finFenetre : finFenetre;
  const pas = Math.max(1, +rr.INTERVAL || 1), max = +rr.COUNT || Infinity;
  const jours = rr.BYDAY ? rr.BYDAY.split(",").map((x) => ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].indexOf(x.slice(-2))).filter((x) => x >= 0) : [jourSemaine(base.jour)];
  // Une série commencée il y a longtemps (la réunion du lundi depuis deux ans) : on part d'une période entière
  // avant la fenêtre. Avec un nombre d'occurrences (COUNT), il faut compter depuis le début.
  const periode = rr.FREQ === "DAILY" ? pas : 7 * pas;
  const ecart = Math.round((Date.parse(debutFenetre) - Date.parse(base.jour)) / 86400000);
  const depart = !rr.COUNT && ecart > 0 ? Math.floor(ecart / periode) * periode : 0;
  const limite = rr.COUNT ? 3700 : depart + 400;
  const res = [];
  let n = 0;
  for (let j = depart; j < limite && n < max; j++) {
    const jour = ajouterJours(base.jour, j);
    if (jour > jusqua || jour > finFenetre) break;
    const semaines = Math.floor(j / 7);
    const ok = rr.FREQ === "DAILY" ? j % pas === 0 : semaines % pas === 0 && jours.includes(jourSemaine(jour));
    if (!ok) continue;
    n++;
    if (jour >= debutFenetre && !exclus.has(jour)) res.push(Object.assign({}, base, { jour }));
  }
  return res;
}
// Une occurrence déplacée ou modifiée d'une série (RECURRENCE-ID) remplace celle de son jour d'origine.
function retirerOccurrencesRemplacees(evenements) {
  const remplaces = new Map();
  evenements.forEach((ev) => {
    const j = ev.UID && ev["RECURRENCE-ID"] ? (dateIcs(ev["RECURRENCE-ID"]) || {}).jour : "";
    if (j) { if (!remplaces.has(ev.UID.val)) remplaces.set(ev.UID.val, []); remplaces.get(ev.UID.val).push(j); }
  });
  evenements.forEach((ev) => {
    if (!ev.RRULE || ev["RECURRENCE-ID"] || !ev.UID || !remplaces.has(ev.UID.val)) return;
    ev.EXDATE = (ev.EXDATE || []).concat(remplaces.get(ev.UID.val).map((j) => ({ val: j.replace(/-/g, ""), p: { VALUE: "DATE" } })));
  });
  return evenements;
}
function empreinte(t) { let x = 5381; for (let i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) >>> 0; return x.toString(36); }
// Le prospect d'un événement : son nom (ou son enseigne) se lit dans le titre ou le lieu.
function prospectDuTitre(titre, lieu) {
  const t = " " + normaliser(titre + " " + (lieu || "")).replace(/[^a-z0-9]+/g, " ") + " ";
  let meilleur = null, long = 0;
  for (const p of etat.prospects) {
    for (const n of [p.enseigne, p.nom]) {
      const x = normaliser(n).replace(/[^a-z0-9]+/g, " ").trim();
      if (x.length >= 5 && x.length > long && t.includes(" " + x + " ")) { meilleur = p; long = x.length; }
    }
  }
  return meilleur;
}
function ressembleAUneAdresse(lieu) {
  if (!lieu || /teams|zoom|visio|google meet|skype|webex|t[ée]l[ée]phone|appel|en ligne/i.test(lieu)) return false;
  return /\d/.test(lieu) && /[a-z]{3}/i.test(lieu);
}
// Les rendez-vous d'un agenda Outlook pour un commercial. Un rendez-vous déjà là (pris au phoning, puis saisi
// dans le CRM qui l'a mis dans Outlook) est reconnu : il est marqué saisi, sans doublon.
function integrerAgenda(c, texte, complet) {
  const auj = aujourdhui(), finFenetre = ajouterJours(auj, 60), debutFenetre = ajouterJours(auj, -7);
  const vus = new Set();
  let ajoutes = 0, reconnus = 0, majs = 0, annules = 0;
  for (const ev of retirerOccurrencesRemplacees(evenementsIcs(texte))) {
    const titre = texteIcs(ev.SUMMARY && ev.SUMMARY.val) || "Occupé";
    const lieu = texteIcs(ev.LOCATION && ev.LOCATION.val), note = texteIcs(ev.DESCRIPTION && ev.DESCRIPTION.val).slice(0, 600);
    const annule = /CANCELLED/i.test(ev.STATUS ? ev.STATUS.val : "") || /^(annul[ée]|canceled|cancelled)\s*:/i.test(titre);
    const libre = ev.TRANSP && /TRANSPARENT/i.test(ev.TRANSP.val);
    if (libre) continue;
    const remplace = ev["RECURRENCE-ID"] ? (dateIcs(ev["RECURRENCE-ID"]) || {}).jour || "" : "";
    const uid = (ev.UID ? ev.UID.val : titre + (ev.DTSTART ? ev.DTSTART.val : "")) + (remplace ? "|r" + remplace : "");
    for (const o of occurrencesIcs(ev, debutFenetre, finFenetre)) {
      const id = "o-" + empreinte(c.id + "|" + uid + "|" + o.jour);
      vus.add(id);
      const p = prospectDuTitre(titre, lieu);
      const rdv = !o.journee && (p || ressembleAUneAdresse(lieu));
      const heure = hhmm(o.minutes);
      const champs = { type: rdv ? "rdv" : "occupe", date: o.jour, heure, duree: o.journee ? 1440 : o.duree, commercial: c.id, titre: p ? nomAffiche(p) : titre,
        adresse: rdv ? (lieu || (p ? p.adresse : "")) : lieu, cp: p ? p.cp : "", ville: p ? p.ville : "", tel: p ? p.tel : "", note, statut: annule ? "annule" : "prevu",
        source: "outlook", prospectId: p ? p.id : "", outlook: titre };
      // Le même rendez-vous déjà dans Gonyali : même commercial, même jour, à moins d'une demi-heure, même entreprise.
      const jumeau = etat.rdvs.find((r) => r.id !== id && r.source !== "outlook" && r.commercial === c.id && r.date === o.jour && r.statut !== "annule" && r.type === "rdv"
        && Math.abs(minutesDe(r.heure) - o.minutes) <= 30 && ((p && r.prospectId === p.id) || (normaliser(r.titre).length >= 4 && normaliser(titre).includes(normaliser(r.titre).slice(0, 12)))));
      if (jumeau) {
        if (!jumeau.crm || jumeau.outlookId !== id) { majRdv(jumeau, { crm: true, crmPar: "Outlook", outlookId: id }); reconnus++; }
        continue;
      }
      const existant = etat.rdvs.find((r) => r.id === id);
      if (existant) {
        const diff = Object.keys(champs).filter((k) => k !== "statut" && JSON.stringify(existant[k]) !== JSON.stringify(champs[k]) && !(k === "lat" || k === "lon"));
        if (annule && existant.statut !== "annule") diff.push("statut");
        if (diff.length) {
          const x = {};
          diff.forEach((k) => { x[k] = champs[k]; });
          if (x.adresse !== undefined && x.adresse !== existant.adresse) { x.lat = p ? p.lat : null; x.lon = p ? p.lon : null; x.geoEchec = false; }
          majRdv(existant, x); majs++;
        }
      } else {
        ajouterRdv(Object.assign({ id, lat: p ? p.lat : null, lon: p ? p.lon : null, prisPar: "" }, champs));
        ajoutes++;
      }
      if (p && !annule && rdv && o.jour >= auj && !["rdv", "client"].includes(etatDe(p).statut)) changerEtat(p, { statut: "rdv" });
    }
  }
  // Un agenda publié est complet : ce qui en a disparu a été annulé ou déplacé.
  if (complet) {
    etat.rdvs.filter((r) => r.source === "outlook" && r.commercial === c.id && r.date >= auj && r.date <= finFenetre && r.statut === "prevu" && !vus.has(r.id))
      .forEach((r) => { majRdv(r, { statut: "annule", note: ((r.note || "") + "\nRetiré de l'agenda Outlook.").trim() }); annules++; });
  }
  agendaUi.plans.clear(); agendaUi.dessine = "";
  return { ajoutes, reconnus, majs, annules };
}
function bilanAgenda(c, b) {
  const m = [];
  if (b.ajoutes) m.push(pluriel(b.ajoutes, "nouvel élément", "nouveaux éléments"));
  if (b.reconnus) m.push(pluriel(b.reconnus, "rendez-vous reconnu", "rendez-vous reconnus") + " (saisis dans le CRM)");
  if (b.majs) m.push(pluriel(b.majs, "mis à jour", "mis à jour"));
  if (b.annules) m.push(pluriel(b.annules, "retiré", "retirés"));
  return "Agenda Outlook de " + c.nom + " : " + (m.length ? enListe(m) : "rien de nouveau") + ".";
}
async function choisirCommercial(titre, aide) {
  const l = etat.equipe.commerciaux;
  const nouveau = h("input", { class: "saisie", placeholder: "Prénom du commercial", "aria-label": "Prénom du commercial" });
  const v = await dialogue(titre, h("div", { style: { display: "grid", gap: "10px" } }, h("p", { class: "aide" }, aide), l.length ? null : h("label", { class: "champ" }, h("span", null, "Commercial"), nouveau)),
    [{ texte: "Annuler", valeur: null }].concat(l.length ? l.map((c) => ({ texte: c.nom, valeur: c.id, classe: "btn-plein" })) : [{ texte: "Continuer", valeur: "+", classe: "btn-plein", verifier: () => (nouveau.value.trim() ? null : "Indiquez le prénom du commercial.") }]));
  if (!v) return null;
  return v === "+" ? commercialParNom(nouveau.value, true) : commercialDe(v);
}
async function importerFichierIcs(f) {
  let texte = "";
  try { texte = await f.text(); } catch (e) { toast(f.name + " : lecture impossible.", "erreur"); return; }
  if (!/BEGIN:VCALENDAR/i.test(texte)) { toast(f.name + " n'est pas un agenda au format ICS.", "erreur"); return; }
  const c = await choisirCommercial("À qui est cet agenda ?", f.name + " : les rendez-vous de quel commercial ?");
  if (!c) return;
  const b = integrerAgenda(c, texte, false);
  noterImport({ nom: f.name, lignes: 0, ajoutes: b.ajoutes, resume: "Agenda Outlook de " + c.nom });
  enregistrerTout();
  toast(bilanAgenda(c, b));
  if (!appPrete || $("#app").hidden) ouvrirApp(false);
  etat.agenda.commercial = c.id;
  montrerOnglet("agenda");
  placerRdvs();
}
// Les agendas publiés (lien ICS de chaque commercial), lus par le serveur de l'espace d'équipe. Une lecture vaut pour
// toute l'équipe : les rendez-vous lus arrivent chez chacun, et personne ne relit le même agenda avant une demi-heure
// (le bouton « Mettre à jour depuis Outlook » relit tout de suite).
const agendasLus = new Map(), DELAI_AGENDA = 30 * 60000;
function derniereLecture(c) {
  const p = partage.agendas.get(c.id);
  return Math.max(agendasLus.get(c.id) || 0, p && p.lu ? p.lu - partage.decalage : 0);
}
async function actualiserAgendasOutlook(force) {
  const l = etat.equipe.commerciaux.filter((c) => c.ics);
  if (!l.length) { if (force) toast("Aucun agenda Outlook publié : ajoutez son lien dans l'équipe."); return; }
  if (!partageActif()) { if (force) toast("Lire un agenda publié passe par l'espace d'équipe : connectez-vous d'abord.", "erreur", { texte: "Se connecter", fn: () => ouvrirEspace() }); return; }
  let lus = 0;
  for (const c of l) {
    if (!force && Date.now() - derniereLecture(c) < DELAI_AGENDA) continue;
    agendasLus.set(c.id, Date.now());
    lus++;
    try {
      const r = await aura.pendant(appelCompte({ action: "ics", url: c.ics }, true));
      const b = integrerAgenda(c, r.texte, true);
      partage.agendas.set(c.id, { lu: horloge(), par: monId() });
      partageNoter("agenda", c.id);
      sauverPartage();
      if (force || b.ajoutes || b.annules || b.reconnus) toast(bilanAgenda(c, b));
    } catch (e) { toast("Agenda Outlook de " + c.nom + " : " + e.message, "erreur"); }
  }
  if (!lus) return;
  placerRdvs();
  if (ongletActuel === "agenda") rendreAgenda(false);
}

/* ---------- Le CRM : copier un rendez-vous pris au phoning, le marquer saisi ---------- */
function texteCrm(r) {
  const p = r.prospectId ? etat.parId.get(r.prospectId) : null, com = commercialDe(r.commercial), c = r.campagne ? campagneDe(r.campagne) : null, e = p ? etatDe(p) : {};
  const q = e.qualif ? Object.values(e.qualif).filter((x) => x && x.r).map((x) => x.q + " : " + x.r).join(" ; ") : "";
  return [
    "Rendez-vous : " + majuscule(jourTexte(r.date)) + " à " + heureTexte(minutesDe(r.heure)) + " (" + dureeTexte(r.duree) + ")",
    com ? "Commercial : " + com.nom : "",
    "Entreprise : " + (p ? p.nom + (p.enseigne && normaliser(p.enseigne) !== normaliser(p.nom) ? " (enseigne " + p.enseigne + ")" : "") : r.titre),
    p && p.siret ? "SIRET : " + p.siret : p && p.siren ? "SIREN : " + p.siren : "",
    p && p.dirigeant ? "Dirigeant : " + p.dirigeant + (p.qualite ? ", " + p.qualite.toLowerCase() : "") : "",
    p && p.contact ? "Interlocuteur : " + p.contact : "",
    r.tel || (p && p.tel) ? "Téléphone : " + (r.tel || p.tel) : "",
    p && p.mail ? "E-mail : " + p.mail : "",
    "Adresse : " + (r.adresse || [r.cp, r.ville].filter(Boolean).join(" ")),
    p && p.activite ? "Activité : " + p.activite + (p.naf ? " (NAF " + p.naf + ")" : "") : "",
    p && p.creation ? (p.aVenir ? "Démarrage : " : "Création : ") + dateTexte(p.creation) : "",
    p && p.effectif ? "Effectif : " + p.effectif : "",
    q ? "Qualification : " + q : "",
    r.note ? "Note : " + r.note : "",
    "Pris par : " + (r.prisPar || "l'équipe") + (c ? ", campagne « " + c.nom + " »" : "") + (r.creeLe ? ", le " + dateTexte(r.creeLe.slice(0, 10)) : "")
  ].filter(Boolean).join("\n");
}
async function copierPourCrm(r) {
  const ok = await copierTexte(texteCrm(r));
  toast(ok ? "Rendez-vous copié : collez-le dans le CRM." : "La copie n'a pas fonctionné : ouvrez le rendez-vous pour recopier les informations.", ok ? null : "erreur",
    ok && !r.crm ? { texte: "C'est saisi", fn: () => { majRdv(r, { crm: true, crmPar: monNom() || "", crmLe: new Date().toISOString() }); toast("Rendez-vous marqué saisi dans le CRM."); } } : null);
}
const aSaisir = () => etat.rdvs.filter((r) => r.type === "rdv" && r.statut === "prevu" && !r.crm && (r.source === "phoning" || r.source === "manuel") && r.date >= aujourdhui()).sort(triRdv);

/* ---------- Confirmer au client, la veille ---------- */
function messageConfirmation(r) {
  const com = commercialDe(r.commercial);
  return "Bonjour, je vous confirme notre rendez-vous " + jourTexte(r.date) + " à " + heureTexte(minutesDe(r.heure)) + (r.adresse ? ", " + r.adresse : "") + (com ? ", avec " + com.nom : "") + ". Bonne journée.";
}
function liensConfirmation(r) {
  const p = r.prospectId ? etat.parId.get(r.prospectId) : null, tel = chiffres(r.tel || (p && p.tel)), mail = p && p.mail;
  const msg = messageConfirmation(r), noter_ = () => { if (!r.confirme) majRdv(r, { confirme: true, confirmePar: monNom() || "", confirmeLe: new Date().toISOString() }); };
  return [
    tel && /^0[67]/.test(tel) ? h("a", { class: "btn btn-petit", href: "sms:" + tel + "?&body=" + encodeURIComponent(msg), onclick: noter_ }, icone("bulle"), "SMS") : null,
    mail ? h("a", { class: "btn btn-petit", href: "mailto:" + mail + "?subject=" + encodeURIComponent("Notre rendez-vous " + jourTexte(r.date)) + "&body=" + encodeURIComponent(msg), onclick: noter_ }, icone("mail"), "Mail") : null,
    h("button", { class: "btn btn-petit", type: "button", "aria-pressed": String(!!r.confirme), onclick: () => { majRdv(r, { confirme: !r.confirme, confirmePar: monNom() || "", confirmeLe: new Date().toISOString() }); } }, icone("coche"), r.confirme ? "Confirmé" : "Marquer confirmé")
  ];
}
function prochainJourOuvre() { let d = ajouterJours(aujourdhui(), 1); while ([0, 6].includes(jourSemaine(d))) d = ajouterJours(d, 1); return d; }
const aConfirmer = () => { const d = prochainJourOuvre(); return etat.rdvs.filter((r) => r.type === "rdv" && r.statut === "prevu" && r.date === d && !r.confirme && r.source !== "outlook").sort(triRdv); };

/* ---------- Le résultat d'un rendez-vous, et les relances ---------- */
const RESULTATS = [["vendu", "Vendu"], ["devis", "Devis envoyé"], ["relancer", "À relancer"], ["sanssuite", "Sans suite"]];
const aRelancer = () => etat.rdvs.filter((r) => ["devis", "relancer"].includes(r.resultat) && r.relance && r.relance <= aujourdhui()).sort((a, b) => a.relance.localeCompare(b.relance));
function blocResultat(r) {
  const p = r.prospectId ? etat.parId.get(r.prospectId) : null;
  const montant = h("input", { class: "saisie", type: "number", min: 0, step: 10, value: r.montant === null || r.montant === undefined ? "" : r.montant, "aria-label": "Montant (euros)", placeholder: "En euros" });
  montant.addEventListener("change", () => majRdv(r, { montant: montant.value === "" ? null : Math.max(0, Number(montant.value) || 0) }));
  const relance = h("input", { class: "saisie", type: "date", value: r.relance || "", "aria-label": "Relancer le" });
  relance.addEventListener("change", () => majRdv(r, { relance: relance.value }));
  return h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Résultat"),
    h("div", { class: "puces", role: "group", "aria-label": "Résultat du rendez-vous" }, RESULTATS.map(([k, t]) => puce(t, r.resultat === k, () => {
      const v = r.resultat === k ? "" : k, champs = { resultat: v, resultatLe: v ? new Date().toISOString() : "" };
      if (v && r.statut === "prevu") champs.statut = "fait";
      if ((v === "devis" || v === "relancer") && !r.relance) champs.relance = ajouterJours(aujourdhui(), 7);
      majRdv(r, champs);
      if (v === "vendu" && p && etatDe(p).statut !== "client") { changerEtat(p, { statut: "client" }); toast(nomAffiche(p) + " passe en « Déjà client »."); }
    }))),
    r.resultat ? h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Montant"), montant),
      ["devis", "relancer"].includes(r.resultat) ? h("label", { class: "champ" }, h("span", null, "Relancer le"), relance) : null) : null);
}

/* ---------- Les listes de l'agenda : à saisir, à confirmer, à relancer ---------- */
function ouvrirListeRdv(titre, aide, liste, actions) {
  ouvrirSousVue((el) => {
    const l = liste();
    ajouter(el, [h("div", { class: "entete-vue" }, h("h2", null, titre), h("p", { class: "aide" }, aide)),
      l.length ? h("div", { class: "groupe-liste" }, l.map((r) => {
        const com = commercialDe(r.commercial);
        return h("div", { class: "ligne", style: { display: "grid", gap: "8px" } },
          h("button", { class: "lien-rdv", type: "button", onclick: () => ouvrirRdvFiche(r) }, h("b", null, r.titre || "Rendez-vous"),
            h("span", { class: "aide" }, majuscule(jourTexte(r.date)) + ", " + heureTexte(minutesDe(r.heure)) + (com ? ", avec " + com.nom : "") + (r.prisPar ? ", pris par " + r.prisPar : "") + (r.relance ? ", relance prévue le " + dateTexte(r.relance) : ""))),
          h("div", { class: "actions" }, actions(r)));
      })) : h("p", { class: "aide" }, "Rien pour l'instant.")]);
  }, "liste:" + titre);
}
function ouvrirASaisir() {
  ouvrirListeRdv("À saisir dans le CRM", "Les rendez-vous pris au phoning ou à la main qui ne sont pas encore dans le CRM. Copiez, collez dans le CRM, puis marquez-les saisis. Ceux qui arrivent dans Outlook se marquent tout seuls.", aSaisir,
    (r) => [h("button", { class: "btn btn-plein btn-petit", type: "button", onclick: () => copierPourCrm(r) }, icone("copier"), "Copier pour le CRM"),
      h("button", { class: "btn btn-petit", type: "button", onclick: () => { majRdv(r, { crm: true, crmPar: monNom() || "", crmLe: new Date().toISOString() }); toast("Marqué saisi dans le CRM."); } }, icone("coche"), "C'est saisi")]);
}
function ouvrirAConfirmer() {
  ouvrirListeRdv("À confirmer pour " + jourTexte(prochainJourOuvre()), "Un SMS ou un mail de confirmation la veille évite les rendez-vous manqués. Le message est prêt, il n'y a plus qu'à l'envoyer.", aConfirmer, liensConfirmation);
}
function ouvrirARelancer() {
  ouvrirListeRdv("Relances à faire", "Les devis et les rendez-vous à relancer dont la date est arrivée.", aRelancer, (r) => {
    const p = r.prospectId ? etat.parId.get(r.prospectId) : null, tel = r.tel || (p && p.tel);
    return [tel ? h("a", { class: "btn btn-plein btn-petit", href: "tel:" + tel.replace(/[^\d+]/g, "") }, icone("telephone"), tel) : null,
      h("button", { class: "btn btn-petit", type: "button", onclick: () => majRdv(r, { relance: ajouterJours(aujourdhui(), 7) }) }, "Dans une semaine"),
      h("button", { class: "btn btn-petit", type: "button", onclick: () => majRdv(r, { relance: "" }) }, icone("coche"), "Fait")];
  });
}

/* ---------- La semaine ---------- */
function lundiDe(iso) { const j = jourSemaine(iso); return ajouterJours(iso, j === 0 ? -6 : 1 - j); }
function semaineAgenda(v, c, date, liste) {
  const lundi = lundiDe(date), tous = etat.agenda.tous, visibles = new Set((liste || etat.equipe.commerciaux).map((x) => x.id));
  const jours = [0, 1, 2, 3, 4, 5].map((k) => ajouterJours(lundi, k)).filter((d, k) => k < 5 || etat.rdvs.some((r) => r.date === d && r.statut !== "annule"));
  v.appendChild(h("div", { class: "semaine-nav" },
    h("button", { class: "btn btn-rond", type: "button", "aria-label": "Semaine précédente", onclick: () => { etat.agenda.date = ajouterJours(lundi, -7); enregistrerReglages(); rendreAgenda(true); } }, icone("fleche")),
    h("b", null, "Semaine du " + dateTexte(lundi).replace(/ \d{4}$/, "")),
    h("button", { class: "btn btn-rond", type: "button", "aria-label": "Semaine suivante", onclick: () => { etat.agenda.date = ajouterJours(lundi, 7); enregistrerReglages(); rendreAgenda(true); } }, icone("chevron"))));
  const grille = h("div", { class: "semaine" });
  jours.forEach((d) => {
    const l = etat.rdvs.filter((r) => r.date === d && r.statut !== "annule" && (tous ? visibles.has(r.commercial) : r.commercial === c.id)).sort(triRdv);
    grille.appendChild(h("div", { class: "jour-semaine" + (d === aujourdhui() ? " aujourdhui" : "") },
      h("button", { class: "tete-jour", type: "button", onclick: () => { etat.agenda.date = d; etat.agenda.vue = "jour"; enregistrerReglages(); rendreAgenda(true); } },
        h("b", null, majuscule(jourTexte(d)).replace(/ \d{4}$/, "")), h("span", { class: "aide" }, l.length ? pluriel(l.filter((r) => r.type !== "occupe").length, "rendez-vous", "rendez-vous") : "libre")),
      l.map((r) => {
        const com = commercialDe(r.commercial);
        return h("button", { class: "rdv-semaine " + (r.type || "rdv"), type: "button", onclick: () => ouvrirRdvFiche(r) },
          h("span", { class: "heure" }, r.type === "occupe" && r.duree >= 1440 ? "Journée" : heureTexte(minutesDe(r.heure))),
          h("span", null, (r.type === "visite" ? "Visite : " : r.type === "occupe" ? "Occupé : " : "") + (r.titre || "Rendez-vous") + (tous && com ? " (" + com.nom + ")" : "")),
          h("span", { class: "marques" }, r.crm ? h("i", { title: "Saisi dans le CRM" }, icone("coche")) : null, r.confirme ? h("i", { title: "Confirmé au client" }, icone("bulle")) : null));
      })));
  });
  v.appendChild(grille);
}

/* ---------- La journée de prospection terrain ---------- */
function construireTournee(c, date, o) {
  const lieux = lieuxJournee(c, date), dep = lieux.depart, ret = lieux.retour || dep;
  if (!dep) return { erreur: "Indiquez d'abord l'agence ou le domicile de " + c.nom + " : la tournée en part." };
  const deja = new Set(etat.rdvs.filter((r) => r.statut !== "annule" && r.date >= aujourdhui()).map((r) => r.prospectId).filter(Boolean));
  const voulu = (st) => (o.cible === "injoignables" ? st === "injoignable" : o.cible === "jamais" ? st === "" : ["", "injoignable", "rappeler"].includes(st));
  const cand = etat.prospects.filter((p) => p.lat !== null && !exclu(p) && !deja.has(p.id) && !verrouDe(p.id) && voulu(etatDe(p).statut || "")
    && (o.zone && etat.zone ? dansZone(p) : km(dep.lat, dep.lon, p.lat, p.lon) <= o.rayon));
  if (!cand.length) return { erreur: "Aucun prospect de ce type " + (o.zone && etat.zone ? "dans la zone tracée." : "à moins de " + o.rayon + " km du départ.") };
  // Une ancre : un très bon prospect pas trop loin ; autour, les plus proches, en préférant les mieux notés.
  const ancre = cand.reduce((best, p) => { const v = p.score - km(dep.lat, dep.lon, p.lat, p.lon) * .7; return !best || v > best.v ? { p, v } : best; }, null).p;
  const autour = cand.filter((p) => p !== ancre).map((p) => ({ p, cout: km(ancre.lat, ancre.lon, p.lat, p.lon) - p.score * .04 })).sort((a, b) => a.cout - b.cout).slice(0, o.n * 2).map((x) => x.p);
  const choisis = [ancre].concat(autour);
  const ordre = ordreCourt([[dep.lat, dep.lon]].concat(choisis.map((p) => [p.lat, p.lon])), true).slice(1).map((x) => choisis[x - 1]);
  const fin = minutesDe(c.fin) || 1110;
  let t = minutesDe(o.debut) || minutesDe(c.debut) || 510, pos = [dep.lat, dep.lon];
  const visites = [];
  for (const p of ordre) {
    if (visites.length >= o.n) break;
    let arrivee = Math.ceil((t + trajetEstime(pos, [p.lat, p.lon]).duree) / 5) * 5;
    if (arrivee >= 720 && arrivee < 810) arrivee = 810;   // la pause de midi
    if (arrivee + VISITE + trajetEstime([p.lat, p.lon], [ret.lat, ret.lon]).duree > fin) break;
    visites.push({ p, heure: hhmm(arrivee) });
    t = arrivee + VISITE; pos = [p.lat, p.lon];
  }
  return { visites };
}
async function preparerTournee(c, date) {
  let n = 8, cible = "tous";
  const nombre = h("div", { class: "puces", role: "group", "aria-label": "Nombre de visites" });
  const dessinerN = () => { vider(nombre); [4, 6, 8, 10, 12].forEach((x) => nombre.appendChild(puce(String(x), n === x, () => { n = x; dessinerN(); }))); };
  dessinerN();
  const cibles = h("div", { class: "puces", role: "group", "aria-label": "Quels prospects" });
  const dessinerC = () => { vider(cibles); [["tous", "À appeler, pas joignables, à rappeler"], ["injoignables", "Les pas joignables au téléphone"], ["jamais", "Jamais appelés"]].forEach(([k, t]) => cibles.appendChild(puce(t, cible === k, () => { cible = k; dessinerC(); }))); };
  dessinerC();
  const debut = h("input", { class: "saisie", type: "time", step: 900, value: c.debut || "08:30", "aria-label": "Premier départ" });
  const rayon = h("input", { class: "saisie", type: "number", min: 5, max: 80, step: 5, value: 25, "aria-label": "Rayon autour du départ (km)" });
  const zone = h("input", { type: "checkbox", checked: !!etat.zone });
  let res = null;
  const ok = await dialogue("Tournée de prospection, " + jourTexte(date), h("div", { style: { display: "grid", gap: "14px" } },
    h("p", { class: "aide" }, "Gonyali choisit de bons prospects proches les uns des autres, les met dans l'ordre le plus court depuis le départ de " + c.nom + " et prévoit " + VISITE + " minutes par visite, pause de midi comprise."),
    h("div", { class: "champ" }, h("span", null, "Visites"), nombre),
    h("div", { class: "champ" }, h("span", null, "Quels prospects"), cibles),
    h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Premier départ"), debut), h("label", { class: "champ" }, h("span", null, "Rayon (km)"), rayon)),
    etat.zone ? h("label", { class: "ligne", style: { padding: "0" } }, zone, h("span", null, "Seulement dans la zone tracée sur la carte")) : null),
    [{ texte: "Annuler", valeur: false }, { texte: "Préparer la tournée", valeur: true, classe: "btn-plein", verifier: () => {
      res = construireTournee(c, date, { n, cible, debut: debut.value, rayon: Math.max(5, Number(rayon.value) || 25), zone: zone.checked });
      return res.erreur || (!res.visites.length ? "Pas assez de temps dans la journée pour une visite : vérifiez les horaires de " + c.nom + "." : null);
    } }]);
  if (!ok || !res) return;
  res.visites.forEach((x) => ajouterRdv({ type: "visite", date, heure: x.heure, duree: VISITE, commercial: c.id, prospectId: x.p.id, titre: nomAffiche(x.p), adresse: x.p.adresse, cp: x.p.cp, ville: x.p.ville, tel: x.p.tel,
    lat: x.p.lat, lon: x.p.lon, note: x.p.raisons.length ? "Priorité " + x.p.niveau + " : " + x.p.raisons.slice(0, 2).join(", ") + "." : "", source: "tournee" }));
  agendaUi.plans.clear(); agendaUi.dessine = "";
  toast("Tournée prête : " + pluriel(res.visites.length, "visite") + " de " + heureTexte(minutesDe(res.visites[0].heure)) + " à " + heureTexte(minutesDe(res.visites[res.visites.length - 1].heure) + VISITE) + ".");
  rendreAgenda(true);
}

/* ---------- Y aller : Google Maps, Waze ou Plans ---------- */
function liensNavigation(r) {
  if (!posDe(r)) return [];
  const ll = r.lat.toFixed(6) + "," + r.lon.toFixed(6);
  return [h("a", { class: "btn btn-petit", href: "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" + ll, target: "_blank", rel: "noopener" }, icone("route"), "Google Maps"),
    h("a", { class: "btn btn-petit", href: "https://waze.com/ul?ll=" + ll + "&navigate=yes", target: "_blank", rel: "noopener" }, icone("boussole"), "Waze"),
    h("a", { class: "btn btn-petit", href: "https://maps.apple.com/?daddr=" + ll + "&dirflg=d", target: "_blank", rel: "noopener" }, icone("carte"), "Plans")];
}
