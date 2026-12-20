import { z } from 'zod'
import type { BackgroundSuggestions } from '~~/server/db/schema/backgrounds'
import type { FeatureMeta, FeaturePrerequisite, FeatureType } from '~~/server/db/schema/features'
import type { DamageEntry, HealEntry, MultiAttack } from '~~/server/db/schema/spells'
import { ABILITY_KEYS, abilityEnum, type AbilityKey } from '~~/shared/rules/abilities'
import { choiceKindEnum, type ChoiceKind, type OptionSource } from '~~/shared/rules/choices'
import { CLASS_DB_NAMES, type ClassSlug } from '~~/shared/rules/classSlugs'
import { CREATURE_SIZE_LABELS, type CreatureSizeCode } from '~~/shared/rules/creatureSize'
import { backgroundPrerequisiteSchema, creatureTypeEnum } from '~~/shared/rules/creatureTypes'
import { COUNTED_DURATION_UNITS, durationText, SPELL_DURATION_UNITS } from '~~/shared/rules/durations'
import { featCategoryEnum } from '~~/shared/rules/featCategories'
import { FEATURE_FAMILIES } from '~~/shared/rules/featureFamilies'
import { featureTagEnum, type FeatureTag } from '~~/shared/rules/featureTags'
import type { Effect } from '~~/server/db/schema/effects'
import { RARITIES } from '~~/shared/rules/itemRarity'
import { skillEnum } from '~~/shared/rules/skills'
import { SPELL_POINTS } from '~~/shared/rules/spellPoints'
import { hasGainBeforeSubclass, spellRulesSchema, subclassSpellRulesSchema } from '~~/shared/rules/spellRules'
import { SPELLCASTING_TYPES } from '~~/shared/rules/spellcasting'
import { EQUIPMENT_PACKS, type EquipmentGroup, type EquipmentRef, type ItemSelector, type PackKey } from '~~/shared/rules/startingEquipment'
import {
  armorPropertiesSchema, equipmentPropertiesSchema, itemRechargeTypeSchema, toolPropertiesSchema, weaponPropertiesSchema,
} from '~~/shared/utils/item'
import {
  classLevelSchema, damageTypeSchema, effectSchema, formulaSchema, positiveIntSchema, rechargeSchema, resourceKeySchema,
  textSchema,
} from './effects'

// To increase when a file written for the previous format can no longer be read as is.
export const PACK_FORMAT_VERSION = 6

export const CONTENT_SECTIONS = ['classes', 'subclasses', 'species', 'lineages', 'backgrounds', 'rollTables', 'features', 'spells', 'items'] as const
export type ContentSection = (typeof CONTENT_SECTIONS)[number]

/** Identifies a row across loads: its name may change, its key may not. */
export const contentKeySchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80)

/** An element of the same pack, by its key, or a public one, by its name. Never one of another pack. */
const refSchema = z.object({ key: contentKeySchema.optional(), publicName: textSchema.optional() }).strict()
  .refine(ref => (ref.key === undefined) !== (ref.publicName === undefined), 'Either `key` or `publicName`')

export type ContentRef = z.infer<typeof refSchema>

const descriptionSchema = textSchema.nullable()
const abilityPrerequisitesSchema = z.record(abilityEnum, positiveIntSchema) as z.ZodType<Partial<Record<AbilityKey, number>>>

const itemSelectorSchema = z.union([
  z.object({ weapon: z.array(z.enum(['simple_melee', 'simple_ranged', 'martial_melee', 'martial_ranged'])).min(1) }).strict(),
  z.object({ tool: z.enum(['artisan', 'gaming', 'musical', 'other']), except: z.array(textSchema).optional() }).strict(),
  z.object({ category: textSchema }).strict(),
]) satisfies z.ZodType<ItemSelector>

const equipmentRefSchema = z.union([
  z.object({
    item: textSchema, quantity: positiveIntSchema.optional(), itemType: z.enum(['weapon', 'armor', 'equipment', 'tool']).optional(),
  }).strict(),
  z.object({ pick: itemSelectorSchema }).strict(),
  z.object({ pack: z.enum(Object.keys(EQUIPMENT_PACKS) as [PackKey, ...PackKey[]]) }).strict(),
  z.object({ po: positiveIntSchema }).strict(),
]) satisfies z.ZodType<EquipmentRef>

/** One group per line of the starting equipment: what is given, or the options to choose from. */
export const equipmentGroupSchema = z.union([
  z.object({ fixed: z.array(equipmentRefSchema).min(1) }).strict(),
  z.object({
    options: z.array(z.object({ refs: z.array(equipmentRefSchema).min(1), label: textSchema.optional() }).strict()).min(2),
  }).strict(),
]) satisfies z.ZodType<EquipmentGroup>

const classSchema = z.object({
  key: contentKeySchema,
  name: textSchema,
  description: descriptionSchema,
  hitDice: z.enum(['1d6', '1d8', '1d10', '1d12']),
  subclassLevel: classLevelSchema,
  spellcastingType: z.enum(SPELLCASTING_TYPES),
  spellcastingAbility: abilityEnum.nullable(),
  spellRules: spellRulesSchema.nullable(),
  allowsMulticlass: z.boolean(),
  startingEquipment: z.array(equipmentGroupSchema),
  multiclassSkillCount: z.number().int().min(0),
  multiclassPrerequisites: z.array(abilityPrerequisitesSchema),
  /** Public spells of its list. A spell of the pack names its classes itself. */
  publicSpells: z.array(textSchema),
}).strict()

const subclassSchema = z.object({
  key: contentKeySchema,
  class: refSchema,
  name: textSchema,
  description: descriptionSchema,
  spellcastingAbility: abilityEnum.nullable(),
  spellRules: subclassSpellRulesSchema.nullable(),
  /** Public spells it adds to the list of its class. One that is given is an `always_prepared_spell` effect. */
  publicSpells: z.array(textSchema),
}).strict()

const speciesSchema = z.object({
  key: contentKeySchema,
  name: textSchema,
  description: descriptionSchema,
  size: z.enum(Object.keys(CREATURE_SIZE_LABELS) as [CreatureSizeCode, ...CreatureSizeCode[]]),
  speed: z.number().int().min(0),
  creatureTypes: z.array(creatureTypeEnum).min(1),
}).strict()

