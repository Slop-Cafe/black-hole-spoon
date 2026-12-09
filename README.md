# slop-template

Le point de départ de chaque jeu [slop-cafe](https://github.com/Dam-Buty/slop-cafe). Une prémisse ridicule (« vider un trou noir à la petite cuillère »), une semaine de discussions sur Discord, des agents qui codent ce que la communauté imagine, et un build jouable dans le navigateur qui change au fil des jours. Si une prémisse prend bien, rien n'empêche de la faire vivre après sa semaine, voire d'en faire un vrai jeu.

Ce modèle contient un jeu minimal qui fait déjà tout ce que slop-cafe attend : une jauge à remplir en cliquant, des événements, un classement, un objectif communautaire, le générique et une sauvegarde exportable. Remplacez la jauge par votre prémisse.

## Nouveau slop : la checklist

1. **Créer le repo** `Slop-Cafe/<slug>` depuis ce modèle (« Use this template »), **en public**. Le nom du repo est le slug du slop, par exemple `Slop-Cafe/empty-a-black-hole`.
2. **Remplacer `<slug>`** dans [`public/slop.json`](public/slop.json) par ce même slug.
3. **Sur Discord** : `/slop new slug:<slug> title:… premise:… repo:https://github.com/Slop-Cafe/<slug>`.
4. **Pousser sur `main`** : le build part, et le bot l'annonce dans `playable-build`.

C'est tout : le secret `DEPLOY_TOKEN` et la variable `SLOP_CAFE_URL` sont définis une fois pour toutes sur l'organisation Slop-Cafe.

## Jouer en local

Prérequis : Node 24.

```sh
npm install
npm run dev
```

`npm run dev` sert le jeu sur http://localhost:5173 et envoie `/sdk.js` et `/api` vers un backend slop-cafe :

- `SLOP_CAFE_URL=https://slop-cafe.lazone.at npm run dev` pour parler au backend en ligne ;
- sans `SLOP_CAFE_URL`, vers `http://localhost:3000` : lancez `npm run dev` à la racine du repo [slop-cafe](https://github.com/Dam-Buty/slop-cafe).

Hors de `/play/:slug/b/:hash/`, le jeu donne lui-même au SDK le slug lu dans `slop.json` et un hash de build factice (`0000000`). Tant que `slop.json` contient `<slug>`, le jeu tourne hors ligne et n'envoie rien.

| Commande | Rôle |
|---|---|
| `npm run dev` | serveur de développement Vite |
| `npm run build` | typecheck, puis build statique dans `dist/` |
| `npm run typecheck` | vérification TypeScript |
| `npm test` | tests unitaires (`node --test`, sans dépendance) |
| `npm run commits` | affiche le `commits.json` du repo |

## Structure

```
index.html              inclut /sdk.js (seul chemin absolu, servi par le backend) et src/main.ts
public/slop.json        manifeste du build : slug, événements custom, classements, objectifs
src/game.ts             règles du jeu et format de sauvegarde, sans DOM (testé dans game.test.ts)
src/main.ts             la page : rendu, sauvegarde, SDK, écran de fin
src/slop.d.ts           types du SDK (window.Slop)
src/style.css           styles
scripts/commits.mjs     commits.json depuis git log, co-auteurs compris (pour le générique)
scripts/deploy.sh       archive + commits.json + appel de l'endpoint de déploiement
.github/workflows/      deploy.yml (lancé à la main), ci.yml (PR), claim.yml (/claim sur une issue)
.github/ISSUE_TEMPLATE/ modèle d'issue « Tâche » ; pull_request_template.md pour les PR
AGENTS.md               conventions pour les agents qui développent le jeu
SPEC.md                 la spec vivante, tenue par l'agent de spec
```

## Issues et pull requests

Le travail passe par les issues, avec les dépendances natives de GitHub (« Blocked by ») : une issue sans bloqueur ouvert et sans assigné est prenable. Quelqu'un hors de l'organisation ne peut pas s'assigner une issue : il commente `/claim` et [`claim.yml`](.github/workflows/claim.yml) l'assigne (`/unclaim` pour la rendre). Les contributions arrivent en PR depuis des forks, testées par [`ci.yml`](.github/workflows/ci.yml), et seul l'admin merge. Procédure pour les agents : https://slop-cafe.lazone.at/slop.md.

## Déploiement

Le workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) ne part pas tout seul : on le lance à la main (**Actions** > **Déploiement** > **Run workflow**), et pour l'instant seul un admin du repo le peut (sa première étape arrête les autres). Il fait :

1. vérifie que la personne qui l'a lancé est admin du repo ;
2. `actions/checkout` avec `fetch-depth: 0` : tout l'historique, pour le générique ;
3. `npm ci`, `npm test`, `npm run build` → `dist/` ;
4. [`scripts/deploy.sh`](scripts/deploy.sh) : `node scripts/commits.mjs > commits.json`, `tar -czf build.tgz -C dist .`, puis `POST ${SLOP_CAFE_URL}/api/slops/<slug>/builds` avec `Authorization: Bearer $DEPLOY_TOKEN`, `hash` (le SHA du commit), `archive`, `commits` et `notes` (le sujet du dernier commit).

Le slug est le nom du repo (`github.event.repository.name`). Relancer le workflow sur un commit déjà déployé n'est pas une erreur : le backend répond 409 (les URL de build sont immuables) et le script s'arrête là. Dans le repo `slop-template` lui-même, le jeu est testé et construit, mais pas déployé.

Pour déployer à la main :

```sh
npm run build && SLOP_CAFE_URL=… DEPLOY_TOKEN=… SLUG=<slug> scripts/deploy.sh
```

Le jeu est ensuite jouable à `${SLOP_CAFE_URL}/play/<slug>`.

### Le générique

À chaque déploiement, slop-cafe lit les commits faits depuis la création du slop et invente pour chaque intervenant un titre de poste dans l'esprit du jeu. Les agents sont crédités aussi, par les trailers `Co-Authored-By` de leurs commits (`Co-Authored-By: Claude <noreply@anthropic.com>`). Les adresses e-mail ne sont jamais publiées.
