"""Une équipe de démonstration, entièrement fictive : quatre agences, neuf personnes, 2 270 prospects, dix semaines d'appels
et de rendez-vous. Elle sert à regarder l'outil avec de vraies quantités, et à vérifier le pilotage et les conseils.

Les entreprises, les numéros (plages réservées à la fiction) et les personnes n'existent pas. Le hasard est à graine : deux
lancements donnent les mêmes chiffres, à la date du jour près. Des régularités y sont cachées exprès, que l'outil doit retrouver :
les restaurants répondent l'après-midi, le bâtiment tôt le matin ou en fin de journée, les coiffeurs et instituts et les jeunes entreprises prennent plus de rendez-vous.
"""
import datetime as dt
import json
import os
import pathlib
import random
import sys
import time
import urllib.parse
import uuid

os.environ["TZ"] = "Europe/Paris"      # les heures d'appel se lisent à l'heure de la page
time.tzset()
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import equipe as eq  # noqa: E402

AGENCES = {"Caen": ("Normandie", 49.1829, -0.3707, "14000", "14118", 760), "Rouen": ("Normandie", 49.4431, 1.0993, "76000", "76540", 700),
           "Évreux": ("Normandie", 49.0241, 1.1508, "27000", "27229", 170), "Courbevoie": ("Île-de-France", 48.8967, 2.2567, "92400", "92026", 640)}
METIERS = [("56.10A", "Restauration traditionnelle", "Restaurant", 14), ("56.10C", "Restauration de type rapide", "Snack", 9), ("43.21A", "Travaux d'installation électrique dans tous locaux", "Électricité", 9),
           ("43.22A", "Travaux d'installation d'eau et de gaz en tous locaux", "Plomberie", 8), ("41.20A", "Construction de maisons individuelles", "Construction", 6), ("96.02A", "Coiffure", "Coiffure", 9),
           ("96.02B", "Soins de beauté", "Institut", 6), ("47.71Z", "Commerce de détail d'habillement en magasin spécialisé", "Boutique", 6), ("10.71C", "Boulangerie et boulangerie-pâtisserie", "Boulangerie", 6),
           ("70.22Z", "Conseil pour les affaires et autres conseils de gestion", "Conseil", 11), ("62.01Z", "Programmation informatique", "Studio", 6), ("86.90E", "Activités des professionnels de la rééducation", "Cabinet", 7),
           ("45.20A", "Entretien et réparation de véhicules automobiles légers", "Garage", 6), ("68.31Z", "Agences immobilières", "Immobilier", 4), ("49.32Z", "Transports de voyageurs par taxis", "Taxi", 3)]
MOTS = ["Azur", "Boréal", "Cèdre", "Delta", "Écume", "Falaise", "Grève", "Horizon", "Iris", "Jonquille", "Kaori", "Littoral", "Mistral", "Nacre", "Opale", "Pivoine", "Quartz", "Rivage", "Sillon", "Tilleul", "Ulysse", "Vallon", "Zéphyr"]
PRENOMS = ["Alice", "Bruno", "Chloé", "Driss", "Elsa", "Farid", "Gaëlle", "Hakim", "Irène", "Jules", "Karim", "Louise", "Malo", "Nora", "Oscar", "Pauline", "Rachid", "Salomé", "Théo", "Yasmine"]
NOMS = ["Aubertin", "Berthelin", "Carrouge", "Delaunoy", "Estrade", "Fauvelin", "Garancher", "Hautbois", "Jolivard", "Kerbrat", "Lamarque", "Mortain", "Noirel", "Orvault", "Pellerin", "Quesnay", "Roussel", "Sauvageot", "Tessandier", "Vasseur"]
FERIES = ((1, 1), (5, 1), (5, 8), (7, 14), (8, 15), (11, 1), (11, 11), (12, 25))
# Où et quand l'on joint : une multiplication du taux de base selon le métier et l'heure.
JOINDRE = {"56": {9: .5, 10: .8, 11: .45, 12: .2, 13: .25, 14: 1.1, 15: 1.55, 16: 1.45, 17: .9, 18: .5}, "43": {8: 1.7, 9: .8, 10: .6, 11: .7, 12: 1.0, 13: .9, 14: .55, 15: .55, 16: .7, 17: 1.5, 18: 1.6},
           "41": {8: 1.6, 9: .8, 10: .6, 11: .7, 12: 1.0, 13: .9, 14: .6, 15: .55, 16: .7, 17: 1.5, 18: 1.5}, "": {8: .6, 9: 1.0, 10: 1.25, 11: 1.15, 12: .6, 13: .7, 14: 1.1, 15: 1.05, 16: 1.0, 17: .85, 18: .5}}