const lineageSchema = z.object({
  key: contentKeySchema,
  species: refSchema,
  name: textSchema,
  description: descriptionSchema,
}).strict()

const backgroundSchema = z.object({
  key: contentKeySchema,
  name: textSchema,
  description: z.string(),
  skillProficiencies: z.array(textSchema),
  toolProficiencies: z.array(textSchema),
  languageProficiencies: z.array(textSchema),
  featureName: z.string(),
  featureDescription: z.string(),
  prerequisite: backgroundPrerequisiteSchema.nullable(),
  startingEquipment: z.array(equipmentGroupSchema),
  suggestions: z.object({
    personality: z.array(textSchema), ideals: z.array(textSchema), bonds: z.array(textSchema), flaws: z.array(textSchema),
  }).strict() satisfies z.ZodType<BackgroundSuggestions>,
  /** Public spells it adds to the lists of every class. A spell of the pack names its backgrounds itself. */
  publicSpells: z.array(textSchema),
}).strict()

const rollTableSchema = z.object({
  key: contentKeySchema,
  name: textSchema,
  die: z.number().int().min(2).max(100),
  entries: z.array(z.object({ min: positiveIntSchema, max: positiveIntSchema, text: textSchema }).strict()).min(1),
}).strict().superRefine(({ die, entries }, ctx) => {
  const isComplete = entries.every(({ min, max }, i) => min <= max && min === (entries[i - 1]?.max ?? 0) + 1)
  if (!isComplete || entries.at(-1)!.max !== die) {
    ctx.addIssue({ code: 'custom', path: ['entries'], message: 'The entries must cover every result of the die, in order' })
  }
})

const optionSourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('enum'), values: z.array(textSchema).min(1) }).strict(),
  z.object({ type: z.literal('subclasses') }).strict(),
  z.object({ type: z.literal('lineages') }).strict(),
  z.object({ type: z.literal('feature_group'), group: featureTagEnum, key: contentKeySchema.optional() }).strict(),
  z.object({ type: z.literal('skills'), from: z.union([z.array(skillEnum).min(1), z.literal('all')]) }).strict(),
  z.object({ type: z.literal('proficient_skills') }).strict(),
  z.object({ type: z.literal('languages'), from: z.array(textSchema).min(1).optional() }).strict(),
  z.object({ type: z.literal('tools'), from: z.array(textSchema).min(1).optional(), orLanguages: z.boolean().optional() }).strict(),
  z.object({
    type: z.literal('abilities'),
    from: z.array(abilityEnum).min(1),
    distributions: z.array(z.enum(['2+1', '1+1+1'])).min(1),
  }).strict(),
  z.object({
    type: z.literal('listed_spells'),
    level: z.number().int().min(0).max(9),
    schoolsByOption: z.record(contentKeySchema, z.array(textSchema).min(1)),
  }).strict(),
  z.object({
    type: z.literal('spells'),
    // A public class only: the list of a private class cannot be named here yet.
    spellClass: z.enum(Object.keys(CLASS_DB_NAMES) as [ClassSlug, ...ClassSlug[]]),
    maxLevel: z.number().int().min(0).max(9).optional(),
    cantripsOnly: z.boolean().optional(),
  }).strict(),
  z.object({ type: z.literal('feats'), category: featCategoryEnum.optional() }).strict(),
]) satisfies z.ZodType<Exclude<OptionSource, { type: 'proficient_weapons' }>>

// What the app knows how to resolve for each choice. Empty: 2024 choices, or ones that no code handles.
export const OPTION_SOURCES_BY_KIND: Record<ChoiceKind, readonly OptionSource['type'][]> = {
  subclass: ['subclasses'],
  lineage: ['lineages'],
  pact_boon: ['feature_group'],
  fighting_style: ['feature_group'],
  additional_fighting_style: ['feature_group'],
  expertise: ['proficient_skills'],
  invocations: ['feature_group'],
  asi_or_feat: ['abilities'],
  metamagic: ['feature_group'],
  maneuvers: ['feature_group'],
  elemental_disciplines: ['feature_group'],
  class_options: ['feature_group'],
  origin_options: ['feature_group'],
  ability_scores: ['abilities'],
  skill: ['skills'],
  language: ['languages'],
  tool: ['tools'],
  cantrip: ['spells'],
  granted_spell: ['listed_spells'],
  spell: ['spells'],
  ancestry: [],
  weapon_mastery: [],
  terrain: ['enum'],
  favored_enemy: ['enum'],
  spellcasting_ability: ['enum'],
}

export const FEATURE_GROUP_BY_KIND: Partial<Record<ChoiceKind, FeatureTag>> = {
  pact_boon: 'pact_boon',
  fighting_style: 'fighting_style',
  additional_fighting_style: 'fighting_style',
  invocations: 'invocation',
  metamagic: 'metamagic',
  maneuvers: 'maneuver',
  elemental_disciplines: 'elemental_discipline',
  class_options: 'class_option',
  origin_options: 'origin_option',
}

const KEYED_KINDS: readonly ChoiceKind[] = ['class_options', 'origin_options']

export const choiceSchema = z.object({
  kind: choiceKindEnum,
  count: formulaSchema,
  optionSource: optionSourceSchema,
  replaceable: z.boolean(),
}).strict().superRefine(({ kind, optionSource }, ctx) => {
  if (!OPTION_SOURCES_BY_KIND[kind].includes(optionSource.type)) {
    ctx.addIssue({ code: 'custom', path: ['optionSource', 'type'], message: 'Not handled for this kind of choice' })
  } else if (optionSource.type === 'feature_group' && optionSource.group !== FEATURE_GROUP_BY_KIND[kind]) {
    ctx.addIssue({ code: 'custom', path: ['optionSource', 'group'], message: 'Not the group of this kind of choice' })
  } else if (optionSource.type === 'feature_group' && (optionSource.key !== undefined) !== KEYED_KINDS.includes(kind)) {
    ctx.addIssue({ code: 'custom', path: ['optionSource', 'key'], message: 'Required for `class_options` and `origin_options`, and only for them' })
  }
})

