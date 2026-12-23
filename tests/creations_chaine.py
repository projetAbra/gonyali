"""La chaîne des créations récentes sur des fichiers fictifs au schéma de l'Insee : deux éditions successives.

Lancer : python3 tests/creations_chaine.py [dossier]   (DuckDB, pyproj et numpy installés)
Le dossier de sortie garde la seconde édition, reprise par l'essai de la carte (tests/creations_carte.py).
"""
import datetime as dt
import gzip
import json
import os
import random
import shutil
import subprocess
import sys

import duckdb
from pyproj import Transformer

ICI = os.path.dirname(os.path.abspath(__file__))
CHAINE = os.path.join(ICI, "..", "outils", "creations", "construire.py")
RACINE = sys.argv[1] if len(sys.argv) > 1 else "/tmp/creations-essai"
VERS_L93 = Transformer.from_crs("EPSG:4326", "EPSG:2154", always_xy=True)


def ul(siren, creation, nature="5710", denom="SOCIETE ESSAI", etat="A", diffusion="O", naf="56.10A", naf25="56.11Y", tranche="NN",
       employeur="N", nom=None, prenom=None, enseigne_ul=None):
    return dict(siren=siren, statutDiffusionUniteLegale=diffusion, unitePurgeeUniteLegale=None, dateCreationUniteLegale=creation,
                categorieJuridiqueUniteLegale=nature, denominationUniteLegale=denom, nomUniteLegale=nom, nomUsageUniteLegale=None,
                prenomUsuelUniteLegale=prenom, prenom1UniteLegale=prenom, denominationUsuelle1UniteLegale=enseigne_ul,
                activitePrincipaleUniteLegale=naf, activitePrincipaleNAF25UniteLegale=naf25, trancheEffectifsUniteLegale=tranche,
                caractereEmployeurUniteLegale=employeur, etatAdministratifUniteLegale=etat)


def et(siren, nic, creation, voie="DE LA PAIX", num="12", type_voie="RUE", cp="14000", commune="CAEN", insee="14118", etat="A",
       diffusion="O", siege=True, enseigne=None, naf="56.10A", naf25="56.11Y", tranche="NN", employeur="N"):
    return dict(siren=siren, nic=nic, siret=siren + nic, statutDiffusionEtablissement=diffusion, dateCreationEtablissement=creation,
                trancheEffectifsEtablissement=tranche, etablissementSiege=siege, numeroVoieEtablissement=num, indiceRepetitionEtablissement=None,
                typeVoieEtablissement=type_voie, libelleVoieEtablissement=voie, codePostalEtablissement=cp, libelleCommuneEtablissement=commune,
                codeCommuneEtablissement=insee, etatAdministratifEtablissement=etat, enseigne1Etablissement=enseigne,
                denominationUsuelleEtablissement=None, activitePrincipaleEtablissement=naf, nomenclatureActivitePrincipaleEtablissement="NAFRev2",
                activitePrincipaleNAF25Etablissement=naf25, caractereEmployeurEtablissement=employeur)


def ecrire(lignes, chemin, types):
    con = duckdb.connect()
    cols = list(types)
    con.execute("CREATE TABLE t (%s)" % ", ".join('"%s" %s' % (c, types[c]) for c in cols))
    con.executemany("INSERT INTO t VALUES (%s)" % ", ".join("?" * len(cols)), [[l.get(c) for c in cols] for l in lignes])
    con.execute("COPY t TO '%s' (FORMAT PARQUET)" % chemin)
    con.close()


TYPES_UL = {k: ("DATE" if k.startswith("date") else "VARCHAR") for k in ul("0", dt.date.today())}
TYPES_ET = {k: ("DATE" if k.startswith("date") else "BOOLEAN" if k == "etablissementSiege" else "VARCHAR") for k in et("0", "0", dt.date.today())}


