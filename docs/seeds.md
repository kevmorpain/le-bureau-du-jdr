# Seeds

Les seeds peuplent la DB avec les données de référence (classes, espèces, sorts, objets…). Chaque seed est une fonction async dans `server/db/seeds/`.

## Comment lancer un seed

Les seeds s'exécutent via l'endpoint `POST /api/admin/seed`, protégé par le header `x-seed-secret`.

### En développement

Utiliser le skill `/seed-dev` (nécessite que `npm run dev` tourne dans un terminal séparé).

### En production (D1 Cloudflare)

Utiliser le skill `/seed-prod`. Le code doit être déployé au préalable (attendre que le CI ait tourné).

> ⚠️ Les seeds sont idempotentes mais relancer en prod consomme du quota D1. À réserver aux nouvelles données.

---

## État des seeds

Toutes les seeds de référence sont idempotentes — elles peuvent être relancées sans risque de doublon.

| Seed | Fichier | Idempotence | Notes |
|---|---|---|---|
| `abilityScores` | `ability_scores.ts` | `onConflictDoNothing` | |
| `damageTypes` | `damage_types.ts` | `onConflictDoNothing` | |
| `magicSchools` | `magic_schools.ts` | `onConflictDoNothing` | |
| `rollTables` | `roll_tables.ts` | Par (key, ruleset), resynchronisé | Tables à lancer (Pic de magie sauvage, Confusion, Espièglerie de nathair). **Avant les classes et les sorts** : leurs capacités et leurs sorts y renvoient |
| `characterSpecies` | `character_species.ts` | Vérification par nom | 15 entrées 2014 (espèces et sous-espèces à plat) |
| `elfLineage`, `lineages` | `elf_lineages.ts`, `lineages.ts` | Séquentiel, additif | Espèce = base + lignée ([D17](./decisions.md#d17)) : Elfe, Nain, Halfelin, Gnome, Tieffelin, Drakéide (`data/lineageSpecies.ts`) ; `elfLineage` est la compat Elfe seul |
| `classes` | `classes.ts` | Select + update/insert | |
| `backgrounds` | `backgrounds.ts` | `upsertByName` | |
| `barbare` … `warlock` | `[classe].ts` | Vérification par (classId, nom) | 12 classes, features + sous-classes. `warlock.ts` insère aussi le catalogue de manifestations occultes (`warlock_invocations.ts`, 33 entrées avec `featureType: 'eldritch_invocation'`) |
| `spells` | `spells.ts` | Par (nom, édition), resynchronisé ; liens ajoutés, et leur `source` resynchronisée | Insère aussi les associations `spell_classes` et `spell_subclasses`, mais n'en supprime jamais : retirer un lien demande une migration |
| `items` | `items.ts` | Par (type, nom) parmi les objets publics, resynchronisé | L'identifiant du seed ne sert que s'il est libre : les objets personnalisés prennent les suivants. Une migration ne fixe donc jamais l'identifiant d'un objet et ne modifie un objet qu'avec une condition sur `is_custom` (gardé par `test/unit/itemMigrationContracts.test.ts`) |
| `feats` | `feats.ts` | Par (nom, ruleset) | Dons, avec leurs effets |
| `characterSheets` | `character_sheets.ts` | Vérification par nom | **Dev uniquement** — commenté dans `run.ts` |

### Séparation prod / dev

`characterSheets` est commentée dans `run.ts` — elle crée des personnages de test qui n'ont pas leur place en prod.

---

## Contenu privé

Les seeds publics ne cherchent et ne modifient que des lignes sans `pack_id` ([D42](./decisions.md#d42)) : une ligne privée peut porter le même nom qu'une ligne publique. Toute nouvelle recherche par nom dans un seed ajoute donc `isNull(schema.<table>.packId)`, et toute migration qui lit ou modifie une table de contenu, une condition sur `pack_id` (gardé par `test/unit/contentPackContracts.test.ts`). Le contenu privé ne passe pas par les seeds : il a son chargeur ([D45](./decisions.md#d45), commandes dans [`private-content.md`](./private-content.md)).

Un nouveau type d'effet, champ de capacité ou format de données s'ajoute aussi aux schémas de `shared/content-packs/` (la compilation ou `test/unit/contentPackSeedContracts.test.ts` le signale). Toute nouvelle table, colonne ou règle dérivée qui relie une fiche à du contenu s'ajoute aux conditions de `server/utils/contentPackUsage.ts`, sinon le chargeur pourrait retirer un élément utilisé.

---

## Ordre d'exécution

```
Étape 1 (parallèle) : abilityScores, damageTypes, magicSchools, rollTables, characterSpecies, classes, backgrounds
Étape 2 (parallèle) : barbare, barde, clerc, druide, guerrier, magicien,
                       moine, paladin, rôdeur, roublard, ensorceleur, warlock
Étape 3 (séquentiel): spells → items → feats → lineages
(elfLineage : seulement par ?only= ; characterSheets : commentée)
```

L'étape 3 est séquentielle : `spells` génère des centaines de requêtes D1 (sorts + liens `spell_classes`), qui provoquent des locks D1 si une autre seed tourne en même temps.

---

## Pattern : helper `seedClass`

Toutes les classes utilisent le helper `server/db/seeds/lib/seedClass.ts`. Un seed de classe se résume à :

```ts
import { seedClass } from './lib/seedClass'
import { barbareName, barbareFeatures, barbareSubclasses } from './data/barbare'

export default async function seed() {
  return seedClass(barbareName, barbareFeatures, barbareSubclasses)
}
```

Le helper gère :
1. Retrouver la classe par nom (skip avec warning si absente)
2. Insérer les features de classe (idempotent par `classId + name`)
3. Upsert les sous-classes (idempotent par `classId + name`)
4. Insérer les features de sous-classe (idempotent par `subclassId + name`)
5. Lier les effets via `feature_effects` (`onConflictDoNothing`)
6. Lier la table à lancer d'une feature (`rollTable: 'wild_magic_surge'` → `features.roll_table_id`). Les
   clés sont résolues avant toute écriture : si `rollTables` n'a pas tourné, le seed échoue sans rien écrire

Retourne `{ featuresInserted, subclassesInserted }`.

### Ajouter une nouvelle classe

1. Créer `server/db/seeds/data/[classe].ts` avec `[classe]Name`, `[classe]Features`, `[classe]Subclasses`
2. Créer `server/db/seeds/[classe].ts` (3 lignes, voir pattern ci-dessus)
3. Exporter depuis `server/db/seeds/index.ts`
4. Ajouter l'appel dans l'étape 2 de `server/db/seeds/run.ts`
5. Si la classe incante, lui donner `spellcastingType`, `spellcastingAbility` et `spellRules` dans `data/classes.ts` (règles dans
   `data/spellRules.ts`) ; si c'est une de ses sous-classes, `spellcastingAbility` et `spellRules` sur la sous-classe. Sans
   règles valides, le serveur refuse tous ses sorts ([D44](./decisions.md#d44))

---

## Pattern : helper `upsertByName`

Pour les seeds simples (check-by-name + insert) : `server/db/seeds/lib/upsertByName.ts`.

Utilisé par `backgrounds.ts` et `spells.ts`.

---

## Sorts et associations classe

Les sorts vivent dans `server/db/seeds/data/spells.ts`. Les associations sorts↔classes sont dans `server/db/seeds/data/spell_class_mappings.ts` — un fichier dédié pour ne pas surcharger le data file.

Ajouter un sort à une classe :
```ts
// spell_class_mappings.ts
{ spellName: 'Nouveau sort', classNames: ['Magicien', 'Barde'] },
```

Le seed insère automatiquement les liens `spell_classes` (table de jointure `spellId × classId`) en même temps que les sorts. Il n'en supprime jamais : un lien retiré du fichier doit l'être aussi par une migration.

Les classes viennent de la fiche AideDD du sort (`class='classe'`). Celles qu'un autre livre ajoute (`class='tcoe'`, pour Tasha) vont dans `spell_class_mappings_tasha.ts` avec `source: 'tasha'` : `spell_classes.source` ne les montre qu'avec le contenu étendu, même si le sort est du socle. `spellSeedData.test.ts` vérifie que chaque sort a au moins une classe hors de ces ajouts.

Un sort qu'une seule sous-classe permet d'avoir n'est pas lié à sa classe :
- **ajouté à la liste**, il s'apprend comme les autres (patrons de l'Occultiste) : `spell_subclass_mappings.ts`, que le même seed écrit dans `spell_subclasses` ;
- **donné et toujours préparé** (domaine, serment, cercle de la terre) : un effet (`alwaysPreparedSpells.ts`).

---

## Données de référence : fichiers `data/`

| Fichier | Contenu |
|---|---|
| `classes.ts` | 12 classes D&D 5e |
| `character_species.ts` | 13 espèces/sous-espèces avec traits et effets |
| `[classe].ts` | Features + sous-classes par classe (12 fichiers) |
| `warlock_invocations.ts` | 33 manifestations occultes (PHB 2014 + TCoE) avec prérequis et effets (`spell_grant`, `eldritch_blast_modifier`, `pact_weapon_modifier`, `sight_modifier`, `skill_proficiency`, `advantage`…) |
| `spells.ts` | Les sorts du catalogue d'origine (`baseSpells`) avec composantes, dégâts/soins, DC, concentration, rituel, plus un fichier par tranche de niveau du socle (`spells_niveau_N.ts`, avec ses liens de classes), fusionnés à la fin du fichier |
| `spell_class_mappings.ts` | Associations sorts↔classes |
| `spell_class_mappings_tasha.ts` | Classes que Tasha ajoute à des sorts du socle |
| `spell_subclass_mappings.ts` | Sorts qu'une sous-classe ajoute à la liste de sa classe ; ceux des patrons viennent de `warlockPatronSpells.ts`, qui en tire aussi le texte des capacités |
| `rollTables.ts` | Tables à lancer, clé canonique dans `shared/rules/rollTables.ts` ; Pic de magie sauvage et Réincarnation repris d'AideDD, les tables de sort Confusion et Espièglerie de nathair écrites par nous |
| `items.ts` | Objets (armes, armures, équipement, outils) |

Ces fichiers font autorité sur les valeurs de référence — en cas de divergence avec la DB, la DB a tort.

---

## Rédaction du contenu seedé

Descriptions de capacités, sorts et tables s'affichent telles quelles sur la fiche. Le texte vient
d'AideDD ([D16](./decisions.md#d16), méthode : [`dnd-5.5.md`](./dnd-5.5.md) §4), avec ces conventions :

- **Sorts : le PHB et le SRD au texte exact, le hors-PHB réécrit.** La description d'un sort du PHB ou du SRD est celle de la fiche AideDD, extraite du HTML brut, sans paraphrase ; un sort d'un autre livre (Xanathar, Tasha…) se réécrit en français en gardant tous les nombres, ce qu'un script compare à la fiche ([D35](./decisions.md#d35)). Les faits se lisent dans ce texte exact ; ni le texte ni les faits ne passent par un sous-agent. Un tableau de la fiche reste dans la description en tableau Markdown (`| A | B |` puis `| --- | --- |`, rendu par `LightMarkdown`) ; seul un tirage (d100…) que le texte appelle « la table ci-dessous » devient une table à lancer.
- **Quantités de ressources en chiffres** : « 1 action », « 1 action bonus », « 2 points de
  sorcellerie ». Une action ou un point se dépense : le chiffre dit d'un coup d'œil combien il en
  faut. Pas d'élision devant un chiffre : « est **de** 1 action », jamais « d'1 action » (précédent :
  `ensorceleur_metamagic.ts`, « Sort accéléré »). Ne vise que les quantités : « votre réaction »,
  « un emplacement de sort de niveau 1 » restent en toutes lettres.
- **Corriger les fautes, pas la règle** : on corrige l'orthographe et la grammaire du texte repris
  (accords, conjugaison, « œil »), pas une tournure correcte, même maladroite. Une reformulation peut
  déplacer la règle ; elle se propose, elle ne s'applique pas au passage.
- **Chercher la convention avant de réécrire** : avant de changer une tournure, regarder comment les
  seeds l'écrivent déjà, par exemple :
  `grep -rhoE "(1|une) action( bonus)?" server/db/seeds/data/ | sort | uniq -c`.

Le stock n'est pas encore uniforme (des « une action » subsistent) : la convention s'applique au
contenu neuf ou retouché, l'harmonisation du reste est un chantier à part.

---

## `classes.spellcastingAbility` : valeurs de référence

| Classe | Caractéristique |
|---|---|
| Barde | `cha` |
| Clerc | `wis` |
| Druide | `wis` |
| Ensorceleur | `cha` |
| Magicien | `int` |
| Occultiste | `cha` |
| Paladin | `cha` |
| Rôdeur | `wis` |
| Barbare, Guerrier, Moine, Roublard | `null` (non-lanceurs par défaut) |

Une classe qui n'incante pas peut avoir une sous-classe lanceuse, dont la caractéristique est `subclasses.spellcastingAbility` (Chevalier occulte, Escroc arcanique → `int`).

## `spellRules` : règles de sorts

`data/spellRules.ts` porte les règles de sorts des 8 classes lanceuses et de 3 sous-classes ([D44](./decisions.md#d44)). Les seeds
`classes` et `seedClass` les resynchronisent sur les lignes publiques. La migration 0188 pose les mêmes valeurs
(`test/unit/spellRulesMigration.test.ts`) : modifier l'une demande une nouvelle migration.
