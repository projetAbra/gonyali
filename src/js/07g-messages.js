/* Les messages et les notifications. Un message appartient à un fil : toute la BU, une équipe, ou un prospect (les échanges
   internes à son sujet, du téléprospecteur au commercial). Ils passent par l'espace d'équipe comme le reste : hors réseau, ils
   partent au retour. Les notifications ne se saisissent pas : elles se déduisent de ce que les autres ont fait et qui me concerne.
   Ce qui est lu suit la personne, pas l'appareil : lu au bureau, ce n'est plus à lire sur le téléphone. */

const messages = new Map();        // id -> { le, uid, par, texte, fil, a: [membres prévenus] }
// Ce que j'ai lu : depuis quand je suis là, les notifications vues (clé -> date), jusqu'où j'ai lu chaque fil. « tard » : les
// messages écrits hors réseau, arrivés après que j'ai lu plus récent qu'eux ; propres à l'appareil.
const lusMessages = { depuis: "", vues: {}, fils: {}, tard: {} };
async function chargerMessages() {
  const l = await stock.lire("messages"), x = await stock.lire("messages-lus");
  messages.clear();
  if (Array.isArray(l)) l.forEach(([id, m]) => { if (m && m.texte && m.fil) messages.set(id, m); });
  oublierLus();
  if (x && typeof x === "object") Object.assign(lusMessages, x);
  // Au premier passage, ce qui précède n'est pas une nouveauté.
  if (!lusMessages.depuis) { lusMessages.depuis = new Date().toISOString(); enregistrerLus(); }
  annoncerNotifications();   // ce que l'appareil connaît déjà ne s'annonce pas ; ce qui arrivera, si
}
function oublierLus() { Object.assign(lusMessages, { depuis: "", vues: {}, fils: {}, tard: {} }); }
function valeursLus(cle) { return cle === monId() ? { depuis: lusMessages.depuis, vues: Object.assign({}, lusMessages.vues), fils: Object.assign({}, lusMessages.fils) } : null; }
// Un autre de mes appareils a lu : on réunit les deux, sans rien rendre à lire.
APPLIQUER.lu = (cle, d, supprime) => {
  if (supprime || cle !== monId()) return;
  if (d.depuis && (!lusMessages.depuis || d.depuis < lusMessages.depuis)) lusMessages.depuis = d.depuis;
  Object.assign(lusMessages.vues, d.vues || {});
  Object.entries(d.fils || {}).forEach(([f, le]) => { if (!(lusMessages.fils[f] >= le)) lusMessages.fils[f] = le; });
  recepteur.messages = true;
};
function noterLu() {
  const limite = new Date(Date.now() - 30 * 864e5).toISOString();
  Object.keys(lusMessages.vues).forEach((k) => { if (lusMessages.vues[k] < limite) delete lusMessages.vues[k]; });
  enregistrerLus();
  partageNoter("lu", monId());
  majBadges();
}
const enregistrerMessages = plusTard(() => stock.ecrire("messages", Array.from(messages.entries()).sort((a, b) => (a[1].le < b[1].le ? -1 : 1)).slice(-3000)), 400);
const enregistrerLus = plusTard(() => stock.ecrire("messages-lus", lusMessages), 200);
function valeursMessage(cle) { const m = messages.get(cle); return m ? Object.assign({}, m) : null; }
APPLIQUER.message = (cle, d, supprime) => {
  const avant = messages.get(cle);
  if (supprime) { messages.delete(cle); recepteur.messages = true; return; }
  const m = Object.assign({}, avant || {}, d);
  if (!m.texte || !m.fil) return;
  messages.set(cle, m);
  recepteur.messages = true;
  if (avant || m.uid === monId()) return;
  if (recepteur.premiere) return;
  // Écrit sans réseau, il arrive après la lecture de messages plus récents : il reste à lire.
  if (m.le <= luJusqua(m.fil) && Date.now() - Date.parse(m.le) < 3 * 864e5) { lusMessages.tard[cle] = m.fil; enregistrerLus(); }
  if (me_concerne(m) && Date.now() - Date.parse(m.le) < 36e5) (recepteur.annonces = recepteur.annonces || []).push(m);
};
function apresMessages(r) {
  enregistrerMessages();
  (r.annonces || []).slice(-2).forEach((m) => { if (filAffiche(m.fil)) return; prevenir((m.par || "Un collègue") + " : " + m.texte.slice(0, 90) + (m.texte.length > 90 ? "…" : ""), "Répondre", () => ouvrirFil(m.fil), "message:" + m.fil); });
  majFil();
  recalculer("messages");
}

