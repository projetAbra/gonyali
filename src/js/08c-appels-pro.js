/* Les appels au niveau pro : les objections du script (une réponse prête sous la main, et ce que chacune laisse en
   rendez-vous), la passation du rendez-vous au commercial et son retour sur la qualité du rendez-vous, le modèle de
   copie pour le CRM, réglé par la direction pour toute la BU. */

/* ---------- Les objections ---------- */
const OBJECTIONS_DEFAUT = [
  { texte: "Pas le temps", reponse: "Je comprends. Justement, le rendez-vous dure trente minutes et c'est le conseiller qui se déplace. Plutôt en début ou en fin de semaine ?" },
  { texte: "Envoyez un mail", reponse: "Avec plaisir. Pour vous envoyer autre chose qu'une plaquette : qu'est-ce qui compte le plus pour vous aujourd'hui ? Le conseiller viendra avec une réponse chiffrée." },
  { texte: "Déjà équipé", reponse: "Tant mieux. Le rendez-vous sert à vérifier que vous payez le juste prix et que rien ne manque. S'il n'y a rien à gagner, le conseiller vous le dira." },
  { texte: "Trop cher", reponse: "Je comprends. Le but est de voir si vous pouvez payer moins pour autant, ou avoir mieux pour le même prix. Le point est gratuit et sans engagement." },
  { texte: "Pas le décideur", reponse: "Merci de me le dire. Qui s'en occupe chez vous, et quel est le meilleur moment pour le joindre ?" },
  { texte: "Pas intéressé", reponse: "D'accord. Pour ne pas vous rappeler pour rien : c'est le moment qui ne convient pas, ou le sujet ?" }
];
// Les objections d'une campagne : les siennes si elle en a, sinon celles qu'on entend le plus.
function objectionsDe(c) { return c && Array.isArray(c.objections) ? c.objections : OBJECTIONS_DEFAUT; }
// Pendant l'appel : un geste par objection entendue, sa réponse s'affiche, et elle part avec l'appel.
function blocObjections(c, entendues) {
  const l = objectionsDe(c).filter((o) => o && o.texte);
  if (!l.length) return null;
  const reponses = h("div", { class: "reponses-objections" });
  const dessinerReponses = () => {
    vider(reponses);
    l.filter((o) => entendues.has(o.texte) && o.reponse).forEach((o) => reponses.appendChild(h("p", null, h("b", null, o.texte), " ", o.reponse)));
  };
  const groupe = h("div", { class: "puces", role: "group", "aria-label": "Objections entendues" }, l.map((o) => puce(o.texte, entendues.has(o.texte), (ev) => {
    if (entendues.has(o.texte)) entendues.delete(o.texte); else entendues.add(o.texte);
    ev.currentTarget.setAttribute("aria-pressed", String(entendues.has(o.texte)));
    dessinerReponses();
  })));
  dessinerReponses();
  return h("div", { class: "bloc objections" }, h("h3", { class: "titre-section" }, "Objections"), groupe, reponses);
}
// Ce que chaque objection laisse en rendez-vous : combien de fois entendue, combien d'appels finis en rendez-vous malgré elle.
function statsObjections(appels) {
  const m = new Map();
  appels.forEach((a) => (a.objections || []).forEach((t) => {
    const x = m.get(t) || { texte: t, n: 0, rdv: 0 };
    x.n++; if (a.issue === "rdv") x.rdv++;
    m.set(t, x);
  }));
  return Array.from(m.values()).sort((a, b) => b.n - a.n || b.rdv - a.rdv);
}
function blocStatsObjections(appels, titre) {
  const l = statsObjections(appels);
  if (!l.length) return null;
  const avec = appels.filter((a) => a.objections && a.objections.length).length;
  return h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, titre || "Objections entendues"),
    h("p", { class: "aide" }, "Notées sur " + pluriel(avec, "appel", "appels") + ". Le taux de rendez-vous dit quelle objection se retourne, et laquelle mérite une meilleure réponse dans le script."),
    h("table", { class: "tableau" }, h("thead", null, h("tr", null, h("th", { scope: "col" }, "Objection"), h("th", { scope: "col" }, "Entendue"), h("th", { scope: "col" }, "RDV malgré tout"), h("th", { scope: "col" }, "Taux de RDV"))),
      h("tbody", null, l.map((x) => h("tr", null, h("th", { scope: "row" }, x.texte), h("td", null, fmt.format(x.n)), h("td", null, fmt.format(x.rdv)), h("td", null, fmtPct.format(x.rdv / x.n)))))));
}
// Les objections d'une campagne à la création ou à la modification : un libellé court et la réponse conseillée.
function editeurObjections(objections) {
  const l = objections.map((o) => ({ texte: o.texte || "", reponse: o.reponse || "" }));
  const el = h("div", { style: { display: "grid", gap: "8px" } });
  const dessiner = () => {
    vider(el);
    l.forEach((o, i) => {
      const t = h("input", { class: "saisie", value: o.texte, placeholder: "L'objection, en deux ou trois mots", maxlength: 40, "aria-label": "Objection " + (i + 1) });
      t.addEventListener("input", () => { o.texte = t.value; });
      const r = h("textarea", { class: "saisie", rows: 2, placeholder: "La réponse conseillée", "aria-label": "Réponse à l'objection " + (i + 1) });
      r.value = o.reponse;
      r.addEventListener("input", () => { o.reponse = r.value; });
      el.appendChild(h("div", { class: "question-edition" }, h("div", { style: { display: "flex", gap: "8px" } }, t,
        h("button", { class: "btn btn-rond btn-texte btn-danger", type: "button", "aria-label": "Retirer l'objection " + (i + 1), onclick: () => { l.splice(i, 1); dessiner(); } }, icone("poubelle"))), r));
    });
    el.appendChild(h("div", { class: "actions", style: { justifyContent: "flex-start" } },
      h("button", { class: "btn btn-petit", type: "button", onclick: () => { l.push({ texte: "", reponse: "" }); dessiner(); const x = $$("input[aria-label^='Objection']", el); if (x.length) x[x.length - 1].focus(); } }, icone("plus"), "Ajouter une objection"),
      h("button", { class: "btn btn-petit btn-texte", type: "button", onclick: () => { l.length = 0; OBJECTIONS_DEFAUT.forEach((o) => l.push(Object.assign({}, o))); dessiner(); } }, "Reprendre les objections courantes")));
  };
  dessiner();
  return { el, valeur: () => l.filter((o) => o.texte.trim()).map((o) => ({ texte: o.texte.trim(), reponse: o.reponse.trim() })) };
}

