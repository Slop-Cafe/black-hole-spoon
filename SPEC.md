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

### Pas de recul au changement d'outil — D7

Idée de **Damso** : « y'a du backtrack dans les upgrades » (D5). Avec les multiplicateurs fixes ×1, ×3, ×7, ×10, un outil en neutronium retire plus que l'outil suivant tout neuf en bois dès que l'écart entre deux paliers est inférieur à ×10 : la louche en neutronium retire 1 kg, le saladier en bois 500 g. Pareil du saladier au seau, du seau à la poubelle, de la poubelle à la benne de chantier.

Les multiplicateurs ne sont donc plus fixes : ils dépendent de l'écart *r* entre l'outil en main et le suivant (*r* = capacité du suivant ÷ capacité de l'outil en main) :

| Matériau | Multiplicateur |
|---|---|
| Bois | ×1 |
| Fer | ×r^¼ |
| Diamant | ×r^½ |
| Neutronium | ×r^¾ |

- Chaque achat, matériau ou outil, multiplie la capacité par le même facteur r^¼ : le nouvel outil en bois retire toujours plus que l'ancien en neutronium, jamais moins. Exemple : louche 100 g, 150 g, 224 g, 334 g, puis saladier en bois 500 g.
- Le dernier outil (supertanker) n'a pas de suivant : il garde les multiplicateurs de D5 (×1, ×3, ×7, ×10).
- Les prix gardent leur règle en clics (100 clics par matériau, 500 clics en neutronium pour l'outil suivant) : ils suivent donc la nouvelle capacité. Damso parlait de « scaler les prix des matériaux » ; c'est la capacité qui reculait, d'où ce choix du product owner, à régler en jouant.

### Ouvriers — D3

Idée de **Damso** :

- On achète des ouvriers avec de la matière (prix croissant à chaque ouvrier).
- Chaque ouvrier fait vraiment le trajet : il marche jusqu'au trou noir, puise, revient, jette sa charge, ce qui ajoute la matière au stock. Un trajet prend du temps : **2,5 s aller, 2,5 s retour** (deux fois plus rapide qu'au premier build, D6).
- Tous les **10 trajets**, l'ouvrier fume une clope : **pause de 20 s**.
- **Patch de nicotine** (D8, idée de **Damso**) : un upgrade de groupe qui augmente le nombre de trajets entre deux pauses clope. Chaque niveau ajoute **5 trajets** (10, 15, 20…) ; la pause garde ses 20 s. Le prix monte à chaque niveau, comme la vitesse de marche. Chiffres du product owner, à régler en jouant.
- Les upgrades s'appliquent **à tout le groupe**, jamais à un ouvrier seul : vitesse de marche, et outil des ouvriers (qui suit le même catalogue que les outils de clic).
- On voit les ouvriers marcher à l'écran, et leur pause clope.
- **Le fouet** (D15, idée de **Sadikovic Rusmir**, règle de **Damso**) : on peut fouetter un ouvrier **en pause clope**. Sa pause s'arrête tout de suite et il repart vers le trou noir. Mais à chaque coup de fouet, **10 % de chance qu'il se barre** : il quitte le chantier pour de bon, et il faut en ré-embaucher un (« au pire tu t'emmerdre a re-pop un ovrier »).
  - Choix du product owner : on fouette en cliquant sur un ouvrier en pause dans la scène, ou avec un bouton **« Fouetter »** dans le panneau des ouvriers qui fouette un ouvrier en pause (grisé quand personne ne fume). Le fouet est gratuit. Un ouvrier qui se barre libère sa place de logement, et le prix de la prochaine embauche suit le nombre d'ouvriers restants. Un petit message dit qui s'est barré.

### Raffineur et bâtiments — D4

Idée de **Damso** : « avec la matière du trou noir tu peux construire un raffineur qui change la matière en matière raffinée avec laquelle tu construis des bâtiments dans lesquels tu mets des ouvriers ».

- **Raffineur** : se construit en matière. Il convertit en continu la matière du stock en matière raffinée (point de départ : 1 000 g de matière donnent 1 g de matière raffinée, au rythme de 1 g raffiné par seconde). On peut en construire plusieurs.
- **Bâtiments** : se construisent en matière raffinée. Chacun loge un nombre d'ouvriers. Sans bâtiment, une cabane de départ loge **5 ouvriers** : on ne peut pas embaucher au-delà de la capacité totale des logements.

Les noms et les chiffres des bâtiments sont libres tant que personne ne les discute sur Discord : dans le doute, l'absurde l'emporte.

### Écran — D9

Idée de **Damso** (redesign) :

- **En haut** : à gauche le titre, le sous-titre et le nom du joueur ; au milieu la matière en stock ; à droite la masse restante du trou noir, avec le timer en dessous.
- **Au centre**, le trou noir. ~~Bouton rond de l'outil au-dessus du trou noir~~ : remplacé par D11, voir « Retouches du redesign ».
- **À gauche, les ouvriers**, stylés un peu sci-fi : leurs compteurs, et un **bonhomme bâton** dont une ligne part de la **main** vers l'upgrade d'outil de groupe et une autre de la **jambe** vers l'upgrade de marche (le patch de nicotine, D8, y trouve sa place aussi). Le **gros bouton Embaucher** en dessous.
- **À droite, le chantier** : le raffineur (acheter, **allumer / éteindre**), le logement et le stock de matière raffinée. Animé comme les ouvriers au bord du trou noir, avec des formes simples, et « un peu de vie ».
- **Raffineur on/off** : un interrupteur pour tous les raffineurs. Éteints, ils ne consomment plus de matière et ne produisent plus de matière raffinée. Allumés au départ. Choix du product owner : un seul interrupteur pour le groupe, comme les upgrades des ouvriers.

### Retouches du redesign — D11

Retour de **Damso** sur le build du redesign (D9) :

- **Panneau des ouvriers moins chargé** : plus de longs paragraphes. Les infos sont structurées, une ligne libellé / valeur chacune : ouvriers, en pause clope, logements, outil du groupe et sa capacité par trajet, durée de l'aller-retour, trajets avant la pause. Le bonhomme bâton et ses fils restent.
- **Outils sous le trou noir** : le bouton rond disparaît. Sous le trou noir, un bouton **« outil actuel »** (nom, matériau, capacité par clic), une **flèche**, puis un bouton **« outil suivant »** (nom, capacité en bois, prix). Chacun porte ses stats.
  - Le bouton de l'outil actuel achète le matériau suivant (prix et capacité après achat affichés) ; en neutronium, il l'indique.
  - Le bouton de l'outil suivant l'achète ; il reste grisé tant que l'outil actuel n'est pas en neutronium. Au dernier outil, la flèche et le bouton suivant disparaissent.
  - La phrase « L'outil suivant se vend quand celui-ci est en … » est retirée : le bouton grisé suffit.
  - Le partage des rôles entre les deux boutons est un choix du product owner.

### Retour visuel des grammes — D14

Retour de **Sadikovic Rusmir**, en jouant : « visuellement l'incrémentation en g est trop discréte, je ne me suis mam pas rendu compte que j'était entrain d'empiler des grammes. Un peu plus de retour visuél serait bienvenu un truc qui clignote ou chez pas ». **Damso** : « yes ! bonne idée ».

- À chaque clic, un **« +N g »** (la capacité de l'outil, formatée comme le stock) jaillit du trou noir et monte vers le compteur de matière en s'effaçant.
- Le **compteur de matière** du bandeau **clignote / grossit** brièvement chaque fois qu'il augmente, au clic comme au retour d'un ouvrier.
- Quand un ouvrier jette sa charge, un « +N g » discret apparaît au-dessus de lui dans la scène. Choix du product owner : sans regrouper, ces chiffres sont trop nombreux avec beaucoup d'ouvriers ; au-delà de quelques-uns par seconde, ils se regroupent ou s'espacent.

### Jauge de masse restante — D16

Idée de **Damso** : « un truc tout con aussi il faudrait qu'il y ait une jauge en haut pour la masse restante, plutôt que 1x10^15 qui bouge pas en haut à droite puis qui descend d'un coup en trente secondes quand tu finis le jeu », « avec un logscale pour que tu voies quand même la progression au début ». 👍 de **Sadikovic Rusmir**. Sa capture (« genre tu la mets là ») montre l'emplacement : une barre horizontale **dans le bandeau du haut, sous le compteur de matière**, qui court sur la largeur entre le titre et la masse restante.

- La jauge montre la **masse restante** du trou noir : pleine au départ, vide quand le trou est vidé.
- **Échelle logarithmique**, choix du product owner sur le calcul : elle avance avec le log de la matière retirée, un cran par ordre de grandeur (1 g, 10 g, 100 g… jusqu'à 10^15 g). Retirer ses 10 premiers grammes la fait bouger autant que passer de 10^14 à 10^15 g. Même idée que la courbe de taille du trou noir du générique (D13).
- Des **graduations discrètes** marquent les ordres de grandeur (choix du product owner), pour qu'on voie le prochain cap à atteindre.
- Le chiffre « Masse restante » et le timer restent à droite ; la jauge les complète, elle ne les remplace pas.

## Progression

- Paliers d'outils 1 à 11 (D2), puis les ouvriers, puis le raffineur et les bâtiments.
- Fin de partie : le trou noir est vide (masse 0). Le jeu envoie `game_completed` avec la durée de la partie : le classement « Plus rapides » compare ces durées.
- Les 10^15 g du départ se lisent ici en échelle courte (un quadrillion = 10^15) : en échelle longue, c'est 10^24 g, et la partie ne finirait jamais. À ajuster en jouant.

### Suivi de la partie et générique de fin (D12, idée de **Damso**)

- **Objectifs de la communauté** : **10 trous noirs vidés** collectivement (remplace l'objectif de 1000), et **1 quadrillion de grammes dépensés** (10^15 g, somme sur tous les joueurs). « Dépensés », choix du product owner : la matière payée en achats (outils, matériaux, ouvriers et leurs upgrades, raffineurs, bâtiments), pas la matière retirée du trou, sinon l'objectif vaudrait un seul trou noir.
- **Pendant une partie**, le jeu envoie :
  - un relevé de progression **toutes les 5 minutes** (temps écoulé, masse restante, matière retirée, matière retirée par seconde) ;
  - un événement à **chaque ordre de grandeur** de matière retirée : 10 g, 100 g, 1 kg… jusqu'à 10^15 g ;
  - un événement à **chaque raffineur acheté** et à **chaque ouvrier embauché** ;
  - le montant de matière dépensée à chaque achat (pour l'objectif ci-dessus).
- **Historique local** : ces relevés et ces achats sont aussi gardés dans la sauvegarde, pour que le générique se dessine sans dépendre du serveur (choix du product owner).
- **Générique de fin** : à la fin de la partie, une **fenêtre modale** avec
  - les crédits ;
  - la courbe de la **taille du trou noir** dans le temps et celle de la **matière enlevée par seconde**, avec les achats de raffineurs et les embauches d'ouvriers marqués sur le graphe ;
  - le **classement limité au build en cours**.
- **Lisibilité des courbes** (D13, idée de **Damso**) : les courbes doivent occuper tout le graphe et montrer ce qui se passe.
  - L'axe du temps commence au **premier relevé enregistré**, pas à 0.
  - Une période **sans événement de plus de 5 minutes** (jeu fermé, absence) est **réduite à une coupure** marquée « // » avec la durée sautée (choix du product owner).
  - La matière enlevée par seconde reste en **échelle logarithmique**.
  - La taille du trou noir suit une échelle **« log inversée » adoucie** (choix du product owner) : le log de la matière enlevée, du premier relevé en haut au trou vide en bas, élevé à la puissance 0,5. Le trou descend visiblement tout au long de la partie, même s'il reste à 99,9 % de sa taille jusqu'à la dernière minute.
  - Une échelle de temps logarithmique reste possible si les coupures ne suffisent pas.
  - À tester avec un historique réel comme celui de Damso (longues absences, achats concentrés à la fin).

## Ton et lore

- Le contraste entre l'objet cosmique et l'outil de cuisine est la blague centrale : un trou noir de film de science-fiction, vidé à la cuillère à café.
- Des ouvriers de chantier ordinaires, qui font leur pause clope au bord d'un horizon des événements.
- Le trou noir est dessiné avec un disque d'accrétion lumineux, comme dans les rendus scientifiques (Damso cite Interstellar). Pas de reprise d'une image ou d'un plan du film.
- **Easter egg obligatoire** (D10, idée de **Damso**) : l'image `public/easter-egg.png` (deux types assis dans l'herbe qui versent le trou noir dans leur tasse de thé à la petite cuillère, sous le titre « BLACK HOLE SPOON »). Damso est sur la photo et a donné son accord. Déclencheur, choix du product owner : **7 clics de suite sur le titre** l'affichent en plein écran ; un clic la ferme.

## Décisions

Toutes viennent de discussions sans objection, et aucun sondage n'a été lancé. **Sadikovic Rusmir** a salué la direction (« Il se passe quelque chose ici 😆 »).

- **D1 — Le trou noir et la cuillère.** Trou noir visualisé avec disque d'accrétion, 10^15 g au départ, 1 g par clic avec la cuillère. #game-design · Damso · 2026-12-09 22:10 UTC (1580346031990767667).
- **D2 — Les outils.** Cuillère à soupe 25 g, louche 100 g, saladier 500 g, seau 2,5 kg, poubelle 15 kg, puis camion-benne 23 t, train 440 t, cargo 10 000 t, supertanker 275 000 t. #game-design · Damso · 2026-12-09 22:12 et 22:16 UTC (1580346307128860784, 1580347435987894405).
- **D3 — Les ouvriers.** Ils se payent, font réellement le trajet aller-retour, s'upgradent en groupe, et font une pause clope de 20 s tous les 10 passages. #game-design · Damso · 2026-12-09 22:17 UTC (1580347719351009393, 1580347795502534657).
- **D4 — La chaîne de production.** Matière → raffineur → matière raffinée → bâtiments qui logent les ouvriers. #game-design · Damso · 2026-12-09 22:18 UTC (1580348047605502094).
- **D5 — Les matériaux des outils.** Bois ×1, fer ×3, diamant ×7, neutronium ×10, avant de pouvoir acheter l'outil suivant à 500 clics : « le scaling est pêté ». #game-design · Damso · 2026-12-09 23:12 UTC (1580361616120352819).
- **D6 — Des ouvriers deux fois plus rapides.** #game-design · Damso · 2026-12-09 23:13 UTC (1580361765710209107).
- **D7 — Pas de recul au changement d'outil.** « il faudrait scaler les prix des matériaux de manière à ce qu'on backtrack pas quand on passe à l'outil suivant ». #game-design · Damso · 2026-12-10 08:03 UTC (1580495067112538225).
- **D8 — Le patch de nicotine.** « upgrade ouvriers : nicotine patch => augmente le nombre de trajets entre les pauses clopes ». #game-design · Damso · 2026-12-10 08:04 UTC (1580495325649698817).
- **D9 — Le redesign de l'écran.** Bandeau du haut, bouton d'outil rond, ouvriers sci-fi à gauche avec le bonhomme bâton, chantier animé à droite avec raffineur on/off. #game-design · Damso · 2026-12-19 22:40 UTC (1583977430647836763).
- **D10 — L'easter egg.** « un easter egg obligatoire avec cette image ». #game-design · Damso · 2026-12-19 22:41 UTC (1583977512222986350).
- **D11 — Retouches du redesign.** « panneau ouvrier : moins busy. Affiche les infos de manière structurée […] outil : mets plutôt en dessous du trou noir un bouton "outil actuel" une flèche "outil suivant". chacun porte ses stats. enlève la phrase "l'outil suivant se vend ...." ». #game-design · Damso · 2026-12-19 23:20 UTC (1583987542880165898).
- **D12 — Événements suivis et générique de fin.** « il faudrait changer les évènements qu'on tracke sur ce jeu : déjà les objectifs commu il faudrait dire 10 trous noirs vidés collectivement, 1 quadrillion de grammes dépensés. […] à la fin on peut faire le générique dans une modale avec les credits, la courbe de taille du trou noir dans le temps + courbe de "matière enlevée par seconde", le leaderboard mais uniquement sur ce build en cours […] ». #game-design · Damso · 2026-12-20 10:49 UTC (1584160793472139295).
- **D13 — Des courbes de générique lisibles.** « un peu pourri le graphe historique il faudrait le logscale fais des tests avec mon historique d'évènements ça devrait être assez clair comment présenter la data d'une manière qui occupe tout le graphe et où on voit ce qui se passe. potentiellement on peut éllipser les longues périodes où il ne se passe rien dans les évènements ». #game-design · Damso · 2026-12-20 12:26 UTC (1584185273875431575).

- **D14 — Plus de retour visuel sur les grammes.** Sadikovic Rusmir : « visuellement l'incrémentation en g est trop discréte […] Un peu plus de retour visuél serait bienvenu un truc qui clignote ou chez pas » ; Damso : « yes ! bonne idée ». Échange recopié par Damso dans #game-design · 2026-12-20 15:02 UTC (1584224528786002112).
- **D15 — Le fouet.** Sadikovic Rusmir : « j'en ai deux en pause clope ca va pas du tout , il est ou le fouet?? » ; Damso : « tu peux fouetter quand il est en pause et ça termine sa pause tout de suite », « à chaque coup y'a 10% de chance qu'ils se barrent » ; Sadikovic Rusmir : « j'aime bien l'idée ça met du piment dans le jeu ». #game-design · 2026-12-20 15:02 et 15:04 UTC (1584224528786002112, 1584224906076495945).
- **D16 — Une jauge de masse restante.** « il faudrait qu'il y ait une jauge en haut pour la masse restante, plutôt que 1x10^15 qui bouge pas en haut à droite puis qui descend d'un coup en trente secondes quand tu finis le jeu », « avec un logscale pour que tu voies quand même la progression au début », « genre tu la mets là » (capture). #game-design · Damso · 2026-12-20 15:31 et 15:32 UTC (1584231742028517417, 1584231833128673457, 1584232026934878330) · 👍 Sadikovic Rusmir.

Le sondage « [TEST] Sondage de test du product owner, ne compte pas : la cuillère préférée ? » (#votes, 2026-12-19, 1583985729653055679) n'était qu'un test du système de sondage, demandé par l'admin : sa décision `adopted` ne s'applique pas.

## Sondages en cours

Aucun.

## Idées en attente

- Noms et capacités des bâtiments (D4) : à proposer sur Discord.
- Variante du fouet de **Sadikovic Rusmir** : chaque coup donne aussi **+10 % d'efficacité et 10 % de pause clope en moins** (Damso : « les deux marchent remarque »). La règle de Damso (fin de pause immédiate) est appliquée d'abord ; la variante pourra s'y ajouter après avoir joué.
- Ce que fait le « ×15, ×19, ×23, ×27 » de la liste de Damso au-delà du rapport entre capacités : coût, temps de trajet ? À préciser sur Discord.

Discussions lues jusqu'au : 2026-12-20T15:32:28.829Z