/* ---------- Les fils ---------- */
function mesFils() {
  if (!partageActif()) return [];
  const moi = membreDe(monId()), l = ["bu"], mes = new Set(equipesGerees().map((e) => e.id).concat(moi && moi.equipe ? [moi.equipe] : []));
  partage.org.equipes.forEach((e) => { if (mes.has(e.id)) l.push("eq:" + e.id); });
  return l;
}
function me_concerne(m) {
  if (m.fil === "bu" || (m.a || []).includes(monId())) return true;
  if (m.fil.startsWith("eq:")) return mesFils().includes(m.fil);
  if (!m.fil.startsWith("p:")) return false;
  const pid = m.fil.slice(2), e = etat.etats[pid] || {};
  if (e.responsable === monId()) return true;
  // Avoir écrit dans le fil, ou y avoir été prévenu, suffit pour voir la suite.
  for (const x of messages.values()) if (x.fil === m.fil && (x.uid === monId() || (x.a || []).includes(monId()))) return true;
  const com = monCommercial();
  return !!com && etat.rdvs.some((r) => r.prospectId === pid && r.commercial === com.id && r.statut !== "annule");
}
function nomFil(fil) {
  if (fil === "bu") return "Toute la BU";
  if (fil.startsWith("eq:")) { const e = partage.org.equipes.find((x) => x.id === fil.slice(3)); return e ? "Équipe de " + e.nom : "Une équipe"; }
  const p = etat.parId.get(fil.slice(2));
  return p ? nomAffiche(p) : "Un prospect";
}
function messagesDuFil(fil) { return Array.from(messages.entries()).filter(([, m]) => m.fil === fil).map(([id, m]) => Object.assign({ id }, m)).sort((a, b) => (a.le < b.le ? -1 : 1)); }
const luJusqua = (fil) => lusMessages.fils[fil] || lusMessages.depuis || "";
function messagesNonLus(fil) {
  if (!partageActif()) return 0;
  let n = 0;
  messages.forEach((m, id) => { if (m.uid !== monId() && (!fil || m.fil === fil) && (m.le > luJusqua(m.fil) || lusMessages.tard[id]) && me_concerne(m)) n++; });
  return n;
}
function marquerLu(fil) {
  const l = messagesDuFil(fil), d = l.length ? l[l.length - 1].le : "", tardifs = Object.keys(lusMessages.tard).filter((id) => lusMessages.tard[id] === fil);
  tardifs.forEach((id) => { delete lusMessages.tard[id]; });
  if (d && d > luJusqua(fil)) { lusMessages.fils[fil] = d; noterLu(); } else if (tardifs.length) { enregistrerLus(); majBadges(); }
}
function envoyerMessage(fil, texte, a) {
  const id = nouvelId("m");
  messages.set(id, { le: new Date(horloge()).toISOString(), uid: monId(), par: monNom() || "", texte: texte.slice(0, 2000), fil, a: a || [] });
  enregistrerMessages();
  partageNoter("message", id);
  planifierEnvoi(true);
  marquerLu(fil);
}
function supprimerMessage(id) { messages.delete(id); enregistrerMessages(); partageSupprimer("message", id); majFil(); }

