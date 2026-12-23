// Les calculs de Gonyali, sans écran : le calendrier, la projection de fin de mois, ce que l'outil apprend des appels, le meilleur
// moment pour appeler et le meilleur ordre des visites. Chaque règle est confrontée à un résultat connu, ou à des milliers de
// tirages au hasard : un conseil ne doit pas naître du hasard, et une fourchette doit tenir ce qu'elle promet.
// Le code vient tel quel des sources de l'application. Lancer avec : TZ=Europe/Paris node tests/calculs.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const racine = fileURLToPath(new URL("..", import.meta.url));
const lire = (f) => readFileSync(racine + f, "utf8");
function extraire(fichier, nom) {
  const lignes = lire(fichier).split("\n");
  const i = lignes.findIndex((l) => l.startsWith("function " + nom + "(") || l.startsWith("const " + nom + " = "));
  assert.ok(i >= 0, "introuvable : " + nom);
  let j = i + 1;
  while (j < lignes.length && (lignes[j] === "" || /^[\s}]/.test(lignes[j]))) j++;
  return lignes.slice(i, j).join("\n");
}
const morceaux = [
  ...["fmt", "fmt1", "dateLocale", "isoLocal", "aujourdhui", "ajouterJours", "jourSemaine", "minutesDe", "maintenantMinutes", "pluriel"].map((n) => extraire("src/js/01-base.js", n)),
  ...["JOINTS", "ISSUES_FINALES"].map((n) => extraire("src/js/05-donnees.js", n)),
  ...["km", "trajetEstime"].map((n) => extraire("src/js/04-geo.js", n)),
  "const plusTard = (fn) => fn, etat = { etats: {}, prospects: [], campagnes: [] };",
  "const VISITE = 20, posDe = (x) => (x && x.lat !== null && x.lat !== undefined ? [x.lat, x.lon] : null);",
  "let journee = [], agence = null;",
  "const rdvsDu = (id, date) => journee.filter((r) => r.date === date).sort((a, b) => (a.heure < b.heure ? -1 : 1));",
  "const lieuxJournee = () => ({ depart: agence, retour: agence });",
  lire("src/js/05e-intelligence.js"),
  ...["REPOS", "deroulerVisites", "plagesDe", "routePlage", "meilleurOrdre", "ordreApproche", "routeJournee", "conseilOrdre"].map((n) => extraire("src/js/09c-terrain.js", n))
];
const f = new Function(morceaux.join("\n") + "\nreturn { seuilNet, poidsMoyenne, joursFeries, jourOuvre, joursOuvres, projeterMois, analyserAppels, valeurApprise, meilleurCreneau, chanceJoindre, interetMaintenant, rangEssai, numeroDouteux, familleDe, ecartNet, meilleurOrdre, routeJournee, conseilOrdre, routePlage, plagesDe, ajouterJours, aujourdhui, isoLocal, dateLocale, APPRENTISSAGE, etat, poser: (l, a) => { journee = l; agence = a; } };")();

