"""Le bureau, sur l'équipe fictive de tests/jeu_demo.py : le menu de gauche, la fiche ouverte à côté de la liste, son parcours et sa
prochaine action, la semaine heure par heure, la liste et les affaires, le rendez-vous étape par étape, les messages et les
notifications entre plusieurs appareils, le pilotage par mois ou entre deux dates. Chaque nombre lu à l'écran est recompté ici
depuis les données du serveur simulé.
Lancer depuis la racine du dépôt : python3 tests/bureau.py
"""
import datetime as dt
import pathlib
import re
import sys
import unicodedata

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import jeu_demo as demo  # noqa: E402  (il règle le fuseau horaire avant tout calcul de date)
import equipe as eq  # noqa: E402
import parcours as base  # noqa: E402
from intelligence import BUREAU, Compte, attendre, local, nombre, ouvrir  # noqa: E402
from playwright.sync_api import expect, sync_playwright  # noqa: E402

AUJ = dt.date.today()
SEMAINE = AUJ - dt.timedelta(days=AUJ.weekday())


def simple(t):
    return "".join(x for x in unicodedata.normalize("NFD", t.lower()) if not unicodedata.combining(x))


def euros(texte):
    return int(re.sub(r"\D", "", texte.split("€")[0]) or 0)


def etat_rdv(r):
    """L'état d'un rendez-vous, refait depuis ses données : le même que celui de l'écran."""
    fin = dt.datetime.fromisoformat(r["date"] + "T" + r["heure"]) + dt.timedelta(minutes=r["duree"])
    if r["statut"] == "annule":
        return "Annulé ou absent"
    if r.get("resultat"):
        return {"vendu": "Vendu", "devis": "Devis envoyé", "relancer": "À relancer", "sanssuite": "Sans suite"}[r["resultat"]]
    if r["statut"] == "fait" or fin < dt.datetime.now():
        return "À noter"
    return "À venir"


