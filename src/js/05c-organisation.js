/* L'organisation de l'espace : les régions, les équipes et leurs membres, les postes et les directeurs régionaux.
   Tout le monde voit l'organisation ; chacun règle ce qui est à son niveau : la direction BU tout l'espace,
   un directeur régional les équipes de ses régions, un manager son équipe. Le serveur applique les mêmes règles.
   Le périmètre choisit ce que montrent les prospects, le phoning, l'agenda et le pilotage : toute la BU, une région,
   une équipe. Les prospects suivent en plus le périmètre géographique de chaque équipe (05d-perimetres.js). */

/* ---------- Le périmètre ---------- */
const perimetre = { cle: "" };   // « bu », « r:* » (mes régions), « r:<id> », « e:<id> » ; vide : celui par défaut
function perimetresPossibles() {
  if (!partageActif()) return [];
  const n = monNiveau(), l = [], org = partage.org;
  const equipesDe = (r) => org.equipes.filter((e) => e.region === r);
  if (n === "bu") {
    l.push({ cle: "bu", nom: "Toute la BU" });
    org.regions.forEach((r) => { l.push({ cle: "r:" + r.id, nom: r.nom, groupe: "Régions" }); });
    org.equipes.forEach((e) => l.push({ cle: "e:" + e.id, nom: e.nom + (regionOrg(e.region) ? ", " + regionOrg(e.region).nom : ""), groupe: "Équipes" }));
  } else if (n === "region") {
    const mes = org.regions.filter((r) => mesRegions().includes(r.id));
    if (mes.length > 1) l.push({ cle: "r:*", nom: "Mes régions" });
    mes.forEach((r) => l.push({ cle: "r:" + r.id, nom: r.nom, groupe: mes.length > 1 ? "Régions" : "" }));
    mes.forEach((r) => equipesDe(r.id).forEach((e) => l.push({ cle: "e:" + e.id, nom: e.nom, groupe: "Équipes" })));
  } else if (n === "equipe" && equipeOrg(partage.espace.equipe)) {
    l.push({ cle: "e:" + partage.espace.equipe, nom: nomEquipe(partage.espace.equipe) });
  }
  return l;
}
// Le périmètre en cours : les équipes qu'il couvre (null : toutes) et les membres qu'il couvre (null : tous).
function perimetreActuel() {
  const possibles = perimetresPossibles();
  if (!possibles.length) return { cle: partageActif() ? "moi" : "bu", nom: partageActif() ? "Vous" : "Cet appareil", equipes: null, membres: null, tout: !partageActif() };
  const choisi = possibles.find((p) => p.cle === perimetre.cle) || possibles[0];
  let equipes = null;
  if (choisi.cle === "r:*") equipes = new Set(partage.org.equipes.filter((e) => mesRegions().includes(e.region)).map((e) => e.id));
  else if (choisi.cle.indexOf("r:") === 0) equipes = new Set(partage.org.equipes.filter((e) => e.region === choisi.cle.slice(2)).map((e) => e.id));
  else if (choisi.cle.indexOf("e:") === 0) equipes = new Set([choisi.cle.slice(2)]);
  const membres = equipes ? new Set(partage.membres.filter((m) => m.equipe && equipes.has(m.equipe)).map((m) => m.id)) : null;
  return { cle: choisi.cle, nom: choisi.nom, equipes, membres, tout: !equipes };
}
function choisirPerimetre(cle) {
  perimetre.cle = cle;
  stock.ecrire("perimetre", cle);
  agendaUi.dessine = "";
  majSelectionPerimetre();
  cadrerPerimetre();
  recalculer("perimetre");
}
// Le choix du périmètre, en tête des espaces qui en dépendent : seulement s'il y a plusieurs possibilités.
function selecteurPerimetre() {
  const l = perimetresPossibles();
  if (l.length < 2) return null;
  const actuel = perimetreActuel().cle;
  const groupes = [];
  l.forEach((p) => { const g = groupes.find((x) => x.nom === (p.groupe || "")); if (g) g.l.push(p); else groupes.push({ nom: p.groupe || "", l: [p] }); });
  const opt = (p) => h("option", { value: p.cle, selected: p.cle === actuel || null }, p.nom);
  const sel = h("select", { class: "saisie select-perimetre", "aria-label": "Périmètre", onchange: (ev) => choisirPerimetre(ev.target.value) },
    groupes.map((g) => (g.nom ? h("optgroup", { label: g.nom }, g.l.map(opt)) : g.l.map(opt))));
  return h("label", { class: "perimetre" }, icone("groupe"), sel);
}
// Ce qui entre dans le périmètre.
function membreDuPerimetre(q, uid, nom) {
  if (!q.membres) return true;
  if (uid) return q.membres.has(uid);
  const m = nom ? membreDe(nom) : null;
  return !!(m && q.membres.has(m.id));
}
function campagneDuPerimetre(c, q) {
  q = q || perimetreActuel();
  if (q.tout) return true;
  if (c.equipe && q.equipes.has(c.equipe)) return true;
  return c.appelants.some((a) => membreDuPerimetre(q, "", a));
}
function commercialDuPerimetre(c, q) {
  q = q || perimetreActuel();
  return q.tout || membreDuPerimetre(q, c.membre || "", c.nom);
}
function appelDuPerimetre(a, q) { return q.tout || membreDuPerimetre(q, a.uid || "", a.par || ""); }
function rdvDuPerimetre(r, q) {
  if (q.tout) return true;
  const c = commercialDe(r.commercial);
  return (c && commercialDuPerimetre(c, q)) || membreDuPerimetre(q, "", r.prisPar || "");
}

