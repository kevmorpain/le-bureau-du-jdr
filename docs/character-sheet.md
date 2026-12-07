# Fiche de personnage — sections et données

Page : `app/pages/characters/[id]/index.vue`

C'est la fiche de la refonte (épopée U14, composants `app/components/sheet/`), « nouvelle fiche » dans ce document :
tranche de navigation, rail personnage et vues choisies par `?view=`. L'ancienne fiche reste provisoirement sur
`/characters/{id}/legacy` (`app/pages/characters/[id]/legacy.vue`) : on y va depuis les Réglages, et son bouton
« Nouvelle fiche » ramène. Les deux partagent le chargement et la sauvegarde (`useSheetPersistence`, voir
[`persistence.md`](./persistence.md)) ; passer de l'une à l'autre (`openSheetPage`) enregistre, puis relit la fiche. La
montée de niveau revient toujours à la nouvelle.

Sur téléphone (moins de 768 px de large), la tranche devient une barre d'onglets en bas (`SheetTabBar` : En jeu,
Personnage, Inventaire, Grimoire, et « Plus » pour Notes, Réglages et Personnages) et le rail un en-tête compact
(`SheetHeader` : identité, sauvegarde, PV, CA, concentration), qui déplie le rail entier dans une feuille du bas.
Les fenêtres passent en plein écran, le tiroir de détail monte du bas en pleine largeur, les vues à deux colonnes
(Personnage, Notes, Réglages) s'empilent et le Grimoire ne garde que le nom et l'incantation. Dans « Ajouter un sort »,
la liste et l'aperçu alternent.

