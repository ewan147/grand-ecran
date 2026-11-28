# Grand écran

Regarder un match diffusé sur **Winamax TV** en grand, plus net, avec le son. Usage personnel d'Ewan, sur son PC.

## Lancer

Double-clic sur le raccourci **Grand écran** du bureau (`ouvrir.mjs` : démarre le serveur sans fenêtre s'il ne
tourne pas, puis ouvre la page dans Opera GX). À la main : `node serveur.mjs`, puis http://localhost:4390.

1. La première fois : **Se connecter à Winamax**. Une fenêtre Opera s'ouvre (profil propre au projet,
   `data/profil-opera`) ; tu t'y connectes toi-même, puis tu la fermes.
2. Clique un match **EN DIRECT** dans la liste : le serveur ouvre la page du match dans un Opera robot invisible
   (bureau Windows caché, son coupé), trouve l'adresse de la vidéo (`.m3u8`) tout seul et la passe au lecteur.
3. **Netteté** et **Éclat** règlent l'image ; **Avant | après** coupe l'écran en deux pour comparer.

## Comment ça marche

| Fichier | Rôle |
|---|---|
| `serveur.mjs` | serveur local (127.0.0.1:4390) : liste des matchs, recherche du flux, relais |
| `lib/winamax.mjs` | matchs Winamax TV lus sur la page publique « live » (`PRELOADED_STATE`, `tvChannels = "WINAMAXTV"`) |
| `lib/chasseur.mjs` | ouvre la page du match par CDP, écoute le réseau (iframes comprises), rend l'adresse `.m3u8` |
| `lib/opera.mjs`, `lib/bureau-cache.ps1` | Opera GX robot sur le bureau caché, profil dédié ; port réservé dans le registre partagé `arena-bridge/apps.json` |
| `lib/flux.mjs` | relais du flux pour le lecteur (les serveurs vidéo refusent souvent une lecture directe depuis localhost) |
| `public/index.html` | lecteur : hls.js, agrandissement Lanczos-3 puis renforcement des détails (WebGL2) |

## Limites, à savoir

- **Vidéo protégée contre la copie (DRM)** : refusée, jamais contournée. Le code public de Winamax montre que son
  lecteur sait lire des flux protégés (Widevine, PlayReady, FairPlay) : certains matchs peuvent donc rester illisibles ici.
- Le robot ne clique que sur un bouton dont le texte parle de TV ou de vidéo et qui ne porte aucune cote. Jamais de pari.
- Les conditions de Winamax interdisent probablement ce genre d'automatisation : risque pour le compte, accepté par Ewan.
- Aucune IA dans le rendu : agrandissement et renforcement des détails. Le mode **Carte graphique (RTX)** laisse la
  super-résolution NVIDIA agir sur la vidéo, si elle est activée dans le Panneau de configuration NVIDIA.

## Vérifié (28/11/2026)

- `npm test` : 12 tests verts.
- Chasseur, essai réel : Opera robot caché sur `public/essai-lecteur.html` (flux public de test) → adresse trouvée en 4 s.
- Netteté, mesurée sur la mire (`?essai`) : détails (laplacien moyen) 4,43 en Lanczos seul → 8,87 au réglage par défaut.
- Vrai match Winamax TV en direct, compte connecté : badge « Connecté », vidéo trouvée en 8 s, lue avec le son.
  Meilleure qualité proposée pour ce match : 512×288. Les matchs NFL ne sont pas encore essayés.
