/* Ce qui fait gagner du temps au téléphone : les coordonnées introuvables cherchées en un geste (Google, Pages Jaunes,
   Google Maps) puis saisies pour toute l'équipe, le script et les questions de qualification d'une campagne, les rappels
   à l'heure prévue, le bilan du jour face à l'objectif, et les heures où l'on joint le mieux. */

/* ---------- Les coordonnées ---------- */
function telFormate(t) {
  let d = chiffres(t);
  if (d.startsWith("0033")) d = "0" + d.slice(4);
  else if (d.startsWith("33") && d.length === 11) d = "0" + d.slice(2);
  if (d.length === 10 && d.startsWith("0")) return d.replace(/(\d{2})(?=\d)/g, "$1 ");
  return String(t || "").trim();
}
// Un numéro au milieu d'un texte collé (« Tél. : 02 31 45 67 89, fax… ») : on garde le premier numéro français.
function extraireTel(texte) {
  const m = String(texte || "").match(/(?:\+33\s?(?:\(0\)\s?)?|0033\s?|\b0)[1-9](?:[\s.\-]?\d{2}){4}/);
  return m ? telFormate(m[0]) : "";
}
function extraireMail(texte) {
  const m = String(texte || "").match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/);
  return m ? m[0].toLowerCase() : "";
}
function domaineDe(site) {
  if (!site) return "";
  try { return new URL(/^https?:/i.test(site) ? site : "https://" + site).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
}
const lienGoogle = (q) => "https://www.google.com/search?q=" + encodeURIComponent(q.replace(/\s+/g, " ").trim());
function recherchesNumero(p) {
  const nom = nomAffiche(p), lieu = p.ville || p.cp || "";
  return [
    { texte: "Google", url: lienGoogle(nom + " " + lieu + " téléphone") },
    { texte: "Pages Jaunes", url: "https://www.pagesjaunes.fr/annuaire/chercherlespros?quoiqui=" + encodeURIComponent(nom) + "&ou=" + encodeURIComponent(p.ville ? p.ville + (p.cp ? " (" + p.cp + ")" : "") : lieu) + "&univers=pagesjaunes" },
    { texte: "Google Maps", url: "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(nom + " " + (p.adresse || lieu)) },
    p.dirigeant ? { texte: "Le dirigeant", url: lienGoogle(p.dirigeant + " " + nom + " " + lieu) } : null
  ].filter(Boolean);
}
function recherchesMail(p) {
  const nom = nomAffiche(p), domaine = domaineDe(p.site);
  return [
    { texte: "Google", url: lienGoogle(nom + " " + (p.ville || "") + " e-mail contact") },
    domaine ? { texte: "Sur son site", url: lienGoogle("site:" + domaine + " contact OR e-mail OR @" + domaine) } : null,
    p.dirigeant ? { texte: "Le dirigeant", url: lienGoogle(p.dirigeant + " " + nom + " e-mail") } : null
  ].filter(Boolean);
}
// Un numéro, un mail ou un interlocuteur trouvé : il va sur la fiche de l'entreprise, pour toute l'équipe.
function changerCoordonnees(p, champs) {
  const modif = [];
  const qui = monNom() ? monNom() : "un membre de l'équipe";
  if (champs.tel !== undefined) { p.tel = champs.tel; p.telManuel = !!champs.tel; p.telFaux = false; modif.push("tel", "telManuel", "telFaux"); }
  if (champs.telFaux) { p.tel = ""; p.telManuel = false; p.telFaux = true; p.source = "Numéro faux signalé par " + qui + " le " + dateTexte(aujourdhui()); modif.push("tel", "telManuel", "telFaux", "source"); }
  if (champs.mail !== undefined) { p.mail = champs.mail; p.mailManuel = !!champs.mail; modif.push("mail", "mailManuel"); }
  if (champs.contact !== undefined) { p.contact = champs.contact; modif.push("contact"); }
  if (champs.tel || champs.mail) { p.source = (champs.tel ? "Numéro" : "Mail") + " trouvé par " + qui + " le " + dateTexte(aujourdhui()); modif.push("source"); }
  noter(p);
  partageNoter("prospect", p.id, Array.from(new Set(modif)));
  enregistrerProspectsPlusTard();
  recalculer("etat");
}
// Le bloc des coordonnées : appeler, écrire, et quand il manque quelque chose, le chercher puis le saisir.
function blocCoordonnees(p, o) {
  o = o || {};
  const el = h("div", { class: "coordonnees" });
  let editer = false;
  const champSaisie = (type, valeur, aide, extraire) => {
    const i = h("input", { class: "saisie", type: type === "mail" ? "email" : "tel", inputmode: type === "mail" ? "email" : "tel", value: valeur || "",
      placeholder: type === "mail" ? "Collez le mail trouvé" : "Collez ou tapez le numéro trouvé", "aria-label": type === "mail" ? "Mail trouvé" : "Numéro trouvé", "data-k": "coord:" + type });
    // Coller une ligne entière (« Tél. : 02 31… ») ne garde que le numéro, ou le mail.
    i.addEventListener("paste", (e) => {
      const t = (e.clipboardData || window.clipboardData).getData("text");
      const x = extraire(t);
      if (x) { e.preventDefault(); i.value = x; }
    });
    return i;
  };
  const enregistrer = (type, i) => {
    const brut = i.value.trim();
    if (type === "tel") {
      const t = extraireTel(brut) || (chiffres(brut).length >= 9 ? telFormate(brut) : "");
      if (!t) { toast("Ce numéro ne ressemble pas à un numéro de téléphone.", "erreur"); i.focus(); return; }
      changerCoordonnees(p, { tel: t });
      toast("Numéro ajouté à la fiche" + (partageActif() ? ", visible par toute l'équipe." : "."));
    } else {
      const m = extraireMail(brut);
      if (!m) { toast("Ce mail ne ressemble pas à une adresse e-mail.", "erreur"); i.focus(); return; }
      changerCoordonnees(p, { mail: m });
      toast("Mail ajouté à la fiche" + (partageActif() ? ", visible par toute l'équipe." : "."));
    }
    editer = false;
    dessiner();
    if (o.apres) o.apres();
  };
  const formulaire = (type, aide) => {
    const i = champSaisie(type, type === "tel" ? (editer ? p.tel : "") : (editer ? p.mail : ""), aide, type === "tel" ? extraireTel : extraireMail);
    i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); enregistrer(type, i); } });
    return h("div", { class: "coord-saisie" }, i, h("button", { class: "btn btn-petit", type: "button", onclick: () => enregistrer(type, i) }, "Enregistrer"));
  };
  const liens = (l) => h("div", { class: "coord-liens" }, l.map((x) => h("a", { class: "btn btn-petit", href: x.url, target: "_blank", rel: "noopener" }, icone("recherche"), x.texte)));
  function dessiner() {
    vider(el);
    // Le téléphone.
    if (p.tel && !editer) {
      el.appendChild(h("div", { class: "coord-ligne" },
        h("a", { class: "btn btn-plein " + (o.grand ? "tel" : "btn-petit"), href: "tel:" + p.tel.replace(/[^\d+]/g, ""), onclick: (ev) => ev.stopPropagation() }, icone("telephone"), p.tel),
        h("button", { class: "btn btn-petit btn-texte", type: "button", onclick: () => { editer = true; dessiner(); } }, "Corriger"),
        h("button", { class: "btn btn-petit btn-texte", type: "button", onclick: () => { changerCoordonnees(p, { telFaux: true }); toast("Numéro retiré de la fiche. Cherchez-en un autre."); dessiner(); if (o.apres) o.apres(); } }, "Numéro faux")));
    } else {
      ajouter(el, [h("p", { class: "aide" }, editer ? "Le bon numéro :" : p.telFaux ? "Le numéro connu était faux. Cherchez-en un autre, puis collez-le ici." : "Pas encore de numéro. Cherchez-le, puis collez-le ici."),
        liens(recherchesNumero(p)), formulaire("tel")]);
    }
    // Le mail.
    if (p.mail) el.appendChild(h("div", { class: "coord-ligne" }, h("a", { class: "btn btn-petit", href: "mailto:" + p.mail }, icone("mail"), p.mail)));
    else if (o.mail !== false) {
      const d = h("details", { class: "coord-plus" }, h("summary", null, "Chercher le mail"), liens(recherchesMail(p)), formulaire("mail"));
      el.appendChild(d);
    }
    // L'interlocuteur à demander.
    if (o.contact !== false) {
      const c = h("input", { class: "saisie", value: p.contact || "", placeholder: "Le nom ou le rôle de la personne à demander", "aria-label": "Interlocuteur", "data-k": "coord:contact" });
      c.addEventListener("change", () => { const v = c.value.trim(); if (v !== (p.contact || "")) changerCoordonnees(p, { contact: v }); });
      el.appendChild(h("label", { class: "champ" }, h("span", null, "Interlocuteur"), c));
    }
  }
  dessiner();
  return el;
}