Vue **En jeu** de la nouvelle fiche (`SheetPlayView`) : sorts lançables, capacités qui coûtent une action ou ont des
utilisations, armes équipées et objets à charges, projetés en cartes par les fonctions pures de `app/utils/playCards.ts`
(catégorie, coût A / B / R ou autre, ressource consommée, disponibilité) via `usePlayCards`, filtrés par catégorie,
coût, facettes, composantes absentes (« Sans V / S / M ») et recherche, groupés par coût. Un sort a sa carte s'il est
préparé ou n'a pas à l'être (`needsPreparation`). Une capacité à coût (`meta.cost`) paie sa réserve depuis sa carte ; une réserve
n'a de carte que si l'utiliser est une action, et celle d'une réserve de points (Imposition des mains) ouvre sa fenêtre. Le tiroir de détail (`SheetPlayDrawer`) est le même pour les quatre
types ; il s'ouvre à côté de la grille, pas en fenêtre (sur téléphone, il monte du bas), et ses tuiles et actions viennent de `usePlayCardDetails`. Les
gestes reprennent la logique de l'ancienne fiche, extraite et non copiée : `useSpellCasting` (lancement, emplacement,
Arcanum, rituel, jets ; partagé avec `MagicSection`), `useWeaponAttacks` (partagé avec `InventorySection`),
`useSlotDamage` (Châtiment divin), `useClassResources`. Les options d'une arme (mêlée ou lancer, distance, deux mains, dés en
plus, Châtiment, coût de l'attaque) sont dans `SheetWeaponOptions`. En combat, l'action utilisée se coche et les attaques de
l'action Attaquer se comptent (`useCombatTracker`) ; un état qui empêche d'agir grise les cartes et bloque leurs actions
([D41](decisions.md#d41)). Les emplacements sont ceux que la page fournit (`provide('spellSlots')`), comme
sur l'ancienne fiche. Un lanceur à points choisit le niveau de lancement et son paiement (points ou utilisation gratuite,
`usePointCasting`) et peut lancer moins cher (`SheetReducedCasting`) ; le paiement passe **avant** le sort, qui ne part pas
s'il est refusé ([D46](decisions.md#d46)). L'ancienne fiche ne gère pas les points et l'affiche.
Un sort donné par un trait, un don ou un historique peut se lancer avec les utilisations de cette capacité
(`useGrantedCasting`, [D47](decisions.md#d47)), avec sa propre caractéristique. Une option se paye d'abord avec les points
réservés aux options.

Rail de la nouvelle fiche (`SheetRail`) : identité, PV, CA et vitesse (détail au toucher), concentration, magie, **ressources**
(une ligne par réserve : cases jusqu'à 20, nombre et barre au-delà, ∞ si illimitée ; le nom ouvre sa fenêtre) et effets. Un effet
montre ses conséquences (trois lignes, puis « Tout voir ») et se désactive sur place ; un état désactivé y reste, barré.

Fenêtres de jeu de la nouvelle fiche (`app/components/sheet/Sheet*Window.vue`, montées une fois par `SheetWindows` et
ouvertes depuis le rail ou l'en-tête du téléphone par `useSheetWindows`, qui n'en laisse qu'une ouverte) : points de
vie (dégâts par source et par type, soins, PV temporaires, maximum), jets contre la mort, jet de concentration, concentration
(rompre, commencer), réserve (`SheetReserveWindow` : quantité, dépenses nommées et leurs versions plus chères, métamagie, emplacements, transferts avec la réserve secondaire par `SheetPointStore`, partagé avec la capacité et l'inventaire), création de l'objet d'une réserve (`SheetStoreItemWindow`, `usePointStores`), bonus de cet objet sur un sort (`SheetStoreSpellBonus`, `useStoreSpellBonuses`), maîtrises, repos (court,
long, aube, avec le récapitulatif de `useRestRecap` ; au repos court, les dés de vie se partagent entre les soins et leur échange contre des points), états et effets ; plus la fenêtre de dégâts d'un sort (depuis le
tiroir) et le panneau de jets (`SheetRollPanel` : mode, situations, critique, historique, notifications). Leur logique
est partagée avec l'ancienne fiche : `useHitPointActions` et `useConcentrationCheck` (`HitPointsSection`),
`useDeathSaves`, `useTemporaryEffectDraft`, `useRollPanel` (`DiceRollerSection`), `useRest`, `damageRollLevels`
(`RollDamageModal`). Une source de dégâts = un appel à `applyDamage` : un échec aux jets contre la mort et un jet de
concentration par source (`applyDamageSources`).

Vues de gestion de la nouvelle fiche, en deux colonnes (contenu, côté) :
- **Personnage** (`SheetCharacterView`) : montée de niveau, caractéristiques (détail du score sur demande), sauvegardes et
  compétences (un toucher lance le jet) avec leurs désavantages, autres maîtrises (`SheetProficienciesWindow`,
  `useProficiencyEditor` : on ajoute à ce que donnent les règles), historique, sens et vitesses, choix faits dans une capacité
  (`useFeatureFacts`), dés de vie et épuisement réglables, défenses, et les traits passifs, avec leur table à lancer et, s'ils en ont une, leur réserve secondaire (`SheetPointStore`). Un type de créature que l'historique ne prévoit pas est signalé. Ce sont les capacités que la vue
  En jeu écarte (`usePassiveFeatures`, même projection que `usePlayCards`), groupées par origine et triées en trois familles
  (`useCharacterTraits`, [D51](./decisions.md#d51)) : les rappels restent affichés, ce que la fiche compte déjà est replié
  dans « Déjà comptés sur la fiche », et les choix niveau par niveau vont dans le bloc « Parcours » (`choiceHistory`).
  La provenance (`useEffectOrigins`) s'affiche à côté des compétences et des maîtrises (« Voir le détail »), des sens, des
  déplacements, des défenses et des sauvegardes.
- **Notes** (`SheetNotesView`) : notes de session (`useQuickNotes`, partagé avec `QuickNotesSection`), avec une
  recherche qui ne garde que les paragraphes concernés, et la fiche d'identité en accordéon. « Modifier » ouvre
  `SheetIdentityWindow` (nom, alignement, portrait via `usePortraitUpload`, apparence, personnalité, histoire).
- **Inventaire** (`SheetInventoryView`) : charge (variante d'encombrement), bourse (`SheetPurseWindow`, `usePurse`
  partagé avec `CurrencySection`), liens, onglets par catégorie, recherche et liste par rangement, classés par
  `app/utils/inventoryView.ts`. Le tiroir est celui de la vue En jeu (`SheetPlayDrawer`, contenu de
  `useInventoryDetails`), avec un bloc de gestion et ses propres actions (`useInventoryActions` : équiper, une seule
  armure portée). `SheetAddItemWindow` cherche dans le catalogue ou crée un objet (`useItemCatalog`, partagé avec
  `AddItemSlideover`) ; ses effets se saisissent avec `SheetEffectRow`, les types que la fiche n'applique pas
  ([#214](https://github.com/kevmorpain/le-bureau-du-jdr/issues/214)) sont conservés tels quels. Le tiroir montre aussi les
  effets de l'objet, son prix, ses notes et sa recharge hors repos (`SheetItemRecharge`).
- **Grimoire** (`SheetGrimoireView`) : classes lanceuses (DD, attaque), emplacements, sorts préparés
  (`usePreparedSpells`, partagé avec `MagicSection`), onglets par niveau, classe active au choix en multiclassé, filtres Concentration, Rituel, Préparés et composantes absentes, liste par
  niveau. Le tiroir est celui de la vue En jeu, sans le choix du niveau de lancement : source
  (`app/utils/spellSources.ts`), statut, et les actions lancer en rituel, préparer, retirer. Les sorts lancés sans points ont leur section : dérivés, ils ne se préparent pas et ne se retirent pas. `SheetAddSpellWindow`
  filtre le catalogue par classe, école, niveau et rituel (`useSpellCatalogSearch`, partagé avec `AddSpellSlideover`,
  qui ne montre que les sorts publics) ; un sort ajouté pendant la visite se reprend au même endroit. Un compte qui a du
  contenu privé voit aussi ses classes, ses sorts et le filtre « Sans liste de classe » ; un sort ou un objet privé ne
  s'ajoute qu'en ligne ([D49](./decisions.md#d49)).
- **Réglages** (`SheetSettingsView`) : préférences de jeu de la fiche (Compte / Oui / Non), accès à l'ancienne fiche, thème de fond
  (`DsThemePicker`, posé sur `<html>` par `index.vue` dès le rendu serveur), défauts du compte
  (`SheetAccountPreferencesWindow`, logique `useAccountPreferences` partagée avec `AccountPreferencesModal`) et
  suppression confirmée. `useSheetPersistence.deleteCharacter` annule la sauvegarde en attente avant
  `deleteCharacterSheet`, qui efface aussi l'état local du personnage (`forgetCharacterStorage`).

La fiche charge le personnage via `GET /api/character_sheets/{id}` (include toutes les relations Drizzle sauf les sorts). Un deep watch persiste les changements via `PUT /api/character_sheets/{id}` (`useAutoSave` : 2 s d'inactivité, 10 s au plus en saisie continue). Les sections qui font leurs propres fetches (inventaire, sorts) ont leurs propres composables.

---

## Mise en page

L'ancienne fiche (`legacy.vue`) utilise un **dashboard 3 colonnes** (`dashboard-grid`) :

| Colonne gauche (240px) | Colonne centrale (flex) | Colonne droite (240px) |
|---|---|---|
| `AbilityScoresSection` | `QuickStatsSection` | `HitPointsSection` |
| `ProficienciesSection` | `CombatModeSection` *(combat only)* | `DeathSavingThrowSection` |
| | | `HitDiceSection` |
| | `FeaturesSection` | `DefensesSection` |
| | `MagicSection` | `StatusSection` |
| | `InventorySection` | `SpellSlotsSection` |
| | `IdentitySection` *(contient `BackgroundSection`)* | `ConcentrationSection` |
| | | `QuickNotesSection` |

La plupart des sections de la colonne centrale sont enveloppées dans `CollapsibleSection` (état persisté en localStorage via `storage-key`). En-tête fixe : `DashboardHeaderSection`.

Le dashboard a remplacé les anciennes sections « une stat par carte » (`ArmorClassSection`, `SpeedSection`, `InitiativeSection`…), supprimées : une nouvelle stat s'ajoute à `QuickStatsSection`, pas dans une section à part.

Une mise en page mobile dédiée (U1) est **écartée** par décision du 2026-09-14 : ne pas la
re-proposer sans décision de design. La colonne centrale écrasée sur téléphone est suivie à part
([#216](https://github.com/kevmorpain/le-bureau-du-jdr/issues/216), U11).

---

## En-tête (`DashboardHeaderSection`)

Barre sticky sous la nav principale. Affiche :
- **Portrait** du personnage (`portraitUrl`) — seule surface où il est rendu sur la fiche, pour
  rester visible quelle que soit la section ouverte ; masqué s'il n'y a pas d'URL ou si l'image
  est injoignable (le retour à l'utilisateur se fait dans le slideover, au moment de la saisie)
- Nom du personnage + niveau total
- Description courte : espèce · historique · classe(s) avec **sous-classe** et niveaux
  (ex. « Nain des collines · Sage · Occultiste (Le Grand Ancien) 10 »)
- Conditions actives (badges cliquables pour les retirer)

**Boutons d'action :**
- **Repos court** / **Repos long** → `useRest` → `POST /api/character_sheets/{id}/rest`
  - Repos court : recharge les aptitudes `rechargeType: 'short_rest'`
  - Repos long : recharge tout + restaure les PV max + recharge les emplacements de sort
- **Mode Combat** : toggle local `combatMode`. À l'activation, lance automatiquement l'initiative. Affiche/masque `CombatModeSection`.

---

## Colonne gauche

### Caractéristiques (`AbilityScoresSection`)

Affiche les 6 scores (FOR/DEX/CON/INT/SAG/CHA) avec :
- Score de base (éditable) + bonus d'espèce (automatique depuis les effets)
- Modificateur calculé
- Jets de sauvegarde (maîtrise depuis `character_ability_scores`) + effets `saving_throw_bonus` (signés, une
  caractéristique ou `all`) des capacités, objets actifs et effets temporaires ; l'icône ✨ détaille les sources
- Compétences regroupées par caractéristique (maîtrise + expertise dérivées des effets et des choix, plus les ajouts manuels)

**Source :** `character_ability_scores` pour les scores de base, effets d'espèce/classe pour les bonus, effets, choix et `proficiencyOverrides` pour les maîtrises ([D27](./decisions.md#d27)).
**Persistence :** `v-model` → deep watch → PUT.

**Calcul du score** (`shared/rules/abilityScores.ts`, appelé par `useCharacterAbilities`) :
1. **maximum** = 20 + Σ `ability_max_increase` (Champion primitif : +4 en FOR/CON) ;
2. **score naturel** = base + espèce + capacités + ASI/dons, **plafonné au maximum**. Le plafond borne ce que
   les sources ajoutent : une base saisie au-delà n'est jamais baissée ;
3. **objets actifs** (cf. Inventaire) : `ability_increase` ajoute sans dépasser son `max` propre (Pierre de
   Ioun : 20), ou à défaut le maximum du personnage ; `ability_score_set` relève le score à sa valeur s'il est
   inférieur (Gantelets de puissance d'ogre : 19). Aucune source ne dit lequel s'applique en premier : la fiche
   calcule les deux ordres et garde le meilleur pour le joueur ([D34](./decisions.md#d34)) ;
4. les **faveurs permanentes** (manuels et tomes : +2 au score et à son maximum, [D34](./decisions.md#d34)) entrent
   à l'étape 2, comme un don.

La décomposition au survol du modificateur affiche les lignes « Plafond » (points perdus) et « Objets & effets ».
Les effets temporaires de la fiche (cf. colonne droite) suivent la même règle que les objets actifs (étape 3).

### Maîtrises (`ProficienciesSection`)

Maîtrises d'armes, d'armures, de langues et d'outils.

**Source :** Calculé depuis `allEffects` (effets d'espèce + classe + inventaire) + `character_proficiency_overrides` (ajouts/retraits manuels).
Les effets de classe (`classEffects`, dérivés par le GET) sont les maîtrises **de départ** de la classe
principale et le **sous-ensemble du multiclassage** des autres classes (porteurs `proficiency_grant` /
`multiclass_proficiency_grant`, seedés depuis `shared/rules/classProficiencies.ts`), lus par `deriveClassGrants`.
Les maîtrises **choisies** sur un point de choix (langue, outil ou compétence d'espèce, de lignée, d'historique ou
de classe, remplacement d'une maîtrise en double) arrivent dérivées dans `choiceEffects` (`deriveChoiceProficiencies`).
Libellés (jetons d'armure et de catégorie d'arme) : `proficiencyEffectLabel` et les tables de `shared/utils/item.ts` ;
langues : `languageLabel` (`shared/rules/languages.ts`, libellés AideDD), qui affiche tel quel un ancien ajout
manuel stocké par son libellé.
**API overrides :** `PUT /api/character_sheets/{id}/proficiency-overrides` et `DELETE /api/character_sheets/{id}/proficiency-overrides?proficiencyType=…&value=…` ; la lecture passe par le GET de la fiche.

---

## Colonne centrale

### Statistiques (`QuickStatsSection`)

Bandeau horizontal compact avec 6 StatCards :
- **CA** : computed depuis armure équipée (ou, sans armure de corps, la meilleure CA sans armure : `10 + DEX` ou un effet `unarmored_defense` — Barbare, Moine, Résistance draconique, `shared/rules/armorClass.ts`) + modificateur DEX + bouclier + `magicBonus` de l'armure/du bouclier + le style de combat **Défense** (+1 avec une armure de corps) + les effets `armor_class_bonus` (signés) des capacités, des objets actifs et des effets temporaires actifs (`shared/rules/effectBonuses.ts`). Le détail au survol nomme chaque source (« + Anneau de protection +1 »)
- **Initiative** : modificateur DEX + effets `initiative_bonus` (dons, objets actifs, effets temporaires) (clic → lancer le dé)
- **Vitesse** : vitesse de base de l'espèce (ou de la lignée) + effets `speed_bonus` (Déplacement rapide / sans armure, don Mobile, objets) − 3 m si l'armure lourde exige plus de Force que le personnage n'en a (sauf effet `equipment_penalty` du Nain), puis conditions (entrave, paralysie, épuisement…) ; en mètres, le détail et les cases au survol (`shared/rules/speed.ts`). Les vitesses de vol, de nage, d'escalade et de creusement (`flying_speed`, `swimming_speed`, `climbing_speed`, `burrowing_speed`) s'affichent dessous, sans s'additionner ni subir les bonus
- **Perception passive** : 10 + modificateur Perception
- **Maîtrise** : bonus de maîtrise purement computed depuis le niveau total
- **Inspiration** : toggle `character_sheets.inspiration` (v-model → deep watch)

**Persistence :** Inspiration via deep watch → PUT. Tout le reste est computed, non stocké.

### Mode Combat (`CombatModeSection`) *(affiché uniquement si `combatMode` actif)*

Section de gestion du tour de combat :
- **Économie d'action** : boutons Action / Bonus / Réaction (toggle barré/disponible), reset à chaque nouveau tour
- **Déplacement** : jauge de progression, boutons +1,5m / −1,5m / reset, affichage mètres restants
- **Actions disponibles** : armes équipées (boutons Attaque + Dégâts), aptitudes de classe avec type d'action, sorts préparés
- **Attaques par action** : badge « N attaques par action Attaquer » (effet `extra_attack`, maximum entre classes)
- **Dés supplémentaires** : un bouton par arme concernée (Attaque sournoise 3d6 sur une arme à finesse ou à distance, Châtiment divin amélioré 1d8 en mêlée), jetés à part
- **Rage** : le bouton « Activer » dépense une utilisation ; le bonus de dégâts s'ajoute aux armes de mêlée maniées avec la Force (suspendu en armure lourde)
- **Châtiment divin** : un bouton par niveau d'emplacement disponible (dés selon le niveau, case mort-vivant / fiélon), l'emplacement est dépensé au jet

État local (non persisté), remis à zéro via "Nouveau tour". « Nouveau tour » et « Round suivant » (`+`) font aussi avancer le compteur de rounds **et les durées** (`elapseDurations` de `useCharacterSheet`) : sorts actifs, effets temporaires et états à durée perdent un round ; ceux qui arrivent à zéro prennent fin avec un message. « Round précédent » ne touche pas aux durées.

> Les stats détaillées des armes (attaque, dégâts, propriétés, warnings, toggle "à 2 mains" pour versatile, bouton main secondaire pour les armes légères) sont affichées dans `InventorySection` (onglet Armes). `CombatModeSection` reprend les boutons d'action en compact pour le tour en cours.

### Ressources de classe (`ClassResourcesSection`) *(affichée si le personnage porte une réserve)*

Une carte par réserve (`resourceGroups`) : ki, points de sorcellerie, Rage, Inspiration bardique, Conduit divin,
Forme sauvage, Imposition des mains. Réserve par paquets (`meta.pool`) : « restant / maximum », quantité, Dépenser /
Regagner ; sinon pastilles. Badge de recharge (court dès le niveau 5 pour l'Inspiration bardique), dé de la réserve, DD de
ki. Rage : bouton Activer / Mettre fin. Points de sorcellerie : coûts de la Métamagie choisie (niveau du sort pour le
Sort jumeau), conversion emplacement → points, création d'un emplacement (niveau 5 au plus, disparaît au repos long).
Forme sauvage : FP maximum, vol, nage, durée.

**Source :** `resourceGroups` et `classTraits` (`useCharacterSheet`), dérivés par `shared/rules/classResources.ts`
([`rules-engine.md`](./rules-engine.md#ressources-de-classe)).
**Persistence :** `PUT /api/character_sheets/{id}/features` (`currentUses`, `active`), file hors-ligne, valeurs absolues ;
emplacements créés via `PUT …/spell-slots` (`created`). Les capacités qui portent une réserve n'affichent plus de compteur dans « Capacités ».

### Capacités (`FeaturesSection`)

Liste **toutes** les aptitudes du personnage — traits d'espèce, aptitudes de classe et de
sous-classe, dons, manifestations occultes — avec compteur d'utilisations, filtre par origine
(badge coloré par type). Les dons s'obtiennent à la création ou à la montée de niveau : la fiche n'en ajoute, n'en modifie ni n'en retire ; elle affiche la caractéristique choisie pour un don à +1. Badge dans le titre = nombre
d'aptitudes encore disponibles (utilisations restantes).

**Source :** `allCharacterFeatures` (`useCharacterSheet`), assemblé depuis
`character_sheets.features` + `species.speciesFeatures` (chargés dans le GET principal).
**Persistence des utilisations :** `PUT /api/character_sheets/{id}/features` (via deep watch).

**Tables à lancer :** une capacité qui renvoie à une table (`features.roll_table_id` — Pic de magie
sauvage, Marée du chaos, Chaos contrôlé) affiche un bouton « Table ». Il ouvre `RollTableSlideover`, qui
charge la table via `GET /api/catalog/roll-tables/{id}` (cache edge + service worker, donc consultable
hors-ligne une fois ouverte). `RollTablePanel` lance le dé et surligne les deux derniers jets (Chaos
contrôlé fait lancer deux fois puis choisir) ; ces jets ne sont pas persistés.

### Magie (`MagicSection`)

Section unifiée : stats d'incantation + liste des sorts.

#### Stats d'incantation
- Caractéristique d'incantation (celle de la sous-classe, sinon de la classe ; en multiclasse lanceur, une liste « Lance comme » choisit la classe affichée)
- DD de sauvegarde : 8 + bonus de maîtrise + modificateur
- Bonus d'attaque avec un sort : bonus de maîtrise + modificateur
- Sorts préparés : « n / limite » pour un lanceur qui prépare (modificateur + niveau ÷ `preparedLevelDivisor`, ou table `preparedSpells`, [D44](decisions.md#d44) et [D46](decisions.md#d46)). Non bloquant :
  un dépassement est signalé. Les sorts mineurs, les sorts toujours préparés et ceux d'une autre source n'y comptent pas.

#### Liste des sorts
Sorts groupés par niveau. Chaque ligne affiche : nom, temps d'incantation, portée, durée, DC (si applicable), concentration, rituel, composantes V/S/M, dégâts/soins calculés avec le vrai modificateur du personnage.

Cliquer une ligne l'ouvre en accordéon (`UCollapsible`, composant `SpellDetails`, le même corps que `SpellCard`) : composante matérielle, encart de faits (`SpellFacts` : type d'attaque et bonus, JdS et DD, zone, composante chiffrée ou consommée, concentration, rituel), dégâts, soins, montée en puissance et description. La description est en Markdown léger (paragraphes, puces, gras), rendu par `LightMarkdown` sans `v-html` ([D24](./decisions.md#d24)). Un sort peut renvoyer à une table à lancer (`spells.roll_table_id`, même mécanisme que les capacités : Confusion, Espièglerie de nathair) : `SpellRollTable` la charge à l'ouverture et l'affiche sous la description avec `RollTablePanel` en variante intégrée (bouton de jet, ou saisie du résultat quand les jets sont désactivés). Le contenu de l'accordéon porte aussi « Lancer » (y compris pour un sort non préparé) et, quand la classe lanceuse en a la capacité, « Lancer en rituel » (`canCastAsRitual`).

Chaque sort est calculé avec la caractéristique de SA classe (`character_spells.class_id`) ; un sort sans classe retombe sur la classe active.
Les sorts de domaine (Clerc), de serment (Paladin) et de cercle (Druide, selon le terrain choisi) s'ajoutent à la liste, marqués
« Toujours préparé » : ils sont dérivés de la sous-classe et du niveau, jamais stockés, et n'ont ni case « Préparé » ni bouton de retrait.

**API :** `GET /api/character_sheets/{id}/spells` (fetch séparé — **non inclus** dans le GET principal) : sorts stockés + sorts toujours préparés (`alwaysPrepared`) + sorts lancés sans points (`freeCast`) + sorts donnés (`grants`), réunis par `loadSheetSpells`.

**Filtres :** "Préparés seulement" / "Disponibles seulement" (état local, non persisté).

**Avertissement somatique :** si la condition `incapacitated` est active, les sorts avec composante S sont grisés.

#### Actions
| Action | API |
|---|---|
| Ajouter un sort | `PUT /api/character_sheets/{id}/spells` |
| Supprimer un sort | `DELETE /api/character_sheets/{id}/spells?spellId=…` |
| Lancer un sort donné (nouvelle fiche) | `PUT /api/character_sheets/{id}/spell-uses` (total, file hors ligne) ; `PUT …/features` pour une réserve commune |
| Toggle "Préparé" | `PUT /api/character_sheets/{id}/spells` (optimiste, revert on error) |
| Lancer (consommer emplacement) | Décrémente `spellSlots` localement → sync DB via debounce |

Badge dans le titre = nombre de sorts préparés.

### Inventaire (`InventorySection`)

Liste tous les objets du personnage avec quantité, état équipé, bonus magique, notes. Intègre `CurrencySection` (pièces pp/po/pe/pa/pc, source : `character_sheets.*`, persistence : deep watch → PUT).

**API :** `GET /api/character_sheets/{id}/inventory` (fetch séparé, indépendant du deep watch).
**Ajout :** `AddItemSlideover` → `POST /api/character_sheets/{id}/inventory`
**Équiper/déséquiper :** `PUT /api/character_sheets/{id}/inventory/{entryId}`
**Supprimer :** `DELETE /api/character_sheets/{id}/inventory/{entryId}`

**Poids porté ([D29](./decisions.md#d29)) :** `useCharacterSheet` somme `quantité × weight_g / lot_size` des objets, plus 10 g par pièce de la bourse (monture et véhicule exclus), et le compare à la capacité de charge (Force × 7,5 kg, selon la taille de l'espèce) ; `InventorySection` l'affiche en tête avec une jauge, et `ItemWeightPrice` donne le poids et le prix de chaque ligne. Le réglage `encumbrance` (désactivé par défaut) applique la variante : vitesse -3 m / -6 m (partie « Encombré » du détail de vitesse), désavantage aux jets de Force, Dextérité et Constitution quand la fiche est fortement encombrée, colonne Force des armures ignorée.

Les effets des objets **actifs** — équipés, et **liés** quand l'objet exige un lien (`requiresAttunement`) — (`item_effects` → `effects`, exposés par le GET inventaire) sont injectés dans `allEffects` et dans le calcul des caractéristiques ; ils modifient résistances/immunités/vulnérabilités, DD/attaque de sort, scores de caractéristique, CA, jets de sauvegarde, initiative et scores passifs. ⚠️ L'éditeur d'objet propose encore des types que la fiche ne lit pas depuis un objet (vitesse, vision dans le noir, maîtrises d'arme/armure, PV par niveau, dégâts supplémentaires). La limite de 3 objets liés reste un avertissement non bloquant (cf. O1, [#158](https://github.com/kevmorpain/le-bureau-du-jdr/issues/158)).

### Identité (`IdentitySection`)

**Tout le descriptif du personnage dans une seule section collapsible**, en bas de la colonne
centrale, dans cet ordre :

1. **Identité** — nom, badge d'alignement, nom du joueur, bouton d'édition
2. **Apparence** — âge, taille, poids, yeux, cheveux, peau, divinité + catégorie de taille de l'espèce
3. **Historique** + **Personnalité** — rendus par `BackgroundSection` (cf. plus bas)
4. **Histoire** puis **Alliés & organisations** — affichés seulement s'ils sont renseignés

Le **portrait n'est pas rendu ici** : il vit dans l'en-tête de la fiche. Il s'ajoute depuis le
slideover d'identité, de deux façons au choix — **téléverser** une image (réduite dans le navigateur,
stockée dans R2, cf. [persistence.md](persistence.md) §3) ou **coller un lien** externe. L'URL n'est
retenue que si elle est en `http(s)` ou relative au site.

**Source :** colonnes texte de `character_sheets` (`age`, `height`, `weight`, `eyes`, `hair`, `skin`,
`deity`, `backstory`, `allies`, `portraitUrl`, `name`, `alignment`) via `useCharacterIdentity`. Le
**nom du joueur** n'a pas de colonne : c'est `owner.name`, chargé par le GET depuis `users` (réduit à
`{ id, name }`). La **catégorie de taille** vient de `character_species.size`
(`shared/rules/creatureSize.ts`), l'**alignement** de `shared/rules/alignments.ts`.
**Persistence :** `sheetTextField` → deep watch → PUT (cf. [persistence.md](persistence.md)).
**Édition :** `EditIdentitySlideover` (crayon en haut) — auto-save, pas de bouton « Enregistrer ».
Le **renommage** du personnage se fait là (un nom vide n'est jamais persisté :
`updateCharacterSheetSchema` l'interdit).

Ces champs sont aussi saisissables à la création (étape Description, bloc « Apparence & histoire »).

#### Historique & personnalité (`BackgroundSection`)

Monté **dans** `IdentitySection` — l'historique et les traits qu'il inspire décrivent le personnage
au même titre que son apparence, et la fiche officielle les regroupe pareillement. Il garde son
**propre bouton d'édition** (`EditBackgroundSection`) : ce slideover touche aux maîtrises (resync
serveur via `PUT /api/character_sheets/{id}/background`), contrairement à celui de l'identité qui
n'écrit que des colonnes texte.

Affiche l'historique sélectionné (nom, maîtrises de compétences, description, capacité via accordion)
puis les quatre champs libres de personnalité (traits, idéaux, liens, défauts — éditables en place,
via `useCharacterBackground`). La description couvre aussi les historiques personnalisés, dont le
texte saisi dans `EditBackgroundSection` n'était jusqu'ici jamais réaffiché.

Les traits d'**espèce** (Vision dans le noir, Résistance draconique…) ne sont **pas** ici : ils sont
listés avec les autres aptitudes dans `FeaturesSection`, badgés « espèce ».

**Source :** `character_sheets.background` + champs libres dans `useCharacterBackground`.

---

## Colonne droite

### PV (`HitPointsSection`)

PV actuels / PV max / PV temporaires. Le maximum affiché est **dérivé** (`fullMaxHp` : `hpBase` + (mod CON + bonus par niveau) × niveau) ; l'épuisement 4 le divise par deux (`effectiveMaxHp`, plafond des soins). Soins et dégâts passent par `shared/rules/damage.ts` : les PV temporaires absorbent d'abord, des dégâts à 0 PV valent un échec aux jets contre la mort (deux sur un coup critique, case affichée à 0 PV), les dégâts restants qui atteignent le maximum tuent sur le coup, un soin remet les jets à zéro. Tomber à 0 PV rompt la concentration ; sinon un jet de Constitution est proposé (DD = max(10, ½ dégâts)).
**Source :** `character_sheets.{currentHp, hpBase, hpAdjustment, temporaryHp}` (voir [D19](decisions.md#d19) et [D41](decisions.md#d41)).
**Persistence :** deep watch. « Édition directe » du maximum : on saisit le total affiché, la fiche stocke l'écart avec le maximum calculé (`hpAdjustment`).

### Jets de mort (`DeathSavingThrowSection`)

Jets de sauvegarde contre la mort (succès/échecs), visibles à 0 PV ou si le personnage est mort (trois échecs, mort instantanée, ou épuisement de niveau 6). 20 naturel : 1 PV et jets remis à zéro ; 1 naturel : deux échecs ; trois succès : stable. Le repos long et le soin par dés de vie les remettent à zéro.
**Source :** `character_sheets.{deathSaveSuccesses, deathSaveFailures}` (lus et écrits par `useCharacterVitals`).

### Dés de vie (`HitDiceSection`)

Dés de vie restants par classe, utilisation pendant un repos court.
**Source :** `character_sheets.currentHitDie` (JSON, `[{ die: '10', count }]` — les côtés, pas « 1d10 »).
**Persistence :** deep watch → PUT (la clé doit figurer dans `updateCharacterSheetSchema`). Le repos long
rend la moitié du total des dés, arrondie à l'inférieur (minimum 1), répartie du plus gros dé au plus petit
(`recoverHitDice`, `shared/rules/hitDice.ts`, partagé client/serveur).

### Résistances & Défenses (`DefensesSection`)

Résistances, immunités, vulnérabilités calculées depuis `allEffects`. Visible uniquement si au moins une entrée. Affiche aussi le sélecteur d'ascendance draconique si la feature `hasDraconicAncestry` est active.

**Source :** `allEffects` (effets d'espèce + classe + inventaire).

### Conditions (`StatusSection`)

Conditions actives et niveau d'épuisement. Toggle de chaque condition ; le champ « Durée en rounds » du menu d'ajout (facultatif) donne à l'état un décompte, affiché `· N r.` sur sa pastille et stocké en `localStorage` (`conditionRounds`) comme les conditions elles-mêmes. À zéro, l'état est retiré. *(L'alignement est
affiché et modifié dans la section Identité, pas ici.)*
**Source :** conditions via `useStorage()` (localStorage).

### Effets temporaires (`TemporaryEffectsSection`)

Bénédiction, malédiction, sort reçu : effets nommés saisis par le joueur, chacun activable/désactivable
(interrupteur) sans être supprimé. Ils passent par le **même canal que les objets actifs**
(`activeEffectSources`) : CA, JS, scores, résistances, DD/attaque de sort, initiative. L'éditeur est
`MagicEffectEditor`, restreint aux types que la fiche applique (`TEMPORARY_EFFECT_TYPES`). Une
**description** libre, facultative, porte ce que la fiche ne sait pas chiffrer (« ne peut répondre que par
oui ou par non », la Bénédiction du sort qui est un d4) ; une entrée peut n'avoir qu'elle.

Affichage : une pastille par effet (`effectLabel`), **rouge** pour un malus (montant négatif ou
vulnérabilité, `isEffectMalus` — même règle pour les pastilles d'objets de l'inventaire), grise et ligne
estompée quand l'effet est désactivé.

**Source :** `character_sheets.temporary_effects` (JSON `{ id, name, description?, active, effects }[]`).
**Persistence :** mutation en place → deep watch → PUT ; validé par `temporaryEffectsSchema`
(`shared/utils/temporary_effects.ts`), le même schéma que la modale applique avant d'écrire — une entrée
invalide ferait sinon échouer toute la sauvegarde de la fiche.

**Sorts actifs et durées.** Lancer un sort non instantané (`activateSpell`, appelé par les quatre chemins de lancement de `MagicSection` et par le choix d'un sort dans `ConcentrationSection`) crée ou réarme une entrée portant `spellId`, `concentration`, `durationLabel` (la durée du sort telle que seedée) et, quand elle se compte en rounds, `countdown { rounds, remaining }`. La durée d'un sort est **structurée** : `spells.duration_unit` (`instant`, `round`, `minute`, `hour`, `day`, `until_dispelled`, `special`) et `duration_value` (migration 0129), la concentration restant sa propre colonne. `spells.duration` garde le texte affiché : dérivé de la structure à la création (`durationText`, `shared/rules/durations.ts`), saisi tel quel pour `special`, le cas que la structure n'exprime pas (« Instantanée ou 1 heure »). 1 minute = 10 rounds (un round ≈ six secondes) ; au-delà de 10 minutes, ou sans quantité (heures, jours, dissipation, spécial), la durée est suivie et affichée sans décompte, faute d'horloge de jeu. Un sort `instant` n'est pas suivi. Un test-contrat vérifie que structure, texte et concentration du seed concordent, et la migration 0129 (gardée par `spellDurationMigration.test.ts`) pose la même structure sur les sorts déjà déployés ; un sort saisi à la main dont le texte n'est pas reconnu devient `special`. Un effet saisi à la main peut aussi recevoir une durée en rounds.
Fin de durée : une entrée qui n'est que du suivi est retirée ; si le joueur y a saisi des effets ou une description, elle est seulement désactivée (« Expiré »), et la réactiver repart pour la durée complète. Quand la concentration prend fin (rupture, 0 PV, incapacité, autre sort), les entrées qui en dépendaient prennent fin de même ; quand la durée d'un sort concentré s'épuise, la concentration est rompue. Les bonus du sort ne sont pas préremplis ([#245](https://github.com/kevmorpain/le-bureau-du-jdr/issues/245)).

### Emplacements de sort (`SpellSlotsSection`)

Bulles interactives par niveau de sort. Visible uniquement si le personnage a des emplacements.

**Source :** `inject('spellSlots')` — injecté par la page via `provide('spellSlots', spellSlots)`.
Affiche aussi DD de sauvegarde et bonus d'attaque de sort.
**Sync DB :** debounce 500 ms via `useCharacterSpellcasting`.

### Concentration (`ConcentrationSection`)

Toujours affichée, avec les rounds restants du sort concentré quand ils se comptent. Se concentrer sur un sort du catalogue (pastilles des sorts à concentration de la fiche) ou sur **autre chose** (libellé libre : effet de monstre, sort hors catalogue, homebrew) ; rompre. La concentration s'arrête d'elle-même à 0 PV, quand un état rend incapable d'agir (`incapacitating` dans `conditionMechanics`) et au lancement d'un autre sort à concentration (message qui nomme celui qu'on perd).

**Source :** `character_sheets.{concentratingSpellId, concentratingOn}`.

### Notes de session (`QuickNotesSection`)

Zone de texte libre pour notes rapides (PNJ rencontrés, rappels…), liée au personnage.
**Source :** colonne `notes` sur `character_sheets` (computed get/set via `useCharacterSheet`, auto-save par le deep watch de la page).

---

## Patterns clés

**Auto-save :** Le deep watch sur `characterSheet` (`useAutoSave`, cf. [`persistence.md`](./persistence.md)) persiste via `PUT /api/character_sheets/{id}`. Ne couvre **pas** l'inventaire, les sorts ni les emplacements — ces domaines ont leurs propres endpoints et composables.

**`spellSlots` (provide/inject) :** la page fournit `spellSlots` via `provide('spellSlots', spellSlots)`. `SpellSlotsSection` et `MagicSection` l'injectent (sinon deux instances indépendantes), pour afficher et modifier les emplacements sans passer par tout l'arbre de props.

**`spellContext` (provide/inject) :** `MagicSection` fournit `{ characterLevel, spellcastingModifier }` via `provide('spellContext', ...)`. `DamageSection` et `HealSection` l'injectent pour éviter d'instancier tout l'arbre `useCharacterSheet` depuis un composant leaf.

**Montée en puissance des sorts :** la résolution « quelle valeur à quel niveau » (tables `damage_at_*`, `heal_at_*`, `count_at_*`) vit dans le module pur [`shared/rules/spellScaling.ts`](../shared/rules/spellScaling.ts) — source unique du **jet** (`rollSpellEffect`) comme de l'**affichage** (`CharacterSpellRow`, `DamageSection`, `HealSection`, `SpellCardBuilder`). Les sections affichent le niveau de **base** ; la progression complète est rendue par `UpcastSection` (encart « Aux niveaux supérieurs » de `SpellCard`) et, au moment de choisir un niveau, par les deux modales qui annoncent le résultat de chacun : `CastSpellModal` (l'emplacement qu'on dépense) et `RollDamageModal` (le niveau auquel on jette les dégâts d'un sort d'attaque, sans rien dépenser). Leur libellé commun vient de `useSpellEffectPreview`.

Pièges de la montée en puissance : `upcastRows` ne liste que les niveaux où la valeur **change** (Arme spirituelle : 4, 6, 8) ; `parseDiceNotation` accepte un bonus fixe (`10d6+40`) et une valeur plate, qui ne se jette pas ; le test-contrat `spellSeedData.test.ts` garde qu'une table par emplacement commence au niveau du sort. Un sort d'**attaque** jette ses dégâts en deux gestes : le bouton « Dégâts (niv. N) » hérite du niveau du lancement (`MagicSection.lastCastLevel`, mémoire de session), et le chevron ouvre `RollDamageModal`, qui ne dépense rien et propose les niveaux même épuisés.

**Pastilles (emplacements, épuisement, usages) :** plein = utilisé / actif, vide = disponible ; style `bg-{color}/60 border-{color} hover:bg-{color}/80`.

**Défenses :** `defenseEntries` (`useCharacterConditions`) indexe par `dmg:<type>` (dont `dmg:all`) et `cond:<état>` ; `HitPointsSection` cherche `dmg:${damageType}` puis `dmg:all`.

**`useFetch` et réactivité :** `useFetch` retourne un `shallowRef`. Pour déclencher la réactivité sur une mise à jour d'élément dans un tableau, toujours réassigner `data.value` entier (ex. `.map(...)`) — ne pas muter un élément en place.

**Fetch null-guard :** Tous les `useFetch` dans les composables de personnage retournent `null` comme URL si `characterId` est `undefined`, pour éviter des requêtes parasites quand `useCharacterSheet()` est appelé sans argument (ex. depuis la page spellbook).

**`CollapsibleSection` :** Enveloppe les sections de la colonne centrale. L'état ouvert/fermé est persisté en localStorage via `storage-key`.

---

## Ce qui est dans la DB mais pas encore dans l'UI

| Champ | Table | Statut |
|---|---|---|
| Points d'expérience | — | Pas dans le schéma (la montée de niveau est manuelle) |

Y étaient et n'y sont plus : `alignment`, `character_species.size`, `backgrounds.description` et la
sous-classe, tous branchés sur l'UI (section Identité, en-tête, historique).