const spendSchema = z.object({ label: textSchema, amount: positiveIntSchema, minClassLevel: classLevelSchema.optional() }).strict()

const actionTypeSchema = z.enum(['action', 'bonus_action', 'reaction', 'free'])

const namedSpendSchema = spendSchema.extend({
  actionType: actionTypeSchema.optional(),
  afterAttackAction: z.boolean().optional(),
  summary: textSchema.optional(),
}).strict()

const spendTriggerSchema = z.object({
  on: z.enum(['attack_roll', 'hit']),
  meleeOnly: z.boolean().optional(),
  adds: z.object({ to: z.enum(['attack', 'damage']), amount: z.union([z.literal('die'), positiveIntSchema]) }).strict().optional(),
  save: abilityEnum.optional(),
  effect: textSchema.optional(),
}).strict()

export const featureMetaSchema = z.object({
  slotLevelFormula: formulaSchema.optional(),
  hideCounter: z.boolean().optional(),
  resource: resourceKeySchema.optional(),
  pool: z.boolean().optional(),
  unlimitedFromClassLevel: classLevelSchema.optional(),
  whileActive: z.array(effectSchema).optional(),
  endsOnNewTurn: z.boolean().optional(),
  suspendedByHeavyArmor: z.boolean().optional(),
  endsWhenUnconscious: z.boolean().optional(),
  endsWithoutCombat: z.boolean().optional(),
  persistentFromClassLevel: classLevelSchema.optional(),
  blocksSpellcasting: z.boolean().optional(),
  saveDcAbility: z.union([abilityEnum, z.array(abilityEnum).min(1)]).optional(),
  spends: z.array(namedSpendSchema).optional(),
  regains: z.array(spendSchema.extend({ whenEmpty: z.boolean().optional() }).strict()).optional(),
  cost: z.object({
    resource: resourceKeySchema,
    amount: z.union([positiveIntSchema, z.literal('spell_level')]),
    upgrades: z.array(spendSchema).min(1).optional(),
  }).strict().optional(),
  trigger: spendTriggerSchema.optional(),
  freeCast: z.object({ spellLevel: z.number().int().min(1).max(9) }).strict().optional(),
  reducedCasting: z.object({
    reduction: formulaSchema, minCost: z.number().int().min(0), ignoresOneFromClassLevel: classLevelSchema.optional(),
  }).strict().optional(),
  pointStore: z.object({ resource: resourceKeySchema, items: z.array(contentKeySchema).min(1).optional() }).strict().optional(),
  hitDiceExchange: z.object({ resource: resourceKeySchema }).strict().optional(),
  grantedSpells: z.object({
    abilities: z.array(abilityEnum).min(1).optional(), abilityFrom: contentKeySchema.optional(), castLevel: formulaSchema.optional(),
  }).strict().refine(grant => !grant.abilities || !grant.abilityFrom, 'Either `abilities` or `abilityFrom`').optional(),
  sheetDisplay: z.enum(FEATURE_FAMILIES).optional(),
} satisfies Record<keyof FeatureMeta, z.ZodTypeAny>).strict() satisfies z.ZodType<FeatureMeta>

export const featurePrerequisiteSchema = z.object({
  requiredPactBoon: z.enum(['chain', 'blade', 'tome']).optional(),
  requiredSpellName: textSchema.optional(),
  requiredInvocationName: textSchema.optional(),
  minAbilityScore: z.object({ abilities: z.array(abilityEnum).min(1), score: positiveIntSchema }).strict().optional(),
  requiredArmorProficiency: z.enum(['light', 'medium', 'heavy']).optional(),
  requiresSpellcasting: z.boolean().optional(),
  requiredSpeciesKey: contentKeySchema.optional(),
  requiredBackgroundKey: contentKeySchema.optional(),
  requiredFeatureKey: contentKeySchema.optional(),
} satisfies Record<keyof FeaturePrerequisite, z.ZodTypeAny>).strict() satisfies z.ZodType<FeaturePrerequisite>

const OWNER_TYPES = ['class', 'subclass', 'species', 'lineage', 'background'] as const
export type OwnerType = (typeof OWNER_TYPES)[number]

export const SECTION_BY_OWNER = {
  class: 'classes', subclass: 'subclasses', species: 'species', lineage: 'lineages', background: 'backgrounds',
} as const satisfies Record<OwnerType, ContentSection>

// Where the app looks for each type; `null`: no owner. A feat that belongs to a background is given by it.
// A `choice_carrier` without an owner would be a rule for every character.
export const OWNERS_BY_FEATURE_TYPE = {
  species_trait: ['species'],
  class_feature: ['class', null],
  subclass_feature: ['subclass'],
  lineage_feature: ['lineage'],
  eldritch_invocation: [null],
  feat: [null, 'background'],
  background_feature: ['background'],
  boon: [null],
  proficiency_grant: ['class', 'background'],
  multiclass_proficiency_grant: ['class'],
  choice_carrier: ['class', 'subclass', 'background'],
  fighting_style: ['class', null],
} as const satisfies Partial<Record<FeatureType, readonly (OwnerType | null)[]>>

type SupportedFeatureType = keyof typeof OWNERS_BY_FEATURE_TYPE

const FEATURE_TYPES = Object.keys(OWNERS_BY_FEATURE_TYPE) as [SupportedFeatureType, ...SupportedFeatureType[]]

const OPTION_TYPES: Partial<Record<FeatureTag, readonly FeatureType[]>> = {
  class_option: ['class_feature', 'subclass_feature'],
  origin_option: ['background_feature'],
}

const DERIVED_OWNERS: readonly OwnerType[] = ['species', 'lineage', 'background']

// Features whose granted spells and own choices the app reads.
const GRANTING_TYPES: readonly FeatureType[] = ['species_trait', 'lineage_feature', 'feat', 'background_feature']

const FEAT_CHOICE_KINDS: readonly ChoiceKind[] = ['class_options', 'granted_spell', 'spellcasting_ability']

