import type { SpellRules } from './spellRules'

export interface SpellOwnerClass {
  classId: number
  rules: SpellRules | null
}

interface OwnedSpell {
  classId?: number | null
  source?: string | null
}

const isPreparingClass = ({ rules }: SpellOwnerClass): boolean => rules !== null && rules.learning !== 'known'

// A spell granted by a feat, a species, a pact or an invocation is never prepared. One added without a class belongs to
// no list: it asks for preparation as soon as one of the classes prepares, so that it can still be managed.
export const needsPreparation = (spell: OwnedSpell, classes: readonly SpellOwnerClass[]): boolean => {
  if (spell.source) return false
  const owner = classes.find(cls => cls.classId === spell.classId)
  return owner ? isPreparingClass(owner) : classes.some(isPreparingClass)
}

export const isRitualOnly = (spell: OwnedSpell): boolean => spell.source === 'book_of_ancient_secrets'
