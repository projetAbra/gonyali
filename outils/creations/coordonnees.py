#!/usr/bin/env python3
"""Téléphones, mails et sites des créations récentes, d'après des sources gratuites et réutilisables.

  collecter   réunit les sources dans un fichier parquet : Overture Maps (lieux de Meta, Microsoft, Foursquare…), OpenStreetMap,
              liste RGE de l'ADEME, Agence Bio, FINESS, annuaire des diagnostiqueurs, noms de domaine en .fr de l'Afnic ;
  completer   (appelé par construire.py) rapproche ces lieux des entreprises : par SIRET, sinon par le nom et l'endroit,
              sinon par l'adresse et le métier ; puis lit le site des entreprises encore sans numéro, retenu seulement si leur
              SIREN y est écrit.

D'où vient le numéro (colonne « origine ») :
  r liste RGE   b Agence Bio   f FINESS   d annuaire des diagnostiqueurs   s OpenStreetMap, par SIRET
  w site de l'entreprise, son SIREN y figure   o OpenStreetMap, nom et lieu   v Overture, nom et lieu
  a ligne fixe d'un lieu à la même adresse, du même métier, sous un autre nom : souvent l'exploitant précédent. Un indice, pas un
    numéro trouvé : il n'entre dans aucun compte et la carte le montre à part.

Une entreprise qui demande à ne plus figurer : son SIREN dans retraits.txt, une ligne par entreprise.
"""
import argparse
import asyncio
import bisect
import concurrent.futures
import csv
import datetime as dt
import glob
import gzip
import html
import io
import json
import math
import os
import re
import subprocess
import sys
import time
import unicodedata
import zipfile
from collections import Counter

ICI = os.path.dirname(os.path.abspath(__file__))
AGENT = "GonyaliBot/1.0 (+https://projetabra.github.io/gonyali/)"
GEOFABRIK = "https://download.geofabrik.de/europe/france/"
OSM_FICHIERS = ["france"] + ["guadeloupe", "martinique", "guyane", "reunion", "mayotte"]
RGE = "https://data.ademe.fr/data-fair/api/v1/datasets/liste-des-entreprises-rge-2/lines"
BIO = "https://opendata.agencebio.org/api/gouv/operateurs/"
FINESS = "https://www.data.gouv.fr/api/1/datasets/r/2ce43ade-8d2c-4d1d-81da-ca06c82abc68"
DIAGNOSTIQUEURS = "https://www.data.gouv.fr/api/1/datasets/5bc5df57634f417a900a5ed0/"
AFNIC = "https://www.afnic.fr/wp-media/ftp/documentsOpenData/%s_OPENDATA_A-NomsDeDomaineEnPointFr.zip"
BOITES = [(-5.3, 41.2, 9.7, 51.2), (-61.9, 15.8, -60.9, 16.6), (-61.3, 14.3, -60.7, 14.95), (-54.7, 2.0, -51.5, 6.0),
          (55.1, -21.5, 55.95, -20.8), (44.9, -13.1, 45.4, -12.5)]
CHAMPS = ["src", "siret", "nom", "marque", "tel", "mail", "site", "lat", "lon", "cp", "adresse", "metier"]
RANG = "rbfdswova"   # du plus sûr au moins sûr
NOMS_ORIGINES = {"r": "Liste RGE (ADEME)", "b": "Agence Bio", "f": "FINESS", "d": "Annuaire des diagnostiqueurs", "s": "OpenStreetMap (SIRET)",
                 "w": "Site de l'entreprise", "o": "OpenStreetMap (nom et lieu)", "v": "Overture Maps (nom et lieu)", "a": "Overture Maps (adresse et métier)"}
SITES_ANNUAIRES = re.compile(r"(^|\.)(facebook|instagram|linkedin|twitter|x|tiktok|youtube|google|goo|bit|linktr|pagesjaunes|doctolib|planity|treatwell|"
                             r"booking|airbnb|tripadvisor|ubereats|deliveroo|leboncoin|wa|whatsapp|business|societe|mappy|yelp|thefork|lafourchette)\.\w+$")
VOIES = {"AV": "AVENUE", "AVE": "AVENUE", "BD": "BOULEVARD", "BLD": "BOULEVARD", "BVD": "BOULEVARD", "R": "RUE", "RTE": "ROUTE", "CHE": "CHEMIN",
         "CH": "CHEMIN", "PL": "PLACE", "IMP": "IMPASSE", "ALL": "ALLEE", "SQ": "SQUARE", "CRS": "COURS", "QU": "QUAI", "FG": "FAUBOURG",
         "ST": "SAINT", "STE": "SAINTE", "GAL": "GENERAL", "MAL": "MARECHAL", "DR": "DOCTEUR"}
# Le métier d'un code NAF et les catégories de lieux qui lui répondent, pour les lieux à la même adresse.
METIERS = [("56.10", "restaurant casual_eatery fast_food_restaurant"), ("56.30", "bar cafe coffee_shop"), ("96.02", "personal_or_beauty_service"),
           ("47.73", "pharmacy_and_drug_store"), ("45.20", "automotive_service vehicle_service"), ("45.1", "auto_dealer vehicle_dealer"),
           ("55.10", "hotel lodging"), ("10.71", "food_and_beverage_store"), ("47.1", "convenience_store food_and_beverage_store"),
           ("47.2", "food_and_beverage_store"), ("47.71", "fashion_and_apparel_store"), ("47.72", "fashion_and_apparel_store"),
           ("47.76", "flowers_and_gifts_store animal_and_pet_store"), ("68.31", "real_estate_service"), ("86.23", "dental_clinic"), ("96.01", "laundry_service"),
           ("93.13", "gym fitness_studio sport_or_fitness_facility"), ("47.78A", "vision_or_eye_care_clinic"), ("69.10", "attorney_or_law_firm legal_service")]
