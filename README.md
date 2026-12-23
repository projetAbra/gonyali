# Gonyali by Serhat

Pensé et conçu par **Serhat ERKUL**.

Gonyali organise la prospection d'une équipe commerciale à partir de n'importe quel export Excel ou CSV d'entreprises, partout en France :

- **Aujourd'hui** : la page qui s'ouvre le matin, selon ce que chacun fait. L'encadrement y voit le mois face à l'objectif et là où il finira, chaque agence, et ce qui mérite un coup d'œil (un métier porteur qu'on n'a pas fini d'appeler, un rythme qui baisse, une campagne qui s'épuise, des rappels en retard, des numéros qui ne répondent jamais), chaque constat avec son geste, et la journée en étapes numérotées (rappeler, confirmer, noter, relancer). Tant que personne n'a appelé, elle dit par où commencer : la campagne qui attend, qui inviter, l'objectif à fixer. Un téléprospecteur y trouve sa file et l'heure qui lui est favorable ; un commercial, son prochain rendez-vous et l'heure du départ.
- **Prospects** : chaque entreprise sur une carte, une priorité calculée (récence, enseigne, salariés, local ouvert, téléphone connu, puis ce que les appels de l'équipe ont appris), des zones au rayon, au temps de route ou au lasso, la carte en densité (des hexagones, qu'un clic transforme en zone de travail), des filtres, des secteurs équilibrés. La fiche s'ouvre à côté de la liste, sans la quitter : où l'on en est (appelé, joint, rendez-vous, rencontré, client), la prochaine chose à faire, toute l'histoire dans l'ordre, et les échanges entre collègues à son sujet. Elle dit pourquoi l'appeler, à quel moment, et quel créneau lui proposer ; elle se complète avec l'annuaire public des entreprises (dirigeants, forme, effectif, chiffre publié). Un numéro ou un mail introuvable se cherche en un geste (Google, Pages Jaunes, Google Maps, le dirigeant) et se colle dans la fiche : seul le numéro est gardé. Sur grand écran, un tableau cherche, filtre par statut, trie, coche et traite les prospects par lots (attribuer, ajouter à une campagne, changer le statut, exporter). La recherche comprend une phrase (« boulangeries Caen moins de 6 mois avec téléphone ») ; une sélection s'enregistre comme vue, pour soi ou pour son équipe ; un prospect s'attribue à quelqu'un.
- **Phoning** : des campagnes tirées de la sélection, réparties entre les appelants (par zone, à part égale ou en file partagée), un script d'appel personnalisé, des questions de qualification et les objections du métier avec leur réponse (chacune notée avec l'appel, son taux de rendez-vous suivi dans la campagne et le pilotage), le mode appel un prospect à la fois, les rappels à la date et à l'heure prévues, l'annulation d'une issue notée par erreur, l'objectif d'appels du jour. La file met devant les métiers qui répondent à cette heure-ci ; une entreprise restée sans réponse ne revient pas le même jour.
- **Agenda** : les rendez-vous de chaque commercial ou de toute l'équipe, au jour, à la semaine heure par heure, en liste par état (à confirmer, à noter, devis, à relancer, vendu), et en affaires, de la visite à la signature, avec les montants ; une carte glissée d'une colonne à l'autre note le résultat. Un rendez-vous se suit en trois questions : a-t-il eu lieu, qu'a-t-il donné, était-il bien qualifié ; reporté, il redevient à saisir dans le CRM. La route de la journée et ses temps de trajet, les créneaux libres, les prospects à voir en passant, une tournée de prospection pour un jour vide, le meilleur ordre des visites autour des rendez-vous fixes, Google Maps, Waze ou Plans pour y aller. Sur le téléphone, « Autour de moi » montre les prospects à voir d'ici et note chaque visite en un geste ; la position reste sur l'appareil. Les rendez-vous pris au phoning partent avec leur passation au commercial (interlocuteur, besoin, points d'attention, objections levées) et se copient pour le CRM selon un modèle que la direction règle pour toute l'équipe ; après le rendez-vous, le commercial dit s'il était bien qualifié, et le pilotage le rapporte à chaque appelant ; l'agenda Outlook de chaque commercial (fichier .ics ou lien publié) arrive dans Gonyali et reconnaît ceux déjà saisis. La veille, la confirmation au client part par SMS ou par mail ; après le rendez-vous, son résultat (vendu, devis, à relancer) et les relances.
- **Pilotage** : en pleine largeur, le mois face à l'objectif et sa projection, les appels, joints, rendez-vous et ventes face à la période d'avant, le jour par jour, ce qui marche (par métier, ancienneté, effectif, heure, essai), les heures où l'on joint, le rythme de chaque appelant, les résultats des commerciaux, les campagnes, la qualité des rendez-vous et les objections, sur la journée, 7, 30 ou 90 jours, un mois choisi ou entre deux dates, pour l'équipe ou pour une personne, le chemin du premier appel à la vente avec la part et le délai de chaque étape, et l'export Excel pour le point d'équipe. Chaque graphique a son tableau.
- **Messages et notifications** : un fil pour toute la BU, un par équipe, un par entreprise. Une notification prévient d'un rendez-vous pris pour soi, du retour d'un commercial, d'un devis ou d'une vente sortis d'un de ses rendez-vous, d'une campagne ou de prospects confiés. Tout membre de l'espace peut retrouver ce qui s'écrit : ce n'est pas une messagerie privée.
- **Créations récentes** : toutes les entreprises actives de France créées depuis moins de deux ans, sur la carte, remises à jour tous les quinze jours. Les nouvelles de la dernière mise à jour portent une étincelle. Une entreprise, celles de l'écran ou celles d'une zone tracée s'ajoutent aux prospects.

## Ce que l'outil apprend

Les conseils viennent des appels de l'équipe, comptés sur l'appareil : aucun service extérieur, aucune boîte noire (`src/js/05e-intelligence.js`).

- En dessous de 150 appels et de 10 rendez-vous, rien ne change : les règles de départ s'appliquent seules, et l'outil le dit. Ensuite, la priorité se corrige peu à peu.
- Un groupe (un métier, une ancienneté, une heure) ne pèse que dans la mesure où les appels montrent de vraies différences : quand elles ne dépassent pas ce que donnerait un tirage au sort, tout reste à la moyenne.
- Un écart ne s'écrit que si le hasard l'expliquerait moins d'une fois sur vingt, en tenant compte du nombre de groupes comparés. Sinon l'outil écrit qu'il n'y a pas d'écart net, y compris entre les personnes.
- Les phrases donnent les taux constatés et le nombre d'appels, jamais une note calculée.
- La projection de fin de mois suit les vingt derniers jours ouvrés, jours fériés compris, et donne une fourchette tenue au moins huit fois sur dix.

`tests/calculs.mjs` confronte chacune de ces règles à des résultats connus et à des milliers de tirages au hasard.

## Réservé aux membres

Sans compte, Gonyali ne montre que sa page de présentation. On entre avec un lien d'invitation ; la création d'un nouvel espace est refusée par le serveur dès qu'il en existe un (une première installation se fait à l'adresse `#creer-espace`). Le code du site est public, les données non : le serveur ne donne l'espace d'équipe et les créations récentes qu'à un membre connecté. Un membre retiré de l'espace perd l'accès, et les données sont effacées de son appareil à la prochaine synchronisation.

