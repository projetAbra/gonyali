"""Gonyali : le périmètre de chaque agence et la sélection qui le suit.

La direction BU donne un périmètre à ses agences (un temps de route autour de Caen, le département de la Manche) :
elle voit toute la BU, par agence, et ce qu'aucun périmètre ne couvre ; un IC et une manager de l'agence de Caen ne
voient que les prospects de leur agence. Un périmètre posé directement dans la base reçoit son contour du premier
appareil qui gère l'équipe. L'espace se renomme, et un périmètre se retire.
Le serveur est simulé (tests/equipe.py), avec les mêmes règles que serveur/schema.sql."""
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import parcours as base  # noqa: E402
import equipe as eq  # noqa: E402
import organisation as org  # noqa: E402
from playwright.sync_api import sync_playwright, expect  # noqa: E402


def texte(t):
    """Un texte de l'interface : espaces insécables et apostrophes typographiques comprises."""
    return re.compile(re.escape(t).replace("\\ ", "\\s+").replace("'", "."))


def attendre(page, fn, message, essais=60):
    for _ in range(essais):
        if fn():
            return
        page.wait_for_timeout(250)
    raise AssertionError(message)


def compteur(page, n):
    page.wait_for_function("(n) => { const r = document.querySelector('#v-prospects .grand-chiffre [aria-label]'); return r && r.getAttribute('aria-label') === String(n); }", arg=n, timeout=15000)


def ouvrir_organisation(page):
    if page.locator("#sous-vue").is_visible():
        page.locator("#sous-vue").get_by_role("button", name="Retour").click()
    page.locator("#b-menu").click()
    page.get_by_role("menuitem", name=re.compile(r"Organisation")).click()
    sv = page.locator("#sous-vue")
    expect(sv.get_by_role("heading", name="Organisation")).to_be_visible()
    return sv


def carte_equipe(sv, nom):
    return sv.locator(".carte-equipe", has=sv.page.get_by_role("heading", name=nom, exact=True))