const OWNER_TYPES_BY_KIND: Partial<Record<ChoiceKind, readonly FeatureType[]>> = {
  class_options: ['choice_carrier', 'class_feature', 'subclass_feature', 'feat'],
  origin_options: ['choice_carrier'],
  granted_spell: ['feat'],
  ability_scores: ['species_trait'],
}

const TAG_BY_FEATURE_TYPE: Partial<Record<FeatureType, FeatureTag>> = {
  eldritch_invocation: 'invocation',
  fighting_style: 'fighting_style',
}

const featureSchema = z.object({
  key: contentKeySchema,
  name: textSchema,
  description: descriptionSchema,
  featureType: z.enum(FEATURE_TYPES),
  /** Always an element of the same pack: its features are read through it. */
  owner: z.object({ type: z.enum(OWNER_TYPES), key: contentKeySchema }).strict().nullable(),
  levelRequired: classLevelSchema.nullable(),
  tag: featureTagEnum.nullable(),
  /** Group of a `class_option` or of an `origin_option`, as its choice names it. Its owner is what offers it. */
  optionKey: contentKeySchema.nullable(),
  actionType: actionTypeSchema.nullable(),
  maxUsesFormula: formulaSchema.nullable(),
  rechargeType: rechargeSchema.nullable(),
  meta: featureMetaSchema.nullable(),
  prerequisites: featurePrerequisiteSchema.nullable(),
  /** Key of a table of the pack. */
  rollTable: contentKeySchema.nullable(),
  effects: z.array(effectSchema),
  choices: z.array(choiceSchema),
}).strict().superRefine((feature, ctx) => {
  const { featureType, owner, levelRequired, tag, optionKey, meta, choices } = feature
  const optionTypes = tag ? OPTION_TYPES[tag] : undefined
  const isOwnedOption = optionTypes !== undefined
  const owners: readonly (OwnerType | null)[] = OWNERS_BY_FEATURE_TYPE[featureType]
  if (!owners.includes(owner?.type ?? null)) {
    ctx.addIssue({ code: 'custom', path: ['owner'], message: 'Not the owner this type of feature needs' })
  }
  const expectedTag = TAG_BY_FEATURE_TYPE[featureType]
  const isTagAllowed = optionTypes ? optionTypes.includes(featureType) : featureType === 'class_feature'
  if (expectedTag ? tag !== expectedTag : tag !== null && !isTagAllowed) {
    ctx.addIssue({ code: 'custom', path: ['tag'], message: 'Not the tag of this type of feature' })
  }
  if (featureType === 'class_feature' && !owner && !tag) {
    ctx.addIssue({ code: 'custom', path: ['owner'], message: 'Only an option of a group may have no owner' })
  }
  if (isOwnedOption !== (optionKey !== null)) {
    ctx.addIssue({ code: 'custom', path: ['optionKey'], message: 'Required for a `class_option` or an `origin_option`, and only for them' })
  }
  if (isOwnedOption && !owner) {
    ctx.addIssue({ code: 'custom', path: ['owner'], message: 'Such an option belongs to what offers it' })
  }
  // The app counts their uses, and gives them back on a long rest. A store keeps what it holds, rests included.
  const countedRecharges = [
    [meta?.freeCast, 'long_rest'], [meta?.hitDiceExchange, 'long_rest'], [meta?.pointStore, null],
  ] as const
  for (const [counted, recharge] of countedRecharges) {
    if (!counted) continue
    if (!feature.maxUsesFormula) ctx.addIssue({ code: 'custom', path: ['maxUsesFormula'], message: 'Required for this kind of feature' })
    if (feature.rechargeType !== recharge) ctx.addIssue({ code: 'custom', path: ['rechargeType'], message: 'Not the recharge this kind of feature needs' })
  }
  if (meta?.freeCast && (featureType !== 'class_feature' || tag)) {
    ctx.addIssue({ code: 'custom', path: ['meta', 'freeCast'], message: 'Only for a feature that a class gives' })
  }
  // The app casts the spells, with uses that a rest gives back.
  if (meta?.grantedSpells && !GRANTING_TYPES.includes(featureType)) {
    ctx.addIssue({ code: 'custom', path: ['meta', 'grantedSpells'], message: 'Not read for this type of feature' })
  }
  if (meta?.grantedSpells?.castLevel && (!feature.maxUsesFormula || !feature.rechargeType)) {
    ctx.addIssue({ code: 'custom', path: ['maxUsesFormula'], message: 'A feature that casts its spells needs uses and a recharge' })
  }
  if (featureType !== 'eldritch_invocation' && feature.effects.some(({ type, value }) => type === 'spell_grant' && value.slotUse === 'required')) {
    ctx.addIssue({ code: 'custom', path: ['effects'], message: 'Only an invocation spends a Pact Magic slot' })
  }
  // The sheet hides the trait that carries this choice, with all that it would give.
  if (choices.some(choice => choice.kind === 'lineage') && (feature.effects.length || feature.maxUsesFormula || meta || feature.rollTable)) {
    ctx.addIssue({ code: 'custom', path: ['choices'], message: 'The trait that gives the choice of a lineage cannot give anything else' })
  }
  // Derived features have no row of their own to keep what is chosen with a feat, nor a state.
  if (owner && DERIVED_OWNERS.includes(owner.type) && feature.effects.some(({ type }) => type.endsWith('_choice'))) {
    ctx.addIssue({ code: 'custom', path: ['effects'], message: 'Use `choices`: nothing keeps the choice of this effect' })
  }
  if ((owner?.type === 'species' || owner?.type === 'lineage') && meta?.whileActive) {
    ctx.addIssue({ code: 'custom', path: ['meta', 'whileActive'], message: 'Not read for this type of feature' })
  }
  const { requiredSpeciesKey, requiredBackgroundKey, requiredFeatureKey } = feature.prerequisites ?? {}
  if ((requiredSpeciesKey ?? requiredBackgroundKey ?? requiredFeatureKey) !== undefined && featureType !== 'feat') {
    ctx.addIssue({ code: 'custom', path: ['prerequisites'], message: 'These keys are only checked for a feat' })
  }
  // The server compares this level with the class level: without one, the feature is never given.
  const isGivenByLevel = !tag && (owner?.type === 'class' || owner?.type === 'subclass')
  if (isGivenByLevel && levelRequired === null) {
    ctx.addIssue({ code: 'custom', path: ['levelRequired'], message: 'Required for this type of feature' })
  }
  choices.forEach(({ kind }, i) => {
    const allowedTypes = OWNER_TYPES_BY_KIND[kind]
    if (allowedTypes && !allowedTypes.includes(featureType)) {
      ctx.addIssue({ code: 'custom', path: ['choices', i, 'kind'], message: 'Not read for this type of feature' })
    }
    if (featureType === 'feat' && !FEAT_CHOICE_KINDS.includes(kind)) {
      ctx.addIssue({ code: 'custom', path: ['choices', i, 'kind'], message: 'Not handled for a feat' })
    }
    if (choices.findIndex(choice => choice.kind === kind) !== i) {
      ctx.addIssue({ code: 'custom', path: ['choices', i, 'kind'], message: 'A feature has one choice of each kind' })
    }
    const neededOwner = kind === 'subclass' ? 'class' : kind === 'lineage' ? 'species' : null
    if (neededOwner && owner?.type !== neededOwner) {
      ctx.addIssue({ code: 'custom', path: ['choices', i, 'kind'], message: 'Not the owner this kind of choice needs' })
    }
  })
})

