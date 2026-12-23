#!/usr/bin/env python3
"""Créations récentes pour la carte de Gonyali.

Toutes les entreprises actives de France créées depuis moins de deux ans, d'après la base Sirene de l'Insee
(Licence Ouverte 2.0), avec leur position, découpées en tuiles que la carte charge zone par zone.

Deux sortes de passage :
  complet    le stock du mois (unités légales, établissements) et la géolocalisation de l'Insee ;
  quinzaine  l'édition précédente, plus ce que l'API Sirene connaît depuis (créations, fermetures, changements),
             si la clé INSEE_CLE est fournie. Sans clé, rien de neuf entre deux stocks.
Le mode auto fait un passage complet quand un nouveau stock est paru, sinon une quinzaine.

Sortie : <sortie>/site, publié sous donnees/creations/, et <sortie>/etat, gardé pour le passage suivant.
Une entreprise est « nouvelle » quand elle est arrivée depuis l'édition précédente (date « depuis » de l'index).

Lancement : python construire.py --precedent <édition précédente> --sortie <dossier> [--mode auto|complet|quinzaine]
Essai hors réseau : --ul, --etab, --geo (fichiers parquet au schéma de l'Insee), --aujourdhui AAAA-MM-JJ, --hors-reseau.
"""
import argparse
import datetime as dt
import gzip
import json
import math
import os
import re
import shutil
import subprocess
import time
import unicodedata

import duckdb
import numpy as np

import coordonnees

ICI = os.path.dirname(os.path.abspath(__file__))
FORMAT = 1
ZMAX = 16                  # les tuiles les plus fines (environ 600 m de côté)
PAR_TUILE = 3000           # au-delà, une tuile se découpe en quatre
SEUIL_DOMICILIATION = 10   # autant de jeunes entreprises à la même adresse : une adresse de domiciliation
DUREE_SIGNAUX_MOIS = 6     # un déménagement, un nouvel établissement, des premiers salariés restent signalés six mois
SIRENE = "5b7ffc618b4c4169d30727e0"   # data.gouv.fr : Base Sirene des entreprises et de leurs établissements
GEOLOC = "61d5e2d372a52d9f9411ff88"   # data.gouv.fr : Géolocalisation des établissements du répertoire Sirene
API_SIRENE = "https://api.insee.fr/api-sirene/3.11/siret"
GEOCODAGE = "https://data.geopf.fr/geocodage"
SOURCE = "Insee, base Sirene des entreprises et de leurs établissements (Licence Ouverte 2.0)"

COLONNES = ["siret", "nom", "enseigne", "naf", "creation", "lat", "lon", "adresse", "cp", "commune", "insee", "nature",
            "tranche", "drapeaux", "ecarte", "apparition", "signaux", "tel", "mail", "site", "origine"]
# drapeaux : e employeur, s siège, l local ouvert depuis la création, d adresse de domiciliation, c position au centre de la commune
# signaux : ce que les mises à jour ont révélé, « code:AAAAMMJJ » séparés par des virgules (date de la mise à jour qui l'a vu),
#           gardés six mois. t déménagement (un nouvel établissement remplace un ancien fermé), o ouverture d'un autre
#           établissement, s premiers salariés.
# tel, mail, site, origine : voir coordonnees.py (dix chiffres ; le domaine seul ; une lettre pour la source).
# ecarte : profil écarté d'habitude. i SCI et locations immobilières, h holding ou fonds, a association,
#          p production d'électricité, v coursier ou vente à domicile.
ECARTES_NAF = {"68.20A": "i", "68.20B": "i", "41.10D": "i", "70.10Z": "h", "64.20Z": "h", "64.30Z": "h", "66.30Z": "h",
               "35.11Z": "p", "94.99Z": "a", "53.20Z": "v", "47.99A": "v"}
TYPES_VOIE = {"AV": "avenue", "BD": "boulevard", "CHE": "chemin", "ALL": "allée", "PL": "place", "RTE": "route", "IMP": "impasse",
              "QUA": "quai", "SQ": "square", "CRS": "cours", "FG": "faubourg", "LD": "lieu-dit", "RPT": "rond-point",
              "PROM": "promenade", "PAS": "passage", "PASS": "passage", "HAM": "hameau", "CHS": "chaussée", "MTE": "montée",
              "ESP": "esplanade", "TRA": "traverse", "RES": "résidence", "DOM": "domaine", "CAR": "carrefour", "VLA": "villa",
              "LOT": "lotissement", "SEN": "sentier", "CTRE": "centre", "GR": "grande rue", "PARV": "parvis", "PTR": "petite rue",
              "VC": "voie communale", "CC": "chemin communal", "CR": "chemin rural", "ZA": "ZA", "ZAC": "ZAC", "ZI": "ZI",
              "RUE": "rue", "VOIE": "voie", "CITE": "cité", "QUAI": "quai", "PARC": "parc", "COUR": "cour", "CLOS": "clos",
              "MAIL": "mail", "PORT": "port", "SENTE": "sente", "TSSE": "terrasse", "ACH": "ancien chemin", "ART": "artère",
              "DSC": "descente", "ECA": "écart", "GPL": "grande place", "HLE": "halle", "LEVE": "levée", "MAR": "marché",
              "NTE": "nouvelle route", "PLT": "plateau", "PRV": "parvis", "PTA": "petite avenue", "RLE": "ruelle", "ROC": "rocade",
              "RPE": "rampe", "SOUS": "sous", "VTE": "vieille route", "VEN": "venelle", "VGE": "village", "ZONE": "zone"}
# Depuis Sirene 4, le type de voie vient souvent en toutes lettres et sans accents.
TYPES_VOIE.update({"ALLEE": "allée", "AVENUE": "avenue", "BOULEVARD": "boulevard", "CHEMIN": "chemin", "ROUTE": "route", "IMPASSE": "impasse",
                   "PLACE": "place", "SQUARE": "square", "COURS": "cours", "FAUBOURG": "faubourg", "LIEU-DIT": "lieu-dit", "LIEU DIT": "lieu-dit",
                   "HAMEAU": "hameau", "RESIDENCE": "résidence", "DOMAINE": "domaine", "LOTISSEMENT": "lotissement", "PROMENADE": "promenade",
                   "PASSAGE": "passage", "CHAUSSEE": "chaussée", "MONTEE": "montée", "ESPLANADE": "esplanade", "TRAVERSE": "traverse",
                   "SENTIER": "sentier", "CARREFOUR": "carrefour", "RUELLE": "ruelle", "TERRASSE": "terrasse", "VENELLE": "venelle",
                   "ROND-POINT": "rond-point", "ROND POINT": "rond-point", "GRANDE RUE": "grande rue", "QUARTIER": "quartier",
                   "ZONE ARTISANALE": "zone artisanale", "ZONE INDUSTRIELLE": "zone industrielle", "ZONE D'ACTIVITE": "zone d'activité",
                   "CENTRE COMMERCIAL": "centre commercial", "LIEUDIT": "lieu-dit", "RTE": "route", "GR": "grande rue"})
