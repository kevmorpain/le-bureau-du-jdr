# Contenu privé : gérer les accès

Le modèle et ses règles sont dans l'ADR [D42](decisions.md#d42), la page d'administration dans
[D43](decisions.md#d43). Ce document dit comment s'en servir.

Les règles de sorts d'une classe privée se lisent dans ses colonnes `spell_rules`, jamais par son nom
([D44](decisions.md#d44), qui liste aussi ce que le chargeur doit respecter).

## Page `/admin`

Elle liste les paquets (`content_packs`) et leurs comptes (`content_pack_users`), et permet de chercher un compte,
de lui donner accès à un paquet ou de le lui retirer. Un changement vaut dès la requête suivante.

- Le lien est dans le menu du compte, visible des seuls admins.
- **Être admin ne donne pas accès au contenu** : il faut aussi ajouter son propre compte au paquet.
- Seul un compte existant peut être ajouté : la personne doit s'être connectée au moins une fois.
- Discord et Google créent **deux comptes distincts** pour une même personne : ajouter celui qu'elle utilise, ou
  les deux. Le nom et l'email peuvent être identiques ; le fournisseur et le numéro de compte les distinguent.

## Charger un paquet

Le modèle du chargeur est dans [D45](decisions.md#d45). Les fichiers restent **hors du dépôt**, par exemple dans
`~/homebrew-content/packs/<paquet>/` ; le script refuse un dossier placé dans un clone ou un worktree.

### Fichiers

`pack.json` décrit le paquet, cite tous les autres JSON du dossier et donne le nombre d'éléments de **chaque**
section. Une section absente compte 0 élément :

```json
{
  "formatVersion": 6,
  "pack": { "key": "fake-pack", "name": "Paquet factice" },
  "files": ["classes.json", "spells.json"],
  "counts": {
    "classes": 1, "subclasses": 1, "species": 0, "lineages": 0,
    "backgrounds": 0, "rollTables": 0, "features": 4, "spells": 2, "items": 0
  }
}
```

Chaque fichier contient une ou plusieurs sections (`{ "spells": [ … ] }`), et une section peut être répartie entre
plusieurs fichiers. Les champs sont dans `shared/content-packs/pack.ts` et les effets dans `effects.ts` ;
`test/fixtures/contentPack.ts` est un exemple complet, avec du contenu factice.

- **Tous les champs sont obligatoires** (`null` ou une liste vide si besoin), et un champ inconnu est refusé.
- **`key` ne change jamais** : c'est elle qui relie un élément à sa ligne en base. Le nom, lui, peut changer.
- **Le parent d'un élément et le type d'une capacité ne changent pas.** Pour les changer, il faut une autre clé.
- **Références** : `{ "key": "…" }` pour un élément du paquet, `{ "publicName": "…" }` pour un élément public.
- **Listes de sorts** : un sort du paquet cite ses classes et ses sous-classes. Les sorts publics d'une classe ou d'une
  sous-classe du paquet vont dans son champ `publicSpells`.
- **`description`** d'une classe, d'une espèce, d'une lignée ou d'un historique : le texte simple de sa carte dans
  l'assistant (`null` possible, sauf pour un historique). Celle d'une sous-classe ou d'une capacité, don et option compris,
  et le `featureDescription` d'un historique acceptent le Markdown léger ([D24](decisions.md#d24)), que les assistants
  mettent en forme.
- **Classe** : elle a besoin d'une capacité `proficiency_grant` et, si elle a des sous-classes, d'une capacité qui
  donne ce choix au niveau `subclassLevel`. `allowsMulticlass: false` interdit de la combiner avec une autre.
- **Sort** : `isTouch` dit s'il se lance au contact (`range` vaut alors 1,5). À `false`, une portée de 1,5 est une vraie
  portée de 1,5 m.
- **Classe à points** ([D46](decisions.md#d46)) : `spellcastingType: "points"`, `spellRules.points`, multiclassage interdit
  et une seule réserve `meta: { "resource": "spell_points", "pool": true }`, donnée au niveau 1 et rendue au repos
  long. `test/fixtures/pointPack.ts` en est un exemple complet, avec des valeurs inventées.
- **Espèces, historiques et dons** ([D47](decisions.md#d47)) : `test/fixtures/originPack.ts` en est un exemple complet, avec des
  valeurs inventées.
  - Un don dont le propriétaire est un historique est donné par lui. Ses options ont le type `background_feature`, le tag
    `origin_option` et un `optionKey`.
  - `requiredSpeciesKey`, `requiredBackgroundKey` et `requiredFeatureKey` sont des clés du paquet, réservées aux dons.
    `levelRequired` est alors le niveau du personnage.
  - `meta.grantedSpells` dit comment se lancent les sorts donnés. Avec `castLevel`, la capacité a besoin d'utilisations, qui
    remplacent `countPerLongRest`.
  - Un `spell_grant` ([D48](decisions.md#d48)) : `countPerLongRest` est le nombre de lancements par repos long, au niveau
    `level` (`null` : à volonté ; `0` : aucun). `slotUse` est obligatoire : `none`, `optional` (seule valeur permise avec
    `0`) ou `required` (manifestations seulement, avec un nombre : chaque lancement dépense un emplacement de pacte).
  - `rollTables` contient les tables, et `rollTable` relie une capacité à l'une d'elles. Leurs lignes couvrent tout le dé.
  - Un sort cite les historiques qui l'ajoutent aux listes (`backgrounds`). Pour un sort public, c'est le champ
    `publicSpells` de l'historique. `rangeLabel` remplace une portée sans distance précise (« À vue »).
  - L'assistant lit `startingEquipment` et `suggestions`. Un objet se cherche d'abord dans le paquet, puis parmi les
    objets publics ; le contenu d'un sac est toujours public.
- **Nom d'une capacité qui porte un choix d'options** : c'est le titre que voit le joueur, même pour un `choice_carrier`.
- **Options propres à une classe** : elles ont le tag `class_option`, un `optionKey` et un propriétaire. Le choix qui
  les propose a la même clé dans son `optionSource`.
- **Objet créé par une capacité** ([D50](decisions.md#d50)) : `meta.pointStore.items` cite les clés des objets que la
  capacité crée, et qui gardent ses points. Un objet n'a qu'une capacité. Il est de type `equipment`, sans charges, sans
  harmonisation et sans autre effet que `store_item_bonus`, réservé à ces objets. Ses formes (`kind`) : `healing`,
  `damage` (dé et type), `summon_armor_class` et `no_material` (nom du sort). Une fois créé, il ne peut plus quitter la liste tant qu'il est actif sur une fiche.

### Commandes

L'instance visée doit déjà avoir le chargeur et la migration 0195. Donner le secret par l'environnement, jamais dans
l'URL, et éviter qu'il reste dans l'historique du terminal :

```bash
read -rs SEED_SECRET && export SEED_SECRET
npm run content:pack -- ~/homebrew-content/packs/<paquet> http://localhost:3000
```

Cette commande **n'écrit rien**. Elle affiche la base visée, les ajouts, les modifications et les retraits, puis les
options à ajouter pour écrire exactement ces changements :

| Option | Rôle |
|---|---|
| `--load=<code>` | Écrit ce que l'aperçu a montré. Le code ne vaut que pour cette base, ces fichiers et cet état du paquet |
| `--production` | Confirme l'écriture dans une base distante (HTTPS obligatoire) |
| `--create-pack` | Crée le paquet s'il n'existe pas. Personne n'y a accès |
| `--allow-removals` | Autorise le retrait des éléments absents des fichiers, sauf ceux qu'une fiche utilise encore |

Tout est écrit d'un coup, ou rien. Après une coupure, relancer l'aperçu : il dit si l'écriture a eu lieu.

Pour la production :

1. Vérifier que le code et la migration sont déployés, et que l'application applique toutes les règles du paquet.
2. Charger d'abord en local et contrôler le résultat.
3. Lancer l'aperçu vers la production et le relire **avant** d'écrire.
4. Écrire avec les options données, puis relancer l'aperçu : il doit répondre que le paquet est à jour.
5. Vérifier que le catalogue public n'a pas changé, puis donner les accès dans `/admin`.

Terminer par `unset SEED_SECRET`.

## Ce que voit un compte

Le modèle est dans [D49](decisions.md#d49).

- **Avec accès** : la création, la montée de niveau et la nouvelle fiche proposent le contenu privé, avec l'étiquette
  « Privé ». Un sort ou un objet privé ne s'ajoute qu'en ligne, une fois les modifications de la fiche envoyées. Un
  sort sans liste de classe s'ajoute sur la fiche, avec le filtre « Sans liste de classe ».
- **Sans accès** : les mêmes réponses que sans contenu privé.
- **Après un retrait** : la fiche garde ce qu'elle porte et reste jouable, même hors ligne, mais rien ne s'y ajoute et
  ses niveaux privés sont bloqués. Le brouillon de création perd ses choix privés et garde ses textes. Un onglet
  resté ouvert garde en mémoire le catalogue déjà chargé, jusqu'à sa prochaine lecture.
- **Déconnexion ou changement de compte** : l'appareil oublie les caches, le brouillon et les copies des fiches. Une
  fiche qui a des modifications en attente est mise de côté jusqu'au retour de son compte.

**Pour ajouter une route privée**, la placer dans `server/api/private-catalog/`, avec `getRequestPackIds(event)`, et
l'ajouter à `test/unit/privateCatalog.test.ts`. Ne jamais utiliser un préfixe que le service worker garde (voir
`runtimeCaching` dans `nuxt.config.ts`) : `no-store` ne suffit pas. Une page qui lit ces routes ne doit pas les appeler
pendant le rendu serveur, car son HTML reste 30 jours dans le cache.

## Contrôler qu'aucun nom privé n'est publié

Avant un commit, un push ou une PR :

```bash
npm run build
npm run check:private-names -- ~/homebrew-content/private-names.txt <message-de-commit.txt> <corps-de-pr.md>
```

La liste a un nom par ligne (`#` pour un commentaire) et reste hors du dépôt. La commande contrôle les fichiers suivis
ou nouveaux, les modifications indexées, les commits depuis `origin/main`, le nom de la branche, le build et les textes
donnés. Elle ignore les accents, la casse et les séparateurs. **Elle affiche des nombres, jamais les noms.** Elle
échoue si git ne peut pas ouvrir le dossier ; l'exécuter alors depuis Git Bash. Mettre `origin/main` à jour avant.
Elle ne repère pas une paraphrase : relire aussi les textes.

## Nommer ou retirer un admin

Aucune route n'écrit `users.is_admin` : le rôle se pose en SQL. Repérer d'abord le numéro du compte, puis
remplacer `<id>` par ce numéro.

Base locale :

```bash
npx wrangler d1 execute DB --local --command "SELECT id, provider, name, email, is_admin FROM users"
npx wrangler d1 execute DB --local --command "UPDATE users SET is_admin = 1 WHERE id = <id>"
```

Base de production (demande `npx wrangler login`) :

```bash
npx wrangler d1 execute DB --remote --command "SELECT id, provider, name, email, is_admin FROM users"
npx wrangler d1 execute DB --remote --command "UPDATE users SET is_admin = 1 WHERE id = <id>"
```

Pour retirer le rôle, la même commande avec `is_admin = 0`. Il est relu à chaque requête : le retrait s'applique
tout de suite, sans attendre la fin de la session.

## API

| Route | Rôle |
|---|---|
| `GET /api/access/packs` | Paquets et comptes autorisés |
| `POST /api/access/users/search` | Comptes dont le nom ou l'email contient `query` |
| `POST /api/access/packs/:packId/users` | Donne l'accès au compte `userId` |
| `DELETE /api/access/packs/:packId/users/:userId` | Retire l'accès |
| `GET /api/account/permissions` | Dit si le lien vers `/admin` doit s'afficher et si le compte a du contenu privé (tout compte connecté) |

`server/middleware/access-authz.ts` refuse tout `/api/access/**` sans session (401) ou sans le rôle admin (403).
Les routes à `SEED_SECRET` (`/api/admin/seed`, `/api/admin/ker-nethalas/**`, `/api/admin/content-packs/**`) sont
sous un autre préfixe et fonctionnent sans session.

`server/middleware/private-catalog-authz.ts` refuse tout `/api/private-catalog/**` sans session (401) et relit les
paquets du compte à chaque requête.

| Route du catalogue d'un compte | Rôle |
|---|---|
| `GET /api/private-catalog/{classes,species,species/:id,backgrounds,feats,invocations,class-features,progressions,feature-options,items}` | Comme la route publique du même nom, avec le contenu du compte |
| `GET /api/private-catalog/spells` | Sorts, par `classId`, `subclassId` et `backgroundId`, ou sans liste de classe (`unlisted=1`) |
| `GET /api/private-catalog/details` | Ce que demandent les cartes et les choix privés : descriptions, capacités, dons donnés, prérequis, types de créature |

| Route du chargeur | Rôle |
|---|---|
| `POST /api/admin/content-packs/preview` | Contrôle `payload` et dit ce qui changerait, sans rien écrire |
| `POST /api/admin/content-packs/load` | Écrit, avec le `digest` de l'aperçu, `createPack` et `allowRemovals` |
