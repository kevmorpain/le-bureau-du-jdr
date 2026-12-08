import { abilityEnum, type AbilityKey } from './abilities'
import { spellRulesSchema, subclassSpellRulesSchema, type SpellGain, type SpellRules } from './spellRules'
import type { CasterType, SpellcastingType } from './spellcasting'
import { maxSpellLevelForLevel } from './spellSlots'

// Rules are read as `unknown`: the database does not check them, and a cached response may predate the field.
export interface SpellcastingClassRow {
  spellcastingType?: SpellcastingType
  spellcastingAbility?: string | null
  spellRules?: unknown
}

export interface SpellcastingSubclassRow {
  spellcastingAbility?: string | null
  spellRules?: unknown
}

export interface ClassSpellcasting {
  /** `missing`: the class casts spells, or its subclass may, but a rule is absent or invalid. Nothing can be learned. */
  status: 'none' | 'ready' | 'missing'
  type: SpellcastingType
  ability: AbilityKey | null
  rules: SpellRules | null
  /** Class whose list gives the spells; `null`: the class itself. */
  listClassName: string | null
  schoolRestriction: { schools: readonly string[], anySchoolSpells: readonly SpellGain[] } | null
  extraSpells: readonly SpellGain[]
}

/** A sheet may hold a subclass before the level that gives it: until then, it adds nothing. */
export const getActiveSubclass = <T>(cls: { subclassLevel?: number }, subclass: T | null | undefined, level: number): T | null =>
  subclass && level >= (cls.subclassLevel ?? 1) ? subclass : null

const abilityOf = (value: string | null | undefined): AbilityKey | null => {
  const ability = abilityEnum.safeParse(value)
  return ability.success ? ability.data : null
}

/**
 * Spellcasting of a class and of its subclass, the only place that reads their `spell_rules`.
 * The subclass comes from `getActiveSubclass`.
 */
export function resolveClassSpellcasting(cls: SpellcastingClassRow, subclass?: SpellcastingSubclassRow | null): ClassSpellcasting {
  const type = cls.spellcastingType ?? 'none'
  const subclassRules = subclassSpellRulesSchema.nullable().safeParse(subclass ? subclass.spellRules : null)
  const casting = type === 'none' ? subclassRules.data?.casting : null
  const extraSpells = subclassRules.data?.extraSpells ?? []

  if (casting) {
    return {
      status: 'ready',
      type: casting.type,
      ability: abilityOf(subclass?.spellcastingAbility),
      rules: casting.rules,
      listClassName: casting.listClassName,
      schoolRestriction: { schools: casting.schools, anySchoolSpells: casting.anySchoolSpells },
      extraSpells,
    }
  }

  const parsedRules = type === 'none' ? null : spellRulesSchema.safeParse(cls.spellRules).data ?? null
  // Rules made for the other way of paying would give a wrong highest spell level.
  const rules = parsedRules && (type === 'points') === !!parsedRules.points ? parsedRules : null
  const isComplete = subclassRules.success && (type === 'none' || rules !== null)
  return {
    status: !isComplete ? 'missing' : type === 'none' ? 'none' : 'ready',
    type,
    ability: type === 'none' ? null : abilityOf(cls.spellcastingAbility),
    rules,
    listClassName: null,
    schoolRestriction: null,
    extraSpells,
  }
}

export interface SpellcastingInfo {
  ability: AbilityKey
  type: CasterType
  startsAtLevel: number
}

type CastingMeans = Pick<ClassSpellcasting, 'type' | 'rules'>

/** Highest level of the spells that slots or points can pay for at this class level; 0: none. */
export function getMaxSpellLevel({ type, rules }: CastingMeans, level: number): number {
  if (type === 'none' || level < 1) return 0
  if (type === 'points') return rules?.points?.maxSpellLevel[Math.min(level, 20) - 1] ?? 0
  return maxSpellLevelForLevel(type, level)
}

/** First class level at which the class can cast a leveled spell. */
export function firstCastingLevel(means: CastingMeans): number {
  for (let level = 1; level <= 20; level++) {
    if (getMaxSpellLevel(means, level) > 0) return level
  }
  return 1
}

/** `null` si ni la classe ni sa sous-classe n'incantent, ou sans caractéristique d'incantation. */
export function spellcastingInfoOf({ type, ability, rules }: Pick<ClassSpellcasting, 'type' | 'ability' | 'rules'>): SpellcastingInfo | null {
  if (type === 'none' || !ability) return null
  return { ability, type, startsAtLevel: firstCastingLevel({ type, rules }) }
}