## Les créations récentes

Les données viennent de la base Sirene de l'Insee (Licence Ouverte 2.0) : le stock mensuel des unités légales et des établissements, et la géolocalisation des établissements. Sont gardés les établissements actifs et diffusibles des entreprises actives créées depuis moins de deux ans ; les entreprises qui ont exercé leur droit d'opposition (diffusion partielle) n'y sont pas. Les profils qui n'achètent presque jamais d'abonnement (SCI, holdings, associations, production d'électricité, coursiers et vente à domicile, sauf s'ils emploient) sont marqués et masqués par défaut, et une adresse partagée par au moins dix jeunes entreprises est marquée comme domiciliation.

`outils/creations/construire.py` fait le travail, et `.github/workflows/creations.yml` le lance le 2 et le 16 de chaque mois :

- le 2, le stock du mois est paru : passage complet. Une adresse sans position de l'Insee est géocodée par la Géoplateforme de l'IGN, sinon placée au centre de sa commune ;
- le 16, les créations, fermetures et changements des quinze derniers jours viennent de l'API Sirene, si le secret `INSEE_CLE` du dépôt contient une clé de l'API Sirene (compte gratuit sur portail-api.insee.fr). Sans clé, la mise à jour suivante attend le stock du mois ;
- une entreprise est « nouvelle » quand elle est arrivée depuis l'édition précédente ;
- la comparaison avec l'édition précédente donne des signaux, gardés six mois : un déménagement (un nouvel établissement remplace un ancien, fermé), un établissement de plus, des premiers salariés. Sur la carte, un anneau bleu ; dans la fiche, la date de la mise à jour qui l'a vu ; dans la priorité d'un prospect, quelques points de plus ;
- l'édition est découpée en tuiles (au plus 3 000 entreprises chacune) et déposée dans un coffre privé (Supabase Storage), que seuls les membres lisent. La tâche programmée s'y identifie avec le jeton signé de GitHub Actions (`outils/creations/coffre.py`, `serveur/fonctions/coffre`) : aucun secret à poser. L'édition précédente est gardée, les autres sont supprimées ;
- le site est publié par GitHub Actions, sans aucune donnée. Réglage nécessaire une fois : Settings, Pages, Source, « GitHub Actions ».

