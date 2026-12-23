/* La fiche enrichie par l'API Recherche d'entreprises (annuaire-entreprises.data.gouv.fr, service public, sans clé) :
   les dirigeants, la forme juridique, l'effectif, le chiffre d'affaires et le résultat publiés, les établissements ouverts,
   et l'opposition éventuelle à l'usage commercial des données. Ce qui est trouvé part à l'équipe avec la fiche : une seule
   recherche sert à tout le monde. Au plus sept requêtes par seconde : les lots vont à cinq par seconde. */

const ANNUAIRE = "https://recherche-entreprises.api.gouv.fr/search";
const ANNUAIRE_VALIDITE = 30;   // jours avant de proposer une mise à jour
const NATURES_JURIDIQUES = { "1000": "Entrepreneur individuel", "5410": "SARL nationale", "5422": "SARL immobilière de gestion", "5426": "SARL immobilière",
  "5430": "SAFER", "5485": "Société d'exercice libéral à responsabilité limitée", "5498": "EURL", "5499": "SARL", "5505": "SA à participation ouvrière",
  "5599": "SA à conseil d'administration", "5699": "SA à directoire", "5710": "SAS", "5720": "SASU", "5785": "Société d'exercice libéral par actions simplifiée",
  "5202": "Société en nom collectif", "5306": "Société en commandite simple", "6540": "SCI de construction-vente", "6541": "SCI de construction-vente",
  "6542": "SCI d'attribution", "6588": "Société civile laitière", "6589": "SCI", "6599": "Société civile", "6533": "GAEC", "6316": "CUMA",
  "6220": "GIE", "9220": "Association déclarée", "9221": "Association déclarée d'insertion par l'économique", "5385": "Société d'exercice libéral en commandite par actions",
  "6521": "SCPI", "6585": "Société civile de moyens", "5195": "Association ou fondation de droit local", "7389": "Établissement public national à caractère administratif",
  "7210": "Commune et commune nouvelle" };
