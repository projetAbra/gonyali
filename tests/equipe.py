"""Essai de l'espace d'équipe de Gonyali by Serhat : deux appareils, un faux serveur Supabase en mémoire.

Le faux serveur reproduit ce que fait la vraie base (serveur/schema.sql et la fonction « compte ») : comptes, espaces,
code d'invitation, envoi champ par champ (la valeur la plus récente gagne), tirage dans l'ordre, verrous, signal en direct
par WebSocket (protocole Phoenix des canaux temps réel). Les services de l'IGN sont simulés comme dans parcours.py.
Préparer les fichiers : node tests/fabriquer_exports.mjs /tmp/gonyali-essais
Lancer depuis la racine du dépôt : python3 tests/equipe.py
"""
import json
import pathlib
import re
import sys
import time
import urllib.parse
import uuid
from datetime import date, datetime, timedelta, timezone

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import parcours as base  # noqa: E402  les fichiers d'essai, l'IGN simulé, le petit serveur web

SUPA = "https://qgpqykgwaonlstkegmly.supabase.co"


def maintenant_iso():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

CLE = "sb_publishable_Ue_MD-gwNueyaila-orG8A_JjsI1Szp"
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


class FauxSupabase:
    def __init__(self):
        self.users = {}       # email -> {id, mdp}
        self.jetons = {}      # jeton -> uid
        self.rafraich = {}    # jeton de renouvellement -> uid
        self.espaces = {}     # id -> {nom, code}
        self.membres = {}     # (espace, uid) -> {nom, email, role, vu_le}
        self.objets = {}      # (espace, type, cle) -> {donnees, temps, par, tx, n}
        self.tx = 0
        self.n = 0
        self.sockets = []     # [ws, espace, sujet]
        self.journal = []
        self.refus_jeton = set()
        self.refus_passerelle = 0   # prochains appels refusés comme par une passerelle (403 sans code)
        self.lectures_ics = 0       # agendas publiés lus par le serveur

    # -- utilitaires
    def maintenant(self):
        return int(time.time() * 1000)

    def session(self, uid, email):
        j, r = "jwt." + uuid.uuid4().hex, "rt." + uuid.uuid4().hex
        self.jetons[j] = uid
        self.rafraich[r] = uid
        return {"access_token": j, "refresh_token": r, "expires_in": 3600, "expires_at": int(time.time()) + 3600, "token_type": "bearer", "user": {"id": uid, "email": email}}

    @staticmethod
    def ms(v):
        return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else 0

    def membre(self, espace, uid):
        return self.membres.get((espace, uid))

    # -- l'authentification
    def auth(self, chemin, methode, corps, entetes):
        assert entetes.get("apikey") == CLE, "clé publique absente"
        if chemin.startswith("token?grant_type=password"):
            u = self.users.get((corps.get("email") or "").lower())
            if not u or u["mdp"] != corps.get("password"):
                return 400, {"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"}
            return 200, self.session(u["id"], corps["email"].lower())
        if chemin.startswith("token?grant_type=refresh_token"):
            uid = self.rafraich.pop(corps.get("refresh_token"), None)
            if not uid:
                return 400, {"code": 400, "error_code": "refresh_token_not_found", "msg": "Invalid Refresh Token: Refresh Token Not Found"}
            email = next(e for e, u in self.users.items() if u["id"] == uid)
            return 200, self.session(uid, email)
        if chemin == "logout":
            return 204, None
        if chemin == "user" and methode == "PUT":
            uid = self.uid(entetes)
            if not uid:
                return 401, {"msg": "invalid JWT"}
            for u in self.users.values():
                if u["id"] == uid:
                    u["mdp"] = corps["password"]
            return 200, {"id": uid}
        return 404, {"msg": "inconnu"}

    def uid(self, entetes):
        j = (entetes.get("authorization") or "").replace("Bearer ", "")
        if j in self.refus_jeton:
            return None
        return self.jetons.get(j)

    # -- la fonction « compte »
    def compte(self, corps, entetes):
        a = corps.get("action")
        if a in ("creer", "rejoindre"):
            email, mdp, nom = corps["email"].lower(), corps["motDePasse"], corps["nom"]
            if len(mdp) < 8:
                return 400, {"erreur": "Le mot de passe doit faire au moins 8 caractères."}
            if a == "rejoindre":
                code = re.sub(r"[^A-Z0-9]", "", corps["code"].upper())
                esp = next((i for i, e in self.espaces.items() if e["code"] == code), None)
                if not esp:
                    return 404, {"erreur": "Ce code ne correspond à aucun espace."}
            u = self.users.get(email)
            if u and u["mdp"] != mdp:
                return 401, {"erreur": "Un compte existe déjà avec cet e-mail, et ce mot de passe ne lui correspond pas."}
            if not u:
                u = self.users[email] = {"id": str(uuid.uuid4()), "mdp": mdp}
            if a == "creer":
                esp = str(uuid.uuid4())
                self.espaces[esp] = {"nom": corps["nomEspace"], "code": "".join(ALPHABET[(i * 7 + 3) % 32] for i in range(12))}
                self.membres[(esp, u["id"])] = {"nom": nom, "email": email, "role": "admin", "vu_le": maintenant_iso()}
                return 200, {"ok": True, "espace": {"id": esp, "nom": corps["nomEspace"], "code": self.espaces[esp]["code"]}}
            self.membres.setdefault((esp, u["id"]), {"nom": nom, "email": email, "role": "membre", "vu_le": maintenant_iso()})
            return 200, {"ok": True, "espace": {"id": esp, "nom": self.espaces[esp]["nom"], "deja": False}}
        if a == "ics":
            if not self.uid(entetes):
                return 401, {"erreur": "Connectez-vous."}
            self.lectures_ics += 1
            return 200, {"ok": True, "texte": self.ics_publie}
        if a == "reinitialiser":
            return 200, {"ok": True, "motDePasse": "ABCD-EFGH-JKLM"}
        return 400, {"erreur": "Action inconnue."}

    # -- les fonctions de la base
    def rpc(self, nom, p, entetes):
        uid = self.uid(entetes)
        if not uid:
            return 401, {"code": "PGRST301", "message": "JWT expired"}
        if self.refus_passerelle:
            self.refus_passerelle -= 1
            self.journal.append(("refus", nom))
            return 403, {"message": "Forbidden"}
        if nom == "mes_espaces_liste":
            return 200, [{"id": e, "nom": self.espaces[e]["nom"], "role": m["role"], "nom_membre": m["nom"]} for (e, u), m in self.membres.items() if u == uid]
        esp = p.get("p_espace")
        m = self.membre(esp, uid)
        if nom == "infos_espace":
            if not m:
                return 200, None
            return 200, {"id": esp, "nom": self.espaces[esp]["nom"], "role": m["role"], "nom_membre": m["nom"], "code": self.espaces[esp]["code"] if m["role"] == "admin" else None,
                         "membres": [{"id": u, "nom": x["nom"], "email": x["email"], "role": x["role"], "vu_le": x["vu_le"]} for (e, u), x in self.membres.items() if e == esp],
                         "maintenant": self.maintenant()}
        if not m:
            return 403, {"code": "42501", "message": "Accès refusé à cet espace"}
        m["vu_le"] = maintenant_iso()
        if nom == "envoyer":
            self.tx += 1
            plafond = self.maintenant() + 60000
            for o in p["p_objets"]:
                assert isinstance(o["donnees"], dict) and isinstance(o["temps"], dict), o
                assert set(o["temps"]) == set(o["donnees"]), ("champs sans temps", o)
                cle = (esp, o["type"], o["cle"])
                t = {k: min(self.ms(v), plafond) for k, v in o["temps"].items()}
                x = self.objets.get(cle)
                if not x:
                    x = self.objets[cle] = {"donnees": dict(o["donnees"]), "temps": t}
                else:
                    for k, v in t.items():
                        if v >= self.ms(x["temps"].get(k)):
                            x["donnees"][k] = o["donnees"].get(k)
                            x["temps"][k] = v
                self.n += 1
                x.update(par=uid, tx=self.tx, n=self.n)
            self.journal.append(("envoyer", uid, len(p["p_objets"])))
            for s in list(self.sockets):
                if s[1] == esp:
                    try:
                        s[0].send(json.dumps({"topic": s[2], "event": "postgres_changes", "ref": None,
                                              "payload": {"ids": [1], "data": {"schema": "public", "table": "signaux", "type": "UPDATE", "commit_timestamp": maintenant_iso(),
                                                                               "record": {"espace": esp, "nombre": len(p["p_objets"])}, "columns": [], "errors": None}}}))
                    except Exception:
                        self.sockets.remove(s)
            return 200, {"n": len(p["p_objets"]), "maintenant": self.maintenant()}
        if nom == "tirer":
            tx, n = int(p.get("p_tx") or 0), int(p.get("p_n") or 0)
            l = sorted(((k, x) for k, x in self.objets.items() if k[0] == esp and (x["tx"], x["n"]) > (tx, n)), key=lambda kx: (kx[1]["tx"], kx[1]["n"]))[: min(2000, p.get("p_limite") or 1000)]
            return 200, {"objets": [{"type": k[1], "cle": k[2], "donnees": x["donnees"], "par": x["par"], "tx": str(x["tx"]), "n": x["n"]} for k, x in l], "maintenant": self.maintenant()}
        if nom == "changer_mon_nom":
            m["nom"] = p["p_nom"]
            return 200, None
        if nom == "nouveau_code":
            self.espaces[esp]["code"] = "NOUVEAUCODE2"
            return 200, "NOUVEAUCODE2"
        return 404, {"message": "fonction inconnue " + nom}

    # -- la route HTTP
    def route(self, route):
        req = route.request
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers={"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*"})
        u = urllib.parse.urlparse(req.url)
        chemin = u.path + ("?" + u.query if u.query else "")
        corps = json.loads(req.post_data) if req.post_data else {}
        entetes = {k.lower(): v for k, v in req.headers.items()}
        if chemin.startswith("/auth/v1/"):
            statut, res = self.auth(chemin[len("/auth/v1/"):], req.method, corps, entetes)
        elif chemin.startswith("/functions/v1/compte"):
            statut, res = self.compte(corps, entetes)
        elif chemin.startswith("/rest/v1/rpc/"):
            statut, res = self.rpc(chemin[len("/rest/v1/rpc/"):], corps, entetes)
        else:
            statut, res = 404, {"message": "inconnu"}
        return route.fulfill(status=statut, body="" if res is None and statut == 204 else json.dumps(res),
                             headers={"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"})

    # -- le direct (WebSocket, protocole Phoenix en version 1.0.0)
    def websocket(self, ws):
        assert "apikey=" + CLE in ws.url and "vsn=1.0.0" in ws.url, ws.url

        def message(texte):
            x = json.loads(texte)
            if x["event"] == "heartbeat":
                ws.send(json.dumps({"topic": "phoenix", "event": "phx_reply", "ref": x["ref"], "payload": {"status": "ok", "response": {}}}))
            elif x["event"] == "phx_join":
                cfg = x["payload"]["config"]["postgres_changes"][0]
                assert cfg["table"] == "signaux" and cfg["filter"].startswith("espace=eq."), cfg
                uid = self.jetons.get(x["payload"].get("access_token"))
                esp = cfg["filter"][len("espace=eq."):]
                if not uid or not self.membre(esp, uid):
                    ws.send(json.dumps({"topic": x["topic"], "event": "phx_reply", "ref": x["ref"], "payload": {"status": "error", "response": {"reason": "Unauthorized"}}}))
                    return
                self.sockets.append([ws, esp, x["topic"]])
                ws.send(json.dumps({"topic": x["topic"], "event": "phx_reply", "ref": x["ref"], "payload": {"status": "ok", "response": {"postgres_changes": [dict(cfg, id=1)]}}}))
            elif x["event"] == "access_token":
                assert x["payload"]["access_token"] in self.jetons
        ws.on_message(message)


