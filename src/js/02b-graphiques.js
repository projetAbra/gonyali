/* Les graphiques, tracés à la main en SVG : une seule grammaire pour tout l'outil.
   Des traits fins, un seul axe, le repère de l'objectif ou de la moyenne en pointillé, le chiffre utile écrit au bout ; au survol
   (ou au clavier), une bulle donne le détail du jour. Chaque graphique a son tableau. Le titre dit ce qu'il faut retenir. */

const GR = { barre: 24, rayon: 4 };
const s_ = (tag, attrs, ...enfants) => h("svg:" + tag, attrs, ...enfants);

/* ---------- La bulle du survol : une seule pour toute la page ---------- */
const bulle = {
  el: null,
  montrer(x, y, titre, lignes) {
    if (!this.el) { this.el = h("div", { class: "bulle-graphique", role: "status", hidden: true }); document.body.appendChild(this.el); }
    const b = vider(this.el);
    b.appendChild(h("p", { class: "bulle-titre" }, titre));
    lignes.forEach(([valeur, nom, couleur]) => b.appendChild(h("p", null, couleur ? h("i", { style: { background: couleur } }) : null, h("b", null, valeur), " " + nom)));
    b.hidden = false;
    const w = b.offsetWidth, hh = b.offsetHeight;
    b.style.transform = "translate(" + Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2))) + "px, " + Math.round(y - hh - 14 < 8 ? y + 18 : y - hh - 14) + "px)";
  },
  cacher() { if (this.el) this.el.hidden = true; }
};
window.addEventListener("scroll", () => bulle.cacher(), { passive: true, capture: true });

// Un graphique suit la largeur de sa place : il se redessine quand elle change, jamais étiré.
function graphique(hauteur, dessiner, attrs) {
  const boite = h("div", Object.assign({ class: "graphique" }, attrs || {}));
  boite.style.height = hauteur + "px";
  let largeur = 0;
  const tracer = () => { const w = Math.floor(boite.clientWidth); if (!w || w === largeur) return; largeur = w; bulle.cacher(); vider(boite).appendChild(dessiner(w, hauteur)); };
  if ("ResizeObserver" in window) new ResizeObserver(tracer).observe(boite);
  requestAnimationFrame(tracer);
  return boite;
}
// Des graduations rondes : 0, 5, 10… au plus « n » pas.
function graduations(max, n) {
  if (max <= 0) return [0, 1];
  const brut = max / (n || 4), p = Math.pow(10, Math.floor(Math.log10(brut))), pas = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= brut && (k >= 1 ? k % 1 === 0 : true)) || 10 * p;
  const l = [];
  for (let v = 0; v < max + pas * .999; v += pas) l.push(Math.round(v * 1000) / 1000);
  return l;
}
// Une colonne : arrondie en haut, carrée à la base.
function colonne(x, y, w, hh, r) {
  r = Math.min(r === undefined ? GR.rayon : r, w / 2, hh);
  return "M" + x + " " + (y + hh) + "V" + (y + r) + "Q" + x + " " + y + " " + (x + r) + " " + y + "H" + (x + w - r) + "Q" + (x + w) + " " + y + " " + (x + w) + " " + (y + r) + "V" + (y + hh) + "Z";
}
// Le tableau derrière un graphique : les mêmes chiffres, pour qui préfère lire ou ne voit pas les couleurs.
function tableauDe(titre, entetes, lignes) {
  return h("details", { class: "donnees" }, h("summary", null, "Voir en tableau"),
    h("div", { class: "defile-x" }, h("table", { class: "tableau", "aria-label": titre }, h("thead", null, h("tr", null, entetes.map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, lignes.map((l) => h("tr", null, l.map((c, i) => (i ? h("td", null, c) : h("th", { scope: "row" }, c)))))))));
}
const jourCourt = (iso) => dateLocale(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }).replace(".", "");

