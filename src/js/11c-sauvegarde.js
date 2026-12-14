/* La sauvegarde de toutes les données dans un fichier, et sa restauration ; l'application installable (écran d'accueil
   du téléphone, hors réseau) ; et la reprise d'une extraction faite sur le même appareil, à la même adresse. */

/* ---------- Sauvegarder, restaurer ---------- */
function donneesSauvegarde() {
  return { format: "gonyali-sauvegarde", version: 1, le: new Date().toISOString(), outil: NOM_OUTIL,
    prospects: etat.prospects.map((p) => { const o = { id: p.id }; CHAMPS_PROSPECT.forEach((k) => { if (p[k] !== undefined) o[k] = p[k]; }); return o; }),
    etats: etat.etats, imports: etat.imports, campagnes: etat.campagnes, rdvs: etat.rdvs, equipe: etat.equipe, journees: etat.journees,
    reglages: { prioritaires: etat.prioritaires, exclusions: etat.exclusions, couleur: etat.couleur, tri: etat.tri } };
}
function sauvegarderTout() {
  if (!etat.prospects.length && !etat.rdvs.length) { toast("Rien à sauvegarder pour l'instant."); return; }
  const texte = JSON.stringify(donneesSauvegarde());
  remettreFichier(nomFichier("Gonyali sauvegarde " + jourFichier()) + ".json", new Blob([texte], { type: "application/json" })).then((issue) => {
    if (issue !== "annule") toast("Sauvegarde prête : " + pluriel(etat.prospects.length, "prospect") + ", " + pluriel(etat.campagnes.length, "campagne") + ", " + pluriel(etat.rdvs.length, "rendez-vous", "rendez-vous") + ".");
  });
}
function restaurerSauvegarde() {
  const entree = h("input", { type: "file", accept: ".json,application/json", hidden: true });
  document.body.appendChild(entree);
  entree.addEventListener("change", () => {
    const f = entree.files[0];
    entree.remove();
    if (f) restaurerFichier(f);
  });
  entree.click();
}
// Une sauvegarde se restaure aussi en l'important comme n'importe quel fichier, ou en la déposant sur la page.
async function restaurerFichier(f) {
  {
    let x = null;
    try { x = JSON.parse(await f.text()); } catch (e) { x = null; }
    if (!x || x.format !== "gonyali-sauvegarde" || !Array.isArray(x.prospects)) { toast(f.name + " n'est pas une sauvegarde de Gonyali.", "erreur"); return; }
    const ok = await dialogue("Restaurer cette sauvegarde ?", h("div", { style: { display: "grid", gap: "10px" } },
      h("p", null, "Sauvegarde du " + dateTexte(String(x.le).slice(0, 10)) + " : " + pluriel(x.prospects.length, "prospect") + ", " + pluriel((x.campagnes || []).length, "campagne") + ", " + pluriel((x.rdvs || []).length, "rendez-vous", "rendez-vous") + "."),
      h("p", { class: "aide" }, partageActif() ? "Elle s'ajoute aux données de l'espace d'équipe : pour chaque fiche, la modification la plus récente l'emporte." : "Elle remplace les données de cet appareil.")),
      [{ texte: "Annuler", valeur: false }, { texte: "Restaurer", valeur: true, classe: "btn-plein" }]);
    if (!ok) return;
    if (!partageActif()) await toutEffacer();
    else if (etat.exemple) { await toutEffacer(true); }
    etat.exemple = false;
    const l = x.prospects.filter((p) => p && p.id && p.nom);
    l.forEach((p) => {
      const ancien = etat.parId.get(p.id);
      const cible = ancien || { id: p.id };
      CHAMPS_PROSPECT.forEach((k) => { if (p[k] !== undefined && (!ancien || p[k] !== null)) cible[k] = p[k]; });
      if (!Array.isArray(cible.origines)) cible.origines = [];
      if (cible.lat === undefined) cible.lat = null;
      if (cible.lon === undefined) cible.lon = null;
      if (!ancien) { etat.prospects.push(cible); etat.parId.set(cible.id, cible); }
    });
    Object.keys(x.etats || {}).forEach((id) => {
      const e = x.etats[id], actuel = etat.etats[id];
      if (!actuel || String(e.maj || "") > String(actuel.maj || "")) etat.etats[id] = e;
    });
    const fusion = (liste, nouveaux) => { (nouveaux || []).forEach((o) => { if (o && o.id && !liste.some((y) => y.id === o.id)) liste.push(o); }); };
    fusion(etat.campagnes, x.campagnes); fusion(etat.rdvs, x.rdvs); fusion(etat.imports, x.imports);
    if (x.equipe) { fusion(etat.equipe.commerciaux, x.equipe.commerciaux); (x.equipe.appelants || []).forEach((a) => { if (!etat.equipe.appelants.includes(a)) etat.equipe.appelants.push(a); }); }
    Object.assign(etat.journees, x.journees || {});
    if (x.reglages) { if (x.reglages.prioritaires) etat.prioritaires = x.reglages.prioritaires; if (x.reglages.exclusions) etat.exclusions = x.reglages.exclusions; }
    normaliserEquipe();
    etat.prospects.forEach(enrichir);
    marquerPrioritaires();
    idsCampagne.clear();
    agendaUi.plans.clear(); agendaUi.dessine = "";
    if (partageActif()) amorcerPartage();
    await enregistrerTout();
    toast("Sauvegarde restaurée : " + pluriel(l.length, "prospect") + ".");
    ouvrirApp(true);
    recalculer("etat");
    placerManquants();
  }
}