def ics(jour_rdv, titre_rdv):
    """Un agenda Outlook : le rendez-vous pris au phoning (saisi depuis dans le CRM), une réunion, et une visite ailleurs."""
    d = jour_rdv.replace("-", "")
    ev = lambda uid, debut, fin, titre, lieu="": "BEGIN:VEVENT\r\nUID:%s\r\nDTSTART;TZID=Romance Standard Time:%s\r\nDTEND;TZID=Romance Standard Time:%s\r\nSUMMARY:%s\r\n%sEND:VEVENT\r\n" % (
        uid, debut, fin, titre, ("LOCATION:%s\r\n" % lieu) if lieu else "")
    return ("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Microsoft Corporation//Outlook 16.0 MIMEDIR//EN\r\n"
            + ev("a1", d + "T100000", d + "T110000", "RDV " + titre_rdv + " - M. Prénom", "1 RUE DES ESSAIS 50100 CHERBOURG-EN-COTENTIN")
            + ev("a2", d + "T140000", d + "T150000", "Réunion d'équipe", "Microsoft Teams")
            + ev("a3", d + "T163000", d + "T173000", "Visite client Dupont", "12 rue de la Gare\\, 50100 Cherbourg-en-Cotentin")
            + "BEGIN:VEVENT\r\nUID:a4\r\nDTSTART;VALUE=DATE:" + (date.fromisoformat(jour_rdv) + timedelta(days=1)).strftime("%Y%m%d") + "\r\nSUMMARY:Congés\r\nBEGIN:VALARM\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\nEND:VEVENT\r\n"
            + "END:VCALENDAR\r\n")


