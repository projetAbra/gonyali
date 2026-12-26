#!/usr/bin/env python3
"""Assemble Gonyali by Serhat en un seul fichier index.html, sans aucune dépendance chargée d'ailleurs.

Sources : src/page.html (la page et ses styles), src/js/*.js (le code, dans l'ordre des numéros),
src/vendor/ (Leaflet, GSAP et ses extensions, la passerelle shotcraft, les polices).
Usage : python3 outils/assembler.py   (depuis la racine du dépôt)
"""
import base64
import hashlib
import pathlib
import re
import sys
import urllib.parse

RACINE = pathlib.Path(__file__).resolve().parent.parent
SRC = RACINE / "src"
VENDOR = SRC / "vendor"

LATIN = ("U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, "
         "U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD")

# Le logo : le jeton vu de face, un G ouvert comme une route qui arrive à son point. Il prend la couleur du texte.
G = "M21.4 11.3a7 7 0 1 0 1.6 4.7h-6.2"
LOGO = ('<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="currentColor"/>'
        '<path d="%s" fill="none" stroke="var(--fond)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
        '<circle cx="22.4" cy="9.2" r="2.1" fill="var(--fond)"/></svg>' % G)
FAVICON = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="#000"/>'
           '<path d="%s" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
           '<circle cx="22.4" cy="9.2" r="2.1" fill="#fff"/></svg>' % G)


def police(famille, fichier, plage):
    donnees = base64.b64encode((VENDOR / fichier).read_bytes()).decode("ascii")
    return ('@font-face { font-family: "%s"; font-style: normal; font-weight: 100 900; font-display: swap; '
            'src: url(data:font/woff2;base64,%s) format("woff2"); unicode-range: %s; }' % (famille, donnees, plage))


def script(texte):
    # Un script intégré ne doit jamais contenir de quoi fermer sa balise.
    return re.sub(r"</(script)", r"<\\/\1", texte, flags=re.I)


# Ce que la page a le droit de charger et d'exécuter : ses propres scripts, reconnus à leur empreinte, et trois services.
# Un nom d'entreprise ou un message qui contiendrait du code ne peut donc rien lancer, même si une protection manquait ailleurs.
SERVICES = "https://data.geopf.fr https://recherche-entreprises.api.gouv.fr https://qgpqykgwaonlstkegmly.supabase.co wss://qgpqykgwaonlstkegmly.supabase.co"


def regles_chargement(page):
    scripts = re.findall(r"<script>(.*?)</script>", page, flags=re.S)
    empreintes = " ".join("'sha256-%s'" % base64.b64encode(hashlib.sha256(t.encode("utf-8")).digest()).decode("ascii") for t in scripts)
    if len(scripts) != len(re.findall(r"<script\b", page)):
        sys.exit("Un script de la page n'a pas d'empreinte.")
    return "; ".join([
        "default-src 'none'", "script-src " + empreintes, "worker-src 'self' blob:", "style-src 'unsafe-inline'", "font-src data:",
        "img-src 'self' data: blob: https://data.geopf.fr", "connect-src 'self' " + SERVICES, "manifest-src 'self'", "base-uri 'none'", "form-action 'none'"])


def main():
    page = (SRC / "page.html").read_text(encoding="utf-8")
    # Inter, police variable (graisse et taille optique), alphabet latin : de quoi écrire le français.
    polices = police("Inter", "inter-latin-opsz-normal.woff2", LATIN)
    leaflet_css = (VENDOR / "leaflet.css").read_text(encoding="utf-8")
    leaflet_css = re.sub(r"url\(images/[^)]*\)", "none", leaflet_css)
    gsap = "\n".join((VENDOR / f).read_text(encoding="utf-8") for f in ["gsap.min.js", "CustomEase.min.js", "DrawSVGPlugin.min.js", "SplitText.min.js"])
    fichiers = sorted((SRC / "js").glob("*.js"))
    code = "\n\n".join(f.read_text(encoding="utf-8") for f in fichiers)
    code = "(function () {\n" + code + "\n})();"
    remplacements = {
        "{{FAVICON}}": urllib.parse.quote(FAVICON, safe=""),
        "{{POLICES}}": polices,
        "{{LEAFLET_CSS}}": leaflet_css,
        "{{LOGO}}": LOGO,
        "{{LEAFLET_JS}}": script((VENDOR / "leaflet.js").read_text(encoding="utf-8")),
        "{{GSAP_JS}}": script(gsap),
        "{{SHOTCRAFT_JS}}": script((VENDOR / "shotcraft-gsap.js").read_text(encoding="utf-8")),
        "{{APP_JS}}": script(code),
    }
    for cle, valeur in remplacements.items():
        if cle not in page:
            sys.exit("Repère absent de la page : " + cle)
        page = page.replace(cle, valeur)
    page = page.replace("{{REGLES_CHARGEMENT}}", regles_chargement(page))
    restes = re.findall(r"\{\{[A-Z_]+\}\}", page)
    if restes:
        sys.exit("Repères non remplacés : " + ", ".join(restes))
    (RACINE / "index.html").write_text(page, encoding="utf-8")
    (RACINE / "outils" / "code-app.js").write_text(code, encoding="utf-8")
    print("index.html : %d octets, %d fichiers de code" % (len((RACINE / "index.html").read_bytes()), len(fichiers)))


if __name__ == "__main__":
    main()