// Un hasard à graine : deux lancements donnent les mêmes tirages.
function hasard(graine) { let a = graine >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const poisson = (r, m) => { const l = Math.exp(-m); let k = 0, p = 1; do { k++; p *= r(); } while (p > l); return k - 1; };

// 1. Les jours fériés de 2026, 2027 et 2030, calculés à la main depuis la date de Pâques.
{
  const attendus = { 2026: ["2026-04-06", "2026-05-14", "2026-05-25"], 2027: ["2027-03-29", "2027-05-06", "2027-05-17"], 2030: ["2030-04-22", "2030-05-30", "2030-06-10"] };
  for (const an of Object.keys(attendus)) {
    const l = f.joursFeries(+an);
    assert.equal(l.size, 11, an);
    attendus[an].concat([an + "-01-01", an + "-05-01", an + "-05-08", an + "-07-14", an + "-08-15", an + "-11-01", an + "-11-11", an + "-12-25"]).forEach((d) => assert.ok(l.has(d), d));
  }
  assert.equal(f.joursOuvres("2026-12-01", "2026-12-31").length, 22);     // vingt-trois jours de semaine, moins le vendredi 25
  assert.ok(!f.jourOuvre("2026-12-25") && !f.jourOuvre("2026-12-26") && f.jourOuvre("2026-12-24"));
}

// 2. La projection : un rythme régulier se prolonge, l'objectif atteint se dit, et trop peu de recul ne donne rien.
{
  const auj = "2026-12-14", passes = f.joursOuvres("2026-10-26", "2026-12-11");
  const l = passes.flatMap((d) => [d, d, d]);
  const p = f.projeterMois(l, 60, { aujourdhui: auj, minutes: 540 });
  assert.equal(p.fait, 9 * 3);
  assert.ok(Math.abs(p.rythme - 3) < 1e-9);
  assert.ok(Math.abs(p.attendu - 22 * 3) < 1e-6, String(p.attendu));
  assert.ok(p.bas <= 66 && p.haut >= 66 && p.bas >= p.fait);
  assert.ok(Math.abs(p.besoin - (60 - 27) / 13) < 1e-9);
  assert.equal(f.projeterMois(l, 20, { aujourdhui: auj, minutes: 540 }).atteint, true);
  const peu = f.projeterMois(["2026-12-10", "2026-12-11"], 30, { aujourdhui: auj, minutes: 540 });
  assert.equal(peu.attendu, null);
  assert.equal(peu.fait, 2);

  // La fourchette promet huit mois sur dix. Mille cinq cents mois tirés au hasard, à des rythmes différents, avec des jours inégaux.
  const r = hasard(7);
  let dedans = 0;
  const essais = 1500;
  for (let i = 0; i < essais; i++) {
    const rythme = .8 + r() * 6, jours = [], fin = [];
    f.joursOuvres("2026-10-01", "2026-12-31").forEach((d) => { const n = poisson(r, rythme * (.7 + .6 * r())); for (let k = 0; k < n; k++) (d < auj ? jours : fin).push(d); });
    const q = f.projeterMois(jours, 0, { aujourdhui: auj, minutes: 540 }), total = q.fait + fin.length;
    if (total >= q.bas && total <= q.haut) dedans++;
  }
  assert.ok(dedans / essais > .76 && dedans / essais < .92, "fourchette tenue " + Math.round(100 * dedans / essais) + " fois sur cent");
  console.log("Projection : la fourchette contient le résultat " + Math.round(100 * dedans / essais) + " fois sur 100, pour 80 promises.");
}

// Des appels tirés au hasard : la chance de joindre et de prendre rendez-vous dépend de ce qu'on veut faire apparaître.
const METIERS = ["56.10A", "43.21A", "96.02A", "70.22Z", "47.71Z"];
function tirer(r, n, joindre, prendre) {
  const l = [];
  for (let i = 0; i < n; i++) {
    const naf = METIERS[Math.floor(r() * METIERS.length)], hh = [9, 10, 11, 14, 15, 16, 17][Math.floor(r() * 7)];
    const p = { id: "p" + i, naf, famille: f.familleDe(naf), creation: "2026-06-01", effectifG: r() < .5 ? "0" : "1-9", tel: r() < .5 ? "0231000000" : "0600000000", signes: "", mois: 5 };
    const le = new Date(2026, 10, 2 + Math.floor(r() * 5), hh, Math.floor(r() * 60));
    const joint = r() < joindre(naf, hh);
    l.push({ p, le, issue: !joint ? "injoignable" : r() < prendre(naf, p) ? "rdv" : "refus", rang: "e1" });
  }
  return l;
}

// 3. Trop peu d'appels : rien ne change. Assez d'appels, sans aucune différence réelle : presque rien ne se dit.
{
  const r = hasard(11);
  const peu = f.analyserAppels(tirer(r, 140, () => .4, () => .3));
  assert.equal(peu.confiance, 0);
  assert.deepEqual(f.valeurApprise({ id: "x", famille: "resto", effectifG: "0", tel: "", signes: "" }, peu), { facteur: 1, raisons: [] });
  let faux = 0, creneaux = 0, creneauxMetier = 0;
  const essais = 400, facteurs = [], interets = [];
  for (let i = 0; i < essais; i++) {
    const a = f.analyserAppels(tirer(r, 1200, () => .4, () => .25));
    if (Object.keys(a.groupes.famille).some((k) => a.groupes.famille[k].sur && a.groupes.famille[k].net > 0)) faux++;
    if (f.meilleurCreneau(a, "")) creneaux++;
    if (Object.keys(a.parFamille).some((k) => (f.meilleurCreneau(a, k) || {}).source === "metier")) creneauxMetier++;
    METIERS.forEach((naf) => { facteurs.push(Math.abs(Math.log(f.valeurApprise({ id: "x", famille: f.familleDe(naf), effectifG: "0", tel: "0231000000", signes: "", mois: 5 }, a).facteur))); interets.push(Math.abs(Math.log(f.interetMaintenant({ id: "x", famille: f.familleDe(naf) }, a, new Date(2026, 10, 3, 10, 30))))); });
  }
  const neuf = (l) => Math.exp(l.sort((x, y) => x - y)[Math.floor(l.length * .9)]) - 1;
  assert.ok(faux / essais < .08, "métiers portés à tort : " + faux + " sur " + essais);
  assert.ok(creneaux / essais < .05 && creneauxMetier / essais < .08, "créneaux annoncés à tort : " + creneaux + " et " + creneauxMetier + " sur " + essais);
  assert.ok(neuf(facteurs) < .3 && neuf(interets) < .2, "le hasard bouscule l'ordre : " + neuf(facteurs) + ", " + neuf(interets));
  console.log("Hasard pur : un métier mis en avant à tort " + Math.round(1000 * faux / essais) / 10 + " fois sur 100, une heure pour l'équipe " + Math.round(1000 * creneaux / essais) / 10 + ", pour l'un des métiers " + Math.round(1000 * creneauxMetier / essais) / 10
    + " ; neuf fois sur dix, la note bouge de moins de " + Math.round(100 * neuf(facteurs)) + " % et l'heure de moins de " + Math.round(100 * neuf(interets)) + " %.");
  // Les seuils connus de la loi normale, pour une fausse annonce sur vingt parmi un, deux, cinq, dix et vingt groupes.
  [[1, 1.645], [2, 1.960], [5, 2.326], [10, 2.576], [20, 2.807]].forEach(([k, z]) => assert.ok(Math.abs(f.seuilNet(k) - z) < .002, k + " : " + f.seuilNet(k)));
}

// 4. Une vraie différence se retrouve : la restauration prend deux fois plus de rendez-vous, et répond l'après-midi.
{
  const r = hasard(23);
  let metier = 0, heure = 0, ordre = 0;
  const essais = 200;
  for (let i = 0; i < essais; i++) {
    const a = f.analyserAppels(tirer(r, 1500, (naf, hh) => (naf === "56.10A" ? (hh === 15 || hh === 16 ? .7 : .25) : .4), (naf) => (naf === "56.10A" ? .5 : .2)));
    const v = (naf) => f.valeurApprise({ id: "x", famille: f.familleDe(naf), effectifG: "0", tel: "0231000000", signes: "", mois: 5 }, a).facteur;
    if (a.groupes.famille.resto.sur && a.groupes.famille.resto.net > 0 && a.groupes.famille.resto.valeur >= 1.15) metier++;
    const c = f.meilleurCreneau(a, "resto");
    if (c && c.source === "metier" && c.de <= 15 && c.a >= 16 && c.de >= 14 && c.a <= 18) heure++;
    if (v("56.10A") > Math.max(...METIERS.slice(1).map(v))) ordre++;
    assert.ok(f.interetMaintenant({ id: "x", famille: "resto" }, a, new Date(2026, 10, 3, 15, 30)) > f.interetMaintenant({ id: "x", famille: "resto" }, a, new Date(2026, 10, 3, 10, 30)));
  }
  assert.ok(metier / essais > .9 && heure / essais > .9 && ordre / essais > .97, JSON.stringify({ metier, heure, ordre, essais }));
  console.log("Vraie différence : métier retrouvé " + Math.round(100 * metier / essais) + " fois sur 100, heure " + Math.round(100 * heure / essais) + " fois sur 100.");
}

// 5. Les essais successifs, et le numéro qui ne répond jamais.
{
  const nr = (le) => ({ issue: "injoignable", le });
  assert.equal(f.rangEssai([]), "e1");
  assert.equal(f.rangEssai([nr("2026-12-01T09:00:00Z")]), "e2");
  assert.equal(f.rangEssai([nr(1), nr(2), nr(3), nr(4), nr(5)]), "e4");
  assert.equal(f.rangEssai([nr(1), { issue: "rappeler" }]), "rappel");
  assert.equal(f.rangEssai([{ issue: "refus" }]), "");
  f.etat.etats.d = { appels: ["2026-12-01T09:00:00", "2026-12-02T15:00:00", "2026-12-04T10:00:00", "2026-12-08T17:00:00"].map(nr) };
  assert.deepEqual(f.numeroDouteux({ id: "d", tel: "02 31 00 00 00" }), { essais: 4, moments: 4 });
  f.etat.etats.m = { appels: ["2026-12-01T09:00:00", "2026-12-01T09:20:00", "2026-12-01T10:00:00", "2026-12-01T11:00:00"].map(nr) };
  assert.equal(f.numeroDouteux({ id: "m", tel: "02 31 00 00 00" }), null);     // quatre essais le même matin ne prouvent rien
  f.etat.etats.r = { appels: f.etat.etats.d.appels.concat({ issue: "refus", le: "2026-12-09T09:00:00" }) };
  assert.equal(f.numeroDouteux({ id: "r", tel: "02 31 00 00 00" }), null);
}

// 6. Le meilleur ordre des visites, comparé à toutes les possibilités essayées une à une : aucune ne fait mieux, et jamais un
//    rendez-vous fixe en retard. Puis une journée de dix visites, en un temps qui ne se sent pas.
{
  const r = hasard(5), date = f.ajouterJours(f.aujourdhui(), 7), c = { id: "c", debut: "08:30", fin: "18:30" };
  const permutations = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => permutations(l.filter((_, j) => j !== i)).map((s) => [x].concat(s))));
  let ecartMax = 0, ecarts = 0, essais = 0, casees = 0;
  for (let i = 0; i < 120; i++) {
    const lieu = () => ({ lat: 49.18 + (r() - .5) * .5, lon: -.37 + (r() - .5) * .7 }), agence = lieu(), nb = 2 + Math.floor(r() * 3);
    const visites = Array.from({ length: nb }, (_, k) => Object.assign(lieu(), { id: "v" + k, type: "visite", statut: "prevu", date, heure: "09:0" + k, duree: 20 }));
    const fixes = [["11:00", 45], ["15:00", 60]].slice(0, 1 + Math.floor(r() * 2)).map(([heure, duree], k) => Object.assign(lieu(), { id: "f" + k, type: "rdv", statut: "prevu", date, heure, duree }));
    f.poser(visites.concat(fixes), agence);
    const o = f.meilleurOrdre(c, date);
    if (o.dehors.length) continue;
    casees++;
    const plages = f.plagesDe(c, date), total = (rep) => plages.reduce((s, p, k) => { const x = f.routePlage(p, rep[k]); return s + (x ? x.route : Infinity); }, 0);
    const trouve = total(plages.map((p) => { const de = p.de, a = p.a; return o.places.filter((x) => x.minutes >= de && x.minutes < a).map((x) => x.v); }));
    // Toutes les répartitions entre les plages, dans tous les ordres.
    let mieux = Infinity;
    permutations(visites).forEach((ordre) => {
      const couper = (reste, k, rep) => { if (k === plages.length - 1) { mieux = Math.min(mieux, total(rep.concat([reste]))); return; } for (let n = 0; n <= reste.length; n++) couper(reste.slice(n), k + 1, rep.concat([reste.slice(0, n)])); };
      couper(ordre, 0, []);
    });
    assert.ok(isFinite(trouve) && isFinite(mieux));
    const e = trouve - mieux;
    assert.ok(e > -1e-6);
    essais++; ecarts += e; ecartMax = Math.max(ecartMax, e);
    // Les rendez-vous fixes ne bougent pas et ne prennent pas de retard.
    assert.equal(f.routeJournee(c, date, new Map(o.places.map((x) => [x.v, x.minutes]))).retards, 0);
    assert.ok(o.places.every((x) => x.v.type === "visite" && x.minutes % 5 === 0));
  }
  assert.ok(essais > 60, "trop peu de journées où tout tient : " + essais);
  assert.ok(ecartMax < 1e-6, "écart moyen " + ecarts / essais + ", le pire " + ecartMax);
  const lieu = () => ({ lat: 49.18 + (r() - .5) * .3, lon: -.37 + (r() - .5) * .4 });
  f.poser(Array.from({ length: 10 }, (_, k) => Object.assign(lieu(), { id: "v" + k, type: "visite", statut: "prevu", date, heure: "09:0" + k, duree: 20 })).concat([Object.assign(lieu(), { id: "f", type: "rdv", statut: "prevu", date, heure: "14:30", duree: 60 })]), lieu());
  const debut = performance.now(), dix = f.meilleurOrdre(c, date), duree = performance.now() - debut;
  assert.equal(dix.places.length + dix.dehors.length, 10);
  assert.ok(duree < 400, "dix visites en " + Math.round(duree) + " ms");
  console.log("Ordre des visites : le meilleur possible sur " + essais + " journées vérifiées une à une ; dix visites ordonnées en " + Math.round(duree) + " ms.");
}

console.log("Calculs : calendrier, projection, apprentissage, heures, essais et ordre des visites OK.");