/* ---------- Le script et les questions de qualification ---------- */
const MODELES_CAMPAGNE = [
  { nom: "Découverte télécom", script: "Bonjour, {prenom} à l'appareil. Je vous appelle car {entreprise} s'est installée récemment à {ville} : félicitations !\nNous accompagnons les nouvelles entreprises du secteur sur leur téléphonie et leur internet. Auriez-vous deux minutes pour que je vous pose quelques questions ?\nObjectif : un rendez-vous de 30 minutes avec le conseiller du secteur.",
    questions: [{ texte: "Opérateur actuel", choix: [] }, { texte: "Fin d'engagement", choix: [] }, { texte: "Lignes mobiles", choix: ["Aucune", "1", "2 à 5", "Plus de 5"] },
      { texte: "Accès internet", choix: ["Fibre", "ADSL ou VDSL", "4G ou 5G", "Ne sait pas"] }, { texte: "Interlocuteur décisionnaire", choix: ["Oui", "Non"] }] },
  { nom: "Prise de rendez-vous simple", script: "Bonjour, {prenom} à l'appareil. Je souhaiterais parler à {dirigeant}.\nJe vous propose un court rendez-vous pour vous présenter ce que nous faisons pour les entreprises de {ville}.",
    questions: [{ texte: "Besoin exprimé", choix: [] }, { texte: "Meilleur moment pour rappeler", choix: ["Matin", "Midi", "Après-midi", "Fin de journée"] }] }
];
function scriptPersonnalise(texte, p, qui) {
  const v = { prenom: qui || monNom() || "", entreprise: nomAffiche(p), dirigeant: p.dirigeant || "le dirigeant", ville: p.ville || "votre commune", contact: p.contact || p.dirigeant || "votre interlocuteur" };
  return String(texte || "").replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
}
function idQuestion(q, i) { return q.id || "q" + i + "-" + normaliser(q.texte).replace(/[^a-z0-9]+/g, "-").slice(0, 24); }
// Les réponses vont dans l'état de l'entreprise avec leur question : la fiche les montre même sans la campagne.
function blocQualification(p, c) {
  const qs = (c && c.questions) || [];
  if (!qs.length) return null;
  const rep = Object.assign({}, etatDe(p).qualif || {});
  const enregistrer = plusTard(() => changerEtat(p, { qualif: Object.assign({}, rep) }), 400);
  const poser = (id, texte, valeur) => {
    if (valeur) rep[id] = { q: texte, r: valeur, par: monNom(), le: new Date().toISOString() }; else delete rep[id];
    enregistrer();
  };
  return h("div", { class: "bloc qualification" }, h("h3", { class: "titre-section" }, "Qualification"),
    h("div", { class: "questions" }, qs.map((q, i) => {
      const id = idQuestion(q, i), actuelle = rep[id] ? rep[id].r : "";
      if (q.choix && q.choix.length) {
        const groupe = h("div", { class: "puces", role: "group", "aria-label": q.texte });
        const dessiner = (val) => {
          vider(groupe);
          q.choix.forEach((x) => groupe.appendChild(puce(x, val === x, () => { const v = rep[id] && rep[id].r === x ? "" : x; poser(id, q.texte, v); dessiner(v); })));
        };
        dessiner(actuelle);
        return h("div", { class: "question" }, h("span", null, q.texte), groupe);
      }
      const i_ = h("input", { class: "saisie", value: actuelle, "aria-label": q.texte, "data-k": "q:" + id });
      i_.addEventListener("input", () => poser(id, q.texte, i_.value.trim()));
      return h("label", { class: "question" }, h("span", null, q.texte), i_);
    })));
}
function blocReponses(e) {
  const r = e.qualif ? Object.values(e.qualif).filter((x) => x && x.r) : [];
  if (!r.length) return null;
  return h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, "Qualification"),
    h("dl", { class: "infos" }, r.map((x) => [h("dt", null, x.q), h("dd", null, x.r + (x.par ? " (" + x.par + ")" : ""))])));
}
function blocScript(p, c, qui) {
  if (!c || !c.script) return null;
  return h("details", { class: "script", open: window.innerWidth > 1000 ? "" : null }, h("summary", null, icone("script"), "Script d'appel"),
    h("div", { class: "script-texte" }, scriptPersonnalise(c.script, p, qui).split("\n").filter((l) => l.trim()).map((l) => h("p", null, l))));
}

