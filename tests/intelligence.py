"""La page du jour, les conseils, le pilotage, la densité et le terrain, sur une équipe fictive : quatre agences, neuf personnes,
2 270 prospects, dix semaines d'appels (tests/jeu_demo.py). Chaque chiffre lu à l'écran est recompté ici depuis les données du
serveur simulé ; les services extérieurs sont simulés, aucun appel ne sort.
Lancer depuis la racine du dépôt : python3 tests/intelligence.py
"""
import datetime as dt
import pathlib
import re
import sys

ARGS, sys.argv = sys.argv[1:], sys.argv[:1]
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import jeu_demo as demo  # noqa: E402  (il règle le fuseau horaire avant tout calcul de date)
import equipe as eq  # noqa: E402
import parcours as base  # noqa: E402
from playwright.sync_api import expect, sync_playwright  # noqa: E402

BUREAU = {"viewport": {"width": 1440, "height": 900}}
CAEN = (49.1840, -0.3690)


def nombre(texte):
    """« 2 216 » ou « 2216 » : le premier nombre d'un texte, quelle que soit l'espace des milliers."""
    m = re.search(r"\d[\d\s]*", texte.replace("\u202f", " ").replace("\u00a0", " "))
    return int(re.sub(r"\s", "", m.group(0))) if m else None


def local(iso):
    return dt.datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone()


def attendre(page, fn, message, essais=60):
    for _ in range(essais):
        if fn():
            return
        page.wait_for_timeout(250)
    raise AssertionError(message)


def positions(x):
    """Tous les nombres à virgule d'un objet, où qu'ils soient."""
    if isinstance(x, dict):
        return [n for v in x.values() for n in positions(v)]
    if isinstance(x, (list, tuple, set)):
        return [n for v in x for n in positions(v)]
    return [x] if isinstance(x, float) else []


class Compte:
    """Les mêmes comptes que l'outil, refaits depuis le serveur simulé."""
    def __init__(self, faux):
        self.faux, self.esp = faux, faux.demo["espace"]

    def tous(self, genre):
        return {k[2]: x["donnees"] for k, x in self.faux.objets.items() if k[0] == self.esp and k[1] == genre and not x["donnees"].get("_supprime")}

    def pris(self, mois=None, equipe=None):
        uids = {m["uid"] for m in self.faux.demo["membres"].values() if m["equipe"] == equipe} if equipe else None
        n = 0
        for r in self.tous("rdv").values():
            if r["type"] != "rdv" or r["source"] not in ("phoning", "manuel") or (mois and local(r["creeLe"]).strftime("%Y-%m") != mois):
                continue
            if uids is None or self.faux.demo["membres"][r["prisPar"]]["uid"] in uids:
                n += 1
        return n


def ouvrir(nav, faux, url, mail, mdp, erreurs, nom, **options):
    options.pop("default_browser_type", None)
    ctx = nav.new_context(locale="fr-FR", timezone_id="Europe/Paris", accept_downloads=True, service_workers="block", permissions=["geolocation"], geolocation={"latitude": CAEN[0], "longitude": CAEN[1]}, **options)
    ctx.route("**/*", base.router)
    ctx.route("https://recherche-entreprises.api.gouv.fr/**", demo.annuaire)
    eq.brancher(ctx, faux)
    page = ctx.new_page()
    eq.surveiller(page, erreurs, nom)
    demo.se_connecter(page, url, mail, mdp)
    return page


