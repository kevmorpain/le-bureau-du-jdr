import { arcaneTricksterSpellRules, eldritchKnightSpellRules, loreCollegeSpellRules } from '../../server/db/seeds/data/spellRules'
import { classesData } from '../../server/db/seeds/data/classes'

/** Colonnes de sorts d'une classe publique, telles que le seed les écrit. */
export const classSpellcasting = (className: string) => {
  const { spellcastingType, spellcastingAbility, spellRules, subclassLevel } = classesData.find(c => c.name === className)!
  return { spellcastingType, spellcastingAbility, spellRules, subclassLevel }
}

const SUBCLASS_SPELL_RULES = {
  'Collège du savoir': { spellcastingAbility: null, spellRules: loreCollegeSpellRules },
  'Chevalier occulte': { spellcastingAbility: 'int', spellRules: eldritchKnightSpellRules },
  'Escroc arcanique': { spellcastingAbility: 'int', spellRules: arcaneTricksterSpellRules },
}

/** Colonnes de sorts d'une sous-classe publique ; NULL pour celles qui n'ajoutent rien. */
export const subclassSpellcasting = (subclassName: string) =>
  SUBCLASS_SPELL_RULES[subclassName as keyof typeof SUBCLASS_SPELL_RULES] ?? { spellcastingAbility: null, spellRules: null }
