import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { relations, sql } from 'drizzle-orm'
import type { Formula } from '~~/shared/utils/formula'
import type { FeatureTag } from '~~/shared/rules/featureTags'
import type { FeatCategory } from '~~/shared/rules/featCategories'
import type { Ruleset } from '~~/shared/rules/ruleset'
import type { Source } from '~~/shared/rules/source'
import type { ResourceKey } from '~~/shared/rules/classResources'
import type { FeatureFamily } from '~~/shared/rules/featureFamilies'
import type { AbilityScoreKey, Effect } from './effects'
import classes from './classes'
import subclasses from './subclasses'
import speciesLineages from './species_lineages'
import rollTables from './roll_tables'
import contentPacks from './content_packs'
import featureEffects from './feature_effects'
import speciesFeatures from './species_features'
import characterFeatures from './character_features'

// `proficiency_grant` : porteur des maîtrises de base d'une classe — jamais matérialisé ni affiché, la
// fiche dérive ses effets de l'origine.
// `multiclass_proficiency_grant` : idem pour le sous-ensemble reçu en rejoignant la classe par
// multiclassage — dérivé pour les classes NON principales, à la place du précédent.
// `choice_carrier` : porteur d'un point de choix dont le résultat est déjà rendu ailleurs (choix de
// sous-classe) — lu par le catalogue, jamais matérialisé.
// `fighting_style` : feature-OPTION d'un style ; seule l'option CHOISIE est copiée sur la fiche.
export type FeatureType = 'species_trait' | 'class_feature' | 'subclass_feature' | 'lineage_feature' | 'eldritch_invocation' | 'feat' | 'boon' | 'background_feature' | 'proficiency_grant' | 'multiclass_proficiency_grant' | 'choice_carrier' | 'fighting_style'
export type ActionType = 'action' | 'bonus_action' | 'reaction' | 'free'
export const RECHARGE_TYPES = ['short_rest', 'long_rest', 'dawn'] as const
export type RechargeType = typeof RECHARGE_TYPES[number]

export interface SpendTrigger {
  /** `attack_roll`: once the d20 is seen, before the result is known. `hit`: once the attack hit. */
  on: 'attack_roll' | 'hit'
  meleeOnly?: boolean
  /** `die`: the reserve's die (superiority die). */
  adds?: { to: 'attack' | 'damage', amount: 'die' | number }
  /** The target's save, against the reserve's DC, and what failing it does. */
  save?: AbilityScoreKey
  effect?: string
}

export interface NamedSpend {
  label: string
  amount: number
  minClassLevel?: number
  /** A spend that is an action of its own (Flurry of Blows) gets a card. */
  actionType?: ActionType
  afterAttackAction?: boolean
  summary?: string
}

export interface FeatureMeta {
  slotLevelFormula?: Formula
  /** `maxUsesFormula` purement informatif : n'affiche pas de compteur d'utilisations sur la fiche. */
  hideCounter?: boolean
  /** Réserve que porte la feature ; deux features de même clé en partagent le compteur (Conduit divin du Clerc et du Paladin). */
  resource?: ResourceKey
  /** Réserve dépensée par paquets (ki, points de sorcellerie, Imposition des mains) : « n/N » plutôt qu'une pastille par point. */
  pool?: boolean
  /** À partir de ce niveau de la classe propriétaire, plus de limite d'utilisations (Rage au niveau 20). */
  unlimitedFromClassLevel?: number
  /** Effets en vigueur tant que la feature est active (Rage). */
  whileActive?: Effect[]
  /** La capacité active prend fin d'elle-même au « Nouveau tour » du Mode Combat (Attaque téméraire). */
  endsOnNewTurn?: boolean
  /** Armure lourde portée : `whileActive` est suspendu (Rage). */
  suspendedByHeavyArmor?: boolean
  /** La capacité active prend fin quand le personnage tombe inconscient (0 PV ou état Inconscient) : Rage. */
  endsWhenUnconscious?: boolean
  /** Au « Nouveau tour », la capacité active prend fin si le joueur n'a ni attaqué une créature hostile ni subi de dégâts depuis son tour précédent (Rage). */
  endsWithoutCombat?: boolean
  /** À partir de ce niveau de la classe propriétaire, `endsWithoutCombat` ne s'applique plus (Rage persistante). */
  persistentFromClassLevel?: number
  /** Tant que la capacité est active, on ne lance ni ne maintient de sort (Rage). */
  blocksSpellcasting?: boolean
  /** DD que propose la réserve : 8 + maîtrise + modificateur (DD de ki) ; avec plusieurs caractéristiques, la meilleure (Force ou Dextérité). */
  saveDcAbility?: AbilityScoreKey | AbilityScoreKey[]
  /** Usages que la feature décrit en texte et qu'elle paie à même sa réserve (Défense patiente, Déluge de coups…). */
  spends?: NamedSpend[]
  /** Points que la réserve regagne sur décision du joueur ; `whenEmpty` : seulement réserve vide (Perfection de l'être : 4 ki à l'initiative). */
  regains?: { label: string, amount: number, minClassLevel?: number, whenEmpty?: boolean }[]
  /**
   * Capacité payée par la réserve d'une AUTRE feature (options de Métamagie) ; `spell_level` : coût = niveau du sort, minimum 1.
   * `upgrades` : versions plus fortes, dont le montant s'ajoute au coût.
   */
  cost?: { resource: ResourceKey, amount: number | 'spell_level', upgrades?: { label: string, amount: number, minClassLevel?: number }[] }
  /** When the weapon drawer offers the cost, and what paying it does. */
  trigger?: SpendTrigger
  /** Casts a spell of the class list, up to this level, at this level and without points; `maxUsesFormula` counts the uses. */
  freeCast?: { spellLevel: number }
  /** Spells may be cast for fewer points with a lesser effect. The app applies the cost and the smaller dice only. */
  reducedCasting?: { reduction: Formula, minCost: number, ignoresOneFromClassLevel?: number }
  /**
   * Keeps points of this pool, rests included: `currentUses` counts what it HOLDS, up to `maxUsesFormula`. With `items`
   * (keys of the same pack), it needs one of these objects, which only the feature creates.
   */
  pointStore?: { resource: ResourceKey, items?: string[] }
  /**
   * How the spells this feature gives are cast: with the best of `abilities`, or with the ability chosen on the feature
   * of the same pack that has the `abilityFrom` key. `castLevel`: they are only cast with the uses of this feature, at
   * this level.
   */
  grantedSpells?: { abilities?: AbilityScoreKey[], abilityFrom?: string, castLevel?: Formula }
  /** On a short rest, hit dice of the class give points back; `maxUsesFormula` counts the dice. */
  hitDiceExchange?: { resource: ResourceKey }
  /** Where the character view lists the feature, when its effects alone would place it wrong. */
  sheetDisplay?: FeatureFamily
}