/* ---------- Le bilan du jour d'un appelant ---------- */
function bilanDuJour(nom, uid) {
  const auj = aujourdhui(), b = { appels: 0, joints: 0, rdv: 0 };
  for (const id in etat.etats) {
    for (const a of etat.etats[id].appels || []) {
      if (a.importe || !a.le || isoLocal(new Date(a.le)) !== auj) continue;
      const lui = uid ? a.uid === uid || (!a.uid && a.par === nom) : a.par === nom;
      if (!lui) continue;
      b.appels++;
      if (JOINTS.includes(a.issue)) b.joints++;
      if (a.issue === "rdv") b.rdv++;
    }
  }
  return b;
}

/* ---------- Les heures où l'on joint le mieux ---------- */
function heuresJoignables(appels) {
  const l = [];
  for (let k = 8; k <= 19; k++) l.push({ h: k, n: 0, joints: 0 });
  appels.forEach((a) => {
    if (a.importe || !a.le) return;
    const d = new Date(a.le), x = l.find((y) => y.h === d.getHours());
    if (!x) return;
    x.n++;
    if (JOINTS.includes(a.issue)) x.joints++;
  });
  return l;
}
function blocHeures(appels, titre) {
  const l = heuresJoignables(appels), total = l.reduce((s, x) => s + x.n, 0);
  if (total < 20) return h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, titre || "Les meilleures heures"),
    h("p", { class: "aide" }, "Encore " + pluriel(20 - total, "appel", "appels") + " et Gonyali montre à quelle heure on joint le mieux."));
  const avecAssez = l.filter((x) => x.n >= 5);
  const meilleur = avecAssez.slice().sort((a, b) => b.joints / b.n - a.joints / a.n)[0];
  const max = Math.max(...avecAssez.map((x) => x.joints / x.n), .01);
  return h("div", { class: "bloc" }, h("h3", { class: "titre-section" }, titre || "Les meilleures heures"),
    meilleur ? h("p", { class: "aide" }, "On joint le mieux entre " + meilleur.h + " h et " + (meilleur.h + 1) + " h : " + fmtPct.format(meilleur.joints / meilleur.n) + " des appels aboutissent.") : null,
    h("div", { class: "heures", role: "img", "aria-label": fr(l.filter((x) => x.n).map((x) => x.h + " h : " + fmtPct.format(x.joints / x.n) + " de " + x.n + " appels").join(", ")) },
      l.map((x) => h("div", { class: "heure" + (meilleur && x.h === meilleur.h ? " meilleure" : "") + (x.n < 5 ? " peu" : "") },
        h("i", { style: { transform: "scaleY(" + (x.n >= 5 ? Math.max(.04, (x.joints / x.n) / max) : x.n ? .08 : .02) + ")" } }), h("small", null, String(x.h))))));
}
function tousLesAppels(filtre) {
  const l = [];
  for (const id in etat.etats) for (const a of etat.etats[id].appels || []) if (!filtre || filtre(a, id)) l.push(a);
  return l;
}