MOTS_VIDES = set("""SARL SAS SASU EURL SA SNC SCI SCM SCP SELARL SELAS SELASU SELURL EI EIRL ETS ETABLISSEMENT ETABLISSEMENTS LE LA LES L DE DU DES D ET
    A AU AUX EN SUR SOCIETE STE ENTREPRISE GROUPE CHEZ THE AND MONSIEUR MADAME M MME""".split())
MOTS_METIER = set("""BOULANGERIE PATISSERIE RESTAURANT CAFE BAR BRASSERIE PIZZERIA PIZZA GARAGE COIFFURE COIFFEUR SALON INSTITUT BEAUTE PHARMACIE TABAC
    PRESSE CABINET AGENCE BOUTIQUE ATELIER MAISON AUTO AUTOS AUTOMOBILE AUTOMOBILES IMMOBILIER IMMOBILIERE IMMO TRANSPORT TRANSPORTS SERVICE SERVICES
    CONSEIL CONSEILS CONSULTING BATIMENT RENOVATION PLOMBERIE ELECTRICITE CHAUFFAGE MENUISERIE PEINTURE NETTOYAGE TAXI TAXIS AMBULANCE AMBULANCES HOTEL
    BOUCHERIE CHARCUTERIE EPICERIE FLEURS FLEURISTE OPTIQUE OPTICIEN DENTAIRE MEDICAL SANTE FRANCE NORMANDIE SNACK KEBAB BURGER SUSHI TACOS FOOD
    TRAITEUR COMPTOIR JARDIN JARDINS PAYSAGE PAYSAGES CENTRE BIEN ETRE CAVE VINS CREPERIE BISTROT AUBERGE LOCATION ECOLE STUDIO DESIGN HABITAT
    CONSTRUCTION TRAVAUX TOITURE COUVERTURE MACONNERIE HOLDING INVEST FORMATION SPORT FITNESS COACHING PARIS LYON MARSEILLE GRAND GRANDE PETIT PETITE
    NOUVEAU NOUVELLE SAINT SAINTE VILLE GARE PLACE HOUSE SHOP STORE BARBER BARBERSHOP NAILS BEAUTY AUTOMOTIVE ENERGIE ENERGIES PRO EXPRESS PLUS
    SYNDICAT MAIRIE COMMUNE REGION REGIONAL MEDICALE COIFF CHALET ASSOCIATION FEDERATION DOMAINE GITE CONCEPT GESTION PATRIMOINE DISTRIBUTION""".split())


def dire(*t):
    print(dt.datetime.now().strftime("%H:%M:%S"), *t, flush=True)


# ---------------------------------------------------------------- textes

def simple(t):
    t = str(t or "")
    if not t.isascii():
        t = unicodedata.normalize("NFD", t.replace("œ", "oe").replace("Œ", "OE").replace("’", "'")).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z0-9]+", " ", t.upper()).strip()


def mots_nom(n):
    return [m for m in simple(n).split(" ") if m and m not in MOTS_VIDES]


def mots_forts(l):
    return frozenset(m for m in l if len(m) >= 3 and m not in MOTS_METIER and not m.isdigit())


def tel(t):
    """Le premier numéro français d'un texte, en dix chiffres. Ni numéros surtaxés (089), ni formes incomplètes."""
    t = str(t or "")
    for m in ([t] if len(re.sub(r"\D", "", t)) == 10 else re.split(r"[;,/|]|\sou\s", t)):
        c = re.sub(r"[^\d+]", "", m.replace("(0)", ""))
        for p in ("+33", "0033", "+262", "+590", "+594", "+596"):
            if c.startswith(p):
                r = c[len(p):].lstrip("0")
                c = "0" + r
                break
        if re.fullmatch(r"0[1-9]\d{8}", c) and not c.startswith("089") and len(set(c[2:])) > 2 and c[1:] not in ("123456789", "612345678"):
            return c
    return ""


def mail(t):
    for m in re.split(r"[;,\s|]+", str(t or "")):
        m = m.lower().replace("mailto:", "").split("?")[0]
        if re.fullmatch(r"[a-z0-9._%+\-]{1,64}@[a-z0-9\-]+(\.[a-z0-9\-]+)*\.[a-z]{2,10}", m) \
                and not re.search(r"(example|exemple|sentry|wixpress|domain|domaine|votre|yoursite)\.|\.(png|jpe?g|webp|gif|svg)$|^(no-?reply|noreply|test|abuse)@", m):
            return m
    return ""


def site(t):
    s = re.split(r"[;\s]+", str(t or "").strip())[0]
    s = re.sub(r"^https?://", "", s, flags=re.I)
    d = s.split("/")[0].split("?")[0].lower().split(":")[0]
    if not re.fullmatch(r"[a-z0-9\-]+(\.[a-z0-9\-]+)+", d) or SITES_ANNUAIRES.search(d):
        return ""
    return d[4:] if d.startswith("www.") else d


def cle_rue(adresse, cp):
    """« 12 av. du Gal Leclerc », 14000 : une clé d'adresse, ou rien sans numéro."""
    m = re.match(r"(\d+)\s*(?:BIS|TER|[A-D]\b)?\s+(.+)", simple(adresse))
    if not m or not cp:
        return ""
    rue = [VOIES.get(x, x) for x in m.group(2).split(" ") if x not in ("DE", "DU", "DES", "LA", "LE", "LES", "L", "D")]
    # Le code postal et la ville suivent parfois la rue.
    if cp in rue:
        rue = rue[:rue.index(cp)]
    return "%s|%s|%s" % (cp, m.group(1), " ".join(rue)) if rue else ""


def distance_km(a, b, c, d):
    y = (c - a) * 110.574
    x = (d - b) * 111.32 * math.cos(math.radians(a))
    return math.hypot(x, y)


