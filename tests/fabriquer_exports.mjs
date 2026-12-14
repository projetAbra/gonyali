// Fabrique des fichiers d'essai au format exact des exports du radar (même écrivain de classeur que l'outil).
// Lancer : node tests/fabriquer_exports.mjs <dossier>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const dossier = process.argv[2] || "/tmp/gonyali-essais";
mkdirSync(dossier, { recursive: true });
const code = readFileSync(new URL("../src/js/10-xlsx.js", import.meta.url), "utf8");
const { classeurXlsx } = new Function(code + "\nreturn { classeurXlsx };")();

// Un générateur à graine, pour des données stables d'un essai à l'autre.
let graine = 7;
const al = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
const COLS = ["Entreprise", "Téléphone", "Mail", "Site web", "Source des coordonnées", "SIREN", "SIRET", "Créée le", "Activité", "Code NAF", "Effectif", "Dirigeant", "Qualité",
  "Adresse", "Code postal", "Ville", "Distance (km)", "Établissements ouverts", "Dans mon carnet", "Chercher le numéro", "Fiche de l'annuaire", "Enseigne", "Signes repérés",
  "Latitude", "Longitude", "Code commune"];
const TYPES = { "Mail": "lien", "Site web": "lien", "Créée le": "date", "Distance (km)": "decimal", "Établissements ouverts": "entier", "Chercher le numéro": "lien", "Fiche de l'annuaire": "lien", "Latitude": "nombre", "Longitude": "nombre" };
const colonnes = (titres) => titres.map((t) => ({ titre: t, largeur: 14, type: TYPES[t] }));
const iso = (d) => d.toISOString().slice(0, 10);
const jour = new Date();

function ligne(i, ville, cp, insee, lat, lon, avecPosition) {
  const age = Math.floor(al() * 24);
  const creee = new Date(Date.UTC(jour.getUTCFullYear(), jour.getUTCMonth() - age, 2));
  const tel = i % 3 === 0 ? "" : "02 33 " + String(10 + i).padStart(2, "0") + " " + String(20 + (i * 7) % 80).padStart(2, "0") + " 00";
  const siren = String(812000000 + i * 101);
  const nom = "SOCIETE ESSAI " + String(i).padStart(2, "0");
  const enseigne = i % 4 === 0 ? "ENSEIGNE ESSAI " + i : "";
  const signes = [enseigne ? "Enseigne" : "", i % 5 === 0 ? "salariés" : ""].filter(Boolean).join(", ");
  const base = [nom, tel, i % 6 === 1 ? { url: "mailto:contact" + i + "@essai.fr", texte: "contact" + i + "@essai.fr" } : "", i % 7 === 2 ? { url: "https://www.essai" + i + ".fr", texte: "essai" + i + ".fr" } : "",
    tel ? "OpenStreetMap (SIRET)" : "", siren, siren + "00012", iso(creee), i % 2 ? "Boulangerie et boulangerie-pâtisserie" : "Travaux d'installation électrique dans tous locaux", i % 2 ? "10.71C" : "43.21A",
    i % 5 === 0 ? "1 ou 2 salariés" : "Sans salarié", "Prénom Nom" + i, "Gérant", (i + 1) + " RUE DES ESSAIS " + cp + " " + ville.toUpperCase(), cp, ville, Math.round(al() * 400) / 10, 1, "Non",
    { url: "https://www.google.com/search?q=" + encodeURIComponent(nom), texte: "Sur Google" }, { url: "https://annuaire-entreprises.data.gouv.fr/entreprise/" + siren, texte: "Voir la fiche" }, enseigne, signes];
  if (avecPosition) base.push(lat, lon, insee);
  return base;
}
// 1. Un export récent autour de Cherbourg, avec la position de chaque établissement.
const cherbourg = [];
for (let i = 0; i < 60; i++) {
  const a = al() * Math.PI * 2, d = Math.sqrt(al()) * 0.32;
  cherbourg.push(ligne(i, "Cherbourg-en-Cotentin", "50100", "50129", Math.round((49.6337 + Math.sin(a) * d * .7) * 1e6) / 1e6, Math.round((-1.6222 + Math.cos(a) * d) * 1e6) / 1e6, true));
}
const recherche = (ville, rayon) => ({ nom: "Recherche", colonnes: [{ largeur: 24, type: "gras" }, { largeur: 96 }], entete: false,
  lignes: [["Ville", ville], ["Rayon", rayon], ["Créées depuis", "moins de 2 ans"], ["Extrait le", "14 décembre 2026 à 10 h 00"]] });