/* ---------- À l'écran ---------- */
let filOuvert = null;
function quandMessage(iso) { const d = isoLocal(new Date(iso)), t = new Date(iso); return (d === aujourdhui() ? "" : majuscule(jourTexte(d)) + ", ") + heureTexte(t.getHours() * 60 + t.getMinutes()); }
function ouvrirMessages() {
  if (!partageActif()) return;
  ouvrirSousVue((el) => {
    const l = new Map(mesFils().map((f) => [f, null]));
    messages.forEach((m) => { if (!l.has(m.fil) && !me_concerne(m)) return; const x = l.get(m.fil); if (!x || m.le > x.le) l.set(m.fil, m); });
    const fils = Array.from(l.entries()).sort((a, b) => String((b[1] || {}).le || "").localeCompare(String((a[1] || {}).le || "")) || (a[0] === "bu" ? -1 : 1));
    ajouter(el, [h("div", { class: "entete-vue" }, h("h2", null, "Messages"), h("p", { class: "aide" }, "Entre collègues de l'espace. Pour parler d'une entreprise, ouvrez sa fiche, onglet « Échanges » : la discussion y reste. Tout membre de l'espace peut retrouver ce qui s'écrit ici.")),
      h("div", { class: "groupe-liste" }, fils.map(([f, m]) => {
        const n = messagesNonLus(f);
        return h("button", { class: "ligne fil", type: "button", "data-k": "fil:" + f, onclick: () => ouvrirFil(f) }, h("span", { class: "tuile-ic " + (f === "bu" ? "neutre" : f.startsWith("eq:") ? "messages" : "prospects") }, icone(f.startsWith("p:") ? "fiche" : "groupe")),
          h("span", { class: "personne-texte" }, h("b", null, nomFil(f)), h("small", null, m ? (m.uid === monId() ? "Vous" : m.par || "Un collègue") + " : " + m.texte.slice(0, 80) : "Aucun message pour l'instant.")),
          h("span", { class: "fin" }, m ? h("small", null, ilYa(Date.parse(m.le))) : null, n ? h("b", { class: "nombre urgent" }, fmt.format(n)) : null));
      }))]);
  }, "messages");
}
function ouvrirFil(fil) {
  if (fil.startsWith("p:")) { const p = etat.parId.get(fil.slice(2)); if (p) { ouvrirFiche(p, "echanges"); return; } }
  ouvrirSousVue((el) => ajouter(el, [h("div", { class: "entete-vue" }, h("h2", null, nomFil(fil)), h("p", { class: "aide" }, fil === "bu" ? "Vu par tous les membres de l'espace." : "Le fil de l'équipe ; la direction peut aussi le lire.")), blocFil(fil)]), "fil:" + fil);
}
// Le fil : les messages, puis de quoi répondre. Les nouveaux arrivent sans toucher à ce qu'on est en train d'écrire.
function blocFil(fil, o) {
  o = o || {};
  const liste = h("div", { class: "fil-messages", role: "log", "aria-label": "Messages" }), prevenir = new Set();
  const champ = h("textarea", { class: "saisie", rows: 2, maxlength: 2000, "data-k": "message", placeholder: o.invite || "Votre message", "aria-label": "Votre message" });
  const envoi = h("button", { class: "btn btn-plein btn-petit", type: "button", onclick: () => partir() }, "Envoyer");
  const partir = () => { const t = champ.value.trim(); if (!t) { champ.focus(); return; } envoyerMessage(fil, t, Array.from(prevenir)); champ.value = ""; prevenir.clear(); dessinerQui(); majFil(); champ.focus(); };
  champ.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); partir(); } });
  const qui = h("div", { class: "puces defile", role: "group", "aria-label": "Prévenir" });
  const dessinerQui = () => { vider(qui); qui.appendChild(h("span", { class: "aide" }, "Prévenir")); partage.membres.filter((m) => m.id !== monId()).slice(0, 40).forEach((m) => qui.appendChild(puce(m.nom, prevenir.has(m.id), () => { if (prevenir.has(m.id)) prevenir.delete(m.id); else prevenir.add(m.id); dessinerQui(); }))); qui.hidden = partage.membres.length < 2; };
  dessinerQui();
  const zone = h("div", { class: "bloc fil-zone" }, liste, h("div", { class: "fil-saisie" }, champ, h("div", { class: "actions" }, fil.startsWith("p:") ? qui : null, envoi)));
  filOuvert = { fil, liste, vide: o.vide || "Personne n'a encore écrit ici." };
  majFil();
  return zone;
}
const filAffiche = (fil) => !!filOuvert && filOuvert.fil === fil && filOuvert.liste.isConnected && !document.hidden;
function majFil() {
  if (!filOuvert) return;
  if (!filOuvert.liste.isConnected && filOuvert.dessine) { filOuvert = null; return; }
  const l = messagesDuFil(filOuvert.fil), z = filOuvert.liste, bas = !filOuvert.dessine || z.scrollHeight - z.scrollTop - z.clientHeight < 60;
  filOuvert.dessine = true;
  vider(z);
  if (!l.length) z.appendChild(h("p", { class: "aide" }, filOuvert.vide));
  l.forEach((m, i) => {
    const moi = m.uid === monId(), suite = i && l[i - 1].uid === m.uid && Date.parse(m.le) - Date.parse(l[i - 1].le) < 300000;
    z.appendChild(h("div", { class: "message" + (moi ? " moi" : "") + (suite ? " suite" : "") }, moi || suite ? null : h("span", { class: "avatar" }, initiale(m.par)),
      h("div", null, suite ? null : h("small", null, (moi ? "Vous" : m.par || "Un collègue") + ", " + quandMessage(m.le)), h("p", null, m.texte),
        (m.a || []).length ? h("small", null, "Prévenu : " + enListe(m.a.map((u) => (membreDe(u) || {}).nom || "un ancien membre"))) : null,
        moi ? h("button", { class: "lien-discret", type: "button", "aria-label": "Supprimer ce message", onclick: () => supprimerMessage(m.id) }, "Supprimer") : null)));
  });
  if (bas) requestAnimationFrame(() => { z.scrollTop = z.scrollHeight; });
  // Dans un onglet qu'on ne regarde pas, rien n'est lu : ce le sera en y revenant.
  if (!document.hidden) marquerLu(filOuvert.fil);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !appPrete) return;
  if (filOuvert) majFil();
  if (sousVueActuelle && sousVueActuelle.cle === "notifications") rafraichirSousVue();
});