/* ---------- Les rappels à l'heure prévue ---------- */
const rappelsSignales = new Set();
function demanderNotifications() {
  try { if (window.Notification && Notification.permission === "default") Notification.requestPermission(); } catch (e) { /* rien */ }
}
// Le dire tout de suite : dans l'outil et, s'il est en arrière-plan, par une notification du système quand la personne l'a permis.
function prevenir(texte, bouton, fn, cle) {
  toast(texte, null, { texte: bouton, fn });
  try {
    if (!window.Notification || Notification.permission !== "granted" || document.visibilityState === "visible") return;
    const n = new Notification(NOM_OUTIL, { body: fr(texte), tag: cle });
    n.onclick = () => { window.focus(); fn(); n.close(); };
  } catch (er) { /* un navigateur qui ne sait pas les créer d'ici */ }
}
// Un rappel est le mien : je suis le dernier à avoir appelé l'entreprise, ou elle est dans ma liste.
function rappelPourMoi(p, e) {
  if (!partageActif()) return true;
  const der = (e.appels || []).slice(-1)[0];
  if (der) return der.uid === monId() || (!der.uid && der.par === monNom());
  return etat.campagnes.some((c) => ensembleCampagne(c).has(p.id) && (c.attribution[p.id] || "") === monNom());
}
function verifierRappels() {
  const auj = aujourdhui(), m = maintenantMinutes();
  for (const p of etat.prospects) {
    const e = etat.etats[p.id];
    if (!e || e.statut !== "rappeler" || e.rappel !== auj || !e.rappelHeure) continue;
    const t = minutesDe(e.rappelHeure);
    if (t === null || t > m + 1 || t < m - 15) continue;
    const cle = p.id + "|" + e.rappel + "|" + e.rappelHeure;
    if (rappelsSignales.has(cle) || !rappelPourMoi(p, e) || verrouDe(p.id)) continue;
    rappelsSignales.add(cle);
    const texte = "Rappel prévu à " + heureTexte(t) + " : " + nomAffiche(p) + (p.contact ? ", demander " + p.contact : "") + ".";
    prevenir(texte, "Appeler", () => modeAppels([p], { titre: "Rappel de " + heureTexte(t), campagnePour: () => campagneDuProspect(p) }), cle);
  }
}
function preparerRappels() { setInterval(() => { if (appPrete && !etat.exemple) verifierRappels(); }, 30000); }