def iso(d):
    return d.astimezone(dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def remplir(faux, jours=70):
    """Pose tout dans le faux serveur et rend de quoi se connecter : (adresse, mot de passe) de la direction, et les membres."""
    r = random.Random(20)
    zone = dt.datetime.now().astimezone().tzinfo
    auj = dt.date.today()
    esp = str(uuid.UUID(int=r.getrandbits(128)))
    ident = lambda: str(uuid.UUID(int=r.getrandbits(128)))  # noqa: E731
    regions = {n: ident() for n in ("Normandie", "Île-de-France")}
    equipes = {n: ident() for n in AGENCES}
    faux.espaces[esp] = {"nom": "BU Exemple", "code": "ABCDEFGH2345", "regions": {i: n for n, i in regions.items()},
                         "equipes": {i: {"nom": n, "region": regions[AGENCES[n][0]]} for n, i in equipes.items()}}
    membres = {}

    def membre(nom, poste, equipe=None, role="membre", **k):
        uid, mail = ident(), nom.lower().replace("è", "e").replace("é", "e").replace("ï", "i") + "@exemple.fr"
        faux.users[mail] = {"id": uid, "mdp": "motdepasse-1"}
        faux.membres[(esp, uid)] = dict({"nom": nom, "email": mail, "role": role, "poste": poste, "poste_demande": None, "equipe": equipes.get(equipe), "regions": [], "equipes_gerees": [],
                                         "vu_le": eq.maintenant_iso()}, **k)
        membres[nom] = {"uid": uid, "mail": mail, "equipe": equipe}
        return uid
    direction = membre("Serhat", "directeur_bu", role="admin")
    membre("Mathilde", "manager_commercial", "Caen")
    appelants = {"Inès": ("Caen", .42, .16), "Nathan": ("Rouen", .36, .12), "Lina": ("Courbevoie", .39, .14)}
    for n, (e, _, _) in appelants.items():
        membre(n, "teleprospecteur", e)
    terrain = {"Hugo": "Caen", "Adèle": "Rouen", "Yanis": "Courbevoie", "Célia": "Évreux"}
    for n, e in terrain.items():
        membre(n, "ic_terrain", e)
    commerciaux = {}
    for n, e in terrain.items():
        _, la, lo, cp, _, _ = AGENCES[e]
        c = "v-" + n.lower()
        commerciaux[e] = c
        faux.poser(esp, "commercial", c, {"nom": n, "membre": membres[n]["uid"], "agence": {"label": "Agence de " + e, "lat": la, "lon": lo},
                                          "domicile": {"label": e, "ville": e, "lat": round(la + r.uniform(-.09, .09), 2), "lon": round(lo + r.uniform(-.12, .12), 2), "approche": True},
                                          "habituel": "agence", "debut": "08:30", "fin": "18:30", "maj": iso(dt.datetime.now(zone))}, direction)
    faux.poser(esp, "equipe", "appelants", {"liste": list(appelants)}, direction)

    # Les prospects, en grappes autour de chaque agence.
    prospects, k = {e: [] for e in AGENCES}, 0
    for e, (_, la, lo, cp, insee, n) in AGENCES.items():
        foyers = [(la, lo, .018, 5)] + [(la + r.uniform(-.17, .17), lo + r.uniform(-.26, .26), .012, 1) for _ in range(9 if e != "Courbevoie" else 4)]
        for _ in range(n):
            f = r.choices(foyers, [x[3] for x in foyers])[0]
            naf, act, mot, _ = r.choices(METIERS, [m[3] for m in METIERS])[0]
            age = min(29, int(r.expovariate(1 / 8)))
            creation = auj - dt.timedelta(days=age * 30 + r.randint(0, 27))
            nom = r.choice(NOMS)
            siren = "%09d" % (991000000 + k * 11)
            sal = r.random()
            tel = "06 39 98 %02d %02d" % (k // 100 % 100, k % 100) if r.random() < .68 else ""
            p = {"nom": ("SAS " if r.random() < .3 else "") + mot.upper() + " " + r.choice(MOTS).upper(), "enseigne": mot + " " + r.choice(MOTS) if r.random() < .4 else "", "siren": siren, "siret": siren + "00010",
                 "tel": tel, "mail": "contact@exemple-%d.fr" % k if tel and r.random() < .3 else "", "site": "", "source": "Overture Maps (nom et lieu)" if tel else "", "creation": creation.isoformat(),
                 "activite": act, "naf": naf, "effectif": "Sans salarié" if sal < .55 else "1 ou 2 salariés" if sal < .8 else "3 à 5 salariés" if sal < .93 else "6 à 9 salariés",
                 "dirigeant": r.choice(PRENOMS) + " " + nom, "qualite": "Gérant", "adresse": "%d rue des Exemples" % r.randint(1, 90), "cp": cp, "ville": e, "insee": insee,
                 "lat": round(f[0] + r.gauss(0, f[2]), 6), "lon": round(f[1] + r.gauss(0, f[2] * 1.5), 6), "geo": "fichier", "signes": "", "tempsRoute": "", "origines": ["Démonstration"]}
            faux.poser(esp, "prospect", p["siret"], p, direction)
            prospects[e].append(p)
            k += 1

    # Les campagnes, une par téléprospecteur, avec leur objectif.
    campagnes = {}
    for n, (e, _, _) in appelants.items():
        l = [p for p in prospects[e] if p["tel"]]
        c = "c-" + e.lower()
        campagnes[n] = (c, l)
        faux.poser(esp, "campagne", c, {"nom": "Créations récentes, " + e, "creeLe": iso(dt.datetime.now(zone) - dt.timedelta(days=jours - 5)), "objectif": 45, "appelants": [n], "facon": "partagee",
                                        "ids": [p["siret"] for p in l], "attribution": {}, "description": "", "script": "Bonjour, {prenom} à l'appareil. Je vous appelle au sujet de {entreprise}.",
                                        "questions": [], "objectifAppels": 25, "creePar": "Serhat", "maj": iso(dt.datetime.now(zone)), "equipe": equipes[e], "archivee": False}, direction)

    # Les appels et ce qui en sort.
    etats, na, nr = {}, 0, 0
    for n, (e, joindre, rdvs) in appelants.items():
        c, l = campagnes[n]
        file = l[:]
        r.shuffle(file)
        file.sort(key=lambda p: p["creation"], reverse=True)
        essais = {}
        for j in range(jours, -1, -1):
            jour = auj - dt.timedelta(days=j)
            if jour.weekday() > 4 or (jour.month, jour.day) in FERIES or r.random() < .06:
                continue
            for _ in range(r.randint(14, 27)):
                ouverts = [p for p in file if etats.get(p["siret"], {}).get("statut") in (None, "injoignable", "rappeler") and essais.get(p["siret"], 0) < 4]
                if not ouverts:
                    break
                p = ouverts[min(len(ouverts) - 1, int(r.expovariate(1 / 40)))]
                h = r.choices([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18], [2, 9, 12, 11, 3, 2, 11, 12, 11, 8, 3])[0]
                le = dt.datetime.combine(jour, dt.time(h, r.randint(0, 59)), zone)
                if le > dt.datetime.now(zone):
                    continue
                m = JOINDRE.get(p["naf"][:2], JOINDRE[""]).get(h, .6)
                mois = (auj - dt.date.fromisoformat(p["creation"])).days / 30
                joint = r.random() < min(.85, joindre * m)
                taux = rdvs * (1.9 if mois < 4 else 1.3 if mois < 9 else .6) * (2.2 if p["naf"][:2] == "96" else 1.4 if p["naf"][:2] == "56" else .5 if p["naf"][:2] in ("70", "62") else 1) * (1.4 if "Sans" not in p["effectif"] else .85)
                if not joint:
                    issue = "injoignable"
                else:
                    x = r.random()
                    issue = "rdv" if x < taux else "rappeler" if x < taux + .27 else "opposition" if x < taux + .30 else "client" if x < taux + .32 else "refus"
                objections = r.sample(["Pas le temps", "Envoyez un mail", "Déjà équipé", "Trop cher", "Pas le décideur"], r.randint(1, 2)) if joint and r.random() < .55 else None
                a = "a-%05d" % na
                na += 1
                essais[p["siret"]] = essais.get(p["siret"], 0) + 1
                uid = membres[n]["uid"]
                faux.poser(esp, "appel", a, {"prospect": p["siret"], "le": iso(le), "issue": issue, "par": n, "uid": uid, "campagne": c, "importe": False, "objections": objections}, uid)
                et = {"statut": issue, "maj": iso(le)}
                if issue == "rappeler":
                    et.update(rappel=(jour + dt.timedelta(days=r.randint(1, 6))).isoformat(), rappelHeure=r.choice(["", "", "09:30", "14:00", "16:30"]))
                etats[p["siret"]] = et
                if issue == "rdv":
                    d = jour + dt.timedelta(days=r.randint(2, 9))
                    while d.weekday() > 4 or (d.month, d.day) in FERIES:
                        d += dt.timedelta(days=1)
                    passe = d < auj
                    # Un rendez-vous passé sur dix attend encore son résultat, les autres sont faits ou annulés.
                    attente = passe and (auj - d).days < 12 and r.random() < .1
                    fait = passe and not attente and r.random() < .86
                    rv = {"type": "rdv", "date": d.isoformat(), "heure": r.choice(["09:00", "10:00", "11:00", "14:00", "15:00", "16:30"]), "duree": 60, "commercial": commerciaux[e], "prospectId": p["siret"],
                          "titre": p["enseigne"] or p["nom"], "adresse": p["adresse"], "cp": p["cp"], "ville": p["ville"], "tel": p["tel"], "lat": p["lat"], "lon": p["lon"], "note": "", "statut": "fait" if fait else "annule" if passe and not attente else "prevu",
                          "source": "phoning", "campagne": c, "creeLe": iso(le), "maj": iso(le), "prisPar": n, "crm": True, "confirme": False}
                    if fait:
                        y = r.random()
                        rv["resultat"] = "vendu" if y < .31 else "devis" if y < .58 else "relancer" if y < .78 else "sanssuite"
                        rv["resultatLe"] = iso(dt.datetime.combine(d, dt.time(18, 0), zone))
                        if rv["resultat"] == "vendu" or (rv["resultat"] == "devis" and nr % 6):
                            rv["montant"] = r.choice([390, 540, 720, 960, 1280, 1850])
                        if rv["resultat"] in ("devis", "relancer"):
                            rv["relance"] = (max(d + dt.timedelta(days=14), auj - dt.timedelta(days=4)) + dt.timedelta(days=nr % 9)).isoformat()
                        if r.random() < .7:
                            q = "bon" if r.random() < .62 else "moyen" if r.random() < .6 else "mauvais"
                            rv["retour"] = {"qualite": q, "raisons": [] if q == "bon" else [r.choice(["Décideur absent", "Pas de besoin", "Infos fausses"])], "commentaire": "", "par": "", "le": iso(le)}
                    faux.poser(esp, "rdv", "r-%04d" % nr, rv, uid)
                    nr += 1
    mois = auj.isoformat()[:7]
    for e, n in (("Caen", 26), ("Rouen", 18), ("Courbevoie", 20)):
        faux.poser(esp, "objectif", mois + "|eq:" + equipes[e], {"mois": mois, "equipe": equipes[e], "rdv": n, "maj": iso(dt.datetime.now(zone)), "par": "Serhat"}, direction)
    for s, et in etats.items():
        faux.poser(esp, "etat", s, et, direction)
    faux.demo = {"espace": esp, "equipes": equipes, "membres": membres, "appels": na, "rdvs": nr}
    return "serhat@exemple.fr", "motdepasse-1", membres


def jour_de_visites(faux, nom="Hugo"):
    """Une journée mal ordonnée : un rendez-vous à heure fixe, et cinq visites posées en zigzag, d'un bout à l'autre du secteur."""
    esp, m = faux.demo["espace"], faux.demo["membres"][nom]
    commercial, agence = "v-" + nom.lower(), m["equipe"]
    jour = dt.date.today() + dt.timedelta(days=14)
    while jour.weekday() > 4 or (jour.month, jour.day) in FERIES:
        jour += dt.timedelta(days=1)
    for cle in [k for k in faux.objets if k[0] == esp and k[1] == "rdv" and faux.objets[k]["donnees"].get("commercial") == commercial and faux.objets[k]["donnees"].get("date") == jour.isoformat()]:
        del faux.objets[cle]
    libres = [o["donnees"] for k, o in faux.objets.items() if k[0] == esp and k[1] == "prospect" and o["donnees"]["ville"] == agence and (esp, "etat", k[2]) not in faux.objets]
    libres.sort(key=lambda p: p["lat"])
    nord, sud, centre = libres[-6:], libres[:6], libres[len(libres) // 2]
    suite = [(sud[0], "09:00", "visite"), (nord[0], "10:00", "visite"), (sud[2], "11:00", "visite"), (centre, "14:00", "rdv"), (nord[2], "15:30", "visite"), (sud[4], "16:30", "visite")]
    for i, (p, heure, genre) in enumerate(suite):
        faux.poser(esp, "rdv", "visite-%d" % i, {"type": genre, "date": jour.isoformat(), "heure": heure, "duree": 60 if genre == "rdv" else 30, "commercial": commercial, "prospectId": p["siret"], "titre": p["enseigne"] or p["nom"],
                                                  "adresse": p["adresse"], "cp": p["cp"], "ville": p["ville"], "tel": p["tel"], "lat": p["lat"], "lon": p["lon"], "note": "", "statut": "prevu", "source": "agenda",
                                                  "creeLe": iso(dt.datetime.now().astimezone()), "maj": iso(dt.datetime.now().astimezone()), "crm": True, "confirme": True}, m["uid"])
    return jour


def annuaire(route):
    """L'API Recherche d'entreprises, simulée : les champs documentés, des personnes inventées."""
    q = urllib.parse.parse_qs(urllib.parse.urlparse(route.request.url).query).get("q", [""])[0]
    x = {"siren": q, "nom_complet": "ENTREPRISE D'EXEMPLE", "nature_juridique": "5710", "categorie_entreprise": "PME", "tranche_effectif_salarie": "02", "annee_tranche_effectif_salarie": "2024",
         "etat_administratif": "A", "date_creation": "2025-06-02", "nombre_etablissements_ouverts": 2, "opposition_diffusion_commerciale": False,
         "dirigeants": [{"type_dirigeant": "personne physique", "prenoms": "Irène Louise", "nom": "ORVAULT", "qualite": "Présidente"}, {"type_dirigeant": "personne morale", "denomination": "HOLDING EXEMPLE", "qualite": "Directeur général"}],
         "finances": {"2024": {"ca": 412000, "resultat_net": 23500}, "2025": {"ca": 468000, "resultat_net": 31200}}}
    route.fulfill(status=200, body=json.dumps({"results": [x], "total_results": 1, "page": 1, "per_page": 1}), headers={"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"})


def se_connecter(page, url, mail, mdp):
    page.goto(url)
    page.locator("#b-connexion").click()
    dlg = page.locator("#dialogue")
    dlg.get_by_label("E-mail").fill(mail)
    dlg.get_by_label("Mot de passe").fill(mdp)
    dlg.locator(".actions .btn-plein").click()
    eq.expect(page.locator("#app")).to_be_visible(timeout=30000)
    page.wait_for_function("() => document.querySelector('#b-equipe').dataset.etat === 'ok'", timeout=30000)
