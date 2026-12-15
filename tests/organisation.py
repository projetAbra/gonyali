"""Gonyali : l'organisation d'un espace (régions, équipes, postes) et ce que chacun gère.

La direction BU crée les régions et les équipes et voit tout ; un directeur régional gère les équipes de sa région ;
un manager gère son équipe ; un IC qui suit le lien d'invitation d'une équipe y entre en arrivant.
Le serveur est simulé (tests/equipe.py), avec les mêmes règles que serveur/schema.sql."""
import re
import sys
import uuid
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import parcours as base  # noqa: E402
import equipe as eq  # noqa: E402
from playwright.sync_api import sync_playwright, expect  # noqa: E402


def membre_simule(faux, esp, nom, poste, equipe=None, regions=None, mdp=None):
    email = nom.lower().replace("é", "e").replace("è", "e") + "@exemple.fr"
    uid = str(uuid.uuid4())
    faux.users[email] = {"id": uid, "mdp": mdp or "motdepasse-" + nom.lower()}
    faux.membres[(esp, uid)] = {"nom": nom, "email": email, "role": "membre", "poste": poste, "poste_demande": None, "equipe": equipe, "regions": regions or [],
                                "vu_le": eq.maintenant_iso()}
    return uid, email


def se_connecter(page, url, email, mdp):
    page.goto(url)
    page.locator("#b-equipe-accueil").click()
    dlg = page.locator("#dialogue")
    dlg.get_by_role("group", name="Comment entrer dans l'espace").get_by_role("button", name="Se connecter").click()
    dlg.get_by_label("E-mail").fill(email)
    dlg.get_by_label("Mot de passe").fill(mdp)
    dlg.locator(".actions .btn-plein").click()
    expect(page.locator("#app")).to_be_visible(timeout=15000)
    page.wait_for_function("() => document.querySelector('#b-equipe').dataset.etat === 'ok'", timeout=15000)


def nouveau_nom(page, nom):
    dlg = page.locator("#dialogue")
    dlg.get_by_role("textbox").fill(nom)
    dlg.get_by_role("button", name="Enregistrer").click()


