import { classSlugFromName } from './classSlugs'
import type { Ruleset } from './ruleset'
import { spellLearningOf } from './spellsKnown'
import { casterSlugOf } from './subclassCasting'

export interface SpellOwnerClass {
  classId: number
  class?: { name: string } | null
  subclass?: { name: string } | null
}

interface OwnedSpell {
  classId?: number | null
  source?: string | null
}

const isPreparingClass = (ruleset: Ruleset, owner: SpellOwnerClass): boolean => {
  const slug = owner.class ? classSlugFromName(owner.class.name) : undefined
  const learning = slug ? spellLearningOf(ruleset, casterSlugOf(ruleset, slug, owner.subclass?.name)) : null
  return learning === 'prepared' || learning === 'spellbook'
}

// A spell granted by a feat, a species, a pact or an invocation is never prepared. One added without a class belongs to
// no list: it asks for preparation as soon as one of the classes prepares, so that it can still be managed.
export const needsPreparation = (spell: OwnedSpell, ruleset: Ruleset, classes: readonly SpellOwnerClass[]): boolean => {
  if (spell.source) return false
  const owner = classes.find(cls => cls.classId === spell.classId)
  return owner ? isPreparingClass(ruleset, owner) : classes.some(cls => isPreparingClass(ruleset, cls))
}

export const isRitualOnly = (spell: OwnedSpell): boolean => spell.source === 'book_of_ancient_secrets'
