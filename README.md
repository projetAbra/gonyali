# Gonyali by Serhat

Pensé et conçu par **Serhat ERKUL**.

Gonyali organise la prospection d'une équipe commerciale à partir de n'importe quel export Excel ou CSV d'entreprises, partout en France :

- **Prospects** : chaque entreprise sur une carte, une priorité calculée (récence, enseigne, salariés, local ouvert, téléphone connu), des zones au rayon, au temps de route ou au lasso, des filtres, des secteurs équilibrés.
- **Phoning** : des campagnes tirées de la sélection, réparties entre les appelants (par zone, à part égale ou en file partagée), le mode appel un prospect à la fois, les rappels qui reviennent le bon jour, le suivi en anneaux (appelés, joints, rendez-vous).
- **Agenda** : les rendez-vous à venir de chaque commercial, la route de la journée et ses temps de trajet, les retards et les créneaux libres, les prospects à voir en passant, et les meilleurs créneaux proposés au moment de poser un rendez-vous.

Tout reste sur l'appareil (stockage du navigateur). Les fichiers produits (sélection, secteurs, campagne, journée, agenda) se réimportent tels quels.

## Utiliser

Ouvrir `index.html` (ou sa version en ligne), puis importer un ou plusieurs fichiers :

- une liste d'entreprises : au moins un nom et une adresse, une ville ou un code postal ; avec une latitude et une longitude, la carte est immédiate, sinon les adresses sont placées par le géocodage de l'IGN (les communes d'abord, puis chaque adresse en tâche de fond) ;
- un agenda : une date, une heure, l'entreprise ou l'adresse, et le commercial.

## Construire

Le code vit dans `src/` ; `index.html` est assemblé, sans aucune dépendance chargée d'ailleurs :

```
python3 outils/assembler.py
node --check outils/code-app.js
```

## Essayer

```
node tests/fabriquer_exports.mjs /tmp/gonyali-essais
python3 tests/parcours.py /tmp/gonyali-captures
```

Le parcours tourne dans Chromium sur ordinateur et sur téléphone, avec les services de l'IGN simulés.

## Services et licences

- Fonds de carte, géocodage, temps de route et itinéraires : IGN, Géoplateforme (services ouverts, sans clé).
- Leaflet 1.9.4 (BSD-2), GSAP 3.15.1 avec CustomEase, DrawSVGPlugin et SplitText (licence standard gratuite de GSAP), passerelle shotcraft (Apache-2.0), police Inter (SIL Open Font License 1.1). Le détail est dans `LICENCES.md`.