const diceSchema = z.string().regex(/^\d+(?:d\d+)?(?:\s*[+-]\s*\d+)?$/)
const spellLevelSchema = z.number().int().min(0).max(9)
const byLevel = <T extends z.ZodTypeAny>(maxLevel: 9 | 20, value: T) =>
  z.record(z.string().regex(maxLevel === 9 ? /^[1-9]$/ : /^(?:[1-9]|1\d|20)$/), value)
    .refine(values => Object.keys(values).length > 0, 'At least one level')

export const damageEntrySchema = z.object({
  damage_type: damageTypeSchema,
  label: textSchema.optional(),
  isSpellcastingModifierAdded: z.boolean().optional(),
  damage_at_character_level: byLevel(20, diceSchema).optional(),
  damage_at_slot_level: byLevel(9, diceSchema).optional(),
}).strict().refine(
  entry => !entry.damage_at_character_level !== !entry.damage_at_slot_level,
  'Either `damage_at_character_level` or `damage_at_slot_level`',
) as unknown as z.ZodType<DamageEntry>

export const healSchema = z.object({
  heal_type: z.enum(['hit_points', 'temporary_hit_points']),
  isSpellcastingModifierAdded: z.boolean().optional(),
  heal_at_character_level: byLevel(20, diceSchema).optional(),
  heal_at_slot_level: byLevel(9, diceSchema).optional(),
}).strict().refine(
  entry => !entry.heal_at_character_level !== !entry.heal_at_slot_level,
  'Either `heal_at_character_level` or `heal_at_slot_level`',
) as unknown as z.ZodType<HealEntry>

export const multiAttackSchema = z.object({
  label: textSchema.optional(),
  count_at_character_level: byLevel(20, positiveIntSchema).optional(),
  count_at_slot_level: byLevel(9, positiveIntSchema).optional(),
}).strict() satisfies z.ZodType<MultiAttack>

const COMPONENTS = ['V', 'S', 'M'] as const

export const spellFieldsSchema = z.object({
  name: textSchema,
  level: spellLevelSchema,
  castingTime: textSchema,
  /** In meters: 0 for self, 1.5 for touch or 5 feet, which `isTouch` tells apart. */
  range: z.number().min(0),
  isTouch: z.boolean(),
  /** Shown instead of the range, when no number tells it. */
  rangeLabel: textSchema.nullable(),
  components: z.array(z.enum(COMPONENTS)).min(1).refine(list => new Set(list).size === list.length, 'A component appears twice'),
  material: textSchema.nullable(),
  materialCost: z.object({
    amount: z.number().min(0).optional(), unit: z.enum(['pa', 'po']).optional(), consumed: z.boolean().optional(),
  }).strict().nullable(),
  ritual: z.boolean(),
  concentration: z.boolean(),
  durationUnit: z.enum(SPELL_DURATION_UNITS),
  durationValue: positiveIntSchema.nullable(),
  /** Only for the `special` unit; the text of the others comes from the unit and the value. */
  durationText: textSchema.nullable(),
  description: textSchema,
  dc: z.object({ ability: abilityEnum, success: textSchema.optional() }).strict().nullable(),
  attackType: z.enum(['melee', 'ranged']).nullable(),
  areaOfEffect: z.object({
    shape: z.enum(['cone', 'sphere', 'cube', 'square', 'cylinder', 'emanation']),
    size: z.number().positive(),
    height: z.number().positive().optional(),
  }).strict().nullable(),
  damages: z.array(damageEntrySchema).min(1).nullable(),
  heal: healSchema.nullable(),
  multiAttack: multiAttackSchema.nullable(),
}).strict()

const spellSchema = spellFieldsSchema.extend({
  key: contentKeySchema,
  /** Name in `magic_schools`. */
  school: textSchema,
  classes: z.array(refSchema),
  subclasses: z.array(z.object({ key: contentKeySchema }).strict()),
  backgrounds: z.array(z.object({ key: contentKeySchema }).strict()),
}).strict().superRefine((spell, ctx) => {
  if (spell.components.includes('M') !== (spell.material !== null)) {
    ctx.addIssue({ code: 'custom', path: ['material'], message: 'Required with the M component, and only with it' })
  }
  if (spell.isTouch && spell.range !== 1.5) {
    ctx.addIssue({ code: 'custom', path: ['range'], message: 'A touch spell has a range of 1.5' })
  }
  const isCounted = (COUNTED_DURATION_UNITS as readonly string[]).includes(spell.durationUnit)
  if (isCounted !== (spell.durationValue !== null)) {
    ctx.addIssue({ code: 'custom', path: ['durationValue'], message: 'Required for a counted duration, and only for it' })
  }
  if ((spell.durationUnit === 'special') !== (spell.durationText !== null)) {
    ctx.addIssue({ code: 'custom', path: ['durationText'], message: 'Required for the `special` unit, and only for it' })
  }
})

