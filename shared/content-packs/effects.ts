import { z } from 'zod'
import type { ConditionKey, Effect, EffectType, ExtractEffect } from '~~/server/db/schema/effects'
import { abilityEnum } from '~~/shared/rules/abilities'
import { RESOURCE_KEYS } from '~~/shared/rules/classResources'
import { DAMAGE_TYPES } from '~~/shared/rules/damageTypes'
import { WEAPON_BONUS_SCOPES } from '~~/shared/rules/effectBonuses'
import { skillEnum } from '~~/shared/rules/skills'
import { SPELL_SLOT_USES } from '~~/shared/rules/spellGrants'
import type { Formula, FormulaVar } from '~~/shared/utils/formula'

export const textSchema = z.string().trim().min(1)
export const classLevelSchema = z.number().int().min(1).max(20)
export const positiveIntSchema = z.number().int().min(1)
export const damageTypeSchema = z.enum(DAMAGE_TYPES)
export const rechargeSchema = z.enum(['short_rest', 'long_rest', 'dawn'])
export const resourceKeySchema = z.enum(RESOURCE_KEYS)
const abilityOrAllSchema = z.union([abilityEnum, z.literal('all')])

const FORMULA_VARS = [
  'level', 'class_level', 'prof_bonus', 'str_mod', 'dex_mod', 'con_mod', 'int_mod', 'wis_mod', 'cha_mod',
  'duplicate_skills', 'duplicate_tools',
] as const satisfies readonly FormulaVar[]

export const formulaSchema: z.ZodType<Formula> = z.lazy(() => z.discriminatedUnion('op', [
  z.object({ op: z.literal('fixed'), value: z.number() }).strict(),
  z.object({ op: z.literal('var'), name: z.enum(FORMULA_VARS) }).strict(),
  z.object({ op: z.enum(['add', 'sub', 'mul', 'div']), left: formulaSchema, right: formulaSchema }).strict(),
  z.object({ op: z.enum(['max', 'min']), left: formulaSchema, right: formulaSchema }).strict(),
  z.object({ op: z.enum(['floor', 'ceil']), value: formulaSchema }).strict(),
  // One value per class level; the last one is kept beyond the table.
  z.object({ op: z.literal('lookup'), table: z.array(z.number()).min(1).max(20) }).strict(),
]))

const CONDITIONS = [
  'blinded', 'charmed', 'deafened', 'exhaustion', 'frightened', 'grappled', 'incapacitated', 'invisible', 'paralyzed',
  'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious',
] as const satisfies readonly ConditionKey[]
const conditionSchema = z.enum(CONDITIONS)

const amountSchema = z.object({ amount: z.number().int() }).strict()
const abilityAmountSchema = z.object({ ability: abilityEnum, amount: z.number().int() }).strict()
const damageTypeValueSchema = z.object({ damageType: damageTypeSchema }).strict()
const emptySchema = z.object({}).strict() as z.ZodType<Record<string, never>>
const speedSchema = z.number().min(0)
const choiceFrom = <T extends z.ZodTypeAny>(item: T) => z.union([z.array(item).min(1), z.literal('all')])
const weaponAmountSchema = z.object({ amount: z.number().int(), weapons: z.enum(WEAPON_BONUS_SCOPES) }).strict()

// Nothing in the app reads these effects, or not in a structured way: the rule would be loaded without doing anything.
export const UNSUPPORTED_EFFECT_TYPES = ['action', 'choice', 'other'] as const satisfies readonly EffectType[]

type SupportedEffectType = Exclude<EffectType, (typeof UNSUPPORTED_EFFECT_TYPES)[number]>