# ---------------------------------------------------------------- collecte

def lire(url, **k):
    import requests
    for essai in range(4):
        try:
            r = requests.get(url, timeout=k.pop("delai", 300), headers={"User-Agent": AGENT}, **k)
            r.raise_for_status()
            return r
        except Exception as e:  # noqa: BLE001
            if essai == 3:
                raise
            dire("  nouvel essai après", str(e)[:200])
            time.sleep(8 * (essai + 1))


def ligne(src, **k):
    x = {c: None for c in CHAMPS}
    x.update(k, src=src)
    x["tel"], x["mail"], x["site"] = tel(k.get("tel")), mail(k.get("mail")), site(k.get("site"))
    x["siret"] = re.sub(r"\D", "", str(k.get("siret") or ""))
    return x if x["tel"] or x["mail"] or x["site"] else None


def source_rge(travail):
    url, params = RGE, {"size": 10000, "select": "siret,nom_entreprise,telephone,email,site_internet"}
    vus = {}
    while url:
        j = lire(url, params=params).json()
        for x in j.get("results", []):
            l = ligne("r", siret=x.get("siret"), nom=x.get("nom_entreprise"), tel=x.get("telephone"), mail=x.get("email"), site=x.get("site_internet"))
            if l and len(l["siret"]) == 14:
                vus.setdefault(l["siret"], l)
        url, params = (j.get("next") if j.get("results") else None), None
    yield from vus.values()


def source_bio(travail):
    debut, pas, total = 0, 1000, 1
    while debut < total:
        j = lire(BIO, params={"nb": pas, "debut": debut}).json()
        total = j.get("nbTotal") or 0
        l = j.get("items") or []
        if not l:
            break
        for x in l:
            sites = x.get("siteWebs") or []
            u = (sites[0].get("url") if sites and isinstance(sites[0], dict) else sites[0] if sites else "")
            y = ligne("b", siret=x.get("siret"), nom=x.get("denominationcourante"),
                      tel=" ; ".join(str(x.get(k) or "") for k in ("telephone", "telephoneCommerciale", "telephoneNational")), site=u)
            if y and len(y["siret"]) == 14:
                yield y
        debut += len(l)


def source_finess(travail):
    for l in lire(FINESS).content.decode("utf-8", "replace").split("\n"):
        v = l.split(";")
        if v[0] == "structureet" and len(v) > 23 and re.fullmatch(r"\d{14}", v[22]):
            y = ligne("f", siret=v[22], nom=v[4] or v[3], tel=v[16])
            if y:
                yield y


def source_diagnostiqueurs(travail):
    j = lire(DIAGNOSTIQUEURS).json()
    r = next(x for x in j["resources"] if (x.get("format") or "").lower() == "csv")
    t = lire(r.get("latest") or r["url"]).content
    try:
        t = t.decode("utf-8-sig")
    except UnicodeDecodeError:
        t = t.decode("cp1252", "replace")
    vus = set()
    for x in csv.DictReader(io.StringIO(t), delimiter=";"):
        x = {k: (v or "").strip() for k, v in x.items() if k}
        num, cp = " ; ".join([x.get("Tel1", ""), x.get("Tel2", "")]), x.get("CP", "").zfill(5)
        for nom in {x.get("Societe", ""), (x.get("Prenom", "") + " " + x.get("Nom", "")).strip()}:
            k = (simple(nom), cp)
            if nom and k not in vus:
                vus.add(k)
                y = ligne("d", nom=nom, tel=num, mail=x.get("email"), cp=cp, adresse=x.get("Adresse"))
                if y:
                    yield y


def source_osm(travail):
    """Les lieux d'OpenStreetMap avec un téléphone, un mail ou un site : osmium trie le fichier de Geofabrik, sans le charger."""
    import osmium
    cles = ["phone", "contact:phone", "contact:mobile", "mobile", "email", "contact:email", "website", "contact:website"]
    for pays in OSM_FICHIERS:
        u = GEOFABRIK + (pays + "/" + pays if pays != "france" else "france") + "-latest.osm.pbf"
        gros, petit = os.path.join(travail, pays + ".osm.pbf"), os.path.join(travail, pays + "-tel.osm.pbf")
        try:
            subprocess.run(["curl", "-fsSL", "--retry", "5", "--retry-delay", "10", "--retry-all-errors", "-A", AGENT, "-o", gros, u], check=True)
            subprocess.run(["osmium", "tags-filter", "--overwrite", "-o", petit, gros, "nwr/" + ",".join(cles)], check=True)
        except Exception as e:  # noqa: BLE001
            dire("  OpenStreetMap,", pays, ":", e)
            continue
        finally:
            if os.path.exists(gros):
                os.remove(gros)
        n = 0
        for o in osmium.FileProcessor(petit).with_locations():
            t = o.tags
            if not any(k in t for k in cles):
                continue
            if o.is_node():
                p = (o.location.lat, o.location.lon)
            elif o.is_way():
                pts = [(q.lat, q.lon) for q in o.nodes if q.location.valid()]
                if not pts:
                    continue
                p = (sum(a for a, _ in pts) / len(pts), sum(b for _, b in pts) / len(pts))
            else:
                p = (None, None)
            y = ligne("o", siret=t.get("ref:FR:SIRET", ""), nom=t.get("name", ""), marque=t.get("brand", ""),
                      tel=" ; ".join(t.get(k, "") for k in ("phone", "contact:phone", "contact:mobile", "mobile")),
                      mail=t.get("email", "") + " " + t.get("contact:email", ""), site=t.get("website") or t.get("contact:website") or "",
                      lat=p[0], lon=p[1], cp=t.get("addr:postcode", ""), adresse=t.get("addr:housenumber", "") + " " + t.get("addr:street", ""))
            if y and (y["nom"] or y["siret"]) and (p[0] is not None or y["siret"]):
                n += 1
                yield y
        dire("  OpenStreetMap,", pays, ":", n)


