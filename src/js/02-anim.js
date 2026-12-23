/* Le mouvement. Chaque animation répond à une action ou montre un changement d'état ; sinon elle n'existe pas.
   GSAP pour les séquences, avec les courbes et les réglages des cartes video-shotcraft (radial-wave, draw-svg-trace,
   blur-slide, segmented-thumb). Le CSS garde les survols et les pressions.
   Avec « réduire les animations », tout passe directement à l'état final. */

const G = window.gsap || null;
if (G) {
  try {
    G.registerPlugin(window.CustomEase, window.DrawSVGPlugin, window.SplitText);
    if (window.SC && window.CustomEase) SC.registerEases(G, window.CustomEase);
  } catch (e) { /* sans les courbes nommées, GSAP garde les siennes */ }
}
// Durées de la charte (en secondes) et courbes de shotcraft.
const D = { micro: .15, base: .25, large: .4 };
const EASE_OUT = G && window.SC ? "sc.out" : "power3.out";
const EASE_EXIT = G && window.SC ? "sc.exit" : "power3.in";
const EASE_SMOOTH = G && window.SC ? "sc.smooth" : "power2.inOut";
const f = (images) => images / 30;
const alea = (graine) => (window.SC && SC.mulberry32 ? SC.mulberry32(graine) : Math.random);

