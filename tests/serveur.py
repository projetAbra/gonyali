"""Gonyali : les droits du serveur, vérifiés dans un vrai PostgreSQL.

Monte une base jetable, y charge serveur/schema.sql (avec de quoi remplacer ce que fournit Supabase : rôles, auth.uid(),
pgcrypto), puis joue tests/serveur/organisation.sql : postes, régions, équipes, et ce que chacun peut écrire."""
import glob
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time

ICI = pathlib.Path(__file__).parent
RACINE = ICI.parent


def binaire(nom):
    trouve = shutil.which(nom) or next(iter(sorted(glob.glob("/usr/lib/postgresql/*/bin/" + nom), reverse=True)), None)
    if not trouve:
        sys.exit("PostgreSQL introuvable (%s) : installez-le pour ce test." % nom)
    return trouve


def main():
    dossier = pathlib.Path(tempfile.mkdtemp(prefix="gonyali-pg-"))
    racine = os.geteuid() == 0
    utilisateur = "postgres" if racine else None
    if racine:
        shutil.chown(dossier, utilisateur)
    lancer = (lambda cmd: subprocess.run(["su", utilisateur, "-c", " ".join(cmd)], check=True, capture_output=True, text=True)) if racine \
        else (lambda cmd: subprocess.run(cmd, check=True, capture_output=True, text=True))
    port = "54331"
    donnees = str(dossier / "donnees")
    try:
        lancer([binaire("initdb"), "-D", donnees, "-U", "postgres", "--auth=trust"])
        lancer([binaire("pg_ctl"), "-D", donnees, "-o", "'-k %s -p %s -c listen_addresses='" % (dossier, port), "-l", str(dossier / "journal"), "-w", "start"])
        psql = [binaire("psql"), "-h", str(dossier), "-p", port, "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q"]
        subprocess.run(psql + ["-c", "create database essai"], check=True, capture_output=True, text=True)
        for f in (ICI / "serveur" / "stubs.sql", RACINE / "serveur" / "schema.sql", ICI / "serveur" / "organisation.sql", ICI / "serveur" / "missions.sql"):
            r = subprocess.run(psql + ["-d", "essai", "-f", str(f)], capture_output=True, text=True)
            if r.returncode:
                sys.exit("%s : %s" % (f.name, r.stderr.strip()))
            if f.name == "organisation.sql":
                assert "ORGANISATION OK" in r.stderr, r.stderr
            if f.name == "missions.sql":
                assert "MISSIONS OK" in r.stderr, r.stderr
    finally:
        try:
            lancer([binaire("pg_ctl"), "-D", donnees, "-m", "immediate", "stop"])
        except Exception:
            pass
        time.sleep(.3)
        shutil.rmtree(dossier, ignore_errors=True)
    print("Gonyali : droits du serveur OK (postes, régions, équipes, missions cumulées, objets d'encadrement).")


if __name__ == "__main__":
    main()