/* ---------- Les notifications ---------- */
function notifications() {
  if (!partageActif()) return [];
  const l = [], moi = monId(), nom = normaliser(monNom()), com = monCommercial(), limite = new Date(Date.now() - 21 * 864e5).toISOString();
  const cestMoi = (x) => !!x && (x === moi || normaliser(x) === nom), ajoute = (cle, le, ic, couleur, titre, detail, fn) => { if (le && le >= limite) l.push({ cle, le, ic, couleur, titre, detail, fn }); };
  etat.rdvs.forEach((r) => {
    if (r.type !== "rdv") return;
    const c = commercialDe(r.commercial);
    if (com && r.commercial === com.id && r.prisPar && !cestMoi(r.prisPar)) ajoute("rdv:" + r.id, r.creeLe, "calendrier", "agenda", r.prisPar + " vous a pris un rendez-vous", titreRdv(r) + ", " + jourTexte(r.date) + " à " + heureTexte(minutesDe(r.heure)), () => ouvrirRdvFiche(r));
    if (!cestMoi(r.prisPar)) return;
    if (r.retour && r.retour.qualite && !cestMoi(r.retour.par)) ajoute("retour:" + r.id + ":" + r.retour.qualite, r.retour.le, "etincelle", r.retour.qualite === "bon" ? "phoning" : "aujourdhui", (r.retour.par || (c && c.nom) || "Le commercial") + (r.retour.qualite === "bon" ? " juge votre rendez-vous bien qualifié" : r.retour.qualite === "moyen" ? " juge votre rendez-vous à moitié qualifié" : " juge votre rendez-vous mal qualifié"),
      titreRdv(r) + ((r.retour.raisons || []).length ? " : " + enListe(r.retour.raisons.map((x) => x.toLowerCase())) : ""), () => ouvrirRdvFiche(r));
    if ((r.resultat === "vendu" || r.resultat === "devis") && !(c && c.membre === moi)) ajoute("resultat:" + r.id + ":" + r.resultat, r.resultatLe, "graphique", r.resultat === "vendu" ? "phoning" : "prospects", r.resultat === "vendu" ? "Votre rendez-vous est devenu une vente" : "Un devis est parti après votre rendez-vous", titreRdv(r) + (r.montant ? ", " + fmtEuros.format(r.montant) : "") + (c ? ", avec " + c.nom : ""), () => ouvrirRdvFiche(r));
  });
  etat.campagnes.forEach((c) => { if (!c.archivee && c.appelants.includes(monNom()) && c.creePar && !cestMoi(c.creePar)) ajoute("campagne:" + c.id, c.creeLe, "telephone", "phoning", c.creePar + " vous confie une campagne", c.nom + ", " + pluriel(c.ids.length, "prospect"), () => ouvrirCampagne(c)); });
  const confies = {};
  for (const id in etat.etats) { const e = etat.etats[id]; if (e.responsable === moi && e.responsableLe && e.responsablePar && !cestMoi(e.responsablePar)) { const k = e.responsablePar + "|" + e.responsableLe.slice(0, 13); (confies[k] = confies[k] || []).push([id, e]); } }
  Object.values(confies).forEach((x) => { x.sort((a, b) => (a[1].responsableLe < b[1].responsableLe ? 1 : -1)); const [id, e] = x[0], p = etat.parId.get(id); if (p) ajoute("confies:" + e.responsablePar + ":" + e.responsableLe, e.responsableLe, "fiche", "prospects", e.responsablePar + " vous confie " + pluriel(x.length, "prospect"), x.length > 1 ? nomAffiche(p) + " et " + pluriel(x.length - 1, "autre") : nomAffiche(p), () => ouvrirFiche(p)); });
  return l.sort((a, b) => (a.le < b.le ? 1 : -1)).slice(0, 60);
}
function postesAConfirmer() { return partageActif() && estGerant() ? partage.membres.filter((m) => m.poste_demande && m.id !== monId() && gereMembre(m) && postesAttribuables().some((p) => p.code === m.poste_demande)) : []; }
const estNouvelle = (x) => x.le >= lusMessages.depuis && !lusMessages.vues[x.cle];
function nonLues() { return notifications().filter(estNouvelle).length + postesAConfirmer().length; }
function marquerVues(l) { const n = l.filter((x) => !lusMessages.vues[x.cle]); if (!n.length) return; n.forEach((x) => { lusMessages.vues[x.cle] = x.le; }); noterLu(); }
// Une notification qui arrive pendant qu'on travaille se dit aussitôt, une seule fois.
let dejaDites = null;
function annoncerNotifications() {
  if (!partageActif()) return;
  const l = notifications().filter(estNouvelle), neuves = dejaDites ? l.filter((x) => !dejaDites.has(x.cle)) : [];
  dejaDites = dejaDites || new Set();
  l.forEach((x) => dejaDites.add(x.cle));
  if (!neuves.length || (sousVueActuelle && sousVueActuelle.cle === "notifications" && !document.hidden)) return;
  const x = neuves[0];
  if (neuves.length > 1) prevenir(pluriel(neuves.length, "nouvelle notification") + " : " + x.titre + "…", "Voir", () => ouvrirNotifications(), "notifications");
  else prevenir(x.titre + " : " + x.detail + ".", "Voir", () => { marquerVues([x]); x.fn(); }, x.cle);
}
// Prévenir même quand Gonyali est dans un autre onglet : seulement si la personne le demande.
function blocSysteme() {
  if (!window.Notification || Notification.permission !== "default") return null;
  return h("div", { class: "alerte bleue" }, icone("cloche"), h("p", null, "Être prévenu aussi quand Gonyali est ouvert dans un autre onglet."),
    h("button", { class: "btn btn-petit", type: "button", onclick: () => { try { Promise.resolve(Notification.requestPermission()).then(() => dessinerSousVue(true)); } catch (e) { /* rien */ } } }, "Activer"));
}
function ouvrirNotifications() {
  const neuves = new Set();
  ouvrirSousVue((el) => {
    const l = notifications(), aConf = postesAConfirmer();
    l.forEach((x) => { if (estNouvelle(x)) neuves.add(x.cle); });
    ajouter(el, [h("div", { class: "entete-vue" }, h("h2", null, "Notifications"), h("p", { class: "aide" }, "Ce que vos collègues ont fait et qui vous concerne, depuis trois semaines.")), blocSysteme(),
      aConf.length ? h("div", { class: "groupe-liste" }, aConf.map((m) => h("button", { class: "ligne notif neuve", type: "button", onclick: () => ouvrirOrganisation() }, h("span", { class: "tuile-ic neutre" }, icone("personne")), h("span", { class: "personne-texte" }, h("b", null, m.nom + " attend la confirmation de son poste"), h("small", null, nomPoste(m.poste_demande))), h("span", { class: "fin" }, icone("chevron"))))) : null,
      l.length ? h("div", { class: "groupe-liste" }, l.map((x) => h("button", { class: "ligne notif" + (neuves.has(x.cle) ? " neuve" : ""), type: "button", onclick: x.fn }, h("span", { class: "tuile-ic " + x.couleur }, icone(x.ic)),
        h("span", { class: "personne-texte" }, h("b", null, x.titre), h("small", null, x.detail)), h("span", { class: "fin" }, h("small", null, ilYa(Date.parse(x.le))))))) : aConf.length ? null : h("p", { class: "aide" }, "Rien de neuf. Un rendez-vous pris pour vous, un retour de commercial, une campagne confiée : tout arrivera ici.")]);
    if (!document.hidden) marquerVues(l);
  }, "notifications");
}
