import type { ClassSpellcasting } from './classSpellcasting'
import { spellsGained, type SpellRules } from './spellRules'

// Niveau 0 = classe pas encore prise (multiclassage) : rien de connu.
function atLevel(table: readonly number[], level: number): number {
  if (level < 1) return 0
  return table[Math.min(level, table.length) - 1] ?? 0
}

export function cantripsKnownAt(rules: SpellRules | null, level: number): number {
  return rules ? atLevel(rules.cantripsKnown, level) : 0
}

/** Sorts connus (lanceur à sorts connus) ou contenus dans le grimoire ; 0 pour un lanceur à sorts préparés. */
export function spellsKnownAt(rules: SpellRules | null, level: number): number {
  return rules && rules.learning !== 'prepared' ? atLevel(rules.spellsKnown, level) : 0
}

/**
 * Sorts préparés par jour, d'après la table de la classe ou sa formule (au moins un) ; `null` pour une classe qui ne prépare pas (sorts connus, ou pas d'incantation).
 */
export function preparedSpellsLimit(rules: SpellRules | null, level: number, spellcastingMod: number): number | null {
  if (!rules || rules.learning === 'known' || level < 1) return null
  if (rules.learning === 'prepared' && rules.preparedSpells) return atLevel(rules.preparedSpells, level)
  return Math.max(1, spellcastingMod + Math.floor(level / (rules.preparedLevelDivisor ?? 1)))
}

// Multiclassage (PHB 2014 p.164) : sorts connus et préparés déterminés classe par classe, comme un
// personnage mono-classé — seul le niveau DANS la classe montée compte, jamais le niveau total.
export function spellsLearnedOnLevelUp(rules: SpellRules | null, fromLevel: number, toLevel: number): { cantrips: number, spells: number } {
  return {
    cantrips: Math.max(0, cantripsKnownAt(rules, toLevel) - cantripsKnownAt(rules, fromLevel)),
    spells: Math.max(0, spellsKnownAt(rules, toLevel) - spellsKnownAt(rules, fromLevel)),
  }
}

/**
 * Sorts de n'importe quelle liste (Secrets magiques du Barde). `anyList` : déjà dans le décompte des sorts connus ;
 * `extra` : en plus du décompte (Collège du savoir).
 */
export function anyListSpellsGained(
  { rules, extraSpells }: Pick<ClassSpellcasting, 'rules' | 'extraSpells'>,
  fromLevel: number,
  toLevel: number,
): { anyList: number, extra: number } {
  return {
    anyList: rules?.learning === 'known' ? spellsGained(rules.anyListSpells, fromLevel, toLevel) : 0,
    extra: spellsGained(extraSpells, fromLevel, toLevel),
  }
}

export interface PreparedSpellRow {
  isPrepared: boolean
  alwaysPrepared?: boolean
  source?: string | null
  classId?: number | null
  level: number
}

/** Sorts qui consomment la limite quotidienne : les sorts de la classe qu'on a préparés, hors sorts mineurs et sorts toujours préparés. */
export function countPreparedSpells(spells: PreparedSpellRow[], classId: number): number {
  return spells.filter(s => s.isPrepared && !s.alwaysPrepared && s.source == null && s.level >= 1 && (s.classId ?? classId) === classId).length
}