def main():
    serveur = base.serveur()
    url = "http://127.0.0.1:%d/index.html" % serveur.server_address[1]
    faux = eq.FauxSupabase()
    mail, mdp, membres = demo.remplir(faux)
    jour_visites = demo.jour_de_visites(faux)
    c, mois, erreurs = Compte(faux), dt.date.today().strftime("%Y-%m"), []
    equipes = faux.demo["equipes"]
    with sync_playwright() as p:
        eq.nav_devices.update(p.devices)
        nav = p.chromium.launch()

        # ---------- La direction ----------
        a = ouvrir(nav, faux, url, mail, mdp, erreurs, "Serhat", **BUREAU)
        va, dlg = a.locator("#v-aujourdhui"), a.locator("#dialogue")
        # 1. La journée s'ouvre sur l'essentiel : le mois face à l'objectif, avec le vrai compte.
        expect(a.locator("#o-aujourdhui")).to_have_attribute("aria-current", "page")
        instant = va.locator(".instant")
        expect(instant).to_contain_text("Rendez-vous pris en")
        expect(instant.locator(".sur")).to_contain_text("sur 64 visés")
        assert nombre(instant.locator(".instant-chiffre").inner_text()) == c.pris(mois), (instant.locator(".instant-chiffre").inner_text(), c.pris(mois))
        # 2. Un métier porteur, avec les taux constatés : la moyenne annoncée est celle des appels du serveur.
        appels = c.tous("appel").values()
        moyenne = 100 * sum(1 for x in appels if x["issue"] == "rdv") / len(appels)
        constat = va.locator('[data-constat="porteur"]')
        expect(constat).to_be_visible(timeout=15000)
        dit = re.search(r"([\d,]+) rendez-vous pour 100 appels, contre ([\d,]+) en moyenne", constat.inner_text().replace("\u00a0", " "))
        assert dit and abs(float(dit.group(2).replace(",", ".")) - moyenne) < .51, (constat.inner_text(), moyenne)
        assert float(dit.group(1).replace(",", ".")) > moyenne
        print("Page du jour de la direction : %d rendez-vous, objectif et métier porteur justes." % c.pris(mois))

        # 3. L'objectif d'une agence change : la somme suit, et le serveur l'a.
        instant.get_by_role("button", name="Objectifs").click()
        champ = dlg.get_by_label("Rendez-vous à prendre : Caen")
        expect(champ).to_have_value("26")
        champ.fill("40")
        expect(dlg).to_contain_text("Somme des équipes : 78 rendez-vous")
        dlg.get_by_role("button", name="Enregistrer").click()
        expect(va.locator(".instant .sur")).to_contain_text("sur 78 visés")
        eq.envoye(a)
        attendre(a, lambda: c.tous("objectif")[mois + "|eq:" + equipes["Caen"]]["rdv"] == 40, "objectif non partagé")
        # Une agence touchée devient le périmètre : le titre, le compte et l'objectif sont les siens.
        va.locator('[data-k="agence:%s"]' % equipes["Caen"]).click()
        expect(va.locator(".instant")).to_contain_text("Caen")
        expect(va.locator(".instant .sur")).to_contain_text("sur 40 visés")
        assert nombre(va.locator(".instant .instant-chiffre").inner_text()) == c.pris(mois, "Caen")
        a.locator("#tete-perimetre select").select_option(index=0)
        expect(va.locator(".instant .sur")).to_contain_text("sur 78 visés")
        print("Objectifs : partagés, additionnés, et suivis agence par agence.")

        # 4. Le pilotage : les comptes de chaque période, une personne, et jamais de taux d'annulation.
        a.locator("#o-pilotage").click()
        vp = a.locator("#v-pilotage")
        tuile = lambda t: nombre(vp.locator(".tuile", has_text=t).first.locator("b").inner_text())  # noqa: E731
        for periode, jours in (("7 jours", 7), ("30 jours", 30), ("Tout", None)):
            vp.get_by_role("button", name=periode, exact=True).click()
            debut = dt.date.today() - dt.timedelta(days=jours - 1) if jours else dt.date.min
            attendu = sum(1 for x in appels if local(x["le"]).date() >= debut)
            assert tuile("Appels") == attendu, (periode, tuile("Appels"), attendu)
        vp.get_by_label("De qui").select_option("Inès")
        assert tuile("Appels") == sum(1 for x in appels if x["par"] == "Inès")
        vp.get_by_label("De qui").select_option("")
        for bloc in ("bloc-jours", "bloc-marche", "bloc-heures", "bloc-entonnoir", "bloc-appelants", "bloc-commerciaux", "bloc-campagnes"):
            expect(vp.locator("#" + bloc)).to_be_visible()
        texte = vp.inner_text().lower()
        assert "annul" not in texte, texte[max(0, texte.index("annul") - 80):][:160]
        marche = vp.locator("#bloc-marche")
        marche.get_by_role("button", name="Ancienneté").click()
        expect(marche.locator(".retenir")).to_contain_text("Moins de 3 mois d")
        # Les jeunes entreprises en tête : la régularité cachée dans les données ressort, avec son vrai taux.
        jeunes = [x for x in appels if (local(x["le"]) - dt.datetime.fromisoformat(c.tous("prospect")[x["prospect"]]["creation"]).astimezone()).total_seconds() / 2629800 < 3]
        taux = 100 * sum(1 for x in jeunes if x["issue"] == "rdv") / len(jeunes)
        lu = float(re.search(r"Moins de 3 mois d.existence : ([\d,]+)", marche.locator(".retenir").inner_text().replace("\u00a0", " ")).group(1).replace(",", "."))
        assert abs(lu - taux) < .51, (lu, taux)
        marche.get_by_role("button", name="Essai").click()
        expect(marche).to_contain_text("Premier appel")
        expect(marche).to_contain_text("Rappel convenu")
        marche.get_by_text("Voir en tableau").click()
        expect(marche.locator("details table")).to_be_visible()
        expect(vp.locator("#bloc-heures .retenir")).to_contain_text(re.compile(r"les restaurants entre|On joint le mieux"))
        # Au survol, le détail d'un jour.
        jours_ = vp.locator("#bloc-jours svg").first
        jours_.evaluate("(e) => e.scrollIntoView({ block: 'center' })")
        a.wait_for_timeout(400)          # la bulle se cache pendant un défilement
        boite = jours_.bounding_box()
        a.mouse.move(boite["x"] + boite["width"] * .5, boite["y"] + boite["height"] * .3, steps=3)
        expect(a.locator(".bulle-graphique")).to_be_visible()
        with a.expect_download() as d:
            vp.get_by_role("button", name="Exporter le pilotage").click()
        assert {"Synthèse", "Appelants", "Commerciaux", "Appels", "Rendez-vous"} <= set(base.lire_xlsx(d.value.path()).sheetnames)
        print("Pilotage : périodes, personne, segments, survol et export justes, sans taux d'annulation.")

        # 5. La densité : l'hexagone touché devient la zone, et la liste contient exactement ses prospects.
        a.locator("#o-prospects").click()
        a.locator("#b-densite").click()
        expect(a.locator("#b-densite")).to_have_attribute("aria-pressed", "true")
        expect(a.locator("#legende select")).to_be_visible()
        a.wait_for_timeout(600)
        mieux = (0, 0, 0)
        for y in range(120, 780, 44):
            for x in range(580, 1400, 40):
                a.mouse.move(x, y)
                t = a.evaluate("() => { const b = document.querySelector('.bulle-graphique'); return b && !b.hidden ? b.innerText : ''; }")
                n = nombre(t) if "prospect" in t else 0
                if n and n > mieux[0]:
                    mieux = (n, x, y)
        assert mieux[0] > 20, mieux
        a.mouse.click(mieux[1], mieux[2])
        expect(a.locator("#v-prospects")).to_contain_text(re.compile(r"l.hexagone choisi"))
        # Le grand nombre défile jusqu'à sa valeur : son étiquette, elle, est déjà juste.
        attendre(a, lambda: nombre(a.locator("#v-prospects .grand-chiffre [aria-label]").first.get_attribute("aria-label")) == mieux[0], "liste et hexagone ne disent pas le même nombre : %s" % (mieux,))
        expect(a.locator(".bulle-graphique")).to_be_hidden()
        a.locator("#legende select").select_option("rdv")
        expect(a.locator("#legende")).to_contain_text("Rendez-vous pris")
        a.locator("#reglage-zone").get_by_role("button", name="Effacer").click()
        a.locator("#b-densite").click()
        expect(a.locator("#legende")).to_contain_text("RDV pris")
        print("Densité : %d prospects dans l'hexagone choisi, autant dans la liste." % mieux[0])

        # 6. L'annuaire : la fiche se complète, et l'équipe en profite.
        a.locator("#v-prospects .rang").nth(1).click()
        fiche = a.locator("#sous-vue")
        nom = fiche.locator("h2").inner_text()
        fiche.get_by_role("button", name="Entreprise", exact=True).click()
        fiche.get_by_role("button", name=re.compile("Compléter avec l.annuaire")).click()
        expect(fiche.locator(".annuaire")).to_contain_text("Irène Orvault, présidente")
        expect(fiche.locator(".annuaire")).to_contain_text("468 k€ en 2025, résultat 31 k€")
        eq.envoye(a)
        attendre(a, lambda: any(x.get("annuaire") for x in c.tous("prospect").values()), "annuaire non partagé")
        fiche.get_by_role("button", name="Retour").click()
        print("Annuaire : « %s » complétée une fois pour toute l'équipe." % nom)

        # ---------- La téléprospection ----------
        b = ouvrir(nav, faux, url, membres["Inès"]["mail"], mdp, erreurs, "Inès", **BUREAU)
        vb = b.locator("#v-aujourdhui")
        expect(vb.locator(".instant")).to_contain_text("Vos appels du jour")
        faits = sum(1 for x in c.tous("appel").values() if x["par"] == "Inès" and local(x["le"]).date() == dt.date.today())
        assert nombre(vb.locator(".instant svg text, .instant .instant-chiffre").first.text_content()) == faits
        assert vb.get_by_role("button", name="Objectifs").count() == 0 and vb.locator('[data-constat="rythme"]').count() == 0
        expect(vb.get_by_text("Les prochains à appeler")).to_be_visible()
        # Un appel sans réponse : l'entreprise ne revient pas dans la file du jour, et le compte avance.
        vb.locator(".instant .btn-plein").click()
        appels_b = b.locator("#appels")
        titre = appels_b.locator("h2").inner_text()
        expect(appels_b.locator(".conseil")).to_be_visible()
        appels_b.locator('button[data-issue="injoignable"]').click()
        expect(appels_b.locator("h2")).not_to_have_text(titre)
        appels_b.get_by_role("button", name="Quitter").click()
        assert nombre(vb.locator(".instant svg text, .instant .instant-chiffre").first.text_content()) == faits + 1
        assert titre not in vb.inner_text().split("Les prochains à appeler")[1].split("En direct")[0]
        print("Page du jour d'un appelant : son compte, sa file, et pas deux fois la même entreprise le même jour.")

        # ---------- L'encadrement d'une seule agence ----------
        m = ouvrir(nav, faux, url, membres["Mathilde"]["mail"], mdp, erreurs, "Mathilde", **BUREAU)
        vm = m.locator("#v-aujourdhui")
        expect(vm.locator(".instant .sur")).to_contain_text("sur 40 visés")
        vm.locator(".instant").get_by_role("button", name="Objectifs").click()
        expect(m.locator("#dialogue").get_by_label(re.compile("Rendez-vous à prendre"))).to_have_count(1)
        m.locator("#dialogue").get_by_role("button", name="Annuler").click()
        m.context.close()
        print("Une manager règle l'objectif de son agence, et d'elle seule.")

        # ---------- Le terrain, au téléphone ----------
        h = ouvrir(nav, faux, url, membres["Hugo"]["mail"], mdp, erreurs, "Hugo", **dict(p.devices["iPhone 13"]))
        vh = h.locator("#v-aujourdhui")
        base.deplier(h, True)
        expect(vh.locator(".instant")).to_contain_text("Prochain rendez-vous")
        vh.locator('[data-k="terrain"]').click()
        sv = h.locator("#sous-vue")
        expect(sv.get_by_role("heading", name="Autour de moi")).to_be_visible()
        expect(sv.locator('[data-k^="terrain:"]').first).to_be_visible(timeout=15000)
        premier = sv.locator('[data-k^="terrain:"]').first.get_attribute("data-k").split(":", 1)[1]
        sv.get_by_role("button", name="Noter la visite").first.click()
        sv.get_by_role("button", name="À revoir").click()
        eq.envoye(h)
        attendre(h, lambda: c.tous("etat").get(premier, {}).get("statut") == "rappeler", "visite non partagée")
        visite = [r for r in c.tous("rdv").values() if r.get("source") == "terrain"]
        assert len(visite) == 1 and visite[0]["type"] == "visite" and visite[0]["commercial"] == "v-hugo" and visite[0]["prospectId"] == premier, visite
        expect(sv.locator('[data-k="terrain:%s"]' % premier)).to_have_count(0)
        # La position ne quitte jamais l'appareil : ni dans les objets partagés, ni dans le profil.
        assert not [k for k, x in faux.objets.items() if CAEN[0] in positions(x["donnees"]) or CAEN[1] in positions(x["donnees"])]
        assert CAEN[0] not in positions(list(faux.membres.values()))
        sv.get_by_role("button", name="Retour").click()
        # Une journée en zigzag se remet dans l'ordre ; le rendez-vous garde son heure.
        h.locator("#o-agenda").click()
        base.deplier(h, True)
        vg = h.locator("#v-agenda")
        vg.get_by_label("Aller à une autre date").fill(jour_visites.isoformat())
        expect(vg.locator(".conseil")).to_contain_text(re.compile(r"de route en moins avec un autre ordre"))
        vg.locator(".conseil").get_by_role("button", name="Voir").click()
        h.locator("#dialogue").get_by_role("button", name="Appliquer").click()
        expect(h.locator(".toast", has_text="Journée réorganisée")).to_be_visible()
        eq.envoye(h)
        du_jour = lambda: {k: r["heure"] for k, r in c.tous("rdv").items() if k.startswith("visite-")}  # noqa: E731
        attendre(h, lambda: du_jour() != {"visite-0": "09:00", "visite-1": "10:00", "visite-2": "11:00", "visite-3": "14:00", "visite-4": "15:30", "visite-5": "16:30"}, "nouvel ordre non partagé")
        assert du_jour()["visite-3"] == "14:00", du_jour()
        expect(vg.locator(".conseil")).to_have_count(0)
        print("Terrain : visite notée en un geste, position gardée sur l'appareil, journée remise dans l'ordre.")

        assert not base.EXTERNES, base.EXTERNES[:5]
        assert not faux.refus_encadrement, faux.refus_encadrement
        graves = [e for e in erreurs if "Failed to load resource" not in e]
        assert not graves, graves[:5]
        nav.close()
    print("Gonyali : page du jour, conseils, pilotage, densité et terrain OK.")


if __name__ == "__main__":
    main()
