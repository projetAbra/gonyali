/* Lire les fichiers : classeurs Excel (.xlsx, sans bibliothèque : le zip, puis le XML) et fichiers CSV.
   Les colonnes se reconnaissent par leur titre ; un export de prospects (radar, CRM, annuaire) est lu tel quel. */

const dec = new TextDecoder("utf-8");

async function ouvrirZip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let fin = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  if (fin < 0) throw new Error("Ce fichier n'est pas un classeur Excel lisible (.xlsx).");
  const n = dv.getUint16(fin + 10, true);
  let p = dv.getUint32(fin + 16, true);
  const fichiers = {};
  for (let k = 0; k < n && p + 46 <= u8.length; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const methode = dv.getUint16(p + 10, true), taille = dv.getUint32(p + 20, true);
    const lnom = dv.getUint16(p + 28, true), lextra = dv.getUint16(p + 30, true), lcom = dv.getUint16(p + 32, true), local = dv.getUint32(p + 42, true);
    fichiers[dec.decode(u8.subarray(p + 46, p + 46 + lnom)).replace(/\\/g, "/")] = { methode, taille, local };
    p += 46 + lnom + lextra + lcom;
  }
  async function lire(nom) {
    const cle = Object.keys(fichiers).find((k) => k.toLowerCase() === nom.toLowerCase());
    const f = cle && fichiers[cle];
    if (!f) return null;
    const debut = f.local + 30 + dv.getUint16(f.local + 26, true) + dv.getUint16(f.local + 28, true);
    const brut = u8.subarray(debut, debut + f.taille);
    if (f.methode === 0) return dec.decode(brut);
    if (f.methode === 8) {
      if (typeof DecompressionStream === "undefined") throw new Error("Ce navigateur ne sait pas lire les fichiers Excel compressés. Mettez-le à jour, ou ouvrez le fichier dans Chrome, Edge, Firefox ou Safari récent.");
      const flux = new Blob([brut]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Response(flux).text();
    }
    throw new Error("Ce classeur utilise une compression inconnue.");
  }
  return { lire };
}