`outils/creations/coordonnees.py` ajoute les téléphones, mails et sites, d'après des sources gratuites et réutilisables : Overture Maps (lieux de Meta, Microsoft, Foursquare), OpenStreetMap, liste RGE de l'ADEME, Agence Bio, FINESS, annuaire des diagnostiqueurs. Le rapprochement se fait par SIRET, sinon par le nom et l'endroit (jamais sur des mots de métier seuls), sinon par le code postal pour les fichiers sans position. Un commerce du même métier à la même adresse, sous un autre nom, est souvent l'exploitant précédent : sa ligne fixe est montrée à part, « à vérifier », et ne compte pas comme un numéro trouvé. Pour les entreprises encore sans numéro, le programme lit leur site (domaine déjà connu, ou nom de domaine en .fr à son nom, d'après la liste publique de l'Afnic), en respectant `robots.txt` ; un site deviné n'est retenu que si le SIREN de l'entreprise y est écrit. Ce qui a été lu est gardé dans `etat/sites.json.gz` et relu après deux mois.

Pages Jaunes et Google Maps n'y sont pas : leurs conditions interdisent d'en extraire une base. Une entreprise qui demande le retrait de ses coordonnées : son SIREN dans `outils/creations/retraits.txt`, effectif à l'édition suivante.

Depuis la bascule de janvier 2027 vers la NAF 2025, les codes d'activité sont ramenés au code NAF 2008 le plus fréquent, d'après la table que la chaîne tire des fichiers qui portaient les deux codes : les libellés et les profils écartés restent justes.

## L'espace d'équipe

Les prospects, les appels et leurs issues, les notes, les qualifications, les coordonnées trouvées, les campagnes, les rendez-vous et l'équipe sont partagés en direct :

- chaque champ garde la modification la plus récente : deux personnes qui changent deux champs de la même fiche gardent toutes les deux leur modification ;
- une entreprise ouverte en mode appel est réservée à son appelant : les autres la voient en cours d'appel et passent à la suivante ;
- hors réseau, tout reste sur l'appareil et part au retour du réseau ;
- le domicile exact d'un commercial reste sur l'appareil où il est saisi : l'équipe n'en voit que la commune.

Le premier membre crée l'espace (il en est l'administrateur et le directeur BU) puis envoie le lien d'invitation ; chacun choisit son mot de passe et son poste. La base est un projet Supabase : le schéma, les droits d'accès et les fonctions sont dans `serveur/schema.sql` (les évolutions dans `serveur/migrations/`), la fonction de création des comptes et de lecture des agendas publiés dans `serveur/fonctions/compte/index.ts`.

### Postes, régions et équipes