/* ---------- La passation au commercial et son retour ---------- */
const QUALITES_RDV = [["bon", "Bien qualifié"], ["moyen", "À moitié"], ["mauvais", "Pas qualifié"]];
const RAISONS_RETOUR = ["Décideur absent", "Pas de besoin", "Infos fausses", "Hors cible", "Engagé ailleurs", "Client absent"];
function passationVide() { return { interlocuteur: "", besoin: "", attention: "", objections: [] }; }
// Ce que le commercial doit savoir avant d'y aller : qui sera là, ce qui l'intéresse, à quoi faire attention, ce qui a été dit.
function blocPassation(r) {
  if (r.type !== "rdv" || r.source === "outlook") return null;
  const p = r.prospectId ? etat.parId.get(r.prospectId) : null;
  const x = Object.assign(passationVide(), r.passation || {});
  const champ = (cle, titre, ph) => {
    const i = h("input", { class: "saisie", value: x[cle] || "", placeholder: ph, "aria-label": titre });
    i.addEventListener("input", plusTard(() => { x[cle] = i.value.trim(); majRdv(r, { passation: Object.assign({}, x) }); }, 500));
    return h("label", { class: "champ" }, h("span", null, titre), i);
  };
  const q = p && etatDe(p).qualif ? Object.values(etatDe(p).qualif).filter((y) => y && y.r) : [];
  return h("div", { class: "bloc passation" }, h("h3", { class: "titre-section" }, "Passation au commercial"),
    champ("interlocuteur", "Interlocuteur au rendez-vous", "Nom et fonction"),
    champ("besoin", "Besoin exprimé", "Ce qui l'intéresse, ce qui déclenche le rendez-vous"),
    champ("attention", "Points d'attention", "Concurrent en place, horaires, documents à apporter"),
    x.objections && x.objections.length ? h("p", { class: "aide" }, "Objections levées à l'appel : " + enListe(x.objections) + ".") : null,
    q.length ? h("dl", { class: "infos" }, q.map((y) => [h("dt", null, y.q), h("dd", null, y.r)])) : null);
}
// Après le rendez-vous, le commercial dit s'il était bien qualifié : la qualité des rendez-vous de chaque appelant en découle.
function blocRetour(r) {
  if (r.type !== "rdv" || r.source === "outlook" || r.source === "import") return null;
  if (r.statut === "prevu" && r.date > aujourdhui()) return null;
  const x = Object.assign({ qualite: "", raisons: [], commentaire: "" }, r.retour || {});
  const enregistrer = (champs) => {
    Object.assign(x, champs);
    majRdv(r, { retour: Object.assign({}, x, { raisons: x.qualite === "bon" ? [] : x.raisons.slice(), par: monNom() || "", le: new Date().toISOString() }) });
  };
  const commentaire = h("input", { class: "saisie", value: x.commentaire || "", placeholder: "Ce qui aurait aidé, en une phrase", "aria-label": "Commentaire du commercial" });
  commentaire.addEventListener("input", plusTard(() => enregistrer({ commentaire: commentaire.value.trim() }), 500));
  return h("section", { class: "etape-rdv retour-rdv" }, h("h3", null, h("i", null, "3"), "Était-il bien qualifié ?"), h("p", { class: "aide" }, "Votre avis va à la personne qui a pris le rendez-vous."),
    h("div", { class: "puces", role: "group", "aria-label": "Qualité du rendez-vous" }, QUALITES_RDV.map(([k, t]) => puce(t, x.qualite === k, () => {
      enregistrer({ qualite: x.qualite === k ? "" : k });
      toast(x.qualite ? "Retour noté : " + t.toLowerCase() + "." : "Retour retiré.");
    }))),
    x.qualite && x.qualite !== "bon" ? h("div", { class: "puces", role: "group", "aria-label": "Ce qui manquait" }, RAISONS_RETOUR.map((t) => puce(t, x.raisons.includes(t), () => {
      basculer(x.raisons, t); enregistrer({});
    }))) : null,
    x.qualite ? h("label", { class: "champ" }, h("span", null, "Commentaire"), commentaire) : null,
    r.retour && r.retour.par ? h("p", { class: "aide" }, "Noté par " + r.retour.par + (r.retour.le ? ", " + ilYa(Date.parse(r.retour.le)) : "") + ".") : null);
}
// La qualité des rendez-vous de chaque appelant, d'après le retour des commerciaux.
function qualiteParAppelant(rdvs) {
  const m = new Map();
  rdvs.forEach((r) => {
    if (!r.retour || !r.retour.qualite) return;
    const n = r.prisPar || "Sans nom", x = m.get(n) || { nom: n, notes: 0, bon: 0, moyen: 0, mauvais: 0, raisons: new Map() };
    x.notes++; x[r.retour.qualite] = (x[r.retour.qualite] || 0) + 1;
    (r.retour.raisons || []).forEach((t) => x.raisons.set(t, (x.raisons.get(t) || 0) + 1));
    m.set(n, x);
  });
  return Array.from(m.values()).sort((a, b) => b.notes - a.notes || b.bon - a.bon);
}
function blocQualiteRdv(rdvs) {
  const l = qualiteParAppelant(rdvs);
  if (!l.length) return null;
  const principale = (x) => { const r = Array.from(x.raisons.entries()).sort((a, b) => b[1] - a[1])[0]; return r ? r[0] : ""; };
  return h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Qualité des rendez-vous"),
    h("p", { class: "aide" }, "D'après le retour des commerciaux, par appelant qui a pris le rendez-vous."),
    h("table", { class: "tableau" }, h("thead", null, h("tr", null, h("th", { scope: "col" }, "Appelant"), h("th", { scope: "col" }, "RDV notés"), h("th", { scope: "col" }, "Bien qualifiés"),
      h("th", { scope: "col" }, "À moitié"), h("th", { scope: "col" }, "Pas qualifiés"), h("th", { scope: "col" }, "Ce qui manque le plus"))),
    h("tbody", null, l.map((x) => h("tr", null, h("th", { scope: "row" }, x.nom), h("td", null, fmt.format(x.notes)), h("td", null, fmt.format(x.bon) + " (" + fmtPct.format(x.bon / x.notes) + ")"),
      h("td", null, fmt.format(x.moyen)), h("td", null, fmt.format(x.mauvais)), h("td", null, principale(x)))))));
}

