import type { AbilityKey } from './abilities'

/**
 * Slots and a spell that a feature gives. `none`: slots cannot cast it. `optional`: they can, besides the casts of the
 * feature. `required`: each cast of the feature spends a Pact Magic slot.
 */
export const SPELL_SLOT_USES = ['none', 'optional', 'required'] as const
export type SpellSlotUse = typeof SPELL_SLOT_USES[number]

/** What limits the casts of a grant: the uses of its feature, a count of its own per long rest, or nothing. */
export type SpellGrantUses = { kind: 'feature' } | { kind: 'spell', max: number } | { kind: 'at_will' }

/** How a feature of the sheet gives a spell. */
export interface SpellGrant {
  featureId: number
  name: string
  /** The best one is used. */
  abilities: AbilityKey[]
  /** Lowest level at which the feature casts the spell; `null`: the feature only gives it. */
  castLevel: number | null
  uses: SpellGrantUses | null
  slotUse: SpellSlotUse
}

export interface SpellUse {
  featureId: number
  spellId: number
  used: number
}

/** Sources of the stored rows that only copy a given spell: a class can still learn it. */
export const GRANT_SOURCES = ['species', 'feat', 'invocation'] as const

export const isGrantSource = (source: string | null | undefined): boolean =>
  GRANT_SOURCES.some(grantSource => grantSource === source)

/** A spell that a class knows by itself. The Book of Shadows only casts its spells as rituals. */
export const isClassSpell = ({ classId, source }: { classId?: number | null, source?: string | null }): boolean =>
  classId != null && !isGrantSource(source) && source !== 'book_of_ancient_secrets'

/** Besides the casts of its features, the spell can be cast with any slot. */
export const allowsSlots = (grants: readonly Pick<SpellGrant, 'slotUse'>[] | undefined): boolean =>
  !!grants?.some(({ slotUse }) => slotUse === 'optional')

export const getSpellUsed = (uses: readonly SpellUse[] | undefined, featureId: number, spellId: number): number =>
  uses?.find(use => use.featureId === featureId && use.spellId === spellId)?.used ?? 0

export const getBestAbility = (
  abilities: readonly AbilityKey[],
  modifiers: Partial<Record<string, number>>,
): AbilityKey | null =>
  abilities.reduce<AbilityKey | null>((best, ability) =>
    best === null || (modifiers[ability] ?? 0) > (modifiers[best] ?? 0) ? ability : best, null)
