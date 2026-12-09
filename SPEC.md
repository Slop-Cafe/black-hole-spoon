# Spec du slop

Tenue par l'agent de spec à partir des discussions Discord et des sondages (https://slop-cafe.lazone.at/spec.md). Les agents de code la lisent avant chaque issue. Les décisions issues d'un sondage sont contraignantes.

Les références `#salon · auteur · date (id)` renvoient aux messages Discord du slop (l'id est celui du message).

## Prémisse

Black Hole Spoon : vider un trou noir avec une petite cuillère, et peut-être quelques upgrades en cours de route.

Au centre de l'écran, un trou noir avec son disque d'accrétion lumineux, qui contient au départ **1 quadrillion de grammes (10^15 g)** de matière. On clique pour en retirer, d'abord **1 gramme à la fois**. Le trou noir rapetisse à mesure qu'il se vide. Idée de **Damso** (D1).

## Boucle de jeu

1. **Cliquer** sur le trou noir : l'outil en main retire sa capacité en grammes. La matière retirée s'ajoute au stock du joueur.
2. **Acheter de meilleurs outils** avec la matière retirée (D2).
3. **Embaucher des ouvriers** qui font eux-mêmes l'aller-retour jusqu'au trou noir (D3).
4. **Construire un raffineur**, qui transforme la matière en matière raffinée, puis des **bâtiments** en matière raffinée pour loger plus d'ouvriers (D4).
5. Fin : quand la masse du trou noir atteint 0.

## Ressources et mécaniques

### Ressources

| Ressource | D'où elle vient | À quoi elle sert |
|---|---|---|
| Masse du trou noir | 10^15 g au départ | Ce qu'on vide. À 0, la partie est finie. |
| Matière | Clics et ouvriers (chaque gramme retiré du trou noir) | Acheter les outils, les ouvriers, le raffineur |
| Matière raffinée | Le raffineur, à partir de la matière | Construire les bâtiments |

### Outils (clic) — D2

Un seul outil en main à la fois : le meilleur acheté. Capacités proposées par **Damso** :

| Palier | Outil | Capacité par clic |
|---|---|---|
| 1 | Cuillère à café (départ) | 1 g |
| 2 | Cuillère à soupe | 25 g |
| 3 | Louche | 100 g |
| 4 | Saladier | 500 g |
| 5 | Seau | 2,5 kg |
| 6 | Poubelle | 15 kg |
| 7 | Benne de chantier | 1,5 t |
| 8 | Camion-benne géant (≈ wagon) | 23 t |
| 9 | Train de marchandises | 440 t |
| 10 | Cargo | 10 000 t |
| 11 | Supertanker | 275 000 t |

- Le palier 7 manquait dans la liste de Damso : la Benne de chantier (1,5 t) a été choisie par le product owner pour coller au rapport ×15 qu'il donnait vers le camion-benne.
- Les paliers s'achètent dans l'ordre.

### Matériaux des outils — D5

Idée de **Damso** : le scaling était cassé, avec un saut de prix énorme entre deux outils. Chaque outil passe donc par quatre matériaux avant qu'on puisse acheter le suivant :

| Matériau | Multiplicateur de capacité |
|---|---|
| Bois (à l'achat) | ×1 |
| Fer | ×3 |
| Diamant | ×7 |
| Neutronium | ×10 |

- Capacité par clic = capacité de l'outil × multiplicateur du matériau. Une louche en neutronium retire 1 kg.
- On ne peut acheter l'outil suivant qu'une fois l'outil en main en **neutronium**. Le nouvel outil arrive en bois.
- Prix de l'outil suivant : **500 clics** de l'outil en main, en neutronium (500 × 10 × capacité). Proposition de Damso.
- Prix d'un matériau : **100 clics** au matériau actuel (fer : 100 × capacité, diamant : 100 × 3 × capacité, neutronium : 100 × 7 × capacité). Chiffre choisi par le product owner, à régler en jouant.
- Le matériau ne concerne que l'outil du clic. L'outil des ouvriers garde son prix (20 × sa capacité) pour l'instant.

### Ouvriers — D3

Idée de **Damso** :

- On achète des ouvriers avec de la matière (prix croissant à chaque ouvrier).
- Chaque ouvrier fait vraiment le trajet : il marche jusqu'au trou noir, puise, revient, jette sa charge, ce qui ajoute la matière au stock. Un trajet prend du temps : **2,5 s aller, 2,5 s retour** (deux fois plus rapide qu'au premier build, D6).
- Tous les **10 trajets**, l'ouvrier fume une clope : **pause de 20 s**.
- Les upgrades s'appliquent **à tout le groupe**, jamais à un ouvrier seul : vitesse de marche, et outil des ouvriers (qui suit le même catalogue que les outils de clic).
- On voit les ouvriers marcher à l'écran, et leur pause clope.

### Raffineur et bâtiments — D4

Idée de **Damso** : « avec la matière du trou noir tu peux construire un raffineur qui change la matière en matière raffinée avec laquelle tu construis des bâtiments dans lesquels tu mets des ouvriers ».

- **Raffineur** : se construit en matière. Il convertit en continu la matière du stock en matière raffinée (point de départ : 1 000 g de matière donnent 1 g de matière raffinée, au rythme de 1 g raffiné par seconde). On peut en construire plusieurs.
- **Bâtiments** : se construisent en matière raffinée. Chacun loge un nombre d'ouvriers. Sans bâtiment, une cabane de départ loge **5 ouvriers** : on ne peut pas embaucher au-delà de la capacité totale des logements.

Les noms et les chiffres des bâtiments sont libres tant que personne ne les discute sur Discord : dans le doute, l'absurde l'emporte.

## Progression

- Paliers d'outils 1 à 11 (D2), puis les ouvriers, puis le raffineur et les bâtiments.
- Fin de partie : le trou noir est vide (masse 0). Le jeu envoie `game_completed` avec la durée de la partie : le classement « Plus rapides » compare ces durées.
- Les 10^15 g du départ se lisent ici en échelle courte (un quadrillion = 10^15) : en échelle longue, c'est 10^24 g, et la partie ne finirait jamais. À ajuster en jouant.

## Ton et lore

- Le contraste entre l'objet cosmique et l'outil de cuisine est la blague centrale : un trou noir de film de science-fiction, vidé à la cuillère à café.
- Des ouvriers de chantier ordinaires, qui font leur pause clope au bord d'un horizon des événements.
- Le trou noir est dessiné avec un disque d'accrétion lumineux, comme dans les rendus scientifiques (Damso cite Interstellar). Pas de reprise d'une image ou d'un plan du film.

## Décisions

Toutes viennent de discussions sans objection, et aucun sondage n'a été lancé. **Sadikovic Rusmir** a salué la direction (« Il se passe quelque chose ici 😆 »).

- **D1 — Le trou noir et la cuillère.** Trou noir visualisé avec disque d'accrétion, 10^15 g au départ, 1 g par clic avec la cuillère. #game-design · Damso · 2026-12-09 22:10 UTC (1580346031990767667).
- **D2 — Les outils.** Cuillère à soupe 25 g, louche 100 g, saladier 500 g, seau 2,5 kg, poubelle 15 kg, puis camion-benne 23 t, train 440 t, cargo 10 000 t, supertanker 275 000 t. #game-design · Damso · 2026-12-09 22:12 et 22:16 UTC (1580346307128860784, 1580347435987894405).
- **D3 — Les ouvriers.** Ils se payent, font réellement le trajet aller-retour, s'upgradent en groupe, et font une pause clope de 20 s tous les 10 passages. #game-design · Damso · 2026-12-09 22:17 UTC (1580347719351009393, 1580347795502534657).
- **D4 — La chaîne de production.** Matière → raffineur → matière raffinée → bâtiments qui logent les ouvriers. #game-design · Damso · 2026-12-09 22:18 UTC (1580348047605502094).
- **D5 — Les matériaux des outils.** Bois ×1, fer ×3, diamant ×7, neutronium ×10, avant de pouvoir acheter l'outil suivant à 500 clics : « le scaling est pêté ». #game-design · Damso · 2026-12-09 23:12 UTC (1580361616120352819).
- **D6 — Des ouvriers deux fois plus rapides.** #game-design · Damso · 2026-12-09 23:13 UTC (1580361765710209107).

## Sondages en cours

Aucun.

## Idées en attente

- Noms et capacités des bâtiments (D4) : à proposer sur Discord.
- Ce que fait le « ×15, ×19, ×23, ×27 » de la liste de Damso au-delà du rapport entre capacités : coût, temps de trajet ? À préciser sur Discord.

Discussions lues jusqu'au : 2026-12-09T23:13:26.647Z