/* ---------- Le mois : ce qui est fait, ce qui est attendu, l'objectif ---------- */
function graphMois(pr, o) {
  o = o || {};
  const jours = [];
  for (let d = pr.debut; d <= pr.fin; d = ajouterJours(d, 1)) jours.push(d);
  const auj = o.aujourdhui || aujourdhui(), n = jours.length, iAuj = Math.max(0, Math.min(n - 1, jours.indexOf(auj)));
  let c = 0;
  const cumul = jours.slice(0, iAuj + 1).map((d) => (c += pr.parJour[d] || 0));
  const max = Math.max(pr.objectif || 0, pr.haut || 0, pr.fait, 4);
  const texte = pluriel(pr.fait, "rendez-vous pris", "rendez-vous pris") + " au " + jourCourt(auj) + (pr.objectif ? ", objectif " + fmt.format(pr.objectif) : "") + (pr.attendu !== null ? ", entre " + fmt.format(pr.bas) + " et " + fmt.format(pr.haut) + " attendus en fin de mois" : "") + ".";
  return graphique(o.hauteur || 132, (W, H) => {
    // À droite, la place des deux étiquettes : l'objectif et ce qui est attendu.
    const g = 4, d = 62, bas = 20, haut = 12, X = (i) => g + (W - g - d) * i / (n - 1), Y = (v) => haut + (H - haut - bas) * (1 - v / (max * 1.04));
    const svg = s_("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": fr(texte), tabindex: 0 });
    svg.appendChild(s_("line", { x1: g, x2: W - d, y1: Y(0), y2: Y(0), class: "gr-axe" }));
    [0, Math.floor(n / 2), n - 1].forEach((i, k) => svg.appendChild(s_("text", { x: X(i), y: H - 4, class: "gr-texte", "text-anchor": k === 0 ? "start" : k === 1 ? "middle" : "end" }, jourCourt(jours[i]))));
    const xA = X(iAuj), yA = Y(pr.fait), yFin = pr.attendu !== null ? Y(pr.attendu) : null;
    // L'objectif, puis le cône de la projection : là où l'on arrive huit fois sur dix.
    if (pr.objectif) svg.appendChild(s_("line", { x1: g, x2: W - d, y1: Y(pr.objectif), y2: Y(pr.objectif), class: "gr-repere" }));
    if (pr.attendu !== null && iAuj < n - 1) {
      svg.appendChild(s_("path", { d: "M" + xA + " " + yA + "L" + X(n - 1) + " " + Y(pr.haut) + "L" + X(n - 1) + " " + Y(pr.bas) + "Z", class: "gr-cone" }));
      svg.appendChild(s_("line", { x1: xA, y1: yA, x2: X(n - 1), y2: yFin, class: "gr-attendu" }));
    }
    const ligne = cumul.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join("");
    svg.appendChild(s_("path", { d: ligne + "L" + xA + " " + Y(0) + "L" + X(0) + " " + Y(0) + "Z", class: "gr-aire" }));
    svg.appendChild(s_("path", { d: ligne, class: "gr-ligne" }));
    svg.appendChild(s_("circle", { cx: xA, cy: yA, r: 5, class: "gr-point" }));
    // Les étiquettes au bout ; trop proches, elles s'écartent.
    let yO = pr.objectif ? Y(pr.objectif) + 4 : null, yP = yFin !== null && iAuj < n - 1 ? yFin + 4 : null;
    if (yO !== null && yP !== null && Math.abs(yO - yP) < 14) { const m = (yO + yP) / 2, s = yO <= yP ? -1 : 1; yO = m + s * 7; yP = m - s * 7; }
    if (yO !== null) svg.appendChild(s_("text", { x: W - d + 7, y: yO, class: "gr-texte fort" }, fmt.format(pr.objectif) + " visés"));
    if (yP !== null) svg.appendChild(s_("text", { x: W - d + 7, y: yP, class: "gr-texte" }, "≈ " + fmt.format(Math.round(pr.attendu))));
    // Le survol : le trait suit le jour.
    const trait = s_("line", { y1: haut, y2: Y(0), class: "gr-trait", visibility: "hidden" }), point = s_("circle", { r: 4, class: "gr-point", visibility: "hidden" });
    svg.appendChild(trait); svg.appendChild(point);
    const montrer = (i, cx, cy) => {
      i = Math.max(0, Math.min(iAuj, i));
      trait.setAttribute("x1", X(i)); trait.setAttribute("x2", X(i)); trait.setAttribute("visibility", "visible");
      point.setAttribute("cx", X(i)); point.setAttribute("cy", Y(cumul[i])); point.setAttribute("visibility", "visible");
      bulle.montrer(cx, cy, majuscule(jourTexte(jours[i])), [[fmt.format(cumul[i]), "depuis le début du mois"], [fmt.format(pr.parJour[jours[i]] || 0), "ce jour-là"]].concat(pr.objectif ? [[fmt.format(pr.objectif), "visés"]] : []));
      courant = i;
    };
    let courant = iAuj;
    survol(svg, (x) => Math.round((x - g) / (W - g - d) * (n - 1)), montrer, () => { trait.setAttribute("visibility", "hidden"); point.setAttribute("visibility", "hidden"); }, () => courant, (i) => [X(i), Y(cumul[Math.min(iAuj, i)])]);
    return svg;
  }, { class: "graphique graph-mois" });
}
// Le pointeur, le doigt ou les flèches : la position la plus proche, puis la bulle.
function survol(svg, indice, montrer, cacher, courant, place) {
  const fin = () => { cacher(); bulle.cacher(); };
  svg.addEventListener("pointermove", (e) => { const r = svg.getBoundingClientRect(); montrer(indice(e.clientX - r.left, e.clientY - r.top), e.clientX, r.top + Math.min(e.clientY - r.top, 30)); });
  svg.addEventListener("pointerdown", (e) => { const r = svg.getBoundingClientRect(); montrer(indice(e.clientX - r.left, e.clientY - r.top), e.clientX, r.top + 20); });
  svg.addEventListener("pointerleave", fin);
  svg.addEventListener("blur", fin);
  svg.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") { if (e.key === "Escape") fin(); return; }
    e.preventDefault(); e.stopPropagation();
    const i = courant() + (e.key === "ArrowRight" ? 1 : -1), p = place(Math.max(0, i)), r = svg.getBoundingClientRect();
    montrer(i, r.left + p[0], r.top + p[1]);
  });
}

