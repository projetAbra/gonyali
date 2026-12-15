"""Gonyali : les objections pendant l'appel, la passation du rendez-vous au commercial, son retour sur la qualité,
et le modèle de copie pour le CRM réglé par la direction.

Serhat (direction BU) lance une campagne avec ses objections ; Inès, téléprospectrice, appelle, note les objections
entendues et prend un rendez-vous avec sa passation ; la campagne et le pilotage montrent ce que chaque objection
laisse en rendez-vous ; Serhat règle la copie pour le CRM, qu'Inès utilise sans pouvoir la changer ; le commercial
dit si le rendez-vous était bien qualifié, et le pilotage le rapporte à l'appelante.
Le serveur est simulé (tests/equipe.py), avec les mêmes règles que serveur/schema.sql."""
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import parcours as base  # noqa: E402
import equipe as eq  # noqa: E402
import organisation as org  # noqa: E402
from perimetres import texte, attendre  # noqa: E402
from playwright.sync_api import sync_playwright, expect  # noqa: E402

MODELE = "RDV {date} à {heure}\nSociété : {entreprise}\nBesoin : {besoin}\nAttention : {attention}\nObjections : {objections}"


def main():
    s = base.serveur()
    url = "http://127.0.0.1:%d/index.html" % s.server_address[1]
    faux = eq.FauxSupabase()
    erreurs = []
    with sync_playwright() as p:
        eq.nav_devices.update(p.devices)
        nav = p.chromium.launch()
        ca, cb = eq.contexte(nav, faux, False), eq.contexte(nav, faux, False)
        a, b = ca.new_page(), cb.new_page()
        for page, nom in ((a, "Serhat"), (b, "Inès")):
            eq.surveiller(page, erreurs, nom)

        # 1. L'espace et la téléprospectrice.
        a.goto(url)
        a.locator("#f-import").set_input_files([str(base.FICHIER_CHERBOURG)])
        expect(a.locator("#compteur")).to_contain_text("60 prospects", timeout=15000)
        a.locator("#b-equipe").click()
        dlg = a.locator("#dialogue")
        dlg.get_by_role("group", name="Comment entrer dans l'espace").get_by_role("button", name=re.compile(r"Créer l.espace")).click()
        dlg.get_by_label(re.compile(r"Nom de l.espace")).fill("BU essai")
        dlg.get_by_label("Votre prénom").fill("Serhat")
        dlg.get_by_label("E-mail").fill("serhat@exemple.fr")
        dlg.get_by_label("Mot de passe").fill("motdepasse-1")
        dlg.locator(".actions .btn-plein").click()
        dlg.get_by_role("button", name=re.compile(r"Les ajouter à l.espace")).click()
        eq.envoye(a)
        esp = next(iter(faux.espaces))
        uid_i, mail_i = org.membre_simule(faux, esp, "Inès", "teleprospecteur")
        faux.signaler_membre(esp, uid_i, uid_i)
        print("Espace créé, Inès téléprospectrice.")

        # 2. La campagne et ses objections : celles qu'on entend le plus, plus une du métier.
        vpa = a.locator("#v-prospects")
        vpa.get_by_role("button", name="Avec téléphone").click()
        vpa.get_by_role("button", name="Lancer une campagne").click()
        dlg.get_by_label("Nom").fill("Campagne objections")
        dlg.get_by_label("Appelants").fill("Inès")
        dlg.locator("summary", has_text=re.compile(r"Script, questions et objections")).click()
        expect(dlg.get_by_label("Objection 1", exact=True)).to_have_value("Pas le temps")
        dlg.get_by_role("button", name="Ajouter une objection").click()
        dlg.get_by_label("Objection 7", exact=True).fill("Déjà un prestataire")
        dlg.get_by_label("Réponse à l'objection 7").fill("Très bien. Le rendez-vous sert à comparer, sans rien changer si ce n'est pas mieux.")
        dlg.get_by_role("button", name="Lancer la campagne").click()
        expect(a.locator("#sous-vue .anneaux")).to_be_visible()
        eq.envoye(a)
        camp = next(x["donnees"] for k, x in faux.objets.items() if k[1] == "campagne")
        assert [o["texte"] for o in camp["objections"]] == ["Pas le temps", "Envoyez un mail", "Déjà équipé", "Trop cher", "Pas le décideur", "Pas intéressé", "Déjà un prestataire"], camp["objections"]
        print("Campagne lancée avec sept objections et leurs réponses.")

        # 3. Inès appelle : les objections entendues, leur réponse, puis un rendez-vous avec sa passation.
        org.se_connecter(b, url, mail_i, "motdepasse-inès")
        b.locator("#o-phoning").click()
        vpb = b.locator("#v-phoning")
        vpb.locator(".campagne", has_text="Campagne objections").get_by_role("button", name="Appeler").click()
        zone = b.locator("#appels")
        expect(zone.locator(".appel h2")).to_be_visible(timeout=10000)
        objections = zone.get_by_role("group", name="Objections entendues")
        objections.get_by_role("button", name="Pas le temps").click()
        expect(zone.locator(".reponses-objections")).to_contain_text(texte("Justement, le rendez-vous dure trente minutes"))
        expect(objections.get_by_role("button", name="Pas le temps")).to_have_attribute("aria-pressed", "true")
        premier = zone.locator(".appel h2").inner_text()
        zone.locator("[data-issue='rappeler']").click()
        expect(zone.locator(".appel h2")).not_to_have_text(premier, timeout=10000)
        expect(objections.get_by_role("button", name="Pas le temps")).to_have_attribute("aria-pressed", "false")
        objections.get_by_role("button", name="Trop cher").click()
        objections.get_by_role("button", name="Pas le temps").click()
        zone.locator("[data-issue='rdv']").click()
        dlgb = b.locator("#dialogue")
        expect(dlgb.locator("details.passation")).to_have_attribute("open", "")
        expect(dlgb).to_contain_text(texte("Objections levées à l'appel : Trop cher et Pas le temps."))
        dlgb.get_by_label("Besoin exprimé").fill("Fibre pour la boutique")
        dlgb.get_by_label("Prénom du nouveau commercial").fill("Hugo")
        dlgb.get_by_role("button", name="Enregistrer le rendez-vous").click()
        expect(b.get_by_text(re.compile(r"Rendez-vous le .* avec Hugo"))).to_be_visible(timeout=10000)
        zone.get_by_role("button", name="Quitter").click()
        eq.envoye(b)
        attendre(b, lambda: any(k[1] == "rdv" for k in faux.objets), "rendez-vous non partagé")
        appels = [x["donnees"] for k, x in faux.objets.items() if k[1] == "appel"]
        assert sorted(tuple(x.get("objections") or []) for x in appels) == [("Pas le temps",), ("Trop cher", "Pas le temps")], appels
        rdv = next(x["donnees"] for k, x in faux.objets.items() if k[1] == "rdv")
        assert rdv["passation"]["besoin"] == "Fibre pour la boutique" and rdv["passation"]["objections"] == ["Trop cher", "Pas le temps"] and rdv["prisPar"] == "Inès", rdv
        print("Appels : objections notées avec l'appel ; rendez-vous pris avec sa passation.")

        # 4. Ce que les objections laissent en rendez-vous : dans la campagne et dans le pilotage.
        sva = a.locator("#sous-vue")
        bloc = sva.locator(".bloc", has=a.get_by_role("heading", name="Objections de la campagne"))
        expect(bloc).to_be_visible(timeout=15000)
        expect(bloc.locator("tr", has_text="Pas le temps")).to_contain_text(re.compile(r"Pas le temps\s*2\s*1\s*50\s*%"))
        expect(bloc.locator("tr", has_text="Trop cher")).to_contain_text(re.compile(r"Trop cher\s*1\s*1\s*100\s*%"))
        sva.get_by_role("button", name="Retour").click()
        a.locator("#o-pilotage").click()
        expect(a.locator("#v-pilotage").get_by_role("heading", name="Objections entendues")).to_be_visible()
        print("Campagne et pilotage : taux de rendez-vous par objection.")

        # 5. La copie pour le CRM : Serhat la règle pour toute l'équipe, avec l'aperçu du rendez-vous d'Inès.
        a.locator("#b-menu").click()
        a.get_by_role("menuitem", name="Copie pour le CRM").click()
        zone_modele = sva.get_by_label("Modèle de copie pour le CRM")
        expect(zone_modele).to_have_value(re.compile(r"^Rendez-vous : \{date\}"))
        zone_modele.fill(MODELE)
        apercu = sva.locator(".apercu-crm")
        expect(apercu).to_contain_text("Besoin : Fibre pour la boutique")
        expect(apercu).not_to_contain_text("Attention")
        expect(apercu).to_contain_text("Objections : Trop cher et Pas le temps")
        sva.get_by_role("button", name="Enregistrer").click()
        expect(a.get_by_text(re.compile(r"Modèle enregistré pour toute l.équipe"))).to_be_visible()
        eq.envoye(a)
        attendre(a, lambda: (faux.objets.get((esp, "reglage", "crm")) or {}).get("donnees", {}).get("modele") == MODELE, "modèle CRM non partagé")
        print("Modèle de copie CRM enregistré pour toute l'équipe.")

        # 6. Inès copie son rendez-vous avec ce modèle, sans pouvoir le changer.
        b.locator("#o-agenda").click()
        b.locator("#v-agenda").get_by_role("button", name="Les voir").first.click()
        svb = b.locator("#sous-vue")
        for _ in range(40):
            svb.get_by_role("button", name="Copier pour le CRM").first.click()
            copie = b.evaluate("navigator.clipboard.readText()")
            if copie.startswith("RDV "):
                break
            b.wait_for_timeout(250)
        assert copie.startswith("RDV ") and "Besoin : Fibre pour la boutique" in copie and "Attention" not in copie and "Société : " in copie, copie
        svb.get_by_role("button", name="Retour").click()
        b.locator("#b-menu").click()
        b.get_by_role("menuitem", name="Copie pour le CRM").click()
        expect(svb.get_by_label("Modèle de copie pour le CRM")).to_have_attribute("readonly", "")
        expect(svb.get_by_role("button", name="Enregistrer")).to_have_count(0)
        assert not faux.refus_encadrement, faux.refus_encadrement
        print("Inès copie avec le modèle de l'équipe et ne peut pas le modifier.")

        # 7. Le retour du commercial : le rendez-vous était-il bien qualifié ?
        a.locator("#o-agenda").click()
        a.locator("#v-agenda").get_by_role("button", name="Les voir").first.click()
        sva.locator(".lien-rdv").first.click()
        expect(sva.get_by_role("heading", name="Passation au commercial")).to_be_visible()
        expect(sva.get_by_label("Besoin exprimé")).to_have_value("Fibre pour la boutique")
        sva.get_by_role("group", name="État du rendez-vous").get_by_role("button", name="Fait").click()
        sva.get_by_role("group", name="Qualité du rendez-vous").get_by_role("button", name="Pas qualifié").click()
        sva.get_by_role("group", name="Ce qui manquait").get_by_role("button", name="Décideur absent").click()
        eq.envoye(a)
        attendre(a, lambda: ((next(x["donnees"] for k, x in faux.objets.items() if k[1] == "rdv").get("retour") or {}).get("raisons") == ["Décideur absent"]), "retour non partagé")
        r = next(x["donnees"] for k, x in faux.objets.items() if k[1] == "rdv")
        assert r["retour"]["qualite"] == "mauvais" and r["retour"]["par"] == "Serhat", r["retour"]
        sva.get_by_role("button", name="Retour").click()
        a.locator("#o-pilotage").click()
        qualite = a.locator("#v-pilotage .bloc", has=a.get_by_role("heading", name="Qualité des rendez-vous"))
        expect(qualite.locator("tr", has_text="Inès")).to_contain_text(re.compile(r"Inès\s*1\s*0 \(0\s*%\)\s*0\s*1\s*Décideur absent"))
        print("Retour du commercial : rendez-vous pas qualifié, décideur absent, rapporté à Inès.")

        for ctx in (ca, cb):
            ctx.close()
        nav.close()
    utiles = [e for e in erreurs if "Failed to load resource" not in e]
    assert not utiles, utiles
    assert not base.EXTERNES, base.EXTERNES
    print("Gonyali : objections, passation, retour du commercial et copie CRM OK.")


if __name__ == "__main__":
    main()
