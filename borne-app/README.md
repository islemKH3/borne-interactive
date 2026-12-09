# Borne campus : application (front + back)

Application de borne interactive en mode paysage : identification par carte, emploi du temps, recherche de salle avec itinéraire et plan, salles libres, signalement de problème, paramètres (taille du texte, langue FR/EN/AR avec RTL, contraste élevé, interface abaissée, guidage vocal).

Le QR code de l'itinéraire ouvre sur le téléphone une page qui suit la personne en direct : position (balises RFID), trajet restant, recalcul si un ascenseur tombe en panne. Un cockpit de simulation (`/sim`) pilote l'heure, la carte, les balises et les pannes, sans rien installer de plus.

## Lancer
Depuis le dossier à la racine du projet (celui qui contient `middleware/` et `borne-app/`), pas depuis `borne-app/` :
```
npm run install:all
npm start
```
`npm start` démarre ensemble la borne, le back et le middleware. Lancer seulement `npm run dev` dans `borne-app/` ouvre la borne sans le middleware : aucune adaptation du contexte ne fonctionnerait.
- Borne : http://localhost:5173 (plein écran, F11)
- Supervision : http://localhost:5173/context

Cartes de démonstration : `ETU-001`, `ETU-002` (anglais), `ETU-003` (mobilité réduite), `PRO-001` (prof).
Node 22.13 ou plus récent (SQLite intégré).

## Simulation
Les capteurs sont simulés (`../middleware/scenario.js` et la page `/context`) et alimentent le middleware (`../middleware`) ; la supervision est sur http://localhost:5173/context.

Seules les personnes avec carte sont suivies : un visiteur sans carte reçoit l'itinéraire mais sa position n'est pas mise à jour.

## Ouvrir le trajet sur un vrai téléphone
1. Le PC et le téléphone sont sur le même Wi-Fi.
2. Au premier lancement, Windows demande d'autoriser Node.js : choisir « Réseaux privés ».
3. Sur la borne, ouvrir un itinéraire puis scanner le QR code. Il contient `http://<IP du PC>:5173/m/<session>` ; l'adresse est aussi écrite sous le QR code.
4. Si l'adresse est mauvaise (VPN, carte réseau virtuelle), la forcer :
   - PowerShell : `$env:HOST_IP="192.168.1.20"; npm run dev`
   - cmd : `set HOST_IP=192.168.1.20 && npm run dev`

Sans téléphone : un onglet du navigateur sur `/m/<session>` avec les outils de développement du navigateur (F12, puis Ctrl+Maj+M pour l'affichage mobile).

## Structure
- `server/db.js` : tables users, rooms, seances, facilities, reports, sessions (recréées avec des données de démo à chaque démarrage)
- `server/graph.js` : plan du campus (graphe) et calcul d'itinéraire (option sans escaliers, équipements hors service évités)
- `server/index.js` : API REST (Express), horloge simulée, sessions de trajet et flux temps réel (Server-Sent Events)
- `src/App.jsx` : coque, navigation, paramètres, inactivité (retour accueil après 60 s)
- `src/screens.jsx` : écrans de la borne et page du téléphone (`Trip`) ; `src/i18n.js` : traductions ; `src/styles.css` : styles

## API
Horloge (heure de la borne) :
- `POST /api/now {time:"09:50", speed:30}` fixe l'heure et la fait avancer (`speed` = minutes simulées par minute réelle : 0 figée, 1 temps réel, 60 = une minute par seconde)
- `POST /api/now {speed:60}` ou `{advance:5}` modifient l'heure courante ; `{time:null}` revient à l'heure réelle ; `GET /api/now`

Trajet sur téléphone :
- `POST /api/sessions {to, accessible, lang, cardId}` crée la session (la borne le fait en affichant un itinéraire)
- `POST /api/sessions/:id {accessible, lang}` met à jour les options ; le téléphone suit
- `GET /api/sessions/:id/events` flux temps réel (position, trajet restant, pannes) ; `?phone=1` pour le téléphone
- `POST /api/beacons/:balise/read {cardId}` lecture d'une balise (`A0, A0c, EA, SA, A1c, B0, EB, SB, B1c`) : c'est l'appel qu'enverrait un vrai lecteur RFID

Le reste : `POST /api/login {cardId}`, `GET /api/route?to=B12&accessible=1`, `GET /api/rooms/free`, `POST /api/facilities/EB {status:'out'}`, `GET /api/sim` (état du cockpit), `POST /api/sim/step {session}` (fait avancer le porteur d'une balise).

## Console du navigateur
```
window.borne.set({ fontScale: 1.5, lang: 'ar', contrast: true, low: true, voice: true })
window.borne.login('ETU-003')
window.borne.go('route', { to: 'B12', from: 'find' })
window.borne.setTime('09:50')      // fixe l'heure (figée ; null = heure réelle)
window.borne.logout()
```