def main():
    serveur = base.serveur()
    url = "http://127.0.0.1:%d/index.html" % serveur.server_address[1]
    faux = eq.FauxSupabase()
    mail, mdp, membres = demo.remplir(faux)
    c, erreurs = Compte(faux), []
    rdvs = lambda: {k: r for k, r in c.tous("rdv").items() if r["type"] == "rdv"}  # noqa: E731
    with sync_playwright() as p:
        eq.nav_devices.update(p.devices)
        nav = p.chromium.launch()
        a = ouvrir(nav, faux, url, mail, mdp, erreurs, "Serhat", **BUREAU)
        dlg, tiroir, vp, va = a.locator("#dialogue"), a.locator("#sous-vue"), a.locator("#v-prospects"), a.locator("#v-agenda")

        # 1. Le menu : chaque espace montre ses rubriques, et dit où l'on est.
        a.locator("#o-prospects").click()
        menu = a.locator("#s-prospects")
        expect(menu.get_by_role("button")).to_have_text(["Carte et liste", "Tableau", "Densité", "Créations récentes", "Secteurs"])
        ici = menu.locator("[aria-current]")
        expect(ici).to_have_text("Carte et liste")
        menu.get_by_role("button", name="Tableau").click()
        tableau = a.locator("#tableau")
        expect(tableau).to_be_visible()
        expect(ici).to_have_text("Tableau")
        # Le tableau a ses propres filtres : les statuts comptés, et une recherche où l'on écrit sans perdre la main.
        statuts = tableau.get_by_role("group", name="Statut")
        pris = nombre(statuts.get_by_role("button", name=re.compile("^RDV pris")).locator(".compte").inner_text())
        assert pris == sum(1 for e in c.tous("etat").values() if e["statut"] == "rdv"), pris
        statuts.get_by_role("button", name=re.compile("^RDV pris")).click()
        expect(tableau.locator(".tableau-titre .aide")).to_contain_text("%d prospects sur" % pris)
        champ = tableau.get_by_label("Chercher dans le tableau")
        champ.press_sequentially("coiffure", delay=70)
        coiffeurs = [k for k, e in c.tous("etat").items() if e["statut"] == "rdv" and re.search("coiffure", " ".join([c.tous("prospect")[k][x] for x in ("nom", "enseigne", "activite")]), re.I)]
        expect(tableau.locator(".tableau-titre .aide")).to_contain_text(re.compile(r"^%d prospects sur" % len(coiffeurs)))
        expect(champ).to_be_focused()
        champ.fill("")
        statuts.get_by_role("button", name=re.compile("^Tous")).click()
        # La fiche s'ouvre par-dessus, et se laisse toucher.
        expect(champ).to_have_value("")
        expect(tableau.locator(".tableau-titre .aide")).to_contain_text(re.compile(r"^2.\d{3} prospects sur"))
        tableau.locator("tbody tr").nth(2).locator("th").click()
        tiroir.get_by_role("button", name=re.compile("^Historique")).click()
        expect(tiroir.locator(".chronologie")).to_be_visible()
        expect(tableau).to_be_visible()
        # Échap ferme la fiche, puis le tableau.
        a.keyboard.press("Escape")
        expect(tiroir).to_be_hidden()
        expect(tableau).to_be_visible()
        a.keyboard.press("Escape")
        expect(tableau).to_be_hidden()
        expect(ici).to_have_text("Carte et liste")
        # Changer d'espace referme le tableau.
        menu.get_by_role("button", name="Tableau").click()
        expect(tableau).to_be_visible()
        a.locator("#o-agenda").click()
        expect(tableau).to_be_hidden()
        expect(va).to_be_visible()
        print("Menu : les rubriques, l'endroit où l'on est, Échap dans l'ordre, un tableau qui se referme.")

        # 2. La fiche s'ouvre à côté de la liste : la liste garde sa place, et le clavier s'y retrouve.
        a.locator("#o-prospects").click()
        expect(vp.locator(".rang").first).to_be_visible()
        vp.evaluate("(v) => { v.scrollTop = 1500; }")
        a.wait_for_timeout(500)
        rang = vp.locator(".rang").nth(22)
        ident = rang.get_attribute("data-id")
        rang.focus()
        avant = vp.evaluate("(v) => v.scrollTop")
        a.keyboard.press("Enter")
        expect(tiroir).to_be_visible()
        expect(tiroir).to_be_focused()
        expect(vp.locator(".rang").nth(22)).to_be_visible()
        n = len([x for x in c.tous("appel").values() if x["prospect"] == ident])
        tiroir.get_by_role("group", name="Statut").get_by_role("button", name="Pas joignable").click()
        eq.envoye(a)
        attendre(a, lambda: len([x for x in c.tous("appel").values() if x["prospect"] == ident]) == n + 1, "appel non partagé")
        a.wait_for_timeout(400)
        assert vp.evaluate("(v) => v.scrollTop") == avant, (avant, vp.evaluate("(v) => v.scrollTop"))
        a.keyboard.press("Escape")
        expect(tiroir).to_be_hidden()
        expect(vp.locator('.rang[data-id="%s"]' % ident)).to_be_focused()
        print("Fiche à côté de la liste : la liste ne bouge pas, le clavier revient à sa ligne.")

        # 3. Le parcours, la prochaine action et l'histoire d'un client, recomptés.
        def chercher(page, siret):
            page.keyboard.press("Control+k")
            page.locator("#palette input").fill(c.tous("prospect")[siret]["siren"])
            page.locator("#palette button", has_not_text="Filtrer").first.click()
            expect(page.locator("#sous-vue .parcours")).to_be_visible()
        vendu = next(r for r in rdvs().values() if r.get("resultat") == "vendu" and c.tous("etat")[r["prospectId"]]["statut"] == "client" or r.get("resultat") == "vendu")
        chercher(a, vendu["prospectId"])
        expect(tiroir.locator(".parcours li.fait")).to_have_count(5)
        tiroir.get_by_role("button", name=re.compile("^Historique")).click()
        siens = [x for x in c.tous("appel").values() if x["prospect"] == vendu["prospectId"]]
        ses_rdvs = [r for r in rdvs().values() if r["prospectId"] == vendu["prospectId"]]
        attendus = len(siens) + sum(2 if r["statut"] in ("fait", "annule") else 1 for r in ses_rdvs) + 1   # et la création de l'entreprise
        expect(tiroir.locator(".chronologie > li")).to_have_count(attendus)
        # Le détail d'un rendez-vous s'empile : « Retour » revient à l'histoire, pas à la liste.
        tiroir.locator(".chronologie button").first.click()
        expect(tiroir.get_by_role("group", name="État du rendez-vous")).to_be_visible()
        tiroir.get_by_role("button", name="Retour").click()
        expect(tiroir.locator(".chronologie > li")).to_have_count(attendus)
        tiroir.get_by_role("button", name="Fermer le détail").click()
        expect(tiroir).to_be_hidden()

        def prochaine(siret, *textes):
            chercher(a, siret)
            for t in textes:
                expect(tiroir.locator(".prochaine")).to_contain_text(t)
            a.keyboard.press("Escape")
            expect(tiroir).to_be_hidden()
        avec_rdv = {r["prospectId"] for r in rdvs().values()}
        retard = next(k for k, e in c.tous("etat").items() if e.get("statut") == "rappeler" and "" < (e.get("rappel") or "") < (AUJ - dt.timedelta(days=1)).isoformat() and c.tous("prospect")[k]["tel"] and k not in avec_rdv)
        jours = (AUJ - dt.date.fromisoformat(c.tous("etat")[retard]["rappel"])).days
        prochaine(retard, "Prochaine action, en retard", "Rappeler maintenant", re.compile(r"en retard de %d\sjours" % jours))
        a_venir = next(r for r in rdvs().values() if r["statut"] == "prevu" and r["date"] > AUJ.isoformat())
        prochaine(a_venir["prospectId"], "Rendez-vous", "Avec " + next(x["nom"] for k, x in c.tous("commercial").items() if k == a_venir["commercial"]))
        neuf = next(k for k, x in c.tous("prospect").items() if k not in c.tous("etat") and x["tel"])
        prochaine(neuf, re.compile("Passer le premier appel"))
        manque = next(r for r in rdvs().values() if r["statut"] == "annule" and c.tous("etat")[r["prospectId"]]["statut"] == "rdv" and len([x for x in rdvs().values() if x["prospectId"] == r["prospectId"]]) == 1)
        prochaine(manque["prospectId"], "Proposer une nouvelle date")
        print("Fiche : parcours, histoire et prochaine action justes, le détail s'empile et revient.")

        # 4. La semaine de toute l'équipe, heure par heure.
        a.locator("#o-agenda").click()
        sous = a.locator("#s-agenda")
        sous.get_by_role("button", name="Semaine").click()
        va.get_by_label("Commercial", exact=True).select_option(label="Tous les commerciaux")

        def de_la_semaine(lundi):
            return [r for r in c.tous("rdv").values() if r["statut"] != "annule" and lundi.isoformat() <= r["date"] <= (lundi + dt.timedelta(days=6)).isoformat()]
        # L'agenda s'ouvre sur le prochain rendez-vous : un vendredi ou un jour férié, c'est déjà la semaine d'après.
        cette = va.get_by_role("button", name="Cette semaine")
        if cette.count() and cette.is_visible():
            cette.click()
        expect(va.locator(".calendrier .bloc-heure")).to_have_count(len(de_la_semaine(SEMAINE)))
        va.get_by_role("button", name="Semaine suivante").click()
        lundi = SEMAINE + dt.timedelta(days=7)
        expect(va.locator(".calendrier .bloc-heure")).to_have_count(len(de_la_semaine(lundi)))
        # Une case vide ouvre la prise de rendez-vous, au bon jour et à la bonne heure.
        colonne = va.locator(".calendrier .jour-heures").nth(3)
        libre = next(h for h in range(8, 19) if not any(r["date"] == (lundi + dt.timedelta(days=3)).isoformat() and int(r["heure"][:2]) in (h - 1, h) for r in de_la_semaine(lundi)))
        debut = min([8] + [int(r["heure"][:2]) for r in de_la_semaine(lundi)])
        colonne.click(position={"x": 60, "y": (libre - debut) * 58 + 16})
        expect(dlg.get_by_label("Date", exact=True)).to_have_value((lundi + dt.timedelta(days=3)).isoformat())
        expect(dlg.get_by_label("Heure", exact=True)).to_have_value("%02d:00" % libre)
        dlg.get_by_role("button", name="Annuler").click()
        va.get_by_role("button", name="Cette semaine").click()
        print("Semaine : %d rendez-vous de toute l'équipe, à leur heure ; une case vide en ouvre un nouveau." % len(de_la_semaine(SEMAINE)))

        # 5. La liste par état, et les affaires avec leurs montants.
        sous.get_by_role("button", name="Liste").click()
        limite = (AUJ - dt.timedelta(days=180)).isoformat()
        etats = [etat_rdv(r) for r in rdvs().values() if r["date"] >= limite]
        filtres = va.get_by_role("group", name="État")
        for nom in ("Tous", "À noter", "Devis envoyé", "À relancer", "Vendu", "Sans suite", "Annulé ou absent"):
            attendu = len(etats) if nom == "Tous" else etats.count(nom)
            if attendu:
                assert nombre(filtres.get_by_role("button", name=re.compile("^" + nom)).locator(".compte").inner_text()) == attendu, (nom, attendu)
        filtres.get_by_role("button", name=re.compile("^Vendu")).click()
        expect(va.locator(".tableau-rdv tbody tr")).to_have_count(min(60, etats.count("Vendu")))
        cherche = c.tous("prospect")[vendu["prospectId"]]
        va.get_by_label("Chercher un rendez-vous").fill(cherche["dirigeant"])
        noms = {k: x["nom"] for k, x in c.tous("commercial").items()}

        def repond(r):
            t = simple(" ".join([r["titre"], r["ville"], r["prisPar"], noms[r["commercial"]], c.tous("prospect")[r["prospectId"]]["dirigeant"]]))
            return all(m in t for m in simple(cherche["dirigeant"]).split())
        trouves = [r for r in rdvs().values() if r["date"] >= limite and etat_rdv(r) == "Vendu" and repond(r)]
        assert 0 < len(trouves) < etats.count("Vendu")
        expect(va.locator(".tableau-rdv tbody tr")).to_have_count(len(trouves))
        va.get_by_label("Chercher un rendez-vous").fill("")

        sous.get_by_role("button", name="Affaires").click()
        recent = (AUJ - dt.timedelta(days=90)).isoformat()
        en_cours = [r for r in rdvs().values() if r.get("resultat") in ("devis", "relancer") and r["statut"] != "annule"]
        du_mois = [r for r in rdvs().values() if r.get("resultat") == "vendu" and local(r["resultatLe"]).strftime("%Y-%m") == AUJ.strftime("%Y-%m")]
        tuiles = va.locator(".tuiles .chiffre b")
        assert euros(tuiles.nth(0).inner_text()) == sum(r.get("montant") or 0 for r in en_cours), tuiles.nth(0).inner_text()
        assert euros(tuiles.nth(1).inner_text()) == sum(r.get("montant") or 0 for r in du_mois), tuiles.nth(1).inner_text()
        assert nombre(tuiles.nth(2).inner_text()) == sum(1 for r in en_cours if (r.get("relance") or "9") < AUJ.isoformat())
        colonne = lambda nom: va.get_by_role("region", name=nom, exact=True)  # noqa: E731
        a_noter = sorted(k for k, r in rdvs().items() if etat_rdv(r) == "À noter" and r["date"] >= recent)
        assert nombre(colonne("À noter").locator(".tete-affaires span").inner_text()) == len(a_noter)
        # Glisser une carte note le résultat, demande le montant, et s'annule en entier.
        cle = a_noter[0]
        siret = rdvs()[cle]["prospectId"]
        colonne("À noter").locator('[data-k="affaire:%s"]' % cle).drag_to(colonne("Vendu").locator(".tete-affaires"))
        dlg.get_by_label("Montant (euros)").fill("1230")
        dlg.get_by_role("button", name="Enregistrer").click()
        attendre(a, lambda: rdvs()[cle].get("resultat") == "vendu" and rdvs()[cle].get("montant") == 1230 and c.tous("etat")[siret]["statut"] == "client", "vente non partagée")
        expect(colonne("Vendu").locator('[data-k="affaire:%s"]' % cle)).to_be_visible()
        a.locator(".toast").get_by_role("button", name="Annuler").click()
        attendre(a, lambda: not rdvs()[cle].get("resultat") and rdvs()[cle].get("montant") is None and c.tous("etat")[siret]["statut"] == "rdv", "annulation incomplète")
        expect(colonne("À noter").locator('[data-k="affaire:%s"]' % cle)).to_be_visible()
        print("Liste et affaires : %d rendez-vous rangés par état, %s en cours, une vente glissée puis annulée." % (len(etats), tuiles.nth(0).inner_text()))

        # 6. Le rendez-vous étape par étape : tenu, devis, puis reporté ; le CRM redemande alors la saisie.
        colonne("À noter").locator('[data-k="affaire:%s"]' % cle).click()
        quoi = tiroir.get_by_role("group", name="Résultat du rendez-vous")
        expect(quoi).to_have_count(0)
        tiroir.get_by_role("group", name="État du rendez-vous").get_by_role("button", name="Tenu").click()
        quoi.get_by_role("button", name="Devis envoyé").click()
        tiroir.get_by_label("Montant (euros)").fill("870")
        tiroir.get_by_label("Montant (euros)").press("Tab")
        attendre(a, lambda: rdvs()[cle].get("resultat") == "devis" and rdvs()[cle].get("montant") == 870, "devis non partagé")
        assert rdvs()[cle]["relance"] == (AUJ + dt.timedelta(days=7)).isoformat(), rdvs()[cle]["relance"]
        assert rdvs()[cle]["crm"] is True
        # Confié à un autre commercial, il est de nouveau à saisir ; l'en-tête suit, et la liste déroulante garde le clavier.
        noms = {k: x["nom"] for k, x in c.tous("commercial").items()}
        nouveau = next(n for k, n in noms.items() if k != rdvs()[cle]["commercial"])
        tiroir.get_by_label("Commercial", exact=True).focus()
        tiroir.get_by_label("Commercial", exact=True).select_option(label=nouveau)
        expect(tiroir.locator(".entete-vue")).to_contain_text("avec " + nouveau)
        expect(a.locator(".toast", has_text="Confié à " + nouveau)).to_be_visible()
        attendre(a, lambda: rdvs()[cle]["crm"] is False and noms[rdvs()[cle]["commercial"]] == nouveau, "changement de commercial non partagé")
        expect(tiroir.get_by_label("Commercial", exact=True)).to_be_focused()
        tiroir.get_by_role("button", name="Marquer saisi").click()
        attendre(a, lambda: rdvs()[cle]["crm"] is True, "saisie dans le CRM non notée")
        tiroir.get_by_role("group", name="État du rendez-vous").get_by_role("button", name="Reporter").click()
        jour = AUJ + dt.timedelta(days=10)
        dlg.get_by_label("Nouvelle date").fill(jour.isoformat())
        dlg.get_by_label("Nouvelle heure").fill("14:30")
        dlg.get_by_role("button", name="Reporter", exact=True).click()
        attendre(a, lambda: rdvs()[cle]["date"] == jour.isoformat(), "report non partagé")
        r = rdvs()[cle]
        assert (r["heure"], r["statut"], r["resultat"], r["crm"], r["reports"]) == ("14:30", "prevu", "", False, 1), r
        expect(a.locator(".toast", has_text="Reporté")).to_contain_text("Pensez à le changer dans le CRM")
        tiroir.get_by_role("button", name="Fermer le détail").click()
        expect(sous.get_by_role("button", name=re.compile("^À saisir dans le CRM"))).to_contain_text("1")
        print("Rendez-vous : tenu, devis à relancer dans sept jours, puis reporté et de nouveau à saisir dans le CRM.")

        # 7. Les messages : à toute la BU, puis sur une entreprise ; seuls ceux que cela regarde ont une pastille.
        i = ouvrir(nav, faux, url, membres["Inès"]["mail"], mdp, erreurs, "Inès", **BUREAU)
        t = ouvrir(nav, faux, url, membres["Hugo"]["mail"], mdp, erreurs, "Hugo", **dict(p.devices["iPhone 13"]))
        pastille = lambda page, ident: page.locator(ident + " .compte-menu")  # noqa: E731
        expect(pastille(i, "#b-messages")).to_have_count(0)
        a.locator("#b-messages").click()
        expect(tiroir.locator('[data-k^="fil:"]')).to_have_count(1 + len(membres_equipes(faux)))
        tiroir.locator('[data-k="fil:bu"]').click()
        tiroir.get_by_label("Votre message", exact=True).fill("Réunion en visio à 14 h")
        a.keyboard.press("Enter")
        expect(tiroir.locator(".message.moi")).to_contain_text("Réunion en visio à 14 h")
        expect(pastille(i, "#b-messages")).to_have_text("1", timeout=15000)
        expect(i.locator(".toast", has_text="Réunion en visio à 14 h")).to_be_visible()
        expect(t.locator("#b-menu")).to_have_attribute("data-neuf", "oui", timeout=15000)
        i.locator("#b-messages").click()
        i.locator('#sous-vue [data-k="fil:bu"]').click()
        expect(i.locator("#sous-vue .message")).to_contain_text("Serhat")
        expect(pastille(i, "#b-messages")).to_have_count(0)
        # Sur téléphone, les messages se lisent depuis le menu.
        t.locator("#b-menu").click()
        t.get_by_role("menuitem", name="Messages (1)").click()
        t.locator('#sous-vue [data-k="fil:bu"]').click()
        expect(t.locator("#sous-vue .message")).to_contain_text("Réunion en visio à 14 h")
        t.locator("#sous-vue").get_by_role("button", name="Retour").click()
        expect(t.locator("#b-menu")).not_to_have_attribute("data-neuf", "oui")
        # Un mot sur une entreprise, pour Hugo : Serhat n'est pas dérangé, mais il le retrouve sur la fiche.
        chercher(i, neuf)
        i.locator("#sous-vue").get_by_role("button", name=re.compile("^Échanges")).click()
        i.locator("#sous-vue").get_by_role("group", name="Prévenir").get_by_role("button", name="Hugo").click()
        i.locator("#sous-vue").get_by_label("Votre message", exact=True).fill("Le gérant passe au magasin jeudi")
        i.locator("#sous-vue").get_by_role("button", name="Envoyer").click()
        expect(t.locator("#b-menu")).to_have_attribute("data-neuf", "oui", timeout=15000)
        attendre(a, lambda: len(c.tous("message")) == 2, "message non partagé")
        a.wait_for_timeout(2500)
        expect(pastille(a, "#b-messages")).to_have_count(0)
        chercher(a, neuf)
        tiroir.get_by_role("button", name=re.compile("^Échanges")).click()
        expect(tiroir.locator(".message")).to_contain_text("Le gérant passe au magasin jeudi")
        expect(tiroir.locator(".message")).to_contain_text("Prévenu : Hugo")
        # Hugo répond ; Inès, qui a ouvert le fil, le voit. Il efface ensuite sa réponse chez tout le monde.
        i.locator("#sous-vue").get_by_role("button", name="Fermer le détail").click()
        nouveau = t.locator('#sous-vue [data-k="fil:p:%s"]' % neuf)   # il était resté sur ses messages : le fil y arrive
        expect(nouveau.locator(".nombre")).to_have_text("1")
        nouveau.click()
        t.locator("#sous-vue").get_by_label("Votre message", exact=True).fill("Vu, je passerai jeudi matin")
        t.locator("#sous-vue").get_by_role("button", name="Envoyer").click()
        expect(pastille(i, "#b-messages")).to_have_text("1", timeout=15000)
        expect(tiroir.locator(".message")).to_have_count(2, timeout=15000)
        t.locator("#sous-vue").get_by_role("button", name="Supprimer ce message").click()
        expect(tiroir.locator(".message")).to_have_count(1, timeout=15000)
        expect(pastille(i, "#b-messages")).to_have_count(0)
        tiroir.get_by_role("button", name="Fermer le détail").click()
        print("Messages : la BU, une entreprise, la personne prévenue, la réponse, la suppression ; pas de pastille pour les autres.")

        # 8. Les notifications : un rendez-vous pris pour Hugo le prévient, et lui seul.
        assert t.locator("#b-menu").get_attribute("data-neuf") is None
        i.locator("#o-agenda").click()
        i.locator("#v-agenda").get_by_role("group", name="Vue de l'agenda").get_by_role("button", name="Semaine").click()
        i.locator("#v-agenda").get_by_role("button", name="Rendez-vous", exact=True).click()
        dli = i.locator("#dialogue")
        dli.get_by_label("Avec qui").fill(c.tous("prospect")[neuf]["siren"])
        dli.locator("button", has_text=re.compile(re.escape(c.tous("prospect")[neuf]["ville"]), re.I)).first.click()
        dli.get_by_label("Commercial", exact=True).select_option(label="Hugo")
        dli.get_by_label("Date", exact=True).fill(jour.isoformat())
        dli.get_by_label("Heure", exact=True).fill("08:30")
        dli.get_by_role("button", name="Enregistrer le rendez-vous").click()
        expect(t.locator("#b-menu")).to_have_attribute("data-neuf", "oui", timeout=15000)
        for _ in range(2):                                             # de la fiche aux messages, puis à la page du jour
            t.locator("#sous-vue").get_by_role("button", name="Retour").click()
        t.locator("#b-menu").click()
        t.get_by_role("menuitem", name="Notifications (1)").click()
        premiere = t.locator("#sous-vue .notif").first
        expect(premiere).to_contain_text("Inès vous a pris un rendez-vous")
        expect(premiere).to_have_class(re.compile("neuve"))
        premiere.click()
        expect(t.locator("#sous-vue").get_by_role("group", name="État du rendez-vous")).to_be_visible()
        expect(t.locator("#b-menu")).not_to_have_attribute("data-neuf", "oui")
        assert pastille(a, "#b-notifs").count() == 0
        print("Notifications : Hugo est prévenu du rendez-vous pris pour lui, personne d'autre.")

        # 8 bis. Ce que Hugo a lu sur son téléphone n'est plus à lire sur son ordinateur ; le suivant s'annonce sur les deux.
        eq.envoye(t)
        o = ouvrir(nav, faux, url, membres["Hugo"]["mail"], mdp, erreurs, "Hugo, ordinateur", **BUREAU)
        expect(o.locator("#b-notifs")).to_be_visible(timeout=15000)
        attendre(o, lambda: o.locator("#titre-espace").inner_text().endswith("Hugo"), "l'ordinateur de Hugo n'est pas ouvert")
        o.wait_for_timeout(1500)
        assert pastille(o, "#b-notifs").count() == 0 and pastille(o, "#b-messages").count() == 0
        a.locator("#o-agenda").click()
        va.get_by_role("group", name="Vue de l'agenda").get_by_role("button", name="Semaine").click()
        va.get_by_role("button", name="Rendez-vous", exact=True).click()
        autre = next(k for k, x in c.tous("prospect").items() if k not in c.tous("etat") and x["tel"] and k != neuf)
        dlg.get_by_label("Avec qui").fill(c.tous("prospect")[autre]["siren"])
        dlg.locator("button", has_text=re.compile(re.escape(c.tous("prospect")[autre]["ville"]), re.I)).first.click()
        dlg.get_by_label("Commercial", exact=True).select_option(label="Hugo")
        dlg.get_by_label("Date", exact=True).fill(jour.isoformat())
        dlg.get_by_label("Heure", exact=True).fill("17:00")
        dlg.get_by_role("button", name="Enregistrer le rendez-vous").click()
        annonce = o.locator(".toast", has_text="Serhat vous a pris un rendez-vous")
        expect(annonce).to_be_visible(timeout=15000)
        expect(pastille(o, "#b-notifs")).to_have_text("1")
        expect(t.locator("#b-menu")).to_have_attribute("data-neuf", "oui", timeout=15000)
        annonce.get_by_role("button", name="Voir").click()
        expect(o.locator("#sous-vue").get_by_role("group", name="État du rendez-vous")).to_be_visible()
        expect(pastille(o, "#b-notifs")).to_have_count(0)
        expect(t.locator("#b-menu")).not_to_have_attribute("data-neuf", "oui", timeout=15000)
        # Un message écrit sans réseau arrive après la lecture de plus récents que lui : il reste à lire.
        o.keyboard.press("Escape")
        o.locator("#b-messages").click()
        o.locator('#sous-vue [data-k="fil:bu"]').click()
        expect(o.locator("#sous-vue .message")).to_have_count(1)
        o.locator("#sous-vue").get_by_role("button", name="Fermer le détail").click()
        ancien = dt.datetime.fromisoformat(max(x["le"] for x in c.tous("message").values()).replace("Z", "+00:00")) - dt.timedelta(minutes=5)
        faux.poser(faux.demo["espace"], "message", "m-hors-reseau", {"le": demo.iso(ancien), "uid": membres["Yanis"]["uid"], "par": "Yanis", "texte": "Écrit dans le parking, sans réseau", "fil": "bu", "a": []}, membres["Yanis"]["uid"])
        expect(pastille(o, "#b-messages")).to_have_text("1", timeout=15000)
        o.locator("#b-messages").click()
        o.locator('#sous-vue [data-k="fil:bu"]').click()
        expect(o.locator("#sous-vue .message").first).to_contain_text("Écrit dans le parking")
        expect(pastille(o, "#b-messages")).to_have_count(0)
        o.context.close()
        print("Lu une fois, lu partout ; un message parti tard n'échappe à personne.")

        # 9. Le pilotage d'un mois choisi, ou entre deux dates, recompté.
        a.locator("#o-pilotage").click()
        vpi = a.locator("#v-pilotage")

        def tuile(nom):
            return nombre(vpi.locator(".tuiles .tuile", has=a.locator("span", has_text=re.compile("^" + nom))).first.locator("b").inner_text())

        def verifier(de, au):
            dans = lambda x: de <= local(x).date() <= au  # noqa: E731
            appels = [x for x in c.tous("appel").values() if dans(x["le"])]
            pris = [r for r in rdvs().values() if r["source"] in ("phoning", "manuel") and dans(r["creeLe"])]
            attendre(a, lambda: tuile("Appels") == len(appels), "appels du %s au %s : %s au lieu de %s" % (de, au, tuile("Appels"), len(appels)))
            assert tuile("Rendez-vous pris") == len(pris), (tuile("Rendez-vous pris"), len(pris))
            etapes = [nombre(x) for x in vpi.locator("#bloc-entonnoir .ruban-tete b").all_inner_texts()]
            appelees = {x["prospect"] for x in appels}
            jointes = {x["prospect"] for x in appels if x["issue"] != "injoignable"}
            assert etapes[:3] == [len(appelees), len(jointes), len(pris)], (etapes, len(appelees), len(jointes), len(pris))
            return len(appels)
        dernier = AUJ.replace(day=1) - dt.timedelta(days=1)
        vpi.get_by_label("Par mois ou dates libres").select_option("mois:" + dernier.strftime("%Y-%m"))
        n = verifier(dernier.replace(day=1), dernier)
        vpi.get_by_label("Par mois ou dates libres").select_option("libre")
        de, au = AUJ - dt.timedelta(days=20), AUJ - dt.timedelta(days=6)
        vpi.locator(".dates-libres input").nth(0).fill(de.isoformat())
        vpi.locator(".dates-libres input").nth(1).fill(au.isoformat())
        m = verifier(de, au)
        print("Pilotage : %d appels le mois dernier, %d du %s au %s ; le ruban compte juste." % (n, m, de.strftime("%d/%m"), au.strftime("%d/%m")))

        premiers_jours(nav, url, erreurs)

        assert not base.EXTERNES, base.EXTERNES[:5]
        assert not faux.refus_encadrement, faux.refus_encadrement
        graves = [e for e in erreurs if "Failed to load resource" not in e]
        assert not graves, graves[:5]
        nav.close()
    print("Gonyali : menu, fiche, agenda, affaires, messages, notifications et périodes OK.")


