# FPS OPPS

FPS multijoueur jouable à **2 dans le navigateur**, avec un style inspiré de Warzone :

- **3 manches** de **3 minutes**, sur 3 maps tirées au sort parmi 4 (usine, village, bunker et **la maison sombre** : grand plan de pièces et de couloirs, éclairé seulement par quelques lampes).
- **Armes cachées** dans la map : pistolet de départ, puis SMG, fusil à pompe ou sniper à ramasser (touche **E**).
- **Goulag** : quand tu te fais éliminer, tu es envoyé avec ton tueur dans une petite arène 1 contre 1. Le gagnant revient sur la carte.
- **Tableau final** à la fin des 3 manches, avec le vainqueur.
- **Chat écrit** entre les deux joueurs.
- **Lien à partager** : crée une partie, copie le lien, ton ami le colle et rejoint.

## Lancer le jeu

Prérequis : [Node.js](https://nodejs.org) 18 ou plus récent.

```bash
npm install
npm start
```

Puis ouvre <http://localhost:3000>, clique sur **Créer une partie** et copie le lien du salon.

### Jouer à deux

- **Sur le même réseau Wi‑Fi** : ton ami ouvre `http://IP_DE_TON_PC:3000/?room=CODE` (remplace par ton IP locale et le code du salon).
- **Sur internet (recommandé)** : le jeu se met en ligne avec Render, grâce au fichier `render.yaml` :
  1. Crée un compte sur [render.com](https://render.com) et connecte ton GitHub.
  2. **New → Blueprint**, choisis le dépôt `fpsopps`, puis **Apply**.
  3. Au bout de quelques minutes tu obtiens une adresse `https://fpsopps.onrender.com` (ou similaire).
  4. Crée une partie, copie le lien du salon et envoie-le à ton ami : il s'ouvre directement dans le navigateur, sans rien installer.

  Remarque : l'offre gratuite de Render met le serveur en veille après un moment sans activité. La première connexion peut alors prendre une cinquantaine de secondes.
- **Autre hébergeur** : tout hébergeur qui lance Node 18+ avec WebSocket convient (Railway, Fly.io…). Le serveur écoute sur le port défini par la variable `PORT`.

## Commandes

| Action | Touche |
| --- | --- |
| Avancer / reculer / côtés | W A S D (sur un clavier AZERTY, ce sont les touches Z Q S D, à la même position) |
| Sauter | Espace |
| Sprint | Maj |
| Tirer | Clic gauche (maintenir pour les armes automatiques) |
| Recharger | R |
| Ramasser une arme cachée | E |
| Changer d'arme | 1 (principale) / 2 (pistolet) |
| Chat | T ou Entrée (Entrée pour envoyer, Échap pour annuler) |

## Règles

- Chaque manche commence sur une map différente, avec le pistolet seulement, à un point de départ aléatoire.
- Un tir touche un adversaire : les dégâts sont calculés par le serveur. Un joueur à 0 PV est éliminé : son tueur gagne un point, et les deux joueurs vont en goulag.
- Le duel goulag dure 45 secondes au maximum. Le vainqueur revient sur la carte. Un duel gagné ne compte pas comme élimination, il est affiché à part.
- Une arme ramassée est indisponible pendant 40 secondes.
- Le score final est le nombre d'éliminations sur les 3 manches. En cas d'égalité, la partie est nulle.
- Si un joueur quitte la partie en cours, le salon revient au lobby.

## Structure

```
render.yaml        Configuration de déploiement en ligne (Render)
server.js           Serveur HTTP + WebSocket : salons, manches, dégâts, goulag, armes, chat
shared/maps.js      Armes, maps (boîtes, points de départ, armes cachées) et goulag
public/index.html   Interface : menu, salon, HUD, tableau de fin
public/game.js      Client Three.js : rendu, déplacements, tirs, collisions, messages
```

Pour ajouter une map : ajoute une entrée dans `MAPS` (`shared/maps.js`) avec ses boîtes, ses `spawns` et ses `weapons`, et au moins 2 points de départ. Il y a une manche par map, donc le nombre de manches suit automatiquement le nombre de maps.

## Limites connues (v0.1)

- Les déplacements sont désormais filtrés côté serveur (vitesse maximale, téléportations, limites de carte et collisions simples). Les tirs sont recalculés côté serveur avec cadence, portée, angle et ligne de vue. Ce n'est pas encore un anti-triche complet : la simulation physique et les munitions ne sont pas entièrement autoritaires.
- Les tirs et rechargements disposent maintenant de sons synthétisés dans le navigateur, avec recul visuel et flash de bouche. Les joueurs et armes restent des modèles procéduraux simples : les modèles GLTF, les animations de personnages et le sound design avancé restent à intégrer.
- Pas encore de mode bot solo.

## Idées pour la suite

- Sons et effets de tir, animations.
- Vérification côté serveur des positions et des tirs.
- Armes et perks supplémentaires, un vrai loadout au début de chaque manche.
- Modèles 3D (GLTF) pour les personnages et les armes.


## Mise à jour mobile et carte CELLULE9A

- Commandes tactiles : joystick de déplacement, glissement pour orienter la caméra, tir, saut, rechargement et ramassage.
- Interface HUD adaptée aux petits écrans.
- Rendu mobile allégé (anticrénelage désactivé et résolution réduite).
- Nouvelle carte « Complexe CELLULE9A » : bureaux, cloisons, classeurs, écrans, panneaux d'affichage, portes de service et éclairage froid.
- La carte reste générée en 3D dans Three.js ; les éléments décoratifs sont procéduraux et ne sont pas encore des assets GLTF photoréalistes.

## Crédits des modèles

- `public/models/Soldier.glb` : personnage d'exemple de three.js (licence MIT, voir `public/models/LICENSE-three.txt`).

## Hébergement : Cloudflare (serveur) + GitHub Pages (jeu)

Le jeu a deux morceaux : le **serveur de partie** (Cloudflare Worker + Durable Object, `worker.js`) et le **client** (fichiers statiques dans `docs/`, servis par GitHub Pages).

1. Déployer le serveur (une fois, depuis la racine du dépôt) :
   ```
   npx wrangler login
   npx wrangler deploy
   ```
   Wrangler affiche une adresse du type `https://fpsopps-realtime.<ton-sous-domaine>.workers.dev`.
2. Dans `public/config.js`, mettre `window.FPS_SERVER = 'wss://fpsopps-realtime.<ton-sous-domaine>.workers.dev/ws';`
3. Générer le client : `npm run pages` (crée `docs/`), puis commit et push.
4. Sur GitHub : Settings → Pages → Deploy from a branch → `main` / `/docs`.

Le jeu est alors joignable à `https://<ton-compte>.github.io/fpsopps/`.

En local : `npm install` puis `npm start`, et ouvrir `http://localhost:3000` (le serveur Node utilise la même logique, `shared/game-core.js`).