MOIS = {"janvier": 1, "février": 2, "fevrier": 2, "mars": 3, "avril": 4, "mai": 5, "juin": 6, "juillet": 7, "août": 8, "aout": 8,
        "septembre": 9, "octobre": 10, "novembre": 11, "décembre": 12, "decembre": 12}
PETITS_MOTS = {"de", "du", "des", "la", "le", "les", "et", "à", "au", "aux", "en", "sur", "sous", "l", "d", "lès", "les"}


def dire(*t):
    print(dt.datetime.now().strftime("%H:%M:%S"), *t, flush=True)


# ---------------------------------------------------------------- textes

def propre(t, suite=False):
    """Un libellé en majuscules (Sirene) écrit comme dans une adresse : « rue de la Paix », « Saint-Lô ».
    suite : le libellé continue une phrase (le nom d'une voie après « rue »), ses petits mots restent en minuscules."""
    t = re.sub(r"\s+", " ", str(t or "")).strip()
    if not t:
        return ""
    mots = re.split(r"([ \-'’])", t.lower())
    sortie = []
    for i, m in enumerate(mots):
        if not m or m in " -'’":
            sortie.append(m)
            continue
        if (i > 0 or suite) and m in PETITS_MOTS:
            sortie.append(m)
        elif re.fullmatch(r"[0-9]+[a-z]?", m):
            sortie.append(m)
        else:
            sortie.append(m[0].upper() + m[1:])
    return "".join(sortie)


def champ(t):
    return re.sub(r"[\t\r\n]+", " ", str(t or "")).strip()


def cle_adresse(adresse, insee):
    a = unicodedata.normalize("NFD", str(adresse or "")).encode("ascii", "ignore").decode().upper()
    a = re.sub(r"[^A-Z0-9]+", " ", a).strip()
    return (insee or "") + "|" + a if a else ""


def departement(insee):
    insee = str(insee or "")
    if not insee:
        return ""
    return insee[:3] if insee.startswith("97") else insee[:2]


def jour(d):
    """Date ou texte vers AAAA-MM-JJ, ou chaîne vide. Le répertoire a quelques dates impossibles (l'an 26, l'an 3016) : écartées."""
    if d is None:
        return ""
    if isinstance(d, (dt.date, dt.datetime)):
        return "%04d-%02d-%02d" % (d.year, d.month, d.day) if 1900 <= d.year <= 2100 else ""
    m = re.match(r"(\d{4})-?(\d{2})-?(\d{2})", str(d))
    return "%s-%s-%s" % m.groups() if m and 1900 <= int(m.group(1)) <= 2100 else ""


def compact(iso):
    return iso.replace("-", "") if iso else ""


def iso_de_compact(c):
    return "%s-%s-%s" % (c[:4], c[4:6], c[6:8]) if c and len(c) == 8 else ""