def source_overture(travail):
    import duckdb
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2'")
    version = lire("https://stac.overturemaps.org/catalog.json").json()["latest"]
    dire("  Overture Maps, édition", version)
    for o, s, e, n in BOITES:
        r = con.execute("""SELECT names."primary", brand.names."primary", array_to_string(phones, ' ; '), array_to_string(emails, ' '), websites[1],
              (bbox.ymin + bbox.ymax) / 2, (bbox.xmin + bbox.xmax) / 2, addresses[1].postcode, addresses[1].freeform, basic_category, confidence
            FROM read_parquet('s3://overturemaps-us-west-2/release/%s/theme=places/type=place/*')
            WHERE bbox.xmin BETWEEN %f AND %f AND bbox.ymin BETWEEN %f AND %f AND coalesce(operating_status, 'open') <> 'permanently_closed'
              AND addresses[1].country IN ('FR', 'GP', 'MQ', 'GF', 'RE', 'YT') AND names."primary" IS NOT NULL
              AND (phones IS NOT NULL OR emails IS NOT NULL OR websites IS NOT NULL)""" % (version, o, e, s, n))
        while True:
            lot = r.fetchmany(100000)
            if not lot:
                break
            for v in lot:
                y = ligne("v", nom=v[0], marque=v[1], tel=v[2], mail=v[3], site=v[4], lat=v[5], lon=v[6], cp=v[7], adresse=v[8],
                          metier=v[9] if (v[10] or 0) >= .6 else None)
                if y:
                    yield y


SOURCES = [("RGE", source_rge), ("Agence Bio", source_bio), ("FINESS", source_finess), ("diagnostiqueurs", source_diagnostiqueurs),
           ("Overture Maps", source_overture), ("OpenStreetMap", source_osm)]


def collecter(sortie, travail):
    """Une source muette n'arrête rien : les autres servent."""
    import pyarrow as pa
    import pyarrow.parquet as pq
    os.makedirs(sortie, exist_ok=True)
    os.makedirs(travail, exist_ok=True)
    schema = pa.schema([(c, pa.float64() if c in ("lat", "lon") else pa.string()) for c in CHAMPS])
    bilan = {}
    for nom, source in SOURCES:
        dire("Source", nom)
        f, tampon, n = os.path.join(sortie, "lieux-%s.parquet" % simple(nom).lower().replace(" ", "-")), [], [0, 0]
        try:
            with pq.ParquetWriter(f + ".part", schema) as w:
                for x in source(travail):
                    tampon.append(x)
                    n[0] += 1
                    n[1] += 1 if x["tel"] else 0
                    if len(tampon) >= 100000:
                        w.write_table(pa.Table.from_pylist(tampon, schema=schema))
                        tampon = []
                w.write_table(pa.Table.from_pylist(tampon, schema=schema))
            os.replace(f + ".part", f)
        except Exception as e:  # noqa: BLE001
            dire("  ÉCHEC de la source", nom, ":", repr(e)[:400])
            if os.path.exists(f + ".part"):
                os.remove(f + ".part")
        bilan[nom] = n
        dire("  ", nom, ":", n[0], "lieux, dont", n[1], "avec un téléphone")
    try:
        domaines_fr(sortie, travail)
    except Exception as e:  # noqa: BLE001
        dire("  ÉCHEC des noms de domaine :", repr(e)[:400])
    return bilan


def domaines_fr(sortie, travail):
    """Les noms de domaine en .fr actifs, déposés depuis moins de trois ans (Afnic, publication mensuelle)."""
    import requests
    d = dt.date.today()
    for _ in range(4):
        r = requests.get(AFNIC % d.strftime("%Y%m"), timeout=900, headers={"User-Agent": AGENT})
        if r.status_code == 200 and r.content[:2] == b"PK":
            break
        d = d.replace(day=1) - dt.timedelta(days=1)
    else:
        raise RuntimeError("fichier de l'Afnic introuvable")
    seuil, n = dt.date.today().year - 3, 0
    z = zipfile.ZipFile(io.BytesIO(r.content))
    with gzip.open(os.path.join(sortie, "domaines-fr.txt.gz"), "wt", encoding="utf-8") as g:
        for v in csv.reader(io.TextIOWrapper(z.open(z.namelist()[0]), encoding="latin1"), delimiter=";"):
            if len(v) >= 12 and not v[11] and v[5] == "fr" and re.fullmatch(r"\d\d-\d\d-\d{4}", v[10]) and int(v[10][6:]) >= seuil:
                g.write(v[0].strip().lower() + "\n")
                n += 1
    dire("Noms de domaine en .fr récents :", n)


# ---------------------------------------------------------------- rapprochement

PAS = .021   # la maille de recherche : au moins 1,5 km en France