def main():
    s = base.serveur()
    url = "http://127.0.0.1:%d/index.html" % s.server_address[1]
    faux = eq.FauxSupabase()
    erreurs = []
    with sync_playwright() as p:
        eq.nav_devices.update(p.devices)
        nav = p.chromium.launch()
        ca, cb, cc, cd = (eq.contexte(nav, faux, False) for _ in range(4))
        a, b, c, d = ca.new_page(), cb.new_page(), cc.new_page(), cd.new_page()
        for page, nom in ((a, "Serhat"), (b, "Rodolph"), (c, "Marc"), (d, "David")):
            eq.surveiller(page, erreurs, nom)

        # 1. Serhat crée l'espace de la BU avec ses prospects.
        a.goto(url)
        a.locator("#f-import").set_input_files([str(base.FICHIER_CAEN)])
        expect(a.locator("#compteur")).to_contain_text("prospects", timeout=15000)
        a.locator("#b-equipe").click()
        dlg = a.locator("#dialogue")
        dlg.get_by_role("group", name="Comment entrer dans l'espace").get_by_role("button", name=re.compile(r"Créer l.espace")).click()
        dlg.get_by_label(re.compile(r"Nom de l.espace")).fill("BU essai")
        dlg.get_by_label("Votre prénom").fill("Serhat")
        expect(dlg.get_by_label("Votre poste")).to_have_value("directeur_bu")
        dlg.get_by_label("E-mail").fill("serhat@exemple.fr")
        dlg.get_by_label("Mot de passe").fill("motdepasse-1")
        dlg.locator(".actions .btn-plein").click()
        dlg.get_by_role("button", name=re.compile(r"Les ajouter à l.espace")).click()
        eq.envoye(a)
        esp = next(iter(faux.espaces))
        print("Espace de la BU créé.")

        # 2. L'organisation : deux régions, une équipe dans chacune.
        a.locator("#b-menu").click()
        a.get_by_role("menuitem", name=re.compile(r"Organisation")).click()
        sva = a.locator("#sous-vue")
        expect(sva.get_by_role("heading", name="Organisation")).to_be_visible()
        expect(sva).to_contain_text(re.compile(r"Vous gérez tout l.espace"))
        for region in ("Normandie", "Bretagne"):
            sva.get_by_role("button", name="Ajouter une région").click()
            nouveau_nom(a, region)
            expect(sva.locator(".region-org", has_text=region).first).to_be_visible(timeout=10000)
        for region, equipe in (("Normandie", "Agence Caen"), ("Bretagne", "TMK Rennes")):
            sva.locator(".region-org", has=a.get_by_role("heading", name=region)).get_by_role("button", name="Ajouter une équipe").click()
            nouveau_nom(a, equipe)
            expect(sva.locator(".carte-equipe", has_text=equipe)).to_be_visible(timeout=10000)
        org = faux.espaces[esp]
        reg = {n: i for i, n in org["regions"].items()}
        equ = {q["nom"]: i for i, q in org["equipes"].items()}
        assert org["equipes"][equ["Agence Caen"]]["region"] == reg["Normandie"] and org["equipes"][equ["TMK Rennes"]]["region"] == reg["Bretagne"], org
        print("Régions et équipes créées par la direction BU.")

        # 3. L'équipe arrive : un directeur régional (Bretagne), un manager TMK, une téléprospectrice, une arrivante sans équipe.
        uid_r, mail_r = membre_simule(faux, esp, "Rodolph", "directeur_regional")
        uid_m, mail_m = membre_simule(faux, esp, "Marc", "manager_tmk", equipe=equ["TMK Rennes"])
        uid_i, _ = membre_simule(faux, esp, "Inès", "teleprospecteur", equipe=equ["TMK Rennes"])
        uid_l, _ = membre_simule(faux, esp, "Léa", None)
        faux.signaler_membre(esp, uid_r, uid_r)
        expect(sva.locator(".region-org", has_text="Bretagne").locator(".carte-equipe", has=a.get_by_role("heading", name="TMK Rennes", exact=True))).to_contain_text("Marc", timeout=15000)
        dirs = sva.locator("[data-directeur='%s']" % uid_r)
        dirs.get_by_role("group", name="Régions de Rodolph").get_by_role("button", name="Bretagne").click()
        expect(a.get_by_text(re.compile(r"Rodolph gère maintenant Bretagne"))).to_be_visible(timeout=10000)
        assert faux.membre(esp, uid_r)["regions"] == [reg["Bretagne"]]
        print("Directeur régional rattaché à la Bretagne.")

        # 4. Marc, manager TMK : son équipe seulement.
        se_connecter(c, url, mail_m, "motdepasse-marc")
        c.locator("#o-phoning").click()
        vpc = c.locator("#v-phoning")
        expect(vpc.get_by_label("Périmètre")).to_have_count(0)
        c.locator("#o-prospects").click()
        c.locator("#v-prospects").get_by_role("button", name="Avec téléphone").click()
        c.locator("#v-prospects").get_by_role("button", name="Lancer une campagne").click()
        dlgc = c.locator("#dialogue")
        choix = dlgc.get_by_label("Équipe de la campagne")
        expect(choix).to_have_value(equ["TMK Rennes"])
        assert choix.locator("option").count() == 1, choix.inner_text()
        dlgc.get_by_label("Nom").fill("Campagne TMK")
        dlgc.get_by_label("Appelants").fill("Inès")
        dlgc.get_by_role("button", name="Lancer la campagne").click()
        expect(c.locator("#sous-vue .anneaux")).to_be_visible()
        eq.envoye(c)
        camp = next(x["donnees"] for k, x in faux.objets.items() if k[1] == "campagne" and x["donnees"].get("nom") == "Campagne TMK")
        assert camp["equipe"] == equ["TMK Rennes"], camp
        c.locator("#sous-vue").get_by_role("button", name="Retour").click()
        # Dans l'organisation : le poste d'Inès et l'équipe de Léa se règlent ; rien sur les autres équipes.
        c.locator("#b-menu").click()
        c.get_by_role("menuitem", name=re.compile(r"Organisation")).click()
        svc = c.locator("#sous-vue")
        expect(svc).to_contain_text(re.compile(r"Vous gérez l.équipe «\sTMK Rennes\s»"))
        poste_ines = svc.get_by_label("Poste de Inès")
        expect(poste_ines).to_be_visible()
        assert "manager_vad" not in poste_ines.inner_html(), "un manager ne nomme pas de manager"
        expect(svc.locator(".region-org", has_text="Normandie").get_by_role("button", name="Ajouter une équipe")).to_have_count(0)
        expect(svc.get_by_role("button", name="Ajouter une région")).to_have_count(0)
        equipe_lea = svc.get_by_label("Équipe de Léa")
        assert equipe_lea.locator("option").count() == 2, equipe_lea.inner_text()   # sans équipe, ou la sienne
        equipe_lea.select_option(equ["TMK Rennes"])
        expect(c.get_by_text(re.compile(r"Léa rejoint l.équipe «\sTMK Rennes\s»"))).to_be_visible(timeout=10000)
        assert faux.membre(esp, uid_l)["equipe"] == equ["TMK Rennes"]
        assert not faux.refus_encadrement, faux.refus_encadrement
        print("Manager : campagne de son équipe, membres de son équipe, rien au-delà.")

        # 5. Rodolph, directeur régional : la Bretagne, pas la Normandie.
        se_connecter(b, url, mail_r, "motdepasse-rodolph")
        b.locator("#o-phoning").click()
        vpb = b.locator("#v-phoning")
        options = vpb.get_by_label("Périmètre").locator("option").all_inner_texts()
        assert "Bretagne" in options and "TMK Rennes" in options and not any("Normandie" in o or "Caen" in o for o in options), options
        expect(vpb.locator(".campagne", has_text="Campagne TMK")).to_be_visible(timeout=10000)
        b.locator("#b-menu").click()
        b.get_by_role("menuitem", name=re.compile(r"Organisation")).click()
        svb = b.locator("#sous-vue")
        expect(svb).to_contain_text("Vous gérez les équipes de Bretagne")
        svb.locator(".region-org", has=b.get_by_role("heading", name="Bretagne")).get_by_role("button", name="Ajouter une équipe").click()
        nouveau_nom(b, "TMK Brest")
        expect(svb.locator(".carte-equipe", has=svb.page.get_by_role("heading", name="TMK Brest", exact=True))).to_be_visible(timeout=10000)
        expect(svb.locator(".region-org", has=b.get_by_role("heading", name="Normandie")).get_by_role("button", name="Ajouter une équipe")).to_have_count(0)
        expect(svb.get_by_role("button", name="Ajouter une région")).to_have_count(0)
        assert faux.espaces[esp]["equipes"][next(i for i, q in faux.espaces[esp]["equipes"].items() if q["nom"] == "TMK Brest")]["region"] == reg["Bretagne"]
        print("Directeur régional : équipes de sa région seulement.")

        # 5 bis. Marc attribue un prospect à Inès et partage une vue avec son équipe ; Rodolph, qui gère la région, la voit.
        if c.locator("#sous-vue").is_visible():
            c.locator("#sous-vue").get_by_role("button", name="Retour").click()
        c.locator("#o-prospects").click()
        c.locator("#v-prospects .rang").first.click()
        svc.get_by_label("Attribué à").select_option(label="Inès")
        expect(c.get_by_text(re.compile(r"1 prospect attribué à Inès"))).to_be_visible()
        eq.envoye(c)
        for _ in range(40):
            if any(k[1] == "etat" and x["donnees"].get("responsable") == uid_i for k, x in faux.objets.items()):
                break
            c.wait_for_timeout(250)
        assert any(k[1] == "etat" and x["donnees"].get("responsable") == uid_i for k, x in faux.objets.items()), \
            ("attribution non partagée", [x["donnees"] for k, x in faux.objets.items() if k[1] == "etat"][:3], faux.refus_encadrement)
        svc.get_by_role("button", name="Retour").click()
        c.locator("#v-prospects").get_by_role("button", name="Enregistrer cette vue").click()
        dlgc.get_by_label("Nom").fill("Vue TMK")
        dlgc.get_by_label("Pour qui").select_option("e:" + equ["TMK Rennes"])
        dlgc.get_by_role("button", name="Enregistrer").click()
        eq.envoye(c)
        vue = next(x["donnees"] for k, x in faux.objets.items() if k[1] == "vue")
        assert vue["portee"] == "equipe" and vue["equipe"] == equ["TMK Rennes"] and vue["nom"] == "Vue TMK", vue
        assert not faux.refus_encadrement, faux.refus_encadrement
        if b.locator("#sous-vue").is_visible():
            b.locator("#sous-vue").get_by_role("button", name="Retour").click()
        b.locator("#o-prospects").click()
        expect(b.locator("#v-prospects").get_by_role("button", name="Vue TMK")).to_be_visible(timeout=15000)
        print("Attribution et vue d'équipe partagées.")

        # 6. Un IC suit le lien d'invitation de l'agence de Caen : il y entre en arrivant.
        a.locator("#sous-vue").get_by_role("button", name="Retour").click() if a.locator("#sous-vue").is_visible() else None
        a.locator("#b-menu").click()
        a.get_by_role("menuitem", name=re.compile(r"Organisation")).click()
        sva.locator(".carte-equipe", has=sva.page.get_by_role("heading", name="Agence Caen", exact=True)).get_by_role("button", name=re.compile(r"Lien d.invitation")).click()
        lien = a.evaluate("navigator.clipboard.readText()")
        assert "#rejoindre=" in lien and "&equipe=" + equ["Agence Caen"] in lien, lien
        d.goto(url + lien[lien.index("#"):])
        dlgd = d.locator("#dialogue")
        dlgd.get_by_label("Votre prénom").fill("David")
        dlgd.get_by_label("Votre poste").select_option("ic_terrain")
        dlgd.get_by_label("E-mail").fill("david@exemple.fr")
        dlgd.get_by_label("Mot de passe").fill("motdepasse-david")
        dlgd.locator(".actions .btn-plein").click()
        expect(d.get_by_text(re.compile(r"Vous êtes dans l.équipe «\sAgence Caen\s»"))).to_be_visible(timeout=15000)
        uid_d = faux.users["david@exemple.fr"]["id"]
        assert faux.membre(esp, uid_d)["equipe"] == equ["Agence Caen"] and faux.membre(esp, uid_d)["poste"] == "ic_terrain"
        print("Lien d'invitation d'équipe : l'IC arrive dans son agence.")

        # 7. La direction BU voit tout et choisit son périmètre ; le directeur régional ne gère pas l'IC de Caen.
        a.locator("#sous-vue").get_by_role("button", name="Retour").click()
        a.locator("#o-phoning").click()
        vpa = a.locator("#v-phoning")
        expect(vpa.locator(".campagne", has_text="Campagne TMK")).to_be_visible(timeout=10000)
        vpa.get_by_label("Périmètre").select_option("r:" + reg["Normandie"])
        expect(vpa.locator(".campagne", has_text="Campagne TMK")).to_have_count(0)
        vpa.get_by_label("Périmètre").select_option("bu")
        expect(vpa.locator(".campagne", has_text="Campagne TMK")).to_be_visible()
        a.locator("#o-pilotage").click()
        expect(a.locator("#v-pilotage").get_by_label("Périmètre")).to_be_visible()
        b.locator("#b-menu").click()
        b.get_by_role("menuitem", name=re.compile(r"Organisation")).click()
        expect(svb.locator(".carte-equipe", has=svb.page.get_by_role("heading", name="Agence Caen", exact=True))).to_contain_text("David", timeout=15000)
        expect(svb.get_by_label("Poste de David")).to_have_count(0)
        print("Direction BU : tout l'espace, par région ou par équipe.")

        # 8. Des missions cumulées : Serhat, directeur BU, dirige aussi la Normandie et manage deux équipes.
        a.locator("#b-menu").click()
        a.get_by_role("menuitem", name=re.compile(r"Organisation")).click()
        uid_s = faux.users["serhat@exemple.fr"]["id"]
        lui = sva.locator("[data-directeur='%s']" % uid_s)
        lui.get_by_role("group", name="Régions de Serhat").get_by_role("button", name="Normandie").click()
        expect(a.get_by_text(re.compile(r"Serhat gère maintenant Normandie"))).to_be_visible(timeout=10000)
        for equipe in ("Agence Caen", "TMK Rennes"):
            lui.get_by_role("group", name="Équipes managées par Serhat").get_by_role("button", name=equipe, exact=True).click()
            expect(a.get_by_text(re.compile(r"Serhat manage maintenant «\s" + equipe + r"\s»"))).to_be_visible(timeout=10000)
        m_s = faux.membre(esp, uid_s)
        assert m_s["regions"] == [reg["Normandie"]] and sorted(m_s["equipes_gerees"]) == sorted([equ["Agence Caen"], equ["TMK Rennes"]]), m_s
        expect(sva).to_contain_text(re.compile(r"Vos missions\s?: directeur régional de Normandie, manager d.Agence Caen et TMK Rennes"))
        expect(sva.locator(".region-org", has=a.get_by_role("heading", name="Normandie"))).to_contain_text(re.compile(r"Directeur régional\s?: Serhat"))
        expect(sva.locator(".carte-equipe", has=a.get_by_role("heading", name="TMK Rennes", exact=True))).to_contain_text(re.compile(r"managers\s?: Marc et Serhat|managers\s?: Serhat et Marc"))
        sva.get_by_role("button", name="Retour").click()
        a.locator("#o-phoning").click()
        options = vpa.get_by_label("Périmètre").locator("option").all_inner_texts()
        assert "Mes équipes" in options, options
        vpa.get_by_label("Périmètre").select_option("e:*")
        expect(vpa.locator(".campagne", has_text="Campagne TMK")).to_be_visible()
        print("Missions cumulées : directeur BU, directeur régional de Normandie, manager de deux équipes.")

        # 9. Rodolph confie TMK Brest à Marc, qui manage alors deux équipes ; rien hors de sa région.
        b.locator("#sous-vue").get_by_role("button", name="Retour").click() if b.locator("#sous-vue").is_visible() else None
        b.locator("#b-menu").click()
        b.get_by_role("menuitem", name=re.compile(r"Organisation")).click()
        marc = svb.locator("[data-directeur='%s']" % uid_m)
        groupe = marc.get_by_role("group", name="Équipes managées par Marc")
        expect(groupe.get_by_role("button", name="Agence Caen")).to_have_count(0)
        expect(marc.get_by_role("group", name="Régions de Marc")).to_have_count(0)
        groupe.get_by_role("button", name="TMK Brest").click()
        expect(b.get_by_text(re.compile(r"Marc manage maintenant «\sTMK Brest\s»"))).to_be_visible(timeout=10000)
        brest = next(i for i, q in faux.espaces[esp]["equipes"].items() if q["nom"] == "TMK Brest")
        assert faux.membre(esp, uid_m)["equipes_gerees"] == [brest], faux.membre(esp, uid_m)
        c.locator("#sous-vue").get_by_role("button", name="Retour").click() if c.locator("#sous-vue").is_visible() else None
        c.locator("#o-phoning").click()
        expect(vpc.get_by_label("Périmètre")).to_be_visible(timeout=70000)
        options = vpc.get_by_label("Périmètre").locator("option").all_inner_texts()
        assert options[0] == "Mes équipes" and "TMK Brest" in options and "TMK Rennes" in options and not any("Caen" in o for o in options), options
        assert not faux.refus_encadrement, faux.refus_encadrement
        print("Manager de deux équipes : Marc voit ses deux équipes, ensemble ou chacune.")

        for ctx in (ca, cb, cc, cd):
            ctx.close()
        nav.close()
    utiles = [e for e in erreurs if "Failed to load resource" not in e]
    assert not utiles, utiles
    assert not base.EXTERNES, base.EXTERNES
    print("Gonyali : organisation OK (direction BU, directeur régional, manager, lien d'équipe).")


if __name__ == "__main__":
    main()