export const getSpellDuration = ({ durationUnit, durationValue, durationText: text, concentration }: PackSpell): string =>
  durationText({ durationUnit, durationValue }, concentration, text ?? '')

const itemFields = {
  key: contentKeySchema,
  name: textSchema,
  description: descriptionSchema,
  maxUses: positiveIntSchema.nullable(),
  rechargeType: itemRechargeTypeSchema.nullable(),
  rechargeDice: z.string().regex(/^\d+d\d+(?:[+-]\d+)?$/).nullable(),
  rarity: z.enum(RARITIES).nullable(),
  requiresAttunement: z.boolean(),
  attunementNote: textSchema.nullable(),
  weightG: z.number().int().min(0).nullable(),
  costCp: z.number().int().min(0).nullable(),
  lotSize: positiveIntSchema,
  effects: z.array(effectSchema),
}

const itemSchema = z.discriminatedUnion('itemType', [
  z.object({
    ...itemFields,
    itemType: z.literal('weapon'),
    properties: weaponPropertiesSchema.extend({
      damage_type: damageTypeSchema,
      range: z.object({ normal: z.number(), long: z.number() }).strict().optional(),
    }).strict(),
  }).strict(),
  z.object({ ...itemFields, itemType: z.literal('armor'), properties: armorPropertiesSchema.strict() }).strict(),
  z.object({ ...itemFields, itemType: z.literal('equipment'), properties: equipmentPropertiesSchema.strict() }).strict(),
  z.object({ ...itemFields, itemType: z.literal('tool'), properties: toolPropertiesSchema.strict() }).strict(),
])

const contentSchema = z.object({
  classes: z.array(classSchema),
  subclasses: z.array(subclassSchema),
  species: z.array(speciesSchema),
  lineages: z.array(lineageSchema),
  backgrounds: z.array(backgroundSchema),
  rollTables: z.array(rollTableSchema),
  features: z.array(featureSchema),
  spells: z.array(spellSchema),
  items: z.array(itemSchema),
} satisfies Record<ContentSection, z.ZodTypeAny>).strict()

export type PackContent = z.infer<typeof contentSchema>
export type PackClass = PackContent['classes'][number]
export type PackSubclass = PackContent['subclasses'][number]
export type PackFeature = PackContent['features'][number]
export type PackSpell = PackContent['spells'][number]
export type PackItem = PackContent['items'][number]

const countSchema = z.number().int().min(0)
const countsSchema = z.object(
  Object.fromEntries(CONTENT_SECTIONS.map(section => [section, countSchema])) as Record<ContentSection, typeof countSchema>,
).strict()

type Path = (string | number)[]
type AddIssue = (path: Path, message: string) => void

function checkDuplicates(content: PackContent, addIssue: AddIssue) {
  for (const section of CONTENT_SECTIONS) {
    const keys = content[section].map(element => element.key)
    keys.forEach((key, i) => {
      if (keys.indexOf(key) !== i) addIssue([section, i, 'key'], 'This key appears twice')
    })
  }
  // Names by which other content finds these elements.
  for (const section of ['classes', 'spells'] as const) {
    const names = content[section].map(element => element.name)
    names.forEach((name, i) => {
      if (names.indexOf(name) !== i) addIssue([section, i, 'name'], 'This name appears twice')
    })
  }
  const linkLists: [Path, (string | undefined)[]][] = [
    ...content.classes.map((cls, i): [Path, string[]] => [['classes', i, 'publicSpells'], cls.publicSpells]),
    ...content.subclasses.map((sub, i): [Path, string[]] => [['subclasses', i, 'publicSpells'], sub.publicSpells]),
    ...content.spells.map((spell, i): [Path, string[]] => [['spells', i, 'classes'], spell.classes.map(ref => JSON.stringify(ref))]),
    ...content.backgrounds.map((background, i): [Path, string[]] => [['backgrounds', i, 'publicSpells'], background.publicSpells]),
    ...content.spells.map((spell, i): [Path, string[]] => [['spells', i, 'subclasses'], spell.subclasses.map(ref => ref.key)]),
    ...content.spells.map((spell, i): [Path, string[]] => [['spells', i, 'backgrounds'], spell.backgrounds.map(ref => ref.key)]),
  ]
  for (const [path, links] of linkLists) {
    links.forEach((link, i) => {
      if (links.indexOf(link) !== i) addIssue([...path, i], 'This link appears twice')
    })
  }
}

function checkEffectDuplicates(content: PackContent, addIssue: AddIssue) {
  // A link has no quantity: the database would keep only one of them.
  for (const section of ['features', 'items'] as const) {
    content[section].forEach(({ effects }, i) => {
      const values = effects.map(effect => JSON.stringify(effect))
      values.forEach((value, j) => {
        if (values.indexOf(value) !== j) addIssue([section, i, 'effects', j], 'This effect appears twice')
      })
    })
  }
}

function checkKeys(content: PackContent, addIssue: AddIssue) {
  const keys = Object.fromEntries(
    CONTENT_SECTIONS.map(section => [section, new Set<string>(content[section].map(element => element.key))]),
  ) as Record<ContentSection, Set<string>>
  const check = (section: ContentSection, key: string | undefined, path: Path) => {
    if (key !== undefined && !keys[section].has(key)) addIssue(path, 'No such key in the pack')
  }
  content.subclasses.forEach((sub, i) => check('classes', sub.class.key, ['subclasses', i, 'class', 'key']))
  content.lineages.forEach((lineage, i) => check('species', lineage.species.key, ['lineages', i, 'species', 'key']))
  content.features.forEach(({ owner }, i) => {
    if (owner) check(SECTION_BY_OWNER[owner.type], owner.key, ['features', i, 'owner', 'key'])
  })
  content.features.forEach(({ rollTable, prerequisites, meta }, i) => {
    check('rollTables', rollTable ?? undefined, ['features', i, 'rollTable'])
    check('species', prerequisites?.requiredSpeciesKey, ['features', i, 'prerequisites', 'requiredSpeciesKey'])
    check('backgrounds', prerequisites?.requiredBackgroundKey, ['features', i, 'prerequisites', 'requiredBackgroundKey'])
    check('features', prerequisites?.requiredFeatureKey, ['features', i, 'prerequisites', 'requiredFeatureKey'])
    check('features', meta?.grantedSpells?.abilityFrom, ['features', i, 'meta', 'grantedSpells', 'abilityFrom'])
    meta?.pointStore?.items?.forEach((key, j) => check('items', key, ['features', i, 'meta', 'pointStore', 'items', j]))
  })
  content.spells.forEach((spell, i) => {
    spell.classes.forEach((ref, j) => check('classes', ref.key, ['spells', i, 'classes', j, 'key']))
    spell.subclasses.forEach((ref, j) => check('subclasses', ref.key, ['spells', i, 'subclasses', j, 'key']))
    spell.backgrounds.forEach((ref, j) => check('backgrounds', ref.key, ['spells', i, 'backgrounds', j, 'key']))
  })
}