/* ---------- Les réglages de l'espace : le modèle de copie pour le CRM ---------- */
let reglagesEspace = {};   // clé -> { modele, equipe, maj, par }
async function chargerReglagesEspace() { const r = await stock.lire("reglages-espace"); reglagesEspace = r && typeof r === "object" && !Array.isArray(r) ? r : {}; }
const enregistrerReglagesEspace = plusTard(() => stock.ecrire("reglages-espace", reglagesEspace), 300);
PORTEES.reglage = (cle) => ({ equipe: (reglagesEspace[cle] && reglagesEspace[cle].equipe) || "" });
APPLIQUER.reglage = (cle, d, supprime) => {
  if (supprime) delete reglagesEspace[cle];
  else { const x = reglagesEspace[cle] || {}; Object.keys(d).forEach((k) => { x[k] = d[k]; }); reglagesEspace[cle] = x; }
  enregistrerReglagesEspace();
  recepteur.reglagesEspace = true;
};
function valeursReglage(cle) { return reglagesEspace[cle] ? Object.assign({}, reglagesEspace[cle]) : null; }

const MODELE_CRM_DEFAUT = ["Rendez-vous : {date} à {heure} ({duree})", "Commercial : {commercial}", "Entreprise : {entreprise}", "SIRET : {siret}",
  "Dirigeant : {dirigeant}", "Interlocuteur : {interlocuteur}", "Téléphone : {telephone}", "E-mail : {mail}", "Adresse : {adresse}",
  "Activité : {activite}", "Création : {creation}", "Effectif : {effectif}", "Besoin : {besoin}", "Points d'attention : {attention}",
  "Qualification : {qualification}", "Objections : {objections}", "Note : {note}", "Pris par : {pris_par}"].join("\n");
