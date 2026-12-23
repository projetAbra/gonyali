/* Gonyali by Serhat. Pensé et conçu par Serhat ERKUL.
   Les outils de base : construction du DOM, typographie française, dates et heures, stockage local, messages, dialogues. */
"use strict";

const NOM_OUTIL = "Gonyali by Serhat";
const SIGNATURE = "Pensé et conçu par Serhat ERKUL";
const NS_SVG = "http://www.w3.org/2000/svg";
const fmt = new Intl.NumberFormat("fr-FR");
const fmt1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const fmtPct = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });
const fmtDate = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const fmtMois = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });
const fmtJour = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const fmtJourCourt = new Intl.DateTimeFormat("fr-FR", { weekday: "short" });
const REDUIT = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

// La typographie française à l'affichage : espace insécable avant : ; ! ? et à l'intérieur des guillemets, apostrophe courbe.
const NBSP = String.fromCharCode(160);
function fr(t) {
  return String(t).replace(/'/g, "\u2019").replace(/ ([:;!?\u00bb])/g, NBSP + "$1").replace(/\u00ab /g, "\u00ab" + NBSP);
}

// h("div", { class, style, onclick, … }, enfants…) : les textes passent par fr().
function h(tag, attrs, ...enfants) {
  const svg = tag.startsWith("svg:");
  const el = svg ? document.createElementNS(NS_SVG, tag.slice(4)) : document.createElement(tag);
  if (attrs) {
    for (const k in attrs) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") { if (svg) el.setAttribute("class", v); else el.className = v; }
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else if (k === "checked") el.checked = !!v;
      else if (k === "texte") el.textContent = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
  }
  return ajouter(el, enfants);
}
function ajouter(el, enfants) {
  for (const c of [enfants].flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === "") continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(fr(c)));
  }
  return el;
}
function vider(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

// Les icônes, tracées à la main (24 × 24, trait).
const ICONES = {
  importer: "M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3",
  exporter: "M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3",
  menu: "M5 12h.01M12 12h.01M19 12h.01",
  filtre: "M4 6h16M7 12h10M10 18h4",
  liste: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  route: "M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 18h6.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H16",
  groupe: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8.5 1a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM2.5 19a5.5 5.5 0 0 1 11 0M14 19a4.5 4.5 0 0 1 7.5-3.4",
  personne: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8.5a7 7 0 0 1 14 0",
  rayon: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-9h9",
  temps: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l3 2",
  lasso: "M7 17c-2.5-1.5-4-3.6-4-6 0-4.4 4-8 9-8s9 3.6 9 8-4 8-9 8c-1.4 0-2.7-.3-3.9-.8M7 17l-1.5 3.5M7 17a2 2 0 1 1 2 1",
  croix: "M6 6l12 12M18 6 6 18",
  fleche: "M15 18 9 12l6-6",
  chevron: "m9 6 6 6-6 6",
  telephone: "M5 4h3l2 5-2.5 1.5a11 11 0 0 0 5 5L14 13l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  site: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z",
  fiche: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5",
  cible: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-3.5h.01",
  plus: "M12 5v14M5 12h14",
  etincelle: "M12 3c.6 4.6 3.4 7.4 8 8-4.6.6-7.4 3.4-8 8-.6-4.6-3.4-7.4-8-8 4.6-.6 7.4-3.4 8-8Z",
  position: "M12 21s-7-6.2-7-11.5a7 7 0 1 1 14 0C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  poubelle: "M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3",
  horloge: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l3 2",
  carte: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14",
  etoile: "m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
  recherche: "M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm5-1.5 4 4",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v6m0-9.5h.01",
  coche: "m5 12.5 4.5 4.5L19 7.5",
  calendrier: "M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm-1 5h16M8 3v4m8-4v4",
  voiture: "M5 16h14M6.2 16l1.4-5a2 2 0 0 1 1.9-1.5h5a2 2 0 0 1 1.9 1.5l1.4 5M6 16v3m12-3v3M8.5 13.2h.01M15.5 13.2h.01",
  eclair: "M13 3 5 14h6l-1 7 8-11h-6z",
  reglages: "M4 7h10m4 0h2M4 17h4m4 0h8M14 5v4m-6 6v4",
  graphique: "M5 20V11m7 9V5m7 15v-6M3 20h18",
  copier: "M9 9h10v11H9zM5 15V4h10",
  lien: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  bulle: "M4 5h16v11H10l-5 4v-4H4z",
  annuler: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  script: "M7 4h10a2 2 0 0 1 2 2v14l-3-2-3 2-3-2-3 2V6a2 2 0 0 1 2-2Zm2 5h6m-6 4h4",
  sauvegarde: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
  cloche: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0",
  boussole: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm3.5-12.5-2 5-5 2 2-5z",
  verrou: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  hexagone: "M12 3.2 19.6 7.6v8.8L12 20.8l-7.6-4.4V7.6zM12 8.2l3.3 1.9v3.8L12 15.8l-3.3-1.9v-3.8z",
  viser: "M12 21v-3M12 6V3M3 12h3M18 12h3M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12Zm0-5h.01",
  soleil: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 3v1.8M12 19.2V21M3 12h1.8M19.2 12H21M5.6 5.6l1.3 1.3M17.1 17.1l1.3 1.3M5.6 18.4l1.3-1.3M17.1 6.9l1.3-1.3"
};
function icone(nom) {
  const s = h("svg:svg", { class: "ic", viewBox: "0 0 24 24", "aria-hidden": "true" });
  s.appendChild(h("svg:path", { d: ICONES[nom] || ICONES.info }));
  return s;
}

// Le logo : le jeton vu de face, un G ouvert comme une route qui arrive à son point.
function logoSvg() {
  const s = h("svg:svg", { viewBox: "0 0 32 32", "aria-hidden": "true" });
  s.appendChild(h("svg:circle", { cx: 16, cy: 16, r: 15, fill: "currentColor" }));
  s.appendChild(h("svg:path", { d: "M21.4 11.3a7 7 0 1 0 1.6 4.7h-6.2", fill: "none", stroke: "var(--fond)", "stroke-width": 2.6, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  s.appendChild(h("svg:circle", { cx: 22.4, cy: 9.2, r: 2.1, fill: "var(--fond)" }));
  return s;
}

function pluriel(n, mot, mots) { return fmt.format(n) + " " + (n > 1 ? (mots || mot + "s") : mot); }
function normaliser(t) { return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim(); }
function chiffres(t) { return String(t === null || t === undefined ? "" : t).replace(/\D/g, ""); }
function majuscule(t) { t = String(t || ""); return t.charAt(0).toUpperCase() + t.slice(1); }
function enListe(l) { l = l.filter(Boolean); return l.length < 2 ? (l[0] || "") : l.slice(0, -1).join(", ") + " et " + l[l.length - 1]; }
function nouvelId(prefixe) { return prefixe + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36); }

// Les dates : une date seule (AAAA-MM-JJ) est un jour local, jamais une heure UTC.
function dateLocale(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
function isoLocal(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function aujourdhui() { return isoLocal(new Date()); }
function ajouterJours(iso, n) { const d = dateLocale(iso) || new Date(); d.setDate(d.getDate() + n); return isoLocal(d); }
function jourSemaine(iso) { const d = dateLocale(iso); return d ? d.getDay() : -1; }
function dateTexte(iso) { const d = dateLocale(iso); return d ? fmtDate.format(d) : ""; }
function jourTexte(iso) { const d = dateLocale(iso); return d ? fmtJour.format(d) : ""; }
function moisTexte(iso) { const d = dateLocale(iso); return d ? fmtMois.format(d) : ""; }
function moisDepuis(iso) {
  const d = dateLocale(iso);
  if (!d) return null;
  const n = new Date();
  return (n.getFullYear() - d.getFullYear()) * 12 + (n.getMonth() - d.getMonth()) - (n.getDate() < d.getDate() ? 1 : 0);
}
// Les heures : « 09:30 » dans les données, des minutes pour les calculs, « 9 h 30 » à l'écran.
function minutesDe(hhmm) { const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
function hhmm(minutes) { const m = Math.max(0, Math.round(minutes)); return String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); }
function heureTexte(minutes) {
  const m = Math.round(minutes), hh = Math.floor(m / 60) % 24, mm = m % 60;
  return hh + " h" + (mm ? " " + String(mm).padStart(2, "0") : "");
}
function dureeTexte(minutes) {
  const m = Math.round(minutes);
  if (m < 60) return m + " min";
  return Math.floor(m / 60) + " h" + (m % 60 ? " " + String(m % 60).padStart(2, "0") : "");
}
function maintenantMinutes() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }

// Le stockage sur l'appareil (IndexedDB), avec une mémoire de secours si le navigateur le refuse.
const stock = (() => {
  let base = null;
  const memoire = new Map();
  function ouvrir() {
    if (base) return base;
    base = new Promise((ok) => {
      try {
        const r = indexedDB.open("gonyali", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ok(null);
        r.onblocked = () => ok(null);
      } catch (e) { ok(null); }
    });
    return base;
  }
  async function lire(cle) {
    const db = await ouvrir();
    if (!db) return memoire.get(cle);
    return new Promise((ok) => {
      try {
        const q = db.transaction("kv").objectStore("kv").get(cle);
        q.onsuccess = () => ok(q.result === undefined ? memoire.get(cle) : q.result);
        q.onerror = () => ok(memoire.get(cle));
      } catch (e) { ok(memoire.get(cle)); }
    });
  }
  async function ecrire(cle, val) {
    memoire.set(cle, val);
    const db = await ouvrir();
    if (!db) return false;
    return new Promise((ok) => {
      try {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(val, cle);
        tx.oncomplete = () => ok(true);
        tx.onerror = () => ok(false);
        tx.onabort = () => ok(false);
      } catch (e) { ok(false); }
    });
  }
  async function effacer(sauf) {
    const garder = {};
    for (const k of sauf || []) garder[k] = await lire(k);
    memoire.clear();
    const db = await ouvrir();
    if (db) {
      await new Promise((ok) => {
        try { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").clear(); tx.oncomplete = ok; tx.onerror = ok; } catch (e) { ok(); }
      });
    }
    for (const k of Object.keys(garder)) if (garder[k] !== undefined) await ecrire(k, garder[k]);
  }
  return { lire, ecrire, effacer };
})();

function plusTard(fn, ms) {
  let t = 0;
  return function () { clearTimeout(t); t = setTimeout(fn, ms); };
}

// Redessiner une partie sans perdre l'endroit où l'on est au clavier : le même élément est retrouvé par sa clé, sinon par son nom.
function garderFocus(v) {
  const a = document.activeElement;
  if (!a || a === v || !v.contains(a)) return () => {};
  const { k, id } = a.dataset || {}, nom = a.getAttribute("aria-label") || "", texte = /^(BUTTON|A|SUMMARY)$/.test(a.tagName) ? a.textContent.trim() : "", balise = a.tagName;
  return () => {
    const x = a.isConnected ? a : k ? $$("[data-k]", v).find((y) => y.dataset.k === k) : id ? $$("[data-id]", v).find((y) => y.dataset.id === id) : $$(balise, v).find((y) => (nom ? y.getAttribute("aria-label") === nom : !!texte && y.textContent.trim() === texte));
    if (x && x !== document.activeElement) x.focus({ preventScroll: true });
  };
}

// Un champ de date ou d'heure enregistré à la volée : au clavier, il passe par des valeurs impossibles (« 0002 » avant « 2026 »).
// On attend que ce soit plausible, et fini ; quitter le champ vaut validation.
function quandDate(champ, fn) {
  let dernier = champ.value;
  const poser = () => { const v = champ.value; if (v === dernier || (champ.type === "date" && v && !/^20\d\d-/.test(v))) return; dernier = v; fn(v); };
  champ.addEventListener("change", plusTard(poser, 600));
  champ.addEventListener("blur", poser);
}

// Un champ de recherche : il s'applique à la première pause, ou tout de suite si on le quitte. Sinon, cliquer aussitôt sur un
// filtre redonnerait au champ son ancienne valeur.
function quandRecherche(champ, lire, fn) {
  const poser = () => { if (champ.value !== lire()) fn(champ.value); };
  champ.addEventListener("input", plusTard(poser, 180));
  champ.addEventListener("blur", poser);
}

// L'aura : les bords de l'écran s'illuminent tant qu'un calcul tourne (placement, temps de route, itinéraire).
const aura = {
  n: 0,
  debut() { this.n++; const a = $("#aura"); if (a) a.classList.add("active"); },
  fin() { this.n = Math.max(0, this.n - 1); const a = $("#aura"); if (a && !this.n) a.classList.remove("active"); },
  async pendant(promesse) { this.debut(); try { return await promesse; } finally { this.fin(); } }
};

// Les messages.
function toast(texte, ton, action) {
  const t = h("div", { class: "toast" + (ton ? " toast-" + ton : "") + (action ? " avec-action" : ""), role: "status" }, h("span", null, texte));
  let parti = false;
  const partir = () => { if (parti) return; parti = true; anim.sortie(t, { y: 8 }).then(() => t.remove()); };
  if (action) t.appendChild(h("button", { class: "btn btn-petit", type: "button", onclick: () => { partir(); action.fn(); } }, action.texte));
  $("#toasts").appendChild(t);
  anim.entree(t, { y: 12, echelle: .96 });
  setTimeout(partir, action ? 8000 : ton === "erreur" ? 6500 : 4200);
  return t;
}

// Un dialogue construit dans la page. Renvoie la valeur du bouton choisi, ou null.
// Un bouton peut porter « verifier » : s'il renvoie un message, le dialogue reste ouvert et l'affiche.
let dialogueOuvert = 0, dialoguesActifs = 0;
// Un dialogue est-il ouvert en ce moment (sans attendre la fin de son animation de sortie) ?
function dialogueEstOuvert() { return dialoguesActifs > 0; }
function dialogue(titre, corps, boutons) {
  return new Promise((resoudre) => {
    const d = $("#dialogue"), v = $("#voile");
    const avant = document.activeElement;
    const numero = ++dialogueOuvert;
    let ferme = false, occupe = false;
    vider(d);
    const erreur = h("p", { class: "alerte rouge", role: "alert", hidden: true });
    dialoguesActifs++;
    function fermer(val) {
      if (ferme) return;
      ferme = true;
      dialoguesActifs = Math.max(0, dialoguesActifs - 1);
      document.removeEventListener("keydown", clavier, true);
      // Le dialogue et le voile se cachent chacun à la fin de leur sortie ; le voile reste si la palette s'en sert déjà.
      anim.sortie(d, { echelle: .97 }).then(() => { if (numero === dialogueOuvert) d.hidden = true; });
      anim.sortie(v).then(() => { if (numero === dialogueOuvert && !paletteOuverte) v.hidden = true; });
      if (avant && avant.focus && document.body.contains(avant)) try { avant.focus(); } catch (e) { /* rien */ }
      resoudre(val);
    }
    function clavier(e) { if (e.key === "Escape" && !occupe) { e.preventDefault(); fermer(null); } }
    const montrerErreur = (msg) => { erreur.textContent = fr(msg); erreur.hidden = false; anim.eclat(erreur); };
    ajouter(d, [h("h2", { id: "dialogue-titre" }, titre), typeof corps === "function" ? corps(fermer) : corps, erreur,
      h("div", { class: "actions" }, (boutons || [{ texte: "Fermer", valeur: null }]).filter(Boolean).map((b) =>
        h("button", { class: "btn " + (b.classe || ""), type: "button", onclick: async (ev) => {
          if (occupe) return;
          const msg = b.verifier ? b.verifier() : null;
          if (msg) { montrerErreur(msg); return; }
          if (b.agir) {
            const bouton = ev.currentTarget;
            occupe = true; erreur.hidden = true;
            chargement(bouton, true);
            let m = null;
            try { m = await b.agir(); } catch (e) { m = (e && e.message) || "Une erreur est survenue."; }
            occupe = false;
            chargement(bouton, false);
            if (m) { montrerErreur(m); return; }
          }
          fermer(b.valeur);
        } }, b.texte)))]);
    v.hidden = false; d.hidden = false;
    d.scrollTop = 0;   // le dialogue d'avant a pu être défilé
    v.onclick = () => { if (!occupe) fermer(null); };
    anim.entree(v);
    anim.entree(d, { echelle: .97 });
    document.addEventListener("keydown", clavier, true);
    const focus = d.querySelector("[autofocus]") || d.querySelector("input:not([type=checkbox]), textarea, select") || d.querySelector(".actions .btn:last-child");
    if (focus) focus.focus();
  });
}

function chargement(bouton, oui) {
  if (!bouton) return;
  bouton.classList.toggle("en-cours", !!oui);
  bouton.disabled = !!oui;
}

function telechargerFichier(nom, contenu, type) {
  const url = URL.createObjectURL(contenu instanceof Blob ? contenu : new Blob([contenu], { type: type }));
  const a = h("a", { href: url, download: nom });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function remettreFichier(nom, blob) {
  let fichier = null;
  try { fichier = new File([blob], nom, { type: blob.type }); } catch (e) { fichier = null; }
  const tactile = !!window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  if (fichier && tactile && navigator.share && navigator.canShare && navigator.canShare({ files: [fichier] })) {
    return navigator.share({ files: [fichier], title: nom }).then(() => "partage", (e) => {
      if (e && e.name === "AbortError") return "annule";
      telechargerFichier(nom, blob);
      return "telechargement";
    });
  }
  telechargerFichier(nom, blob);
  return Promise.resolve("telechargement");
}
function nomFichier(t) { return t.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim(); }