/** Spellcasting of a subclass against its class, which may be public: the server then calls this with its row. */
export function getSubclassRulesError(
  sub: Pick<PackSubclass, 'spellRules' | 'spellcastingAbility'>,
  cls: { spellcastingType: string, subclassLevel: number },
): string | null {
  if (!!sub.spellRules?.casting !== (sub.spellcastingAbility !== null)) {
    return 'A casting subclass needs an ability, and only a casting one'
  }
  if (sub.spellRules?.casting && cls.spellcastingType !== 'none') return 'Its class already casts spells: the rules would be ignored'
  if (sub.spellRules && hasGainBeforeSubclass(sub.spellRules, cls.subclassLevel)) return 'A gain comes before the level of the subclass'
  return null
}

function checkClasses(content: PackContent, addIssue: AddIssue) {
  content.classes.forEach((cls, i) => {
    const isCaster = cls.spellcastingType !== 'none'
    if (isCaster !== (cls.spellRules !== null)) addIssue(['classes', i, 'spellRules'], 'Required for a class that casts spells, and only for it')
    if (isCaster !== (cls.spellcastingAbility !== null)) {
      addIssue(['classes', i, 'spellcastingAbility'], 'Required for a class that casts spells, and only for it')
    }

    const owned = content.features.filter(({ owner }) => owner?.type === 'class' && owner.key === cls.key)
    if (owned.filter(feature => feature.featureType === 'proficiency_grant').length !== 1) {
      addIssue(['classes', i], 'A class needs exactly one `proficiency_grant` feature')
    }
    // The pool of points is a class resource, which a long rest refills.
    const pools = owned.filter(feature => feature.meta?.resource === SPELL_POINTS)
    const isPointCaster = cls.spellcastingType === 'points'
    const isPoolValid = pools.every(pool => pool.maxUsesFormula && pool.rechargeType === 'long_rest' && pool.levelRequired === 1
      && pool.featureType === 'class_feature' && !pool.tag && pool.meta?.pool)
    if (pools.length !== (isPointCaster ? 1 : 0) || !isPoolValid) {
      addIssue(['classes', i], 'A class that casts with points needs exactly one pool of points, from level 1, and only such a class')
    }
    if (isPointCaster !== !!cls.spellRules?.points) {
      addIssue(['classes', i, 'spellRules'], '`points` is required for a class that casts with points, and only for it')
    }
    // Its points have no rule with the slots of another class.
    if (isPointCaster && cls.allowsMulticlass) addIssue(['classes', i, 'allowsMulticlass'], 'Not available for a class that casts with points')

    const subclassChoices = owned.filter(feature => feature.choices.some(choice => choice.kind === 'subclass'))
    const hasSubclasses = content.subclasses.some(sub => sub.class.key === cls.key)
    if (subclassChoices.length !== (hasSubclasses ? 1 : 0)) {
      addIssue(['classes', i], 'A class with subclasses needs exactly one feature that gives the choice, and only such a class')
    } else if (subclassChoices.some(feature => feature.levelRequired !== cls.subclassLevel)) {
      addIssue(['classes', i, 'subclassLevel'], 'Not the level of the feature that gives the choice of a subclass')
    }
  })
  content.subclasses.forEach((sub, i) => {
    const cls = content.classes.find(({ key }) => key === sub.class.key)
    const error = cls && getSubclassRulesError(sub, cls)
    if (error) addIssue(['subclasses', i, 'spellRules'], error)
  })
}

/** Class of a feature given by a class or by one of its subclasses; `undefined` for a public class. */
function getOwnerClassKey(content: PackContent, owner: PackFeature['owner']): string | undefined {
  if (owner?.type === 'class') return owner.key
  return owner?.type === 'subclass' ? content.subclasses.find(sub => sub.key === owner.key)?.class.key : undefined
}

function checkOptionGroups(content: PackContent, addIssue: AddIssue) {
  // `undefined`: not an option, or nothing that can offer one.
  const getOptionOwner = ({ tag, owner }: Pick<PackFeature, 'tag' | 'owner'>): string | undefined => {
    if (tag === 'origin_option') return owner?.type === 'background' ? owner.key : undefined
    return tag === 'class_option' ? getOwnerClassKey(content, owner) : undefined
  }
  const options = content.features.filter(feature => getOptionOwner(feature) !== undefined)
  const offered = new Set<PackFeature>()

  content.features.forEach((feature, i) => feature.choices.forEach(({ optionSource }, j) => {
    if (optionSource.type !== 'feature_group' || optionSource.key === undefined) return
    const group = options.filter(({ tag, optionKey }) => tag === optionSource.group && optionKey === optionSource.key)
    const path: Path = ['features', i, 'choices', j, 'optionSource', 'key']
    if (feature.featureType === 'feat') {
      // Only the key tells which class it is.
      if (new Set(group.map(getOptionOwner)).size !== 1) addIssue(path, 'This group must hold options of exactly one class')
      return
    }
    const owner = getOptionOwner({ tag: optionSource.group, owner: feature.owner })
    const found = group.filter(option => getOptionOwner(option) === owner)
    if (owner === undefined || !found.length) addIssue(path, 'No option of this owner is in this group')
    found.forEach(option => offered.add(option))
  }))
  content.features.forEach((feature, i) => {
    if (feature.optionKey !== null && !offered.has(feature)) {
      addIssue(['features', i, 'optionKey'], 'No choice of its owner offers this group')
    }
  })
}