const EFFECT_VALUES = {
  ability_increase: abilityAmountSchema.extend({ max: positiveIntSchema.optional() }).strict(),
  ability_increase_choice: z.object({
    count: positiveIntSchema, amount: positiveIntSchema, abilities: z.array(abilityEnum).min(1).optional(),
  }).strict(),
  ability_max_increase: abilityAmountSchema,
  ability_score_set: z.object({ ability: abilityEnum, score: positiveIntSchema }).strict(),
  asi_or_feat: emptySchema,
  advantage: z.object({
    rollType: z.enum(['check', 'saving_throw', 'attack', 'initiative']),
    ability: abilityOrAllSchema,
    condition: z.string(),
    unless: z.array(conditionSchema).optional(),
    scope: z.literal('strength_melee').optional(),
  }).strict(),
  damage_resistance: damageTypeValueSchema,
  darkvision: z.object({ range: z.number().min(0) }).strict(),
  equipment_penalty: z.object({
    penalty: textSchema, armor_type: textSchema, modifier: z.string(), override: z.boolean(),
  }).strict(),
  damage_immunity: damageTypeValueSchema,
  condition_immunity: z.object({ condition: conditionSchema }).strict(),
  immunity: z.literal('sleep_magic'),
  language_proficiency: textSchema,
  language_proficiency_choice: z.object({ count: positiveIntSchema }).strict(),
  proficiency: textSchema,
  reroll: z.object({ rollType: z.literal('d20'), trigger: positiveIntSchema }).strict(),
  half_proficiency: z.object({
    abilities: z.union([z.array(abilityEnum).min(1), z.literal('all')]), rounding: z.enum(['down', 'up']),
  }).strict(),
  proficient_check_minimum: z.object({ minimum: positiveIntSchema }).strict(),
  critical_range: z.object({ from: z.number().int().min(2).max(20) }).strict(),
  critical_extra_dice: z.object({ dice: formulaSchema }).strict(),
  halve_damage_reaction: emptySchema,
  saving_throw_proficiency: z.object({ ability: abilityEnum }).strict(),
  saving_throw_proficiency_choice: z.object({ count: positiveIntSchema, from: choiceFrom(abilityEnum).optional() }).strict(),
  skill_bonus: z.object({
    skill: textSchema, bonusType: textSchema, multiplier: z.number(), condition: z.string(),
  }).strict(),
  skill_proficiency: z.object({ skill: skillEnum }).strict(),
  skill_expertise: z.object({ skill: skillEnum }).strict(),
  spell_grant: z.object({
    level: z.number().int().min(0).max(9),
    spellcastingAbility: abilityEnum,
    spellName: textSchema,
    // `null`: at will. `0`: the feature casts nothing itself, so slots must be able to.
    countPerLongRest: z.number().int().min(0).nullable(),
    unlockLevel: classLevelSchema.optional(),
    slotUse: z.enum(SPELL_SLOT_USES),
  }).strict()
    .refine(grant => grant.countPerLongRest !== 0 || grant.slotUse === 'optional', 'Without casts of its own, slots must be allowed')
    .refine(grant => grant.countPerLongRest !== null || grant.slotUse !== 'required', 'A spell cast at will spends no slot'),
  always_prepared_spell: z.object({
    spellName: textSchema, unlockLevel: classLevelSchema, terrain: textSchema.optional(),
  }).strict(),
  tool_proficiency: textSchema,
  vulnerability: damageTypeValueSchema,
  walking_speed: speedSchema,
  flying_speed: speedSchema,
  weapon_proficiency: textSchema,
  eldritch_blast_modifier: z.object({ kind: z.enum(['agonizing', 'repelling', 'range_extended']) }).strict(),
  pact_weapon_modifier: z.object({ kind: z.enum(['extra_attack', 'lifedrinker']) }).strict(),
  fighting_style_modifier: z.object({
    kind: z.enum(['archery', 'two_weapon', 'defense', 'dueling', 'great_weapon', 'protection']),
  }).strict(),
  sight_modifier: z.object({
    kind: z.enum(['magical_darkness_120', 'invisible_in_dim_light', 'true_sight_disguise', 'read_all_writing']),
  }).strict(),
  spell_save_dc_bonus: amountSchema,
  spell_attack_bonus: amountSchema,
  spell_damage_bonus: amountSchema,
  initiative_bonus: amountSchema,
  hp_per_level: amountSchema,
  passive_skill_bonus: z.object({ skill: z.enum(['perception', 'investigation']), amount: z.number().int() }).strict(),
  armor_class_bonus: amountSchema,
  armor_class_minimum: z.object({ minimum: positiveIntSchema }).strict(),
  saving_throw_bonus: z.object({ ability: abilityOrAllSchema, amount: z.number().int() }).strict(),
  weapon_attack_bonus: weaponAmountSchema,
  weapon_damage_bonus: weaponAmountSchema,
  unarmored_defense: z.object({ base: positiveIntSchema, abilities: z.array(abilityEnum), shield: z.boolean() }).strict(),
  speed_bonus: z.object({
    amount: formulaSchema, while: z.enum(['no_heavy_armor', 'no_armor_no_shield']).optional(),
  }).strict(),
  swimming_speed: speedSchema,
  climbing_speed: speedSchema,
  burrowing_speed: speedSchema,
  extra_attack: z.object({ attacks: formulaSchema }).strict(),
  weapon_damage_dice: z.object({
    name: textSchema,
    dice: formulaSchema,
    sides: positiveIntSchema,
    damageType: damageTypeSchema.optional(),
    weapons: z.enum(['melee', 'finesse_or_ranged', 'all']),
    limit: z.enum(['once_per_turn', 'each_hit']),
    condition: textSchema.optional(),
    needsAdvantage: z.boolean().optional(),
  }).strict(),
  melee_strength_damage_bonus: z.object({ amount: formulaSchema }).strict(),
  resource_die: z.object({ sides: formulaSchema }).strict(),
  martial_arts: z.object({ die: formulaSchema }).strict(),
  resource_regain: z.object({
    resource: resourceKeySchema, amount: z.union([positiveIntSchema, z.literal('all')]), on: rechargeSchema,
  }).strict(),
  slot_damage_dice: z.object({
    name: textSchema,
    sides: positiveIntSchema,
    damageType: damageTypeSchema,
    baseDice: positiveIntSchema,
    maxDice: positiveIntSchema,
    bonus: z.object({ when: textSchema, dice: positiveIntSchema, maxDice: positiveIntSchema }).strict().optional(),
  }).strict(),
  beast_shape: z.object({
    tiers: z.array(z.object({
      fromClassLevel: classLevelSchema, maxChallenge: z.number().min(0), flying: z.boolean(), swimming: z.boolean(),
    }).strict()).min(1),
    hoursDivisor: positiveIntSchema,
  }).strict(),
  beast_shape_challenge: z.object({ maxChallenge: formulaSchema }).strict(),
  store_item_bonus: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('healing') }).strict(),
    z.object({ kind: z.literal('damage'), sides: positiveIntSchema, damageType: damageTypeSchema }).strict(),
    z.object({ kind: z.literal('summon_armor_class') }).strict(),
    z.object({ kind: z.literal('no_material'), spellName: textSchema }).strict(),
  ]),
} satisfies { [T in SupportedEffectType]: z.ZodType<ExtractEffect<T>['value']> }

type EffectOption = z.ZodObject<{ type: z.ZodLiteral<string>, value: z.ZodTypeAny }, 'strict'>

const effectOptions = Object.entries(EFFECT_VALUES)
  .map(([type, value]) => z.object({ type: z.literal(type), value }).strict()) as [EffectOption, ...EffectOption[]]

/** Strict counterpart of the `Effect` type: the keys and their values are checked against it when compiling. */
export const effectSchema = z.discriminatedUnion('type', effectOptions) as unknown as z.ZodType<Effect>