def contexte(nav, faux, mobile):
    options = dict(nav_devices["iPhone 13"]) if mobile else {"viewport": {"width": 1440, "height": 900}}
    options.pop("default_browser_type", None)
    ctx = nav.new_context(locale="fr-FR", timezone_id="Europe/Paris", accept_downloads=True, service_workers="block", permissions=["clipboard-read", "clipboard-write"], **options)
    ctx.route("**/*", base.router)
    ctx.route(SUPA + "/**", faux.route)
    ctx.route_web_socket(re.compile(r"^wss://qgpqykgwaonlstkegmly\.supabase\.co/realtime/v1/websocket.*"), faux.websocket)
    return ctx


def envoye(page):
    """Attendre que l'appareil ait tout envoyé à l'espace."""
    page.wait_for_function("() => document.querySelector('#b-equipe').dataset.etat === 'ok'", timeout=15000)


def surveiller(page, erreurs, nom):
    page.on("pageerror", lambda e: erreurs.append(nom + " : " + str(e)))
    page.on("console", lambda m: erreurs.append(nom + " : " + m.text) if m.type == "error" else None)


nav_devices = {}


def main():
    s = base.serveur()
    url = "http://127.0.0.1:%d/index.html" % s.server_address[1]
    faux = FauxSupabase()
    erreurs = []
    with sync_playwright() as p:
        nav_devices.update(p.devices)
        nav = p.chromium.launch()
        ca, cb = contexte(nav, faux, False), contexte(nav, faux, True)
        a, b = ca.new_page(), cb.new_page()
        surveiller(a, erreurs, "A")
        surveiller(b, erreurs, "B")

        # 1. Serhat importe ses fichiers, puis crée l'espace de l'équipe et y ajoute ses données.
        a.goto(url)
        a.locator("#f-import").set_input_files([str(base.FICHIER_CHERBOURG), str(base.FICHIER_CAEN)])
        expect(a.locator("#compteur")).to_contain_text("68 prospects", timeout=15000)
        a.locator("#b-equipe").click()
        dlg = a.locator("#dialogue")
        dlg.get_by_role("group", name="Comment entrer dans l'espace").get_by_role("button", name=re.compile(r"Créer l.espace")).click()
        dlg.get_by_label(re.compile(r"Nom de l.équipe")).fill("Équipe essai")
        dlg.get_by_label("Votre prénom").fill("Serhat")
        dlg.get_by_label("E-mail").fill("serhat@exemple.fr")
        dlg.get_by_label("Mot de passe").fill("motdepasse-1")
        dlg.locator(".actions .btn-plein").click()
        expect(dlg.get_by_role("heading", name="Vos données sur cet appareil")).to_be_visible()
        dlg.get_by_role("button", name=re.compile(r"Les ajouter à l.espace")).click()
        expect(a.get_by_text(re.compile(r"Vous êtes dans l.espace «\sÉquipe essai\s»"))).to_be_visible(timeout=15000)
        a.wait_for_function("() => document.querySelector('#b-equipe').dataset.etat === 'ok'", timeout=15000)
        nb_prospects = sum(1 for k in faux.objets if k[1] == "prospect")
        assert nb_prospects == 68, nb_prospects
        print("Espace créé : %d prospects envoyés." % nb_prospects)

        # 2. Le code d'invitation, lu dans la fenêtre de l'espace.
        a.locator("#b-equipe").click()
        code = dlg.locator(".code-invitation").inner_text().replace("-", "")
        assert re.fullmatch(r"[A-Z2-9]{12}", code), code
        dlg.get_by_role("button", name="Fermer").click()

        # 3. Inès ouvre le lien d'invitation sur son téléphone et rejoint l'espace : tout arrive.
        b.goto(url + "#rejoindre=" + code)
        dlgb = b.locator("#dialogue")
        expect(dlgb.get_by_label(re.compile(r"Code d.invitation"))).to_have_value(re.compile(code[:4] + "-" + code[4:8]), timeout=10000)
        dlgb.get_by_label("Votre prénom").fill("Inès")
        dlgb.get_by_label("E-mail").fill("ines@exemple.fr")
        dlgb.get_by_label("Mot de passe").fill("motdepasse-2")
        dlgb.locator(".actions .btn-plein").click()
        expect(b.locator("#app")).to_be_visible(timeout=15000)
        expect(b.locator("#compteur")).to_have_count(1)
        b.wait_for_function("() => document.querySelector('#v-prospects .grand-chiffre') && /68/.test(document.querySelector('#v-prospects').innerText)", timeout=15000)
        print("Inès a rejoint l'espace et reçu les 68 prospects.")

        # 4. Serhat lance une campagne partagée pour Serhat et Inès : elle arrive chez Inès en direct.
        a.locator("#o-prospects").click()
        a.locator("#v-prospects").get_by_role("button", name="Avec téléphone").click()
        a.locator("#v-prospects").get_by_role("button", name="Lancer une campagne").click()
        dlg.get_by_label("Appelants").fill("")
        dlg.get_by_role("button", name="Serhat").click()
        dlg.get_by_role("button", name="Inès").click()
        expect(dlg.get_by_label("Appelants")).to_have_value("Serhat, Inès")
        dlg.get_by_role("button", name="Une liste partagée").click()
        dlg.get_by_role("button", name="Lancer la campagne").click()
        expect(a.locator("#sous-vue .anneaux")).to_be_visible()
        b.locator("#o-phoning").click()
        expect(b.locator("#v-phoning .campagne")).to_have_count(1, timeout=10000)
        expect(b.locator("#v-phoning")).to_contain_text(re.compile(r"En direct dans l.équipe"))
        print("Campagne reçue par Inès en direct.")

        # 5. Inès appelle : la première entreprise est réservée, Serhat la voit en cours d'appel et passe à une autre.
        b.locator("#v-phoning .campagne").get_by_role("button", name="Appeler").click()
        appels_b = b.locator("#appels")
        expect(appels_b).to_be_visible()
        nom1 = appels_b.locator("h2").inner_text()
        a.locator("#sous-vue").get_by_role("button", name="Retour").click()
        a.locator("#o-phoning").click()
        a.wait_for_timeout(1200)
        a.locator("#v-phoning .campagne").get_by_role("button", name="Appeler").click()
        appels_a = a.locator("#appels")
        expect(appels_a).to_be_visible()
        nom_a = appels_a.locator("h2").inner_text()
        assert nom_a != nom1, (nom_a, nom1)
        print("Verrou : Inès appelle %s, Serhat commence par %s." % (nom1, nom_a))

        # 6. Inès note « Pas joignable » : Serhat voit l'issue en direct, la réservation tombe.
        b.keyboard.press("1")
        expect(b.get_by_text(re.compile(r"Pas joignable\s:\s" + re.escape(nom1)))).to_be_visible()
        appels_a.get_by_role("button", name="Quitter").click()
        a.locator("#o-prospects").click()
        a.locator("#v-prospects").get_by_role("button", name="Avec téléphone").click()
        champ = a.locator("#v-prospects input[type=search]")
        champ.fill(nom1.split()[-1])
        rang = a.locator("#v-prospects .rang", has_text=nom1).first
        expect(rang.locator(".pastille", has_text="Pas joignable")).to_be_visible(timeout=10000)
        print("Issue d'Inès reçue par Serhat.")

        # 7. Inès ouvre une fiche sans numéro, le cherche (lien Google prêt), le colle : Serhat l'a aussitôt.
        appels_b.get_by_role("button", name="Quitter").click()
        b.locator("#o-prospects").click()
        sans = "SOCIETE ESSAI 03"
        b.locator("#v-prospects input[type=search]").fill("ESSAI 03")
        base.deplier(b, True)
        b.locator("#v-prospects .rang", has_text=sans).first.click()
        svb = b.locator("#sous-vue")
        lien = svb.get_by_role("link", name="Google").first
        assert "google.com/search?q=" in lien.get_attribute("href") and "ESSAI" in urllib.parse.unquote(lien.get_attribute("href")), lien.get_attribute("href")
        pj = svb.get_by_role("link", name="Pages Jaunes").get_attribute("href")
        assert pj.startswith("https://www.pagesjaunes.fr/annuaire/chercherlespros?quoiqui=") and "ou=Cherbourg" in pj, pj
        saisie = svb.get_by_label("Numéro trouvé")
        saisie.focus()
        b.evaluate("""() => { const i = document.activeElement; const d = new DataTransfer(); d.setData('text/plain', 'Tél. : +33 2 33 44 55 66 - Fax : 02 33 00 00 00');
            i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }""")
        expect(saisie).to_have_value("02 33 44 55 66")
        svb.get_by_role("button", name="Enregistrer").first.click()
        expect(svb.get_by_role("link", name="02 33 44 55 66")).to_be_visible()
        a.locator("#v-prospects input[type=search]").fill("ESSAI 03")
        expect(a.locator("#v-prospects .rang", has_text=sans).first).to_contain_text("02 33 44 55 66", timeout=10000)
        print("Numéro trouvé par Inès, reçu par Serhat.")

        # 8. Inès note « Pas intéressé » depuis la fiche, puis annule : Serhat voit l'aller et le retour.
        svb.get_by_role("button", name="Pas intéressé").click()
        expect(a.locator("#v-prospects .rang", has_text=sans).first.locator(".pastille", has_text="Pas intéressé")).to_be_visible(timeout=10000)
        b.locator(".toast", has_text="Pas intéressé").get_by_role("button", name="Annuler").click()
        expect(a.locator("#v-prospects .rang", has_text=sans).first.locator(".pastille")).to_have_count(0, timeout=10000)
        print("Annulation reçue.")

        # 9. Une note et une qualification de Serhat, une note d'Inès sur une autre fiche : chacun garde sa modification.
        a.locator("#v-prospects .rang", has_text=sans).first.click()
        sva = a.locator("#sous-vue")
        sva.get_by_label("Note").fill("Gérant rappelé, à revoir en janvier")
        a.wait_for_timeout(900)
        b.wait_for_function("() => document.querySelector('#sous-vue textarea[aria-label=Note]').value.includes('janvier')", timeout=10000)
        print("Note de Serhat reçue sur la fiche ouverte d'Inès.")

        # 10. L'activité et le pilotage chez Serhat.
        sva.get_by_role("button", name="Retour").click()
        a.locator("#o-phoning").click()
        expect(a.locator("#v-phoning .direct")).to_contain_text("Inès a appelé " + nom1)
        a.locator("#o-pilotage").click()
        vpil = a.locator("#v-pilotage")
        expect(vpil.locator(".tuiles")).to_contain_text("appels")
        expect(vpil.locator(".tableau").first).to_contain_text("Inès")
        with a.expect_download() as d:
            vpil.get_by_role("button", name="Exporter le pilotage").click()
        wb = base.lire_xlsx(d.value.path())
        assert {"Synthèse", "Appelants", "Commerciaux", "Appels", "Rendez-vous", "À propos"} <= set(wb.sheetnames), wb.sheetnames
        print("Activité et pilotage : OK.")

        # 11. Un rendez-vous pris au phoning par Serhat, à copier pour le CRM.
        a.locator("#o-phoning").click()
        a.locator("#v-phoning .campagne").get_by_role("button", name="Appeler").click()
        titre_rdv = appels_a.locator("h2").inner_text()
        appels_a.locator('button[data-issue="rdv"]').click()
        dlg.get_by_label("Prénom du nouveau commercial").fill("Camille")
        demain = date.today() + timedelta(days=1)
        while demain.weekday() >= 5:
            demain += timedelta(days=1)
        dlg.get_by_label("Date").fill(demain.isoformat())
        dlg.get_by_label("Heure").fill("10:00")
        dlg.get_by_role("button", name="Enregistrer le rendez-vous").click()
        a.locator(".toast", has_text="Rendez-vous le").get_by_role("button", name="Copier pour le CRM").click()
        texte = a.evaluate("navigator.clipboard.readText()")
        assert "Entreprise : SOCIETE ESSAI" in texte and "SIRET : " in texte and "Commercial : Camille" in texte and "Pris par : Serhat" in texte, texte
        appels_a.get_by_role("button", name="Quitter").click()
        a.locator("#o-agenda").click()
        va = a.locator("#v-agenda")
        expect(va.locator(".alerte", has_text="à saisir")).to_be_visible()
        print("Copie pour le CRM : OK.")

        # 12. L'agenda Outlook de Camille (fichier .ics) : le rendez-vous est reconnu (saisi dans le CRM), le reste arrive.
        chemin_ics = base.ESSAIS / "Agenda Camille.ics"
        chemin_ics.write_text(ics(demain.isoformat(), titre_rdv), encoding="utf-8")
        a.locator("#f-import").set_input_files(str(chemin_ics))
        dlg.get_by_role("button", name="Camille").click()
        expect(a.get_by_text(re.compile(r"Agenda Outlook de Camille\s:\s.*1 rendez-vous reconnu"))).to_be_visible(timeout=10000)
        expect(va.locator(".alerte", has_text="à saisir")).to_have_count(0)
        rdvs = a.evaluate("JSON.parse(JSON.stringify(Array.from(document.querySelectorAll('#v-agenda .frise li')).map((li) => li.innerText)))")
        assert any("Visite client Dupont" in t for t in rdvs), rdvs
        expect(va).to_contain_text(re.compile(r"Réunion d.équipe"))
        envoye(a)
        objets_rdv = [x["donnees"] for k, x in faux.objets.items() if k[1] == "rdv"]
        assert any(o.get("crm") is True for o in objets_rdv), objets_rdv
        assert sum(1 for o in objets_rdv if o.get("source") == "outlook") == 3, [o.get("titre") for o in objets_rdv]
        print("Agenda Outlook : OK.")

        # 13. Le lien publié de l'agenda : lu par le serveur, il met à jour (ici, la réunion disparaît : elle est annulée).
        faux.ics_publie = ics(demain.isoformat(), titre_rdv).replace("BEGIN:VEVENT\r\nUID:a2", "BEGIN:VEVENT\r\nUID:a2x").replace("Réunion d'équipe", "Point annulé").replace("UID:a2x", "UID:a2x\r\nSTATUS:CANCELLED")
        va.get_by_role("button", name="Équipe", exact=True).click()
        dlg.locator("details summary", has_text="Relier son agenda Outlook").first.click()
        dlg.get_by_label("Agenda Outlook publié de Camille").fill("https://outlook.office365.com/owa/calendar/abc/def/calendar.ics")
        dlg.get_by_role("button", name="Enregistrer").click()
        expect(a.get_by_text(re.compile(r"Agenda Outlook de Camille\s:\s.*retiré"))).to_be_visible(timeout=10000)
        print("Agenda publié : OK.")

        # 13 bis. Une lecture vaut pour l'équipe : Inès reçoit l'agenda de Camille sans que le serveur le relise.
        envoye(a)
        lectures = faux.lectures_ics
        assert lectures >= 1
        a.wait_for_timeout(1500)
        if b.locator("#sous-vue").is_visible():
            b.locator("#sous-vue").get_by_role("button", name="Retour").click()
        b.locator("#o-agenda").click()
        vb = b.locator("#v-agenda")
        vb.get_by_label("Aller à une autre date").fill(demain.isoformat())
        expect(vb).to_contain_text("Visite client Dupont", timeout=15000)
        b.wait_for_timeout(1500)
        assert faux.lectures_ics == lectures, (lectures, faux.lectures_ics)
        print("Agenda lu une fois pour toute l'équipe.")

        # 14. La semaine, puis la tournée de prospection sur un jour libre.
        va.get_by_role("group", name="Vue de l'agenda").get_by_role("button", name="Semaine").click()
        try:
            expect(va.locator(".semaine .jour-semaine").first).to_be_visible(timeout=5000)
        except AssertionError:
            a.screenshot(path="/tmp/semaine-echec.png")
            print("ÉTAT AGENDA :", va.inner_text()[:1200], "\nSOUS-VUE :", a.locator("#sous-vue").is_visible(), "\nERREURS :", erreurs)
            raise
        va.get_by_role("group", name="Vue de l'agenda").get_by_role("button", name="Jour").click()
        libre = date.today() + timedelta(days=8)
        while libre.weekday() >= 5:
            libre += timedelta(days=1)
        va.get_by_label("Aller à une autre date").fill(libre.isoformat())
        va.get_by_role("button", name="Préparer une tournée de prospection").click()
        expect(dlg.get_by_role("heading", name=re.compile("Tournée de prospection"))).to_be_visible()
        dlg.get_by_role("button", name="Préparer la tournée").click()
        expect(dlg.locator(".alerte.rouge")).to_be_visible()   # Camille n'a ni agence ni domicile
        dlg.get_by_role("button", name="Annuler").click()
        va.get_by_role("button", name="Équipe", exact=True).click()
        dlg.get_by_label("Adresse de l'agence de Camille").fill("1 rue du Port Cherbourg")
        dlg.locator("button.ligne", has_text="1 rue du Port Cherbourg").click()
        dlg.get_by_role("button", name="Enregistrer").click()
        va.get_by_role("button", name="Préparer une tournée de prospection").click()
        dlg.get_by_role("button", name="Préparer la tournée").click()
        expect(a.get_by_text(re.compile(r"Tournée prête\s:\s\d+ visites"))).to_be_visible(timeout=10000)
        expect(va.locator(".frise li.visite").first).to_be_visible()
        print("Semaine et tournée : OK.")

        # 15. La commune du domicile part à l'équipe, pas l'adresse exacte.
        va.get_by_role("button", name="Équipe", exact=True).click()
        dlg.get_by_label("Adresse du domicile de Camille").fill("12 rue de la Paix Cherbourg")
        dlg.locator("button.ligne", has_text="12 rue de la Paix Cherbourg").click()
        dlg.get_by_role("button", name="Enregistrer").click()
        envoye(a)
        dom = next(x["donnees"]["domicile"] for k, x in faux.objets.items() if k[1] == "commercial" and x["donnees"].get("nom") == "Camille")
        assert dom["approche"] is True and "paix" not in json.dumps(dom).lower() and round(dom["lat"], 2) == dom["lat"] and round(dom["lon"], 2) == dom["lon"], dom
        print("Domicile : seule la commune est partagée (%s)." % dom["label"])

        # 16. Une session expirée se renouvelle sans rien perdre.
        jeton_a = next(j for j, u in faux.jetons.items() if u == faux.users["serhat@exemple.fr"]["id"])
        faux.refus_jeton.update(j for j, u in faux.jetons.items() if u == faux.users["serhat@exemple.fr"]["id"])
        a.locator("#o-prospects").click()
        a.locator("#v-prospects input[type=search]").fill("ESSAI 06")
        a.locator("#v-prospects .rang", has_text="SOCIETE ESSAI 06").first.click()
        sva.get_by_role("button", name="À rappeler").click()
        b.locator("#o-prospects").click() if b.locator("#sous-vue").is_hidden() else b.locator("#sous-vue").get_by_role("button", name="Retour").click()
        b.locator("#v-prospects input[type=search]").fill("ESSAI 06")
        expect(b.locator("#v-prospects .rang", has_text="SOCIETE ESSAI 06").first.locator(".pastille", has_text="À rappeler")).to_be_visible(timeout=15000)
        assert jeton_a in faux.refus_jeton
        print("Session renouvelée sans perte.")

        # 17. La sauvegarde complète.
        a.locator("#b-menu").click()
        with a.expect_download() as d:
            a.get_by_role("menuitem", name="Sauvegarder toutes les données").click()
        sauvegarde = json.loads(pathlib.Path(d.value.path()).read_text(encoding="utf-8"))
        assert sauvegarde["format"] == "gonyali-sauvegarde" and len(sauvegarde["prospects"]) == 68, sauvegarde.keys()
        print("Sauvegarde : OK.")

        # 17 bis. Un refus passager du serveur ne fait sortir personne : le changement repart ensuite.
        def changer_statut(page, sv, nom):
            if page.locator("#sous-vue").is_visible():
                page.locator("#sous-vue").get_by_role("button", name="Retour").click()
            page.locator("#o-prospects").click()
            page.locator("#v-prospects input[type=search]").fill(nom)
            page.locator("#v-prospects .rang", has_text=re.compile(r"ESSAI\s" + nom[-2:] + r"(?!\d)", re.I)).first.click()
            sv.get_by_role("button", name="À rappeler").click()

        def statut_serveur(nom):
            pid = next((k[2] for k, x in faux.objets.items() if k[1] == "prospect" and x["donnees"].get("nom") == "SOCIETE " + nom), None)
            o = faux.objets.get((next(iter(faux.espaces)), "etat", pid)) if pid else None
            return o and o["donnees"].get("statut")

        faux.refus_passerelle = 2
        changer_statut(a, sva, "ESSAI 07")
        a.wait_for_function("() => document.querySelector('#b-equipe').dataset.etat === 'erreur'", timeout=15000)
        assert ("refus", "mes_espaces_liste") in faux.journal or ("refus", "envoyer") in faux.journal, faux.journal[-6:]
        for _ in range(60):
            if statut_serveur("ESSAI 07") == "rappeler":
                break
            a.wait_for_timeout(500)
        assert statut_serveur("ESSAI 07") == "rappeler", "le changement n'est pas reparti"
        envoye(a)
        assert re.match(r"Espace d.équipe", a.locator("#b-equipe").get_attribute("aria-label") or ""), a.locator("#b-equipe").get_attribute("aria-label")
        assert a.locator(".toast", has_text="ne faites plus partie").count() == 0
        print("Refus passager : personne ne sort de l'espace, le changement repart.")

        # 18. Inès se déconnecte : l'appareil est vidé, l'espace garde tout.
        b.locator("#b-equipe").click()
        dlgb.get_by_role("button", name="Se déconnecter").click()
        dlgb.get_by_role("button", name="Se déconnecter").click()
        expect(b.get_by_role("heading", name="Chaque rendez-vous trouve sa route.")).to_be_visible(timeout=15000)
        assert sum(1 for k in faux.objets if k[1] == "prospect") == 68
        print("Déconnexion : OK.")

        # 19. Retiré de l'espace pour de bon : l'appareil en sort à son prochain envoi et garde ses données.
        del faux.membres[(next(iter(faux.espaces)), faux.users["serhat@exemple.fr"]["id"])]
        changer_statut(a, sva, "ESSAI 09")
        expect(a.locator(".toast", has_text="ne faites plus partie")).to_be_visible(timeout=15000)
        assert re.match(r"Partager avec l.équipe", a.locator("#b-equipe").get_attribute("aria-label") or ""), a.locator("#b-equipe").get_attribute("aria-label")
        if a.locator("#sous-vue").is_visible():
            a.locator("#sous-vue").get_by_role("button", name="Retour").click()
        a.locator("#v-prospects input[type=search]").fill("ESSAI 09")
        expect(a.locator("#v-prospects .rang", has_text=re.compile(r"ESSAI\s09(?!\d)", re.I)).first).to_be_visible()
        print("Retrait de l'espace : sortie propre, données gardées.")

        a.screenshot(path=str(base.CAPTURES / "equipe-bureau.png"))
        b.screenshot(path=str(base.CAPTURES / "equipe-telephone.png"))
        ca.close()
        cb.close()
        nav.close()
    utiles = [e for e in erreurs if "Failed to load resource" not in e]
    assert not utiles, utiles
    assert not base.EXTERNES, base.EXTERNES
    print("Gonyali : espace d'équipe OK sur deux appareils.")


if __name__ == "__main__":
    main()