const CATEGORIES_ENTREPRISE = { PME: "PME", ETI: "entreprise de taille intermédiaire", GE: "grande entreprise" };
const nomPropre = (t) => String(t || "").toLocaleLowerCase("fr").replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase("fr"));
function natureJuridique(code) { return NATURES_JURIDIQUES[code] || (code ? "Forme juridique " + code : ""); }
function montantCourt(n) {
  if (n === null || n === undefined || n === "") return "";
  const a = Math.abs(n), s = n < 0 ? "-" : "";
  if (a >= 1e6) return s + fmt1.format(a / 1e6) + " M€";
  if (a >= 1e3) return s + fmt.format(Math.round(a / 1e3)) + " k€";
  return s + fmt.format(a) + " €";
}
// Ce que l'on garde d'une réponse : peu de chose, lisible, et qui tient dans la fiche partagée.
function resumeAnnuaire(x) {
  const ans = x.finances ? Object.keys(x.finances).filter((a) => /^\d{4}$/.test(a)).sort() : [];
  const derniere = ans.length ? ans[ans.length - 1] : "";
  const f = derniere ? x.finances[derniere] : null;
  const dirigeants = (x.dirigeants || []).slice(0, 4).map((d) => d.type_dirigeant === "personne morale"
    ? (nomLisible(d.denomination) || "Une société") + (d.qualite ? ", " + d.qualite.toLowerCase() : "")
    : nomPropre([d.prenoms ? d.prenoms.split(" ")[0] : "", d.nom || ""].filter(Boolean).join(" ")) + (d.qualite ? ", " + d.qualite.toLowerCase() : ""));
  const pp = (x.dirigeants || []).find((d) => d.type_dirigeant !== "personne morale" && d.nom);
  return {
    le: new Date().toISOString(), forme: natureJuridique(x.nature_juridique), categorie: CATEGORIES_ENTREPRISE[x.categorie_entreprise] || "",
    effectif: TRANCHES_EFFECTIF[x.tranche_effectif_salarie] || "", anneeEffectif: x.annee_tranche_effectif_salarie || "",
    ca: f && f.ca !== undefined ? f.ca : null, resultat: f && f.resultat_net !== undefined ? f.resultat_net : null, anneeFinances: derniere,
    etablissements: x.nombre_etablissements_ouverts !== undefined ? x.nombre_etablissements_ouverts : null,
    cessee: x.etat_administratif === "C", creation: x.date_creation || "", opposition: !!x.opposition_diffusion_commerciale,
    dirigeants, dirigeantPrincipal: pp ? { nom: nomPropre([pp.prenoms ? pp.prenoms.split(" ")[0] : "", pp.nom].filter(Boolean).join(" ")), qualite: pp.qualite || "" } : null
  };
}
async function lireAnnuaire(siren) {
  const s = chiffres(siren).slice(0, 9);
  if (s.length !== 9) throw new Error("Pas de SIREN valide pour cette entreprise.");
  let j;
  try { j = await lireJson(ANNUAIRE + "?q=" + s + "&page=1&per_page=1&minimal=false", 12000); }
  catch (e) {
    if (e && e.statut === 429) throw new Error("L'annuaire limite le nombre de recherches : réessayez dans quelques secondes.");
    throw new Error("L'annuaire des entreprises ne répond pas pour l'instant. Réessayez dans un instant.");
  }
  const x = (j && j.results || []).find((r) => r.siren === s);
  if (!x) throw new Error("L'annuaire ne connaît pas encore ce SIREN : une entreprise très récente y arrive sous quelques jours.");
  return resumeAnnuaire(x);
}
// Compléter une fiche : l'annuaire, et ce qui manquait (dirigeant, effectif). Le tout part à l'équipe.
async function completerAvecAnnuaire(p) {
  const a = await lireAnnuaire(p.siren);
  const champs = ["annuaire"];
  p.annuaire = a;
  if (!p.dirigeant && a.dirigeantPrincipal) { p.dirigeant = a.dirigeantPrincipal.nom; p.qualite = a.dirigeantPrincipal.qualite; champs.push("dirigeant", "qualite"); }
  if (!p.effectif && a.effectif) { p.effectif = a.effectif; enrichir(p); champs.push("effectif"); }
  partageNoter("prospect", p.id, champs);
  enregistrerAnnuaireBientot();
  return a;
}
const enregistrerAnnuaireBientot = plusTard(() => { enregistrerTout(); recalculer("etat"); }, 600);
function annuaireAJour(p) { return !!(p.annuaire && p.annuaire.le && Date.now() - Date.parse(p.annuaire.le) < ANNUAIRE_VALIDITE * 86400000); }
// La même fiche, sur le site public : pour tout ce que Gonyali ne reprend pas.
function lienAnnuaire(p) { return h("a", { class: "btn btn-petit btn-texte", href: "https://annuaire-entreprises.data.gouv.fr/entreprise/" + p.siren, target: "_blank", rel: "noopener" }, "Ouvrir l'annuaire"); }
// Le bloc de la fiche.
function blocAnnuaire(p) {
  if (!p.siren) return null;
  const a = p.annuaire || null;
  const bouton = h("button", { class: "btn btn-petit" + (a ? "" : " btn-plein"), type: "button", onclick: async (ev) => {
    const b = ev.currentTarget;
    chargement(b, true);
    try { await completerAvecAnnuaire(p); toast("Fiche complétée avec l'annuaire des entreprises."); }
    catch (e) { toast(e.message, "erreur"); }
    finally { chargement(b, false); rafraichirSousVue(); }
  } }, icone("fiche"), a ? "Mettre à jour" : "Compléter avec l'annuaire");
  if (!a) return h("div", { class: "bloc annuaire" }, h("h3", { class: "titre-section" }, "Annuaire des entreprises"),
    h("p", { class: "aide" }, "Dirigeants, forme juridique, effectif, chiffre d'affaires publié : la recherche se fait une fois et sert à toute l'équipe."),
    h("div", { class: "actions", style: { justifyContent: "flex-start" } }, bouton, lienAnnuaire(p)));
  const lignes = [
    a.dirigeants && a.dirigeants.length ? ["Dirigeants", a.dirigeants.join(" ; ")] : null,
    a.forme ? ["Forme", a.forme + (a.categorie ? ", " + a.categorie : "")] : null,
    a.effectif ? ["Effectif", a.effectif + (a.anneeEffectif ? " (" + a.anneeEffectif + ")" : "")] : null,
    a.ca !== null ? ["Chiffre d'affaires", montantCourt(a.ca) + (a.anneeFinances ? " en " + a.anneeFinances : "") + (a.resultat !== null ? ", résultat " + montantCourt(a.resultat) : "")] : null,
    a.etablissements !== null ? ["Établissements ouverts", fmt.format(a.etablissements)] : null
  ].filter(Boolean);
  return h("div", { class: "bloc annuaire" }, h("h3", { class: "titre-section" }, "Annuaire des entreprises"),
    a.cessee ? h("p", { class: "alerte rouge" }, icone("info"), h("span", null, "L'entreprise est déclarée cessée dans l'annuaire.")) : null,
    a.opposition ? h("p", { class: "alerte" }, icone("info"), h("span", null, "L'entreprise s'est opposée à l'usage commercial de ses données Sirene : ne la démarchez pas à partir de ces données.")) : null,
    lignes.length ? h("dl", { class: "infos" }, lignes.map(([t, v]) => [h("dt", null, t), h("dd", null, v)])) : h("p", { class: "aide" }, "L'annuaire ne publie rien de plus sur cette entreprise."),
    h("div", { class: "actions", style: { justifyContent: "flex-start", alignItems: "center" } }, annuaireAJour(p) ? null : bouton, lienAnnuaire(p),
      h("span", { class: "aide" }, "Lu " + ilYa(Date.parse(a.le)) + ".")));
}
// La ligne du mode appel : l'essentiel, sans quitter l'appel.
function ligneAnnuaire(p) {
  const a = p.annuaire;
  if (!a) return null;
  const morceaux = [a.forme, a.effectif, a.ca !== null ? "CA " + (a.anneeFinances || "") + " : " + montantCourt(a.ca) : "", a.cessee ? "cessée" : ""].filter(Boolean);
  return morceaux.length ? h("p", { class: "aide" }, "Annuaire : " + morceaux.join(", ") + ".") : null;
}
// Compléter un lot de fiches (le tableau, une campagne) : cinq par seconde, ce qui est déjà à jour est sauté.
async function completerLot(liste) {
  const l = liste.filter((p) => p.siren && !annuaireAJour(p)).slice(0, 300);
  if (!l.length) { toast("Ces fiches sont déjà à jour avec l'annuaire."); return; }
  let faites = 0, echecs = 0;
  aura.debut();
  try {
    for (const p of l) {
      try { await completerAvecAnnuaire(p); faites++; }
      catch (e) { echecs++; if (/limite/.test(e.message)) await new Promise((ok) => setTimeout(ok, 2000)); }
      if ((faites + echecs) % 10 === 0) progressionPartage("Fiches complétées avec l'annuaire", faites + echecs, l.length);
      await new Promise((ok) => setTimeout(ok, 200));
    }
  } finally { aura.fin(); finProgression(); }
  toast(pluriel(faites, "fiche complétée", "fiches complétées") + " avec l'annuaire" + (echecs ? ", " + pluriel(echecs, "introuvable ou sans réponse", "introuvables ou sans réponse") : "") + ".");
}
// Pendant l'appel : l'essentiel de l'annuaire, ou un geste pour l'obtenir, sans quitter la fiche d'appel.
function blocAnnuaireAppel(p) {
  if (!p.siren) return null;
  const zone = h("div", { class: "annuaire-appel" });
  const dessiner = () => {
    vider(zone);
    const a = p.annuaire;
    if (a) {
      ajouter(zone, [ligneAnnuaire(p), a.dirigeants && a.dirigeants.length ? h("p", { class: "aide" }, "Dirigeants : " + a.dirigeants.join(" ; ") + ".") : null,
        a.opposition ? h("p", { class: "aide" }, "Opposée à l'usage commercial de ses données Sirene.") : null, h("div", { class: "actions", style: { justifyContent: "flex-start" } }, lienAnnuaire(p))]);
      return;
    }
    zone.appendChild(h("div", { class: "actions", style: { justifyContent: "flex-start" } }, h("button", { class: "btn btn-petit", type: "button", onclick: async (ev) => {
      const b = ev.currentTarget;
      chargement(b, true);
      try { await completerAvecAnnuaire(p); dessiner(); }
      catch (e) { toast(e.message, "erreur"); chargement(b, false); }
    } }, icone("fiche"), "Compléter avec l'annuaire"), lienAnnuaire(p)));
  };
  dessiner();
  return zone;
}
