"""Essais de bout en bout de Gonyali by Serhat, dans Chromium (ordinateur et téléphone).

Les services de l'IGN (fond de carte, géocodage, temps de route, itinéraires) sont simulés : aucun appel ne sort.
Préparer les fichiers : node tests/fabriquer_exports.mjs /tmp/gonyali-essais
Lancer depuis la racine du dépôt : python3 tests/parcours.py [dossier des captures]
"""
import http.server
import io
import json
import math
import os
import pathlib
import re
import socketserver
import struct
import sys
import threading
import urllib.parse
import zlib

import openpyxl
from playwright.sync_api import expect, sync_playwright

RACINE = pathlib.Path(__file__).resolve().parent.parent
ESSAIS = pathlib.Path("/tmp/gonyali-essais")
CAPTURES = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/gonyali-captures")
CAPTURES.mkdir(parents=True, exist_ok=True)
CHERBOURG = (49.6337, -1.6222)
CAEN = (49.1829, -0.3707)
EXTERNES = []
FICHIER_CHERBOURG = ESSAIS / "Export radar Cherbourg-en-Cotentin 40 km 2026-12-14.xlsx"
FICHIER_CAEN = ESSAIS / "Export radar Caen 10 km 2026-11-02.xlsx"
FICHIER_AGENDA = ESSAIS / "Agenda commerciaux.xlsx"


def png(couleur):
    lignes = b"".join(b"\x00" + bytes(couleur) * 256 for _ in range(256))
    morceau = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + morceau(b"IHDR", struct.pack(">IIBBBBB", 256, 256, 8, 2, 0, 0, 0)) + morceau(b"IDAT", zlib.compress(lignes)) + morceau(b"IEND", b"")


TUILE = png((236, 231, 222))


def km(a, b):
    r = math.pi / 180
    x = math.sin((b[0] - a[0]) * r / 2)
    y = math.sin((b[1] - a[1]) * r / 2)
    return 12742 * math.asin(math.sqrt(x * x + math.cos(a[0] * r) * math.cos(b[0] * r) * y * y))


def geocodage(q):
    n = q.lower()
    if "cherbourg" in n or "50100" in n:
        base, cp, ville, insee = CHERBOURG, "50100", "Cherbourg-en-Cotentin", "50129"
    elif "caen" in n or "14000" in n:
        base, cp, ville, insee = CAEN, "14000", "Caen", "14118"
    else:
        return {"type": "FeatureCollection", "features": []}
    m = re.match(r"\s*(\d+)", q)
    dec = (int(m.group(1)) % 13) * 0.004 if m else 0
    typ = "housenumber" if m else "municipality"
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [base[1] + dec, base[0] + dec / 2]},
        "properties": {"label": (q.strip() if m else ville), "score": 0.9, "postcode": cp, "citycode": insee, "city": ville, "type": typ, "context": "Normandie"}}]}


def isochrone(lon, lat, minutes):
    d = minutes / 100
    anneau = [[lon - d * 1.4, lat - d], [lon + d * 1.4, lat - d], [lon + d * 1.4, lat + d], [lon - d * 1.4, lat + d], [lon - d * 1.4, lat - d]]
    return {"geometry": {"type": "Polygon", "coordinates": [anneau]}, "costValue": minutes}


def itineraire(params):
    pts = [params["start"][0]] + (params.get("intermediates", [""])[0].split("|") if params.get("intermediates", [""])[0] else []) + [params["end"][0]]
    pts = [tuple(float(x) for x in p.split(",")) for p in pts]
    portions = []
    for a, b in zip(pts, pts[1:]):
        d = km((a[1], a[0]), (b[1], b[0])) * 1300
        portions.append({"start": "%f,%f" % a, "end": "%f,%f" % b, "distance": d, "duration": d / 50000 * 3600})
    return {"distance": sum(p["distance"] for p in portions), "duration": sum(p["duration"] for p in portions), "distanceUnit": "meter", "timeUnit": "second",
            "geometry": {"type": "LineString", "coordinates": [list(p) for p in pts]}, "portions": portions}