def maille(lat, lon):
    return int(lat // PAS), int(lon // PAS)


class Entreprise:
    __slots__ = ("i", "noms", "personne", "lat", "lon", "cp", "rue", "vague")


def preparer(lignes):
    ents, par_mot, par_cp, par_cle, par_rue = [], {}, {}, {}, {}
    for i, x in enumerate(lignes):
        e = Entreprise()
        ei = x["nature"][:1] == "1"
        e.i, e.cp, e.lat, e.lon, e.vague = i, x["cp"], x["lat"], x["lon"], bool(x["commune_seule"])
        e.noms, e.personne = [], None
        ville = set(simple(x.get("commune")).split(" "))   # le nom de la ville ne distingue personne
        for n in {x["enseigne"], "" if ei else x["nom"]}:
            m = mots_nom(n)
            if m:
                e.noms.append(("".join(m), mots_forts(m) - ville))
        if ei:   # le nom d'un entrepreneur individuel est le sien : il faut son prénom et son nom
            m = frozenset(w for w in simple(x["nom"]).split(" ") if len(w) >= 2)
            if len(m) >= 2 and sum(1 for w in m if len(w) >= 3) >= 2:
                e.personne = m
        e.rue = cle_rue(x["adresse"], x["cp"])
        ents.append(e)
        cles = set()
        for cle, forts in e.noms:
            cles.update(forts)
            cles.add("=" + cle)
            if len(forts) >= 2 or any(len(w) >= 8 for w in forts):
                par_cle.setdefault(cle, []).append(e)
        if e.personne:
            cles.add("+" + max(e.personne, key=len))
        for k in cles:
            if e.lat is not None and not e.vague:
                par_mot.setdefault((k,) + maille(e.lat, e.lon), []).append(e)
            par_cp.setdefault((k, e.cp), []).append(e)
        if e.rue:
            par_rue.setdefault(e.rue, []).append(e)
    return ents, par_mot, par_cp, par_cle, par_rue


def note(e, cle, mots, forts, d, meme_rue):
    """Ce que vaut le rapprochement d'un lieu et d'une entreprise : 0 pour rien, 4 pour le même nom à la même adresse."""
    mieux = 0
    for c, f in e.noms:
        if c == cle:
            large = len(f) >= 2 or any(len(w) >= 6 for w in f)
            if meme_rue:
                s = 4
            elif d <= (1.5 if large else .5 if f else .15):
                s = 3
            else:
                s = 0
        elif not f or not forts:
            s = 0
        else:
            communs = f & forts
            part = len(communs) / min(len(f), len(forts))
            long = any(len(w) >= 5 for w in communs)
            if part >= 1 and (len(communs) >= 2 and d <= .3 or long and (meme_rue or d <= .05)):
                s = 2.5 if meme_rue else 2
            elif part >= .6 and len(communs) >= 2 and d <= .2:
                s = 1
            else:
                s = 0
        mieux = max(mieux, s)
    if e.personne and e.personne <= mots:
        mieux = max(mieux, 4 if meme_rue else 3 if d <= 1.5 else 0)
    return mieux


def rapprocher(lignes, dossier):
    """Pour chaque entreprise, ses coordonnées : {indice: {tel, mail, site, origine}}."""
    import pyarrow.parquet as pq
    fichiers = sorted(glob.glob(os.path.join(dossier, "lieux-*.parquet")))
    t0 = time.time()
    ents, par_mot, par_cp, par_cle, par_rue = preparer(lignes)
    dire("Index des entreprises prêt en", round(time.time() - t0), "s")
    par_siret, par_siren = {}, {}
    for i, x in enumerate(lignes):
        par_siret[x["siret"]] = i
        par_siren.setdefault(x["siret"][:9], []).append(i)
    trouves, loin, adresses, noms_tel = {}, {}, {}, {}

    def poser(i, src, s, d, l):
        trouves.setdefault(i, []).append((RANG.index(src), -s, d, l["tel"], l["mail"], l["site"], src, l["n"]))
    n = 0
    for f in fichiers:
        for lot in pq.ParquetFile(f).iter_batches(batch_size=50000):
            for l in lot.to_pylist():
                n += 1
                l["n"] = n
                if l["tel"]:
                    # Un numéro porté par beaucoup de noms différents est celui d'une plateforme ou d'un standard : écarté plus bas.
                    k = noms_tel.setdefault(l["tel"], set())
                    if len(k) < 7:
                        k.add(simple(l["nom"])[:12])
                if l["siret"]:
                    i = par_siret.get(l["siret"])
                    cibles = [i] if i is not None else par_siren.get(l["siret"][:9], []) if len(l["siret"]) == 14 else []
                    for j in cibles:
                        poser(j, "s" if l["src"] == "o" else l["src"], 5, 0, l)
                    if cibles or l["src"] in "rbf":
                        continue
                m = mots_nom(l["nom"])
                if not m:
                    continue
                cle, mots, forts = "".join(m), frozenset(simple(l["nom"]).split(" ")), mots_forts(m + mots_nom(l["marque"]))
                cles = set(forts)
                cles.add("=" + cle)
                cles.update("+" + w for w in mots if len(w) >= 3)
                rue = cle_rue(l["adresse"], l["cp"])
                vus = set()
                if l["lat"] is not None:
                    a, b = maille(l["lat"], l["lon"])
                    for k in cles:
                        for da in (-1, 0, 1):
                            for db in (-1, 0, 1):
                                for e in par_mot.get((k, a + da, b + db), ()):
                                    if e.i in vus:
                                        continue
                                    vus.add(e.i)
                                    d = distance_km(l["lat"], l["lon"], e.lat, e.lon)
                                    s = note(e, cle, mots, forts, d, bool(rue) and rue == e.rue)
                                    if s:
                                        poser(e.i, l["src"], s, d, l)
                if l["cp"]:
                    # Sans position d'un côté ou de l'autre : le même code postal, et le nom entier.
                    for k in cles:
                        for e in par_cp.get((k, l["cp"]), ()):
                            if e.i in vus or (l["lat"] is not None and not e.vague and e.lat is not None):
                                continue
                            vus.add(e.i)
                            s = note(e, cle, mots, forts, 1, bool(rue) and rue == e.rue)
                            if s >= 3:
                                poser(e.i, l["src"], s, 1, l)
                # Un nom rare porté par une seule jeune entreprise, à moins de 30 km : le siège est souvent au domicile.
                if cle in par_cle and l["lat"] is not None:
                    loin.setdefault(cle, []).append((l["lat"], l["lon"], dict(l)))
                if l["metier"] and rue and l["tel"][:2] in ("01", "02", "03", "04", "05", "09") and rue in par_rue:
                    adresses.setdefault((rue, l["metier"]), {})[l["tel"]] = l
    dire("Lieux lus :", n, "en", round(time.time() - t0), "s")
    for cle, ls in loin.items():
        es = par_cle[cle]
        if len({lignes[e.i]["siret"][:9] for e in es}) != 1 or len({l[2]["tel"] or l[2]["site"] for l in ls}) > 2:
            continue
        for e in es:
            if e.i in trouves or e.lat is None:
                continue
            for la, lo, l in ls:
                d = distance_km(la, lo, e.lat, e.lon)
                if d <= 30:
                    poser(e.i, l["src"], 1.5, d, l)
    # Même adresse et même métier : un seul lieu de ce métier, une seule jeune entreprise de ce métier.
    for (rue, categorie), ls in adresses.items():
        naf = [p for p, c in METIERS if categorie in c.split()]
        if not naf or len(ls) != 1:
            continue
        es = [e for e in par_rue[rue] if any(lignes[e.i]["naf"].startswith(p) for p in naf)]
        if len(es) == 1 and len(par_rue[rue]) <= 4 and not any(t[3] for t in trouves.get(es[0].i, ())):
            poser(es[0].i, "a", 0, 0, next(iter(ls.values())))

    # Un lieu ne sert qu'à une société, celle qui lui ressemble le plus (puis la plus proche).
    maitre = {}
    for i, l in trouves.items():
        for t in l:
            if t[0] >= RANG.index("o"):
                k = (t[1], t[2], i)
                if t[7] not in maitre or k < maitre[t[7]]:
                    maitre[t[7]] = k
    sortie = {}
    for i, l in trouves.items():
        siren = lignes[i]["siret"][:9]
        l = [t for t in l if t[7] not in maitre or lignes[maitre[t[7]][2]]["siret"][:9] == siren]
        l.sort(key=lambda t: (t[0] if t[0] < RANG.index("o") else 90 if t[6] == "a" else 50, t[1], t[2], t[0]))
        r = {"tel": "", "mail": "", "site": "", "origine": ""}
        for t in l:
            v = "" if len(noms_tel.get(t[3], ())) > 6 else t[3]
            if v and not r["tel"]:
                r["tel"], r["origine"] = v, t[6]
            if t[6] != "a":
                r["mail"] = r["mail"] or t[4]
                r["site"] = r["site"] or t[5]
        if r["tel"] or r["mail"] or r["site"]:
            r["origine"] = r["origine"] or l[0][6]
            sortie[i] = r
    dire("Rapprochées :", len(sortie), "; avec un téléphone :", sum(1 for r in sortie.values() if r["tel"]), "en", round(time.time() - t0), "s")
    return sortie


# ---------------------------------------------------------------- sites des entreprises

NUMERO = re.compile(r"(?<![\d.+])(?:(?:\+|00)33[\s.\-]?(?:\(0\)[\s.\-]?)?|0)[1-79](?:[\s.\-\u00a0\u202f]?\d{2}){4}(?!\d)")
LIENS = re.compile(r"""href\s*=\s*["']([^"'#>\s]+)["']""", re.I)
LEGAL = re.compile(r"mention|legal|l%C3%A9gal|cgv|cgu|conditions|contact|a-propos|confidentialite", re.I)
HEBERGEUR = re.compile(r"h[ée]berg(?:eur|ement|é)|hosted by", re.I)


def texte_page(h):
    t = re.sub(r"(?is)<(script|style|noscript|svg)\b.*?</\1>", " ", h)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", t)))


def numeros_page(h, legale):
    """Les numéros d'une page, les liens d'appel d'abord ; dans les mentions légales, rien après l'hébergeur."""
    l = [tel(x) for x in re.findall(r"""href\s*=\s*["']tel:([^"']+)""", html.unescape(h), re.I)]
    t = texte_page(h)
    if legale:
        m = HEBERGEUR.search(t)
        if m:
            t = t[:m.start()]
    for m in NUMERO.finditer(t):
        if not re.search(r"(fax|t[ée]l[ée]copie)\W{0,6}$", t[max(0, m.start() - 16):m.start()], re.I):
            l.append(tel(m.group(0)))
    return [x for x in l if x]


def siren_present(h, siren):
    return re.search(r"(?<!\d)" + r"[\s.\u00a0\u202f\-]?".join(siren[k:k + 3] for k in (0, 3, 6)), texte_page(h)) is not None \
        or re.search(r"(?<!\d)" + siren, h) is not None


def slugs(nom):
    """Les noms de domaine plausibles d'une entreprise : son nom d'un trait, ou avec des tirets."""
    tous = [m.lower() for m in simple(nom).split(" ") if m]
    sans = [m for m in tous if m.upper() not in ("SARL", "SAS", "SASU", "EURL", "SA", "SCI", "SELARL", "STE", "SOCIETE")]
    r = []
    debut = sans[1:] if sans[:1] in (["le"], ["la"], ["les"], ["l"]) else sans
    for l in (sans, debut, [m for m in sans if m.upper() not in MOTS_VIDES]):
        for s in ("".join(l), "-".join(l)):
            if 4 <= len(s) <= 50 and not s.isdigit() and s not in r:
                r.append(s)
    return r


def commencent(tries, debut):
    """Les domaines dont le nom commence ainsi : « dupontel-menuiserie » pour « dupontel »."""
    k = bisect.bisect_left(tries, debut)
    r = []
    while k < len(tries) and tries[k].startswith(debut) and len(r) < 4:
        r.append(tries[k])
        k += 1
    return r if len(r) <= 3 else []


def candidats_sites(lignes, coord, dossier):
    """Qui lire : d'abord les sites déjà connus sans numéro, puis les noms de domaine en .fr qui portent le nom de l'entreprise
    ou commencent par lui. (Le .com, essayé sur 17 700 entreprises, n'a rendu que 0,16 % de numéros.)"""
    f = os.path.join(dossier, "domaines-fr.txt.gz")
    connus = set()
    if os.path.exists(f):
        with gzip.open(f, "rt", encoding="utf-8") as g:
            connus = {l.strip() for l in g}
    tries = sorted(connus)
    listes, porteurs = {}, Counter()
    for i, x in enumerate(lignes):
        c = coord.get(i) or {}
        if c.get("tel") and c.get("origine") != "a":
            continue
        siren = x["siret"][:9]
        if c.get("site"):
            listes.setdefault(siren, (i, []))[1].insert(0, (c["site"], True))
        if x["ecarte"]:
            continue
        exacts, proches = [], []
        for n in (x["enseigne"], x["nom"]):
            for s in slugs(n) if n else []:
                if s + ".fr" in connus:
                    exacts.append(s + ".fr")
                if len(s) >= 9:
                    proches += commencent(tries, s)
        for d in dict.fromkeys(exacts + proches):
            l = listes.setdefault(siren, (i, []))[1]
            if all(y[0] != d for y in l):
                l.append((d, False))
                porteurs[d] += 1
    # Un domaine que plus de cinq jeunes sociétés pourraient porter ne départage rien.
    sortie = []
    for siren, (i, l) in listes.items():
        l = [y for y in l if y[1] or porteurs[y[0]] <= 5][:4]
        if l:
            sortie.append((siren, l))
    sortie.sort(key=lambda y: not y[1][0][1])
    return sortie


async def visiter(session, siren, domaines, causes):
    """Le premier domaine qui convient : {domaine, tel, mail, sur (le SIREN y est écrit)}, ou rien. « Muet » si un serveur de noms
    n'a pas répondu : on ne sait pas, on réessaiera."""
    import socket
    muet = False
    from urllib.parse import urljoin, urlsplit
    from urllib.robotparser import RobotFileParser

    async def page(u):
        try:
            async with session.get(u, max_redirects=4) as r:
                if r.status != 200 or "html" not in (r.headers.get("content-type") or "text/html"):
                    return "", str(r.url)
                b = await r.content.read(700000)
                return b.decode(r.charset or "utf-8", "replace"), str(r.url)
        except Exception:  # noqa: BLE001
            return "", u
    # Un certificat posé sur « www » seulement, ou pas de https : une seconde adresse pour le même domaine.
    adresses = [(d, connu, u % d) for d, connu in domaines for u in ("https://%s/", "http://www.%s/")]
    clos = set()
    for d, connu, base in adresses:
        if d in clos:
            continue
        regles = RobotFileParser()
        try:
            async with session.get(base + "robots.txt") as r:
                t = (await r.content.read(60000)).decode("utf-8", "replace") if r.status == 200 else ""
        except Exception as e:  # noqa: BLE001
            o = getattr(e, "os_error", None)
            absent = isinstance(o, socket.gaierror) and o.errno in (socket.EAI_NONAME, getattr(socket, "EAI_NODATA", -5))
            causes["absent" if absent else type(e).__name__ + (" " + str(o)[:50] if isinstance(o, socket.gaierror) else "")] += 1
            muet = muet or isinstance(o, socket.gaierror) and not absent
            if absent and base.startswith("https"):
                clos.add(d)
            continue   # rien ne répond à cette adresse
        clos.add(d)
        regles.parse([] if "<html" in t.lower() else t.splitlines())
        if not regles.can_fetch(AGENT, base):
            continue
        h, u = await page(base)
        if not h:
            causes["sans page"] += 1
            continue
        causes["page"] += 1
        hote = urlsplit(u).netloc
        if SITES_ANNUAIRES.search(hote):
            continue
        sur, nums, mels = siren_present(h, siren), numeros_page(h, False), [mail(x) for x in re.findall(r"mailto:([^\"'>\s]+)", h)]
        suites = []
        for x in LIENS.findall(h):
            v = urljoin(u, html.unescape(x)).split("#")[0]
            if LEGAL.search(v) and urlsplit(v).netloc == hote and v not in suites and not re.search(r"\.(pdf|jpe?g|png|css|js)$", v, re.I):
                suites.append(v)
        suites.sort(key=lambda v: 0 if re.search("mention|legal", v, re.I) else 1 if "contact" in v.lower() else 2)
        if not suites:
            suites = [urljoin(u, "/mentions-legales"), urljoin(u, "/contact")]
        for v in suites[:3]:
            if sur and nums:
                break
            if not regles.can_fetch(AGENT, v):
                continue
            g, _ = await page(v)
            if not g:
                continue
            legale = bool(re.search("mention|legal|cg[uv]", v, re.I))
            sur = sur or siren_present(g, siren)
            nums += numeros_page(g, legale)
            mels += [mail(x) for x in re.findall(r"mailto:([^\"'>\s]+)", g)] if not legale else []
        if sur or connu:
            c = Counter(nums)
            meilleur = max(c, key=lambda k: (c[k], -nums.index(k))) if c else ""
            return {"d": d, "t": meilleur, "m": next((m for m in mels if m), ""), "s": 1 if sur else 0}
    return {"muet": 1} if muet else None


def lire_lot(a_faire, fin, aujourdhui, simultanes):
    """Une part des sites, dans son propre processus."""
    import aiohttp
    memoire, causes = {}, Counter()

    async def tout():
        file = iter(a_faire)
        # La résolution des noms du système, avec assez de fils pour ne pas faire la queue.
        asyncio.get_running_loop().set_default_executor(concurrent.futures.ThreadPoolExecutor(simultanes))
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=12, connect=6), headers={"User-Agent": AGENT, "Accept-Language": "fr"},
                                         max_field_size=32000, connector=aiohttp.TCPConnector(limit=simultanes, limit_per_host=4, ttl_dns_cache=300,
                                                                                              resolver=aiohttp.ThreadedResolver())) as session:
            async def ouvrier():
                for siren, l in file:
                    if time.time() > fin:
                        return
                    try:
                        r = await asyncio.wait_for(visiter(session, siren, l, causes), 60)
                    except Exception:  # noqa: BLE001
                        r = None
                    if r and r.get("muet"):
                        continue
                    memoire[siren] = dict(r or {}, v=aujourdhui)
                    if len(memoire) % 10000 == 0:
                        dire("  ", len(memoire), "lus,", sum(1 for x in memoire.values() if x.get("t")), "numéros")
            await asyncio.gather(*[ouvrier() for _ in range(simultanes)])
    asyncio.run(tout())
    dire("  causes :", dict(causes.most_common(9)))
    return memoire