/* ---------- Modifier une campagne ---------- */
function editeurQuestions(questions) {
  const l = questions.map((q) => ({ texte: q.texte, choix: (q.choix || []).join(", "), id: q.id }));
  const el = h("div", { style: { display: "grid", gap: "8px" } });
  const dessiner = () => {
    vider(el);
    l.forEach((q, i) => {
      const t = h("input", { class: "saisie", value: q.texte, placeholder: "La question", "aria-label": "Question " + (i + 1) });
      t.addEventListener("input", () => { q.texte = t.value; });
      const c = h("input", { class: "saisie", value: q.choix, placeholder: "Réponses proposées, séparées par des virgules (vide : réponse libre)", "aria-label": "Réponses de la question " + (i + 1) });
      c.addEventListener("input", () => { q.choix = c.value; });
      el.appendChild(h("div", { class: "question-edition" }, h("div", { style: { display: "flex", gap: "8px" } }, t,
        h("button", { class: "btn btn-rond btn-texte btn-danger", type: "button", "aria-label": "Retirer la question " + (i + 1), onclick: () => { l.splice(i, 1); dessiner(); } }, icone("poubelle"))), c));
    });
    el.appendChild(h("button", { class: "btn btn-petit", type: "button", onclick: () => { l.push({ texte: "", choix: "" }); dessiner(); const x = $$("input[aria-label^='Question']", el); if (x.length) x[x.length - 1].focus(); } }, icone("plus"), "Ajouter une question"));
  };
  dessiner();
  return { el, valeur: () => l.filter((q) => q.texte.trim()).map((q, i) => ({ id: q.id || idQuestion(q, i), texte: q.texte.trim(), choix: q.choix.split(/[,;]/).map((x) => x.trim()).filter(Boolean) })),
    remplacer: (qs) => { l.length = 0; qs.forEach((q) => l.push({ texte: q.texte, choix: (q.choix || []).join(", ") })); dessiner(); } };
}
function blocModeles(script, questions) {
  return h("div", { class: "puces" }, h("span", { class: "aide" }, "Partir d'un modèle :"), MODELES_CAMPAGNE.map((m) => puce(m.nom, false, () => {
    script.value = m.script; questions.remplacer(m.questions);
    toast("Modèle « " + m.nom + " » repris : adaptez-le à votre offre.");
  })));
}
// Les appelants proposés : les téléprospecteurs d'abord, puis les membres de l'équipe, puis les autres.
function membresPossibles(equipe) {
  if (!partage.espace) return etat.equipe.appelants.slice();
  const rang = (m) => (m.poste === "teleprospecteur" ? 0 : 2) + (equipe && m.equipe === equipe ? 0 : 1);
  return partage.membres.slice().sort((a, b) => rang(a) - rang(b) || String(a.nom).localeCompare(String(b.nom), "fr")).map((m) => m.nom).filter(Boolean);
}
async function modifierCampagne(c) {
  if (reserveEncadrement("Modifier une campagne")) return;
  if (!gereEquipe(c.equipe || null)) { toast("Cette campagne est gérée par l'encadrement de l'équipe « " + nomEquipe(c.equipe) + " ».", "erreur"); return; }
  const equipes = partageActif() ? equipesGerees() : [], bu = monNiveau() === "bu";
  const choixEquipe = equipes.length ? h("select", { class: "saisie", "aria-label": "Équipe de la campagne" },
    bu ? h("option", { value: "", selected: !c.equipe || null }, "Toute la BU") : null,
    equipes.map((e) => h("option", { value: e.id, selected: e.id === c.equipe || null }, e.nom))) : null;
  const nom = h("input", { class: "saisie", value: c.nom, "aria-label": "Nom de la campagne" });
  const objectif = h("input", { class: "saisie", type: "number", min: 0, step: 1, value: c.objectif || 0, "aria-label": "Rendez-vous visés" });
  const parJour = h("input", { class: "saisie", type: "number", min: 0, step: 5, value: c.objectifAppels || 0, "aria-label": "Appels par jour et par appelant" });
  const appelants = h("input", { class: "saisie", value: c.appelants.join(", "), "aria-label": "Appelants" });
  const script = h("textarea", { class: "saisie", rows: 5, "aria-label": "Script d'appel", placeholder: "Le fil de l'appel. {prenom}, {entreprise}, {dirigeant} et {ville} se remplacent tout seuls." });
  script.value = c.script || "";
  const questions = editeurQuestions(c.questions || []);
  const objections = editeurObjections(objectionsDe(c));
  const nouveaux = etat.selection.filter((p) => !ensembleCampagne(c).has(p.id) && !ISSUES_FINALES.includes(etatDe(p).statut) && !exclu(p) && p.tel);
  const ajout = h("input", { type: "checkbox" });
  const rerepartir = h("input", { type: "checkbox" });
  const ok = await dialogue("Modifier la campagne", h("div", { style: { display: "grid", gap: "14px" } },
    h("label", { class: "champ" }, h("span", null, "Nom"), nom),
    choixEquipe ? h("label", { class: "champ" }, h("span", null, "Équipe"), choixEquipe) : null,
    h("div", { class: "rangee" }, h("label", { class: "champ" }, h("span", null, "Rendez-vous visés"), objectif), h("label", { class: "champ" }, h("span", null, "Appels par jour et par appelant"), parJour)),
    h("label", { class: "champ" }, h("span", null, "Appelants"), appelants),
    c.facon !== "partagee" ? h("label", { class: "ligne", style: { padding: "0" } }, rerepartir, h("span", null, "Répartir à nouveau les prospects jamais appelés entre ces appelants")) : null,
    nouveaux.length ? h("label", { class: "ligne", style: { padding: "0" } }, ajout, h("span", null, "Ajouter les " + pluriel(nouveaux.length, "prospect", "prospects") + " de la sélection actuelle qui n'y sont pas encore (avec téléphone)")) : null,
    h("div", { class: "champ" }, h("span", null, "Script d'appel"), blocModeles(script, questions), script),
    h("div", { class: "champ" }, h("span", null, "Questions de qualification"), questions.el),
    h("div", { class: "champ" }, h("span", null, "Objections et réponses"), objections.el)),
    [{ texte: "Annuler", valeur: false }, { texte: "Enregistrer", valeur: true, classe: "btn-plein", verifier: () => (!nom.value.trim() ? "Donnez un nom à la campagne." : null) }]);
  if (!ok) return;
  const qui = appelants.value.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).filter((x, i, l) => l.indexOf(x) === i);
  const champs = { nom: nom.value.trim(), objectif: Math.max(0, Number(objectif.value) || 0), objectifAppels: Math.max(0, Number(parJour.value) || 0), appelants: qui,
    script: script.value.trim(), questions: questions.valeur(), objections: objections.valeur() };
  if (choixEquipe && choixEquipe.value !== (c.equipe || "")) champs.equipe = choixEquipe.value;
  if (ajout.checked && nouveaux.length) {
    champs.ids = c.ids.concat(nouveaux.map((p) => p.id));
    champs.attribution = Object.assign({}, c.attribution, repartir(nouveaux, qui, qui.length > 1 ? c.facon : "partagee"));
  }
  if (rerepartir.checked && qui.length) {
    const jamais = (champs.ids || c.ids).map((id) => etat.parId.get(id)).filter((p) => p && !appelsDans(etatDe(p), c).length && !ISSUES_FINALES.includes(etatDe(p).statut));
    champs.attribution = Object.assign({}, champs.attribution || c.attribution, repartir(jamais, qui, qui.length > 1 ? c.facon : "partagee"));
  }
  const avant = etat.equipe.appelants.length;
  qui.forEach((a) => { if (!etat.equipe.appelants.includes(a)) etat.equipe.appelants.push(a); });
  if (etat.equipe.appelants.length !== avant) { partageNoter("equipe", "appelants"); enregistrerAgenda(); }
  majCampagne(c, champs);
  toast("Campagne enregistrée.");
}