/* ---------- Des colonnes par jour : une rangée par mesure, le même axe des jours ----------
   « rangees » : [{ nom, valeurs: [..], couleur, format }]. « moyenne » trace le repère d'une moyenne mobile. */
function graphJours(jours, rangees, o) {
  o = o || {};
  const H1 = o.hauteurRangee || 96, bas = 20, n = jours.length, H = rangees.length * H1 + bas;
  const texte = rangees.map((r) => r.nom + " : " + fmt.format(r.valeurs.reduce((a, b) => a + b, 0)) + " du " + jourCourt(jours[0]) + " au " + jourCourt(jours[n - 1])).join(" ; ") + ".";
  return graphique(H, (W) => {
    const g = 30, pas = (W - g) / n, larg = Math.max(2, Math.min(GR.barre, pas - 2)), X = (i) => g + pas * i + (pas - larg) / 2;
    const svg = s_("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": fr(texte), tabindex: 0 });
    const bande = s_("rect", { y: 0, height: rangees.length * H1, width: pas, class: "gr-bande", visibility: "hidden" });
    svg.appendChild(bande);
    rangees.forEach((r, k) => {
      const y0 = k * H1, haut = y0 + 26, base = y0 + H1 - 8, max = Math.max(1, ...r.valeurs), grads = graduations(max, 2).filter((v) => v % 1 === 0), M = grads[grads.length - 1], Y = (v) => base - (base - haut) * v / M;
      svg.appendChild(s_("text", { x: g, y: y0 + 13, class: "gr-texte fort" }, r.nom));
      grads.forEach((v) => { svg.appendChild(s_("line", { x1: g, x2: W, y1: Y(v), y2: Y(v), class: v ? "gr-grille" : "gr-axe" })); svg.appendChild(s_("text", { x: g - 6, y: Y(v) + 4, class: "gr-texte", "text-anchor": "end" }, fmt.format(v))); });
      r.valeurs.forEach((v, i) => { if (v > 0) svg.appendChild(s_("path", { d: colonne(X(i), Y(v), larg, base - Y(v)), style: "fill: " + r.couleur })); });
      if (r.repere) {
        svg.appendChild(s_("line", { x1: g, x2: W, y1: Y(Math.min(M, r.repere.valeur)), y2: Y(Math.min(M, r.repere.valeur)), class: "gr-repere" }));
        svg.appendChild(s_("text", { x: W, y: y0 + 13, class: "gr-texte", "text-anchor": "end" }, r.repere.nom));
      }
    });
    // Les dates : les lundis, sans se toucher.
    let dernier = -100;
    jours.forEach((d, i) => { const x = X(i) + larg / 2; if (jourSemaine(d) !== 1 || x - dernier < 44 || x > W - 18) return; dernier = x; svg.appendChild(s_("text", { x, y: H - 4, class: "gr-texte", "text-anchor": "middle" }, jourCourt(d))); });
    let courant = n - 1;
    const montrer = (i, cx, cy) => {
      i = courant = Math.max(0, Math.min(n - 1, i));
      bande.setAttribute("x", g + pas * i); bande.setAttribute("visibility", "visible");
      bulle.montrer(cx, cy, majuscule(jourTexte(jours[i])) + (jourOuvre(jours[i]) ? "" : ", non ouvré"), rangees.map((r) => [(r.format || fmt.format)(r.valeurs[i]), r.nom.toLowerCase(), r.couleur]));
    };
    survol(svg, (x) => Math.floor((x - g) / pas), montrer, () => bande.setAttribute("visibility", "hidden"), () => courant, (i) => [X(Math.min(n - 1, i)), 20]);
    return svg;
  }, { class: "graphique graph-jours" });
}