def moins_mois(iso, n):
    d = dt.date.fromisoformat(iso)
    m = d.month - 1 - n
    a = d.year + m // 12
    m = m % 12 + 1
    j = min(d.day, [31, 29 if a % 4 == 0 and (a % 100 or a % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1])
    return dt.date(a, m, j).isoformat()


# ---------------------------------------------------------------- réseau

def lire_json(url, entetes=None, essais=4):
    import requests
    for k in range(essais):
        try:
            r = requests.get(url, headers=entetes or {}, timeout=60)
            if r.status_code == 429 or r.status_code >= 500:
                raise RuntimeError("HTTP %d" % r.status_code)
            r.raise_for_status()
            return r.json()
        except Exception as e:  # noqa: BLE001
            if k == essais - 1:
                raise
            dire("  nouvel essai après", e)
            time.sleep(5 * (k + 1))


def ressource(jeu, choisir):
    """La ressource d'un jeu data.gouv.fr qui convient, avec son adresse stable et sa date."""
    d = lire_json("https://www.data.gouv.fr/api/1/datasets/%s/" % jeu)
    for r in d.get("resources", []):
        if choisir(r.get("title") or "", (r.get("format") or "").lower()):
            return {"titre": r.get("title"), "url": r.get("latest") or r.get("url"), "date": date_ressource(r)}
    raise RuntimeError("Ressource introuvable dans le jeu " + jeu)


def date_ressource(r):
    m = re.search(r"(\d{1,2}) (\w+) (\d{4})", r.get("title") or "")
    if m and m.group(2).lower() in MOIS:
        return dt.date(int(m.group(3)), MOIS[m.group(2).lower()], int(m.group(1))).isoformat()
    return jour(r.get("last_modified") or r.get("created_at") or "")


def telecharger(url, chemin):
    if os.path.exists(chemin) and os.path.getsize(chemin) > 0:
        return chemin
    dire("Téléchargement", url)
    subprocess.run(["curl", "-fsSL", "--retry", "5", "--retry-delay", "10", "--retry-all-errors", "-o", chemin + ".part", url], check=True)
    os.replace(chemin + ".part", chemin)
    dire("  reçu", round(os.path.getsize(chemin) / 1e6), "Mo")
    return chemin


# ---------------------------------------------------------------- lecture des fichiers de l'Insee

def colonnes_de(con, fichier):
    noms = [r[0] for r in con.execute("DESCRIBE SELECT * FROM read_parquet(?)", [fichier]).fetchall()]
    return {n.lower(): n for n in noms}


def col(cols, nom, alias=None, defaut="NULL"):
    n = cols.get(nom.lower())
    return ('"%s"' % n if n else defaut) + (" AS " + alias if alias else "")


def vrai_sql(expr):
    return "lower(CAST(%s AS VARCHAR)) IN ('true', 't', '1', 'o', 'oui')" % expr


def lire_stock(con, f_ul, f_et, f_geo, periode):
    """Les établissements actifs et diffusibles des unités légales actives créées depuis « periode »."""
    cu, ce = colonnes_de(con, f_ul), colonnes_de(con, f_et)
    for c in ["siren", "dateCreationUniteLegale", "etatAdministratifUniteLegale", "statutDiffusionUniteLegale"]:
        if c.lower() not in cu:
            raise RuntimeError("Colonne absente du stock des unités légales : " + c)
    for c in ["siret", "siren", "etatAdministratifEtablissement", "statutDiffusionEtablissement", "codeCommuneEtablissement"]:
        if c.lower() not in ce:
            raise RuntimeError("Colonne absente du stock des établissements : " + c)
    con.execute("""CREATE OR REPLACE TABLE ul AS SELECT
        lpad(CAST(%s AS VARCHAR), 9, '0') AS siren, TRY_CAST(%s AS DATE) AS creation, CAST(%s AS VARCHAR) AS nature,
        %s, %s, %s, %s, %s, %s, CAST(%s AS VARCHAR) AS naf_ul, CAST(%s AS VARCHAR) AS naf25_ul,
        CAST(%s AS VARCHAR) AS tranche_ul, CAST(%s AS VARCHAR) AS employeur_ul
      FROM read_parquet(?)
      WHERE CAST(%s AS VARCHAR) = 'A' AND CAST(%s AS VARCHAR) = 'O' AND TRY_CAST(%s AS DATE) >= DATE '%s'""" % (
        col(cu, "siren"), col(cu, "dateCreationUniteLegale"), col(cu, "categorieJuridiqueUniteLegale"),
        col(cu, "denominationUniteLegale", "denomination"), col(cu, "nomUniteLegale", "nom"), col(cu, "nomUsageUniteLegale", "nom_usage"),
        col(cu, "prenomUsuelUniteLegale", "prenom_usuel"), col(cu, "prenom1UniteLegale", "prenom1"),
        col(cu, "denominationUsuelle1UniteLegale", "denom_usuelle"),
        col(cu, "activitePrincipaleUniteLegale"), col(cu, "activitePrincipaleNAF25UniteLegale"),
        col(cu, "trancheEffectifsUniteLegale"), col(cu, "caractereEmployeurUniteLegale"),
        col(cu, "etatAdministratifUniteLegale"), col(cu, "statutDiffusionUniteLegale"), col(cu, "dateCreationUniteLegale"), periode), [f_ul])
    dire("Unités légales retenues :", con.execute("SELECT count(*) FROM ul").fetchone()[0])
    con.execute("""CREATE OR REPLACE TABLE et AS SELECT
        lpad(CAST(%s AS VARCHAR), 14, '0') AS siret, lpad(CAST(%s AS VARCHAR), 9, '0') AS siren, TRY_CAST(%s AS DATE) AS creation_et,
        %s AS siege, %s, %s, CAST(%s AS VARCHAR) AS naf_et, CAST(%s AS VARCHAR) AS naf25_et, CAST(%s AS VARCHAR) AS nomenclature_et,
        CAST(%s AS VARCHAR) AS tranche_et, CAST(%s AS VARCHAR) AS employeur_et,
        CAST(%s AS VARCHAR) AS num, CAST(%s AS VARCHAR) AS rep, CAST(%s AS VARCHAR) AS type_voie, CAST(%s AS VARCHAR) AS voie,
        CAST(%s AS VARCHAR) AS cp, CAST(%s AS VARCHAR) AS commune, CAST(%s AS VARCHAR) AS insee,
        TRY_CAST(%s AS DOUBLE) AS lx, TRY_CAST(%s AS DOUBLE) AS ly, CAST(%s AS VARCHAR) AS pays
      FROM read_parquet(?)
      WHERE CAST(%s AS VARCHAR) = 'A' AND CAST(%s AS VARCHAR) = 'O' AND lpad(CAST(%s AS VARCHAR), 9, '0') IN (SELECT siren FROM ul)""" % (
        col(ce, "siret"), col(ce, "siren"), col(ce, "dateCreationEtablissement"),
        vrai_sql(col(ce, "etablissementSiege", None, "NULL")),
        col(ce, "enseigne1Etablissement", "enseigne1"), col(ce, "denominationUsuelleEtablissement", "denom_et"),
        col(ce, "activitePrincipaleEtablissement"), col(ce, "activitePrincipaleNAF25Etablissement"),
        col(ce, "nomenclatureActivitePrincipaleEtablissement"),
        col(ce, "trancheEffectifsEtablissement"), col(ce, "caractereEmployeurEtablissement"),
        col(ce, "numeroVoieEtablissement"), col(ce, "indiceRepetitionEtablissement"), col(ce, "typeVoieEtablissement"),
        col(ce, "libelleVoieEtablissement"), col(ce, "codePostalEtablissement"), col(ce, "libelleCommuneEtablissement"),
        col(ce, "codeCommuneEtablissement"),
        col(ce, "coordonneeLambertAbscisseEtablissement"), col(ce, "coordonneeLambertOrdonneeEtablissement"),
        col(ce, "codePaysEtrangerEtablissement"),
        col(ce, "etatAdministratifEtablissement"), col(ce, "statutDiffusionEtablissement"), col(ce, "siren")), [f_et])
    dire("Établissements retenus :", con.execute("SELECT count(*) FROM et").fetchone()[0])

    # Table NAF 2025 vers NAF 2008, tirée des fichiers qui portent les deux codes (jusqu'à la bascule de janvier 2027).
    table25 = {}
    if "activiteprincipalenaf25etablissement" in ce:
        for n25, n08, k in con.execute("""SELECT CAST(%s AS VARCHAR), CAST(%s AS VARCHAR), count(*) FROM read_parquet(?)
              WHERE %s IS NOT NULL AND %s IS NOT NULL AND CAST(%s AS VARCHAR) = 'A' GROUP BY 1, 2""" % (
                col(ce, "activitePrincipaleNAF25Etablissement"), col(ce, "activitePrincipaleEtablissement"),
                col(ce, "activitePrincipaleNAF25Etablissement"), col(ce, "activitePrincipaleEtablissement"),
                col(ce, "etatAdministratifEtablissement")), [f_et]).fetchall():
            if n25 not in table25 or k > table25[n25][1]:
                table25[n25] = (n08, k)
    # Positions : la géolocalisation de l'Insee, et le centre des entreprises de chaque commune pour les autres.
    centres, pos = {}, {}
    if f_geo:
        cg = colonnes_de(con, f_geo)
        if "siret" not in cg:
            raise RuntimeError("Colonne siret absente de la géolocalisation")
        s_geo = "lpad(CAST(%s AS VARCHAR), 14, '0')" % col(cg, "siret")
        if "y_latitude" in cg and "x_longitude" in cg:
            for s, la, lo in con.execute("""SELECT %s, TRY_CAST(%s AS DOUBLE), TRY_CAST(%s AS DOUBLE) FROM read_parquet(?)
                    WHERE %s IN (SELECT siret FROM et)""" % (s_geo, col(cg, "y_latitude"), col(cg, "x_longitude"), s_geo), [f_geo]).fetchall():
                if la is not None and lo is not None and -90 <= la <= 90 and -180 <= lo <= 180 and (la, lo) != (0, 0):
                    pos[s] = (la, lo)
        elif "x" in cg and "y" in cg:
            rows = con.execute("""SELECT %s, TRY_CAST(%s AS DOUBLE), TRY_CAST(%s AS DOUBLE), CAST(%s AS VARCHAR) FROM read_parquet(?)
                WHERE %s IN (SELECT siret FROM et)""" % (s_geo, col(cg, "x"), col(cg, "y"), col(cg, "epsg", None, "'2154'"), s_geo), [f_geo]).fetchall()
            for r, p in zip(rows, projeter([(r[1], r[2], r[3]) for r in rows])):
                if p:
                    pos[r[0]] = p
        else:
            raise RuntimeError("Ni latitude, longitude ni x, y dans la géolocalisation")
        dire("Positions de l'Insee :", len(pos))
        code = cg.get("plg_code_commune")
        if code:
            if "y_latitude" in cg:
                rq = """SELECT CAST(%s AS VARCHAR) AS c, median(TRY_CAST(%s AS DOUBLE)), median(TRY_CAST(%s AS DOUBLE)), count(*) FROM read_parquet(?)
                    WHERE TRY_CAST(%s AS DOUBLE) BETWEEN -90 AND 90 GROUP BY 1""" % (col(cg, "plg_code_commune"), col(cg, "y_latitude"), col(cg, "x_longitude"), col(cg, "y_latitude"))
                for c, la, lo, _ in con.execute(rq, [f_geo]).fetchall():
                    if c and la is not None and lo is not None:
                        centres[c] = (round(la, 5), round(lo, 5))
            else:
                rows = con.execute("""SELECT CAST(%s AS VARCHAR), median(TRY_CAST(%s AS DOUBLE)), median(TRY_CAST(%s AS DOUBLE)), any_value(CAST(%s AS VARCHAR))
                    FROM read_parquet(?) GROUP BY 1""" % (col(cg, "plg_code_commune"), col(cg, "x"), col(cg, "y"), col(cg, "epsg", None, "'2154'")), [f_geo]).fetchall()
                for r, p in zip(rows, projeter([(r[1], r[2], r[3]) for r in rows])):
                    if r[0] and p:
                        centres[r[0]] = (round(p[0], 5), round(p[1], 5))
            dire("Centres de communes :", len(centres))
    rows = con.execute("""SELECT et.siret, et.siren, ul.creation, et.creation_et, et.siege, ul.nature,
          ul.denomination, ul.nom, ul.nom_usage, ul.prenom_usuel, ul.prenom1, ul.denom_usuelle, et.enseigne1, et.denom_et,
          coalesce(et.naf_et, ul.naf_ul), coalesce(et.naf25_et, ul.naf25_ul), coalesce(et.tranche_et, ul.tranche_ul),
          coalesce(et.employeur_et = 'O' OR ul.employeur_ul = 'O', false), et.num, et.rep, et.type_voie, et.voie, et.cp, et.commune, et.insee,
          NULL, NULL, et.lx, et.ly, et.pays
        FROM et JOIN ul USING (siren)""").fetchall()
    return rows, table25, centres, pos


def projeter(xye):
    """Lambert 93 en métropole, UTM outre-mer : vers latitude, longitude."""
    from pyproj import Transformer
    par = {}
    for i, (x, y, e) in enumerate(xye):
        if x is None or y is None:
            continue
        par.setdefault(str(e or "2154").replace("EPSG:", "").strip() or "2154", []).append(i)
    sortie = [None] * len(xye)
    for e, idx in par.items():
        try:
            t = Transformer.from_crs("EPSG:" + e, "EPSG:4326", always_xy=True)
        except Exception:  # noqa: BLE001
            dire("  projection inconnue :", e)
            continue
        xs = np.array([xye[i][0] for i in idx], dtype=float)
        ys = np.array([xye[i][1] for i in idx], dtype=float)
        lon, lat = t.transform(xs, ys)
        for k, i in enumerate(idx):
            if math.isfinite(lat[k]) and math.isfinite(lon[k]) and -90 <= lat[k] <= 90 and -180 <= lon[k] <= 180:
                sortie[i] = (float(lat[k]), float(lon[k]))
    return sortie


def depuis_stock(r, naf08, table25):
    """Une ligne de la jointure vers un enregistrement de la carte."""
    (siret, siren, creation, creation_et, siege, nature, denomination, nom, nom_usage, prenom_usuel, prenom1, denom_usuelle,
     enseigne1, denom_et, naf, naf25, tranche, employeur, num, rep, type_voie, voie, cp, commune, insee, lat, lon, lx, ly, pays) = r
    if denomination and denomination != "[ND]":
        nom_aff = denomination
    else:
        nom_aff = " ".join(x for x in [prenom_usuel or prenom1, nom_usage or nom] if x and x != "[ND]")
    enseigne = next((x for x in [enseigne1, denom_et, denom_usuelle] if x and x != "[ND]" and x != nom_aff), "")
    tv = TYPES_VOIE.get(str(type_voie or "").upper().strip(), str(type_voie or "").lower().strip()) if type_voie else ""
    adresse = " ".join(x for x in [str(num or "").strip() + (str(rep or "").strip().lower()), tv, propre(voie, bool(tv))] if x).strip()
    return {
        "siret": str(siret), "siren": str(siren), "nom": champ(nom_aff), "enseigne": champ(enseigne),
        "naf": code_naf(naf, naf25, naf08, table25), "creation": jour(creation), "creation_et": jour(creation_et),
        "siege": bool(siege), "nature": str(nature or ""), "tranche": str(tranche or ""), "employeur": bool(employeur),
        "adresse": champ(adresse), "cp": str(cp or ""), "commune": propre(commune), "insee": str(insee or ""),
        "lat": lat, "lon": lon, "lx": lx, "ly": ly, "commune_seule": False, "pays": str(pays or ""),
    }


def code_naf(naf, naf25, naf08, table25):
    """Le code NAF 2008 (celui des libellés et des profils écartés), même après la bascule vers la NAF 2025."""
    naf = str(naf or "").strip().upper()
    if naf in naf08:
        return naf
    for c in [naf, str(naf25 or "").strip().upper()]:
        if c and c in table25:
            return table25[c]
    return naf


# ---------------------------------------------------------------- édition précédente

def lire_edition(dossier):
    """L'index et toutes les entreprises d'une édition publiée (le dossier « site » de la branche donnees)."""
    f = os.path.join(dossier, "site", "index.json")
    if not os.path.exists(f):
        return None, {}
    index = json.load(open(f, encoding="utf-8"))
    if index.get("format") != FORMAT:
        dire("Édition précédente dans un autre format : elle sert seulement de date de départ.")
        return index, {}
    noms = index["colonnes"]
    lignes = {}
    for t in index["tuiles"]:
        chemin = os.path.join(dossier, "site", "t", "%d-%d-%d.tsv.gz" % tuple(t[:3]))
        with gzip.open(chemin, "rt", encoding="utf-8") as g:
            for l in g:
                v = l.rstrip("\n").split("\t")
                if len(v) != len(noms):
                    continue
                e = dict(zip(noms, v))
                lignes[e["siret"]] = e
    dire("Édition précédente :", index.get("edition"), len(lignes), "entreprises")
    return index, lignes


def depuis_tuile(e):
    """Une ligne publiée vers un enregistrement de travail (pour la quinzaine et les positions déjà connues)."""
    d = e.get("drapeaux", "")
    return {
        "siret": e["siret"], "siren": e["siret"][:9], "nom": e["nom"], "enseigne": e["enseigne"], "naf": e["naf"],
        "creation": iso_de_compact(e["creation"]), "creation_et": "", "siege": "s" in d, "nature": e["nature"],
        "tranche": e["tranche"], "employeur": "e" in d, "adresse": e["adresse"], "cp": e["cp"], "commune": e["commune"],
        "insee": e["insee"], "lat": float(e["lat"]), "lon": float(e["lon"]), "lx": None, "ly": None, "commune_seule": "c" in d,
        "local": "l" in d, "apparition": iso_de_compact(e["apparition"]), "signaux": e.get("signaux", ""),
        "tel": e.get("tel", ""), "mail": e.get("mail", ""), "site": e.get("site", ""), "origine": e.get("origine", ""),
    }


# ---------------------------------------------------------------- API Sirene (quinzaine)

def api_sirene(cle, periode, depuis_horodatage, naf08, table25):
    """Les établissements des unités créées depuis « periode » traités par l'Insee depuis l'édition précédente."""
    import requests
    q = "dateCreationUniteLegale:[%s TO *] AND dateDernierTraitementEtablissement:[%s TO *]" % (periode, depuis_horodatage)
    curseur, vus, sortie = "*", 0, []
    entetes = {"X-INSEE-Api-Key-Integration": cle, "Accept": "application/json"}
    while True:
        for essai in range(5):
            r = requests.get(API_SIRENE, params={"q": q, "nombre": 1000, "curseur": curseur}, headers=entetes, timeout=90)
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(20 * (essai + 1))
                continue
            break
        if r.status_code == 404:  # aucun résultat
            break
        if r.status_code in (401, 403):
            raise RuntimeError("La clé de l'API Sirene est refusée (HTTP %d)." % r.status_code)
        r.raise_for_status()
        j = r.json()
        for e in j.get("etablissements", []):
            sortie.append(depuis_api(e, naf08, table25))
        vus += len(j.get("etablissements", []))
        suivant = (j.get("header") or {}).get("curseurSuivant")
        if not suivant or suivant == curseur:
            break
        curseur = suivant
        time.sleep(2.1)  # 30 requêtes par minute au plus
    dire("API Sirene :", vus, "établissements traités depuis", depuis_horodatage)
    return sortie


def depuis_api(e, naf08, table25):
    u = e.get("uniteLegale") or {}
    a = e.get("adresseEtablissement") or {}
    p = (e.get("periodesEtablissement") or [{}])[0]
    actif = p.get("etatAdministratifEtablissement") == "A" and u.get("etatAdministratifUniteLegale") == "A" \
        and e.get("statutDiffusionEtablissement") == "O" and u.get("statutDiffusionUniteLegale") == "O"
    r = (e.get("siret"), e.get("siren"), u.get("dateCreationUniteLegale"), e.get("dateCreationEtablissement"), e.get("etablissementSiege"),
         u.get("categorieJuridiqueUniteLegale"), u.get("denominationUniteLegale"), u.get("nomUniteLegale"), u.get("nomUsageUniteLegale"),
         u.get("prenomUsuelUniteLegale"), u.get("prenom1UniteLegale"), u.get("denominationUsuelle1UniteLegale"),
         p.get("enseigne1Etablissement"), p.get("denominationUsuelleEtablissement"),
         p.get("activitePrincipaleEtablissement") or u.get("activitePrincipaleUniteLegale"), None,
         e.get("trancheEffectifsEtablissement") or u.get("trancheEffectifsUniteLegale"),
         p.get("caractereEmployeurEtablissement") == "O" or u.get("caractereEmployeurUniteLegale") == "O",
         a.get("numeroVoieEtablissement"), a.get("indiceRepetitionEtablissement"), a.get("typeVoieEtablissement"),
         a.get("libelleVoieEtablissement"), a.get("codePostalEtablissement"), a.get("libelleCommuneEtablissement"),
         a.get("codeCommuneEtablissement"), None, None,
         a.get("coordonneeLambertAbscisseEtablissement"), a.get("coordonneeLambertOrdonneeEtablissement"), a.get("codePaysEtrangerEtablissement"))
    x = depuis_stock(r, naf08, table25)
    x["actif"] = actif
    return x


# ---------------------------------------------------------------- positions manquantes

def geocoder(lignes, budget_s):
    """Les adresses sans position, par le service de géocodage de la Géoplateforme (IGN) : par fichier, sinon une à une."""
    import csv
    import io
    import requests
    a_faire = [x for x in lignes if x["adresse"] and x["insee"]]
    if not a_faire:
        return 0
    debut, trouves = time.time(), 0
    for i in range(0, len(a_faire), 5000):
        lot = a_faire[i:i + 5000]
        f = io.StringIO()
        w = csv.writer(f)
        w.writerow(["id", "adresse", "citycode"])
        for k, x in enumerate(lot):
            w.writerow([k, x["adresse"], x["insee"]])
        try:
            r = requests.post(GEOCODAGE + "/search/csv", files={"data": ("adresses.csv", f.getvalue().encode("utf-8"), "text/csv")},
                              data=[("columns", "adresse"), ("citycode", "citycode"), ("index", "address")], timeout=300)
            if r.status_code != 200 or "latitude" not in r.text[:2000]:
                raise RuntimeError("HTTP %d" % r.status_code)
            for v in csv.DictReader(io.StringIO(r.text)):
                k = int(v["id"])
                try:
                    score = float(v.get("result_score") or 0)
                except ValueError:
                    score = 0
                if score >= .5 and v.get("latitude") and (v.get("result_citycode") or "")[:2] == lot[k]["insee"][:2]:
                    lot[k]["lat"], lot[k]["lon"] = float(v["latitude"]), float(v["longitude"])
                    trouves += 1
        except Exception as e:  # noqa: BLE001
            dire("  géocodage par fichier indisponible (%s) : adresse par adresse" % e)
            trouves += geocoder_un_par_un([x for x in a_faire[i:] if x["lat"] is None], budget_s - (time.time() - debut))
            break
        if time.time() - debut > budget_s:
            break
    dire("Adresses géocodées :", trouves, "sur", len(a_faire))
    return trouves


def geocoder_un_par_un(lignes, budget_s):
    import requests
    from concurrent.futures import ThreadPoolExecutor
    s = requests.Session()
    fin = time.time() + max(0, budget_s)

    def un(x):
        if time.time() > fin:
            return 0
        try:
            r = s.get(GEOCODAGE + "/search", params={"q": x["adresse"], "citycode": x["insee"], "limit": 1, "index": "address"}, timeout=20)
            if r.status_code == 429:
                time.sleep(2)
                return 0
            f = (r.json().get("features") or [None])[0]
            if f and f["properties"].get("score", 0) >= .5:
                x["lon"], x["lat"] = f["geometry"]["coordinates"]
                return 1
        except Exception:  # noqa: BLE001
            return 0
        return 0
    with ThreadPoolExecutor(max_workers=8) as ex:
        return sum(ex.map(un, lignes))


# ---------------------------------------------------------------- découpage en tuiles

def morton(x, y):
    def etaler(v):
        v = v.astype(np.uint64) & np.uint64(0xFFFF)
        v = (v | (v << np.uint64(8))) & np.uint64(0x00FF00FF)
        v = (v | (v << np.uint64(4))) & np.uint64(0x0F0F0F0F)
        v = (v | (v << np.uint64(2))) & np.uint64(0x33333333)
        v = (v | (v << np.uint64(1))) & np.uint64(0x55555555)
        return v
    return etaler(x) | (etaler(y) << np.uint64(1))


def tuiles(lat, lon):
    """Les feuilles d'un arbre quaternaire : jamais plus de PAR_TUILE entreprises, sauf au zoom le plus fin."""
    n = 2 ** ZMAX
    la = np.clip(np.radians(lat), -1.4844, 1.4844)
    x = np.clip(((lon + 180) / 360 * n).astype(np.int64), 0, n - 1)
    y = np.clip(((1 - np.log(np.tan(la) + 1 / np.cos(la)) / math.pi) / 2 * n).astype(np.int64), 0, n - 1)
    m = morton(x, y)
    ordre = np.argsort(m, kind="stable")
    ms = m[ordre]
    feuilles = []

    def decouper(z, tx, ty, a, b):
        if b - a <= PAR_TUILE or z >= ZMAX:
            feuilles.append((z, tx, ty, a, b))
            return
        for k in range(4):
            cx, cy = 2 * tx + (k & 1), 2 * ty + (k >> 1)
            pre = int(morton(np.array([cx]), np.array([cy]))[0])
            dec = 2 * (ZMAX - (z + 1))
            lo, hi = pre << dec, (pre + 1) << dec
            i = a + int(np.searchsorted(ms[a:b], np.uint64(lo), "left"))
            j = a + int(np.searchsorted(ms[a:b], np.uint64(hi), "left"))
            if j > i:
                decouper(z + 1, cx, cy, i, j)
    if len(ms):
        decouper(0, 0, 0, 0, len(ms))
    return ordre, feuilles


# ---------------------------------------------------------------- assemblage

def ecarte(x):
    nj = x["nature"]
    if re.fullmatch(r"654[0-4]", nj) or nj == "6521":
        return "i"
    if x["employeur"] or (x["tranche"] and x["tranche"] not in ("NN", "00")):
        return ""
    if nj[:2] == "92":
        return "a"
    return ECARTES_NAF.get(x["naf"], "")


def lire_signaux(texte, garde):
    """« t:20270102,s:20270116 » vers {code: date ISO}, sans ce qui est plus vieux que « garde »."""
    res = {}
    for morceau in (texte or "").split(","):
        code, _, d = morceau.partition(":")
        iso = iso_de_compact(d) if d else ""
        if code and iso and iso >= garde:
            res[code] = max(res.get(code, ""), iso)
    return res


def signaux(x, p, precedent, sirets_avant, sirets_actuels, edition):
    """Ce que la comparaison avec l'édition précédente révèle sur un établissement, ajouté à ce qui était déjà connu."""
    garde = moins_mois(edition, DUREE_SIGNAUX_MOIS)
    s = lire_signaux(p.get("signaux", "") if p else x.get("signaux", ""), garde)
    if precedent:
        if p is None:
            autres = sirets_avant.get(x["siret"][:9])
            if autres:
                # La société était déjà là : un établissement en remplace un autre fermé (déménagement), ou s'ajoute.
                s["t" if any(a not in sirets_actuels for a in autres) else "o"] = edition
        elif "e" not in p.get("drapeaux", "") and "e" in x["drapeaux"]:
            s["s"] = edition
    return ",".join("%s:%s" % (c, compact(d)) for c, d in sorted(s.items()))


def assembler(lignes, precedent, edition, stock):
    """Signaux, domiciliation, date d'arrivée : les lignes prêtes à publier."""
    sirets_avant = {}
    for siret in precedent:
        sirets_avant.setdefault(siret[:9], []).append(siret)
    sirets_actuels = {x["siret"] for x in lignes}
    compte = {}
    for x in lignes:
        k = cle_adresse(x["adresse"], x["insee"])
        x["cle"] = k
        if k:
            compte[k] = compte.get(k, 0) + 1
    for x in lignes:
        d = ""
        if x["employeur"] or (x["tranche"] and x["tranche"] not in ("NN", "00")):
            d += "e"
        if x["siege"]:
            d += "s"
        if x.get("local") is None:
            x["local"] = local_ouvert(x, edition)
        if x["local"]:
            d += "l"
        if x["cle"] and compte[x["cle"]] >= SEUIL_DOMICILIATION:
            d += "d"
        if x["commune_seule"]:
            d += "c"
        x["drapeaux"] = d
        x["ecarte"] = ecarte(x)
        p = precedent.get(x["siret"])
        x["signaux"] = signaux(x, p, precedent, sirets_avant, sirets_actuels, edition)
        if p:
            x["apparition"] = iso_de_compact(p["apparition"]) or edition
        elif not precedent:
            # Première édition : une entreprise « arrive » à sa création (au plus tard à la date du stock).
            x["apparition"] = min(x["creation"] or stock, stock)
        else:
            x["apparition"] = edition
    return lignes


def local_ouvert(x, edition):
    """Un établissement ouvert au moins deux mois après la société, dans les deux dernières années (pas un entrepreneur individuel)."""
    if not x.get("creation_et") or not x["creation"] or x["nature"][:1] == "1":
        return False
    o, c = dt.date.fromisoformat(x["creation_et"]), dt.date.fromisoformat(x["creation"])
    return (o - c).days >= 60 and x["creation_et"] >= moins_mois(edition, 24)


def publier(lignes, sortie, meta, naf08):
    site = os.path.join(sortie, "site")
    shutil.rmtree(site, ignore_errors=True)
    os.makedirs(os.path.join(site, "t"))
    lignes = [x for x in lignes if x["lat"] is not None and x["lon"] is not None]
    lat = np.array([x["lat"] for x in lignes], dtype=float)
    lon = np.array([x["lon"] for x in lignes], dtype=float)
    ordre, feuilles = tuiles(lat, lon)
    depuis = meta["depuis"]
    index_tuiles, total = [], {"n": 0, "nv": 0}
    deps = {}
    for z, tx, ty, a, b in feuilles:
        stats = [0, 0, 0, 0, 0, 0, 0]  # n, écartées, domiciliées (non écartées), nouvelles ciblables, nouvelles en tout, ciblables avec un signal, avec un téléphone
        sl, so, texte = 0.0, 0.0, []
        for i in ordre[a:b]:
            x = lignes[i]
            nouvelle = x["apparition"] > depuis
            st = stats
            st[0] += 1
            if x["ecarte"]:
                st[1] += 1
            elif "d" in x["drapeaux"]:
                st[2] += 1
            elif nouvelle:
                st[3] += 1
            if nouvelle:
                st[4] += 1
            ciblable_signal = bool(x.get("signaux")) and not x["ecarte"] and "d" not in x["drapeaux"]
            if ciblable_signal:
                st[5] += 1
            ciblable_tel = bool(x.get("tel")) and x["origine"] != "a" and not x["ecarte"] and "d" not in x["drapeaux"]
            if ciblable_tel:
                st[6] += 1
            sl += x["lat"]
            so += x["lon"]
            texte.append("\t".join([x["siret"], x["nom"], x["enseigne"], x["naf"], compact(x["creation"]), "%.5f" % x["lat"], "%.5f" % x["lon"],
                                    x["adresse"], x["cp"], x["commune"], x["insee"], x["nature"], x["tranche"], x["drapeaux"], x["ecarte"],
                                    compact(x["apparition"]), x.get("signaux", ""),
                                    x.get("tel", ""), x.get("mail", ""), x.get("site", ""), x.get("origine", "")]))
            dp = departement(x["insee"])
            if dp:
                g = deps.setdefault(dp, {"s": [0, 0, 0, 0, 0, 0, 0], "lat": [], "lon": []})
                g["s"][0] += 1
                g["s"][1] += 1 if x["ecarte"] else 0
                g["s"][2] += 1 if (not x["ecarte"] and "d" in x["drapeaux"]) else 0
                g["s"][3] += 1 if (nouvelle and not x["ecarte"] and "d" not in x["drapeaux"]) else 0
                g["s"][4] += 1 if nouvelle else 0
                g["s"][5] += 1 if ciblable_signal else 0
                g["s"][6] += 1 if ciblable_tel else 0
                g["lat"].append(x["lat"])
                g["lon"].append(x["lon"])
        with gzip.open(os.path.join(site, "t", "%d-%d-%d.tsv.gz" % (z, tx, ty)), "wt", encoding="utf-8", compresslevel=9) as g:
            g.write("\n".join(texte) + "\n")
        n = b - a
        index_tuiles.append([z, tx, ty] + stats[:5] + [round(sl / n, 4), round(so / n, 4), stats[5], stats[6]])
        total["n"] += n
        total["nv"] += stats[4]
    index_deps = []
    for dp, g in sorted(deps.items()):
        la, lo = np.array(g["lat"]), np.array(g["lon"])
        index_deps.append([dp] + g["s"][:5] + [round(float(np.median(la)), 4), round(float(np.median(lo)), 4),
                                               round(float(np.percentile(la, 1)), 4), round(float(np.percentile(lo, 1)), 4),
                                               round(float(np.percentile(la, 99)), 4), round(float(np.percentile(lo, 99)), 4), g["s"][5], g["s"][6]])
    signales = {}
    for x in lignes:
        for code in lire_signaux(x.get("signaux", ""), "0000-00-00"):
            signales[code] = signales.get(code, 0) + 1
    origines = {}
    for x in lignes:
        if x.get("tel") and x["origine"] != "a":
            origines[x["origine"]] = origines.get(x["origine"], 0) + 1
    index = dict(meta, format=FORMAT, tels=origines, mails=sum(1 for x in lignes if x.get("mail")),
                 telsCiblables=sum(t[-1] for t in index_tuiles), total=total["n"], nouvelles=total["nv"], signaux=signales, colonnes=COLONNES,
                 champsTuiles=["z", "x", "y", "n", "ecartees", "domiciliees", "nouvellesCiblables", "nouvelles", "lat", "lon", "signaux", "tels"],
                 champsDeps=["code", "n", "ecartees", "domiciliees", "nouvellesCiblables", "nouvelles", "lat", "lon", "sud", "ouest", "nord", "est", "signaux", "tels"],
                 tuiles=index_tuiles, deps=index_deps, source=SOURCE)
    with open(os.path.join(site, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(site, "naf.json"), "w", encoding="utf-8") as f:
        json.dump(naf08, f, ensure_ascii=False, separators=(",", ":"))
    taille = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(site) for f in fs)
    dire("Publié :", total["n"], "entreprises,", total["nv"], "nouvelles,", len(index_tuiles), "tuiles,", round(taille / 1e6, 1), "Mo ; signaux :", signales)
    return index


# ---------------------------------------------------------------- programme

def principal():
    a = argparse.ArgumentParser()
    a.add_argument("--precedent", default="")
    a.add_argument("--sortie", required=True)
    a.add_argument("--mode", default="auto", choices=["auto", "complet", "quinzaine"])
    a.add_argument("--travail", default="/tmp/creations")
    a.add_argument("--ul")
    a.add_argument("--etab")
    a.add_argument("--geo")
    a.add_argument("--stock", help="date du stock pour les fichiers donnés à la main")
    a.add_argument("--aujourdhui")
    a.add_argument("--hors-reseau", action="store_true")
    a.add_argument("--coordonnees", default="", help="dossier des sources de coordonnées (coordonnees.py)")
    a.add_argument("--budget-sites", type=int, default=3600, help="secondes au plus pour lire les sites des entreprises")
    a.add_argument("--budget-geocodage", type=int, default=1500, help="secondes au plus pour géocoder les adresses")
    o = a.parse_args()
    edition = o.aujourdhui or dt.date.today().isoformat()
    periode = moins_mois(edition, 24)
    os.makedirs(o.travail, exist_ok=True)
    os.makedirs(o.sortie, exist_ok=True)
    naf08 = json.load(open(os.path.join(ICI, "naf-2008.json"), encoding="utf-8"))
    etat_prec = os.path.join(o.precedent, "etat") if o.precedent else ""
    table25 = {}
    if etat_prec and os.path.exists(os.path.join(etat_prec, "naf2025-vers-naf2008.json")):
        table25 = json.load(open(os.path.join(etat_prec, "naf2025-vers-naf2008.json"), encoding="utf-8"))
    centres = {}
    if etat_prec and os.path.exists(os.path.join(etat_prec, "communes.json")):
        centres = {k: tuple(v) for k, v in json.load(open(os.path.join(etat_prec, "communes.json"), encoding="utf-8")).items()}
    index_prec, prec = lire_edition(o.precedent) if o.precedent else (None, {})

    # Le stock du mois : donné à la main (essais), ou lu sur data.gouv.fr.
    if o.ul:
        stock = o.stock or edition
        fichiers = (o.ul, o.etab, o.geo)
    else:
        r_ul = ressource(SIRENE, lambda t, f: f == "parquet" and "StockUniteLegale" in t and "istori" not in t)
        r_et = ressource(SIRENE, lambda t, f: f == "parquet" and "StockEtablissement" in t and "istori" not in t and "Liens" not in t)
        stock = r_et["date"] or r_ul["date"]
        fichiers = None
    mode = o.mode
    if mode == "auto":
        mode = "complet" if not index_prec or stock > index_prec.get("stock", "") or index_prec.get("format") != FORMAT else "quinzaine"
    dire("Édition du", edition, "; créations depuis le", periode, "; stock du", stock, "; passage", mode)
    if index_prec and mode == "complet" and index_prec.get("stock") == stock and index_prec.get("depuis"):
        # Une nouvelle construction du même stock (après un changement de la chaîne) : les nouvelles restent les mêmes.
        # Une date de départ égale à sa propre édition ne désigne aucune nouvelle : on repart du mois précédant le stock.
        depuis = index_prec["depuis"] if index_prec["depuis"] < index_prec["edition"] else moins_mois(stock, 1)
    else:
        depuis = index_prec["edition"] if index_prec else moins_mois(stock, 1)

    if mode == "complet":
        if fichiers is None:
            r_geo = ressource(GEOLOC, lambda t, f: f == "parquet")
            dire("Fichiers :", r_ul["titre"], "|", r_et["titre"], "|", r_geo["titre"])
            fichiers = (telecharger(r_ul["url"], os.path.join(o.travail, "ul.parquet")),
                        telecharger(r_et["url"], os.path.join(o.travail, "etab.parquet")),
                        telecharger(r_geo["url"], os.path.join(o.travail, "geo.parquet")))
        con = duckdb.connect(os.path.join(o.travail, "travail.duckdb"))
        con.execute("SET preserve_insertion_order = false")
        rows, t25, c2, pos = lire_stock(con, fichiers[0], fichiers[1], fichiers[2], periode)
        con.close()
        for k, v in t25.items():
            table25[k] = v[0]
        centres.update(c2)
        lignes = [depuis_stock(r, naf08, table25) for r in rows]
        del rows
        # Les établissements à l'étranger (souvent des vendeurs en ligne enregistrés pour la TVA) ne sont pas sur la carte.
        etranger = sum(1 for x in lignes if x["pays"])
        lignes = [x for x in lignes if not x["pays"]]
        dire("Établissements à l'étranger, écartés :", etranger)
        for x in lignes:
            p = pos.get(x["siret"])
            if p:
                x["lat"], x["lon"] = p
        del pos
        meta_stock = stock
        # Le stock est l'image du répertoire la veille de sa date : la quinzaine suivante repart de là.
        jusqua = (dt.date.fromisoformat(stock) - dt.timedelta(days=1)).isoformat() + "T00:00:00"
    else:
        if not index_prec:
            raise RuntimeError("Une quinzaine part d'une édition précédente : il n'y en a pas.")
        cle = os.environ.get("INSEE_CLE", "").strip()
        if not cle:
            dire("Pas de clé INSEE_CLE : rien de neuf avant le prochain stock mensuel.")
            open(os.path.join(o.sortie, ".rien"), "w").close()
            return
        lignes = {s: depuis_tuile(e) for s, e in prec.items()}
        horodatage = index_prec.get("jusqua") or (index_prec["edition"] + "T00:00:00")
        maintenant = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
        for x in api_sirene(cle, periode, horodatage, naf08, table25):
            if not x.pop("actif") or (x["creation"] or "0") < periode or x["pays"]:
                lignes.pop(x["siret"], None)
                continue
            ancien = lignes.get(x["siret"])
            if ancien and ancien["lat"] is not None and cle_adresse(ancien["adresse"], ancien["insee"]) == cle_adresse(x["adresse"], x["insee"]):
                x["lat"], x["lon"], x["commune_seule"] = ancien["lat"], ancien["lon"], ancien["commune_seule"]
            x["local"] = None
            lignes[x["siret"]] = x
        lignes = [x for x in lignes.values() if (x["creation"] or "0") >= periode]
        meta_stock = index_prec.get("stock", stock)
        stock = meta_stock
        jusqua = maintenant

    # Positions : Lambert du répertoire, position déjà connue à la même adresse, géocodage, puis centre de la commune.
    manquantes = [x for x in lignes if x["lat"] is None and x.get("lx") is not None and x.get("ly") is not None]
    if manquantes:
        for x, p in zip(manquantes, projeter([(x["lx"], x["ly"], "2154" if not x["insee"].startswith("97") else epsg_outre_mer(x["insee"])) for x in manquantes])):
            if p:
                x["lat"], x["lon"] = p
    for x in lignes:
        if x["lat"] is None:
            p = prec.get(x["siret"])
            if p and "c" not in p["drapeaux"] and cle_adresse(p["adresse"], p["insee"]) == cle_adresse(x["adresse"], x["insee"]):
                x["lat"], x["lon"] = float(p["lat"]), float(p["lon"])
    sans = [x for x in lignes if x["lat"] is None]
    dire("Sans position après l'Insee et l'édition précédente :", len(sans))
    # Centre d'une commune que la géolocalisation ne donne pas : le milieu de ses jeunes entreprises déjà placées.
    placees = {}
    for x in lignes:
        if x["lat"] is not None and not x["commune_seule"] and x["insee"] and x["insee"] not in centres:
            placees.setdefault(x["insee"], []).append((x["lat"], x["lon"]))
    for c, l in placees.items():
        centres[c] = (round(float(np.median([p[0] for p in l])), 5), round(float(np.median([p[1] for p in l])), 5))
    if sans and not o.hors_reseau:
        try:
            geocoder(sans, o.budget_geocodage)
        except Exception as e:  # noqa: BLE001
            dire("Géocodage interrompu :", e)
    for x in lignes:
        if x["lat"] is None:
            c = centres.get(x["insee"])
            if c:
                x["lat"], x["lon"], x["commune_seule"] = c[0], c[1], True
    perdues = sum(1 for x in lignes if x["lat"] is None)
    dire("Placées au centre de leur commune :", sum(1 for x in lignes if x["commune_seule"]), "; sans position du tout :", perdues)
    if perdues:
        sp = [x for x in lignes if x["lat"] is None]
        dire("  dont sans code commune :", sum(1 for x in sp if not x["insee"]), "; à l'étranger :", sum(1 for x in sp if x.get("pays")),
             "; sans adresse :", sum(1 for x in sp if not x["adresse"]),
             "; entrepreneurs individuels :", sum(1 for x in sp if x["nature"][:1] == "1"), "; sièges :", sum(1 for x in sp if x["siege"]))
        for x in sp[:6]:
            dire("  exemple", x["siret"], "|", x["nature"], "|", x["adresse"], "|", x["cp"], x["commune"], "|", x["insee"] or "sans code commune")

    assembler(lignes, prec, edition, stock)
    sites = coordonnees.completer(lignes, o.coordonnees, prec, etat_prec, edition, 0 if o.hors_reseau else o.budget_sites)
    meta = {"edition": edition, "stock": meta_stock, "depuis": depuis, "periode": periode, "jusqua": jusqua,
            "passage": mode, "sansPosition": perdues}
    publier(lignes, o.sortie, meta, naf08)
    etat = os.path.join(o.sortie, "etat")
    os.makedirs(etat, exist_ok=True)
    with open(os.path.join(etat, "naf2025-vers-naf2008.json"), "w", encoding="utf-8") as f:
        json.dump(table25, f, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    with gzip.open(os.path.join(etat, "sites.json.gz"), "wt", encoding="utf-8") as f:
        json.dump(sites, f, separators=(",", ":"))
    with open(os.path.join(etat, "communes.json"), "w", encoding="utf-8") as f:
        json.dump(centres, f, separators=(",", ":"), sort_keys=True)


def epsg_outre_mer(insee):
    return {"971": "5490", "972": "5490", "973": "2972", "974": "2975", "976": "4471"}.get(insee[:3], "2154")


if __name__ == "__main__":
    try:
        principal()
    except Exception as e:  # noqa: BLE001
        dire("ÉCHEC :", e)
        raise