function checkOrigins(content: PackContent, addIssue: AddIssue) {
  const findFeature = (key: string) => content.features.find(feature => feature.key === key)
  content.features.forEach((feature, i) => {
    const { meta, choices } = feature
    const abilityFrom = meta?.grantedSpells?.abilityFrom
    if (abilityFrom !== undefined && !findFeature(abilityFrom)?.choices.some(choice => choice.kind === 'spellcasting_ability')) {
      addIssue(['features', i, 'meta', 'grantedSpells', 'abilityFrom'], 'This feature has no `spellcasting_ability` choice')
    }
    choices.forEach(({ kind, optionSource }, j) => {
      const path: Path = ['features', i, 'choices', j, 'optionSource']
      if (optionSource.type === 'listed_spells') {
        for (const key of Object.keys(optionSource.schoolsByOption)) {
          if (findFeature(key)?.tag !== 'origin_option') addIssue([...path, 'schoolsByOption', key], 'Not an `origin_option` of the pack')
        }
        if (!meta?.grantedSpells) addIssue(['features', i, 'meta', 'grantedSpells'], 'Required to cast the chosen spell')
      }
      if (kind === 'spellcasting_ability' && optionSource.type === 'enum'
        && !optionSource.values.every(value => (ABILITY_KEYS as readonly string[]).includes(value))) {
        addIssue([...path, 'values'], 'Not an ability')
      }
    })
    // Its points pay for nothing but the options of a class.
    if (meta?.resource === 'option_points' && (feature.featureType !== 'feat' || !meta.pool || !feature.maxUsesFormula
      || feature.rechargeType !== 'long_rest' || !choices.some(choice => choice.kind === 'class_options'))) {
      addIssue(['features', i, 'meta', 'resource'], 'Only for a feat that offers class options, as a pool that a long rest refills')
    }
  })
}

const isStoreItemBonus = ({ type }: Effect): boolean => type === 'store_item_bonus'

function checkPointStores(content: PackContent, addIssue: AddIssue) {
  const creators = new Set<string>()
  content.features.forEach(({ meta }, i) => meta?.pointStore?.items?.forEach((key, j) => {
    const path: Path = ['features', i, 'meta', 'pointStore', 'items', j]
    if (creators.has(key)) addIssue(path, 'Another store, or this one, already creates this item')
    creators.add(key)
    const item = content.items.find(candidate => candidate.key === key)
    if (!item) return
    // Its points are counted on the feature, and an object no longer in use must give nothing.
    if (item.itemType !== 'equipment' || item.maxUses !== null || item.requiresAttunement || !item.effects.every(isStoreItemBonus)) {
      addIssue(path, 'This item must be equipment, without charges, attunement or effects other than `store_item_bonus`')
    }
  }))
  content.items.forEach(({ key, effects }, i) => {
    if (!creators.has(key) && effects.some(isStoreItemBonus)) addIssue(['items', i, 'effects'], 'No store creates this item')
  })
  content.features.forEach(({ effects, meta }, i) => {
    if ([...effects, ...meta?.whileActive ?? []].some(isStoreItemBonus)) addIssue(['features', i], '`store_item_bonus` is only for items')
  })
}

export const contentPackSchema = z.object({
  formatVersion: z.literal(PACK_FORMAT_VERSION),
  pack: z.object({ key: contentKeySchema, name: textSchema }).strict(),
  /** Number of elements expected in each section: a missing file or a truncated list is refused. */
  counts: countsSchema,
  content: contentSchema,
}).strict().superRefine(({ counts, content }, ctx) => {
  const addIssue: AddIssue = (path, message) => ctx.addIssue({ code: 'custom', path: ['content', ...path], message })
  for (const section of CONTENT_SECTIONS) {
    if (counts[section] !== content[section].length) {
      ctx.addIssue({ code: 'custom', path: ['counts', section], message: 'Not the number of elements found in the files' })
    }
  }
  if (CONTENT_SECTIONS.every(section => content[section].length === 0)) {
    ctx.addIssue({ code: 'custom', path: ['content'], message: 'The pack is empty' })
  }
  checkDuplicates(content, addIssue)
  checkEffectDuplicates(content, addIssue)
  checkKeys(content, addIssue)
  checkClasses(content, addIssue)
  checkOptionGroups(content, addIssue)
  checkOrigins(content, addIssue)
  checkPointStores(content, addIssue)
})

export type ContentPackInput = z.infer<typeof contentPackSchema>

export interface PackIssue { path: Path, message: string }

const MAX_ISSUES = 50

// Zod's own messages quote what was received, which must not reach a response or a log.
function getIssueMessage(issue: z.ZodIssue): string {
  switch (issue.code) {
    case 'custom': return issue.message
    case 'invalid_type': return issue.received === 'undefined' ? 'Missing field' : `Expected ${issue.expected}`
    case 'unrecognized_keys': return `Unknown field: ${issue.keys.join(', ')}`
    case 'invalid_enum_value': return `Expected one of: ${issue.options.join(', ')}`
    case 'invalid_union_discriminator': return `Expected one of: ${issue.options.map(String).join(', ')}`
    case 'invalid_literal': return `Expected ${String(issue.expected)}`
    case 'too_small': return `Too small or too short (minimum ${issue.minimum})`
    case 'too_big': return `Too big or too long (maximum ${issue.maximum})`
    case 'invalid_string': return 'Not in the expected form'
    default: return 'Invalid value'
  }
}

export function parseContentPack(payload: unknown): { pack: ContentPackInput } | { issues: PackIssue[] } {
  const parsed = contentPackSchema.safeParse(payload)
  if (parsed.success) return { pack: parsed.data }
  return { issues: parsed.error.issues.slice(0, MAX_ISSUES).map(issue => ({ path: issue.path, message: getIssueMessage(issue) })) }
}