/* ---------- Des barres comparées à la moyenne : ce qui marche, ce qui marche moins ----------
   « lignes » : [{ nom, valeur, detail, peu }] ; « moyenne » : le trait en pointillé. */
function graphBarres(lignes, o) {
  const max = Math.max(o.moyenne || 0, ...lignes.map((l) => l.valeur)) * 1.12 || 1, format = o.format || ((v) => fmt1.format(v));
  const el = h("div", { class: "barres-h", role: "list", "aria-label": o.titre || "" });
  if (o.moyenne) el.style.setProperty("--moyenne", (o.moyenne / max).toFixed(4));
  lignes.forEach((l) => {
    const barre = h("span", { class: "piste-h" }, h("i", { style: { transform: "scaleX(" + Math.max(.004, l.valeur / max) + ")", background: l.couleur || "var(--serie-1)" } }));
    const ligne = h("div", { class: "barre-h" + (l.peu ? " peu" : "") + (o.choisir ? " cliquable" : ""), role: "listitem", tabindex: 0, "aria-label": fr(l.nom + " : " + format(l.valeur) + (l.detail ? ", " + l.detail : "")) },
      h("span", { class: "nom-h" }, l.nom), barre, h("b", null, format(l.valeur)));
    const montrer = (x, y) => bulle.montrer(x, y, l.nom, [[format(l.valeur), o.unite || ""]].concat(o.moyenne ? [[format(o.moyenne), "en moyenne"]] : []).concat(l.detail ? [["", l.detail]] : []));
    ligne.addEventListener("pointermove", (e) => montrer(e.clientX, ligne.getBoundingClientRect().top + 4));
    ligne.addEventListener("focus", () => { const r = ligne.getBoundingClientRect(); if (ligne.matches(":focus-visible")) montrer(r.left + r.width / 2, r.top); });
    ligne.addEventListener("pointerleave", () => bulle.cacher());
    ligne.addEventListener("blur", () => bulle.cacher());
    if (o.choisir) { ligne.addEventListener("click", () => o.choisir(l)); ligne.addEventListener("keydown", (e) => { if (e.key === "Enter") o.choisir(l); }); }
    el.appendChild(ligne);
  });
  return el;
}

/* ---------- La semaine en heures : quand on joint ----------
   « cases[jour][heure] » : { n, j }. Une seule teinte, plus foncée quand on joint mieux ; vide quand on n'a presque pas appelé. */