export interface FeaturePrerequisite {
  requiredPactBoon?: 'chain' | 'blade' | 'tome'
  requiredSpellName?: string
  requiredInvocationName?: string
  // Au moins une des caractéristiques listées doit atteindre `score`.
  minAbilityScore?: { abilities: AbilityScoreKey[], score: number }
  requiredArmorProficiency?: 'light' | 'medium' | 'heavy'
  requiresSpellcasting?: boolean
  // Keys of elements of the same pack, unlike the names above: the server refuses the feat without them.
  requiredSpeciesKey?: string
  requiredBackgroundKey?: string
  requiredFeatureKey?: string
}

const features = sqliteTable(
  'features',
  {
    id: integer().primaryKey().notNull(),
    name: text('name').notNull(),
    description: text('description'),
    ruleset: text('ruleset').$type<Ruleset>().notNull().default('5'),
    source: text('source').$type<Source>().notNull().default('core'),
    packId: integer('pack_id').references(() => contentPacks.id),
    contentKey: text('content_key'),
    featureType: text('feature_type').$type<FeatureType>().notNull(),
    // class/subclass features only
    classId: integer('class_id').references(() => classes.id, { onDelete: 'set null' }),
    subclassId: integer('subclass_id').references(() => subclasses.id, { onDelete: 'set null' }),
    // Lignée propriétaire, symétrique de `subclass_id` (D17).
    lineageId: integer('lineage_id').references(() => speciesLineages.id, { onDelete: 'set null' }),
    // Table à lancer que la capacité consulte ; plusieurs capacités peuvent partager la même.
    rollTableId: integer('roll_table_id').references(() => rollTables.id, { onDelete: 'set null' }),
    levelRequired: integer('level_required'),
    // Groupe d'options auquel la feature appartient. Indexé : résout `optionSource:{feature_group}`.
    tag: text('tag').$type<FeatureTag>(),
    // Group of a `class_option`, as named by `optionSource.key`.
    optionKey: text('option_key'),
    // Seuls les dons 2024 en portent une ; NULL ⇒ proposé par tout `optionSource:{feats}` sans catégorie.
    featCategory: text('feat_category').$type<FeatCategory>(),
    actionType: text('action_type').$type<ActionType>(),
    maxUsesFormula: text('max_uses_formula', { mode: 'json' }).$type<Formula>(),
    rechargeType: text('recharge_type').$type<RechargeType>(),
    meta: text('meta', { mode: 'json' }).$type<FeatureMeta>(),
    prerequisites: text('prerequisites', { mode: 'json' }).$type<FeaturePrerequisite>(),
    createdAt: text('created_at').$defaultFn(() => new Date().toISOString()),
    updatedAt: text('updated_at'),
  },
  table => [
    index('features_class_id_idx').on(table.classId),
    index('features_subclass_id_idx').on(table.subclassId),
    index('features_lineage_id_idx').on(table.lineageId),
    index('features_tag_idx').on(table.tag),
    uniqueIndex('features_pack_content_key_idx').on(table.packId, table.contentKey).where(sql`content_key IS NOT NULL`),
  ],
)

export const featuresRelations = relations(features, ({ one, many }) => ({
  class: one(classes, {
    fields: [features.classId],
    references: [classes.id],
  }),
  subclass: one(subclasses, {
    fields: [features.subclassId],
    references: [subclasses.id],
  }),
  featureEffects: many(featureEffects),
  speciesFeatures: many(speciesFeatures),
  characterFeatures: many(characterFeatures),
}))

export default features