const CHAMPS_CRM = [["date", "Date"], ["heure", "Heure"], ["duree", "Durée"], ["commercial", "Commercial"], ["entreprise", "Entreprise"], ["enseigne", "Enseigne"],
  ["siret", "SIRET"], ["siren", "SIREN"], ["dirigeant", "Dirigeant"], ["interlocuteur", "Interlocuteur"], ["telephone", "Téléphone"], ["mail", "E-mail"],
  ["adresse", "Adresse"], ["ville", "Ville"], ["activite", "Activité"], ["naf", "Code NAF"], ["creation", "Création"], ["effectif", "Effectif"],
  ["besoin", "Besoin"], ["attention", "Points d'attention"], ["qualification", "Qualification"], ["objections", "Objections"], ["note", "Note"],
  ["pris_par", "Pris par"], ["campagne", "Campagne"], ["pris_le", "Pris le"]];
function modeleCrm() { const x = reglagesEspace.crm; return x && x.modele ? x.modele : MODELE_CRM_DEFAUT; }
// Les valeurs d'un rendez-vous pour le modèle : une ligne dont toutes les valeurs sont vides disparaît.
function valeursCrm(r) {
  const p = r.prospectId ? etat.parId.get(r.prospectId) : null, com = commercialDe(r.commercial), c = r.campagne ? campagneDe(r.campagne) : null;
  const e = p ? etatDe(p) : {}, x = Object.assign(passationVide(), r.passation || {});
  const q = e.qualif ? Object.values(e.qualif).filter((y) => y && y.r).map((y) => y.q + " : " + y.r).join(" ; ") : "";
  const ens = p && p.enseigne && normaliser(p.enseigne) !== normaliser(p.nom) ? p.enseigne : "";
  return {
    date: majuscule(jourTexte(r.date)), heure: heureTexte(minutesDe(r.heure)), duree: dureeTexte(r.duree), commercial: com ? com.nom : "",
    entreprise: p ? p.nom + (ens ? " (enseigne " + ens + ")" : "") : r.titre || "", enseigne: ens, siret: p && p.siret ? p.siret : "", siren: p && p.siren ? p.siren : "",
    dirigeant: p && p.dirigeant ? p.dirigeant + (p.qualite ? ", " + p.qualite.toLowerCase() : "") : "", interlocuteur: x.interlocuteur || (p && p.contact) || "",
    telephone: r.tel || (p && p.tel) || "", mail: (p && p.mail) || "", adresse: r.adresse || [r.cp, r.ville].filter(Boolean).join(" "), ville: r.ville || (p && p.ville) || "",
    activite: p && p.activite ? p.activite + (p.naf ? " (NAF " + p.naf + ")" : "") : "", naf: (p && p.naf) || "",
    creation: p && p.creation ? (p.aVenir ? "démarre le " : "") + dateTexte(p.creation) : "", effectif: (p && p.effectif) || "",
    besoin: x.besoin || "", attention: x.attention || "", qualification: q, objections: x.objections && x.objections.length ? enListe(x.objections) : "", note: r.note || "",
    pris_par: (r.prisPar || "l'équipe") + (c ? ", campagne « " + c.nom + " »" : "") + (r.creeLe ? ", le " + dateTexte(r.creeLe.slice(0, 10)) : ""),
    campagne: c ? c.nom : "", pris_le: r.creeLe ? dateTexte(r.creeLe.slice(0, 10)) : ""
  };
}
function remplirModele(modele, v) {
  return String(modele || "").split("\n").map((ligne) => {
    const cles = Array.from(ligne.matchAll(/\{(\w+)\}/g)).map((m) => m[1]);
    if (cles.length && cles.every((k) => k in v && !v[k])) return null;
    return ligne.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
  }).filter((l) => l !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
function texteCrm(r) { return remplirModele(modeleCrm(), valeursCrm(r)); }
// Un rendez-vous pour l'aperçu : le dernier pris au phoning, sinon un exemple fictif.
function rdvApercuCrm() {
  const l = etat.rdvs.filter((r) => r.type === "rdv" && r.prospectId && etat.parId.get(r.prospectId)).sort((a, b) => String(b.creeLe || "").localeCompare(String(a.creeLe || "")));
  return l[0] || null;
}
const VALEURS_EXEMPLE_CRM = { date: "Jeudi 7 janvier", heure: "10 h 00", duree: "1 h 00", commercial: "Prénom du commercial", entreprise: "Entreprise Exemple (fictive)", enseigne: "",
  siret: "000 000 000 00000", siren: "000 000 000", dirigeant: "Prénom Nom, gérant", interlocuteur: "Prénom Nom", telephone: "02 00 00 00 00", mail: "contact@exemple.fr",
  adresse: "1 rue de l'Exemple 14000 Ville", ville: "Ville", activite: "Activité de l'entreprise (NAF 00.00Z)", naf: "00.00Z", creation: "1 septembre 2026", effectif: "1 ou 2 salariés",
  besoin: "Ce qui l'intéresse", attention: "À préparer", qualification: "Question : réponse", objections: "Pas le temps", note: "Note de l'appel",
  pris_par: "Prénom de l'appelant, campagne « Exemple »", campagne: "Exemple", pris_le: "15 décembre 2026" };
function peutReglerCrm() { return !partageActif() || gereEquipe(null); }
function ouvrirModeleCrm() {
  if ($("#app").hidden) ouvrirApp(false);
  ouvrirSousVue((el) => {
    const peut = peutReglerCrm(), r = rdvApercuCrm();
    const zone = h("textarea", { class: "saisie modele-crm", rows: 14, spellcheck: "false", "aria-label": "Modèle de copie pour le CRM", readonly: peut ? null : true });
    zone.value = modeleCrm();
    const apercu = h("pre", { class: "apercu-crm", "aria-live": "polite" });
    // L'aperçu montre le texte exact qui part dans le presse-papiers.
    const maj = () => { apercu.textContent = remplirModele(zone.value, r ? valeursCrm(r) : VALEURS_EXEMPLE_CRM); };
    zone.addEventListener("input", maj);
    maj();
    const inserer = (texte) => {
      const a = zone.selectionStart, b = zone.selectionEnd;
      zone.setRangeText(texte, a, b, "end");
      zone.focus(); maj();
    };
    const perso = !!(reglagesEspace.crm && reglagesEspace.crm.modele);
    ajouter(el, [h("div", { class: "entete-vue" }, h("h2", null, "Copie pour le CRM"),
      h("p", { class: "aide" }, (peut ? "Le texte que « Copier pour le CRM » prépare pour chaque rendez-vous" + (partageActif() ? ", pour toute l'équipe" : "") + ". "
        : "Le texte que « Copier pour le CRM » prépare : la direction le règle pour toute l'équipe. ")
        + "Les champs entre accolades se remplacent ; une ligne dont tous les champs sont vides disparaît.")),
    peut ? h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Insérer un champ"), h("div", { class: "puces", role: "group", "aria-label": "Champs du rendez-vous" },
      CHAMPS_CRM.map(([k, t]) => puce(t, false, () => inserer("{" + k + "}"))))) : null,
    h("label", { class: "champ" }, h("span", null, "Modèle" + (perso ? "" : " (celui par défaut)")), zone),
    h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, r ? "Aperçu avec le rendez-vous de " + (r.titre || "votre liste") : "Aperçu avec un exemple fictif"), apercu),
    h("div", { class: "actions" },
      peut ? h("button", { class: "btn btn-plein", type: "button", onclick: () => {
        const t = zone.value.replace(/\r/g, "").trim();
        if (!t) { toast("Le modèle est vide : écrivez au moins une ligne, ou reprenez celui par défaut.", "erreur"); return; }
        reglagesEspace.crm = Object.assign({}, reglagesEspace.crm || {}, { modele: t === MODELE_CRM_DEFAUT ? "" : t, equipe: "", maj: new Date().toISOString(), par: monNom() || "" });
        enregistrerReglagesEspace();
        partageNoter("reglage", "crm");
        toast(partageActif() ? "Modèle enregistré pour toute l'équipe." : "Modèle enregistré.");
        rafraichirSousVue();
      } }, "Enregistrer") : null,
      peut && perso ? h("button", { class: "btn", type: "button", onclick: () => { zone.value = MODELE_CRM_DEFAUT; maj(); } }, "Revenir au modèle par défaut") : null,
      h("button", { class: "btn", type: "button", onclick: async () => { toast((await copierTexte(apercu.textContent)) ? "Aperçu copié." : "La copie n'a pas fonctionné.", null); } }, icone("copier"), "Copier l'aperçu"))]);
  }, "modele-crm");
}