function graphSemaine(cases, heures, o) {
  o = o || {};
  const JOURS = [[1, "Lundi"], [2, "Mardi"], [3, "Mercredi"], [4, "Jeudi"], [5, "Vendredi"]], min = o.min || 5;
  // La teinte d'une case peu remplie se rapproche de la moyenne : cinq appels chanceux ne font pas une bonne heure.
  let N = 0, J = 0;
  JOURS.forEach(([j]) => heures.forEach((hh) => { const x = (cases[j] || {})[hh]; if (x) { N += x.n; J += x.j; } }));
  const lisse = (x) => (x.j + 12 * (N ? J / N : 0)) / (x.n + 12), taux = [];
  JOURS.forEach(([j]) => heures.forEach((hh) => { const x = (cases[j] || {})[hh]; if (x && x.n >= min) taux.push(lisse(x)); }));
  const bas = taux.length ? Math.min(...taux) : 0, haut = taux.length ? Math.max(...taux) : 1;
  const el = h("div", { class: "semaine-heures", style: { gridTemplateColumns: "auto repeat(" + heures.length + ", minmax(0, 1fr))" }, role: "table", "aria-label": "Part des appels qui aboutissent, par jour et par heure" });
  el.appendChild(h("span"));
  heures.forEach((hh) => el.appendChild(h("span", { class: "tete-h" }, String(hh))));
  JOURS.forEach(([j, nom]) => {
    el.appendChild(h("span", { class: "tete-j" }, nom.slice(0, 3)));
    heures.forEach((hh) => {
      const x = (cases[j] || {})[hh] || { n: 0, j: 0 }, assez = x.n >= min, t = x.n ? x.j / x.n : 0, k = assez ? (haut > bas ? (lisse(x) - bas) / (haut - bas) : .5) : 0;
      const c = h("span", { class: "case-h" + (assez ? "" : " vide"), tabindex: assez ? 0 : null, style: assez ? "--part: " + (14 + 86 * k).toFixed(0) + "%" : null,
        "aria-label": fr(nom + ", " + hh + " h : " + (x.n ? fmtPct.format(t) + " de réponse sur " + pluriel(x.n, "appel") : "aucun appel")) });
      const montrer = () => { const r = c.getBoundingClientRect(); bulle.montrer(r.left + r.width / 2, r.top, nom + ", " + hh + " h à " + (hh + 1) + " h", x.n ? [[fmtPct.format(t), "des appels aboutissent"], [fmt.format(x.n), x.n > 1 ? "appels" : "appel"]] : [["Aucun", "appel"]]); };
      c.addEventListener("pointerenter", montrer); c.addEventListener("pointerdown", montrer); c.addEventListener("focus", montrer);
      c.addEventListener("pointerleave", () => bulle.cacher()); c.addEventListener("blur", () => bulle.cacher());
      el.appendChild(c);
    });
  });
  return el;
}

/* ---------- Les petites formes : une tendance dans une ligne, un anneau de progression ---------- */
// Les quinze derniers jours ouvrés d'une personne, en colonnes minuscules ; aujourd'hui en couleur.
function tendance(valeurs, o) {
  o = o || {};
  const W = o.largeur || 78, H = o.hauteur || 24, n = valeurs.length, pas = W / n, larg = Math.max(2, pas - 2), max = Math.max(1, ...valeurs);
  // « plein » : elle prend la largeur de sa place.
  const svg = s_("svg", { class: "tendance", width: o.plein ? "100%" : W, height: H, viewBox: "0 0 " + W + " " + H, preserveAspectRatio: o.plein ? "none" : null, role: "img", "aria-label": fr(o.texte || "") });
  valeurs.forEach((v, i) => { const hh = v ? Math.max(2, (H - 1) * v / max) : 1; svg.appendChild(s_("path", { d: colonne(pas * i + 1, H - hh, larg, hh, 1.5), class: i === n - 1 && !o.sansJour ? "actuel" : "" })); });
  return svg;
}
// Un anneau : la part faite, et ce qu'on veut lire au milieu.
function anneauProgres(part, o) {
  o = o || {};
  const T = o.taille || 92, e = o.trait || 9, r = (T - e) / 2, C = 2 * Math.PI * r, v = Math.max(0, Math.min(1, part || 0));
  const svg = s_("svg", { class: "anneau-progres", width: T, height: T, viewBox: "0 0 " + T + " " + T, role: "img", "aria-label": fr(o.texte || fmtPct.format(v)) },
    s_("circle", { cx: T / 2, cy: T / 2, r, "stroke-width": e, class: "fond" }));
  if (v > 0) svg.appendChild(s_("circle", { cx: T / 2, cy: T / 2, r, "stroke-width": e, class: "fait", style: "stroke: " + (o.couleur || "var(--serie-1)"), "stroke-dasharray": C.toFixed(1), "stroke-dashoffset": (C * (1 - v)).toFixed(1), transform: "rotate(-90 " + T / 2 + " " + T / 2 + ")" }));
  if (o.centre) svg.appendChild(s_("text", { x: T / 2, y: T / 2, class: "centre", "text-anchor": "middle", "dominant-baseline": "central", style: "font-size: " + (o.corps || T * .3) + "px" }, o.centre));
  return svg;
}