def main():
    s = base.serveur()
    url = "http://127.0.0.1:%d/index.html" % s.server_address[1]
    faux = eq.FauxSupabase()
    erreurs = []
    with sync_playwright() as p:
        eq.nav_devices.update(p.devices)
        nav = p.chromium.launch()
        ca, cb, cc = eq.contexte(nav, faux, False), eq.contexte(nav, faux, True), eq.contexte(nav, faux, False)
        a, b, c = ca.new_page(), cb.new_page(), cc.new_page()
        for page, nom in ((a, "Serhat"), (b, "Kevin"), (c, "Sofia")):
            eq.surveiller(page, erreurs, nom)

        # 1. Serhat crée l'espace avec les prospects de Cherbourg et de Caen.
        a.goto(url)
        a.locator("#f-import").set_input_files([str(base.FICHIER_CHERBOURG), str(base.FICHIER_CAEN)])
        expect(a.locator("#compteur")).to_contain_text("68 prospects", timeout=15000)
        a.wait_for_function("() => { const i = document.querySelector('#v-prospects .indic'); return i && !/pas encore sur la carte/.test(i.textContent); }", timeout=30000)
        a.locator("#b-equipe").click()
        dlg = a.locator("#dialogue")
        dlg.get_by_role("group", name="Comment entrer dans l'espace").get_by_role("button", name=re.compile(r"Créer l.espace")).click()
        dlg.get_by_label(re.compile(r"Nom de l.espace")).fill("CAEN")
        dlg.get_by_label("Votre prénom").fill("Serhat")
        dlg.get_by_label("E-mail").fill("serhat@exemple.fr")
        dlg.get_by_label("Mot de passe").fill("motdepasse-1")
        dlg.locator(".actions .btn-plein").click()
        dlg.get_by_role("button", name=re.compile(r"Les ajouter à l.espace")).click()
        eq.envoye(a)
        esp = next(iter(faux.espaces))
        uid_s = faux.users["serhat@exemple.fr"]["id"]
        attendre(a, lambda: sum(1 for k in faux.objets if k[1] == "prospect") == 68, "prospects non partagés")
        print("Espace créé avec 68 prospects.")

        # 2. Une région et deux agences.
        sva = ouvrir_organisation(a)
        sva.get_by_role("button", name="Ajouter une région").click()
        org.nouveau_nom(a, "Normandie")
        expect(sva.locator(".region-org", has_text="Normandie").first).to_be_visible(timeout=10000)
        for agence in ("Agence Caen", "Agence Cherbourg"):
            sva.locator(".region-org", has=a.get_by_role("heading", name="Normandie")).get_by_role("button", name="Ajouter une équipe").click()
            org.nouveau_nom(a, agence)
            expect(carte_equipe(sva, agence)).to_be_visible(timeout=10000)
        equ = {q["nom"]: i for i, q in faux.espaces[esp]["equipes"].items()}
        expect(carte_equipe(sva, "Agence Caen")).to_contain_text(re.compile(r"Pas de périmètre"))
        print("Région Normandie, agences de Caen et de Cherbourg.")

        # 3. Le périmètre de Caen : une heure de route autour de Caen.
        carte_equipe(sva, "Agence Caen").get_by_role("button", name="Définir le périmètre").click()
        expect(dlg.get_by_role("group", name="Type de périmètre").get_by_role("button", name="Temps de route")).to_have_attribute("aria-pressed", "true")
        dlg.get_by_label("Autour de").fill("Caen")
        dlg.locator(".groupe-liste").get_by_role("button", name="Caen").click()
        expect(dlg.get_by_label("Durée de route")).to_have_value("60")
        dlg.get_by_role("button", name="Enregistrer").click()
        expect(a.get_by_text(texte("Périmètre de « Agence Caen » : 1 h de route autour de Caen."))).to_be_visible(timeout=10000)
        expect(carte_equipe(sva, "Agence Caen")).to_contain_text(texte("Périmètre : 1 h de route autour de Caen."))
        eq.envoye(a)
        cle_caen = (esp, "territoire", "eq:" + equ["Agence Caen"])
        attendre(a, lambda: cle_caen in faux.objets, "périmètre de Caen non partagé")
        t = faux.objets[cle_caen]["donnees"]
        assert t["equipe"] == equ["Agence Caen"] and t["zone"]["type"] == "temps" and t["zone"]["minutes"] == 60 and t["zone"]["lieu"] == "Caen", t
        assert t["geometrie"]["type"] == "Polygon" and t["geoPour"].startswith("temps|49.18290,-0.37070|60"), t
        print("Agence Caen : 1 h de route autour de Caen, contour partagé.")

        # 4. Toute la BU : Caen et ce qu'aucun périmètre ne couvre.
        sva.get_by_role("button", name="Retour").click()
        vpa = a.locator("#v-prospects")
        compteur(a, 68)
        bloc = vpa.locator(".perimetre-bloc")
        expect(bloc).to_contain_text(texte("Toute la BU : chaque équipe a sa sélection, dans son périmètre."))
        groupe = bloc.get_by_role("group", name="La sélection par équipe")
        expect(groupe.get_by_role("button", name=re.compile(r"^Agence Caen\s*8$"))).to_be_visible()
        groupe.get_by_role("button", name=re.compile(r"^Hors périmètre\s*60$")).click()
        compteur(a, 60)
        expect(bloc).to_contain_text(texte("Les prospects qu'aucun périmètre d'équipe ne couvre."))
        bloc.get_by_role("button", name="Revenir aux périmètres").click()
        compteur(a, 68)
        print("Toute la BU : 8 dans le périmètre de Caen, 60 hors périmètre.")

        # 5. Le périmètre de Cherbourg : le département de la Manche.
        sva = ouvrir_organisation(a)
        carte_equipe(sva, "Agence Cherbourg").get_by_role("button", name="Définir le périmètre").click()
        dlg.get_by_role("group", name="Type de périmètre").get_by_role("button", name="Départements").click()
        dlg.get_by_role("group", name="Départements des prospects").get_by_role("button", name=re.compile(r"Manche \(50\)")).click()
        expect(dlg).to_contain_text(texte("Retenus : Manche (50)."))
        dlg.get_by_role("button", name="Enregistrer").click()
        expect(carte_equipe(sva, "Agence Cherbourg")).to_contain_text(texte("Périmètre : Manche (50)."), timeout=10000)
        eq.envoye(a)
        cle_cbg = (esp, "territoire", "eq:" + equ["Agence Cherbourg"])
        attendre(a, lambda: cle_cbg in faux.objets, "périmètre de Cherbourg non partagé")
        assert faux.objets[cle_cbg]["donnees"]["zone"] == {"type": "departements", "departements": ["50"]}, faux.objets[cle_cbg]
        sva.get_by_role("button", name="Retour").click()
        expect(groupe.get_by_role("button", name=re.compile(r"^Agence Cherbourg\s*60$"))).to_be_visible(timeout=10000)
        expect(groupe.get_by_role("button", name=re.compile(r"^Hors périmètre"))).to_have_count(0)
        # Le choix d'une agence : sa sélection, son contour.
        groupe.get_by_role("button", name=re.compile(r"^Agence Caen")).click()
        compteur(a, 8)
        expect(vpa.get_by_label("Périmètre")).to_have_value("e:" + equ["Agence Caen"])
        expect(bloc).to_contain_text(texte("« Agence Caen » : 1 h de route autour de Caen."))
        expect(bloc.get_by_role("button", name="Modifier le périmètre")).to_be_visible()
        expect(a.locator(".leaflet-perimetres-pane path")).to_have_count(1)
        vpa.get_by_label("Périmètre").select_option("bu")
        compteur(a, 68)
        print("Agence Cherbourg : la Manche ; chaque agence a sa sélection.")

        # 6. Kevin, IC de l'agence de Caen, et Sofia, sa manager : la sélection de leur agence.
        uid_k, mail_k = org.membre_simule(faux, esp, "Kevin", "ic_terrain", equipe=equ["Agence Caen"])
        uid_o, mail_o = org.membre_simule(faux, esp, "Sofia", "manager_commercial", equipe=equ["Agence Caen"])
        faux.signaler_membre(esp, uid_k, uid_k)
        org.se_connecter(b, url, mail_k, "motdepasse-kevin")
        compteur(b, 8)
        blocb = b.locator("#v-prospects .perimetre-bloc")
        expect(blocb).to_contain_text(texte("Votre équipe, « Agence Caen » : 1 h de route autour de Caen."))
        expect(b.locator("#v-prospects").get_by_label("Périmètre")).to_have_count(0)
        expect(blocb.get_by_role("button", name="Modifier le périmètre")).to_have_count(0)
        # 6 bis. Un appareil resté sur une version qui ne lisait pas les périmètres : à la mise à jour, il reprend l'espace
        # depuis le début une fois, et retrouve le périmètre que son ancienne version avait laissé passer.
        b.wait_for_timeout(1500)
        b.evaluate("""() => new Promise((ok, ko) => {
          const r = indexedDB.open("gonyali", 1);
          r.onsuccess = () => {
            const tx = r.result.transaction("kv", "readwrite"), s = tx.objectStore("kv"), q = s.get("partage");
            q.onsuccess = () => { const g = q.result; g.typesConnus = ""; s.put(g, "partage"); s.delete("territoires"); };
            tx.oncomplete = () => ok(true); tx.onerror = () => ko(tx.error);
          };
          r.onerror = () => ko(r.error);
        })""")
        b.reload()
        expect(b.locator("#app")).to_be_visible(timeout=15000)
        compteur(b, 8)
        expect(b.locator("#v-prospects .perimetre-bloc")).to_contain_text(texte("Votre équipe, « Agence Caen » : 1 h de route autour de Caen."))
        print("Ancienne version : l'espace est repris une fois, le périmètre retrouvé.")
        org.se_connecter(c, url, mail_o, "motdepasse-sofia")
        compteur(c, 8)
        expect(c.locator("#v-prospects .perimetre-bloc").get_by_role("button", name="Modifier le périmètre")).to_be_visible()
        svc = ouvrir_organisation(c)
        expect(carte_equipe(svc, "Agence Caen").get_by_role("button", name="Modifier")).to_be_visible()
        expect(carte_equipe(svc, "Agence Cherbourg").get_by_role("button", name=re.compile(r"Modifier|Définir le périmètre"))).to_have_count(0)
        expect(carte_equipe(svc, "Agence Cherbourg").get_by_role("button", name="Voir sur la carte")).to_be_visible()
        assert not faux.refus_encadrement, faux.refus_encadrement
        print("IC et manager de Caen : les 8 prospects de leur agence ; la manager règle son périmètre, pas celui de Cherbourg.")

        # 7. Un périmètre posé directement dans la base, sans contour : l'appareil de la direction le calcule et le partage.
        sva = ouvrir_organisation(a)
        sva.locator(".region-org", has=a.get_by_role("heading", name="Normandie")).get_by_role("button", name="Ajouter une équipe").click()
        org.nouveau_nom(a, "Agence Saint-Lô")
        expect(carte_equipe(sva, "Agence Saint-Lô")).to_be_visible(timeout=10000)
        id_sl = next(i for i, q in faux.espaces[esp]["equipes"].items() if q["nom"] == "Agence Saint-Lô")
        faux.poser(esp, "territoire", "eq:" + id_sl, {"equipe": id_sl, "zone": {"type": "temps", "centre": [49.1167, -1.0833], "minutes": 30, "lieu": "Saint-Lô"},
                                                      "maj": eq.maintenant_iso()}, uid_s)
        expect(carte_equipe(sva, "Agence Saint-Lô")).to_contain_text(texte("Périmètre : 30 min de route autour de Saint-Lô."), timeout=15000)
        cle_sl = (esp, "territoire", "eq:" + id_sl)
        attendre(a, lambda: (faux.objets[cle_sl]["donnees"].get("geometrie") or {}).get("type") == "Polygon", "contour non partagé")
        assert faux.objets[cle_sl]["donnees"]["geoPour"] == "temps|49.11670,-1.08330|30|", faux.objets[cle_sl]["donnees"]
        sva.get_by_role("button", name="Retour").click()
        expect(a.locator(".leaflet-perimetres-pane path")).to_have_count(2)
        expect(a.locator(".etiquette-perimetre")).to_have_count(2)
        print("Périmètre posé dans la base : contour calculé et partagé par la direction.")

        # 8. L'espace créé pour Caen devient celui de la BU.
        a.locator("#b-equipe").click()
        dlg.get_by_label("Nom de l'espace").fill("BU France")
        dlg.get_by_role("button", name="Renommer").click()
        expect(a.get_by_text(re.compile(r"L.espace s.appelle maintenant «\sBU France\s»"))).to_be_visible(timeout=10000)
        assert faux.espaces[esp]["nom"] == "BU France", faux.espaces[esp]
        dlg.get_by_role("button", name="Fermer").click()
        print("Espace renommé : BU France.")

        # 9. Un périmètre se retire : ses prospects repassent hors périmètre.
        sva = ouvrir_organisation(a)
        carte_equipe(sva, "Agence Cherbourg").get_by_role("button", name="Modifier").click()
        dlg.get_by_role("button", name="Retirer").click()
        expect(carte_equipe(sva, "Agence Cherbourg")).to_contain_text("Pas de périmètre", timeout=10000)
        eq.envoye(a)
        attendre(a, lambda: faux.objets[cle_cbg]["donnees"].get("_supprime") is True, "retrait non partagé")
        sva.get_by_role("button", name="Retour").click()
        expect(groupe.get_by_role("button", name=re.compile(r"^Hors périmètre\s*60$"))).to_be_visible(timeout=10000)
        assert not faux.refus_encadrement, faux.refus_encadrement
        print("Périmètre retiré : les prospects de Cherbourg repassent hors périmètre.")

        for ctx in (ca, cb, cc):
            ctx.close()
        nav.close()
    utiles = [e for e in erreurs if "Failed to load resource" not in e]
    assert not utiles, utiles
    assert not base.EXTERNES, base.EXTERNES
    print("Gonyali : périmètres des agences OK (direction BU, IC, manager, contour posé dans la base, espace renommé).")


if __name__ == "__main__":
    main()