/* ---------- L'application installable ---------- */
function enregistrerApplication() {
  if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol)) return;
  const enregistrer = () => navigator.serviceWorker.register("sw.js").catch(() => {});
  if (document.readyState === "complete") enregistrer(); else window.addEventListener("load", enregistrer);
}

/* ---------- La reprise d'une extraction faite sur cet appareil ---------- */
// Un outil d'extraction ouvert à la même adresse peut y déposer sa dernière liste (base « extractions-partagees »).
function lireDerniereExtraction() {
  return new Promise((ok) => {
    try {
      const r = indexedDB.open("extractions-partagees", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("fichiers");
      r.onsuccess = () => {
        try {
          const q = r.result.transaction("fichiers").objectStore("fichiers").get("derniere");
          q.onsuccess = () => { ok(q.result || null); r.result.close(); };
          q.onerror = () => { ok(null); r.result.close(); };
        } catch (e) { ok(null); }
      };
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    } catch (e) { ok(null); }
  });
}
let extractionDisponible = null;
async function importerExtraction() {
  const x = extractionDisponible;
  if (!x) return;
  extractionDisponible = null;
  await stock.ecrire("extraction-reprise", x.le);
  const b = $("#b-reprise");
  if (b) b.hidden = true;
  let f;
  try { f = new File([x.octets], x.nom || "Extraction.xlsx", { type: TYPE_XLSX }); } catch (e) { f = new Blob([x.octets], { type: TYPE_XLSX }); f.name = x.nom || "Extraction.xlsx"; }
  importer([f]);
}
async function repriseRadar() {
  const x = await lireDerniereExtraction();
  if (!x || !x.octets || !x.le || Date.now() - Date.parse(x.le) > 4 * 86400000) return;
  if ((await stock.lire("extraction-reprise")) === x.le) return;
  extractionDisponible = x;
  const titre = "Reprendre la dernière extraction (" + pluriel(x.lignes || 0, "entreprise") + (x.titre ? ", " + x.titre : "") + ")";
  const b = $("#b-reprise");
  if (b) { b.textContent = fr(titre); b.hidden = false; b.onclick = importerExtraction; }
  if ((await stock.lire("extraction-vue")) !== x.le && appPrete && !$("#app").hidden) {
    await stock.ecrire("extraction-vue", x.le);
    toast("Une extraction de " + pluriel(x.lignes || 0, "entreprise") + (x.titre ? " (" + x.titre + ")" : "") + " a été faite sur cet appareil " + ilYa(Date.parse(x.le)) + ".", null, { texte: "L'importer", fn: importerExtraction });
  }
}
