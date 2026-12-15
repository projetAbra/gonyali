"""Gonyali : la recherche en langage courant, les vues enregistrées, la vue tableau et ses actions en lot,
la liste qui se charge en défilant, et les réglages de la carte des créations (département, ancienneté)."""
import os
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import parcours as base  # noqa: E402
import creations_carte as cc  # noqa: E402
from playwright.sync_api import sync_playwright, expect  # noqa: E402


def palette(page, texte):
    page.keyboard.press("Control+k")
    pal = page.locator("#palette")
    expect(pal).to_be_visible()
    pal.locator("input").fill(texte)
    return pal


def main():
    site = pathlib.Path(cc.DOSSIER) / "e2" / "site"
    if not (site / "index.json").exists():
        site = cc.donnees()
    s = base.serveur()
    url = "http://127.0.0.1:%d/index.html" % s.server_address[1]
    erreurs = []
    with sync_playwright() as p:
        nav = p.chromium.launch()
        ctx = nav.new_context(viewport={"width": 1440, "height": 900}, locale="fr-FR", timezone_id="Europe/Paris", accept_downloads=True, service_workers="block")
        ctx.route("**/*", cc.routeur(site, False))
        page = ctx.new_page()
        page.on("pageerror", lambda e: erreurs.append(str(e)))
        page.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and erreurs.append(m.text))
        page.goto(url)
        page.locator("#f-import").set_input_files([str(base.FICHIER_CHERBOURG), str(base.FICHIER_CAEN)])
        compteur = page.locator("#compteur")
        expect(compteur).to_contain_text("68 prospects", timeout=15000)

        # 1. Une phrase devient des filtres : activité, commune, téléphone.
        pal = palette(page, "boulangeries Cherbourg avec téléphone")
        premier = pal.locator("button[role=option]").first
        expect(premier).to_contain_text(re.compile(r"Filtrer\s:\sboulangerie"))
        expect(premier).to_contain_text("Cherbourg-en-Cotentin")
        expect(premier).to_contain_text("avec téléphone")
        expect(premier).to_contain_text("20 prospects")
        page.keyboard.press("Enter")
        expect(compteur).to_contain_text(re.compile(r"^20 prospects, 20 avec téléphone"))
        vp = page.locator("#v-prospects")
        expect(vp.get_by_role("button", name="Avec téléphone")).to_have_attribute("aria-pressed", "true")
        print("Langage courant : 20 boulangeries de Cherbourg avec téléphone.")

        # 2. La vue enregistrée, puis retrouvée d'un geste.
        vp.get_by_role("button", name="Enregistrer cette vue").click()
        dlg = page.locator("#dialogue")
        dlg.get_by_label("Nom").fill("Boulangeries de Cherbourg")
        dlg.get_by_role("button", name="Enregistrer").click()
        expect(page.get_by_text(re.compile(r"Vue «\sBoulangeries de Cherbourg\s» enregistrée"))).to_be_visible()
        pal = palette(page, "Réinitialiser les filtres")
        page.keyboard.press("Enter")
        expect(compteur).to_contain_text("68 prospects")
        vp.get_by_role("button", name="Boulangeries de Cherbourg").click()
        expect(compteur).to_contain_text(re.compile(r"^20 prospects"))
        print("Vue enregistrée : retrouvée d'un geste.")

        # 3. Le tableau : tri, cases, statut en lot, export, colonnes.
        vp.get_by_role("button", name="Tableau").click()
        tab = page.locator("#tableau")
        expect(tab.get_by_role("heading", name="Prospects")).to_be_visible()
        lignes = tab.locator("tbody tr")
        expect(lignes).to_have_count(20)
        tab.get_by_role("button", name="Ville").click()
        expect(tab.locator("th[aria-sort=ascending]")).to_contain_text("Ville")
        for k in range(3):
            lignes.nth(k).get_by_role("checkbox").check()
        expect(tab.locator(".tableau-actions")).to_contain_text("3 prospects cochés")
        tab.get_by_label("Changer le statut des prospects cochés").select_option("refus")
        expect(page.get_by_text(re.compile(r"3 prospects\s:\sPas intéressé"))).to_be_visible()
        expect(tab.locator("tbody tr.cochee .pastille", has_text="Pas intéressé")).to_have_count(3, timeout=5000)
        with page.expect_download() as tele:
            tab.locator(".tableau-actions").get_by_role("button", name="Exporter").click()
        wb = base.lire_xlsx(tele.value.path())
        feuille = wb["Prospects"]
        assert feuille.max_row == 4, feuille.max_row   # l'en-tête et les trois prospects cochés
        tab.locator(".menu-colonnes summary").click()
        tab.locator(".liste-colonnes").get_by_label("Activité").uncheck()
        expect(tab.locator("thead")).not_to_contain_text("Activité")
        page.keyboard.press("Escape")
        expect(tab).to_be_hidden()
        print("Tableau : tri, actions en lot, export et colonnes.")

        # 4. La liste se charge en défilant, sans bouton.
        pal = palette(page, "Réinitialiser les filtres")
        page.keyboard.press("Enter")
        expect(compteur).to_contain_text("68 prospects")
        expect(vp.locator(".liste-prospects .rang")).to_have_count(50)
        vp.evaluate("(v) => { v.scrollTop = v.scrollHeight; }")
        expect(vp.locator(".liste-prospects .rang")).to_have_count(68, timeout=5000)
        print("Liste : la suite arrive en défilant.")

        # 5. Une phrase pour les créations récentes : département, ancienneté, salariés.
        pal = palette(page, "créations Calvados moins de 3 mois avec salariés")
        premier = pal.locator("button[role=option]").first
        expect(premier).to_contain_text(re.compile(r"Créations récentes\s:\s"))
        page.keyboard.press("Enter")
        sv = page.locator("#sous-vue")
        expect(sv.get_by_role("heading", name="Créations récentes")).to_be_visible(timeout=10000)
        expect(sv.get_by_label("Département")).to_have_value("14")
        expect(sv.get_by_role("button", name="3 mois")).to_have_attribute("aria-pressed", "true")
        expect(sv.get_by_label("Avec des salariés")).to_be_checked()
        print("Créations : département, ancienneté et salariés réglés depuis une phrase.")
        ctx.close()
        nav.close()
    assert not erreurs, erreurs
    assert not base.EXTERNES, base.EXTERNES
    print("Gonyali : prospects (langage courant, vues, tableau, défilement) OK.")


if __name__ == "__main__":
    main()