const xml = (t) => new DOMParser().parseFromString(t, "application/xml");
const tous = (el, nom) => Array.from(el.getElementsByTagNameNS("*", nom));
const texteDe = (el) => tous(el, "t").map((t) => t.textContent).join("");
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function serieVersIso(n) {
  if (!isFinite(n) || n < 1 || n > 2958465) return "";
  return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
}
function indexColonne(ref) {
  let n = 0;
  for (const ch of ref.replace(/[^A-Z]/gi, "").toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

// Un classeur : la liste de ses feuilles, chacune en lignes de cellules (texte, nombre, { date }, { texte, lien }).
async function lireClasseur(buf) {
  const z = await ouvrirZip(buf);
  const wbTexte = await z.lire("xl/workbook.xml");
  if (!wbTexte) throw new Error("Ce fichier n'est pas un classeur Excel (.xlsx).");
  const wb = xml(wbTexte);
  const cibles = {};
  const rels = await z.lire("xl/_rels/workbook.xml.rels");
  if (rels) for (const r of tous(xml(rels), "Relationship")) cibles[r.getAttribute("Id")] = r.getAttribute("Target");
  const partages = [];
  const ss = await z.lire("xl/sharedStrings.xml");
  if (ss) for (const si of tous(xml(ss), "si")) partages.push(texteDe(si));
  const stylesDate = new Set();
  const st = await z.lire("xl/styles.xml");
  if (st) {
    const d = xml(st), formats = {};
    for (const nf of tous(d, "numFmt")) formats[nf.getAttribute("numFmtId")] = nf.getAttribute("formatCode") || "";
    const xfs = tous(d, "cellXfs")[0];
    if (xfs) Array.from(xfs.children).forEach((xf, i) => {
      const id = Number(xf.getAttribute("numFmtId")), code = (formats[id] || "").replace(/"[^"]*"|\[[^\]]*\]/g, "");
      if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (id >= 164 && /[dy]/i.test(code) && !/^[#0.,% ]+$/.test(code))) stylesDate.add(i);
    });
  }
  const feuilles = [];
  for (const s of tous(wb, "sheet")) {
    const rid = s.getAttributeNS(NS_REL, "id") || s.getAttribute("r:id");
    let cible = cibles[rid];
    if (!cible) continue;
    cible = cible.startsWith("/") ? cible.slice(1) : "xl/" + cible.replace(/^\.\//, "");
    const t = await z.lire(cible);
    if (t) feuilles.push({ nom: s.getAttribute("name") || "Feuille", lignes: lireFeuille(xml(t), partages, stylesDate) });
  }
  return feuilles;
}

function lireFeuille(doc, partages, stylesDate) {
  const lignes = [];
  for (const row of tous(doc, "row")) {
    const r = (Number(row.getAttribute("r")) || lignes.length + 1) - 1;
    const ligne = [];
    let auto = 0;
    for (const c of tous(row, "c")) {
      const ref = c.getAttribute("r");
      const i = ref ? indexColonne(ref) : auto;
      auto = i + 1;
      const t = c.getAttribute("t"), s = Number(c.getAttribute("s")) || 0;
      const vEl = tous(c, "v")[0], fEl = tous(c, "f")[0];
      const v = vEl ? vEl.textContent : null;
      let val = null;
      if (t === "s") val = partages[Number(v)] ?? "";
      else if (t === "inlineStr") val = texteDe(c);
      else if (t === "str" || t === "e") val = v ?? "";
      else if (t === "b") val = v === "1";
      else if (v !== null && v !== "") { val = Number(v); if (stylesDate.has(s) && isFinite(val)) val = { date: serieVersIso(val), serie: val }; }
      if (fEl) {
        const m = /HYPERLINK\(\s*"((?:[^"]|"")*)"/i.exec(fEl.textContent);
        if (m) val = { texte: val === null ? "" : String(val), lien: m[1].replace(/""/g, '"') };
      }
      ligne[i] = val;
    }
    lignes[r] = ligne;
  }
  return Array.from(lignes, (l) => l || []);
}

function decoderTexte(buf) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { return new TextDecoder("windows-1252").decode(buf); }
}
function lireCsv(texte) {
  texte = texte.replace(/^﻿/, "");
  const premiere = texte.split(/\r?\n/, 1)[0] || "";
  const sep = [";", ",", "\t"].map((s) => [s, premiere.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const lignes = [];
  let ligne = [], champ = "", guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const ch = texte[i];
    if (guillemets) {
      if (ch === '"') { if (texte[i + 1] === '"') { champ += '"'; i++; } else guillemets = false; }
      else champ += ch;
    } else if (ch === '"') guillemets = true;
    else if (ch === sep) { ligne.push(champ); champ = ""; }
    else if (ch === "\n") { ligne.push(champ); lignes.push(ligne); ligne = []; champ = ""; }
    else if (ch !== "\r") champ += ch;
  }
  if (champ !== "" || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  return lignes;
}

// Un fichier, quel qu'il soit : ses feuilles.
async function lireFichier(fichier) {
  const nom = fichier.name || "fichier";
  const buf = await fichier.arrayBuffer();
  if (/\.(csv|txt)$/i.test(nom)) return [{ nom: nom.replace(/\.[^.]+$/, ""), lignes: lireCsv(decoderTexte(buf)) }];
  return lireClasseur(buf);
}

/* ---------- Les colonnes, reconnues par leur titre ---------- */
const COLONNES = {
  nom: ["entreprise", "raison sociale", "societe", "nom", "denomination", "nom de l entreprise", "nom de la societe", "client", "prospect"],
  tel: ["telephone", "tel", "telephone fixe", "telephone portable", "portable", "mobile", "numero de telephone", "numero"],
  mail: ["mail", "email", "e mail", "courriel", "adresse mail", "adresse e mail"],
  site: ["site web", "site", "site internet", "web", "url"],
  source: ["source des coordonnees"],
  siren: ["siren"],
  siret: ["siret"],
  creation: ["creee le", "date de creation", "creation", "date creation", "cree le", "date de debut d activite"],
  activite: ["activite", "libelle activite", "activite principale", "libelle naf", "secteur d activite", "libelle ape"],
  naf: ["code naf", "naf", "ape", "code ape", "naf ape"],
  effectif: ["effectif", "tranche d effectif", "tranche effectif", "salaries", "tranche d effectif salarie"],
  dirigeant: ["dirigeant", "contact", "gerant", "nom du dirigeant", "interlocuteur"],
  qualite: ["qualite", "fonction"],
  adresse: ["adresse", "adresse complete", "adresse postale", "adresse de l etablissement"],
  cp: ["code postal", "cp"],
  ville: ["ville", "commune", "localite"],
  etab: ["etablissements ouverts"],
  temps: ["temps de route", "temps de trajet", "duree de trajet", "temps de route en voiture"],
  enseigne: ["enseigne", "nom commercial"],
  signes: ["signes reperes"],
  lat: ["latitude", "lat"],
  lon: ["longitude", "lon", "lng"],
  insee: ["code commune", "code insee", "insee", "code commune insee"],
  statut: ["statut"],
  note: ["note", "notes", "commentaire"],
  rappel: ["rappel le", "a rappeler le"],
  groupe: ["groupe", "commercial", "attribue a", "secteur"],
  maj: ["mis a jour le"]
};
const cleTitre = (t) => normaliser(t && typeof t === "object" ? t.texte || "" : t).replace(/[^a-z0-9]+/g, " ").trim();

function colonnesDe(entete) {
  const idx = {};
  entete.forEach((t, i) => {
    const k = cleTitre(t);
    if (!k) return;
    for (const champ in COLONNES) if (idx[champ] === undefined && COLONNES[champ].includes(k)) { idx[champ] = i; break; }
  });
  return idx;
}
// Une feuille de prospects : un titre de nom, et de quoi les placer (adresse, ville, code postal ou position).
function enteteProspects(f) {
  for (let r = 0; r < Math.min(8, f.lignes.length); r++) {
    const idx = colonnesDe(f.lignes[r] || []);
    if (idx.nom !== undefined && (idx.adresse !== undefined || idx.cp !== undefined || idx.ville !== undefined || idx.lat !== undefined)) return { ligne: r, idx };
  }
  return null;
}
// La feuille « Recherche » d'un export : ce qui l'a produit, pour l'historique.
function resumeRecherche(feuilles) {
  const f = feuilles.find((x) => normaliser(x.nom) === "recherche");
  if (!f) return "";
  const kv = {};
  f.lignes.forEach((l) => { if (l && l[0]) kv[normaliser(brut(l[0]))] = brut(l[1]); });
  return [kv.ville, kv.rayon || (kv.zone ? kv.zone.split(" (")[0] : ""), kv["creees depuis"] ? "créées depuis " + kv["creees depuis"] : "", kv["extrait le"] ? "extrait le " + kv["extrait le"] : ""].filter(Boolean).join(", ");
}

function brut(c) {
  if (c === null || c === undefined) return "";
  if (typeof c === "object") return String(c.date || c.texte || "").trim();
  if (typeof c === "boolean") return c ? "Oui" : "Non";
  return String(c).trim();
}
function lienDe(c) { return c && typeof c === "object" && c.lien ? c.lien : ""; }
function nombre(c) {
  if (c === null || c === undefined || c === "") return null;
  const n = typeof c === "number" ? c : parseFloat(String(typeof c === "object" ? c.texte : c).replace(",", "."));
  return isFinite(n) ? n : null;
}
function dateIso(c) {
  if (!c) return "";
  if (typeof c === "object" && c.date) return c.date;
  if (typeof c === "number") return c > 20000 && c < 80000 ? serieVersIso(c) : "";
  const t = brut(c);
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return m[1] + "-" + m[2] + "-" + m[3];
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(t);
  if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
  return "";
}
// Un numéro français lisible ; un numéro étranger reste tel quel.
function telephone(t) {
  let s = typeof t === "number" ? String(Math.round(t)) : brut(t);
  if (!s) return "";
  const premier = s.split(/[,;/|]| ou | et /)[0].trim();
  let c = premier.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
  if (c.startsWith("+33")) c = "0" + c.slice(3);
  else if (c.startsWith("0033")) c = "0" + c.slice(4);
  else if (/^[1-9]\d{8}$/.test(c)) c = "0" + c;
  return /^0[1-9]\d{8}$/.test(c) ? c.replace(/(\d{2})(?=\d)/g, "$1 ") : premier;
}
function inseeDe(t) {
  let s = brut(typeof t === "number" ? String(t) : t).toUpperCase().replace(/\s/g, "");
  if (/^\d{4}$/.test(s)) s = "0" + s;
  return /^(\d{5}|2[AB]\d{3})$/.test(s) ? s : "";
}

const LIBELLES_STATUT = {};
function prospectDepuis(ligne, idx, origine) {
  const cel = (k) => (idx[k] === undefined ? null : ligne[idx[k]]);
  const v = (k) => brut(cel(k));
  const nom = v("nom");
  if (!nom) return null;
  let siren = chiffres(v("siren")), siret = chiffres(v("siret"));
  if (siren && siren.length < 9) siren = siren.padStart(9, "0");
  if (siret && siret.length < 14) siret = siret.padStart(14, "0");
  if (!siren && siret.length === 14) siren = siret.slice(0, 9);
  let cp = chiffres(v("cp"));
  if (cp.length === 4) cp = "0" + cp;
  if (cp.length !== 5) cp = "";
  let mail = lienDe(cel("mail")).replace(/^mailto:/i, "") || v("mail");
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(mail)) mail = "";
  let site = lienDe(cel("site")) || v("site");
  if (site && !/^https?:\/\//i.test(site)) site = /\./.test(site) && !/\s/.test(site) && !/@/.test(site) ? "https://" + site : "";
  const lat = nombre(cel("lat")), lon = nombre(cel("lon"));
  const placee = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0);
  const p = {
    nom, enseigne: v("enseigne"), siren, siret, tel: telephone(cel("tel")), mail: mail.toLowerCase(), site, source: v("source"),
    creation: dateIso(cel("creation")), activite: v("activite"), naf: v("naf").toUpperCase(), effectif: v("effectif"),
    dirigeant: v("dirigeant"), qualite: v("qualite"), adresse: v("adresse"), cp, ville: v("ville"), insee: inseeDe(cel("insee")),
    lat: placee ? lat : null, lon: placee ? lon : null, geo: placee ? "fichier" : "",
    etab: nombre(cel("etab")), signes: v("signes"), tempsRoute: v("temps"), origines: [origine]
  };
  const statut = LIBELLES_STATUT[normaliser(v("statut"))];
  const note = v("note"), rappel = dateIso(cel("rappel")), groupe = v("groupe"), maj = v("maj");
  if (statut !== undefined || note || rappel || groupe) p.etatImporte = { statut: statut || "", note, rappel, groupe, maj };
  return p;
}
function idProspect(p) {
  if (p.siret) return p.siret;
  if (p.siren) return p.siren + "|" + normaliser(p.adresse || p.cp + " " + p.ville);
  return "x|" + normaliser(p.nom) + "|" + (p.cp || normaliser(p.ville));
}

// Tout un fichier : ses prospects (par feuille choisie), et ce qu'il dit de sa recherche.
function prospectsDuFichier(feuilles, nomFichier, choisies) {
  const sortie = [];
  const candidates = feuilles.map((f) => ({ f, e: enteteProspects(f) })).filter((x) => x.e);
  for (const { f, e } of candidates) {
    if (choisies && !choisies.includes(f.nom)) continue;
    const origine = nomFichier + (candidates.length > 1 ? " (" + f.nom + ")" : "");
    for (let r = e.ligne + 1; r < f.lignes.length; r++) {
      const p = prospectDepuis(f.lignes[r] || [], e.idx, origine);
      if (p) sortie.push(p);
    }
  }
  return sortie;
}

/* ---------- Les rendez-vous : une feuille avec une date, une heure et de quoi savoir où aller ---------- */
const COLONNES_RDV = {
  date: ["date", "date du rdv", "date rdv", "date de rdv", "date du rendez vous", "date rendez vous", "rendez vous le", "jour", "le", "date et heure", "date heure", "date et heure du rdv"],
  heure: ["heure", "horaire", "heure du rdv", "heure rdv", "heure du rendez vous", "heure de debut", "debut", "a"],
  duree: ["duree", "duree min", "duree en minutes", "duree minutes"],
  commercial: ["commercial", "commerciale", "ic", "vendeur", "vendeuse", "collaborateur", "collaboratrice", "conseiller", "conseillere", "attribue a", "pour", "rdv pour", "ingenieur commercial"],
  nom: ["entreprise", "client", "prospect", "societe", "raison sociale", "nom", "denomination", "titre", "objet", "entreprise ou lieu", "rendez vous avec"],
  adresse: ["adresse", "adresse complete", "adresse postale", "adresse du rdv", "lieu"],
  cp: ["code postal", "cp"],
  ville: ["ville", "commune", "localite"],
  tel: ["telephone", "tel", "portable", "mobile", "numero de telephone"],
  note: ["note", "notes", "commentaire", "commentaires", "objet du rdv"],
  lat: ["latitude", "lat"],
  lon: ["longitude", "lon", "lng"],
  siret: ["siret"],
  siren: ["siren"],
  type: ["type", "type de rdv"],
  etat: ["etat", "statut du rdv", "etat du rdv"]
};
function colonnesRdvDe(entete) {
  const idx = {};
  entete.forEach((t, i) => {
    const k = cleTitre(t);
    if (!k) return;
    for (const champ in COLONNES_RDV) if (idx[champ] === undefined && COLONNES_RDV[champ].includes(k)) { idx[champ] = i; break; }
  });
  return idx;
}
// Une heure : fraction de jour d'Excel (heure seule, ou date et heure), ou texte « 9h30 », « 09:30 », « 14 h ». En minutes.
function heureDe(c) {
  if (c === null || c === undefined || c === "") return null;
  const serie = typeof c === "number" ? c : (typeof c === "object" && typeof c.serie === "number" ? c.serie : null);
  if (serie !== null) {
    const m = Math.round((serie - Math.floor(serie)) * 1440);
    return m > 0 && m < 1440 ? m : null;
  }
  const x = /(\d{1,2})\s*[hH:]\s*(\d{2})?/.exec(brut(c));
  if (!x) return null;
  const hh = Number(x[1]), mm = Number(x[2] || 0);
  return hh < 24 && mm < 60 ? hh * 60 + mm : null;
}
function dureeDe(c) {
  if (c === null || c === undefined || c === "") return null;
  if (typeof c === "number") return c < 1 ? Math.round(c * 1440) : Math.round(c);
  if (typeof c === "object" && typeof c.serie === "number") return Math.round((c.serie % 1) * 1440) || null;
  const t = normaliser(brut(c));
  let m = /(\d+)\s*h\s*(\d+)?/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2] || 0);
  m = /(\d+)/.exec(t);
  return m ? Number(m[1]) : null;
}
function enteteRdv(f) {
  for (let r = 0; r < Math.min(8, f.lignes.length); r++) {
    const idx = colonnesRdvDe(f.lignes[r] || []);
    if (idx.date === undefined || (idx.nom === undefined && idx.adresse === undefined && idx.ville === undefined)) continue;
    if (idx.heure !== undefined) return { ligne: r, idx };
    if (f.lignes.slice(r + 1, r + 8).some((l) => l && heureDe(l[idx.date]) !== null)) return { ligne: r, idx };
  }
  return null;
}
function rdvsDuFichier(feuilles, nomFichier) {
  const sortie = [];
  for (const f of feuilles) {
    const e = enteteRdv(f);
    if (!e) continue;
    const idx = e.idx;
    for (let r = e.ligne + 1; r < f.lignes.length; r++) {
      const l = f.lignes[r] || [];
      const cel = (k) => (idx[k] === undefined ? null : l[idx[k]]);
      const v = (k) => brut(cel(k));
      const date = dateIso(cel("date"));
      const minutes = idx.heure !== undefined ? heureDe(cel("heure")) : heureDe(cel("date"));
      if (!date || minutes === null) continue;
      let cp = chiffres(v("cp"));
      if (cp.length === 4) cp = "0" + cp;
      const lat = nombre(cel("lat")), lon = nombre(cel("lon"));
      const placee = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0);
      const type = normaliser(v("type")), et = normaliser(v("etat"));
      sortie.push({
        date, heure: hhmm(minutes), duree: Math.max(10, Math.min(480, dureeDe(cel("duree")) || 60)),
        commercialNom: v("commercial"), titre: v("nom"), adresse: v("adresse"), cp: cp.length === 5 ? cp : "", ville: v("ville"),
        tel: telephone(cel("tel")), note: v("note"), siret: chiffres(v("siret")), siren: chiffres(v("siren")),
        lat: placee ? lat : null, lon: placee ? lon : null, geo: placee ? "fichier" : "",
        type: /visite/.test(type) ? "visite" : "rdv", statut: /annul/.test(et) ? "annule" : /fait|realise|effectue|termine/.test(et) ? "fait" : "prevu",
        source: "import", origine: nomFichier + (feuilles.length > 1 ? " (" + f.nom + ")" : "")
      });
    }
  }
  return sortie;
}
