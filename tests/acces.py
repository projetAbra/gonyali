"""Gonyali réservé aux membres : sans compte, la présentation seule ; avec une session coupée, l'outil se ferme et se retrouve.

Lancer depuis la racine du dépôt : python3 tests/acces.py
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import parcours as base  # noqa: E402
import equipe as eq  # noqa: E402
from playwright.sync_api import sync_playwright, expect  # noqa: E402


def main():
    s = base.serveur()
    url = "http://127.0.0.1:%d/index.html" % s.server_address[1]
    faux = eq.FauxSupabase()
    erreurs, demandes = [], []
    with sync_playwright() as p:
        eq.nav_devices.update(p.devices)
        nav = p.chromium.launch()

        # 1. Un visiteur, sur ordinateur et sur téléphone : la présentation, aucune donnée demandée, aucune porte dérobée.
        for mobile in (False, True):
            ctx = eq.contexte(nav, faux, mobile)
            v = ctx.new_page()
            eq.surveiller(v, erreurs, "Visiteur")
            v.on("request", lambda r: demandes.append(r.url) if "127.0.0.1" not in r.url and not r.url.startswith(("data:", "blob:")) else None)
            v.goto(url)
            expect(v.get_by_role("button", name="Se connecter")).to_be_visible()
            expect(v.get_by_role("button", name="J’ai une invitation")).to_be_visible()
            expect(v.locator(".accueil-bas > div")).to_have_count(6)
            expect(v.locator("#app")).to_be_hidden()
            v.wait_for_timeout(4000)
            v.screenshot(path=str(base.CAPTURES / ("presentation-%s.png" % ("mobile" if mobile else "bureau"))), full_page=True)
            v.get_by_role("button", name="Se connecter").click()
            dlg = v.locator("#dialogue")
            expect(dlg.get_by_role("button", name="Créer l'espace")).to_have_count(0)
            dlg.get_by_label("E-mail").fill("inconnu@exemple.fr")
            dlg.get_by_label("Mot de passe").fill("motdepasse-x")
            assert not demandes, demandes
            dlg.locator(".actions .btn-plein").click()
            expect(dlg.locator("[role=alert]")).to_be_visible()
            expect(v.locator("#app")).to_be_hidden()
            demandes.clear()
            ctx.close()
        print("Visiteur : la présentation seule, aucune donnée demandée.")

        # 2. Un second espace est refusé ; sans espace, pas d'outil.
        ctx = eq.contexte(nav, faux, False)
        a = ctx.new_page()
        eq.surveiller(a, erreurs, "Serhat")
        eq.creer_espace(a, url, "BU essai")
        a.locator("#f-import").set_input_files([str(base.FICHIER_CHERBOURG)])
        expect(a.locator("#compteur")).to_contain_text("60 prospects", timeout=15000)
        a.wait_for_timeout(1500)
        eq.envoye(a)
        ctx2 = eq.contexte(nav, faux, False)
        x = ctx2.new_page()
        x.goto(url + "#creer-espace")
        dlg = x.locator("#dialogue")
        for nom, val in (("Nom de l", "Pirate"), ("Votre prénom", "X"), ("E-mail", "x@exemple.fr"), ("Mot de passe", "motdepasse-x")):
            dlg.get_by_label(nom).fill(val)
        dlg.locator(".actions .btn-plein").click()
        expect(dlg.locator("[role=alert]")).to_contain_text("fermée")
        expect(x.locator("#app")).to_be_hidden()
        ctx2.close()
        print("Second espace : refusé.")

        # 3. La session est coupée : l'outil se ferme, la connexion s'ouvre ; reconnecté, tout est là.
        faux.rafraich.clear()
        faux.refus_jeton.update(faux.jetons)
        a.reload()
        expect(a.locator("#accueil")).to_be_visible(timeout=15000)
        expect(a.locator("#app")).to_be_hidden()
        dlg = a.locator("#dialogue")
        expect(dlg.get_by_label("Mot de passe")).to_be_visible()
        dlg.get_by_label("E-mail").fill("serhat@exemple.fr")
        dlg.get_by_label("Mot de passe").fill("motdepasse-1")
        dlg.locator(".actions .btn-plein").click()
        expect(a.locator("#app")).to_be_visible(timeout=15000)
        expect(a.locator("#accueil")).to_be_hidden()
        expect(a.locator("#compteur")).to_contain_text("60 prospects")
        print("Session coupée : l'outil se ferme, la reconnexion le rend intact.")
        ctx.close()
        nav.close()
    utiles = [e for e in erreurs if "Failed to load resource" not in e]
    assert not utiles, utiles
    assert not base.EXTERNES, base.EXTERNES
    print("Gonyali : accès réservé aux membres OK.")


if __name__ == "__main__":
    main()
