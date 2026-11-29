import { z } from 'zod'
import type { FeatureMeta, FeaturePrerequisite, FeatureType } from '~~/server/db/schema/features'
import type { DamageEntry, HealEntry, MultiAttack } from '~~/server/db/schema/spells'
import { abilityEnum, type AbilityKey } from '~~/shared/rules/abilities'
import { choiceKindEnum, type ChoiceKind, type OptionSource } from '~~/shared/rules/choices'
import { CLASS_DB_NAMES, type ClassSlug } from '~~/shared/rules/classSlugs'
import { CREATURE_SIZE_LABELS, type CreatureSizeCode } from '~~/shared/rules/creatureSize'
import { COUNTED_DURATION_UNITS, durationText, SPELL_DURATION_UNITS } from '~~/shared/rules/durations'
import { featCategoryEnum } from '~~/shared/rules/featCategories'
import { featureTagEnum, type FeatureTag } from '~~/shared/rules/featureTags'
import { RARITIES } from '~~/shared/rules/itemRarity'
import { skillEnum } from '~~/shared/rules/skills'
import { SPELL_POINTS } from '~~/shared/rules/spellPoints'
import { hasGainBeforeSubclass, spellRulesSchema, subclassSpellRulesSchema } from '~~/shared/rules/spellRules'
import { SPELLCASTING_TYPES } from '~~/shared/rules/spellcasting'
import {
  armorPropertiesSchema, equipmentPropertiesSchema, itemRechargeTypeSchema, toolPropertiesSchema, weaponPropertiesSchema,
} from '~~/shared/utils/item'
import {
  classLevelSchema, damageTypeSchema, effectSchema, formulaSchema, positiveIntSchema, rechargeSchema, resourceKeySchema,
  textSchema,
} from './effects'

// To increase when a file written for the previous format can no longer be read as is.
export const PACK_FORMAT_VERSION = 2

export const CONTENT_SECTIONS = ['classes', 'subclasses', 'species', 'lineages', 'backgrounds', 'features', 'spells', 'items'] as const
export type ContentSection = (typeof CONTENT_SECTIONS)[number]

/** Identifies a row across loads: its name may change, its key may not. */
export const contentKeySchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80)

/** An element of the same pack, by its key, or a public one, by its name. Never one of another pack. */
const refSchema = z.object({ key: contentKeySchema.optional(), publicName: textSchema.optional() }).strict()
  .refine(ref => (ref.key === undefined) !== (ref.publicName === undefined), 'Either `key` or `publicName`')

export type ContentRef = z.infer<typeof refSchema>

const descriptionSchema = textSchema.nullable()
const abilityPrerequisitesSchema = z.record(abilityEnum, positiveIntSchema) as z.ZodType<Partial<Record<AbilityKey, number>>>

const classSchema = z.object({
  key: contentKeySchema,
  name: textSchema,
  hitDice: z.enum(['1d6', '1d8', '1d10', '1d12']),
  subclassLevel: classLevelSchema,
  spellcastingType: z.enum(SPELLCASTING_TYPES),
  spellcastingAbility: abilityEnum.nullable(),
  spellRules: spellRulesSchema.nullable(),
  allowsMulticlass: z.boolean(),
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
  size: z.enum(Object.keys(CREATURE_SIZE_LABELS) as [CreatureSizeCode, ...CreatureSizeCode[]]),
  speed: z.number().int().min(0),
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
}).strict()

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
  ability_scores: [],
  skill: ['skills'],
  language: ['languages'],
  tool: ['tools'],
  cantrip: ['spells'],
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
}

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
  } else if (optionSource.type === 'feature_group' && (optionSource.key !== undefined) !== (kind === 'class_options')) {
    ctx.addIssue({ code: 'custom', path: ['optionSource', 'key'], message: 'Required for `class_options`, and only for it' })
  }
})

const spendSchema = z.object({ label: textSchema, amount: positiveIntSchema, minClassLevel: classLevelSchema.optional() }).strict()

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
  spends: z.array(spendSchema).optional(),
  regains: z.array(spendSchema.extend({ whenEmpty: z.boolean().optional() }).strict()).optional(),
  cost: z.object({
    resource: resourceKeySchema,
    amount: z.union([positiveIntSchema, z.literal('spell_level')]),
    upgrades: z.array(spendSchema).min(1).optional(),
  }).strict().optional(),
  freeCast: z.object({ spellLevel: z.number().int().min(1).max(9) }).strict().optional(),
  reducedCasting: z.object({
    reduction: formulaSchema, minCost: z.number().int().min(0), ignoresOneFromClassLevel: classLevelSchema.optional(),
  }).strict().optional(),
  pointStore: z.object({ resource: resourceKeySchema }).strict().optional(),
  hitDiceExchange: z.object({ resource: resourceKeySchema }).strict().optional(),
} satisfies Record<keyof FeatureMeta, z.ZodTypeAny>).strict() satisfies z.ZodType<FeatureMeta>

export const featurePrerequisiteSchema = z.object({
  requiredPactBoon: z.enum(['chain', 'blade', 'tome']).optional(),
  requiredSpellName: textSchema.optional(),
  requiredInvocationName: textSchema.optional(),
  minAbilityScore: z.object({ abilities: z.array(abilityEnum).min(1), score: positiveIntSchema }).strict().optional(),
  requiredArmorProficiency: z.enum(['light', 'medium', 'heavy']).optional(),
  requiresSpellcasting: z.boolean().optional(),
} satisfies Record<keyof FeaturePrerequisite, z.ZodTypeAny>).strict() satisfies z.ZodType<FeaturePrerequisite>

