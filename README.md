# Gonyali by Serhat

Pensé et conçu par **Serhat ERKUL**.

Gonyali organise la prospection d'une équipe commerciale à partir de n'importe quel export Excel ou CSV d'entreprises, partout en France :

- **Prospects** : chaque entreprise sur une carte, une priorité calculée (récence, enseigne, salariés, local ouvert, téléphone connu), des zones au rayon, au temps de route ou au lasso, des filtres, des secteurs équilibrés. Un numéro ou un mail introuvable se cherche en un geste (Google, Pages Jaunes, Google Maps, le dirigeant) et se colle dans la fiche : seul le numéro est gardé.
- **Phoning** : des campagnes tirées de la sélection, réparties entre les appelants (par zone, à part égale ou en file partagée), un script d'appel personnalisé et des questions de qualification, le mode appel un prospect à la fois, les rappels à la date et à l'heure prévues, l'annulation d'une issue notée par erreur, l'objectif d'appels du jour, les heures où l'on joint le mieux.
- **Agenda** : les rendez-vous à venir de chaque commercial, au jour ou à la semaine, la route de la journée et ses temps de trajet, les créneaux libres, les prospects à voir en passant, une tournée de prospection pour un jour vide, Google Maps, Waze ou Plans pour y aller. Les rendez-vous pris au phoning se copient pour le CRM ; l'agenda Outlook de chaque commercial (fichier .ics ou lien publié) arrive dans Gonyali et reconnaît ceux déjà saisis. La veille, la confirmation au client part par SMS ou par mail ; après le rendez-vous, son résultat (vendu, devis, à relancer) et les relances.
- **Pilotage** : appels, joints, rendez-vous pris et faits, ventes et chiffre, le classement des appelants, les résultats des commerciaux, sur la journée, 7 ou 30 jours, et l'export Excel pour le point d'équipe.

## L'espace d'équipe

Sans espace, tout reste sur l'appareil. Avec l'espace d'équipe, les prospects, les appels et leurs issues, les notes, les qualifications, les coordonnées trouvées, les campagnes, les rendez-vous et l'équipe sont partagés en direct :

- chaque champ garde la modification la plus récente : deux personnes qui changent deux champs de la même fiche gardent toutes les deux leur modification ;
- une entreprise ouverte en mode appel est réservée à son appelant : les autres la voient en cours d'appel et passent à la suivante ;
- hors réseau, tout reste sur l'appareil et part au retour du réseau ;
- le domicile exact d'un commercial reste sur l'appareil où il est saisi : l'équipe n'en voit que la commune.

Le premier membre crée l'espace (il en est l'administrateur) puis envoie le lien d'invitation ; chacun choisit son mot de passe. La base est un projet Supabase : le schéma, les droits d'accès et les fonctions sont dans `serveur/schema.sql`, la fonction de création des comptes et de lecture des agendas publiés dans `serveur/fonctions/compte/index.ts`.

## Utiliser

Ouvrir `index.html` (ou sa version en ligne, installable sur l'écran d'accueil du téléphone), puis importer un ou plusieurs fichiers :

- une liste d'entreprises : au moins un nom et une adresse, une ville ou un code postal ; avec une latitude et une longitude, la carte est immédiate, sinon les adresses sont placées par le géocodage de l'IGN (les communes d'abord, puis chaque adresse en tâche de fond) ;
- un agenda : une date, une heure, l'entreprise ou l'adresse, et le commercial ; ou un agenda Outlook au format .ics ;
- une sauvegarde complète (.json), faite depuis le menu.

Une extraction faite sur le même appareil, par un outil ouvert à la même adresse, est proposée à l'accueil : « Reprendre la dernière extraction ».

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
python3 tests/equipe.py
python3 tests/complements.py
TZ=Europe/Paris node tests/agenda.mjs
```

Les parcours tournent dans Chromium sur ordinateur et sur téléphone, avec les services de l'IGN simulés. `equipe.py` fait travailler deux appareils sur un même espace, avec un faux serveur qui reproduit la base (comptes, fusion champ par champ, tirage dans l'ordre, signal en direct) ; `complements.py` vérifie l'application installable, la sauvegarde et sa restauration, et la reprise d'une extraction ; `agenda.mjs` vérifie la lecture des agendas Outlook (séries anciennes, occurrences déplacées, exclusions).

## Services et licences

- Fonds de carte, géocodage, temps de route et itinéraires : IGN, Géoplateforme (services ouverts, sans clé).
- Espace d'équipe : Supabase (base Postgres, authentification, temps réel, fonction serveur).
- Leaflet 1.9.4 (BSD-2), GSAP 3.15.1 avec CustomEase, DrawSVGPlugin et SplitText (licence standard gratuite de GSAP), passerelle shotcraft (Apache-2.0), police Inter (SIL Open Font License 1.1). Le détail est dans `LICENCES.md`.