Un espace sert toute une BU : tout le monde partage la même base (un rendez-vous posé par la TMK arrive chez n'importe quel IC), et l'organisation découpe les droits et les vues.

- Huit postes : directeur BU, directeur régional, manager commercial, IC terrain, manager VAD, IC VAD, manager TMK, téléprospecteur. Un poste de terrain, de VAD ou d'appel s'applique dès qu'on le choisit ; un poste d'encadrement attend la confirmation de qui le gère.
- Des régions, et des équipes rangées dans une région ou rattachées à toute la BU. Chaque membre est dans une équipe ; le lien d'invitation d'une équipe y fait entrer en arrivant.
- La direction BU (administrateur ou directeur BU) règle tout l'espace ; un directeur régional les équipes de ses régions, leurs membres et ceux qui n'ont pas encore d'équipe ; un manager son équipe. Les IC et les téléprospecteurs appellent, prennent les rendez-vous et suivent leurs propres chiffres.
- Une même personne cumule des missions : un directeur BU qui dirige aussi deux régions et manage deux agences, un manager qui a deux équipes, un IC à qui l'on confie une région. Ce qu'elle gère est la réunion de ses missions ; son périmètre propose « Mes régions » et « Mes équipes ». La direction BU confie toutes les missions (les siennes comprises), un directeur régional celles des équipes de ses régions.
- Les campagnes, objectifs, territoires, réglages et vues partagées portent l'équipe qu'ils concernent : seul qui gère cette équipe peut les modifier. Le serveur refuse le reste, quoi que l'appareil envoie.
- Le phoning, l'agenda et le pilotage de l'encadrement suivent un périmètre : toute la BU, une région ou une équipe, selon le niveau.
- Chaque agence a un périmètre géographique : un temps de route ou un rayon autour de son adresse, des départements, ou une zone tracée sur la carte. La sélection de ses membres le suit ; la direction BU voit toute la BU (la carte s'ouvre sur la France), la répartition par agence et ce qu'aucun périmètre ne couvre. Le contour d'un temps de route est calculé une fois par l'IGN et partagé avec l'équipe.
- L'administrateur renomme l'espace depuis sa fenêtre.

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
python3 tests/organisation.py
python3 tests/perimetres.py
python3 tests/prospects_plus.py
python3 tests/appels_pro.py
python3 tests/serveur.py
python3 tests/complements.py
python3 tests/intelligence.py
python3 tests/bureau.py
TZ=Europe/Paris node tests/agenda.mjs
TZ=Europe/Paris node tests/calculs.mjs
python3 tests/creations_chaine.py
python3 tests/creations_carte.py
```

Les parcours tournent dans Chromium sur ordinateur et sur téléphone, avec les services de l'IGN simulés. `acces.py` vérifie qu'un visiteur ne voit que la présentation et ne demande aucune donnée, qu'un second espace est refusé et qu'une session coupée ferme l'outil. `equipe.py` fait travailler deux appareils sur un même espace, avec un faux serveur qui reproduit la base (comptes, fusion champ par champ, tirage dans l'ordre, signal en direct, postes et organisation) ; `organisation.py` fait travailler la direction BU, un directeur régional, un manager et un IC arrivé par le lien de son équipe ; `perimetres.py` donne un périmètre à deux agences et vérifie la sélection de la direction, d'un IC et d'une manager, le contour calculé pour un périmètre posé dans la base, le nom de l'espace ; `appels_pro.py` fait noter des objections pendant l'appel, prendre un rendez-vous avec sa passation, régler la copie CRM par la direction et donner le retour du commercial ; `prospects_plus.py` vérifie la recherche en phrase, les vues enregistrées, le tableau et le défilement de la liste ; `serveur.py` charge `serveur/schema.sql` dans un PostgreSQL jetable et vérifie les droits de chaque niveau, missions cumulées comprises ; `complements.py` vérifie l'application installable, la sauvegarde et sa restauration, et la reprise d'une extraction ; `agenda.mjs` vérifie la lecture des agendas Outlook (séries anciennes, occurrences déplacées, exclusions) ; `intelligence.py` ouvre l'outil sur une équipe fictive de neuf personnes et 2 270 prospects (`jeu_demo.py`) et recompte chaque chiffre de la page du jour, du pilotage et de la densité, puis note une visite au téléphone et remet une journée dans l'ordre ; `bureau.py`, sur la même équipe, vérifie le menu, la fiche ouverte à côté de la liste, sa prochaine action et son histoire, la semaine, la liste et les affaires, un rendez-vous noté puis reporté, les messages et les notifications entre trois appareils, le pilotage d'un mois ou entre deux dates, et les premiers jours d'un espace où personne n'a encore appelé ; `calculs.mjs` vérifie le calendrier, la projection, l'apprentissage et l'ordre des visites sans ouvrir l'écran ; `creations_chaine.py` fait tourner la chaîne des créations sur des fichiers fictifs au schéma de l'Insee (trois éditions), `coordonnees.py` vérifie les numéros qui doivent se rapprocher et ceux qui ne doivent pas, et `creations_carte.py` en affiche le résultat dans la carte, sur ordinateur et sur téléphone.

## Services et licences

- Fonds de carte, géocodage, temps de route et itinéraires : IGN, Géoplateforme (services ouverts, sans clé).
- Fiche complétée : API Recherche d'entreprises (annuaire-entreprises.data.gouv.fr), service public sans clé.
- Espace d'équipe : Supabase (base Postgres, authentification, temps réel, fonction serveur).
- Créations récentes : Insee, base Sirene des entreprises et de leurs établissements, et géolocalisation des établissements (Licence Ouverte 2.0) ; géocodage des adresses restantes par la Géoplateforme de l'IGN.
- Coordonnées des créations : © les contributeurs d'OpenStreetMap (ODbL 1.0, extraits de Geofabrik) ; Overture Maps Foundation (CDLA Permissive 2.0, Apache 2.0 pour Foursquare, CC0 pour AllThePlaces) ; ADEME, Agence Bio, FINESS, annuaire des diagnostiqueurs (Licence Ouverte) ; noms de domaine en .fr : Afnic.
- Leaflet 1.9.4 (BSD-2), GSAP 3.15.1 avec CustomEase, DrawSVGPlugin et SplitText (licence standard gratuite de GSAP), passerelle shotcraft (Apache-2.0), police Inter (SIL Open Font License 1.1). Le détail est dans `LICENCES.md`.
