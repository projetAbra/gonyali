/*
 * shotcraft-gsap.js
 * Passerelle entre les cartes de plans video-shotcraft (écrites pour Remotion)
 * et GSAP, pour un rendu par HyperFrames.
 *
 * Reprend à l'identique les briques de video-shotcraft (Apache-2.0, Vincentwei1021) :
 * assets/lib/helpers (rand, shake, motion), assets/lib/DigitRoll, FlashCut, Caption, PageCam,
 * demos/_fixtures/Polish (bezier, EASE, ramp, Grain, Vignette, softShadow, tracking)
 * et demos/_fixtures/Look (LOOKS, alpha, stagger).
 * Le ressort reproduit l'algorithme de spring() de Remotion pas à pas.
 *
 * Règle d'or : tout ce qui est visible est une fonction du temps de la timeline.
 * Pas de Date.now(), pas de Math.random() sans graine, pas de minuterie.
 */
(function (root, factory) {
  if (typeof module === 'object' && module && module.exports) module.exports = factory();
  else root.SC = factory();
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FPS = 30;

  /* ===== Temps ===== */

  // Images (30 i/s) vers secondes : la position et la durée GSAP se donnent en secondes.
  function f(frames) {
    return frames / FPS;
  }

  function clamp01(x) {
    return x < 0 ? 0 : x > 1 ? 1 : x;
  }

  function mix(a, b, t) {
    return a + (b - a) * t;
  }

  /* ===== Courbes ===== */

  // cubic-bezier identique à Polish.bezier (Newton puis dichotomie), entrée bornée à [0,1].
  function bezier(x1, y1, x2, y2) {
    if (x1 === y1 && x2 === y2) return function (t) { return clamp01(t); };
    var ax = 1 - 3 * x2 + 3 * x1, bx = 3 * x2 - 6 * x1, cx = 3 * x1;
    var ay = 1 - 3 * y2 + 3 * y1, by = 3 * y2 - 6 * y1, cy = 3 * y1;
    function sx(u) { return ((ax * u + bx) * u + cx) * u; }
    function sy(u) { return ((ay * u + by) * u + cy) * u; }
    function dx(u) { return (3 * ax * u + 2 * bx) * u + cx; }
    function solve(x) {
      var u = x, i;
      for (i = 0; i < 8; i++) {
        var err = sx(u) - x;
        if (Math.abs(err) < 1e-7) return u;
        var d = dx(u);
        if (Math.abs(d) < 1e-6) break;
        u -= err / d;
      }
      var lo = 0, hi = 1;
      u = x;
      for (i = 0; i < 40; i++) {
        var v = sx(u);
        if (Math.abs(v - x) < 1e-7) break;
        if (v < x) lo = u; else hi = u;
        u = (lo + hi) / 2;
      }
      return u;
    }
    return function (t) { return t <= 0 ? 0 : t >= 1 ? 1 : sy(solve(t)); };
  }

  // Les sept courbes nommées de shotcraft (Polish.EASE).
  var CURVES = {
    snappy: [0.16, 1, 0.3, 1],
    out: [0.22, 1, 0.36, 1],
    smooth: [0.65, 0, 0.35, 1],
    swift: [0.4, 0, 0.2, 1],
    exit: [0.7, 0, 0.84, 0],
    anticip: [0.5, -0.32, 0.25, 1],
    overshoot: [0.34, 1.45, 0.64, 1]
  };

  var EASE = { linear: function (t) { return clamp01(t); } };
  Object.keys(CURVES).forEach(function (k) { EASE[k] = bezier.apply(null, CURVES[k]); });

  // Équivalent de ramp(frame, start, dur, ease) quand il faut la valeur dans un rendu image par image.
  function ramp(frame, start, dur, ease) {
    return (ease || EASE.snappy)(clamp01((frame - start) / Math.max(1e-6, dur)));
  }

  var registered = null;

  // Enregistre "sc.snappy", "sc.out", "sc.smooth", "sc.swift", "sc.exit", "sc.anticip", "sc.overshoot".
  function registerEases(gsap, CustomEase) {
    gsap.registerPlugin(CustomEase);
    registered = { gsap: gsap, CustomEase: CustomEase };
    Object.keys(CURVES).forEach(function (k) {
      var c = CURVES[k];
      CustomEase.create('sc.' + k, 'M0,0 C' + c[0] + ',' + c[1] + ' ' + c[2] + ',' + c[3] + ' 1,1');
    });
    return Object.keys(CURVES).map(function (k) { return 'sc.' + k; });
  }

  function needEases() {
    if (!registered) throw new Error('Appeler SC.registerEases(gsap, CustomEase) avant.');
    return registered;
  }

  // Easing.bezier(x1, y1, x2, y2) de Remotion vers un nom d'ease GSAP.
  function bezierEase(x1, y1, x2, y2) {
    var r = needEases();
    var name = 'sc.bz.' + [x1, y1, x2, y2].join('_').replace(/-/g, 'm').replace(/\./g, 'p');
    if (!r.gsap.parseEase(name)) r.CustomEase.create(name, 'M0,0 C' + x1 + ',' + y1 + ' ' + x2 + ',' + y2 + ' 1,1');
    return name;
  }

  /* ===== Ressort (spring de Remotion) ===== */

  function springAdvance(anim, now, c, m, k) {
    var deltaTime = Math.min(now - anim.lastTimestamp, 64);
    var v0 = -anim.velocity;
    var x0 = anim.toValue - anim.current;
    var zeta = c / (2 * Math.sqrt(k * m));
    var omega0 = Math.sqrt(k / m);
    var omega1 = omega0 * Math.sqrt(1 - zeta * zeta);
    var t = deltaTime / 1000;
    var sin1 = Math.sin(omega1 * t), cos1 = Math.cos(omega1 * t);
    var uEnv = Math.exp(-zeta * omega0 * t);
    var uFrag = uEnv * (sin1 * ((v0 + zeta * omega0 * x0) / omega1) + x0 * cos1);
    var uPos = anim.toValue - uFrag;
    var uVel = zeta * omega0 * uFrag - uEnv * (cos1 * (v0 + zeta * omega0 * x0) - omega1 * x0 * sin1);
    var cEnv = Math.exp(-omega0 * t);
    var cPos = anim.toValue - cEnv * (x0 + (v0 + omega0 * x0) * t);
    var cVel = cEnv * (v0 * (t * omega0 - 1) + t * x0 * omega0 * omega0);
    return {
      toValue: anim.toValue,
      lastTimestamp: now,
      current: zeta < 1 ? uPos : cPos,
      velocity: zeta < 1 ? uVel : cVel
    };
  }

  // spring({ frame, fps, config }) de Remotion, de 0 vers 1. Images négatives : 0.
  function spring(frame, config, fps) {
    config = config || {};
    fps = fps || FPS;
    var c = config.damping != null ? config.damping : 10;
    var m = config.mass != null ? config.mass : 1;
    var k = config.stiffness != null ? config.stiffness : 100;
    if (c <= 0) throw new Error('damping doit être > 0');
    var fr = Math.max(0, frame);
    var anim = { lastTimestamp: 0, current: 0, toValue: 1, velocity: 0 };
    for (var i = 0; i <= Math.floor(fr); i++) anim = springAdvance(anim, (i / fps) * 1000, c, m, k);
    var rest = fr % 1;
    if (rest > 0) anim = springAdvance(anim, (fr / fps) * 1000, c, m, k);
    var v = anim.current;
    return config.overshootClamping ? Math.min(v, 1) : v;
  }

  // Ressort figé en ease GSAP sur une fenêtre de `frames` images (dernier point posé à 1).
  function springEase(name, config, frames, samplesPerFrame) {
    var r = needEases();
    var n = Math.max(2, Math.round(frames * (samplesPerFrame || 4)));
    var pts = [];
    for (var i = 0; i <= n; i++) {
      var x = i / n;
      var y = i === n ? 1 : spring(x * frames, config);
      pts.push(x.toFixed(5) + ',' + y.toFixed(5));
    }
    r.CustomEase.create(name, 'M' + pts[0] + ' L' + pts.slice(1).join(' '));
    return name;
  }

  /* ===== Aléa et mouvements (helpers shotcraft) ===== */

  function mulberry32(seed) {
    var a = seed | 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // hash de Polish (grain) et hash de Look (poussière) : deux constantes différentes dans shotcraft.
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function hashLook(n) { var x = Math.sin(n * 91.345 + 47.853) * 43758.5453; return x - Math.floor(x); }

  // Caméra à l'épaule déterministe (shake.ts).
  function handheld(frame, amp) {
    amp = amp == null ? 0.012 : amp;
    return [
      amp * (Math.sin(frame * 0.31) + 0.6 * Math.sin(frame * 0.83 + 1.7)),
      amp * (Math.sin(frame * 0.47 + 0.9) + 0.5 * Math.sin(frame * 1.13 + 3.1)),
      0
    ];
  }

  // Vitesse par différence centrée (motion.ts).
  function velocityAt(posAt, frame, dt) {
    dt = dt || 0.5;
    var b = posAt(frame - dt), a = posAt(frame + dt);
    var vx = (a.x - b.x) / (2 * dt), vy = (a.y - b.y) / (2 * dt);
    return { vx: vx, vy: vy, speed: Math.hypot(vx, vy), direction: Math.atan2(vy, vx) };
  }

  // Vitesse scalaire par image (Polish.velocity).
  function velocity(fn, frame) { return fn(frame + 0.5) - fn(frame - 0.5); }

  // Traîne : l'état échantillonné `delayFrames` plus tôt (motion.ts).
  function lagged(stateAt, frame, delayFrames) { return stateAt(frame - delayFrames); }

  // Rebond amorti fermé, t en images depuis l'impact (motion.ts).
  function dampedSettle(t, freq, damping) {
    return t <= 0 ? 0 : Math.exp(-damping * t) * Math.sin(2 * Math.PI * freq * t);
  }

  // Départs décalés de n éléments sur `span` images (Look.stagger).
  function stagger(i, n, span, ease) {
    return n <= 1 ? 0 : (ease || EASE.linear)(i / (n - 1)) * span;
  }

  /* ===== Couleur, typo, matière ===== */

  function rgbOf(hex) {
    var h = hex.replace('#', '');
    var s = h.length === 3 ? h.split('').map(function (c) { return c + c; }).join('') : h.slice(0, 6);
    var n = parseInt(s, 16);
    return ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255);
  }
  function alpha(hex, a) { return 'rgba(' + rgbOf(hex) + ',' + a + ')'; }

  // Interlettrage selon la taille (Polish.tracking), en em.
  function tracking(size, caps) {
    var base = size >= 96 ? -0.04 : size >= 56 ? -0.03 : size >= 28 ? -0.02 : size >= 16 ? -0.008 : 0.01;
    return (base + (caps ? 0.03 : 0)).toFixed(3) + 'em';
  }

  function r1(x) { return Math.round(x * 10) / 10; }

  // Ombre douce à deux couches (Polish.softShadow).
  function softShadow(elevation, opts) {
    opts = opts || {};
    var e = Math.max(0, elevation);
    var c = rgbOf(opts.color || '#10121a');
    var s = opts.strength == null ? 1 : opts.strength;
    var contactA = (0.12 * s) / (1 + e / 24);
    var ambientA = (0.08 + (Math.min(e, 64) / 64) * 0.22) * s;
    return '0 ' + r1(0.5 + e * 0.06) + 'px ' + r1(1 + e * 0.18) + 'px rgba(' + c + ',' + contactA.toFixed(3) + '), ' +
      '0 ' + r1(e * 0.55) + 'px ' + r1(e * 1.3) + 'px ' + r1(-e * 0.22) + 'px rgba(' + c + ',' + ambientA.toFixed(3) + ')';
  }

  // Vignettage (Polish.Vignette) : renvoie la valeur CSS background.
  function vignette(opts) {
    opts = opts || {};
    var strength = opts.strength == null ? 0.35 : opts.strength;
    var inner = opts.inner == null ? 0.5 : opts.inner;
    var c = rgbOf(opts.color || '#0b0c12');
    var cx = opts.cx == null ? 0.5 : opts.cx, cy = opts.cy == null ? 0.46 : opts.cy;
    var mid = inner + (1 - inner) * 0.55;
    return 'radial-gradient(ellipse 72% 72% at ' + cx * 100 + '% ' + cy * 100 + '%, rgba(' + c + ',0) ' + inner * 100 + '%, ' +
      'rgba(' + c + ',' + (strength * 0.32).toFixed(3) + ') ' + (mid * 100).toFixed(1) + '%, rgba(' + c + ',' + strength.toFixed(3) + ') 100%), ' +
      'radial-gradient(ellipse 100% 100% at ' + cx * 100 + '% ' + cy * 100 + '%, rgba(' + c + ',0) 60%, rgba(' + c + ',' + (strength * 0.6).toFixed(3) + ') 100%)';
  }

  // Grain argentique déterministe (Polish.Grain) : six tuiles feTurbulence, changées toutes les `step` images.
  var grainCache = {};
  function grainTile(variant, tile, freq) {
    var key = variant + '|' + tile + '|' + freq;
    if (grainCache[key]) return grainCache[key];
    var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='" + tile + "' height='" + tile + "'>" +
      "<filter id='g' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'>" +
      "<feTurbulence type='fractalNoise' baseFrequency='" + freq + "' numOctaves='2' seed='" + (variant * 17 + 3) + "' stitchTiles='stitch'/>" +
      "<feColorMatrix type='matrix' values='0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1'/>" +
      "<feComponentTransfer><feFuncR type='linear' slope='2.4' intercept='-0.7'/><feFuncG type='linear' slope='2.4' intercept='-0.7'/>" +
      "<feFuncB type='linear' slope='2.4' intercept='-0.7'/></feComponentTransfer></filter>" +
      "<rect width='100%' height='100%' filter='url(#g)'/></svg>";
    var url = 'url("data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '")';
    grainCache[key] = url;
    return url;
  }

  // Applique le grain à un calque plein cadre ; renvoie render(frame) à brancher sur SC.clock.
  function grain(el, opts) {
    opts = opts || {};
    var step = Math.max(1, opts.step || 2), tile = 256, scale = opts.scale || 1, freq = opts.freq || 0.85;
    el.style.position = 'absolute';
    el.style.inset = '0';
    el.style.pointerEvents = 'none';
    el.style.opacity = String(opts.opacity == null ? 0.06 : opts.opacity);
    el.style.mixBlendMode = opts.blend || 'overlay';
    el.style.backgroundSize = tile * scale + 'px ' + tile * scale + 'px';
    var last = -1;
    return function (frame) {
      var k = Math.floor(frame / step);
      if (k === last) return;
      last = k;
      el.style.backgroundImage = grainTile(((k % 6) + 6) % 6, tile, freq);
      el.style.backgroundPosition = Math.floor(hash(k * 3 + 1) * tile) + 'px ' + Math.floor(hash(k * 7 + 2) * tile) + 'px';
    };
  }

  // Les huit ambiances de shotcraft (Look.LOOKS). Pour une charte maison : SC.look('paper', { accent: '#FF6B1A', ... }).
  var LOOKS = {
    midnight: { dark: true, bg: ['#0d1426', '#090d1a', '#05070e'], light: '#3d63ff', surface: '#111827', surface2: '#172036', line: 'rgba(160,190,255,0.12)', ink: '#f2f5ff', ink2: '#a9b4d0', ink3: '#5d6883', accent: '#5b8cff', accent2: '#3ee6d0', onAccent: '#050816', shadow: '#000208' },
    aurora: { dark: true, bg: ['#140d24', '#0b0816', '#06040c'], light: '#8b5cf6', surface: '#151024', surface2: '#1e1733', line: 'rgba(200,170,255,0.13)', ink: '#f7f2ff', ink2: '#b9acd6', ink3: '#6a5f86', accent: '#a78bfa', accent2: '#f472b6', onAccent: '#0b0616', shadow: '#030108' },
    ember: { dark: true, bg: ['#1c100a', '#100906', '#070403'], light: '#ff6a2a', surface: '#1a120e', surface2: '#251913', line: 'rgba(255,190,150,0.12)', ink: '#fff5ee', ink2: '#d4b6a4', ink3: '#7d6455', accent: '#ff6b2c', accent2: '#ffc24b', onAccent: '#140802', shadow: '#050100' },
    graphite: { dark: true, bg: ['#17181b', '#0e0f11', '#08080a'], light: '#c8ccd6', surface: '#16171a', surface2: '#1e2024', line: 'rgba(255,255,255,0.09)', ink: '#f4f4f2', ink2: '#a3a5ab', ink3: '#5c5f66', accent: '#ffffff', accent2: '#e4c58a', onAccent: '#0a0a0b', shadow: '#000000' },
    lime: { dark: true, bg: ['#141612', '#0c0d0b', '#070806'], light: '#b8ff3a', surface: '#141611', surface2: '#1c1f18', line: 'rgba(220,255,170,0.11)', ink: '#f6f8f0', ink2: '#aab09e', ink3: '#5f6556', accent: '#c6f432', accent2: '#ffffff', onAccent: '#0b0d06', shadow: '#000000' },
    paper: { dark: false, bg: ['#f6f2ea', '#f0ebe1', '#e7e0d3'], light: '#fffaf0', surface: '#fffdf8', surface2: '#f4efe5', line: 'rgba(40,30,20,0.12)', ink: '#17130f', ink2: '#5e554b', ink3: '#9b9184', accent: '#e5432d', accent2: '#1f5c4a', onAccent: '#fffaf3', shadow: '#2a1d10' },
    porcelain: { dark: false, bg: ['#f7f9fc', '#eef2f8', '#e3e9f2'], light: '#ffffff', surface: '#ffffff', surface2: '#f3f6fb', line: 'rgba(15,30,60,0.10)', ink: '#0d1324', ink2: '#4c566e', ink3: '#8d96ab', accent: '#2f5bff', accent2: '#00b39a', onAccent: '#ffffff', shadow: '#0c1a3a' },
    sand: { dark: false, bg: ['#efe6da', '#e8ddce', '#ddd0bd'], light: '#fff6e8', surface: '#fbf6ef', surface2: '#f1e9de', line: 'rgba(70,45,20,0.12)', ink: '#221a12', ink2: '#6d5d4c', ink3: '#a4927d', accent: '#c4552d', accent2: '#3d5a80', onAccent: '#fff8f0', shadow: '#3a2410' }
  };

  function look(base, overrides) {
    var src = typeof base === 'string' ? LOOKS[base] : base;
    if (!src) throw new Error('Ambiance inconnue : ' + base);
    var out = {};
    Object.keys(src).forEach(function (k) { out[k] = src[k]; });
    Object.keys(overrides || {}).forEach(function (k) { out[k] = overrides[k]; });
    return out;
  }

  /* ===== Pont image par image ===== */

  // Fait tourner render(frame) dans la timeline : HyperFrames recalcule chaque image au seek.
  // Le numéro d'image est arrondi au 1/10000 pour que Math.floor tombe juste sur les images entières.
  function clock(tl, startFrame, endFrame, render) {
    var proxy = { frame: startFrame };
    function draw() { render(Math.round(proxy.frame * 1e4) / 1e4); }
    tl.fromTo(proxy, { frame: startFrame }, {
      frame: endFrame,
      duration: f(endFrame - startFrame),
      ease: 'none',
      immediateRender: true,
      onUpdate: draw
    }, f(startFrame));
    draw();
    return proxy;
  }

  // Tween shotcraft : ramp(start, dur, ease) sur toutes les propriétés d'un coup (canaux synchronisés).
  function fromTo(tl, target, fromVars, toVars, startFrame, durFrames, ease) {
    var v = {};
    Object.keys(toVars).forEach(function (k) { v[k] = toVars[k]; });
    v.duration = f(durFrames);
    v.ease = ease || 'sc.snappy';
    if (v.immediateRender == null) v.immediateRender = true;
    return tl.fromTo(target, fromVars, v, f(startFrame));
  }

  /* ===== Composants shotcraft ===== */

  // Compteur à rouleaux (DigitRoll.tsx) : construit le DOM dans `el`, renvoie render(frame).
  function digitRoll(el, value, opts) {
    opts = opts || {};
    var delay = opts.delay || 0, fontSize = opts.fontSize || 30, color = opts.color || 'currentColor';
    var lineH = fontSize * 1.15, DIG = '0123456789', ease = bezier(0.25, 0.8, 0.25, 1);
    el.style.display = 'inline-flex';
    el.style.overflow = 'hidden';
    el.style.height = lineH + 'px';
    el.style.verticalAlign = 'bottom';
    el.textContent = '';
    var cols = [];
    String(value).split('').forEach(function (ch, i) {
      var target = DIG.indexOf(ch);
      var cell = document.createElement('span');
      if (target < 0) {
        cell.textContent = ch;
        cell.style.cssText = 'font-size:' + fontSize + 'px;line-height:' + lineH + 'px;color:' + color;
        el.appendChild(cell);
        return;
      }
      cell.style.cssText = 'display:inline-block;height:' + lineH + 'px';
      var strip = document.createElement('span');
      strip.style.cssText = 'display:block;will-change:transform';
      (DIG + DIG).split('').forEach(function (d) {
        var s = document.createElement('span');
        s.textContent = d;
        s.style.cssText = 'display:block;font-size:' + fontSize + 'px;line-height:' + lineH + 'px;color:' + color + ';font-variant-numeric:tabular-nums';
        strip.appendChild(s);
      });
      cell.appendChild(strip);
      el.appendChild(cell);
      cols.push({ strip: strip, target: target, i: i });
    });
    return function (frame) {
      cols.forEach(function (c) {
        var t = ease(clamp01((frame - (delay + c.i * 4)) / 22));
        c.strip.style.transform = 'translateY(' + (-(10 + c.target) * t * lineH).toFixed(3) + 'px)';
      });
    };
  }

  // Flash blanc chaud sur une coupe franche (FlashCut.tsx) : 0 puis 0.85 à 40 % puis 0.
  function flashCut(tl, el, atFrame, durFrames) {
    var d = durFrames || 10;
    el.style.background = 'radial-gradient(ellipse at 50% 45%, rgba(255,248,235,0.98), rgba(255,244,224,0.55) 55%, transparent 80%)';
    el.style.pointerEvents = 'none';
    tl.fromTo(el, { opacity: 0 }, { opacity: 0.85, duration: f(d * 0.4), ease: 'none', immediateRender: true }, f(atFrame));
    tl.to(el, { opacity: 0, duration: f(d * 0.6), ease: 'none' }, f(atFrame + d * 0.4));
  }

  // Sous-titre bandeau (Caption.tsx) : entre et monte en 8 images, sort sur les 8 dernières.
  function caption(tl, el, startFrame, durFrames) {
    tl.fromTo(el, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: f(8), ease: 'none', immediateRender: true }, f(startFrame));
    tl.to(el, { opacity: 0, duration: f(8), ease: 'none' }, f(startFrame + durFrames - 8));
  }

  // Machine à écrire : nombre de caractères = floor((frame - start) / perChar).
  function typewriter(el, text, startFrame, perChar) {
    var last = -1;
    return function (frame) {
      var n = Math.min(text.length, Math.floor(Math.max(0, frame - startFrame) / perChar));
      if (n === last) return;
      last = n;
      el.textContent = text.slice(0, n);
    };
  }

  // Caméra 2.5D sur une capture pleine page (PageCam.tsx). `page` : calque de la page (1920 de large),
  // `persp` : son parent plein cadre. keys : [{ frame, cx, cy, zoom, rotX, rotY, rotZ, persp }].
  // Renvoie render(frame) ; sans rotation dans les clés, rendu plat identique à l'original.
  function pageCam(page, persp, keys, opts) {
    opts = opts || {};
    var ease = opts.ease || bezier(0.33, 0, 0.15, 1);
    var has3D = keys.some(function (k) { return k.rotX !== undefined || k.rotY !== undefined || k.rotZ !== undefined || k.persp !== undefined; });
    page.style.position = 'absolute';
    page.style.width = '1920px';
    if (has3D) page.style.transformStyle = 'preserve-3d';
    return function (frame) {
      var a = keys[0], b = keys[keys.length - 1];
      for (var i = 0; i < keys.length - 1; i++) {
        if (frame >= keys[i].frame && frame <= keys[i + 1].frame) { a = keys[i]; b = keys[i + 1]; break; }
      }
      var t = a.frame === b.frame ? 1 : ease(clamp01((frame - a.frame) / (b.frame - a.frame)));
      var cx = mix(a.cx, b.cx, t), cy = mix(a.cy, b.cy, t), zoom = mix(a.zoom, b.zoom, t);
      if (!has3D) {
        page.style.transformOrigin = '0 0';
        page.style.transform = 'translate(' + (960 - cx * zoom) + 'px, ' + (540 - cy * zoom) + 'px) scale(' + zoom + ')';
        return;
      }
      var rx = mix(a.rotX || 0, b.rotX || 0, t), ry = mix(a.rotY || 0, b.rotY || 0, t), rz = mix(a.rotZ || 0, b.rotZ || 0, t);
      var p = mix(a.persp == null ? 1400 : a.persp, b.persp == null ? 1400 : b.persp, t);
      persp.style.perspective = p * zoom + 'px';
      persp.style.perspectiveOrigin = '960px 540px';
      page.style.zoom = String(zoom);
      page.style.transformOrigin = cx + 'px ' + cy + 'px';
      page.style.transform = 'translate(' + (960 / zoom - cx) + 'px, ' + (540 / zoom - cy) + 'px) rotateY(' + ry + 'deg) rotateX(' + rx + 'deg) rotateZ(' + rz + 'deg)';
    };
  }

  return {
    FPS: FPS, f: f, clamp01: clamp01, mix: mix,
    bezier: bezier, CURVES: CURVES, EASE: EASE, ramp: ramp,
    registerEases: registerEases, bezierEase: bezierEase,
    spring: spring, springEase: springEase,
    mulberry32: mulberry32, hash: hash, hashLook: hashLook,
    handheld: handheld, velocityAt: velocityAt, velocity: velocity, lagged: lagged, dampedSettle: dampedSettle, stagger: stagger,
    rgbOf: rgbOf, alpha: alpha, tracking: tracking, softShadow: softShadow, vignette: vignette,
    grainTile: grainTile, grain: grain, LOOKS: LOOKS, look: look,
    clock: clock, fromTo: fromTo,
    digitRoll: digitRoll, flashCut: flashCut, caption: caption, typewriter: typewriter, pageCam: pageCam
  };
});