def router(route):
    url = route.request.url
    if url.startswith("http://127.0.0.1"):
        return route.continue_()
    if url.startswith("https://data.geopf.fr/wmts"):
        return route.fulfill(status=200, body=TUILE, headers={"Content-Type": "image/png", "Access-Control-Allow-Origin": "*"})
    p = urllib.parse.urlparse(url)
    q = urllib.parse.parse_qs(p.query)
    entetes = {"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"}
    if url.startswith("https://data.geopf.fr/geocodage/search"):
        return route.fulfill(status=200, body=json.dumps(geocodage(q.get("q", [""])[0])), headers=entetes)
    if url.startswith("https://data.geopf.fr/navigation/isochrone"):
        lon, lat = (float(x) for x in q["point"][0].split(","))
        return route.fulfill(status=200, body=json.dumps(isochrone(lon, lat, int(q["costValue"][0]))), headers=entetes)
    if url.startswith("https://data.geopf.fr/navigation/itineraire"):
        return route.fulfill(status=200, body=json.dumps(itineraire(q)), headers=entetes)
    EXTERNES.append(url)
    return route.abort()


class Silencieux(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serveur():
    os.chdir(RACINE)
    s = socketserver.TCPServer(("127.0.0.1", 0), Silencieux)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


def lire_xlsx(chemin):
    return openpyxl.load_workbook(io.BytesIO(pathlib.Path(chemin).read_bytes()))


def points_essai():
    """Les positions et téléphones de l'export de Cherbourg, pour calculer les comptes attendus."""
    ws = lire_xlsx(FICHIER_CHERBOURG)["Entreprises"]
    return [{"nom": r[0], "tel": r[1], "lat": r[23], "lon": r[24]} for r in ws.iter_rows(min_row=2, values_only=True)]


def feuille(page):
    return page.evaluate("getComputedStyle(document.querySelector('#panneau')).getPropertyValue('--feuille').trim()")


def deplier(page, mobile):
    """Sur téléphone, la feuille monte en haut pour que tout le panneau soit à portée."""
    if not mobile:
        return
    for _ in range(3):
        if feuille(page) == "0px":
            return
        page.locator("#poignee").click()
        page.wait_for_timeout(450)
    assert feuille(page) == "0px", feuille(page)


def telecharger(page, action):
    with page.expect_download() as d:
        action()
    return lire_xlsx(d.value.path()), d.value.suggested_filename


def bouton_actions(zone, nom):
    """Un bouton des actions, par son nom accessible : certains ne montrent qu'une icône."""
    return zone.locator("div.actions").get_by_role("button", name=nom, exact=True)


def parcours(page, url, suffixe, mobile):
    erreurs = []
    page.on("pageerror", lambda e: erreurs.append(str(e)))
    page.on("console", lambda m: erreurs.append(m.text) if m.type == "error" else None)
    page.goto(url)

    # L'accueil : le titre, la signature, la prise du jeton.
    expect(page.get_by_role("heading", name="Chaque rendez-vous trouve sa route.")).to_be_visible()
    expect(page.locator(".accueil-pied")).to_contain_text("Pensé et conçu par Serhat ERKUL")
    page.wait_for_timeout(4000)
    page.screenshot(path=str(CAPTURES / ("01-accueil-" + suffixe + ".png")))

    import equipe as eq
    eq.creer_espace(page, url + "?espace")

    # L'import : un export récent (avec positions) et un ancien (à placer), avec un doublon.
    page.locator("#f-import").set_input_files([str(FICHIER_CHERBOURG), str(FICHIER_CAEN)])
    expect(page.locator("#app")).to_be_visible(timeout=15000)
    expect(page.get_by_text(re.compile(r"69 lignes lues\s:\s68 nouveaux prospects"))).to_be_visible(timeout=15000)
    expect(page.get_by_text(re.compile(r"8 prospects placés sur la carte"))).to_be_visible(timeout=20000)
    expect(page.locator("#compteur")).to_contain_text("68 prospects, 46 avec téléphone")
    expect(page.locator(".panneau-pied")).to_contain_text("Pensé et conçu par Serhat ERKUL")
    page.wait_for_timeout(1500)
    page.screenshot(path=str(CAPTURES / ("02-carte-" + suffixe + ".png")))

    # Une zone par la recherche : Cherbourg, 10 km autour, puis 20 minutes de route, puis « Avec téléphone ».
    pts = points_essai()
    centre = CHERBOURG
    dans10 = [q for q in pts if km(centre, (q["lat"], q["lon"])) <= 10]
    page.locator("#i-lieu").fill("Cherbourg")
    page.locator('#l-lieu button[data-type="lieu"]').first.click()
    page.get_by_role("button", name="10 km autour").click()
    expect(page.locator("#compteur")).to_contain_text("%d prospect" % len(dans10))
    page.get_by_role("button", name="En temps de route").click()
    d = 0.2
    dans20 = [q for q in pts if abs(q["lat"] - centre[0]) <= d and abs(q["lon"] - centre[1]) <= d * 1.4]
    expect(page.locator("#compteur")).to_contain_text("%d prospect" % len(dans20), timeout=10000)
    deplier(page, mobile)
    vp = page.locator("#v-prospects")
    expect(vp.locator(".zone-pill")).to_contain_text(re.compile(r"À moins de 20 min de route en voiture de Cherbourg-en-Cotentin"))
    avec_tel = [q for q in dans20 if q["tel"]]
    vp.get_by_role("button", name="Avec téléphone").click()
    expect(page.locator("#compteur")).to_contain_text("%d prospect" % len(avec_tel))
    expect(vp.get_by_role("button", name="Avec téléphone")).to_have_attribute("aria-pressed", "true")
    page.screenshot(path=str(CAPTURES / ("03-zone-" + suffixe + ".png")))

    # La liste et la fiche : une issue, une note.
    rangs = vp.locator(".rang")
    expect(rangs.first).to_be_visible()
    assert rangs.count() == len(avec_tel), (rangs.count(), len(avec_tel))
    rangs.first.click()
    sv = page.locator("#sous-vue")
    expect(sv).to_be_visible()
    deplier(page, mobile)
    sv.get_by_role("button", name="Pas joignable").click()
    expect(sv.get_by_role("button", name="Pas joignable")).to_have_attribute("aria-pressed", "true")
    sv.get_by_label("Note").fill("Rappeler le gérant après 14 h")
    page.wait_for_timeout(800)
    expect(sv.locator(".bloc", has_text="Derniers échanges")).to_contain_text("Appel : pas joignable")
    expect(sv.locator(".parcours li.fait")).to_have_count(1)
    page.screenshot(path=str(CAPTURES / ("04-fiche-" + suffixe + ".png")))
    sv.get_by_role("button", name="Retour").click()
    expect(sv).to_be_hidden()

    # Une campagne : deux appelants, une zone chacun.
    deplier(page, mobile)
    vp.get_by_role("button", name="Lancer une campagne").click()
    dlg = page.locator("#dialogue")
    expect(dlg).to_be_visible()
    dlg.get_by_label("Appelants").fill("Inès, Nathan")
    dlg.get_by_role("button", name="Lancer la campagne").click()
    expect(page.get_by_text(re.compile(r"Campagne lancée\s:\s%d prospects \(Inès \d+, Nathan \d+\)" % len(avec_tel)))).to_be_visible()
    expect(sv.locator(".anneaux")).to_be_visible()
    deplier(page, mobile)
    page.wait_for_timeout(1000)
    page.screenshot(path=str(CAPTURES / ("05-campagne-" + suffixe + ".png")))

    # Le mode appel : Inès appelle, une issue au clavier, puis un rendez-vous pris pour un nouveau commercial.
    bouton_actions(sv, "Appeler").click()
    dlg.get_by_role("button", name=re.compile(r"^Inès")).click()
    appels = page.locator("#appels")
    expect(appels).to_be_visible()
    expect(dlg).to_be_hidden()   # tant que le choix se referme, le clavier lui appartient
    expect(appels).to_contain_text(re.compile(r"Appel 1 sur \d+"))
    n_ines = int(re.search(r"Appel 1 sur (\d+)", appels.inner_text()).group(1))
    assert n_ines >= 3, n_ines
    page.screenshot(path=str(CAPTURES / ("06-appel-" + suffixe + ".png")))
    page.keyboard.press("1")
    expect(appels).to_contain_text("Appel 2 sur %d" % n_ines)
    nom_rdv = appels.locator("h2").inner_text()
    appels.locator('button[data-issue="rdv"]').click()
    expect(dlg).to_be_visible()
    dlg.get_by_label("Prénom du nouveau commercial").fill("Camille")
    dlg.get_by_label("Heure").fill("10:00")
    dlg.get_by_role("button", name="Enregistrer le rendez-vous").click()
    expect(page.get_by_text(re.compile(r"Rendez-vous le .+ à 10 h avec Camille\."))).to_be_visible()
    expect(appels).to_contain_text("Appel 3 sur %d" % n_ines)
    appels.get_by_role("button", name="Quitter").click()
    expect(appels).to_be_hidden()
    deplier(page, mobile)
    expect(sv.locator(".kpi")).to_contain_text("2 sur %d" % len(avec_tel))
    wb, nom = telecharger(page, lambda: bouton_actions(sv, "Exporter").click())
    assert re.match(r"^Gonyali campagne .+ \d{4}-\d{2}-\d{2}\.xlsx$", nom), nom
    assert wb.sheetnames == ["Inès", "Nathan", "Synthèse", "À propos"], wb.sheetnames
    synthese = {r[0]: r for r in wb["Synthèse"].iter_rows(min_row=2, values_only=True)}
    assert synthese["Inès"][2] == 2 and synthese["Inès"][4] == 1, synthese
    assert sum(len(list(wb[n].iter_rows(min_row=2))) for n in ["Inès", "Nathan"]) == len(avec_tel)
    apropos = {r[0]: r[1] for r in wb["À propos"].iter_rows(values_only=True)}
    assert "Pensé et conçu par Serhat ERKUL" in apropos["Outil"], apropos

    # L'agenda : le commercial créé au téléphone reçoit son agence et son domicile, sa journée se calcule.
    page.locator("#o-agenda").click()
    deplier(page, mobile)
    va = page.locator("#v-agenda")
    expect(va).to_contain_text("Sans agence ni domicile pour Camille")
    va.get_by_role("button", name="Le régler").click()
    dlg.get_by_label("Adresse de l'agence de Camille").fill("1 rue du Port Cherbourg")
    dlg.locator("button.ligne", has_text="1 rue du Port Cherbourg").click()
    dlg.get_by_label("Adresse du domicile de Camille").fill("12 rue de la Paix Cherbourg")
    dlg.locator("button.ligne", has_text="12 rue de la Paix Cherbourg").click()
    expect(dlg.get_by_role("group", name="Départ habituel de Camille").get_by_role("button", name="Agence")).to_have_attribute("aria-pressed", "true")
    dlg.get_by_role("button", name="Enregistrer").click()
    expect(page.get_by_text("Équipe enregistrée.")).to_be_visible()
    deplier(page, mobile)
    frise = va.locator(".frise")
    expect(frise).to_contain_text(re.compile(r"Départ de l.agence"))
    expect(frise).to_contain_text(re.compile(r"Retour à l.agence"))
    expect(va.locator(".frise li.rdv")).to_have_count(1)
    expect(va.locator(".entete-vue .indic")).not_to_contain_text("estimé", timeout=10000)
    # Un jour où il part de chez lui : départ du domicile, puis retour à l'agence.
    va.get_by_role("group", name="Départ de la journée").get_by_role("button", name="Domicile").click()
    deplier(page, mobile)
    expect(frise).to_contain_text("Départ du domicile")
    expect(frise).to_contain_text("Retour au domicile")
    va.get_by_role("group", name="Retour de la journée").get_by_role("button", name="Agence").click()
    deplier(page, mobile)
    expect(frise).to_contain_text("Départ du domicile")
    expect(frise).to_contain_text(re.compile(r"Retour à l.agence"))
    expect(va.get_by_role("group", name="Retour de la journée").get_by_role("button", name="Agence")).to_have_attribute("aria-pressed", "true")
    expect(va.locator(".entete-vue .indic")).to_contain_text("de route", timeout=10000)
    expect(va.locator(".entete-vue .indic")).not_to_contain_text("estimé", timeout=10000)
    page.wait_for_timeout(1500)
    page.screenshot(path=str(CAPTURES / ("07-agenda-" + suffixe + ".png")))
    wb, nom = telecharger(page, lambda: va.get_by_role("button", name="Exporter la journée").click())
    assert re.match(r"^Gonyali journee Camille \d{4}-\d{2}-\d{2}\.xlsx$", nom), nom
    lignes = list(wb["Journée"].iter_rows(min_row=2, values_only=True))
    assert [l[0] for l in lignes] == ["D", "1", "A"] and lignes[1][1] == "10 h" and lignes[1][2] == "Rendez-vous", lignes
    assert lignes[0][2] == "Départ (domicile)" and lignes[0][3] == "12 rue de la Paix Cherbourg", lignes[0]
    assert lignes[2][2] == "Retour (agence)" and lignes[2][3] == "1 rue du Port Cherbourg", lignes[2]
    lien = va.get_by_role("link", name=re.compile("Google Maps"))
    expect(lien.first).to_have_attribute("href", re.compile(r"^https://www\.google\.com/maps/dir/\?api=1&travelmode=driving&origin="))

    # Un rendez-vous saisi à la main : la recherche d'une entreprise, puis le créneau conseillé.
    va.get_by_role("button", name="Ajouter un rendez-vous").click()
    dlg.get_by_label("Avec qui").fill("ESSAI 07")
    dlg.locator("button.ligne", has_text="SOCIETE ESSAI 07").first.click()
    creneaux = dlg.locator(".creneaux button")
    expect(creneaux.first).to_be_visible()
    assert 1 <= creneaux.count() <= 3, creneaux.count()
    page.screenshot(path=str(CAPTURES / ("08-creneaux-" + suffixe + ".png")))
    creneaux.first.click()
    expect(creneaux.first).to_have_attribute("aria-pressed", "true")
    dlg.get_by_role("button", name="Enregistrer le rendez-vous").click()
    expect(page.get_by_text(re.compile(r"Rendez-vous le .+ avec Camille\.")).last).to_be_visible()

    # Un agenda importé : cinq rendez-vous de Hugo, deux reliés à des prospects, trois placés par leur adresse.
    page.locator("#f-import").set_input_files(str(FICHIER_AGENDA))
    expect(page.get_by_text(re.compile(r"5 rendez-vous ajoutés dans l.agenda"))).to_be_visible(timeout=15000)
    expect(page.get_by_text(re.compile(r"3 rendez-vous placés sur la carte"))).to_be_visible(timeout=15000)
    deplier(page, mobile)
    va.get_by_role("button", name=re.compile(r"^Hugo")).click()
    deplier(page, mobile)
    expect(va.locator(".frise li.rdv")).to_have_count(3)
    # Les registres écrivent en capitales, l'écran comme on l'écrirait : le nom, et l'adresse.
    expect(va.locator(".frise")).to_contain_text("Societe Essai 04")
    expect(va.locator(".frise")).to_contain_text("5 rue des Essais")
    expect(va.locator(".frise")).to_contain_text("Cabinet Exemple Port")
    expect(va.locator(".frise")).not_to_contain_text("Pas encore placé")
    page.wait_for_timeout(1200)
    page.screenshot(path=str(CAPTURES / ("09-agenda-importe-" + suffixe + ".png")))

    # Les secteurs : trois zones de la sélection, nommées d'après l'équipe, attribuées, un onglet chacune.
    page.locator("#o-prospects").click()
    deplier(page, mobile)
    vp.get_by_role("button", name="Secteurs").click()
    deplier(page, mobile)
    sv.get_by_role("button", name="Découper en 3 secteurs").click()
    expect(sv.locator(".groupe-secteur")).to_have_count(3)
    textes = sv.locator(".groupe-secteur .sous").all_inner_texts()
    total = sum(int(re.match(r"(\d+) prospect", t).group(1)) for t in textes if re.match(r"\d+ prospect", t))
    assert total == len(avec_tel), (total, textes)
    page.wait_for_timeout(900)
    page.screenshot(path=str(CAPTURES / ("10-secteurs-" + suffixe + ".png")))
    sv.get_by_role("button", name="Attribuer ces secteurs").click()
    wb, nom = telecharger(page, lambda: sv.get_by_role("button", name="Un onglet par secteur").click())
    assert wb.sheetnames == ["Camille", "Hugo", "Secteur 3", "Synthèse", "À propos"], wb.sheetnames
    assert sum(len(list(wb[n].iter_rows(min_row=2))) for n in wb.sheetnames[:3]) == len(avec_tel)
    sv.get_by_role("button", name="Retour").click()
    expect(sv).to_be_hidden()

    # L'export de la sélection : statuts, note, secteurs.
    deplier(page, mobile)
    wb, nom = telecharger(page, lambda: bouton_actions(vp, "Exporter").click())
    entete = [c.value for c in wb["Prospects"][1]]
    lignes = list(wb["Prospects"].iter_rows(min_row=2, values_only=True))
    assert len(lignes) == len(avec_tel), len(lignes)
    statut, ent, ens = entete.index("Statut"), entete.index("Entreprise"), entete.index("Enseigne")
    dans_selection = {q["nom"] for q in avec_tel}
    attendus = {"SOCIETE ESSAI 07", "SOCIETE ESSAI 04", "SOCIETE ESSAI 10"} & dans_selection
    rdv = [l for l in lignes if l[statut] == "RDV pris"]
    assert any(nom_rdv.lower() in ((l[ent] or "").lower(), (l[ens] or "").lower()) for l in rdv), (nom_rdv, rdv)   # à l'écran, les noms ne sont plus en capitales
    assert attendus <= {l[ent] for l in rdv}, (attendus, [l[ent] for l in rdv])
    note = [l for l in lignes if l[entete.index("Note")] == "Rappeler le gérant après 14 h"]
    assert len(note) == 1 and note[0][statut] == "Pas joignable", note
    assert all(l[entete.index("Secteur")] for l in lignes), "secteur manquant"
    export_prospects = CAPTURES / ("export-" + suffixe + ".xlsx")
    wb.save(export_prospects)

    # L'export de l'agenda : les sept rendez-vous à venir, dans un fichier qui se réimporte (l'heure en fraction de jour comprise).
    page.locator("#o-agenda").click()
    deplier(page, mobile)
    wb, nom = telecharger(page, lambda: va.get_by_role("button", name=re.compile(r"Exporter l.agenda")).click())
    lignes = list(wb["Agenda"].iter_rows(min_row=2, values_only=True))
    assert len(lignes) == 7, lignes
    assert sorted(l[3] for l in lignes) == ["Camille", "Camille", "Hugo", "Hugo", "Hugo", "Hugo", "Hugo"], lignes
    assert [l[1] for l in lignes if l[6] == "Garage Exemple Route"] == ["15:30"], lignes
    export_agenda = CAPTURES / ("agenda-" + suffixe + ".xlsx")
    wb.save(export_agenda)

    # La recherche rapide.
    page.keyboard.press("Control+k")
    expect(page.locator("#palette")).to_be_visible()
    page.keyboard.type("ESSAI 07")
    page.keyboard.press("Enter")
    expect(sv.locator("h2")).to_contain_text("ESSAI 07", ignore_case=True)
    sv.get_by_role("button", name="Retour").click()

    # Rechargée, la page retrouve tout : la campagne, l'agenda.
    page.reload()
    expect(page.locator("#app")).to_be_visible(timeout=10000)
    expect(page.locator("#accueil")).to_be_hidden()
    page.locator("#o-phoning").click()
    deplier(page, mobile)
    expect(page.locator("#v-phoning .campagne")).to_have_count(1)
    expect(page.locator("#v-phoning .campagne")).to_contain_text("2 appelés sur %d" % len(avec_tel))

    # Un autre appareil, un espace neuf : les deux exports réimportés ramènent les statuts et les rendez-vous.
    page.context.unroute_all()
    page.context.route("**/*", router)
    eq.brancher(page.context, eq.FauxSupabase())
    page.evaluate("""() => new Promise((ok) => { const r = indexedDB.open("gonyali", 1); r.onsuccess = () => {
      const tx = r.result.transaction("kv", "readwrite"); tx.objectStore("kv").clear(); tx.oncomplete = () => ok(1); }; })""")
    page.goto("about:blank")
    eq.creer_espace(page, url)
    page.locator("#f-import").set_input_files([str(export_prospects), str(export_agenda)])
    expect(page.locator("#compteur")).to_contain_text("%d prospect" % len(avec_tel), timeout=15000)
    expect(page.get_by_text(re.compile(r"7 rendez-vous ajoutés dans l.agenda"))).to_be_visible(timeout=15000)
    page.locator("#o-prospects").click()
    deplier(page, mobile)
    expect(vp.locator(".rang .pastille", has_text="Pas joignable").first).to_be_visible()
    assert vp.locator(".rang .pastille", has_text="RDV pris").count() >= len(attendus) + 1
    page.locator("#o-agenda").click()
    deplier(page, mobile)
    expect(va.get_by_role("button", name=re.compile(r"^Hugo"))).to_be_visible()
    assert not erreurs, erreurs
    return erreurs


def main():
    s = serveur()
    url = "http://127.0.0.1:%d/index.html" % s.server_address[1]
    with sync_playwright() as p:
        nav = p.chromium.launch()
        appareils = [("bureau", {"viewport": {"width": 1440, "height": 900}}, False), ("mobile", dict(p.devices["iPhone 13"]), True)]
        if os.environ.get("APPAREIL"):
            appareils = [a for a in appareils if a[0] == os.environ["APPAREIL"]]
        for suffixe, options, mobile in appareils:
            options = dict(options)
            options.pop("default_browser_type", None)
            ctx = nav.new_context(locale="fr-FR", timezone_id="Europe/Paris", accept_downloads=True, service_workers="block", **options)
            ctx.route("**/*", router)
            import equipe as eq
            eq.brancher(ctx, eq.FauxSupabase())
            page = ctx.new_page()
            parcours(page, url, suffixe, mobile)
            ctx.close()
        nav.close()
    assert not EXTERNES, EXTERNES
    print("Gonyali : parcours OK sur " + " et ".join({"bureau": "ordinateur", "mobile": "téléphone"}[a[0]] for a in appareils) + ".")


if __name__ == "__main__":
    main()
