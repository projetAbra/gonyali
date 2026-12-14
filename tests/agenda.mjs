// Lecture des agendas Outlook : séries anciennes, occurrences déplacées, exclusions, nombre d'occurrences.
// Les fonctions sont reprises telles quelles des sources de l'application. Lancer avec : TZ=Europe/Paris node tests/agenda.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const racine = fileURLToPath(new URL("..", import.meta.url));
const lire = (f) => readFileSync(racine + f, "utf8").split("\n");

// Une fonction de premier niveau : de sa ligne « function nom( » jusqu'à la prochaine ligne de premier niveau.
function extraire(lignes, nom) {
  const i = lignes.findIndex((l) => l.startsWith("function " + nom + "("));
  assert.ok(i >= 0, "fonction introuvable : " + nom);
  let j = i + 1;
  while (j < lignes.length && (lignes[j] === "" || /^[\s}]/.test(lignes[j]))) j++;
  return lignes.slice(i, j).join("\n");
}
const base = lire("src/js/01-base.js"), agenda = lire("src/js/09b-agenda-plus.js");
const code = [
  ...["dateLocale", "isoLocal", "aujourdhui", "ajouterJours", "jourSemaine"].map((n) => extraire(base, n)),
  ...["texteIcs", "dateIcs", "dureeIcs", "evenementsIcs", "occurrencesIcs", "retirerOccurrencesRemplacees"].map((n) => extraire(agenda, n))
].join("\n");
const f = new Function(code + "\nreturn { aujourdhui, ajouterJours, jourSemaine, evenementsIcs, occurrencesIcs, retirerOccurrencesRemplacees };")();

const auj = f.aujourdhui(), debut = f.ajouterJours(auj, -7), fin = f.ajouterJours(auj, 60);
const compact = (iso) => iso.replace(/-/g, "");
const ev = (lignes) => "BEGIN:VEVENT\r\n" + lignes.join("\r\n") + "\r\nEND:VEVENT\r\n";
const calendrier = (...evs) => "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + evs.join("") + "END:VCALENDAR\r\n";
const occurrences = (texte) => f.retirerOccurrencesRemplacees(f.evenementsIcs(texte))
  .map((e) => ({ uid: e.UID.val, remplace: !!e["RECURRENCE-ID"], o: f.occurrencesIcs(e, debut, fin) }));

// Le lundi qui commence une série, il y a un peu plus de deux ans.
let lundi = f.ajouterJours(auj, -800);
while (f.jourSemaine(lundi) !== 1) lundi = f.ajouterJours(lundi, -1);
const lundisFenetre = [];
for (let d = debut; d <= fin; d = f.ajouterJours(d, 1)) if (f.jourSemaine(d) === 1) lundisFenetre.push(d);
const lundiSuivant = lundisFenetre.find((d) => d > auj);

// 1. Une réunion chaque lundi depuis plus de deux ans : chaque lundi de la fenêtre, à la bonne heure.
{
  const [r] = occurrences(calendrier(ev(["UID:serie-lundi", "DTSTART;TZID=Romance Standard Time:" + compact(lundi) + "T090000",
    "DTEND;TZID=Romance Standard Time:" + compact(lundi) + "T100000", "RRULE:FREQ=WEEKLY;BYDAY=MO", "SUMMARY:Réunion d'équipe"])));
  assert.deepEqual(r.o.map((x) => x.jour), lundisFenetre);
  assert.ok(r.o.every((x) => x.minutes === 540 && x.duree === 60));
}

// 2. Une occurrence déplacée au mardi : le lundi d'origine disparaît, le mardi apparaît une seule fois.
{
  const mardi = f.ajouterJours(lundiSuivant, 1);
  const res = occurrences(calendrier(
    ev(["UID:serie-lundi", "DTSTART;TZID=Romance Standard Time:" + compact(lundi) + "T090000", "DTEND;TZID=Romance Standard Time:" + compact(lundi) + "T100000",
      "RRULE:FREQ=WEEKLY;BYDAY=MO", "SUMMARY:Réunion d'équipe"]),
    ev(["UID:serie-lundi", "RECURRENCE-ID;TZID=Romance Standard Time:" + compact(lundiSuivant) + "T090000",
      "DTSTART;TZID=Romance Standard Time:" + compact(mardi) + "T150000", "DTEND;TZID=Romance Standard Time:" + compact(mardi) + "T160000", "SUMMARY:Réunion d'équipe"])));
  const serie = res.find((x) => !x.remplace), deplacee = res.find((x) => x.remplace);
  assert.ok(!serie.o.some((x) => x.jour === lundiSuivant), "le lundi d'origine doit disparaître");
  assert.equal(serie.o.length, lundisFenetre.length - 1);
  assert.deepEqual(deplacee.o.map((x) => [x.jour, x.minutes]), [[mardi, 900]]);
}

// 3. Un jour sur deux depuis trois ans : le rythme de la série est gardé dans la fenêtre.
{
  const depart = f.ajouterJours(auj, -1001);
  const [r] = occurrences(calendrier(ev(["UID:un-jour-sur-deux", "DTSTART:" + compact(depart) + "T070000Z", "DURATION:PT30M", "RRULE:FREQ=DAILY;INTERVAL=2"])));
  const attendus = [];
  for (let k = 0; ; k += 2) { const d = f.ajouterJours(depart, k); if (d > fin) break; if (d >= debut) attendus.push(d); }
  assert.deepEqual(r.o.map((x) => x.jour), attendus);
  assert.ok(r.o.every((x) => x.duree === 30));
}

// 4. Une série limitée à 4 occurrences, commencée il y a deux semaines, avec une date exclue.
{
  const depart = f.ajouterJours(auj, -14), exclue = f.ajouterJours(depart, 7);
  const [r] = occurrences(calendrier(ev(["UID:quatre-fois", "DTSTART;TZID=Romance Standard Time:" + compact(depart) + "T140000",
    "DTEND;TZID=Romance Standard Time:" + compact(depart) + "T150000", "RRULE:FREQ=WEEKLY;COUNT=4", "EXDATE;TZID=Romance Standard Time:" + compact(exclue) + "T140000"])));
  const attendus = [0, 7, 14, 21].map((k) => f.ajouterJours(depart, k)).filter((d) => d >= debut && d !== exclue);
  assert.deepEqual(r.o.map((x) => x.jour), attendus);
}

// 5. Une série terminée (UNTIL) avant la fenêtre : plus rien.
{
  const [r] = occurrences(calendrier(ev(["UID:finie", "DTSTART:" + compact(f.ajouterJours(auj, -500)) + "T080000Z",
    "RRULE:FREQ=WEEKLY;UNTIL=" + compact(f.ajouterJours(auj, -30)) + "T235959Z"])));
  assert.equal(r.o.length, 0);
}

console.log("Gonyali : lecture des agendas OK (" + lundisFenetre.length + " lundis dans la fenêtre).");
