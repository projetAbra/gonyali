"""Le rapprochement des coordonnées et des créations : ce qui doit se trouver, et surtout ce qui ne doit pas.

Lancer : python3 tests/coordonnees.py   (pyarrow installé)
"""
import gzip
import os
import shutil
import sys

import pyarrow as pa
import pyarrow.parquet as pq

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "outils", "creations"))
import coordonnees as c  # noqa: E402

D = "/tmp/coordonnees-essai"
LAT, LON = 49.18, -0.37


def ent(siren, nom, enseigne="", nature="5710", naf="62.01Z", adresse="", cp="14000", lat=LAT, lon=LON, nic="00010", **k):
    return dict(dict(siret=siren + nic, nom=nom, enseigne=enseigne, nature=nature, naf=naf, adresse=adresse, cp=cp, lat=lat, lon=lon,
                     commune_seule=False, ecarte=""), **k)


def lieu(src, **k):
    x = c.ligne(src, **dict(dict(lat=LAT, lon=LON), **k))
    assert x, k
    return x


def principal():
    for t, v in [("+33 (0)2 31 45 67 89", "0231456789"), ("0033231456789", "0231456789"), ("02.31.45.67.89 / 06 12 34 56 70", "0231456789"),
                 ("02/31/45/67/89", "0231456789"), ("+33612345670", "0612345670"), ("0892 12 34 56", ""), ("02 31 45", ""), ("+44 20 7946 0958", ""), ("+262262123456", "0262123456")]:
        assert c.tel(t) == v, (t, c.tel(t), v)
    assert c.site("https://www.Exemple-Test.fr/contact?x=1") == "exemple-test.fr" and c.site("https://facebook.com/machin") == "" and c.site("www.facebook.com/a") == ""
    assert c.mail("mailto:Contact@Truc.fr?subject=a") == "contact@truc.fr" and c.mail("logo@2x.png") == ""
    assert c.cle_rue("12 av. du Gal Leclerc", "14000") == c.cle_rue("12 Avenue du Général Leclerc 14000 Caen", "14000") != ""
    assert c.slugs("SARL LE PETIT ZINC") == ["lepetitzinc", "le-petit-zinc", "petitzinc", "petit-zinc"], c.slugs("SARL LE PETIT ZINC")

    page = """<a href="tel:+33231000001">Appeler</a> <script>var a="0299999999"</script> Tél. : 02 31 00 00 01, fax : 02 31 00 00 02"""
    assert c.numeros_page(page, False) == ["0231000001"] * 2, c.numeros_page(page, False)
    legal = "Éditeur : Essai, SIREN 812 000 101, tél. 02 31 00 00 01. Hébergeur : OVH, tél. 09 72 10 10 07"
    assert c.numeros_page(legal, True) == ["0231000001"] and c.siren_present(legal, "812000101") and not c.siren_present(legal, "812000102")
    assert c.siren_present("RCS Caen 812&nbsp;000&nbsp;101", "812000101")

    e = [
        ent("100000001", "MENUISERIE DUPONTEL"),                                   # 0 par SIRET
        ent("100000002", "ZEPHYRINE", nic="00028"),                               # 1 par SIREN, autre établissement
        ent("100000003", "LE PETIT ZINC DORE"),                                   # 2 nom exact à 1 km
        ent("100000004", "LE COMPTOIR DU JARDIN"),                                # 3 que des mots de métier : trop loin, rien
        ent("100000005", "JEANNE DUBOSCQ", nature="1000"),                        # 4 entrepreneur individuel, prénom et nom
        ent("100000006", "PAUL MARTIN", nature="1000"),                           # 5 seul le nom de famille : rien
        ent("100000007", "SOCIETE K2B", naf="56.10A", adresse="16 rue de la Résistance"),   # 6 même adresse, même métier
        ent("100000008", "SOCIETE Z9", naf="62.01Z", adresse="18 rue de la Résistance"),    # 7 même adresse, autre métier : rien
        ent("100000009", "BRIKOLUX HORIZON", lat=49.05),                          # 8 nom rare, 14 km
        ent("100000010", "GEMELLO TRATTO"), ent("100000011", "GEMELLO TRATTO", lat=LAT + .008),   # 9 et 10 homonymes : le plus proche
        ent("100000012", "PLATEFORMUS"),                                          # 11 numéro de plateforme : écarté
        ent("100000013", "DIAGNOVA", commune_seule=True, cp="76000", lat=49.44, lon=1.09),  # 12 par le code postal
        ent("100000014", "PETIT ZINC AUTREMENT", lat=LAT + .01),                  # 13 un nom voisin à 1 km : rien
    ]
    lieux = [
        lieu("r", siret="10000000100010", tel="02 31 00 00 01", mail="a@dupontel.fr"), lieu("o", siret="10000000200010", tel="0231000002", nom="Zéphyrine"),
        lieu("v", nom="Le Petit Zinc Doré", tel="+33231000003", lat=LAT + .009, site="petitzincdore.fr"), lieu("v", nom="Comptoir du Jardin", tel="+33231000004", lat=LAT + .009),
        lieu("v", nom="Jeanne Duboscq Ostéopathe", tel="+33631000005"), lieu("v", nom="Boulangerie Martin", tel="+33231000006"),
        lieu("v", nom="Chez Marcelline", tel="+33231000007", adresse="16 Rue de la Résistance", cp="14000", metier="restaurant"),
        lieu("v", nom="La Marmite", tel="+33231000008", adresse="18 Rue de la Résistance", cp="14000", metier="restaurant"),
        lieu("v", nom="Brikolux Horizon", tel="+33231000009"), lieu("v", nom="Gemello Tratto", tel="+33231000010"),
        lieu("v", nom="Plateformus", tel="+33931999912"), lieu("d", nom="Diagnova", tel="0235000013", cp="76000", lat=None, lon=None),
    ] + [lieu("v", nom="Enseigne%d Truc%d" % (i, i), tel="+33931999912", lat=43 + i) for i in range(8)]
    shutil.rmtree(D, ignore_errors=True)
    os.makedirs(D)
    schema = pa.schema([(k, pa.float64() if k in ("lat", "lon") else pa.string()) for k in c.CHAMPS])
    pq.write_table(pa.Table.from_pylist(lieux, schema=schema), os.path.join(D, "lieux-essai.parquet"))
    r = c.rapprocher(e, D)
    vu = {i: (x["tel"], x["origine"]) for i, x in r.items() if x["tel"]}
    attendu = {0: ("0231000001", "r"), 1: ("0231000002", "s"), 2: ("0231000003", "v"), 4: ("0631000005", "v"), 6: ("0231000007", "a"),
               8: ("0231000009", "v"), 9: ("0231000010", "v"), 12: ("0235000013", "d")}
    assert vu == attendu, "\n".join("%s %s %s" % (i, vu.get(i), attendu.get(i)) for i in range(14) if vu.get(i) != attendu.get(i))

    # Les sites à lire : le domaine déjà connu, sinon un .fr au nom de l'entreprise.
    with gzip.open(os.path.join(D, "domaines-fr.txt.gz"), "wt") as g:
        g.write("comptoirdujardin.fr\nautre.fr\nmenuiseriedupontel-caen.fr\n")
    r[2]["tel"] = r[0]["tel"] = r[0]["site"] = ""
    tout = dict(c.candidats_sites(e, r, D))
    l = [(s, tout[s]) for s in ("100000003", "100000004")]
    assert l == [("100000003", [("petitzincdore.fr", True)]), ("100000004", [("comptoirdujardin.fr", False)])], l[:4]
    assert [y[0] for y in tout["100000001"]] == ["menuiseriedupontel-caen.fr"], tout["100000001"]

    # Sans sources, l'édition précédente garde ses numéros ; avec un site lu, le SIREN écrit l'emporte sur le nom.
    c.completer(e, "", {"10000000100010": {"tel": "0231000001", "origine": "r"}}, "", "2027-01-02")
    assert e[0]["tel"] == "0231000001" and e[1]["tel"] == ""
    etat = os.path.join(D, "etat")
    os.makedirs(etat)
    with gzip.open(os.path.join(etat, "sites.json.gz"), "wt") as g:
        g.write('{"100000004": {"d": "comptoirdujardin.fr", "t": "0231000044", "m": "", "s": 1, "v": "2027-01-01"}, "999999999": {"v": "2027-01-01"}}')
    m = c.completer(e, D, {}, etat, "2027-01-02", 0)
    assert (e[3]["tel"], e[3]["origine"], e[3]["site"]) == ("0231000044", "w", "comptoirdujardin.fr") and "999999999" not in m
    print("Coordonnées : rapprochement OK (%d numéros sur %d entreprises, aucun de trop)." % (len(vu), len(e)))


if __name__ == "__main__":
    principal()
