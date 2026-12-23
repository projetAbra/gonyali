"""La carte des créations récentes dans Gonyali, sur ordinateur et sur téléphone.

Les données viennent de la chaîne elle-même (outils/creations/construire.py) lancée sur les fichiers fictifs de
tests/creations_chaine.py, en deux éditions datées d'il y a quinze jours et d'aujourd'hui : 40 nouvelles entreprises.
Lancer depuis la racine du dépôt : python3 tests/creations_carte.py
"""
import datetime as dt
import os
import pathlib
import re
import shutil
import sys

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import creations_chaine as ch  # noqa: E402
import parcours as base  # noqa: E402

DOSSIER = "/tmp/creations-carte"
ORANGE, VIOLET, BLEU = (255, 149, 0), (175, 82, 222), (0, 113, 227)


def donnees():
    """Deux éditions : il y a quinze jours, puis aujourd'hui avec quarante créations de plus."""
    ch.RACINE = DOSSIER
    shutil.rmtree(DOSSIER, ignore_errors=True)
    os.makedirs(DOSSIER)
    auj = dt.date.today()
    e1, e2 = (auj - dt.timedelta(days=14)).isoformat(), auj.isoformat()
    types_geo = {"siret": "VARCHAR", "x": "VARCHAR", "y": "VARCHAR", "qualite_xy": "VARCHAR", "epsg": "VARCHAR", "plg_code_commune": "VARCHAR"}
    uls, ets, geo = ch.jeu(e1)
    f1 = [os.path.join(DOSSIER, n) for n in ("ul1.parquet", "et1.parquet", "geo1.parquet")]
    ch.ecrire(uls, f1[0], ch.TYPES_UL); ch.ecrire(ets, f1[1], ch.TYPES_ET); ch.ecrire(geo, f1[2], types_geo)
    ch.construire(f1, e1, (auj - dt.timedelta(days=15)).isoformat(), "", os.path.join(DOSSIER, "e1"))
    for i in range(40):
        s = "60000%04d" % i
        jour = auj - dt.timedelta(days=1 + i % 10)
        uls.append(ch.ul(s, jour, denom="NOUVELLE %02d" % i, naf="47.11B"))
        ets.append(ch.et(s, "00010", jour, num=str(2 + i), voie="DE LA NOUVEAUTE", naf="47.11B", enseigne="BOUTIQUE NEUVE %02d" % i))
        lat, lon = 49.1829 + (i % 8 - 4) * .0012, -0.3707 + (i // 8 - 2) * .0016
        x, y = ch.VERS_L93.transform(lon, lat)
        geo.append(dict(siret=s + "00010", x=str(x), y=str(y), qualite_xy="11", epsg="2154", plg_code_commune="14118"))
    # Une société d'avant embauche ses premiers salariés : un signal, près du centre de Caen.
    ets = [dict(e, trancheEffectifsEtablissement="01", caractereEmployeurEtablissement="O") if e["siret"] == "90000000300011" else e for e in ets]
    uls = [dict(u, trancheEffectifsUniteLegale="01", caractereEmployeurUniteLegale="O") if u["siren"] == "900000003" else u for u in uls]
    x, y = ch.VERS_L93.transform(-0.3725, 49.1842)
    geo = [dict(g, x=str(x), y=str(y)) if g["siret"] == "90000000300011" else g for g in geo]
    ch.ecrire_lieux(os.path.join(DOSSIER, "lieux"), [dict(src="r", siret="60000%04d00010" % i, tel="02310000%02d" % (10 + i), mail="contact%d@neuve.fr" % i, site="neuve%d.fr" % i) for i in range(6)])
    f2 = [os.path.join(DOSSIER, n) for n in ("ul2.parquet", "et2.parquet", "geo2.parquet")]
    ch.ecrire(uls, f2[0], ch.TYPES_UL); ch.ecrire(ets, f2[1], ch.TYPES_ET); ch.ecrire(geo, f2[2], types_geo)
    ch.construire(f2, e2, (auj - dt.timedelta(days=1)).isoformat(), os.path.join(DOSSIER, "e1"), os.path.join(DOSSIER, "e2"), coordonnees=os.path.join(DOSSIER, "lieux"))
    return pathlib.Path(DOSSIER) / "e2" / "site"


def routeur(site, absent):
    def r(route):
        url = route.request.url
        m = re.search(r"/donnees/creations/(.+)$", url)
        if m:
            f = site / m.group(1).split("?")[0]
            if absent or not f.exists():
                return route.fulfill(status=404, body="")
            typ = "application/json" if f.suffix == ".json" else "application/gzip"
            return route.fulfill(status=200, body=f.read_bytes(), headers={"Content-Type": typ})
        return base.router(route)
    return r


def pixels(page):
    """Les points orange (nouvelles) et violets (les autres) dessinés sur le canevas des créations."""
    return page.evaluate("""([o, v, bl]) => {
      const c = document.querySelector('canvas.couche-creations');
      if (!c || !c.width) return { orange: 0, violet: 0, bleu: 0, premier: null };
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, r = window.devicePixelRatio || 1;
      let orange = 0, violet = 0, bleu = 0, premier = null;
      const b = c.getBoundingClientRect();
      const pres = (i, k) => Math.abs(d[i] - k[0]) < 28 && Math.abs(d[i + 1] - k[1]) < 28 && Math.abs(d[i + 2] - k[2]) < 28 && d[i + 3] > 200;
      // Une étincelle cliquable : sur la carte elle-même, ni sous le panneau ni sous la recherche.
      const libre = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.closest('#plan') && !e.closest('.panneau, .plan-haut, .leaflet-control'); };
      for (let i = 0; i < d.length; i += 4) {
        if (pres(i, o)) {
          orange++;
          if (!premier) { const p = i / 4, x = (p % c.width) / r + b.left, y = Math.floor(p / c.width) / r + b.top; if (libre(x + 1, y + 6)) premier = [x, y]; }
        }
        else if (pres(i, v)) violet++;
        else if (pres(i, bl)) bleu++;
      }
      return { orange, violet, bleu, premier };
    }""", [list(ORANGE), list(VIOLET), list(BLEU)])


def jusqu_aux_points(page, sv):
    """La carte regroupe en bulles tant que la vue est trop dense : on zoome au clavier (autour du centre) jusqu'aux points."""
    etat = sv.locator("[data-k=etat-creations]")
    for _ in range(5):
        if "écran" in etat.inner_text():
            return
        page.locator("#plan").focus()
        page.keyboard.press("NumpadAdd")
        page.wait_for_timeout(1200)
    raise AssertionError("toujours des bulles : " + etat.inner_text())


def essai(page, url, mobile, site):
    erreurs = []
    page.on("pageerror", lambda e: erreurs.append(str(e)))
    page.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and erreurs.append(m.text))
    page.goto(url)
    page.get_by_role("button", name="Explorer les créations récentes").click()
    sv = page.locator("#sous-vue")
    expect(sv.get_by_role("heading", name="Créations récentes")).to_be_visible()
    expect(sv).to_contain_text(re.compile(r"\d[\d\s\u202f]* entreprises en France avec ces réglages"), timeout=10000)
    expect(page.locator("#b-creations")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#b-creations .badge-creations")).to_have_text("+40")
    page.wait_for_timeout(600)
    assert pixels(page)["violet"] > 50, "les bulles des départements doivent être dessinées"

    # Vers Caen : les points, l'étincelle des nouvelles, la liste des plus récentes.
    page.locator("#i-lieu").fill("Caen")
    page.locator('#l-lieu button[data-type="lieu"]').first.click()
    page.wait_for_timeout(1500)
    if mobile:
        page.locator("#b-creations").click()   # la feuille s'était baissée pour la carte : on rouvre le panneau
    # La vue de Caen est dense : bulles d'abord, prospects comme créations ; un cran de zoom et ce sont des points.
    expect(sv.locator("[data-k=etat-creations]")).to_contain_text(re.compile(r"Zoomez pour les voir une à une|à l.écran"), timeout=15000)
    jusqu_aux_points(page, sv)
    expect(sv.locator("[data-k=etat-creations]")).to_contain_text(re.compile(r"entreprises à l.écran, dont 40 nouvelles"), timeout=15000)
    px = pixels(page)
    assert px["orange"] > 40 and px["violet"] > 200, px
    lignes = sv.locator(".rang-creation")
    expect(lignes.first).to_be_visible()
    expect(lignes.first.locator(".etincelle-legende")).to_have_count(1)   # les nouvelles en tête
    expect(lignes.first).to_contain_text("BOUTIQUE NEUVE")
    expect(lignes.first).to_contain_text(re.compile(r"il y a \d+ jours?"))

    # Seulement les nouvelles.
    sv.get_by_label("Seulement les nouvelles").check()
    expect(sv.locator("[data-k=etat-creations]")).to_contain_text("40 entreprises à l")
    assert lignes.count() == 40 and lignes.locator(".etincelle-legende").count() == 40
    sv.get_by_label("Seulement les nouvelles").uncheck()

    # Avec un signal récent : la société qui vient d'embaucher, cerclée de bleu.
    sv.get_by_label("Avec un signal récent").check()
    expect(sv.locator("[data-k=etat-creations]")).to_contain_text(re.compile(r"^1 entreprise à l"))
    expect(lignes).to_have_count(1)
    page.wait_for_timeout(300)
    assert pixels(page)["bleu"] > 10, pixels(page)
    expect(sv).to_contain_text(re.compile(r"En ce moment\s:\s1 première embauche"))
    sv.get_by_label("Avec un signal récent").uncheck()

    # Avec un téléphone : le numéro dans la fiche, sa source, et le compte en face du filtre.
    sv.get_by_label("Avec un téléphone").check()
    expect(sv.locator("[data-k=etat-creations]")).to_contain_text(re.compile(r"^6 entreprises à l"))
    lignes.first.click()
    expect(sv.locator("a[href^='tel:0231000']").first).to_have_text(re.compile(r"02 31 00 00 1\d"))
    expect(sv.locator("dl.infos")).to_contain_text(re.compile(r"Liste RGE de l.ADEME"))
    sv.get_by_role("button", name="Retour").click()
    page.locator("[data-k=entree-creations]" if mobile else "#b-creations").click()
    sv.get_by_label("Avec un téléphone").uncheck()

    # Un clic sur une étincelle de la carte ouvre sa fiche ; on l'ajoute aux prospects.
    if mobile:
        page.evaluate("document.querySelector('#panneau').style.setProperty('--feuille', '88%')")   # la feuille en bas, la carte dégagée
        page.wait_for_timeout(400)
    px = pixels(page)
    assert px["premier"], px
    page.mouse.click(px["premier"][0] + 1, px["premier"][1] + 6)
    expect(sv.get_by_text(re.compile(r"Nouvelle\s:\sarrivée avec la mise à jour"))).to_be_visible(timeout=5000)
    nom = sv.locator("h2").inner_text()
    assert "BOUTIQUE NEUVE" in nom, nom
    expect(sv.locator("dl.infos")).to_contain_text("Commerce d")
    expect(sv.get_by_role("link", name="Pages Jaunes")).to_have_attribute("href", re.compile("pagesjaunes.fr"))
    base.deplier(page, mobile)
    sv.get_by_role("button", name="Ajouter à mes prospects").click()
    expect(page.get_by_text(re.compile(re.escape(nom) + r" est dans vos prospects"))).to_be_visible()
    expect(sv.locator("h2")).to_have_text(nom)   # la fiche prospect a pris la place
    expect(sv.locator(".statuts")).to_be_visible()

    # Toutes celles de l'écran, d'un coup : trop nombreuses d'abord, puis seulement les nouvelles.
    # Sur téléphone, le panneau couvre la carte : on revient aux créations par l'onglet Prospects.
    if mobile:
        sv.get_by_role("button", name="Retour").click()
        page.locator("[data-k=entree-creations]").click()
    else:
        page.locator("#b-creations").click()
    expect(sv.get_by_role("heading", name="Créations récentes")).to_be_visible()
    base.deplier(page, mobile)
    sv.get_by_role("button", name=re.compile("Ajouter celles de l.écran")).click()
    expect(page.get_by_text(re.compile(r"plus que les 2.000 qu.on ajoute d.un coup"))).to_be_visible(timeout=10000)
    sv.get_by_label("Seulement les nouvelles").check()
    expect(sv.locator("[data-k=etat-creations]")).to_contain_text("39 entreprises à l")
    texte = sv.locator("[data-k=etat-creations]").inner_text()
    n = int(re.sub(r"\D", "", texte.split("entreprise")[0]))
    assert n == 39, texte
    sv.get_by_role("button", name=re.compile("Ajouter celles de l.écran")).click()
    dlg = page.locator("#dialogue")
    expect(dlg).to_contain_text(re.compile(r"Ajouter %s entreprises? à vos prospects" % re.escape(format(n, ",").replace(",", " "))))
    dlg.get_by_role("button", name="Ajouter").click()
    expect(page.get_by_text(re.compile(r"entreprises ajoutées à vos prospects"))).to_be_visible(timeout=10000)
    expect(sv.locator("[data-k=etat-creations]")).to_contain_text("0 entreprise à l", timeout=5000)
    # La fiche d'une société qui vient d'embaucher : le signal, daté, et l'invitation à appeler.
    sv.get_by_label("Seulement les nouvelles").uncheck()
    sv.get_by_label("Avec un signal récent").check()
    lignes.first.click()
    expect(sv.locator("dl.infos")).to_contain_text(re.compile(r"Premiers salariés\s*repéré avec la mise à jour du"))
    expect(sv.get_by_text(re.compile(r"un bon moment pour appeler"))).to_be_visible()

    # Des prospects sans numéro (un ancien export) : complétés d'un geste, sauf celui dont le numéro a été signalé faux.
    page.wait_for_timeout(800)
    n = page.evaluate("""() => new Promise((ok, ko) => {
      const r = indexedDB.open("gonyali", 1);
      r.onsuccess = () => {
        const tx = r.result.transaction("kv", "readwrite"), s = tx.objectStore("kv"), q = s.get("prospects");
        let n = 0;
        q.onsuccess = () => { const l = q.result; l.forEach((p) => { if (p.tel) { p.tel = ""; p.mail = ""; if (!n++) p.telFaux = true; } }); s.put(l, "prospects"); };
        tx.oncomplete = () => ok(n); tx.onerror = () => ko(tx.error);
      };
      r.onerror = () => ko(r.error);
    })""")
    assert n == 6, n
    page.reload()
    page.locator("#b-creations").click()
    sv.locator("[data-k=completer-numeros]").click()
    expect(page.get_by_text(re.compile(r"5 numéros ajoutés"))).to_be_visible(timeout=20000)
    assert not erreurs, erreurs


def essai_absent(page, url):
    page.goto(url)
    page.get_by_role("button", name="Explorer les créations récentes").click()
    expect(page.locator("#sous-vue")).to_contain_text("pas encore publiées")


def main():
    site = donnees()
    s = base.serveur()
    url = "http://127.0.0.1:%d/index.html" % s.server_address[1]
    with sync_playwright() as p:
        nav = p.chromium.launch()
        for nom, options, mobile in [("ordinateur", {"viewport": {"width": 1440, "height": 900}}, False), ("téléphone", dict(p.devices["iPhone 13"]), True)]:
            options.pop("default_browser_type", None)
            ctx = nav.new_context(locale="fr-FR", timezone_id="Europe/Paris", service_workers="block", **options)
            ctx.route("**/*", routeur(site, False))
            essai(ctx.new_page(), url, mobile, site)
            ctx.close()
            print("Créations récentes sur " + nom + " : OK.")
        ctx = nav.new_context(locale="fr-FR", service_workers="block", viewport={"width": 1200, "height": 800})
        ctx.route("**/*", routeur(site, True))
        essai_absent(ctx.new_page(), url)
        ctx.close()
        nav.close()
    assert not base.EXTERNES, base.EXTERNES
    print("Gonyali : créations récentes OK.")


if __name__ == "__main__":
    main()
