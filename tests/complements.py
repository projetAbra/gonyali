"""Essais complémentaires de Gonyali by Serhat : l'application installable (manifeste, service worker, icônes),
la sauvegarde puis sa restauration par l'import, et la reprise d'une extraction déposée sur le même appareil.
Lancer depuis la racine du dépôt : python3 tests/complements.py
"""
import json
import pathlib
import re
import sys

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import parcours as base  # noqa: E402


def main():
    s = base.serveur()
    racine = "http://127.0.0.1:%d/" % s.server_address[1]
    url = racine + "index.html"
    erreurs = []
    with sync_playwright() as p:
        nav = p.chromium.launch()

        # 1. L'application installable : le service worker s'enregistre et garde une copie de la page.
        ctx = nav.new_context(locale="fr-FR", timezone_id="Europe/Paris", viewport={"width": 1280, "height": 800}, accept_downloads=True)
        ctx.route("**/*", base.router)
        page = ctx.new_page()
        page.on("pageerror", lambda e: erreurs.append(str(e)))
        page.goto(url)
        portee = page.evaluate("() => navigator.serviceWorker.ready.then((r) => r.scope)")
        assert portee == racine, portee
        manifeste = page.evaluate("() => fetch('manifest.webmanifest').then((r) => r.json())")
        assert manifeste["short_name"] == "Gonyali" and len(manifeste["icons"]) == 3, manifeste
        for icone in manifeste["icons"]:
            assert page.evaluate("(u) => fetch(u).then((r) => r.ok && r.headers.get('content-type').startsWith('image/png'))", icone["src"]), icone
        page.wait_for_function("() => caches.keys().then((l) => l.some((k) => k.startsWith('gonyali-')))", timeout=10000)
        print("Application installable : OK (portée %s)." % portee)

        # 2. La sauvegarde de l'exemple, l'effacement, puis la restauration par le bouton d'import.
        page.locator("#b-exemple").click()
        expect(page.locator("#app")).to_be_visible()
        page.locator("#b-menu").click()
        with page.expect_download() as d:
            page.get_by_role("menuitem", name="Sauvegarder toutes les données").click()
        chemin = pathlib.Path(d.value.path())
        sauvegarde = json.loads(chemin.read_text(encoding="utf-8"))
        n = len(sauvegarde["prospects"])
        copie = base.ESSAIS / "Gonyali sauvegarde.json"
        copie.write_text(chemin.read_text(encoding="utf-8"), encoding="utf-8")
        page.locator("#b-menu").click()
        page.get_by_role("menuitem", name="Effacer toutes les données").click()
        page.locator("#dialogue").get_by_role("button", name="Tout effacer").click()
        expect(page.get_by_role("heading", name="Chaque rendez-vous trouve sa route.")).to_be_visible(timeout=10000)
        page.locator("#f-import").set_input_files(str(copie))
        page.locator("#dialogue").get_by_role("button", name="Restaurer").click()
        caches = sum(1 for e in sauvegarde["etats"].values() if e.get("statut") in ("opposition", "client"))
        expect(page.locator("#compteur")).to_contain_text("%d prospects" % (n - caches), timeout=10000)
        page.locator("#o-phoning").click()
        expect(page.locator("#v-phoning .campagne")).to_have_count(1)
        print("Sauvegarde et restauration : OK (%d prospects)." % n)

        # 3. Une extraction déposée par un autre outil à la même adresse : proposée à l'accueil, importée d'un geste.
        page.locator("#b-menu").click()
        page.get_by_role("menuitem", name="Effacer toutes les données").click()
        page.locator("#dialogue").get_by_role("button", name="Tout effacer").click()
        expect(page.get_by_role("heading", name="Chaque rendez-vous trouve sa route.")).to_be_visible(timeout=10000)
        octets = list(base.FICHIER_CHERBOURG.read_bytes())
        page.evaluate("""(octets) => new Promise((ok) => {
            const r = indexedDB.open("extractions-partagees", 1);
            r.onupgradeneeded = () => r.result.createObjectStore("fichiers");
            r.onsuccess = () => { const tx = r.result.transaction("fichiers", "readwrite");
              tx.objectStore("fichiers").put({ nom: "Extraction Cherbourg-en-Cotentin 40 km 2026-12-14.xlsx", titre: "Cherbourg-en-Cotentin, 40 km", lignes: 60,
                le: new Date().toISOString(), octets: new Uint8Array(octets) }, "derniere");
              tx.oncomplete = () => { r.result.close(); ok(); }; };
        })""", octets)
        page.reload()
        bouton = page.locator("#b-reprise")
        expect(bouton).to_be_visible(timeout=10000)
        expect(bouton).to_contain_text(re.compile(r"Reprendre la dernière extraction \(60 entreprises, Cherbourg-en-Cotentin, 40 km\)"))
        bouton.click()
        expect(page.locator("#compteur")).to_contain_text("60 prospects", timeout=15000)
        page.reload()
        expect(page.locator("#app")).to_be_visible(timeout=10000)
        expect(page.locator("#b-reprise")).to_be_hidden()
        page.locator("#b-menu").click()
        expect(page.get_by_role("menuitem", name="Reprendre la dernière extraction")).to_have_count(0)
        print("Reprise de la dernière extraction : OK.")
        ctx.close()
        nav.close()
    assert not erreurs, erreurs
    assert not base.EXTERNES, base.EXTERNES
    print("Gonyali : compléments OK.")


if __name__ == "__main__":
    main()
