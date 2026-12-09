# Borne interactive publique (sujet 29) : prototype d'IHM pervasive sensible au contexte

Chaîne rendue observable : **capteurs simulés → middleware (interprétation + règles ECA) → adaptation de l'interface de la borne et du téléphone**, avec un back et une base de données séparés.

```
 SIMULATEUR DE CAPTEURS          MIDDLEWARE (3002)                         BORNE (front, 5173)
 - page /context (en direct)  ─►  moteur de contexte + règles R1 à R11  ─►  adaptation visible, explication, annulation
 - npm run demo (automatique)     │  flux d'état en temps réel (SSE)        TÉLÉPHONE (page /m/<session>, via QR code)
                                  └─ REST ─► BACK (3001) + BASE SQLite : profils, séances, lieux, bornes, sessions, itinéraires
```

| Couche | Dossier | Rôle |
|---|---|---|
| Simulateur de capteurs | `middleware/scenario.js` (automatique), `borne-app/src/Context.jsx` (en direct) | produit les événements : présence, comptage, carte NFC, balises RFID, pannes |
| Middleware | `middleware/` (`engine.js`, `rules.js`, `server.js`) | interprète le contexte, applique les règles, diffuse l'état d'interface ; ne parle jamais directement à la base |
| Back + base | `borne-app/server/` | API REST, SQLite (70 utilisateurs, 34 lieux, ~200 séances), sessions de trajet, calcul d'itinéraire, QR code |
| Front | `borne-app/src/` | borne (mode paysage), page du trajet sur téléphone, supervision `/context` |

Seule la **source** du contexte est simulée : le middleware, les règles et l'interface sont ceux d'un système réel.

## Les quatre scénarios

Chaque scénario commence borne éteinte et se termine par une fin de session : la personne s'éloigne, **l'écran de la borne se met en veille** après 6 s, puis le scénario suivant commence.

| # | Scénario | Contexte | Règles | Durée |
|---|---|---|---|---|
| 1 | **Visiteur** : réveil, mode visiteur, recherche de la Scolarité ou de l'Administration, itinéraire et QR code affichés, fin de session et écran/borne en veille | C1, C5, C4 | R1, R9 | ≈ 55 s |
| 2 | **Étudiant en fauteuil** : carte, interface abaissée et texte agrandi, notification de séance, « Itinéraire », scan, guidage, panne de l'ascenseur, trajet recalculé (284 m puis 322 m), fin de session et écran/borne en veille | C5, C3, C4 | R4, R2, R8, R6 | ≈ 80 s |
| 3 | **Étudiant international** : carte, interface en anglais, plus de 5 personnes, express, données masquées, borne libre suggérée, clic « Interface complète » (explication et retour en arrière), fin de session et écran/borne en veille | C5, C2 | R4, R3 | ≈ 60 s |
| 4 | **Défaillant (professeur)** : carte non captée, saisie manuelle du numéro, recherche d'un service, scan, confiance RFID faible, question « Vous êtes bien dans le couloir A ? » avec Oui ou Non **sur le téléphone**, fin de session et écran/borne en veille | C6, C5, C4 | R11, R7 | ≈ 80 s |

Durées programmées, hors attente du scan du QR code et de la réponse à la question (réponse « Oui » supposée immédiate). R8 se déclenche aussi aux balises lues après la réponse dans le scénario 4, sans être la règle illustrée.

**Où s'affichent les messages et questions.** La question de position (R7) s'affiche **uniquement sur le téléphone** (page ouverte par le QR code) : feuille en bas de l'écran, boutons Oui / Non, vibration. La borne n'affiche jamais cette question : sa ligne grise indique seulement « question envoyée sur le téléphone » et la barre « Pourquoi cet affichage ? » explique la situation. Sans téléphone connecté, la question expire au bout de 20 s et aucune adaptation n'est faite (rien n'est supposé).

## Correspondance avec les consignes de soutenance