const anim = {
  // Une apparition : fondu, et un léger déplacement si la personne n'a pas demandé moins d'animations.
  entree(el, o) {
    o = o || {};
    if (!el) return Promise.resolve();
    if (!G) { el.style.opacity = ""; return Promise.resolve(); }
    // Une entrée remplace la sortie en cours du même élément (un dialogue qui en suit un autre).
    G.killTweensOf(el);
    const de = { opacity: 0 };
    if (!REDUIT) { if (o.y) de.y = o.y; if (o.x) de.x = o.x; if (o.echelle) de.scale = o.echelle; }
    return new Promise((ok) => G.fromTo(el, de, { opacity: 1, x: 0, y: 0, scale: 1, duration: REDUIT ? .12 : (o.duree || D.base), ease: EASE_OUT, clearProps: "transform,opacity", onComplete: ok, onInterrupt: ok }));
  },
  sortie(el, o) {
    o = o || {};
    if (!el || !G) return Promise.resolve();
    const vers = { opacity: 0, duration: REDUIT ? .1 : (o.duree || .18), ease: EASE_EXIT };
    if (!REDUIT) { if (o.y) vers.y = o.y; if (o.x) vers.x = o.x; if (o.echelle) vers.scale = o.echelle; }
    return new Promise((ok) => G.to(el, Object.assign(vers, { onComplete: () => { G.set(el, { clearProps: "transform,opacity" }); ok(); }, onInterrupt: ok })));
  },
  // Le pouce du sélecteur glisse sous le segment choisi (segmented-thumb : 8 images, sortie douce).
  pouce(pouce, bouton, instantane) {
    if (!pouce || !bouton) return;
    const x = bouton.offsetLeft, y = bouton.offsetTop;
    pouce.style.width = bouton.offsetWidth + "px"; pouce.style.height = bouton.offsetHeight + "px";
    if (!G || instantane || REDUIT) { if (G) G.set(pouce, { x, y }); else pouce.style.transform = "translate(" + x + "px, " + y + "px)"; return; }
    G.to(pouce, { x, y, duration: f(8), ease: EASE_OUT });
  },
  // Un compteur à rouleaux : chaque chiffre est une colonne 0 à 9 qui glisse (transform seulement).
  compteur(el, valeur) {
    const texte = fmt.format(valeur);
    const anciennes = Array.from(el.children);
    const memeForme = anciennes.length === texte.length && anciennes.every((c, i) => c.classList.contains("sep") === !/\d/.test(texte[i]));
    if (!memeForme) {
      vider(el);
      for (const ch of texte) {
        if (/\d/.test(ch)) {
          const col = h("span", { class: "col", "aria-hidden": "true" });
          for (let d = 0; d <= 9; d++) col.appendChild(h("span", null, String(d)));
          col.style.transition = "none";
          el.appendChild(col);
        } else el.appendChild(h("span", { class: "sep", "aria-hidden": "true" }));
      }
    }
    let k = 0;
    for (const ch of texte) {
      const c = el.children[k++];
      if (c && c.classList.contains("col")) c.style.transform = "translateY(" + (-Number(ch)) + "em)";
    }
    el.setAttribute("aria-label", texte);
    el.setAttribute("role", "img");
    if (!memeForme) requestAnimationFrame(() => Array.from(el.children).forEach((c) => { c.style.transition = ""; }));
  },
  // La vague radar sur la carte quand les prospects arrivent (radial-wave : retard = distance × 0,35, trajet 0,18).
  vague(carte, points, centre, fini) {
    if (!G || REDUIT || !points.length) { points.forEach((p) => p.afficher(1)); if (fini) fini(); return; }
    const dmax = Math.max(1e-6, ...points.map((p) => p.d));
    const etat = { t: 0 };
    points.forEach((p) => p.afficher(0));
    const anneau = carte.anneau(centre);
    G.to(etat, {
      t: 1, duration: 1.2, ease: "none",
      onUpdate: () => {
        const t = etat.t;
        anneau.rayon(t * dmax * 1.08, 1 - t);
        for (const p of points) {
          const debut = (p.d / dmax) * (0.35 / 0.53);
          const w = Math.min(1, Math.max(0, (t - debut) / (0.18 / 0.53)));
          if (w > 0 && p.w !== 1) { p.w = w; p.afficher(w < 1 ? 1 + 0.5 * Math.sin(w * Math.PI) : 1); }
        }
      },
      onComplete: () => { anneau.retirer(); points.forEach((p) => p.afficher(1)); if (fini) fini(); }
    });
  },
  // Le repère d'un prospect choisi : deux pulsations qui s'élargissent, puis le calme (comme pour retrouver un objet).
  repere(el) {
    if (!el) return null;
    const anneaux = $$("i", el), etiquette = $("span", el);
    if (!G) return null;
    if (REDUIT) { G.set(anneaux, { opacity: 0 }); G.set(etiquette, { xPercent: -50, opacity: 1 }); return null; }
    const tl = G.timeline();
    tl.fromTo(anneaux, { scale: .25, opacity: .9 }, { scale: 1.6, opacity: 0, duration: 1.3, ease: EASE_OUT, stagger: { each: .3, repeat: 1 } }, 0);
    if (etiquette) {
      tl.fromTo(etiquette, { xPercent: -50, opacity: 0, y: 6, scale: .9 }, { xPercent: -50, opacity: 1, y: 0, scale: 1, duration: f(10), ease: "back.out(2)" }, f(6));
      tl.to(etiquette, { opacity: 0, duration: .3, ease: EASE_EXIT }, "+=2.4");
    }
    return tl;
  },
  // Le tracé d'une journée se dessine du départ au retour (draw-svg-trace : 40 images, entrée et sortie douces).
  trace(chemin, marqueurs, fini) {
    if (!G || REDUIT || !chemin || !window.DrawSVGPlugin) { if (fini) fini(); return; }
    const tl = G.timeline({ onComplete: fini });
    tl.fromTo(chemin, { drawSVG: "0%" }, { drawSVG: "100%", duration: f(40), ease: EASE_SMOOTH }, 0);
    (marqueurs || []).forEach((m, i, l) => {
      if (m) tl.fromTo(m, { scale: .3, opacity: 0 }, { scale: 1, opacity: 1, duration: f(8), ease: "back.out(2.2)", transformOrigin: "50% 50%" }, f(40) * (l.length > 1 ? i / (l.length - 1) : 0));
    });
    return tl;
  },
  // Un contour de zone ou de secteur se trace (même grammaire, plus court).
  contour(chemins) {
    if (!G || REDUIT || !window.DrawSVGPlugin || !chemins.length) return;
    G.fromTo(chemins, { drawSVG: "0%" }, { drawSVG: "100%", duration: f(22), ease: EASE_SMOOTH, stagger: f(3) });
  },
  // Les anneaux d'une campagne se remplissent jusqu'à leur valeur.
  anneaux(cercles) {
    cercles.forEach((c) => { c.style.strokeDashoffset = c.dataset.cible; });
    if (!G || REDUIT) return;
    G.fromTo(cercles, { strokeDashoffset: (i, c) => c.dataset.longueur }, { strokeDashoffset: (i, c) => c.dataset.cible, duration: .9, ease: EASE_OUT, stagger: .08 });
  },
  // Un titre entre mot à mot (blur-slide : 0,38 em, flou 18 → 0, 4 images entre deux mots).
  titre(el, quand) {
    if (!G || REDUIT || !window.SplitText || !el) return;
    try {
      const s = new SplitText(el, { type: "words" });
      G.fromTo(s.words, { opacity: 0, y: "0.38em", filter: "blur(18px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: f(18), ease: EASE_OUT, stagger: f(4), delay: quand || 0,
        onComplete: () => s.revert() });
    } catch (e) { /* le titre reste lisible tel quel */ }
  },
  // Une valeur qui change attire l'œil une fois, brièvement.
  eclat(el) {
    if (!el || !G || REDUIT) return;
    G.fromTo(el, { boxShadow: "0 0 0 4px rgba(10, 132, 255, .35)" }, { boxShadow: "0 0 0 0px rgba(10, 132, 255, 0)", duration: .6, ease: "none", clearProps: "boxShadow" });
  }
};