writeFileSync(join(dossier, "Export radar Cherbourg-en-Cotentin 40 km 2026-12-14.xlsx"),
  classeurXlsx([{ nom: "Entreprises", colonnes: colonnes(COLS), lignes: cherbourg }, recherche("Cherbourg-en-Cotentin", "40 km")]));
// 2. Un export plus ancien autour de Caen, sans position : l'outil le place par géocodage. Un doublon de Cherbourg s'y glisse.
const caen = [];
for (let i = 100; i < 108; i++) caen.push(ligne(i, "Caen", "14000", "", 0, 0, false));
caen.push(ligne(5, "Cherbourg-en-Cotentin", "50100", "", 0, 0, false));
writeFileSync(join(dossier, "Export radar Caen 10 km 2026-11-02.xlsx"),
  classeurXlsx([{ nom: "Entreprises", colonnes: colonnes(COLS.slice(0, 23)), lignes: caen }, recherche("Caen", "10 km")]));
// 3. Un agenda de rendez-vous (deux jours ouvrés à venir) : deux reliés à des entreprises de Cherbourg par leur SIRET,
//    deux à placer par leur adresse. L'heure arrive sous plusieurs formes.
const ouvre = (d) => { const x = new Date(d); do { x.setUTCDate(x.getUTCDate() + 1); } while (x.getUTCDay() === 0 || x.getUTCDay() === 6); return x; };
const j1 = ouvre(jour), j2 = ouvre(j1);
const siret = (i) => String(812000000 + i * 101) + "00012";
writeFileSync(join(dossier, "Agenda commerciaux.xlsx"), classeurXlsx([{ nom: "Rendez-vous", colonnes: [
  { titre: "Date", largeur: 12, type: "date" }, { titre: "Heure", largeur: 8, type: "nombre" }, { titre: "Durée (min)", largeur: 10, type: "entier" }, { titre: "Commercial", largeur: 14 },
  { titre: "Entreprise", largeur: 30 }, { titre: "Adresse", largeur: 30 }, { titre: "Code postal", largeur: 10 }, { titre: "Ville", largeur: 22 }, { titre: "Téléphone", largeur: 15 }, { titre: "SIRET", largeur: 16 }],
  lignes: [[iso(j1), "09:30", 60, "Hugo", "SOCIETE ESSAI 04", "", "", "", "", siret(4)],
    [iso(j1), "11h30", 45, "Hugo", "Cabinet Exemple Port", "12 rue du Port", "50100", "Cherbourg-en-Cotentin", "02 33 00 00 01", ""],
    [iso(j1), "14 h 30", 60, "Hugo", "SOCIETE ESSAI 10", "", "", "", "", siret(10)],
    [iso(j2), "10:00", 60, "Hugo", "Atelier Exemple Gare", "3 avenue de la Gare", "50100", "Cherbourg-en-Cotentin", "", ""],
    [iso(j2), 15.5 / 24, 30, "Hugo", "Garage Exemple Route", "7 route de Paris", "50100", "Cherbourg-en-Cotentin", "", ""]] }]));
// 4. Des communes prioritaires, en CSV.
writeFileSync(join(dossier, "communes prioritaires.csv"), "code_insee;commune\n50129;Cherbourg-en-Cotentin\n14118;Caen\n");
console.log("ok", dossier);