def jeu(edition):
    """Les fichiers d'un mois : au moins 7 000 entreprises autour de Caen (pour découper les tuiles) et des cas particuliers."""
    r = random.Random(7)
    d = dt.date.fromisoformat(edition)
    uls, ets, geo = [], [], []

    def placer(siret, lat, lon, insee="14118"):
        x, y = VERS_L93.transform(lon, lat)
        geo.append(dict(siret=siret, x=str(round(x, 1)), y=str(round(y, 1)), qualite_xy="11", epsg="2154", plg_code_commune=insee))
    for i in range(7200):
        siren = "9%08d" % i
        creation = d - dt.timedelta(days=r.randint(5, 700))
        uls.append(ul(siren, creation, denom="SOCIETE ESSAI %04d" % i))
        ets.append(et(siren, "00011", creation, num=str(1 + i % 300), voie="DES ESSAIS %d" % (i // 300)))
        placer(siren + "00011", 49.18 + r.uniform(-.03, .03), -0.37 + r.uniform(-.04, .04))
    cas = [
        # (siren, ul, établissements, positions)
        ("800000001", ul("800000001", d - dt.timedelta(days=900)), [et("800000001", "00010", d - dt.timedelta(days=900))], True),   # trop ancienne
        ("800000002", ul("800000002", d - dt.timedelta(days=30), etat="C"), [et("800000002", "00010", d - dt.timedelta(days=30))], True),  # cessée
        ("800000003", ul("800000003", d - dt.timedelta(days=30), diffusion="P"), [et("800000003", "00010", d - dt.timedelta(days=30))], True),  # opposée
        ("800000004", ul("800000004", d - dt.timedelta(days=30), nature="1000", denom=None, nom="DUPONT", prenom="JEANNE"),
         [et("800000004", "00010", d - dt.timedelta(days=30), enseigne="CHEZ JEANNE")], True),  # entrepreneur individuel
        ("800000005", ul("800000005", d - dt.timedelta(days=60), nature="6540", denom="SCI DES TILLEULS", naf="68.20B"),
         [et("800000005", "00010", d - dt.timedelta(days=60), naf="68.20B")], True),  # SCI
        ("800000006", ul("800000006", d - dt.timedelta(days=60), denom="HOLDING SANS SALARIE", naf="70.10Z"),
         [et("800000006", "00010", d - dt.timedelta(days=60), naf="70.10Z")], True),  # holding sans salarié : écartée
        ("800000007", ul("800000007", d - dt.timedelta(days=60), denom="HOLDING QUI EMPLOIE", naf="70.10Z", tranche="01", employeur="O"),
         [et("800000007", "00010", d - dt.timedelta(days=60), naf="70.10Z", tranche="01", employeur="O")], True),  # holding qui emploie : gardée
        ("800000008", ul("800000008", d - dt.timedelta(days=200), denom="DEUX SITES"),
         [et("800000008", "00010", d - dt.timedelta(days=200)), et("800000008", "00028", d - dt.timedelta(days=100), siege=False, voie="DU PORT"),
          et("800000008", "00036", d - dt.timedelta(days=50), siege=False, etat="F")], True),  # un local ouvert après, un fermé
        ("800000009", ul("800000009", d - dt.timedelta(days=20), denom="SANS POSITION"), [et("800000009", "00010", d - dt.timedelta(days=20), voie="INCONNUE")], False),
        ("800000010", ul("800000010", d - dt.timedelta(days=20), denom="NAF NOUVELLE", naf="99.99Y", naf25="99.99Y"),
         [et("800000010", "00010", d - dt.timedelta(days=20), naf="56.11Y", naf25="56.11Y")], True),  # code NAF 2025 seul
        ("800000011", ul("800000011", d - dt.timedelta(days=150), denom="VA DEMENAGER"), [et("800000011", "00010", d - dt.timedelta(days=150), voie="DE L ANCIEN")], True),
        ("800000012", ul("800000012", d - dt.timedelta(days=150), denom="VA S AGRANDIR"), [et("800000012", "00010", d - dt.timedelta(days=150), voie="DU PREMIER")], True),
    ]
    for i in range(12):  # douze sociétés à la même adresse : une adresse de domiciliation
        s = "70000%04d" % i
        cas.append((s, ul(s, d - dt.timedelta(days=100), denom="DOMICILIEE %d" % i), [et(s, "00010", d - dt.timedelta(days=100), num="5", voie="DU COMMERCE")], True))
    for siren, u, es, place in cas:
        uls.append(u)
        for e in es:
            ets.append(e)
            if place:
                placer(e["siret"], 49.19, -0.36)
    return uls, ets, geo


def ecrire_lieux(dossier, lieux):
    import pyarrow as pa
    import pyarrow.parquet as pq
    sys.path.insert(0, os.path.dirname(CHAINE))
    import coordonnees as co
    os.makedirs(dossier, exist_ok=True)
    schema = pa.schema([(c, pa.float64() if c in ("lat", "lon") else pa.string()) for c in co.CHAMPS])
    pq.write_table(pa.Table.from_pylist([co.ligne(**l) for l in lieux], schema=schema), os.path.join(dossier, "lieux-essai.parquet"))


def construire(fichiers, edition, stock, precedent, sortie, mode="auto", env=None, coordonnees=None):
    cmd = [sys.executable, CHAINE, "--sortie", sortie, "--mode", mode, "--ul", fichiers[0], "--etab", fichiers[1], "--geo", fichiers[2],
           "--stock", stock, "--aujourdhui", edition, "--hors-reseau", "--travail", os.path.join(RACINE, "travail-" + edition)]
    if coordonnees:
        cmd += ["--coordonnees", coordonnees]
    if precedent:
        cmd += ["--precedent", precedent]
    r = subprocess.run(cmd, capture_output=True, text=True, env=env)
    if r.returncode:
        print(r.stdout, r.stderr)
        raise SystemExit("La chaîne a échoué")
    return r.stdout


def lire(site):
    index = json.load(open(os.path.join(site, "index.json"), encoding="utf-8"))
    lignes = {}
    for t in index["tuiles"]:
        with gzip.open(os.path.join(site, "t", "%d-%d-%d.tsv.gz" % tuple(t[:3])), "rt", encoding="utf-8") as g:
            n = 0
            for l in g:
                v = l.rstrip("\n").split("\t")
                assert len(v) == len(index["colonnes"]), v
                lignes[v[0]] = dict(zip(index["colonnes"], v))
                n += 1
            assert n == t[3], (t, n)
    return index, lignes


def principal():
    shutil.rmtree(RACINE, ignore_errors=True)
    os.makedirs(RACINE)

    # Édition 1 : la première, sans précédente.
    e1, s1 = "2026-12-02", "2026-12-01"
    uls, ets, geo = jeu(e1)
    f1 = [os.path.join(RACINE, n) for n in ("ul1.parquet", "et1.parquet", "geo1.parquet")]
    ecrire(uls, f1[0], TYPES_UL)
    ecrire(ets, f1[1], TYPES_ET)
    ecrire(geo, f1[2], {"siret": "VARCHAR", "x": "VARCHAR", "y": "VARCHAR", "qualite_xy": "VARCHAR", "epsg": "VARCHAR", "plg_code_commune": "VARCHAR"})
    sortie1 = os.path.join(RACINE, "edition1")
    journal = construire(f1, e1, s1, "", sortie1)
    index, l1 = lire(os.path.join(sortie1, "site"))
    assert index["edition"] == e1 and index["stock"] == s1 and index["depuis"] == "2026-11-01", index
    assert index["jusqua"] == "2026-11-30T00:00:00", index["jusqua"]
    assert len(index["tuiles"]) >= 3 and max(t[3] for t in index["tuiles"]) <= 3000, [t[:4] for t in index["tuiles"]]
    assert sum(t[3] for t in index["tuiles"]) == index["total"] == len(l1)
    for absent in ["80000000100010", "80000000200010", "80000000300010", "80000000800036"]:
        assert absent not in l1, absent
    ei = l1["80000000400010"]
    assert ei["nom"] == "JEANNE DUPONT" and ei["enseigne"] == "CHEZ JEANNE" and ei["adresse"] == "12 rue de la Paix" and ei["commune"] == "Caen", ei
    assert l1["80000000500010"]["ecarte"] == "i" and l1["80000000600010"]["ecarte"] == "h" and l1["80000000700010"]["ecarte"] == "", "écartées"
    assert "e" in l1["80000000700010"]["drapeaux"]
    assert "l" in l1["80000000800028"]["drapeaux"] and "s" not in l1["80000000800028"]["drapeaux"] and "s" in l1["80000000800010"]["drapeaux"]
    assert all("d" in l1["70000%04d00010" % i]["drapeaux"] for i in range(12)), "domiciliation"
    assert "d" not in l1["90000000000011"]["drapeaux"]
    sp = l1["80000000900010"]
    assert "c" in sp["drapeaux"] and abs(float(sp["lat"]) - 49.18) < .05, sp   # au centre de Caen, calculé sur les entreprises placées
    assert l1["80000001000010"]["naf"] == "56.10A", l1["80000001000010"]   # NAF 2025 seule : ramenée à la NAF 2008
    assert abs(float(ei["lat"]) - 49.19) < 1e-3 and abs(float(ei["lon"]) + .36) < 1e-3, ei   # Lambert 93 vers latitude, longitude
    # Première édition : « nouvelle » veut dire créée depuis un mois.
    nouvelles1 = [s for s, x in l1.items() if x["apparition"] > "20261101"]
    assert index["nouvelles"] == len(nouvelles1) > 0
    deps = {d[0]: d for d in index["deps"]}
    assert set(deps) == {"14"} and deps["14"][1] == len(l1), index["deps"]
    assert os.path.exists(os.path.join(sortie1, "site", "naf.json")) and os.path.exists(os.path.join(sortie1, "etat", "communes.json"))
    t25 = json.load(open(os.path.join(sortie1, "etat", "naf2025-vers-naf2008.json"), encoding="utf-8"))
    assert t25.get("56.11Y") == "56.10A", t25

    # Le même stock reconstruit (la chaîne a changé) : les mêmes nouvelles, la même date de départ.
    sortie_r = os.path.join(RACINE, "reconstruction")
    construire(f1, "2026-12-05", s1, sortie1, sortie_r, mode="complet")
    index_r, l_r = lire(os.path.join(sortie_r, "site"))
    assert index_r["depuis"] == index["depuis"] and index_r["nouvelles"] == index["nouvelles"] and len(l_r) == len(l1), (index_r["depuis"], index_r["nouvelles"])

    # Édition 2, le 16 : pas de nouveau stock et pas de clé, rien à faire.
    sortie_q = os.path.join(RACINE, "quinzaine")
    env = dict(os.environ, INSEE_CLE="")
    construire(f1, "2026-12-16", s1, sortie1, sortie_q, env=env)
    assert os.path.exists(os.path.join(sortie_q, ".rien")) and not os.path.exists(os.path.join(sortie_q, "site"))

    # Édition 3, le 2 janvier : un nouveau stock. Des créations, une fermeture, un déménagement.
    e3, s3 = "2027-01-02", "2027-01-01"
    uls, ets, geo = jeu(e1)   # le même fond, puis les changements du mois
    d3 = dt.date.fromisoformat(e3)
    nouveaux = []
    for i in range(40):
        s = "60000%04d" % i
        uls.append(ul(s, d3 - dt.timedelta(days=1 + i % 20), denom="NOUVELLE %d" % i))
        ets.append(et(s, "00010", d3 - dt.timedelta(days=1 + i % 20)))
        geo.append(dict(siret=s + "00010", x=None, y=None, qualite_xy=None, epsg=None, plg_code_commune=None))   # pas encore géolocalisée
        nouveaux.append(s + "00010")
    ets = [dict(e, etatAdministratifEtablissement="F") if e["siret"] in ("90000000100011", "80000001100010") else e for e in ets]
    # Les signaux : un déménagement (nouvel établissement, l'ancien fermé), un second établissement, des premiers salariés.
    for siren, voie in (("800000011", "DU NOUVEAU"), ("800000012", "DU SECOND")):
        ets.append(et(siren, "00028", d3 - dt.timedelta(days=10), voie=voie, siege=siren == "800000011"))
        geo.append(dict(siret=siren + "00028", x=None, y=None, qualite_xy=None, epsg=None, plg_code_commune=None))
    ets = [dict(e, trancheEffectifsEtablissement="01", caractereEmployeurEtablissement="O") if e["siret"] == "90000000300011" else e for e in ets]
    uls = [dict(u, trancheEffectifsUniteLegale="01", caractereEmployeurUniteLegale="O") if u["siren"] == "900000003" else u for u in uls]
    ets = [dict(e, libelleVoieEtablissement="DU DEPART") if e["siret"] == "90000000200011" else e for e in ets]
    f3 = [os.path.join(RACINE, n) for n in ("ul3.parquet", "et3.parquet", "geo3.parquet")]
    ecrire(uls, f3[0], TYPES_UL)
    ecrire(ets, f3[1], TYPES_ET)
    ecrire(geo, f3[2], {"siret": "VARCHAR", "x": "VARCHAR", "y": "VARCHAR", "qualite_xy": "VARCHAR", "epsg": "VARCHAR", "plg_code_commune": "VARCHAR"})
    sortie3 = os.path.join(RACINE, "edition3")
    # Une source de coordonnées : un numéro par SIRET, un autre pour un commerce voisin du même nom.
    lieux = os.path.join(RACINE, "lieux")
    ecrire_lieux(lieux, [dict(src="r", siret="90000000000011", tel="02 31 00 00 01", mail="contact@essai.fr", site="www.essai.fr"),
                         dict(src="v", nom="Chez Jeanne", tel="+33 2 31 00 00 02", lat=49.1901, lon=-.3601)])
    construire(f3, e3, s3, sortie1, sortie3, coordonnees=lieux)
    index3, l3 = lire(os.path.join(sortie3, "site"))
    assert index3["depuis"] == e1 and index3["stock"] == s3 and index3["passage"] == "complet", index3
    assert "90000000100011" not in l3, "la fermeture doit disparaître"
    for s in nouveaux:
        assert l3[s]["apparition"] == "20270102" and "c" in l3[s]["drapeaux"], l3[s]   # nouvelles, au centre de la commune hors réseau
    gardee = l3["90000000000011"]
    assert gardee["apparition"] == l1["90000000000011"]["apparition"], "une entreprise déjà là garde sa date d'arrivée"
    assert index3["nouvelles"] == 42, index3["nouvelles"]   # les 40 créations, et les deux établissements ouverts par des sociétés déjà là
    r = l3["90000000000011"]
    assert (r["tel"], r["mail"], r["site"], r["origine"]) == ("0231000001", "contact@essai.fr", "essai.fr", "r"), r
    assert (l3["80000000400010"]["tel"], l3["80000000400010"]["origine"]) == ("0231000002", "v"), l3["80000000400010"]
    assert index3["tels"] == {"r": 1, "v": 1} and index3["telsCiblables"] == 1 and sum(1 for x in l3.values() if x["tel"]) == 2, (index3["tels"], index3["telsCiblables"])   # Chez Jeanne est à une adresse de domiciliation
    # Les signaux du mois, datés de l'édition qui les a vus ; rien ailleurs.
    assert l3["80000001100028"]["signaux"] == "t:20270102", l3["80000001100028"]
    assert "80000001100010" not in l3
    assert l3["80000001200028"]["signaux"] == "o:20270102" and l3["80000001200010"]["signaux"] == "", (l3["80000001200028"], l3["80000001200010"])
    assert l3["90000000300011"]["signaux"] == "s:20270102" and "e" in l3["90000000300011"]["drapeaux"], l3["90000000300011"]
    autres = [s for s, x in l3.items() if x["signaux"] and s not in ("80000001100028", "80000001200028", "90000000300011")]
    assert not autres, autres[:5]
    assert index3["signaux"] == {"o": 1, "s": 1, "t": 1}, index3["signaux"]
    k = index3["champsTuiles"].index("signaux")
    assert sum(t[k] for t in index3["tuiles"]) == 3, [t[k] for t in index3["tuiles"]]
    assert all(x["signaux"] == "" for x in l1.values()) and all(x["signaux"] == "" for x in l_r.values()), "pas de signal sans changement"
    assert l3["90000000200011"]["adresse"].endswith("du Depart"), l3["90000000200011"]
    # Les créations d'il y a plus de deux ans au 2 janvier 2027 sont sorties.
    assert all(x["creation"] >= "20250102" for x in l3.values())
    print(journal.strip().splitlines()[-1])
    print("Créations récentes : chaîne OK (%d entreprises, %d tuiles, %d nouvelles à la seconde édition)." % (
        index3["total"], len(index3["tuiles"]), index3["nouvelles"]))


if __name__ == "__main__":
    principal()