def lire_sites(candidats, memoire, budget_s, aujourdhui, simultanes=100):
    """Lit les sites dans le temps donné. « memoire » garde ce qu'on sait déjà d'un passage à l'autre ; un échec se retente après deux mois."""
    import multiprocessing
    perime = (dt.date.fromisoformat(aujourdhui) - dt.timedelta(days=60)).isoformat()
    a_faire = [(s, l) for s, l in candidats if s not in memoire or memoire[s].get("v", "") < perime]
    dire("Sites à lire :", len(a_faire), "; déjà en mémoire :", len(candidats) - len(a_faire))
    if not a_faire:
        return
    n, fin = max(1, os.cpu_count() or 1), time.time() + budget_s
    # « spawn » : chaque processus part à vide, sans la copie des entreprises.
    with multiprocessing.get_context("spawn").Pool(n) as bassin:
        lots = bassin.starmap(lire_lot, [(a_faire[k::n], fin, aujourdhui, simultanes) for k in range(n)])
    for m in lots:
        for s, v in m.items():
            # Un site qui ne répond pas aujourd'hui n'efface pas ce qu'on y avait lu.
            memoire[s] = v if v.get("d") or not (memoire.get(s) or {}).get("d") else dict(memoire[s], v=aujourdhui)
    dire("Sites lus :", sum(len(m) for m in lots), "sur", len(a_faire), "; numéros trouvés :", sum(1 for m in lots for v in m.values() if v.get("t")))


