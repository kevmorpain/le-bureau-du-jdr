import type { Ruleset } from '~~/shared/rules/ruleset'
import { WARLOCK_PATRON_SPELLS } from './warlockPatronSpells'

/** Spells a subclass adds to its class list. The names are those of the spell, class and subclass seeds. */
export type SpellSubclassMapping = { className: string, subclassName: string, spellNames: string[], ruleset?: Ruleset }

export const spellSubclassMappings: SpellSubclassMapping[] = Object.entries(WARLOCK_PATRON_SPELLS)
  .map(([subclassName, spells]) => ({ className: 'Occultiste', subclassName, spellNames: Object.values(spells).flat() }))