const OWNER_TYPES = ['class', 'subclass', 'species', 'lineage', 'background'] as const
export type OwnerType = (typeof OWNER_TYPES)[number]

export const SECTION_BY_OWNER = {
  class: 'classes', subclass: 'subclasses', species: 'species', lineage: 'lineages', background: 'backgrounds',
} as const satisfies Record<OwnerType, ContentSection>

// Where the app looks for each type; `null`: no owner. No code reads `background_feature`.
// A `choice_carrier` without an owner would be a rule for every character.
export const OWNERS_BY_FEATURE_TYPE = {
  species_trait: ['species'],
  class_feature: ['class', null],
  subclass_feature: ['subclass'],
  lineage_feature: ['lineage'],
  eldritch_invocation: [null],
  feat: [null],
  boon: [null],
  proficiency_grant: ['class', 'background'],
  multiclass_proficiency_grant: ['class'],
  choice_carrier: ['class', 'subclass'],
  fighting_style: ['class', null],
} as const satisfies Partial<Record<FeatureType, readonly (OwnerType | null)[]>>

type SupportedFeatureType = keyof typeof OWNERS_BY_FEATURE_TYPE

const FEATURE_TYPES = Object.keys(OWNERS_BY_FEATURE_TYPE) as [SupportedFeatureType, ...SupportedFeatureType[]]

const CLASS_OPTION_TYPES: readonly FeatureType[] = ['class_feature', 'subclass_feature']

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
  /** Group of a `class_option`, as its choice names it. Its owner is the class, or the subclass it requires. */
  optionKey: contentKeySchema.nullable(),
  actionType: z.enum(['action', 'bonus_action', 'reaction', 'free']).nullable(),
  maxUsesFormula: formulaSchema.nullable(),
  rechargeType: rechargeSchema.nullable(),
  meta: featureMetaSchema.nullable(),
  prerequisites: featurePrerequisiteSchema.nullable(),
  effects: z.array(effectSchema),
  choices: z.array(choiceSchema),
}).strict().superRefine((feature, ctx) => {
  const { featureType, owner, levelRequired, tag, optionKey, meta, choices } = feature
  const isClassOption = tag === 'class_option'
  const owners: readonly (OwnerType | null)[] = OWNERS_BY_FEATURE_TYPE[featureType]
  if (!owners.includes(owner?.type ?? null)) {
    ctx.addIssue({ code: 'custom', path: ['owner'], message: 'Not the owner this type of feature needs' })
  }
  const expectedTag = TAG_BY_FEATURE_TYPE[featureType]
  const isTagAllowed = isClassOption ? CLASS_OPTION_TYPES.includes(featureType) : featureType === 'class_feature'
  if (expectedTag ? tag !== expectedTag : tag !== null && !isTagAllowed) {
    ctx.addIssue({ code: 'custom', path: ['tag'], message: 'Not the tag of this type of feature' })
  }
  if (featureType === 'class_feature' && !owner && !tag) {
    ctx.addIssue({ code: 'custom', path: ['owner'], message: 'Only an option of a group may have no owner' })
  }
  if (isClassOption !== (optionKey !== null)) {
    ctx.addIssue({ code: 'custom', path: ['optionKey'], message: 'Required for a `class_option`, and only for it' })
  }
  if (isClassOption && !owner) {
    ctx.addIssue({ code: 'custom', path: ['owner'], message: 'A `class_option` belongs to a class or to a subclass' })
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
  // The server compares this level with the class level: without one, the feature is never given.
  const isGivenByLevel = !tag && (owner?.type === 'class' || owner?.type === 'subclass')
  if (isGivenByLevel && levelRequired === null) {
    ctx.addIssue({ code: 'custom', path: ['levelRequired'], message: 'Required for this type of feature' })
  }
  choices.forEach(({ kind }, i) => {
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
    ...content.spells.map((spell, i): [Path, string[]] => [['spells', i, 'subclasses'], spell.subclasses.map(ref => ref.key)]),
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
  content.spells.forEach((spell, i) => {
    spell.classes.forEach((ref, j) => check('classes', ref.key, ['spells', i, 'classes', j, 'key']))
    spell.subclasses.forEach((ref, j) => check('subclasses', ref.key, ['spells', i, 'subclasses', j, 'key']))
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

function checkClassOptions(content: PackContent, addIssue: AddIssue) {
  const groups = new Set<string>()
  content.features.forEach((feature, i) => feature.choices.forEach(({ optionSource }, j) => {
    if (optionSource.type !== 'feature_group' || optionSource.key === undefined) return
    const classKey = getOwnerClassKey(content, feature.owner)
    const group = `${classKey}/${optionSource.key}`
    groups.add(group)
    const hasOption = content.features.some(option => option.tag === 'class_option'
      && `${getOwnerClassKey(content, option.owner)}/${option.optionKey}` === group)
    if (classKey === undefined || !hasOption) {
      addIssue(['features', i, 'choices', j, 'optionSource', 'key'], 'No option of this class is in this group')
    }
  }))
  content.features.forEach((feature, i) => {
    if (feature.tag === 'class_option' && !groups.has(`${getOwnerClassKey(content, feature.owner)}/${feature.optionKey}`)) {
      addIssue(['features', i, 'optionKey'], 'No choice of this class offers this group')
    }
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
  checkClassOptions(content, addIssue)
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