def premiers_jours(nav, url, erreurs):
    """Un espace où personne n'a encore appelé : les pages disent ce qui manque, sans taux inventé ni « 0 % » de rien."""
    faux = eq.FauxSupabase()
    mail, mdp, membres = demo.remplir(faux)
    auj = AUJ.isoformat()
    ancien = min((k for k in faux.objets if k[1] == "appel"), key=lambda k: faux.objets[k]["donnees"]["le"])
    le_plus_vieux = faux.objets[ancien]
    for cle, x in list(faux.objets.items()):
        d = x["donnees"]
        if cle[1] in ("appel", "etat", "objectif", "territoire", "vue") or (cle[1] == "rdv" and (d["date"] < auj or d["statut"] != "prevu" or d["type"] != "rdv")):
            del faux.objets[cle]
    # Un commercial a deux rendez-vous tard ce soir : la carte noire montre le premier, la liste l'autre.
    c = Compte(faux)
    hugo = next(k for k, v in c.tous("commercial").items() if v["nom"] == "Hugo")
    siens = [r for r in c.tous("rdv").values() if r["commercial"] == hugo]
    assert len(siens) >= 2, siens
    for r, (jour, heure) in zip(siens, [(auj, "22:30"), (auj, "23:30")] + [((AUJ + dt.timedelta(days=7)).isoformat(), "10:00")] * len(siens)):
        r.update(date=jour, heure=heure, duree=60)
    propre = lambda t: t.replace("\u00a0", " ").replace("\u202f", " ")  # noqa: E731
    faute = re.compile(r"(?<![\d,.] )(?<![\d,.])0 (?:appels|appelés|joints|rappels|affaires|ventes|relances|prospects|devis et)\b|(?<![\d,.])0 %|NaN|undefined")

    def lire(page, ou):
        texte = propre(page.locator("#v-" + ou).inner_text()) + " " + propre(page.locator("#sous-titre-espace").inner_text() if page.locator("#sous-titre-espace").is_visible() else "")
        assert not faute.search(texte), (ou, faute.search(texte).group(0), texte[:400])
        return texte
    a = ouvrir(nav, faux, url, mail, mdp, erreurs, "Serhat, premiers jours", **BUREAU)
    va = a.locator("#v-aujourdhui")
    # Les premiers gestes, dans l'ordre, à la place d'un « tout est à jour » : la plus grande file, puis l'objectif.
    pas = va.locator(".ma-journee .etape-jour")
    campagne = pas.filter(has_text="Commencer la campagne")
    expect(campagne).to_be_visible(timeout=15000)
    assert nombre(campagne.locator(".nombre").inner_text()) == max(len(x["ids"]) for x in c.tous("campagne").values()), campagne.inner_text()
    expect(pas.filter(has_text="Fixer l’objectif du mois")).to_be_visible()
    expect(pas.filter(has_text="Inviter ceux qui appellent")).to_have_count(0)   # trois téléprospecteurs sont déjà là
    assert va.locator('[data-constat="dormante"], [data-constat="arret"]').count() == 0, "des reproches avant le premier appel"
    lire(a, "aujourdhui")
    a.locator("#o-phoning").click()
    expect(a.locator("#v-phoning .campagne").first).to_contain_text("Pas encore commencée")
    assert "Aucun appel aujourd" in lire(a, "phoning")
    a.locator("#o-pilotage").click()
    vpi = a.locator("#v-pilotage")
    taux = vpi.locator(".tuiles .tuile", has=a.locator("span", has_text="Taux de réponse"))
    expect(taux).to_contain_text("aucun appel sur la période")
    pris = [r for r in c.tous("rdv").values() if r["source"] in ("phoning", "manuel") and local(r["creeLe"]).date() > AUJ - dt.timedelta(days=30)]
    etapes = vpi.locator("#bloc-entonnoir .ruban-tete b")
    expect(etapes).to_have_text(["0", "0", str(len(pris)), "0", "0"])
    expect(vpi.locator("#bloc-entonnoir")).to_contain_text("%d encore à venir" % len(pris))
    assert vpi.locator("#bloc-entonnoir .graphique").count() == 0, "un ruban sans aucun appel"
    lire(a, "pilotage")
    a.locator("#o-agenda").click()
    a.locator("#s-agenda").get_by_role("button", name="Affaires").click()
    expect(a.locator("#v-agenda .tuiles")).to_contain_text("aucune affaire")
    lire(a, "agenda")
    a.context.close()
    # Qui appelle lit son objectif du jour ; qui visite, son prochain rendez-vous puis les autres, jamais deux fois le même.
    i = ouvrir(nav, faux, url, membres["Inès"]["mail"], mdp, erreurs, "Inès, premiers jours", **BUREAU)
    vises = max(x.get("objectifAppels") or 0 for x in c.tous("campagne").values() if "Inès" in x["appelants"])
    expect(i.locator("#v-aujourdhui .instant")).to_contain_text("%d appels à passer aujourd" % vises)
    lire(i, "aujourdhui")
    i.context.close()
    h = ouvrir(nav, faux, url, membres["Hugo"]["mail"], mdp, erreurs, "Hugo, premiers jours", **BUREAU)
    vh = h.locator("#v-aujourdhui")
    expect(vh.locator(".instant .instant-chiffre")).to_have_text("22 h 30")
    autres = vh.locator(".grille-jour > .large .bloc", has=h.locator(".rdv-jour"))
    expect(autres.locator(".titre-bloc")).to_have_text("1 autre rendez-vous aujourd’hui")
    expect(autres.locator(".heure-rdv")).to_have_text(["23 h 30"])
    lire(h, "aujourdhui")
    h.context.close()
    # Un appel ancien, puis plus rien : une seule phrase le dit, avec le nombre qui attend, pas une par agence.
    faux.objets[ancien] = le_plus_vieux
    assert dt.datetime.now().astimezone() - local(le_plus_vieux["donnees"]["le"]) > dt.timedelta(days=15), le_plus_vieux["donnees"]["le"]
    a = ouvrir(nav, faux, url, mail, mdp, erreurs, "Serhat, appels arrêtés", **BUREAU)
    va = a.locator("#v-aujourdhui")
    arret = va.locator('[data-constat="arret"]')
    expect(arret).to_contain_text("Aucun appel depuis deux semaines", timeout=15000)
    attendent = sum(1 for k, x in c.tous("prospect").items() if x.get("tel") and k != le_plus_vieux["donnees"]["prospect"])
    assert nombre(re.search(r"([\d ]+) prospects avec téléphone", propre(arret.inner_text())).group(1)) == attendent, (arret.inner_text(), attendent)
    assert va.locator('[data-constat="dormante"]').count() == 0, "une phrase par agence alors que personne n'appelle"
    expect(va.locator(".etape-jour", has_text="Commencer la campagne")).to_have_count(0)
    a.context.close()
    # Personne pour appeler : l'invitation s'ouvre sur le lien, même au téléphone, et le dialogue suivant s'ouvre en haut.
    del faux.objets[ancien]
    for nom in ("Inès", "Nathan", "Lina"):
        del faux.membres[(faux.demo["espace"], membres[nom]["uid"])]
    t = ouvrir(nav, faux, url, mail, mdp, erreurs, "Serhat, au téléphone", **eq.nav_devices["iPhone 13"])
    base.deplier(t, True)
    t.locator("#v-aujourdhui .etape-jour", has_text="Inviter ceux qui appellent").click()
    dlg = t.locator("#dialogue")
    lien = dlg.get_by_role("button", name="Copier le lien d’invitation")
    expect(lien).to_be_focused()
    boite, haut = lien.bounding_box(), t.viewport_size["height"]
    assert 0 < boite["y"] < haut - 40, (boite, haut)
    assert dlg.evaluate("(d) => d.scrollTop") > 0
    t.keyboard.press("Escape")
    expect(dlg).to_be_hidden()
    t.locator("#v-aujourdhui .etape-jour", has_text="Fixer l’objectif du mois").click()
    expect(dlg.get_by_role("heading", name=re.compile("^Objectifs"))).to_be_visible()
    assert dlg.evaluate("(d) => d.scrollTop") == 0, "le dialogue s'ouvre au milieu"
    t.context.close()
    assert not faux.refus_encadrement, faux.refus_encadrement
    print("Premiers jours : les premiers gestes au lieu de zéros, aucun taux inventé, une seule phrase quand les appels s'arrêtent.")


def membres_equipes(faux):
    return faux.espaces[faux.demo["espace"]]["equipes"]


if __name__ == "__main__":
    main()