/* ---------- Les invitations d'une équipe ---------- */
// Un lien d'invitation peut porter une équipe : la personne qui le suit y entre en arrivant.
let equipeInvitation = "";
function lienEquipe(code, equipe) { return lienInvitation(code) + (equipe ? "&equipe=" + equipe : ""); }
async function rejoindreEquipeInvitee() {
  const e = equipeInvitation;
  equipeInvitation = "";
  if (!e || !partageActif() || partage.espace.equipe) return;
  try {
    await appelRpc("choisir_mon_equipe", { p_espace: partage.espace.id, p_equipe: e });
    await actualiserMembres();
    toast("Vous êtes dans l'équipe « " + nomEquipe(e) + " ».");
  } catch (er) { toast("L'équipe de l'invitation n'a pas pu être rejointe : votre encadrement vous y placera.", "erreur"); }
}

/* ---------- La fenêtre de l'organisation ---------- */
async function rpcOrganisation(nom, params, succes) {
  // La liste se redessine après le changement : le choix qui vient de servir rend la main.
  const actif = document.activeElement;
  if (actif && $("#sous-vue").contains(actif)) actif.blur();
  try {
    const r = await appelRpc(nom, Object.assign({ p_espace: partage.espace.id }, params));
    await actualiserMembres();
    if (succes) toast(succes);
    rafraichirSousVue();
    return r === null || r === undefined ? true : r;
  } catch (e) { toast(e.message || "Le changement n'a pas pu se faire.", "erreur"); rafraichirSousVue(); return false; }
}
async function demanderNom(titre, valeur, libelle) {
  const champ = h("input", { class: "saisie", value: valeur || "", maxlength: 60, "aria-label": libelle });
  const ok = await dialogue(titre, h("label", { class: "champ" }, h("span", null, libelle), champ),
    [{ texte: "Annuler", valeur: false }, { texte: "Enregistrer", valeur: true, classe: "btn-plein", verifier: () => (champ.value.trim() ? null : "Indiquez un nom.") }]);
  return ok ? champ.value.trim() : "";
}
// Les postes qu'on peut attribuer à son niveau.
function postesAttribuables() {
  const n = monNiveau();
  if (n === "bu") return POSTES;
  if (n === "region") return POSTES.filter((p) => p.code !== "directeur_bu" && p.code !== "directeur_regional");
  if (n === "equipe") return POSTES.filter((p) => !p.gerant);
  return [];
}
function ouvrirOrganisation() {
  if (!partageActif()) { ouvrirEspace(); return; }
  if ($("#app").hidden) ouvrirApp(false);
  ouvrirSousVue((el) => {
    const n = monNiveau(), org = partage.org;
    const rang = (m) => { const i = POSTES.findIndex((p) => p.code === m.poste); return i < 0 ? 99 : i; };
    const tri = (l) => l.slice().sort((a, b) => rang(a) - rang(b) || String(a.nom).localeCompare(String(b.nom), "fr"));
    const niveauTexte = n === "bu" ? "Vous gérez tout l'espace."
      : n === "region" ? (mesRegions().length ? "Vous gérez les équipes de " + enListe(mesRegions().map((r) => (regionOrg(r) || { nom: "?" }).nom)) + "." : "Aucune région ne vous est encore confiée : la direction BU vous les attribue.")
        : n === "equipe" ? (partage.espace.equipe ? "Vous gérez l'équipe « " + nomEquipe(partage.espace.equipe) + " »." : "Vous n'êtes pas encore dans une équipe : votre direction vous y place.")
          : "L'organisation se règle avec votre encadrement.";
    ajouter(el, h("div", { class: "entete-vue" }, h("h2", null, "Organisation"),
      h("p", { class: "aide" }, "Les régions, les équipes et les postes de l'espace « " + partage.espace.nom + " ». " + niveauTexte)));
    // Un membre : son poste, son équipe, selon ce qu'on peut régler.
    const ligneMembre = (m) => {
      const moi = m.id === monId(), gere = gereMembre(m) || (moi && n === "bu");
      const controles = [];
      if (gere && !moi) {
        const permis = postesAttribuables();
        const sel = h("select", { class: "saisie select-poste", "aria-label": "Poste de " + m.nom },
          h("option", { value: "", selected: !m.poste || null }, "Poste à préciser"),
          permis.map((p) => h("option", { value: p.code, selected: p.code === m.poste || null }, p.nom)),
          m.poste && !permis.some((p) => p.code === m.poste) ? h("option", { value: m.poste, selected: true, disabled: true }, nomPoste(m.poste)) : null);
        sel.addEventListener("change", () => rpcOrganisation("changer_poste", { p_utilisateur: m.id, p_poste: sel.value || null }, m.nom + " : " + nomPoste(sel.value) + "."));
        controles.push(sel);
      }
      if (gere) {
        const equipes = n === "bu" ? org.equipes : equipesGerees();
        const sel = h("select", { class: "saisie select-poste", "aria-label": "Équipe de " + m.nom },
          h("option", { value: "", selected: !m.equipe || null }, "Sans équipe"),
          equipes.map((e) => h("option", { value: e.id, selected: e.id === m.equipe || null }, e.nom)));
        sel.addEventListener("change", () => rpcOrganisation("placer_membre", { p_utilisateur: m.id, p_equipe: sel.value || null },
          sel.value ? m.nom + " rejoint l'équipe « " + nomEquipe(sel.value) + " »." : m.nom + " n'a plus d'équipe."));
        controles.push(sel);
      }
      const demande = m.poste_demande && gere && !moi && postesAttribuables().some((p) => p.code === m.poste_demande)
        ? h("span", { class: "demande-poste" }, h("span", null, "Demande : " + nomPoste(m.poste_demande)),
          h("button", { class: "btn btn-petit btn-plein", type: "button", onclick: () => rpcOrganisation("changer_poste", { p_utilisateur: m.id, p_poste: m.poste_demande }, m.nom + " : " + nomPoste(m.poste_demande) + ".") }, "Confirmer"),
          h("button", { class: "btn btn-petit", type: "button", onclick: () => rpcOrganisation("changer_poste", { p_utilisateur: m.id, p_poste: m.poste || null }, "Demande de " + m.nom + " refusée.") }, "Refuser"))
        : m.poste_demande ? h("span", { class: "aide" }, "Demande en attente : " + nomPoste(m.poste_demande)) : null;
      // L'administration de l'espace (rôle, mot de passe) et le retrait : la direction.
      const plus = [];
      if (!moi && estAdmin()) plus.push([m.role === "admin" ? "membre" : "admin", m.role === "admin" ? "Retirer l'administration" : "Nommer administrateur"], ["mdp", "Remettre un mot de passe"]);
      if (!moi && (estAdmin() || ((n === "bu" || n === "region") && gereMembre(m)))) plus.push(["retirer", "Retirer de l'espace"]);
      const gerer = plus.length ? h("select", { class: "saisie select-poste", "aria-label": "Gérer " + m.nom, onchange: async (ev) => {
        const v = ev.target.value;
        ev.target.value = "";
        if (v && await actionMembre(v, m)) { await actualiserMembres().catch(() => {}); rafraichirSousVue(); }
      } }, h("option", { value: "" }, "Gérer"), plus.map(([v, t]) => h("option", { value: v }, t))) : null;
      return h("div", { class: "ligne ligne-membre", "data-membre": m.id },
        h("span", { class: "avatar" + (enLigne(m) || moi ? " en-ligne" : "") }, initiale(m.nom)),
        h("span", { style: { display: "grid", gap: "4px", minWidth: "0", flex: "1" } },
          h("b", { style: { fontWeight: 600 } }, m.nom + (moi ? " (vous)" : "")),
          h("span", { class: "aide" }, [nomPoste(m.poste), m.role === "admin" ? "administrateur" : "", moi ? "" : enLigne(m) ? "en ligne" : m.vu_le ? "vu " + ilYa(Date.parse(m.vu_le)) : "jamais connecté"].filter(Boolean).join(", ")),
          controles.length ? h("span", { class: "controles-membre" }, controles) : null, demande),
        gerer ? h("span", { class: "fin" }, gerer) : null);
    };
    // Une équipe : ses managers, ses membres, ses réglages.
    const carteEquipe = (e) => {
      const membres = tri(partage.membres.filter((m) => m.equipe === e.id));
      const managers = membres.filter((m) => niveauDe(m.role, m.poste) === "equipe");
      const gere = gereEquipe(e.id), peutRegion = n === "bu" || (n === "region" && gere);
      const actions = [];
      if (gere) actions.push(h("button", { class: "btn btn-petit", type: "button", onclick: async () => {
        const nom = await demanderNom("Renommer l'équipe", e.nom, "Nom de l'équipe");
        if (nom && nom !== e.nom) rpcOrganisation("modifier_equipe", { p_equipe: e.id, p_nom: nom, p_region: null, p_changer_region: false }, "Équipe renommée : « " + nom + " ».");
      } }, "Renommer"));
      if (peutRegion) {
        const regions = n === "bu" ? org.regions : org.regions.filter((r) => mesRegions().includes(r.id));
        const sel = h("select", { class: "saisie select-poste", "aria-label": "Région de l'équipe " + e.nom },
          n === "bu" ? h("option", { value: "", selected: !e.region || null }, "Toute la BU") : null,
          regions.map((r) => h("option", { value: r.id, selected: r.id === e.region || null }, r.nom)));
        sel.addEventListener("change", () => rpcOrganisation("modifier_equipe", { p_equipe: e.id, p_nom: null, p_region: sel.value || null, p_changer_region: true },
          "« " + e.nom + " » : " + (sel.value ? (regionOrg(sel.value) || {}).nom : "toute la BU") + "."));
        actions.push(sel);
        actions.push(h("button", { class: "btn btn-petit btn-danger", type: "button", onclick: async () => {
          const ok = await dialogue("Supprimer l'équipe « " + e.nom + " » ?", h("p", null, membres.length ? "Ses " + pluriel(membres.length, "membre", "membres") + " restent dans l'espace, sans équipe : vous les replacerez." : "Elle n'a aucun membre."),
            [{ texte: "Annuler", valeur: false }, { texte: "Supprimer", valeur: true, classe: "btn-danger" }]);
          if (ok) rpcOrganisation("supprimer_equipe", { p_equipe: e.id }, "Équipe supprimée.");
        } }, "Supprimer"));
      }
      if (gere && partage.espace.code) actions.push(h("button", { class: "btn btn-petit", type: "button", onclick: async () => {
        const l = lienEquipe(partage.espace.code, e.id);
        toast((await copierTexte(l)) ? "Lien d'invitation de l'équipe « " + e.nom + " » copié : qui le suit y entre en arrivant." : l);
      } }, icone("lien"), "Lien d'invitation"));
      // Le périmètre de l'équipe : ce que couvre l'agence, et donc la sélection de ses membres.
      const t = territoireDe(e.id);
      const perim = h("div", { class: "perimetre-equipe" }, icone("cible"),
        h("p", null, t ? "Périmètre : " + texteZonePerimetre(t.zone) + "." : "Pas de périmètre : l'équipe voit tous les prospects de l'espace."),
        t ? h("button", { class: "btn btn-petit btn-texte", type: "button", onclick: () => voirPerimetreEquipe(e) }, "Voir sur la carte") : null,
        gere ? h("button", { class: "btn btn-petit", type: "button", onclick: () => ouvrirPerimetreEquipe(e) }, t ? "Modifier" : "Définir le périmètre") : null);
      return h("div", { class: "carte-equipe", "data-equipe": e.id },
        h("div", { class: "entete-equipe" }, h("h4", null, e.nom),
          h("span", { class: "aide" }, pluriel(membres.length, "membre", "membres") + (managers.length ? ", " + (managers.length > 1 ? "managers : " : "manager : ") + enListe(managers.map((m) => m.nom)) : ""))),
        perim,
        membres.length ? h("div", { class: "groupe-liste" }, membres.map(ligneMembre)) : h("p", { class: "aide" }, "Aucun membre pour l'instant."),
        actions.length ? h("div", { class: "actions", style: { justifyContent: "flex-start" } }, actions) : null);
    };
    const boutonEquipe = (region) => h("button", { class: "btn btn-petit", type: "button", onclick: async () => {
      const nom = await demanderNom("Nouvelle équipe" + (region ? " en " + region.nom : ""), "", "Nom de l'équipe");
      if (nom) rpcOrganisation("creer_equipe", { p_nom: nom, p_region: region ? region.id : null }, "Équipe « " + nom + " » créée.");
    } }, icone("plus"), "Ajouter une équipe");
    // Les régions et leurs équipes.
    org.regions.forEach((r) => {
      const dirs = partage.membres.filter((m) => niveauDe(m.role, m.poste) === "region" && (m.regions || []).includes(r.id));
      const peutEquipe = n === "bu" || (n === "region" && mesRegions().includes(r.id));
      el.appendChild(h("section", { class: "bloc region-org", "data-region": r.id },
        h("div", { class: "entete-region" }, h("h3", { class: "titre-section" }, r.nom),
          n === "bu" ? h("span", { class: "fin" },
            h("button", { class: "btn btn-petit btn-texte", type: "button", onclick: async () => {
              const nom = await demanderNom("Renommer la région", r.nom, "Nom de la région");
              if (nom && nom !== r.nom) rpcOrganisation("modifier_region", { p_region: r.id, p_nom: nom }, "Région renommée : « " + nom + " ».");
            } }, "Renommer"),
            h("button", { class: "btn btn-petit btn-texte btn-danger", type: "button", onclick: async () => {
              const ok = await dialogue("Supprimer la région « " + r.nom + " » ?", h("p", null, "Ses équipes restent, rattachées à toute la BU ; ses directeurs régionaux la perdent."),
                [{ texte: "Annuler", valeur: false }, { texte: "Supprimer", valeur: true, classe: "btn-danger" }]);
              if (ok) rpcOrganisation("supprimer_region", { p_region: r.id }, "Région supprimée.");
            } }, "Supprimer")) : null),
        h("p", { class: "aide" }, dirs.length ? (dirs.length > 1 ? "Directeurs régionaux : " : "Directeur régional : ") + enListe(dirs.map((m) => m.nom)) : "Pas encore de directeur régional."),
        org.equipes.filter((e) => e.region === r.id).map(carteEquipe),
        peutEquipe ? h("div", { class: "actions", style: { justifyContent: "flex-start" } }, boutonEquipe(r)) : null));
    });
    const nationales = org.equipes.filter((e) => !e.region || !regionOrg(e.region));
    if (nationales.length || n === "bu") el.appendChild(h("section", { class: "bloc region-org" },
      h("h3", { class: "titre-section" }, org.regions.length ? "Équipes de toute la BU" : "Équipes"),
      nationales.length ? nationales.map(carteEquipe) : h("p", { class: "aide" }, "Créez les équipes (une agence, une TMK, la VAD), puis rangez-les dans des régions."),
      n === "bu" ? h("div", { class: "actions", style: { justifyContent: "flex-start" } }, boutonEquipe(null),
        h("button", { class: "btn btn-petit", type: "button", onclick: async () => {
          const nom = await demanderNom("Nouvelle région", "", "Nom de la région");
          if (nom) rpcOrganisation("creer_region", { p_nom: nom }, "Région « " + nom + " » créée.");
        } }, icone("plus"), "Ajouter une région")) : null));
    // Les directeurs régionaux et leurs régions : réglés par la direction BU.
    const directeurs = partage.membres.filter((m) => niveauDe(m.role, m.poste) === "region");
    if (n === "bu" && directeurs.length && org.regions.length) el.appendChild(h("section", { class: "bloc" },
      h("h3", { class: "titre-section" }, "Régions des directeurs régionaux"),
      h("div", { class: "groupe-liste" }, directeurs.map((m) => h("div", { class: "ligne ligne-membre", "data-directeur": m.id },
        h("span", { class: "avatar" + (enLigne(m) ? " en-ligne" : "") }, initiale(m.nom)),
        h("span", { style: { display: "grid", gap: "6px", minWidth: "0" } }, h("b", { style: { fontWeight: 600 } }, m.nom),
          h("div", { class: "puces", role: "group", "aria-label": "Régions de " + m.nom }, org.regions.map((r) => {
            const a = (m.regions || []).includes(r.id);
            return puce(r.nom, a, () => rpcOrganisation("regions_directeur", { p_utilisateur: m.id, p_regions: a ? m.regions.filter((x) => x !== r.id) : (m.regions || []).concat(r.id) },
              m.nom + (a ? " ne gère plus " : " gère maintenant ") + r.nom + "."));
          }))))))));
    // Les membres sans équipe.
    const seuls = tri(partage.membres.filter((m) => !m.equipe || !equipeOrg(m.equipe)));
    if (seuls.length) el.appendChild(h("section", { class: "bloc" }, h("h3", { class: "titre-section" }, "Sans équipe (" + seuls.length + ")"),
      h("p", { class: "aide" }, "La direction et les nouveaux arrivants. Placez chacun dans son équipe : ses campagnes et ses chiffres suivent."),
      h("div", { class: "groupe-liste" }, seuls.map(ligneMembre))));
  }, "organisation");
}
