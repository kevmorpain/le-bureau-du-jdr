# Fiche de personnage — sections et données

Page : `app/pages/characters/[id]/index.vue`

Composants dans `app/components/sheet/` : tranche de navigation, rail personnage et vues choisies par `?view=`. La page
charge et enregistre avec `useSheetPersistence` (voir [`persistence.md`](./persistence.md)).

Sur téléphone (moins de 768 px de large), la tranche devient une barre d'onglets en bas (`SheetTabBar` : En jeu,
Personnage, Inventaire, Grimoire, et « Plus » pour Notes, Réglages et Personnages) et le rail un en-tête compact
(`SheetHeader` : identité, sauvegarde, PV, CA, concentration), qui déplie le rail entier dans une feuille du bas.
Les fenêtres passent en plein écran, le tiroir de détail monte du bas en pleine largeur, les vues à deux colonnes
(Personnage, Notes, Réglages) s'empilent et le Grimoire ne garde que le nom et l'incantation. Dans « Ajouter un sort »,
la liste et l'aperçu alternent.

Vue **En jeu** (`SheetPlayView`) : sorts lançables, capacités qui coûtent une action ou ont des
utilisations, armes équipées et objets à charges, projetés en cartes par les fonctions pures de `app/utils/playCards.ts`
(catégorie, coût A / B / R ou autre, ressource consommée, disponibilité) via `usePlayCards`, filtrés par catégorie,
coût, facettes, composantes absentes (« Sans V / S / M ») et recherche, groupés par coût. Un sort a sa carte s'il est
préparé ou n'a pas à l'être (`needsPreparation`). Une capacité à coût (`meta.cost`) paie sa réserve depuis sa carte ; une réserve
n'a de carte que si l'utiliser est une action, et celle d'une réserve de points (Imposition des mains) ouvre sa fenêtre. Le tiroir de détail (`SheetPlayDrawer`) est le même pour les quatre
types ; il s'ouvre à côté de la grille, pas en fenêtre (sur téléphone, il monte du bas), et ses tuiles et actions viennent de `usePlayCardDetails`. Les
gestes passent par `useSpellCasting` (lancement, emplacement, Arcanum, rituel, jets), `useWeaponAttacks`,
`useSlotDamage` (Châtiment divin), `useClassResources`. Les options d'une arme (mêlée ou lancer, distance, deux mains, dés en
plus, Châtiment, coût de l'attaque) sont dans `SheetWeaponOptions` ; après une attaque, `SheetAttackSpends` propose ce qu'elle peut
encore payer (manœuvres, Frappe étourdissante, Frappe guidée : [D52](decisions.md#d52)). Une dépense nommée d'une réserve qui est
une action (Déluge de coups) a sa carte. Les mains nues ont leur carte, avec l'attaque bonus d'Arts martiaux ([D53](decisions.md#d53)). En combat, l'action utilisée se coche et les attaques de
l'action Attaquer se comptent (`useCombatTracker`) ; un état qui empêche d'agir grise les cartes et bloque leurs actions
([D41](decisions.md#d41)). Les emplacements sont ceux que la page fournit (`provide('spellSlots')`).
Un lanceur à points choisit le niveau de lancement et son paiement (points ou utilisation gratuite,
`usePointCasting`) et peut lancer moins cher (`SheetReducedCasting`) ; le paiement passe **avant** le sort, qui ne part pas
s'il est refusé ([D46](decisions.md#d46)).
Un sort donné par un trait, un don ou un historique peut se lancer avec les utilisations de cette capacité
(`useGrantedCasting`, [D47](decisions.md#d47)), avec sa propre caractéristique. Une option se paye d'abord avec les points
réservés aux options.

Rail (`SheetRail`) : identité, PV, CA et vitesse (détail au toucher), concentration, magie, **ressources**
(une ligne par réserve : cases jusqu'à 20, nombre et barre au-delà, ∞ si illimitée ; le nom ouvre sa fenêtre) et effets. Un effet
montre ses conséquences (trois lignes, puis « Tout voir ») et se désactive sur place ; un état désactivé y reste, barré.

Fenêtres de jeu (`app/components/sheet/Sheet*Window.vue`, montées une fois par `SheetWindows` et
ouvertes depuis le rail ou l'en-tête du téléphone par `useSheetWindows`, qui n'en laisse qu'une ouverte) : points de
vie (dégâts par source et par type, soins, PV temporaires, maximum), jets contre la mort, jet de concentration, concentration
(rompre, commencer), réserve (`SheetReserveWindow` : quantité, dépenses nommées et leurs versions plus chères, métamagie, emplacements, transferts avec la réserve secondaire par `SheetPointStore`, partagé avec la capacité et l'inventaire), création de l'objet d'une réserve (`SheetStoreItemWindow`, `usePointStores`), bonus de cet objet sur un sort (`SheetStoreSpellBonus`, `useStoreSpellBonuses`), maîtrises, repos (court,
long, aube, avec le récapitulatif de `useRestRecap` ; au repos court, les dés de vie se partagent entre les soins et leur échange contre des points), états et effets ; plus la fenêtre de dégâts d'un sort (depuis le
tiroir) et le panneau de jets (`SheetRollPanel` : mode, situations, critique, historique, notifications). Leur logique
est dans `useHitPointActions`, `useConcentrationCheck`, `useDeathSaves`, `useTemporaryEffectDraft`, `useRollPanel`,
`useRest` et `damageRollLevels`. Une source de dégâts = un appel à `applyDamage` : un échec aux jets contre la mort et un jet de
concentration par source (`applyDamageSources`).

Vues de gestion, en deux colonnes (contenu, côté) :
- **Personnage** (`SheetCharacterView`) : montée de niveau, caractéristiques (détail du score sur demande), sauvegardes et
  compétences (un toucher lance le jet) avec leurs désavantages, autres maîtrises (`SheetProficienciesWindow`,
  `useProficiencyEditor` : on ajoute à ce que donnent les règles), historique, sens et vitesses, choix faits dans une capacité
  (`useFeatureFacts`), dés de vie et épuisement réglables, défenses, et les traits passifs, avec leur table à lancer et, s'ils en ont une, leur réserve secondaire (`SheetPointStore`). Un type de créature que l'historique ne prévoit pas est signalé. Ce sont les capacités que la vue
  En jeu écarte (`usePassiveFeatures`, même projection que `usePlayCards`), groupées par origine et triées en trois familles
  (`useCharacterTraits`, [D51](./decisions.md#d51)) : les rappels restent affichés, ce que la fiche compte déjà est replié
  dans « Déjà comptés sur la fiche », et les choix niveau par niveau vont dans le bloc « Parcours » (`choiceHistory`).
  La provenance (`useEffectOrigins`) s'affiche à côté des compétences et des maîtrises (« Voir le détail »), des sens, des
  déplacements, des défenses et des sauvegardes.
- **Notes** (`SheetNotesView`) : notes de session (`useQuickNotes`), avec une
  recherche qui ne garde que les paragraphes concernés, et la fiche d'identité en accordéon. « Modifier » ouvre
  `SheetIdentityWindow` (nom, alignement, portrait via `usePortraitUpload`, apparence, personnalité, histoire).
- **Inventaire** (`SheetInventoryView`) : charge (variante d'encombrement), bourse (`SheetPurseWindow`, `usePurse`), liens, onglets par catégorie, recherche et liste par rangement, classés par
  `app/utils/inventoryView.ts`. Le tiroir est celui de la vue En jeu (`SheetPlayDrawer`, contenu de
  `useInventoryDetails`), avec un bloc de gestion et ses propres actions (`useInventoryActions` : équiper, une seule
  armure portée). `SheetAddItemWindow` cherche dans le catalogue ou crée un objet (`useItemCatalog`) ; ses effets se saisissent avec `SheetEffectRow`, les types que la fiche n'applique pas
  ([#214](https://github.com/kevmorpain/le-bureau-du-jdr/issues/214)) sont conservés tels quels. Le tiroir montre aussi les
  effets de l'objet, son prix, ses notes et sa recharge hors repos (`SheetItemRecharge`).
- **Grimoire** (`SheetGrimoireView`) : classes lanceuses (DD, attaque), emplacements, sorts préparés
  (`usePreparedSpells`), onglets par niveau, classe active au choix en multiclassé, filtres Concentration, Rituel, Préparés et composantes absentes, liste par
  niveau. Le tiroir est celui de la vue En jeu, sans le choix du niveau de lancement : source
  (`app/utils/spellSources.ts`), statut, et les actions lancer en rituel, préparer, retirer. Les sorts lancés sans points ont leur section : dérivés, ils ne se préparent pas et ne se retirent pas. `SheetAddSpellWindow`
  filtre le catalogue par classe, école, niveau et rituel (`useSpellCatalogSearch`) ; un sort ajouté pendant la visite se reprend au même endroit. Un compte qui a du
  contenu privé voit aussi ses classes, ses sorts et le filtre « Sans liste de classe » ; un sort ou un objet privé ne
  s'ajoute qu'en ligne ([D49](./decisions.md#d49)).
- **Réglages** (`SheetSettingsView`) : préférences de jeu de la fiche (Compte / Oui / Non), thème de fond
  (`DsThemePicker`, posé sur `<html>` par `index.vue` dès le rendu serveur), défauts du compte
  (`SheetAccountPreferencesWindow`, logique `useAccountPreferences` partagée avec `AccountPreferencesModal`) et
  suppression confirmée. `useSheetPersistence.deleteCharacter` annule la sauvegarde en attente avant
  `deleteCharacterSheet`, qui efface aussi l'état local du personnage (`forgetCharacterStorage`).

La fiche charge le personnage via `GET /api/character_sheets/{id}` (include toutes les relations Drizzle sauf les sorts). Un deep watch persiste les changements via `PUT /api/character_sheets/{id}` (`useAutoSave` : 2 s d'inactivité, 10 s au plus en saisie continue). Les sections qui font leurs propres fetches (inventaire, sorts) ont leurs propres composables.

---

## Règles et données

### Caractéristiques

**Source :** `character_ability_scores` pour les scores de base (écrits à la création), effets d'espèce et de classe pour
les bonus, effets, choix et `proficiencyOverrides` pour les maîtrises ([D27](./decisions.md#d27)).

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

Le détail du score montre les lignes « Plafond » (points perdus) et « Objets & effets ». Les effets temporaires suivent la
même règle que les objets actifs (étape 3). Les jets de sauvegarde ajoutent les effets `saving_throw_bonus` (signés, une
caractéristique ou `all`) des capacités, des objets actifs et des effets temporaires.

### Maîtrises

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

### Statistiques

- **CA** : computed depuis armure équipée (ou, sans armure de corps, la meilleure CA sans armure : `10 + DEX` ou un effet `unarmored_defense` — Barbare, Moine, Résistance draconique, `shared/rules/armorClass.ts`) + modificateur DEX + bouclier + `magicBonus` de l'armure/du bouclier + le style de combat **Défense** (+1 avec une armure de corps) + les effets `armor_class_bonus` (signés) des capacités, des objets actifs et des effets temporaires actifs (`shared/rules/effectBonuses.ts`). Le détail nomme chaque source (« + Anneau de protection +1 »)
- **Initiative** : modificateur DEX + effets `initiative_bonus` (dons, objets actifs, effets temporaires)
- **Vitesse** : vitesse de base de l'espèce (ou de la lignée) + effets `speed_bonus` (Déplacement rapide / sans armure, don Mobile, objets) − 3 m si l'armure lourde exige plus de Force que le personnage n'en a (sauf effet `equipment_penalty` du Nain), puis conditions (entrave, paralysie, épuisement…) ; en mètres, avec le détail et les cases (`shared/rules/speed.ts`). Les vitesses de vol, de nage, d'escalade et de creusement (`flying_speed`, `swimming_speed`, `climbing_speed`, `burrowing_speed`) ne s'additionnent pas et ne reçoivent pas les bonus
- **Perception passive** : 10 + modificateur Perception
- **Maîtrise** : bonus de maîtrise purement computed depuis le niveau total
- **Inspiration** : `character_sheets.inspiration` (deep watch → PUT)

### Combat et durées

L'état du tour (`useCombatTracker`) est local, par fiche. « Nouveau tour » le remet à zéro, avance le round **et les
durées** (`elapseDurations` de `useCharacterSheet`) : sorts actifs, effets temporaires et états à durée perdent un round ;
ceux qui arrivent à zéro prennent fin. Les attaques par action viennent de l'effet `extra_attack` (maximum entre classes).
Le bonus de dégâts de la Rage ne vaut que pour les armes de mêlée maniées avec la Force, et une armure lourde le suspend.

### Ressources de classe

**Source :** `resourceGroups` et `classTraits` (`useCharacterSheet`), dérivés par `shared/rules/classResources.ts`
([`rules-engine.md`](./rules-engine.md#ressources-de-classe)). Un emplacement créé avec des points de sorcellerie (niveau 5
au plus) disparaît au repos long.
**Persistence :** `PUT /api/character_sheets/{id}/features` (`currentUses`, `active`), file hors-ligne, valeurs absolues ;
emplacements créés via `PUT …/spell-slots` (`created`).

### Capacités

Les dons s'obtiennent à la création ou à la montée de niveau : la fiche n'en ajoute, n'en modifie ni n'en retire.

**Source :** `allCharacterFeatures` (`useCharacterSheet`), assemblé depuis
`character_sheets.features` + `species.speciesFeatures` (chargés dans le GET principal).
**Persistence des utilisations :** `PUT /api/character_sheets/{id}/features`.

**Tables à lancer :** une capacité (`features.roll_table_id`) ou un sort (`spells.roll_table_id`) peut renvoyer à une table.
Le tiroir la charge avec `SpellRollTable`, par `GET /api/catalog/roll-tables/{id}` (cache edge + service worker, donc
consultable hors-ligne une fois ouverte). `RollTablePanel` lance le dé, ou en accepte le résultat quand les jets sont
désactivés, et surligne les deux derniers (Chaos contrôlé fait lancer deux fois puis choisir). Ces jets ne sont pas persistés.

### Sorts

- Caractéristique d'incantation (celle de la sous-classe, sinon de la classe ; en multiclassé lanceur, le Grimoire choisit la classe active)
- DD de sauvegarde : 8 + bonus de maîtrise + modificateur
- Bonus d'attaque avec un sort : bonus de maîtrise + modificateur
- Sorts préparés : « n / limite » pour un lanceur qui prépare (modificateur + niveau ÷ `preparedLevelDivisor`, ou table `preparedSpells`, [D44](decisions.md#d44) et [D46](decisions.md#d46)). Non bloquant :
  un dépassement est signalé. Les sorts mineurs, les sorts toujours préparés et ceux d'une autre source n'y comptent pas.

La description est en Markdown léger (paragraphes, puces, gras), rendu par `LightMarkdown` sans `v-html`
([D24](./decisions.md#d24)). Le lancement en rituel suit `canCastAsRitual`.

Chaque sort est calculé avec la caractéristique de SA classe (`character_spells.class_id`) ; un sort sans classe retombe sur la classe active.
Les sorts de domaine (Clerc), de serment (Paladin) et de cercle (Druide, selon le terrain choisi) s'ajoutent à la liste, marqués
« Toujours préparé » : ils sont dérivés de la sous-classe et du niveau, jamais stockés, et ne se préparent ni ne se retirent.

**API :** `GET /api/character_sheets/{id}/spells` (fetch séparé — **non inclus** dans le GET principal) : sorts stockés + sorts toujours préparés (`alwaysPrepared`) + sorts lancés sans points (`freeCast`) + sorts donnés (`grants`), réunis par `loadSheetSpells`.

| Action | API |
|---|---|
| Ajouter un sort, préparer ou non | `PUT /api/character_sheets/{id}/spells` |
| Retirer un sort | `DELETE /api/character_sheets/{id}/spells?spellId=…` |
| Lancer un sort donné | `PUT /api/character_sheets/{id}/spell-uses` (total, file hors ligne) ; `PUT …/features` pour une réserve commune |
| Lancer (consommer un emplacement) | Décrémente `spellSlots` localement → sync DB (debounce de 500 ms, `useCharacterSpellcasting`) |

### Inventaire

**API :** `GET /api/character_sheets/{id}/inventory` (fetch séparé, indépendant du deep watch), `POST` pour ajouter,
`PUT` et `DELETE …/inventory/{entryId}` pour modifier et retirer. La bourse est sur `character_sheets.*` (deep watch → PUT).

**Poids porté ([D29](./decisions.md#d29)) :** `useCharacterSheet` somme `quantité × weight_g / lot_size` des objets, plus 10 g par pièce de la bourse (monture et véhicule exclus), et le compare à la capacité de charge (Force × 7,5 kg, selon la taille de l'espèce). Le réglage `encumbrance` (désactivé par défaut) applique la variante : vitesse -3 m / -6 m (partie « Encombré » du détail de vitesse), désavantage aux jets de Force, Dextérité et Constitution quand la fiche est fortement encombrée, colonne Force des armures ignorée.

Les effets des objets **actifs** — équipés, et **liés** quand l'objet exige un lien (`requiresAttunement`) — (`item_effects` → `effects`, exposés par le GET inventaire) sont injectés dans `allEffects` et dans le calcul des caractéristiques ; ils modifient résistances/immunités/vulnérabilités, DD/attaque de sort, scores de caractéristique, CA, jets de sauvegarde, initiative et scores passifs. On ne lie pas plus de 3 objets : la limite
est gardée côté fiche (`canAttune`), car un refus du serveur resterait en tête de la file hors-ligne.

### Identité et historique

**Source :** colonnes texte de `character_sheets` (`age`, `height`, `weight`, `eyes`, `hair`, `skin`,
`deity`, `backstory`, `allies`, `portraitUrl`, `name`, `alignment`) via `useCharacterIdentity`. Le
**nom du joueur** n'a pas de colonne : c'est `owner.name`, chargé par le GET depuis `users` (réduit à
`{ id, name }`). La **catégorie de taille** vient de `character_species.size`
(`shared/rules/creatureSize.ts`), l'**alignement** de `shared/rules/alignments.ts`.
**Persistence :** `sheetTextField` → deep watch → PUT (cf. [persistence.md](persistence.md)).
Le portrait se **téléverse** (image réduite dans le navigateur, stockée dans R2, cf. [persistence.md](persistence.md) §3) ou
vient d'un **lien** `http(s)` ou relatif au site. Un nom vide n'est jamais persisté : `updateCharacterSheetSchema` l'interdit.

L'historique se choisit à la création et ne se change plus sur la fiche. `GET /api/character_sheets/{id}/backgrounds` sert les
historiques globaux et ceux déjà créés pour la fiche ; les traits de personnalité passent par `useCharacterBackground`.

### PV, jets contre la mort et dés de vie

Le maximum affiché est **dérivé** (`fullMaxHp` : `hpBase` + (mod CON + bonus par niveau) × niveau) ; l'épuisement 4 le divise par deux (`effectiveMaxHp`, plafond des soins). Soins et dégâts passent par `shared/rules/damage.ts` : les PV temporaires absorbent d'abord, des dégâts à 0 PV valent un échec aux jets contre la mort (deux sur un coup critique), les dégâts restants qui atteignent le maximum tuent sur le coup, un soin remet les jets à zéro. Tomber à 0 PV rompt la concentration ; sinon un jet de Constitution est proposé (DD = max(10, ½ dégâts)).
**Source :** `character_sheets.{currentHp, hpBase, hpAdjustment, temporaryHp}` (voir [D19](decisions.md#d19) et [D41](decisions.md#d41)).
Modifier le maximum enregistre l'écart avec le maximum calculé (`hpAdjustment`).

Les jets contre la mort (`character_sheets.{deathSaveSuccesses, deathSaveFailures}`, `useCharacterVitals`) comptent à 0 PV.
Trois échecs, une mort instantanée ou l'épuisement de niveau 6 tuent. 20 naturel : 1 PV et jets remis à zéro ; 1 naturel :
deux échecs ; trois succès : stable. Le repos long et le soin par dés de vie les remettent à zéro.

**Dés de vie :** `character_sheets.currentHitDie` (JSON, `[{ die: '10', count }]` — les côtés, pas « 1d10 »).
**Persistence :** deep watch → PUT (la clé doit figurer dans `updateCharacterSheetSchema`). Le repos long
rend la moitié du total des dés, arrondie à l'inférieur (minimum 1), répartie du plus gros dé au plus petit
(`recoverHitDice`, `shared/rules/hitDice.ts`, partagé client/serveur).

### États et effets temporaires

Les états et leur durée facultative en rounds (`conditionRounds`) sont en `localStorage` ; à zéro, l'état est retiré.

Les effets temporaires (bénédiction, malédiction, sort reçu) passent par le **même canal que les objets actifs**
(`activeEffectSources`) et se limitent aux types que la fiche applique (`TEMPORARY_EFFECT_TYPES`). Une **description** libre
porte ce que la fiche ne sait pas chiffrer ; un effet peut n'avoir qu'elle.

**Source :** `character_sheets.temporary_effects` (JSON `{ id, name, description?, active, effects }[]`).
**Persistence :** mutation en place → deep watch → PUT ; validé par `temporaryEffectsSchema`
(`shared/utils/temporary_effects.ts`), le même schéma que la fenêtre applique avant d'écrire — une entrée
invalide ferait sinon échouer toute la sauvegarde de la fiche.

**Sorts actifs et durées.** Lancer un sort non instantané (`activateSpell`, appelé par les lancements de `useSpellCasting` et par `SheetConcentrationManageWindow`) crée ou réarme une entrée portant `spellId`, `concentration`, `durationLabel` (la durée du sort telle que seedée) et, quand elle se compte en rounds, `countdown { rounds, remaining }`. La durée d'un sort est **structurée** : `spells.duration_unit` (`instant`, `round`, `minute`, `hour`, `day`, `until_dispelled`, `special`) et `duration_value` (migration 0129), la concentration restant sa propre colonne. `spells.duration` garde le texte affiché : dérivé de la structure à la création (`durationText`, `shared/rules/durations.ts`), saisi tel quel pour `special`, le cas que la structure n'exprime pas (« Instantanée ou 1 heure »). 1 minute = 10 rounds (un round ≈ six secondes) ; au-delà de 10 minutes, ou sans quantité (heures, jours, dissipation, spécial), la durée est suivie et affichée sans décompte, faute d'horloge de jeu. Un sort `instant` n'est pas suivi. Un test-contrat vérifie que structure, texte et concentration du seed concordent, et la migration 0129 (gardée par `spellDurationMigration.test.ts`) pose la même structure sur les sorts déjà déployés ; un sort saisi à la main dont le texte n'est pas reconnu devient `special`. Un effet saisi à la main peut aussi recevoir une durée en rounds.
Fin de durée : une entrée qui n'est que du suivi est retirée ; si le joueur y a saisi des effets ou une description, elle est seulement désactivée (« Expiré »), et la réactiver repart pour la durée complète. Quand la concentration prend fin (rupture, 0 PV, incapacité, autre sort), les entrées qui en dépendaient prennent fin de même ; quand la durée d'un sort concentré s'épuise, la concentration est rompue. Les bonus du sort ne sont pas préremplis ([#245](https://github.com/kevmorpain/le-bureau-du-jdr/issues/245)).

### Concentration

On se concentre sur un sort de la fiche ou sur **autre chose** (libellé libre : effet de monstre, sort hors catalogue,
homebrew). La concentration s'arrête d'elle-même à 0 PV, quand un état rend incapable d'agir (`incapacitating` dans
`conditionMechanics`) et au lancement d'un autre sort à concentration.

**Source :** `character_sheets.{concentratingSpellId, concentratingOn}`.

---

## Patterns clés

**Auto-save :** Le deep watch sur `characterSheet` (`useAutoSave`, cf. [`persistence.md`](./persistence.md)) persiste via `PUT /api/character_sheets/{id}`. Ne couvre **pas** l'inventaire, les sorts ni les emplacements — ces domaines ont leurs propres endpoints et composables.

**`spellSlots` (provide/inject) :** la page fournit `spellSlots` via `provide('spellSlots', spellSlots)`. Les composants l'injectent (sinon des instances indépendantes), pour afficher et modifier les emplacements sans passer par tout l'arbre de props.

**Affichage des dégâts et soins hors de la fiche :** `DamageSection` et `HealSection` lisent `useSpellLens`, pour ne pas
instancier tout l'arbre `useCharacterSheet` depuis un composant leaf. La fiche calcule ses propres valeurs (`usePlayCardDetails`).

**Montée en puissance des sorts :** la résolution « quelle valeur à quel niveau » (tables `damage_at_*`, `heal_at_*`, `count_at_*`) vit dans le module pur [`shared/rules/spellScaling.ts`](../shared/rules/spellScaling.ts) — source unique du **jet** (`rollSpellEffect`) comme de l'**affichage** (`usePlayCardDetails`, `DamageSection`, `HealSection`, `SpellCardBuilder`). Les sections affichent le niveau de **base** ; la progression complète est rendue par `UpcastSection` (encart « Aux niveaux supérieurs » de `SpellCard`) et, au moment de choisir un niveau, par le tiroir (l'emplacement qu'on dépense) et `SheetSpellDamageWindow` (le niveau auquel on jette les dégâts d'un sort d'attaque, sans rien dépenser). Leur libellé commun vient de `useSpellEffectPreview`.

Pièges de la montée en puissance : `upcastRows` ne liste que les niveaux où la valeur **change** (Arme spirituelle : 4, 6, 8) ; `parseDiceNotation` accepte un bonus fixe (`10d6+40`) et une valeur plate, qui ne se jette pas ; le test-contrat `spellSeedData.test.ts` garde qu'une table par emplacement commence au niveau du sort. Un sort d'**attaque** jette ses dégâts en deux gestes : « Dégâts » ouvre `SheetSpellDamageWindow`, qui part du niveau du lancement (`useSpellCasting`, mémoire de session), ne dépense rien et propose les niveaux même épuisés.

**Défenses :** `defenseEntries` (`useCharacterConditions`) indexe par `dmg:<type>` (dont `dmg:all`) et `cond:<état>` ; `useHitPointActions` cherche `dmg:${damageType}` puis `dmg:all`.

**`useFetch` et réactivité :** `useFetch` retourne un `shallowRef`. Pour déclencher la réactivité sur une mise à jour d'élément dans un tableau, toujours réassigner `data.value` entier (ex. `.map(...)`) — ne pas muter un élément en place.

**Fetch null-guard :** Tous les `useFetch` dans les composables de personnage retournent `null` comme URL si `characterId` est `undefined`, pour éviter des requêtes parasites quand `useCharacterSheet()` est appelé sans argument (ex. depuis la page spellbook).

---

## Ce qui est dans la DB mais pas encore dans l'UI

| Champ | Table | Statut |
|---|---|---|
| Points d'expérience | — | Pas dans le schéma (la montée de niveau est manuelle) |