/* ---------- L'accueil : un film produit en une seule prise ----------
   Un champ de points dans le noir. Une onde le traverse. Le jeton tourne sur lui-même et se pose, deux ondes partent de lui,
   une route de points bleus vient jusqu'à lui, puis la fiche du prochain rendez-vous s'affiche. Ensuite plus rien ne bouge,
   sauf le jeton qui suit doucement le pointeur. */
const scene = { tl: null, quitter: null };

function gravure(dos) {
  const s = h("svg:svg", { viewBox: "0 0 32 32", "aria-hidden": "true" });
  const trace = (d, attrs) => s.appendChild(h("svg:path", Object.assign({ d, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" }, attrs)));
  const point = (attrs) => s.appendChild(h("svg:circle", Object.assign({ cx: 22.4, cy: 9.2, r: 2.1 }, attrs)));
  const G_ = "M21.4 11.3a7 7 0 1 0 1.6 4.7h-6.2";
  if (dos) { trace(G_, { stroke: "#2c2c2e", "stroke-width": 1.6 }); point({ fill: "#2c2c2e" }); return s; }
  // Un trait gravé : une lumière en bas à droite, une ombre en haut à gauche, le fond du sillon entre les deux.
  trace(G_, { stroke: "#ffffff", "stroke-width": 2.9, transform: "translate(.35 .45)" });
  trace(G_, { stroke: "rgba(0, 0, 0, .2)", "stroke-width": 2.9, transform: "translate(-.3 -.35)" });
  trace(G_, { stroke: "#dcdce1", "stroke-width": 2.6 });
  point({ fill: "#ffffff", transform: "translate(.35 .45)" });
  point({ fill: "rgba(0, 0, 0, .2)", transform: "translate(-.3 -.35)" });
  point({ fill: "#dcdce1" });
  return s;
}

function accueilScene() {
  const acc = $("#accueil"), boite = $("#scene-jeton"), jeton = $("#jeton"), toile = $("#champ-points"), fiche = $("#carte-prochain");
  if (!acc || !jeton || !toile) return;
  // Le jeton : une face blanche gravée, un dos chromé, et une tranche faite de disques empilés.
  vider(jeton);
  for (let k = -8; k <= 8; k++) { const t = h("div", { class: "tranche" }); t.style.transform = "translateZ(" + k + "px)"; jeton.appendChild(t); }
  ajouter(jeton, [h("div", { class: "face arriere" }, gravure(true)), h("div", { class: "face avant" }, gravure(false)), h("div", { class: "reflet" })]);
  const reflet = $(".reflet", jeton), ondes = $$(".ondes i", boite), sol = $(".sol", boite), minutes = $(".grand", fiche);

  // Le champ de points, dessiné sur une toile : quelques milliers de points regroupés par intensité (quelques remplissages par image).
  const ctx = toile.getContext("2d");
  let W = 0, H = 0, dpr = 1, pts = [], centre = { x: 0, y: 0 }, dmax = 1;
  const etatChamp = { vague: 2, route: .86 };
  function preparer() {
    const r = toile.getBoundingClientRect(), rs = boite.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    toile.width = Math.round(W * dpr); toile.height = Math.round(H * dpr);
    centre = { x: rs.left - r.left + rs.width / 2, y: rs.top - r.top + rs.height / 2 };
    const pas = W < 700 ? 17 : 21, al = alea(7);
    pts = [];
    for (let y = pas / 2; y < H; y += pas) for (let x = pas / 2; x < W; x += pas) {
      const px = x + (al() - .5) * pas * .45, py = y + (al() - .5) * pas * .45;
      pts.push({ x: px, y: py, d: Math.hypot(px - centre.x, py - centre.y), r: .75 + al() * .65, route: 0 });
    }
    dmax = Math.max(1, ...pts.map((p) => p.d));
    // La route : une courbe qui part du bas de l'écran et arrive au jeton.
    const etroit = W < 900;
    const A = etroit ? { x: -12, y: centre.y - rs.height * .38 } : { x: W * .04, y: H * 1.02 }, B = centre;
    const C = etroit ? { x: centre.x - rs.width * .55, y: centre.y - rs.height * .45 } : { x: centre.x - Math.min(W * .28, 380), y: centre.y + H * .32 };
    const ech = [];
    for (let i = 0; i <= 240; i++) {
      const t = i / 240, u = 1 - t;
      ech.push({ x: u * u * A.x + 2 * u * t * C.x + t * t * B.x, y: u * u * A.y + 2 * u * t * C.y + t * t * B.y, t });
    }
    const rayonJeton = rs.width * .24;
    for (const p of pts) {
      let m = Infinity, tm = 0;
      for (const e of ech) { const d = (e.x - p.x) * (e.x - p.x) + (e.y - p.y) * (e.y - p.y); if (d < m) { m = d; tm = e.t; } }
      if (Math.sqrt(m) < pas * .55 && Math.hypot(p.x - centre.x, p.y - centre.y) > rayonJeton * 1.2) p.route = Math.max(.001, tm);
    }
  }
  const NIVEAUX = 12;
  function dessiner() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const R = etatChamp.vague * dmax * 1.05;
    const seaux = Array.from({ length: NIVEAUX }, () => []), bleus = [];
    for (const p of pts) {
      const onde = Math.max(0, 1 - Math.abs(p.d - R) / 110);
      let x = p.x, y = p.y, r = p.r * (1 + onde * .7);
      if (onde > 0 && p.d > 1) { const k = onde * 7 / p.d; x -= (p.x - centre.x) * k; y -= (p.y - centre.y) * k; }
      if (p.route && p.route <= etatChamp.route) { bleus.push([x, y, p.r * 1.35 + .7]); continue; }
      const a = Math.min(.92, .1 + (1 - Math.min(1, p.d / (dmax * .85))) * .12 + onde * .6);
      seaux[Math.min(NIVEAUX - 1, Math.floor(a * NIVEAUX))].push([x, y, r]);
    }
    const remplir = (l, couleur) => {
      if (!l.length) return;
      ctx.beginPath();
      for (const [x, y, r] of l) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.2832); }
      ctx.fillStyle = couleur; ctx.fill();
    };
    seaux.forEach((l, i) => remplir(l, "rgba(255, 255, 255, " + ((i + .5) / NIVEAUX).toFixed(3) + ")"));
    remplir(bleus, "#2997ff");
  }
  preparer();

  const posePointeur = () => {
    if (!G || REDUIT || !(window.matchMedia && window.matchMedia("(pointer: fine)").matches)) return null;
    const rotY = G.quickTo(jeton, "rotationY", { duration: .9, ease: "power3" }), rotX = G.quickTo(jeton, "rotationX", { duration: .9, ease: "power3" });
    const bouge = (e) => {
      const nx = e.clientX / window.innerWidth - .5, ny = e.clientY / window.innerHeight - .5;
      rotY(-16 + nx * 26); rotX(9 - ny * 16);
    };
    acc.addEventListener("pointermove", bouge);
    return () => acc.removeEventListener("pointermove", bouge);
  };
  const redimensionner = plusTard(() => { if (acc.hidden) return; preparer(); dessiner(); }, 150);
  window.addEventListener("resize", redimensionner);
  let finPointeur = null;
  scene.quitter = () => {
    window.removeEventListener("resize", redimensionner);
    if (finPointeur) finPointeur();
    if (scene.tl) scene.tl.kill();
  };

  if (!G || REDUIT) {
    if (G) {
      G.set(jeton, { rotationY: -16, rotationX: 9, opacity: 1 });
      G.set(fiche, { opacity: 1 });
      G.set(sol, { opacity: 1 });
    } else fiche.style.opacity = 1;
    dessiner();
    return;
  }
  // La prise, en secondes. Tout est posé à 3,4 s.
  etatChamp.vague = 0; etatChamp.route = 0;
  const tl = scene.tl = G.timeline({ onUpdate: dessiner, onComplete: () => { etatChamp.vague = 2; dessiner(); finPointeur = posePointeur(); } });
  tl.to(etatChamp, { vague: 1, duration: 1.7, ease: "none" }, .15);
  tl.fromTo(jeton, { rotationY: 200, rotationX: 32, scale: .72, opacity: 0, y: 30 }, { rotationY: -16, rotationX: 9, scale: 1, opacity: 1, y: 0, duration: 2.3, ease: EASE_OUT }, .25);
  tl.fromTo(reflet, { backgroundPosition: "130% 0%" }, { backgroundPosition: "-40% 0%", duration: 1.2, ease: EASE_SMOOTH }, 1.45);
  tl.fromTo(sol, { opacity: 0, scale: .6 }, { opacity: 1, scale: 1, duration: .9, ease: EASE_OUT }, 1.6);
  tl.fromTo(ondes, { scale: 1, opacity: .55 }, { scale: 2.3, opacity: 0, duration: 1.7, ease: EASE_OUT, stagger: .38, immediateRender: false }, 1.85);
  tl.to(etatChamp, { route: .86, duration: 1.4, ease: EASE_SMOOTH }, 1.45);
  tl.fromTo(fiche, { opacity: 0, y: 14, scale: .96 }, { opacity: 1, y: 0, scale: 1, duration: .5, ease: EASE_OUT }, 2.65);
  if (minutes) {
    const compte = { n: 0 };
    tl.to(compte, { n: 12, duration: .6, ease: EASE_OUT, onUpdate: () => { minutes.textContent = Math.round(compte.n) + NBSP + "min"; } }, 2.7);
  }
  anim.titre($("#titre-accueil"), .15);
}
