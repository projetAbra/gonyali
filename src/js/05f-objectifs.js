/* Les objectifs du mois : le nombre de rendez-vous à prendre, par équipe, et pour toute la BU si la direction en fixe un à part.
   L'objectif d'une région, ou de plusieurs équipes, est la somme de ceux de ses équipes. Un objectif vaut jusqu'à ce qu'on le
   change : un nouveau mois reprend le dernier fixé. C'est un objet d'encadrement : le serveur n'accepte que ceux des équipes
   que l'on gère. */

let objectifs = {};   // « AAAA-MM|eq:<équipe> » ou « AAAA-MM|bu » -> { mois, equipe, rdv, maj, par }
async function chargerObjectifs() { const o = await stock.lire("objectifs"); objectifs = o && typeof o === "object" && !Array.isArray(o) ? o : {}; }
const enregistrerObjectifs = plusTard(() => stock.ecrire("objectifs", objectifs), 300);
const cleObjectif = (mois, equipe) => mois + "|" + (equipe ? "eq:" + equipe : "bu");
PORTEES.objectif = (cle) => ({ equipe: (objectifs[cle] && objectifs[cle].equipe) || "" });
APPLIQUER.objectif = (cle, d, supprime) => {
  if (supprime) delete objectifs[cle];
  else { const x = objectifs[cle] || {}; Object.keys(d).forEach((k) => { x[k] = d[k]; }); objectifs[cle] = x; }
  enregistrerObjectifs();
  recepteur.objectifs = true;
};
function valeursObjectif(cle) { return objectifs[cle] ? Object.assign({}, objectifs[cle]) : null; }
const moisActuel = () => aujourdhui().slice(0, 7);
const nomMois = (mois) => fmtMois.format(dateLocale(mois + "-01")).replace(/ \d{4}$/, "");
// « de décembre », « d'octobre » : la bonne liaison devant une voyelle.
const deMois = (mois) => { const n = nomMois(mois); return (/^[aeiouyhàâéèêîôû]/i.test(n) ? "d'" : "de ") + n; };

// L'objectif d'une équipe (vide : toute la BU) pour un mois : le sien, sinon le dernier fixé dans les douze mois d'avant.
function objectifFixe(mois, equipe) {
  const direct = objectifs[cleObjectif(mois, equipe)];
  if (direct && direct.rdv !== null && direct.rdv !== undefined) return { rdv: Number(direct.rdv) || 0, mois };
  let m = null;
  Object.keys(objectifs).forEach((k) => {
    const [mo, qui] = k.split("|");
    if (qui === (equipe ? "eq:" + equipe : "bu") && mo < mois && (!m || mo > m) && objectifs[k].rdv !== null && objectifs[k].rdv !== undefined) m = mo;
  });
  const limite = ajouterJours(mois + "-01", -366).slice(0, 7);
  return m && m >= limite ? { rdv: Number(objectifs[cleObjectif(m, equipe)].rdv) || 0, mois: m } : { rdv: 0, mois };
}
// L'objectif de ce que l'on regarde : une équipe, plusieurs, ou toute la BU.
function objectifDuPerimetre(q, mois) {
  q = q || perimetreActuel(); mois = mois || moisActuel();
  if (q.tout) {
    const bu = objectifFixe(mois, "");
    if (bu.rdv) return bu.rdv;
    return partage.org.equipes.reduce((s, e) => s + objectifFixe(mois, e.id).rdv, 0);
  }
  return q.equipes ? Array.from(q.equipes).reduce((s, e) => s + objectifFixe(mois, e).rdv, 0) : 0;
}
function poserObjectif(mois, equipe, rdv) {
  const cle = cleObjectif(mois, equipe);
  objectifs[cle] = { mois, equipe: equipe || "", rdv: Math.max(0, Math.round(Number(rdv) || 0)), maj: new Date().toISOString(), par: monNom() || "" };
  enregistrerObjectifs();
  partageNoter("objectif", cle);
}
// Les équipes dont je règle l'objectif, et toute la BU pour la direction.
function peutReglerObjectifs() { return !partageActif() || monNiveau() === "bu" || equipesGerees().length > 0; }
async function ouvrirObjectifs() {
  if (reserveEncadrement("Les objectifs")) return;
  const mois = moisActuel(), bu = monNiveau() === "bu", equipes = partageActif() ? equipesGerees() : [];
  const champs = [];
  // Le mois dernier, et ce que chaque équipe a vraiment pris : de quoi fixer un objectif qui tienne debout.
  const avant = ajouterJours(mois + "-01", -1).slice(0, 7), pris = (q) => rdvsPrisLe(q).filter((d) => d.slice(0, 7) === avant).length;
  const ligne = (nom, equipe, q) => {
    const actuel = objectifFixe(mois, equipe), fait = pris(q);
    const champ = h("input", { class: "saisie", type: "number", min: 0, step: 1, inputmode: "numeric", value: actuel.rdv || "", placeholder: "0", "aria-label": "Rendez-vous à prendre : " + nom });
    champs.push({ equipe, champ, avant: actuel.rdv });
    return h("label", { class: "ligne ligne-objectif" }, h("span", { style: { display: "grid" } }, h("span", null, nom), h("span", { class: "aide" }, (fait ? fmt.format(fait) + " pris" : "Aucun pris") + " en " + nomMois(avant))), champ);
  };
  const total = h("p", { class: "aide" });
  const somme = () => { const t = champs.filter((c) => c.equipe).reduce((s, c) => s + (Number(c.champ.value) || 0), 0); total.textContent = fr("Somme des équipes : " + fmt.format(t) + " rendez-vous."); };
  const lignes = equipes.map((e) => ligne(e.nom, e.id, { tout: false, equipes: new Set([e.id]), membres: new Set(partage.membres.filter((m) => m.equipe === e.id).map((m) => m.id)) }));
  if (bu) lignes.push(ligne(equipes.length ? "Toute la BU, si elle a son propre objectif" : "Rendez-vous à prendre", "", { tout: true, equipes: null, membres: null }));
  champs.forEach((c) => c.champ.addEventListener("input", somme));
  somme();
  const ok = await dialogue("Objectifs " + deMois(mois), h("div", { style: { display: "grid", gap: "12px" } },
    h("p", { class: "aide" }, "Le nombre de rendez-vous à prendre dans le mois. Le pilotage et la page du jour s'y comparent ; un nouveau mois reprend le dernier objectif fixé."),
    h("div", { class: "groupe-liste" }, lignes), equipes.length > 1 ? total : null),
    [{ texte: "Annuler", valeur: false }, { texte: "Enregistrer", valeur: true, classe: "btn-plein" }]);
  if (!ok) return;
  let n = 0;
  champs.forEach((c) => { const v = Math.max(0, Math.round(Number(c.champ.value) || 0)); if (v !== c.avant) { poserObjectif(mois, c.equipe, v); n++; } });
  if (n) { toast("Objectifs " + deMois(mois) + " enregistrés."); recalculer("objectifs"); }
}
// Les jours (AAAA-MM-JJ) où des rendez-vous ont été pris dans un périmètre : au phoning ou à la main, pas importés.
function rdvsPrisLe(q) {
  return etat.rdvs.filter((r) => r.type === "rdv" && r.creeLe && (r.source === "phoning" || r.source === "manuel") && rdvDuPerimetre(r, q)).map((r) => isoLocal(new Date(r.creeLe)));
}
