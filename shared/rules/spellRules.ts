import { z } from 'zod'

export const SPELL_LEARNING_MODES = ['known', 'prepared', 'spellbook'] as const

export type SpellLearning = (typeof SPELL_LEARNING_MODES)[number]

// `known`: without preparing the spell; `prepared`: only when it is prepared; `any`: without preparing it, from any class
// list, up to the highest level the class can cast.
export const RITUAL_CASTING_MODES = ['none', 'known', 'prepared', 'any'] as const

const MAX_LEVEL = 20

// Index = class level − 1. Nothing ever makes a character unlearn a spell, so a decreasing table is a typo.
const levelTableSchema = z.array(z.number().int().min(0))
  .length(MAX_LEVEL)
  .refine(table => table.every((value, i) => i === 0 || value >= table[i - 1]!), 'The table must never decrease')

const spellGainsSchema = z.array(z.object({
  level: z.number().int().min(1).max(MAX_LEVEL),
  count: z.number().int().min(1),
}).strict()).refine(gains => new Set(gains.map(gain => gain.level)).size === gains.length, 'A level appears twice')

export type SpellGain = z.infer<typeof spellGainsSchema>[number]

// The pool itself is a class resource (`SPELL_POINTS`).
const pointCastingSchema = z.object({
  // Cost of a spell: the level it is cast at, plus this.
  costBase: z.number().int().min(0).max(9),
  // Highest level that points can pay for.
  maxSpellLevel: levelTableSchema.refine(table => table.every(level => level <= 9), 'Not a spell level'),
}).strict()

export type PointCasting = z.infer<typeof pointCastingSchema>

const commonRules = {
  cantripsKnown: levelTableSchema,
  ritualCasting: z.enum(RITUAL_CASTING_MODES),
  // Required by the `points` type, and only by it (`resolveClassSpellcasting`).
  points: pointCastingSchema.optional(),
}

// Prepared spells per day: spellcasting modifier + class level / divisor, rounded down.
const preparedLevelDivisor = z.number().int().min(1).max(MAX_LEVEL)

/** `classes.spell_rules`: how a class learns, prepares and casts as rituals. Slots follow `spellcasting_type`. */
export const spellRulesSchema = z.discriminatedUnion('learning', [
  z.object({
    learning: z.literal('known'),
    ...commonRules,
    spellsKnown: levelTableSchema,
    // Spells already counted in `spellsKnown` that may come from any class list.
    anyListSpells: spellGainsSchema,
  }).strict(),
  z.object({
    learning: z.literal('prepared'),
    ...commonRules,
    // One or the other: a formula, or the number of prepared spells at each level.
    preparedLevelDivisor: preparedLevelDivisor.optional(),
    preparedSpells: levelTableSchema.optional(),
  }).strict(),
  z.object({
    learning: z.literal('spellbook'),
    ...commonRules,
    // Spells written in the spellbook.
    spellsKnown: levelTableSchema,
    preparedLevelDivisor,
  }).strict(),
]).superRefine((rules, ctx) => {
  if (rules.learning === 'prepared' && (rules.preparedLevelDivisor === undefined) === (rules.preparedSpells === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['preparedSpells'], message: 'Either `preparedLevelDivisor` or `preparedSpells`' })
  }
})

export type SpellRules = z.infer<typeof spellRulesSchema>

/** `subclasses.spell_rules`: what a subclass adds to its class. */
export const subclassSpellRulesSchema = z.object({
  // Spellcasting of a subclass whose class does not cast by itself. Its tables follow the class level; its ability is
  // `subclasses.spellcasting_ability`.
  casting: z.object({
    type: z.literal('third'),
    // Class name: the one of the subclass's pack, otherwise the public one.
    listClassName: z.string().min(1),
    // Schools (names in the database) of the spells, except as many as `anySchoolSpells` gives.
    schools: z.array(z.string().min(1)).min(1),
    anySchoolSpells: spellGainsSchema,
    rules: spellRulesSchema.refine(rules => !rules.points, 'A subclass casts with slots'),
  }).strict().nullable(),
  // Spells of any class list, on top of the spells known.
  extraSpells: spellGainsSchema,
}).strict()

export type SubclassSpellRules = z.infer<typeof subclassSpellRulesSchema>

/**
 * Creation counts every gain up to the level, a level-up only the gains of its level: one that comes before the
 * subclass would be lost by leveling up. The schema cannot refuse it, the level belongs to the class.
 */
export function hasGainBeforeSubclass({ casting, extraSpells }: SubclassSpellRules, subclassLevel: number): boolean {
  const gains = [...extraSpells, ...casting?.anySchoolSpells ?? [], ...casting?.rules.learning === 'known' ? casting.rules.anyListSpells : []]
  const tables = !casting
    ? []
    : casting.rules.learning === 'prepared' ? [casting.rules.cantripsKnown] : [casting.rules.cantripsKnown, casting.rules.spellsKnown]
  return gains.some(gain => gain.level < subclassLevel)
    || tables.some(table => table.slice(0, subclassLevel - 1).some(value => value > 0))
}

export function spellsGained(gains: readonly SpellGain[], fromLevel: number, toLevel: number): number {
  return gains
    .filter(gain => fromLevel < gain.level && gain.level <= toLevel)
    .reduce((sum, gain) => sum + gain.count, 0)
}
