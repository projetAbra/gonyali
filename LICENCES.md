# Licences des composants intégrés

`index.html` contient, recopiés tels quels avec leurs mentions d'origine :

| Composant | Version | Licence | Source |
|---|---|---|---|
| Leaflet | 1.9.4 | BSD-2-Clause, © 2010-2023 Vladimir Agafonkin, © 2010-2011 CloudMade | https://leafletjs.com |
| GSAP, CustomEase, DrawSVGPlugin, SplitText | 3.15.1 | Licence standard gratuite de GSAP | https://gsap.com/standard-license |
| Passerelle shotcraft vers GSAP | | Apache-2.0 (briques reprises de video-shotcraft) | `src/vendor/shotcraft-gsap.js` |
| Inter (police variable, latin) | 4 (via @fontsource-variable/inter 5.3.2) | SIL Open Font License 1.1, © 2016 The Inter Project Authors | `src/vendor/inter-OFL.txt` |

Les fonds de carte et les calculs (géocodage, isochrones, itinéraires) viennent des services ouverts de l'IGN (Géoplateforme) ; l'attribution « IGN, Plan IGN » est affichée sur la carte.

Les créations récentes (`donnees/creations/`, publiées avec le site) sont tirées de la base Sirene des entreprises et de leurs établissements et du fichier de géolocalisation des établissements, publiés par l'Insee sous la Licence Ouverte 2.0 (Etalab) ; la source et la date du stock sont rappelées dans l'outil. La chaîne qui les prépare (`outils/creations/construire.py`, exécutée par GitHub Actions et non dans la page) utilise DuckDB (licence MIT), pyproj (licence MIT) et requests (Apache-2.0).

La fonction serveur de l'espace d'équipe (`serveur/fonctions/compte/index.ts`, exécutée chez Supabase et non dans la page) utilise `@supabase/supabase-js` 2.120.0 (licence MIT). La page parle au serveur directement (requêtes HTTP et canal temps réel), sans bibliothèque intégrée.
