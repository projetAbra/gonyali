#!/usr/bin/env python3
"""Le coffre des créations récentes : un dossier privé du serveur, lu par les seuls membres connectés.

  prendre <dossier>   remet l'édition en cours dans <dossier>/site et <dossier>/etat (rien si le coffre est vide)
  deposer <dossier>   envoie <dossier>/site et <dossier>/etat ; l'index part en dernier, la nouvelle édition s'ouvre d'un coup
  vide                sort avec 0 si le coffre n'a pas d'édition, 1 sinon

Dans GitHub Actions seulement : la tâche s'identifie par le jeton OIDC de GitHub, sans aucun secret (serveur/fonctions/coffre).
"""
import concurrent.futures
import json
import os
import sys
import time

import requests

FONCTION = "https://qgpqykgwaonlstkegmly.supabase.co/functions/v1/coffre"
S = requests.Session()
S.mount("https://", requests.adapters.HTTPAdapter(pool_connections=16, pool_maxsize=16))
jeton = {"v": "", "le": 0}


def identite():
    if time.time() - jeton["le"] > 200:   # ces jetons ne vivent que quelques minutes
        r = S.get(os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=gonyali-coffre", timeout=30,
                  headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
        r.raise_for_status()
        jeton.update(v=r.json()["value"], le=time.time())
    return jeton["v"]


def essayer(fn):
    for k in range(5):
        try:
            return fn()
        except Exception:  # noqa: BLE001
            if k == 4:
                raise
            time.sleep(3 * (k + 1))


def appeler(**corps):
    def fn():
        r = S.post(FONCTION, json=corps, headers={"X-Jeton-GitHub": identite()}, timeout=120)
        if r.status_code >= 400:
            raise RuntimeError("coffre : HTTP %d %s" % (r.status_code, r.text[:200]))
        return r.json()
    return essayer(fn)


def lire(chemins, ecrire):
    """Lit des fichiers du coffre. Un fichier absent donne None."""
    def un(x):
        chemin, url = x

        def fn():
            r = S.get(url, timeout=120)
            if r.status_code in (400, 404):
                return None
            r.raise_for_status()
            return r.content
        ecrire(chemin, essayer(fn) if url else None)
    for i in range(0, len(chemins), 100):
        lot = chemins[i:i + 100]
        with concurrent.futures.ThreadPoolExecutor(12) as b:
            list(b.map(un, zip(lot, appeler(action="lire", chemins=lot)["urls"])))


def index_en_cours():
    recu = {}
    lire(["index.json"], recu.__setitem__)
    return json.loads(recu["index.json"]) if recu["index.json"] else None


def envoyer(fichiers):
    def un(x):
        (chemin, contenu), url = x
        typ = "application/json" if chemin.endswith(".json") else "application/gzip"
        # Une édition ne change jamais une fois posée : le navigateur d'un membre peut la garder. L'index se redemande.
        garde = "max-age=2592000" if chemin.startswith("editions/") else "no-cache"

        def fn():
            r = S.put(url, data=contenu, timeout=120, headers={"Content-Type": typ, "Cache-Control": garde, "x-upsert": "true"})
            if r.status_code >= 400:
                raise RuntimeError("envoi de %s : HTTP %d %s" % (chemin, r.status_code, r.text[:200]))
        essayer(fn)
    for i in range(0, len(fichiers), 100):
        lot = fichiers[i:i + 100]
        urls = appeler(action="envoyer", chemins=[c for c, _ in lot])["urls"]
        with concurrent.futures.ThreadPoolExecutor(12) as b:
            list(b.map(un, zip(lot, urls)))


def prendre(dossier):
    ix = index_en_cours()
    if not ix:
        print("Le coffre est vide.")
        return
    base = "editions/%s/" % ix["dossier"]

    def ecrire(chemin, contenu):
        if contenu is None:
            if chemin.startswith("etat/"):
                return
            raise RuntimeError("fichier absent du coffre : " + chemin)
        f = os.path.join(dossier, "site", chemin[len(base):]) if chemin.startswith(base) else os.path.join(dossier, chemin)
        os.makedirs(os.path.dirname(f), exist_ok=True)
        with open(f, "wb") as g:
            g.write(contenu)
    lire([base + "t/%d-%d-%d.tsv.gz" % tuple(t[:3]) for t in ix["tuiles"]], ecrire)
    lire([base + "naf.json", "etat/communes.json", "etat/naf2025-vers-naf2008.json", "etat/sites.json.gz"], ecrire)
    with open(os.path.join(dossier, "site", "index.json"), "w", encoding="utf-8") as g:   # en dernier : l'édition est entière
        json.dump(ix, g, ensure_ascii=False)
    print("Édition du", ix["edition"], "prise dans le coffre.")


def octets(*chemin):
    with open(os.path.join(*chemin), "rb") as g:
        return g.read()


def deposer(dossier):
    site, etat = os.path.join(dossier, "site"), os.path.join(dossier, "etat")
    ix = json.loads(octets(site, "index.json"))
    avant = index_en_cours()
    ix["dossier"] = ("%s-%s" % (ix["edition"], os.environ.get("GITHUB_RUN_ID", str(int(time.time()))))).lower()
    base = "editions/%s/" % ix["dossier"]
    fichiers = [(base + "naf.json", octets(site, "naf.json"))]
    fichiers += [(base + "t/" + n, octets(site, "t", n)) for n in sorted(os.listdir(os.path.join(site, "t")))]
    if os.path.isdir(etat):
        fichiers += [("etat/" + n, octets(etat, n)) for n in sorted(os.listdir(etat))]
    envoyer(fichiers)
    envoyer([("index.json", json.dumps(ix, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))])
    garder = [ix["dossier"]] + ([avant["dossier"]] if avant else [])
    n = appeler(action="nettoyer", garder=garder)["supprimes"]
    print("Déposés :", len(fichiers) + 1, "fichiers ; anciens retirés :", n)


if __name__ == "__main__":
    if sys.argv[1] == "vide":
        sys.exit(1 if index_en_cours() else 0)
    {"prendre": prendre, "deposer": deposer}[sys.argv[1]](sys.argv[2])