# ---------------------------------------------------------------- pour construire.py

def completer(lignes, dossier, precedent, etat_prec, aujourdhui, budget_sites=3000):
    """Pose tel, mail, site et origine sur chaque ligne ; rend la mémoire des sites, à garder pour le passage suivant."""
    memoire = {}
    f = os.path.join(etat_prec, "sites.json.gz") if etat_prec else ""
    if f and os.path.exists(f):
        with gzip.open(f, "rt", encoding="utf-8") as g:
            memoire = json.load(g)
    for x in lignes:
        x["tel"] = x["mail"] = x["site"] = x["origine"] = ""
    if not dossier or not glob.glob(os.path.join(dossier, "lieux-*.parquet")):
        dire("Pas de sources de coordonnées : celles de l'édition précédente restent.")
        for x in lignes:
            p = precedent.get(x["siret"]) or {}
            for k in ("tel", "mail", "site", "origine"):
                x[k] = p.get(k, "")
        coord = None
    else:
        coord = rapprocher(lignes, dossier)
        if budget_sites:
            lire_sites(candidats_sites(lignes, coord, dossier), memoire, budget_sites, aujourdhui)
        sirens = {x["siret"][:9] for x in lignes}
        memoire = {s: v for s, v in memoire.items() if s in sirens}
        # Un numéro commun à plusieurs sites est celui de l'agence web ou de l'hébergeur.
        partages = Counter(v["t"] for v in memoire.values() if v.get("t"))
        for i, x in enumerate(lignes):
            c, w = coord.get(i), memoire.get(x["siret"][:9]) or {}
            t = w.get("t") if w.get("t") and partages[w["t"]] <= 2 else ""
            if c:
                x.update(c)
            if w.get("s"):   # le SIREN est sur le site : il l'emporte sur un rapprochement par le nom
                if t and (not x["tel"] or x["origine"] in "ova"):
                    x["tel"], x["origine"] = t, "w"
                x["mail"], x["site"] = x["mail"] or w.get("m", ""), w["d"]
                x["origine"] = x["origine"] or "w"
            elif w.get("d") and c and c["site"] == w["d"]:
                if t and (not x["tel"] or x["origine"] == "a"):
                    x["tel"], x["origine"] = t, c["origine"] if c["origine"] != "a" else "v"
                x["mail"] = x["mail"] or w.get("m", "")
    retraits = set()
    f = os.path.join(ICI, "retraits.txt")
    if os.path.exists(f):
        retraits = {re.sub(r"\D", "", l)[:9] for l in open(f, encoding="utf-8") if re.match(r"\s*\d", l)}
    for x in lignes:
        if x["siret"][:9] in retraits:
            x["tel"] = x["mail"] = x["site"] = x["origine"] = ""
    dire("Avec un téléphone :", sum(1 for x in lignes if x["tel"] and x["origine"] != "a"), "; un mail :", sum(1 for x in lignes if x["mail"]), "; un site :",
         sum(1 for x in lignes if x["site"]), "; origines :", dict(Counter(x["origine"] for x in lignes if x["tel"])))
    return memoire


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--sortie", required=True)
    a.add_argument("--travail", default="/tmp/coordonnees")
    o = a.parse_args()
    b = collecter(o.sortie, o.travail)
    sys.exit(0 if any(n[1] for n in b.values()) else 1)
