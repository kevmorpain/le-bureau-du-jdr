# Character Builder — Document de référence

Formulaire de création de personnage D&D 5e (2014) en 7 à 9 étapes, inspiré de l'interface de Baldur's Gate 3.
Accessible via `/characters/new`.

## Contexte technique

- **Stack** : Nuxt 4 + Vue 3 + Nuxt UI (dark, amber) + TypeScript
- **État** : `useCharacterBuilder` composable (`useState('character-builder')`), brouillon persisté en
  localStorage (`character-builder-state`, réécrit à chaque changement) et relu par l'initialiseur du
  `useState`. Pour que cette relecture ait lieu au rechargement complet, `/characters/new` est rendue
  **côté client uniquement** (`routeRules` `ssr: false` dans `nuxt.config.ts`, gardé par
  `test/unit/routeRules.test.ts`) : rendue en SSR, la page sérialiserait l'état vide dans le payload,
  qui l'emporte à l'hydratation — et la première modification écraserait le brouillon.
  L'étape courante n'est pas persistée : un rechargement repart de l'étape Race, brouillon intact.
- **Données riches** : `app/data/character-builder.ts` (races, classes, backgrounds) — hardcodées côté frontend car la DB ne stocke pas ces infos détaillées
- **Contenu privé** ([D49](./decisions.md#d49)) : pour un compte qui y a accès, `useContentCards` ajoute ses cartes (`private-<id>`) à celles du code, et `useCatalogUrl` lit `/api/private-catalog/**`. Un nom ne désigne qu'une ligne publique. `useDraftAccess` et `pruneDraft` enlèvent du brouillon ce qu'un retrait d'accès confirmé interdit, et gardent les textes
- **Soumission** : POST `/api/character_sheets` étendu, crée character_sheets + character_classes + character_ability_scores + character_choices + character_proficiency_overrides + character_spells + character_inventory

---

## Architecture des fichiers

```
app/pages/characters/new.vue                   ← orchestrateur (remplace l'existant)
app/composables/useCharacterBuilder.ts         ← état global (brouillon en localStorage, page non SSR)
app/composables/useBuilderSheetProjection.ts   ← récap/aperçu calculés par le calculateur de la fiche
app/data/character-builder.ts                  ← données riches D&D 5e
app/components/character_builder/
  BuilderShell.vue                             ← layout 3 colonnes responsive
  BuilderSidebar.vue                           ← navigation étapes avec valeur sélectionnée
  BuilderPreview.vue                           ← aperçu droit temps réel
  BuilderSummary.vue                           ← écran final avant soumission
  StepRace.vue                                 ← Étape 1
  StepClass.vue                                ← Étape 2
  StepBackground.vue                           ← Étape 3
  StepAbilities.vue                            ← Étape 4
  StepSpells.vue                               ← Étape 5 (casters uniquement)
  StepDescription.vue                          ← Étape 6
  StepEquipment.vue                            ← Étape 7
  FeatCards.vue                                ← dons à prendre, verrouillés si un prérequis manque
  BuilderChoices.vue                           ← choix d'un historique ou d'un don
  AbilityScorePicker.vue                       ← bonus au choix d'une espèce (`ability_scores`)
```

---

## BuilderState — shape complet

```ts
interface BuilderState {
  // Étape 1 — Race
  raceId: string | null           // clé interne ex: 'elf', 'human'
  isVariantHuman: boolean         // true = humain variante (+1+1+compétence)
  subraceId: string | null        // ex: 'high-elf', 'hill-dwarf'
  halfElfBonuses: string[]        // 2 carac. choisies (pas CHA) ex: ['str','dex']
  variantHumanBonuses: string[]   // 2 carac. choisies (toutes 6) ex: ['int','wis']
  variantHumanSkill: string | null // compétence bonus ex: 'arcana'
  selectedLanguages: string[]     // langue au choix de l'Humain variant (clé : 'elvish'…)
  choicePicks: Record<number, Array<string | number>> // picks des points de choix (espèce, lignée, historique, classe, règle générale), par id de progression
  featurePicks: Record<number, number[]> // options de feature (style de combat, 2ᵉ style du Champion, pacte, manifestations, Métamagie, manœuvres, disciplines élémentaires), par id de progression
  abilityScorePicks: Record<number, Partial<Record<AbilityKey, number>>> // bonus au choix de l'espèce, par id de progression
  hadPrivateContent: boolean      // le brouillon peut contenir du contenu privé : il est contrôlé à l'ouverture
  dragonAncestry: string | null   // ex: 'red', 'gold'

  // Étape 2 — Classe
  classId: string | null          // ex: 'wizard', 'fighter'
  subclass: string | null         // nom affiché de la sous-classe ex: 'École d\'Évocation'
  subclassId: number | null       // son identifiant ; null dans un ancien brouillon : `subclass` désigne alors une sous-classe publique
  skills: string[]                // compétences choisies ex: ['arcana', 'history']
  level: number                   // 1–20

  // Étape 3 — Caractéristiques
  abilityMethod: 'standard' | 'pointbuy' | 'roll'
  abilities: Record<string, number | null>   // scores de base AVANT bonus raciaux
  abilityAssigns: Record<string, number>     // index dans le tableau standard
  pbScores: Record<string, number>           // scores achat de points
  rolledSets: { dice: number[], total: number }[] | null

  // Étape 4 — Sorts (casters uniquement)
  selectedCantrips: number[]   // IDs de sorts (table spells en DB)
  selectedSpells: number[]

  // Étape 5 — Description
  name: string
  backgroundId: string | null  // clé interne ex: 'sage', 'criminal'
  alignment: string | null     // ex: 'lg', 'cn'
  personality: string
  ideals: string
  bonds: string
  flaws: string
  // Identité & description (facultatif) — mêmes colonnes que character_sheets
  age: string; height: string; weight: string
  eyes: string; hair: string; skin: string
  deity: string
  backstory: string
  allies: string
  portraitUrl: string

  // Étape 6 — Équipement
  equipmentSelection: {
    options: Record<string, number>   // option choisie par groupe, clé `class:fighter:2` ; absent = première option
    picks: Record<string, string>     // objet choisi pour un « au choix », clé `class:fighter:0:1:0` (groupe:option:position)
  }                                   // la liste finale (`startingEquipment`) se dérive, elle n'est pas stockée

  // Accessoires de la faveur de Pacte (le pacte, les manifestations, le style de combat et la Métamagie sont des picks de `featurePicks`)
  pactWeaponItemName: string | null            // nom item si le pacte pris est celui de la Lame
  selectedPactBoonCantripIds: number[]         // 3 cantrips si le pacte pris est celui du Tome
}
```

---

## Les étapes

### Étape 1 — Race (`StepRace.vue`)

**But** : Choisir la race/espèce du personnage. Impact : bonus de carac., vitesse, traits, langues, vision dans le noir.

**Données** : `RACES` depuis `app/data/character-builder.ts`.

**UI** :
- Grille responsive de cartes races : `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3`
- Carte : emoji (text-4xl), nom (font-bold), bonus en amber (ex: "+2 FOR +1 CHA"), description courte
- Clic → expansion inline de la carte : traits raciaux (bullet · amber), tags vitesse/taille, vision dans le noir si applicable
- Carte sélectionnée : `border-amber-500 bg-amber-500/10`

**Section Sous-races** (apparaît si race choisie a des subraces) :
- Même grille de cartes, style compact
- Races avec subraces : Elfe (Haut-Elfe, Elfe des Bois, Drow), Nain (Nain des Collines, Nain des Montagnes), Halfelin (Pied-Léger, Robuste), Gnome (des Rochers, des Forêts)

**Cas spéciaux** :
- **Humain** : toggle "Humain classique / Humain Variante" — variante donne +1+1 à 2 carac. au choix + 1 compétence bonus parmi toutes
- **Humain Variante** : picker +1+1 (6 boutons, max 2) + select compétence bonus
- **Demi-Elfe** : picker +1+1 (5 boutons STR/DEX/CON/INT/WIS uniquement, max 2)
- **Drakéide** : picker ascendance draconique (grille 10 types), obligatoire pour valider
- **Choix de l'espèce** : un sélecteur (`ChoicePointPicker`) par point de choix de l'espèce ou de la lignée,
  lu dans le catalogue — Polyvalence du Demi-elfe, outil du Nain, langue de l'Humain, du Demi-elfe, du
  Haut-elfe et de la Fadette, sort mineur du Haut-elfe, caractéristique d'incantation de la Fadette
  (Intelligence, Sagesse ou Charisme). Les valeurs déjà acquises ailleurs sont masquées.
  Obligatoires pour passer l'étape ; envoyés en `choicePicks`.
- **Humain Variante** : aucune espèce liée, donc pas de point de choix : sa langue au choix passe par
  `selectedLanguages` et part en ajout manuel (avec le commun).

**Validation step** :
```ts
raceId !== null
&& (pas de sous-races || subraceId !== null)
&& (raceId !== 'half-elf' || halfElfBonuses.length === 2)
&& (raceId !== 'dragonborn' || dragonAncestry !== null)
&& (!isVariantHuman || (variantHumanBonuses.length === 2 && variantHumanSkill !== null))
```

**Sidebar** : affiche `race.name` (+ subrace si applicable) sous l'étape "Race"

**DB mapping** (`app/data/character-builder.ts`) :
```ts
// Noms exacts en DB (character_species.name) :
'high-elf'        → 'Haut-elfe'
'wood-elf'        → 'Elfe des bois'
'drow'            → null (pas en DB — ignorer ou utiliser 'Elfe des bois')
'hill-dwarf'      → 'Nain des collines'
'mountain-dwarf'  → 'Nain des montagnes'
'lightfoot'       → 'Halfelin pied-léger'
'stout'           → 'Halfelin robuste'
'human'           → 'Humain'
'variant-human'   → 'Humain'
'dragonborn'      → 'Drakéide'
'rock-gnome'      → 'Gnome des rochers'
'forest-gnome'    → 'Gnome des forêts'
'half-elf'        → 'Demi-elfe'
'half-orc'        → 'Demi-orc'
'tiefling'        → 'Tieffelin'
```

---

### Étape 2 — Classe (`StepClass.vue`)

**But** : Choisir la classe, le niveau, les compétences, le style de combat (si applicable) et la sous-classe (si niveau atteint).

**Données** : `CLASSES` depuis `app/data/character-builder.ts`.

**UI** :
- Grille 3×4 de cartes classes (emoji, nom, rôle, dé de vie, jets de sauvegarde)
- Chaque classe a une couleur propre (voir `CLASSES`) — exposée comme couleur Nuxt UI nommée (`barbarian`, `bard`…) via `nuxt.config.ts` + `app.config.ts`, utilisable dans `<UBadge :color="cls.id">`
- Après sélection de classe, afficher en dessous :
  1. **Sélecteur de niveau** (1–20, grille de boutons 4×5) avec jalons surlignés
  2. **Capacités de classe** (liste des features de départ)
  3. **Compétences** (X au choix parmi N) : toggle buttons
  4. **Outils au choix** (Barde, Moine) : point de choix du porteur de maîtrises de la classe, obligatoire
  5. **Options de feature** (`FeaturePickPicker`, un par point de choix de `featurePickChoices`) : style de combat (Guerrier/Paladin/Rôdeur), 2ᵉ style du Champion, faveur du Pacte (Occultiste niveau ≥ 3), manifestations occultes (niveau ≥ 2, nombre = `count` du point de choix), Métamagie (Ensorceleur niveau ≥ 3), manœuvres (Maître de guerre) → `state.featurePicks[progressionId]`, dans l'ordre de `FEATURE_PICK_KINDS` (le pacte avant les manifestations qui en dépendent). Une carte dont le niveau est atteint mais dont le prérequis (pacte, sort connu, manifestation) ne l'est pas est verrouillée, avec sa raison ; une option prise par un autre point de choix est masquée (le 2ᵉ style diffère du 1er). Le pacte pris se lit dans le nom de l'option choisie (`pactBoon`, calculé), de même que les manifestations choisies (`invocationPickIds`).
  6. **Sous-classe** si niveau atteint : cartes radio

**Compétences maîtrisées** (`useCharacterBuilder`) : `proficientSkills` = compétences de classe choisies +
sources fixes (`grantedSkillSources` : octrois `skill_proficiency` de l'espèce — ex. Sens aiguisés,
Menaçant —, compétence de l'Humain variant, historique). Trois usages :

- **Expertise** : les options sont `proficientSkills` (AideDD, Roublard : « choisissez deux des
  compétences que vous maîtrisez » ; même règle pour le Barde).
- **Doublon** : `classSkillConflicts` = compétence de classe choisie déjà accordée par une source fixe ;
  avertissement non bloquant (StepClass, StepDescription) qui nomme la source (`classSkillConflictLabels`).
- **Picker Doué** (StepFeats/StepAsi) : `proficientSkills` exclues ; un choix devenu doublon après coup
  reste affiché et signalé, pour rester désélectionnable.

Les effets d'espèce arrivent en asynchrone (`/api/catalog/species/[id]`) : la purge des picks
d'expertise devenus non maîtrisés attend `effectsLoaded` (`useSpeciesLineages`), sinon un pick restauré
sur une compétence d'espèce serait perdu avant leur arrivée. Les compétences de Polyvalence (point de choix
d'espèce) comptent comme d'espèce ; non couvertes : celles des dons (Doué) ou des manifestations dans ces
trois usages.

**Validation step** :
```ts
classId !== null
&& skills.length === CLASSES.find(c => c.id === classId)?.skillChoices.count
&& featurePickChoices.every(c => validFeaturePicks(c).length === c.count)   // une option que le niveau ne propose plus ne compte pas
```

**Sidebar** : affiche `${className} niv.${level}`

**DB mapping** : résolution par nom dans la table `classes`
```
'barbarian' → 'Barbare'
'bard'      → 'Barde'
'cleric'    → 'Clerc'
'druid'     → 'Druide'
'fighter'   → 'Guerrier'
'monk'      → 'Moine'
'paladin'   → 'Paladin'
'ranger'    → 'Rôdeur'
'rogue'     → 'Roublard'
'sorcerer'  → 'Ensorceleur'
'warlock'   → 'Occultiste'
'wizard'    → 'Magicien'
```
Sous-classes : résolution par `name` dans la table `subclasses`.

---

### Étape 3 — Historique (`StepBackground.vue`)

**But** : choisir l'historique **avant** les dons et les sorts, qu'il peut changer (prérequis, don donné, sorts ajoutés
aux listes). Même place pour tous les comptes.

**UI** :
- **Historique** : grille de cartes (nom, description courte, compétences en amber)
  - Carte sélectionnée : affiche bonus de compétences + feature de l'historique
  - Les variantes PHB d'un historique sont des historiques à part entière (ex. **Marchand de guilde**,
    variante de l'Artisan de guilde) : une variante ne fait que substituer des valeurs
- **Choix de l'historique** : un sélecteur par point de choix de l'historique (langues, outil « au choix »),
  lus dans le catalogue ; le Marchand de guilde prend les outils de navigateur OU une langue (`orLanguages`).
  Obligatoires pour passer l'étape.
- **Maîtrise en double** : une compétence d'espèce que l'historique accorde aussi, ou un outil de classe
  aussi accordé par l'historique, est signalé ; un remplacement de même nature est proposé, facultatif
  (AideDD : « il peut choisir »).
- **Historique privé** : ses options, le don qu'il donne et les choix de ce don, obligatoires. Un type de créature
  qui ne convient pas est signalé, sans bloquer. Le choisir ou le quitter vide les sorts choisis
  (`selectBackground`).

**Validation step** : un historique (nom et 2 compétences s'il est personnalisé), et tous les choix obligatoires.

**DB mapping** : `name` parmi les lignes publiques de `backgrounds`, ou l'identifiant de la carte privée

---

### Étape 4 — Caractéristiques (`StepAbilities.vue`)

**But** : Définir les 6 valeurs de carac. via 3 méthodes. Les bonus raciaux s'ajoutent automatiquement dans l'aperçu.

**UI** :
- 3 onglets : Tableau standard | Achat de points | Jet de dés
- **Tableau standard** : 6 scores cliquables (15/14/13/12/10/8) + 6 cases carac. à remplir par clic
- **Achat de points** : budget 27 pts, +/− par carac. (8–15), coût non linéaire
- **Jet de dés** : bouton "Lancer" → génère 6 sets 4d6 drop lowest, assigner comme tableau standard
- Grille 3×2 des caractéristiques : score final (base+racial), modificateur

**Validation step** :
```ts
ABILITIES.every(ab => abilities[ab] !== null)
```

**Sidebar** : affiche "Assigné ✓" ou "X/6 assignées"

---

### Étape 5 — Sorts (`StepSpells.vue`)

**But** : Choisir les sorts de départ pour les classes incantateurs.

**Affiché uniquement si** : la classe incante (`classes.spellcasting_type` du catalogue, lu par `resolveClassSpellcasting`) ou sa sous-classe est lanceuse, ou leurs règles de sorts manquent ([D44](./decisions.md#d44)) : l'étape propose alors de recharger et reste bloquée

**UI** :
- Bandeau stats d'incantation : DD de sort, bonus d'attaque, carac. d'incantation, emplacements par niveau
- Onglets : Sorts mineurs | Sorts connus (ou "Grimoire", "Sorts préparés" selon `spell_rules.learning`)
- Cartes sorts : nom, école (colorée), portée, concentration/rituel, ▾ pour description
- Sélection par clic (dot amber si sélectionné)

**Validation step** :
```ts
const cantripsOk = cantripsNeeded === 0 || selectedCantrips.length >= cantripsNeeded
const spellsOk = spellsNeeded === 0 || selectedSpells.length >= spellsNeeded
cantripsOk && spellsOk
```

**Données** : `/api/spells?className=X&subclassId=Y`, ou `/api/private-catalog/spells?classId=X&subclassId=Y&backgroundId=Z` avec du contenu privé (`getClassSpellQuery`). Une classe à points affiche ses points au lieu des emplacements. Si son mode de rituel est `any`, les rituels des autres listes de classe ont leur section et comptent dans la limite

**Sidebar** : affiche le nombre de sorts sélectionnés

---

### Étape 6 — Description (`StepDescription.vue`)

**But** : Donner une identité au personnage : nom, alignement, traits de personnalité.

**UI** :
- **Nom** : grand input (font-size 18px, fond panel)
- **Alignement** : grille 3×3 (code court LB/NB/CB…, nom complet, description)
- **Traits de personnalité** : 4 textareas (Personnalité, Idéaux, Liens, Défauts)
  - Chaque textarea a un bouton "+ Suggestions" qui affiche les suggestions de l'historique
- **Apparence & histoire** *(facultatif, replié par défaut)* : âge, taille, poids, yeux, cheveux,
  peau, divinité, URL de portrait, histoire du personnage, alliés & organisations
  - Aucun impact sur les règles — ces champs alimentent la section **Identité** de la fiche
    (mêmes colonnes `character_sheets`, cf. [character-sheet.md](character-sheet.md))
  - Non requis par la validation d'étape

**Validation step** :
```ts
name.trim() !== '' && alignment !== null
```

**Sidebar** : affiche le nom

---

### Étape 7 — Équipement (`StepEquipment.vue`)

**But** : Choisir l'équipement de départ de la classe + celui de l'historique, tels que les écrit AideDD.

**Données** : `equipment` de chaque classe et historique dans `app/data/character-builder.ts`, des
**références** typées par `shared/rules/startingEquipment.ts` ([D28](./decisions.md#d28)) : un objet du
catalogue (nom, quantité), un choix d'objet par sélecteur (`SIMPLE_WEAPON`, `HOLY_SYMBOL`, `ARTISAN_TOOL`…),
un sac (`EQUIPMENT_PACKS`, déplié en objets), de l'or. Un groupe est fixe (`fixed`) ou à options (`options`).

**UI** :
- **Un bloc par groupe** : options en boutons (libellé dérivé des références), puis, pour l'option choisie, le
  contenu du sac et un sélecteur d'objet par choix (armes, instruments, outils, focaliseurs, symboles sacrés), lus dans le catalogue
- **Groupe fixe** : « Inclus automatiquement »
- **Récapitulatif** : l'inventaire final avec quantités, et l'or

**Validation step** : tous les choix d'objet sont faits (`startingEquipment.missingPicks` vide).

**DB mapping** : `resolveLines` joint chaque ligne au catalogue (nom exact, `itemType` si la référence le précise), dans le paquet de la classe ou de l'historique d'abord, puis parmi les objets publics ; un objet privé choisi garde son identifiant (`getPickValue`) ; une
ligne introuvable bloque la création avec un message, rien n'est jeté. Les choix mémorisés sont préfixés par l'origine
(`class:<id>`, `background:<id>`) : changer de classe ne garde pas les choix de la précédente.

**Sidebar** : affiche le nombre d'objets

---

## Écran de résumé (`BuilderSummary.vue`)

Affiché après validation de l'étape 7 (bouton "Terminer").

**UI** :
- Emoji + Nom du personnage (large)
- Race · Classe niv.X · Historique · Alignement
- Grille 3×2 : PV max, CA, Vitesse, Initiative, Maîtrise, Perception passive
- Grille 6 carac. : score + mod
- Jets de sauvegarde + Compétences (indicateur de maîtrise de la fiche : maîtrise / expertise)
- Boutons : "Créer le personnage" (POST → redirect vers fiche) + "Modifier" (retour étape)

**Récap ≡ fiche** : jets de sauvegarde, compétences, initiative, perception passive et PV max ne sont
pas recalculés par le builder. `useBuilderSheetProjection` projette l'état du builder dans les canaux
que le GET de la fiche fournit à `useCharacterAbilities`, et c'est ce calculateur de la fiche qui les
produit :

| Canal de la fiche | Projection du builder |
|---|---|
| `proficiencyOverrides` | compétence de l'Humain variant (payload `variantHumanSkill`), en ajout |
| `choiceEffects` | `state.skills` + compétences des points de choix (Polyvalence, remplacements) + `expertiseSkills` en `skill_expertise` |
| `classSavingThrowEffects` | `proficiencies.savingThrows` de la classe dans `/api/catalog/classes` (porteurs en base, comme la fiche) |
| `backgroundEffects` | compétences de l'historique, seedé ou personnalisé (payload `customBackgroundSkills`, rangées dans l'historique créé) |
| `speciesEffects` | effets du catalogue (`/api/catalog/species/[id]`, base + lignée choisie) ; aucun pour l'Humain variant |
| `featureEffects` | capacités de classe et de sous-classe acquises au niveau choisi (`/api/catalog/class-features`, `useClassFeatureEffects`, même garde de niveau que la fiche) + dons persistés (`chosenFeatIds`, résolus par `resolveFeatEffects`) + manifestations |

Les scores de base projetés sont `finalAbilities` : les `ability_increase` sont retirés des effets pour
ne pas être comptés deux fois. `finalAbilities` ajoute les `ability_increase` des capacités de classe
(Champion primitif) aux bonus d'espèce, d'ASI et de dons, et borne le total par `resolveAbilityScore`
(`shared/rules/abilityScores.ts`) : 20, relevé par les `ability_max_increase` de l'espèce, des dons et des
capacités. Le plafond de 20 des paliers d'ASI (`StepAsi`) reste celui de la règle des ASI.
`BuilderPreview` lit la même projection. Hors projection : la CA (armure équipée) et la vitesse
(`speed_bonus` de classe, qui dépend de l'armure portée).

---

## BuilderPreview — calculs live

```ts
// Bonus raciaux
const raceBonuses = computed(() => { /* from RACES data */ })

// Scores finaux
const finalAbility = (ab: string) => (state.abilities[ab] ?? 0) + (raceBonuses.value[ab] ?? 0)
const mod = (score: number) => Math.floor((score - 10) / 2)

// PV : part « dés » (stockée) puis maximum affiché (dérivé) — shared/rules/hitPoints.ts, voir D19
const hpBase = averageBaseHitPoints(hitDie, level, mod(finalAbility('con')))   // ou jets / saisie manuelle
// niv 1 = dé au maximum, niveaux suivants = ⌈dé/2⌉ + 1 ; minimum 1 PV par niveau (hitPointGain)
const hpMax = hpBase + level * mod(finalAbility('con'))   // + bonus par niveau des dons, ajoutés par la projection

// CA sans armure
const baseAC = 10 + mod(finalAbility('dex'))

// Vitesse
const speed = subraceData?.speed ?? raceData?.speed ?? 9 // en mètres

// Bonus de maîtrise
const profBonus = Math.ceil(level / 4) + 1
```

PV max affichés, initiative, perception passive et compétences : `useBuilderSheetProjection` (voir
« Récap ≡ fiche » ci-dessus). Le builder n'envoie que `hpBase` (la part « dés ») ; un dé non lancé compte pour sa
valeur moyenne, et la saisie manuelle d'un total se convertit en `hpBase` (borné à `[niveau, niveau × dé]`, comme
le contrôle du serveur).

---

## Conventions UI (obligatoire pour tous les agents)

```css
/* Fond */
bg-(--ui-bg)          /* fond principal */
bg-(--ui-bg-elevated) /* fond panneaux */

/* Accent amber */
text-amber-400
border-amber-500/40
bg-amber-500/10

/* Carte sélectionnée */
border-amber-500 bg-amber-500/10

/* Carte non sélectionnée */
border-(--ui-border) bg-(--ui-bg-elevated)

/* Labels de section */
text-xs font-bold uppercase tracking-widest text-muted   /* min 12px */

/* INTERDIT */
text-[10px], text-[11px]  /* aucune taille < 12px */
```

**Composants Nuxt UI à utiliser** : `UCard`, `UButton`, `UBadge`, `UProgress`, `USeparator`, `UTooltip`

**Pas de `UForm`** : le builder gère son propre état et validation via computed.

**Responsive** :
- `lg:grid-cols-3` → 3 colonnes desktop/tablette landscape
- `sm:grid-cols-2` → 2 colonnes tablette portrait
- `grid-cols-1` → 1 colonne mobile

---

## Layout BuilderShell

```
┌────────────────────────────────────────────────────────────────────┐
│ HEADER (sticky, h-11)                                              │
│ ← Fiches | Création de personnage | D&D 5e 2014                   │
├─────────────┬───────────────────────────────────┬─────────────────┤
│ SIDEBAR     │ ZONE CENTRALE                      │ PREVIEW         │
│ w-48 shrink-0│ flex-1 overflow-y-auto            │ w-56 shrink-0   │
│ sticky      │                                    │ sticky          │
│             │ [slot: step content]               │                 │
│ ○ Race      │                                    │ Progression     │
│   Elfe…     │                                    │ Identité        │
│ ● Classe    │                                    │ Stats           │
│ ○ Carac.    │ ─────────────────────────────────  │ Carac.          │
│ ○ Sorts     │ ← Précédent      Suivant →         │ Compétences     │
│ ○ Descr.    │                                    │                 │
│ ○ Équip.    │                                    │                 │
└─────────────┴───────────────────────────────────┴─────────────────┘

Mobile (<lg) :
- Sidebar → pills horizontales en haut (icône + label, scroll horizontal)
- Preview → accordéon dépliable en bas (collapsed par défaut)
```

---

## POST `/api/character_sheets` — endpoint implémenté

`server/api/character_sheets/index.post.ts` crée en séquence :
1. `character_sheets` insert (name, speciesId, alignment, backgroundId)
2. `character_classes` insert (classId, level, isMain, subclassId)
3. `character_ability_scores` × 6 insert (scores de **base** — les bonus d'espèce sont dérivés sur la fiche via les `effects`, PAS stockés ici. Seuls les bonus d'espèce *au choix* (Demi-elfe, Humain variant, Fadette : `chosenRaceAbilityBonuses`) sont cuits dans la base. Ceux d'un point de choix `ability_scores` n'y sont jamais : ils sont enregistrés dans `character_choices`, et la fiche les ajoute à la lecture, avec ceux de l'espèce.)
4. Compétences : choix de classe et d'expertise en `character_choices` ; compétences d'un historique personnalisé dans cet historique ; compétence et langues de l'Humain variant en `character_proficiency_overrides` ([D27](./decisions.md#d27))
5. `character_spells` insert (isKnown: true, `classId` = la classe créée ; isPrepared: true, sauf grimoire du Magicien où seuls les sorts de `preparedSpellIds` le sont) — après `learnedSpellsError` (liste, niveau, nombre, écoles)
6. `character_inventory` insert (`inventory: [{ itemId, quantity }]`, ids vérifiés au catalogue par `validateInventory` avant toute écriture)

Corps accepté :
```ts
{
  name: string
  hpBase: number                             // part « dés » des PV max, bornée par le dé de la classe (D19)
  speciesId?: number
  alignment?: string
  backgroundId?: number
  classes: Array<{ classId: number, level: number, isMain: boolean, subclassId?: number }>
  abilityScores?: Record<string, number>     // scores de BASE (bonus d'espèce dérivés via effects, pas ici)
  skillProficiencies?: string[]              // clés de compétences
  selectedSpellIds?: number[]               // IDs de sorts DB
  inventory?: { itemId: number, quantity: number }[]   // équipement de départ, quantité 1 à 1000
  featurePicks?: { progressionId: number, featureId: number }[]   // style de combat, pacte, manifestations, Métamagie, manœuvres, disciplines élémentaires
}
```

---

## Ce qui reste dans `app/data/character-builder.ts`

Le blob ne porte plus que de l'affichage ; aucune règle n'y est lue par le serveur.

| Entité | Champs propres au blob |
|---|---|
| Espèces (`RACES`) | description, emoji, bonus, vision et traits résumés pour les cartes ; les vraies valeurs de la fiche viennent des effets en base |
| Classes (`CLASSES`) | rôle, couleur, emoji, description, aptitudes et jalons résumés, libellé de sous-classe, équipement de départ ; le dé de vie et l'incantation viennent du catalogue (`/api/catalog/classes`, [D38](decisions.md#d38)) |
| Historiques (`BACKGROUNDS`) | équipement, suggestions de personnalité / idéaux / liens / défauts |
