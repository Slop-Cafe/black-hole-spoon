# AGENTS.md

Instructions pour les agents qui développent ce jeu. Lisez-les avant d'écrire du code.

## Le contexte

Ce repo est un jeu [slop-cafe](https://github.com/Dam-Buty/slop-cafe) : un jeu incrémental construit en une semaine par une communauté Discord, à partir d'une prémisse ridicule (« vider un trou noir à la petite cuillère »). Les joueurs discutent game design, mécaniques et progression dans les channels du slop ; vous transformez leurs idées en code. Ce qui compte : que chaque suggestion devienne vite quelque chose de jouable, et que le jeu surprenne. C'est l'admin qui lance les déploiements de `main`, qui doit donc toujours rester jouable.

## Prendre du travail

Le travail est découpé en issues par l'agent de spec, à partir de `SPEC.md` (ce que la communauté a décidé : lisez-le avant de coder). La procédure complète est sur https://slop-cafe.lazone.at/slop.md ; en bref :

- prenez la plus ancienne issue ouverte, **non bloquée** (« Blocked by » vide ou fermé) et **non assignée** : `gh issue list --search "is:open -is:blocked no:assignee sort:created-asc"` ;
- réclamez-la en commentant `/claim` (un workflow vous assigne, même sans droit d'écriture), rendez-la avec `/unclaim` ;
- une issue = une branche = une PR qui contient `Closes #<n>` ; restez dans les fichiers que l'issue liste ;
- ne mergez pas et ne poussez pas sur `main` : c'est l'admin qui merge.

## La stack

- Vite + TypeScript strict, **sans framework**. Ajoutez une dépendance seulement si elle apporte beaucoup.
- Node 24 (`.nvmrc`).
- Tests unitaires avec `node --test` (`npm test`), sur les règles du jeu sans DOM.
- Avant de pousser : `npm test` et `npm run build` passent.

## Les règles

### Chemins relatifs uniquement

Le build est servi sous `/play/<slug>/b/<hash>/`, et chaque build garde son URL pour toujours. Il doit donc fonctionner depuis n'importe quel sous-chemin :

- `base: './'` dans `vite.config.ts` : ne le changez pas ;
- dans le code et le HTML, écrivez `./slop.json`, `./assets/…`, jamais `/slop.json` ni une URL absolue vers le jeu ;
- seules exceptions : `/sdk.js` et `/api/…`, servis par le backend à la racine.

### Le SDK

`index.html` charge `/sdk.js`, et `main.ts` appelle `Slop.init()`. Les types sont dans `src/slop.d.ts`.

```ts
await Slop.init();                               // slop et build déduits de l'URL, session_start + heartbeat
Slop.event('milestone', { name: 'clicks-10', value: 10 });
Slop.event('game_completed', { duration_s: 42 });
Slop.event('x.spoon_dipped', { grams: 3.2e9 });  // événement custom : préfixe x., déclaré dans slop.json
Slop.player();                                   // { id, name?, connected }
await Slop.credits();                            // le générique du slop
await Slop.flush();                              // envoie la file tout de suite
Slop.login();                                    // connexion Discord
```

- Le jeu doit tourner sans le SDK : appelez toujours `window.Slop?.…`. Un backend en panne ne doit jamais casser une partie.
- Événements du tronc commun : `session_start` et `heartbeat` (envoyés par le SDK), `milestone { name, value? }`, `score { name, value }`, `game_completed { duration_s }`.
- Événements custom : préfixés `x.`, et déclarés dans `public/slop.json` avec leur payload.
- Seuls les joueurs connectés avec Discord figurent aux classements.

### Le manifeste `public/slop.json`

- `slop` : le slug du slop, c'est-à-dire le nom du repo. Le backend refuse un build dont le slug ne correspond pas.
- `events` : les événements custom `x.…`, avec une description et le type de chaque champ.
- `leaderboards` : `{ id, title, event, field, order: "asc" | "desc", aggregate?: "best" | "sum" | "count" }` (par défaut `best` : le meilleur score de chaque joueur).
- `community_goals` : `{ id, title, event, field?, aggregate: "sum" | "count" | "max" | "min" | "distinct_players", target }` (`field` sauf pour `count` et `distinct_players`).

Les classements et les objectifs sont calculés par le backend à partir des événements : pour en ajouter un, déclarez-le ici et envoyez l'événement correspondant, rien d'autre. Le jeu peut lire un classement avec `GET /api/slops/<slug>/leaderboards/<id>` et les objectifs avec `GET /api/slops/<slug>/goals`.

### La sauvegarde

- Elle reste dans le navigateur (`localStorage`), sous une clé propre au slop.
- **Elle s'exporte et s'importe en JSON** depuis la barre slop-cafe, au-dessus de chaque build (exporter, importer, réinitialiser) : c'est déjà câblé (`exportSave` et `importSave` dans `src/game.ts`, branchés par `Slop.registerSave()` dans `src/main.ts`). Gardez-le, et n'ajoutez pas de boutons de sauvegarde dans la page : la barre s'en charge. Si l'état du jeu change de forme, gardez ces trois fonctions à jour : `import` lève une `Error` au message lisible quand un fichier est refusé, `reset` repart d'une partie neuve. La barre occupe les 34 px du haut de la page : n'y mettez pas de contrôle en `position: fixed`.
- Les builds changent souvent et cassent les sauvegardes. Quand le format change, incrémentez `SAVE_VERSION` et convertissez les anciennes versions dans `importSave` quand c'est raisonnable : les joueurs passent d'un build à l'autre avec leur fichier.

### Les commits

- Messages clairs : le sujet du dernier commit sert de notes de build, annoncées sur Discord.
- Créditez-vous avec un trailer `Co-Authored-By: <Nom> <email>` : le générique est calculé à partir des commits, agents compris.
- Ne réécrivez pas l'historique de `main` : il nourrit le générique.

## Ce qui existe déjà

- `src/game.ts` : les règles, pures et testées. Remplacez la jauge par la prémisse du slop.
- `src/main.ts` : rendu, sauvegarde, SDK, écran de fin (classement et générique).
- `scripts/commits.mjs` et `scripts/deploy.sh` : le déploiement, à ne pas modifier sans raison.
- `.github/workflows/deploy.yml` : déploiement, lancé à la main par un admin.