| Attendu | Où le voir |
|---|---|
| Chaîne donnée → interprétation → règle → effet visible | page `/context` (capteurs bruts, contexte interprété, règles actives, scénario en cours, journal) à côté de la borne ; la ligne grise sous l'en-tête de la borne dit ce qui est détecté |
| Au moins 3 adaptations | interface abaissée (R4), langue (R4), express et masquage (R3), séance en tête (R2), détour (R6) |
| Explication et contrôle utilisateur | scénario 3 : « Pourquoi cet affichage ? » et « Interface complète » ; scénario 4 : confirmation Oui / Non sur le téléphone |
| Scénario dégradé | scénario 4 (lecteur de carte, balise douteuse) ; en commandes supplémentaires : capteur d'affluence, base de données, lecteur RFID |
| État initial identifiable, variation en direct | « Démarrer le scénario » sur `/context` |
| Reproductible, solution de secours | `npm run demo` (interactive) ou `npm run demo:auto` (100 % automatique) rejoue les quatre scénarios (`SERVICE=scolarite npm run demo:auto` : le visiteur du scénario 1 cherche la Scolarité au lieu de l'Administration) |

## 1. Installation (une fois)
Node.js LTS 22.13 ou plus (https://nodejs.org). Récupérer le projet, puis l'installer :
```
git clone https://github.com/islemKH3/borne-interactive
cd borne-interactive
npm run install:all
```
Sous Windows, si PowerShell bloque `npm` : `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`.

## 2. Lancer (une seule commande)
```
npm start
```
Ouvrez deux fenêtres côte à côte : **la borne** http://localhost:5173 (F11, plein écran) et **la supervision** http://localhost:5173/context. Le téléphone doit être sur le même Wi-Fi que l'ordinateur pour le QR code.

**Cartes de démonstration** (saisie manuelle sur la borne ou via `/context`) : `ETU-001` (étudiant), `ETU-002` (anglais), `ETU-003` (mobilité réduite, fauteuil), `PRO-001` (professeur).

## 3. Démonstration en direct
Sur `/context`, la section « Démonstration en direct » liste, pour chaque scénario, des étapes avec leurs boutons : « Démarrer le scénario », puis chaque étape, puis « Fin de session (l'écran s'éteint) ». Les actions de l'utilisateur (clic sur Itinéraire, scan, réponse Oui/Non, « Interface complète ») peuvent aussi être faites directement sur la borne et le téléphone. D'autres commandes (changement de salle, pannes du capteur d'affluence, de la base de données ou du lecteur RFID) sont en bas de page.

## 4. Démonstration interactive (`npm run demo`) : la démo de soutenance
```
npm start        (un terminal : borne, back et middleware)
npm run demo     (un second terminal)
```
Ouvrez la borne (http://localhost:5173) et `/context` côte à côte, puis lancez `npm run demo` : **aucun réglage**. Les capteurs sont simulés tout seuls, en temps réel (présence, carte NFC, panne du lecteur de carte, affluence, balises RFID qui suivent la personne, absence = veille). La démonstration **attend vos vrais clics** sur la borne et le scan du QR code, sans limite de temps. La consigne « À vous : … » s'affiche dans le terminal et en orange sur `/context`.

| Scénario | Automatique (capteurs) | La démonstration attend… |
|---|---|---|
| 1 Visiteur | présence, réveil, mode visiteur | « Trouver une salle », la Scolarité ou l'Administration, « Itinéraire » |
| 2 Fauteuil | présence, carte, interface abaissée, notification de séance ; après le scan : balises RFID, panne de l'ascenseur B, recalcul | « Itinéraire », puis le **scan du QR code** avec le téléphone |
| 3 International | présence, carte, affluence 2, 4, 6, 7, 7 : express, masquage, borne libre suggérée | « Interface complète » |
| 4 Défaillant | présence, lecteur de carte en panne, carte non lue ; après le scan : balise douteuse puis balises suivantes | la **saisie manuelle** du numéro (PRO-001), « Trouver une salle » + service + « Itinéraire », le scan, puis **Oui / Non sur le téléphone** |

Dès qu'un clic attendu est reconnu, la borne reste affichée 3 s au plus, puis la personne s'éloigne : **l'écran se met en veille** (fin de session). Après le scan du QR code, la borne se met en veille mais **le trajet continue sur le téléphone** (balises RFID, panne d'ascenseur, question de position). À l'arrivée, la démonstration enchaîne seule sur le scénario suivant, puis se termine après le scénario 4. Le middleware reconnaît les clics grâce à l'événement `view`, envoyé par la borne à chaque changement d'écran. Variable : `TIME_SCALE` (vitesse des capteurs, tests).

### Plan B : démonstration 100 % automatique (`npm run demo:auto`)
Rejoue les quatre scénarios sans aucune intervention (le simulateur joue aussi les clics), durée programmée 4 min 35 s : 55 s + 80 s + 60 s + 80 s. Dans les scénarios 2 et 4, il attend tout de même le scan du QR code sur le téléphone, et dans le scénario 4 la réponse à la question de position (au plus 20 s). Variables : `EVERY_MS` (rythme des balises), `TIME_SCALE`, `SERVICE=scolarite` (scénario 1), `NO_PHONE=1` (tests).

## 5. Commandes et variables du simulateur de capteurs
Chaque capteur envoie un événement JSON à `POST http://localhost:3002/event` :

| Événement | Capteur réel équivalent | Valeurs |
|---|---|---|
| `{type:'presence', distance}` | capteur de distance (ultrason, radar) | mètres ; moins de 2 m pendant 3 s : réveil ; 6 s sans présence : veille (compressé de 1 minute) |
| `{type:'crowd', count}` | comptage de personnes anonyme | nombre ; moyenne sur 3 mesures, seuil 5 (monte) et 3 (redescend) |
| `{type:'card', cardId, manual?}` | lecteur NFC ou saisie manuelle | `ETU-001` à `ETU-060`, `PRO-001` à `PRO-010` |
| `{type:'position', node, confidence, cardId}` | lecteurs RFID des halls et couloirs | balise (A0, A0c, P, B0, B0c, C0, B1c, C1c, C2c…), confiance de 0 à 1 (sous 0,5 : confirmation) |
| `{type:'facility', id, status}` | supervision technique | EA, EB, SA, SB ; `ok` ou `out` |
| `{type:'fault', target, on}` | supervision des sources | `nfc`, `crowd`, `db`, `rfid` |
| `{type:'room_change', subject, room_id, room_name}` | système d'emploi du temps | séance déplacée |
| `{type:'user', action}` | action sur l'écran | `full_interface`, `confirm_position`, `reject_position` (réponses données sur le téléphone), `reset_settings` |
| `{type:'navigate', view, q?, to?}` | clic simulé de l'utilisateur | `find` (recherche) ou `route` (itinéraire vers une salle) |
| `{type:'scenario', name}`, `{type:'hint', text}`, `{type:'view', name, to}`, `{type:'reset'}` | pilotage de la démonstration (consigne affichée sur `/context`, vue ouverte sur la borne) | étiquette du scénario ; état initial (10:05, équipements en service) |

L'heure simulée est celle du back (`POST /api/now {time, speed}`) ; le middleware la relit chaque seconde, ainsi que l'état des équipements (un signalement fait à la borne arrive donc aussi au middleware).

## 6. Règles d'adaptation (ECA)

| Règle | Contexte | Événement et condition | Action | Initiative |
|---|---|---|---|---|
| R1 | C1 présence | distance < 2 m pendant 3 s | réveil de la borne | système |
| R5 | C1 | aucune présence pendant 6 s | veille (écran éteint), session et réglages effacés | système |
| R3 | C2 affluence | moyenne ≥ 5 (hystérésis à 3), pas d'annulation | express, données masquées, redirection | mixte (annulable) |
| R2 | C3 séance | séance dans 15 min ou en cours | notification en tête | système |
| R10 | C3 | séance déplacée | bandeau, nouvelle salle | système |
| R4 | C5 profil | carte lue | langue, texte ×1,25, interface abaissée si besoin | système (réversible) |
| R9 | C5 | présence sans carte | interface standard, choix de la langue | système |
| R6 | C4 orientation | équipement hors service | alerte, trajets recalculés | système |
| R7 | C4 | balise de confiance < 0,5 | question « Vous êtes bien dans … ? » Oui / Non **sur le téléphone**, sans réponse 20 s : rien | mixte |
| R8 | C4 | balise lue, confiance suffisante | trajet mis à jour sur le téléphone | système |
| R11 | C6 fiabilité | lecteur de carte, capteur d'affluence, base ou lecteur RFID indisponible | mode dégradé, pas d'adaptation sur cette donnée, bandeau ; saisie manuelle de la carte possible | système |

Priorités : veille (R5) au-dessus de tout ; contexte douteux (R7) puis défaillance (R11) avant les adaptations ; accessibilité (R4) appliquée avant le mode express (R3).

## 7. Campus
Trois bâtiments (A, B, C) sur trois niveaux, 34 lieux. Borne (Hall A) vers la salle C21/C22 (bâtiment C, étage 2) : 284 m sans escaliers, 322 m si l'ascenseur B est en panne ; vers l'Administration ou la Bibliothèque (bâtiment B) : 170 m ; vers la Scolarité (couloir A, rez-de-chaussée) : 30 m.

## 8. Tests
```
npm test
```
Attendu : `engine.test.js : 61 vérifications ok` (chaque contexte et chaque règle : veille, réveil, profil, séance, changement de salle, affluence avec hystérésis, redirection, confiance des balises, pannes, lecteur de carte en panne et saisie manuelle, question de position toujours adressée au téléphone, fin de session).

## 9. Mesures pour l'évaluation
Chaque événement reçu par le middleware est enregistré avec son délai de traitement : http://localhost:3001/api/metrics (nombre, délai moyen et maximal par type), `/api/events`, `/api/stats`. Le journal des règles est sur `/context`. La base est recréée à chaque démarrage (les journaux ne sont pas conservés d'une exécution à l'autre).

## 10. Limites et perspectives
Capteurs entièrement simulés ; un seul écran de borne ; plan du campus simplifié (16 points) ; pas de reconnaissance vocale. Avec de vrais capteurs, seul le simulateur serait remplacé : ils enverraient les mêmes événements au middleware (par exemple via MQTT).

## 11. Problèmes fréquents

| Symptôme | Cause et solution |
|---|---|
| La borne reste noire | elle est en veille : étape « Démarrer le scénario » sur `/context`, ou toucher l'écran |
| `/context` : « Middleware injoignable » | lancer `npm start` |
| Aucune adaptation sur la borne | le middleware n'est pas lancé |
| La démonstration attend | elle attend votre clic ou le scan du QR code (consigne « À vous » sur `/context`) : la borne doit être ouverte dans le navigateur ; l'itinéraire doit être affiché pour scanner |
| La question de position n'apparaît pas | elle est envoyée sur le téléphone : scanner d'abord le QR code pour ouvrir le trajet (elle n'est jamais affichée sur la borne) |
| Le téléphone n'ouvre pas la page | même Wi-Fi, pare-feu Windows (autoriser Node.js sur réseau privé) |
| `node:sqlite` introuvable | Node trop ancien : installer la version LTS récente |

## 12. Dépôt Git
```
git init
git add .
git commit -m "Borne interactive : middleware, simulateur de capteurs, scénarios"
```
Puis créer un dépôt public vide sur https://github.com et suivre les deux lignes « push an existing repository ».
