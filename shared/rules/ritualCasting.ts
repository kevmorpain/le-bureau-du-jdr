import type { SpellRules } from './spellRules'

type RitualContext = {
  rules: SpellRules | null
  isPrepared: boolean
  source: string | null | undefined
}

// L'occultiste n'a pas la capacité « Rituel » : il ne lance ainsi que les sorts du Livre des Ombres et l'Appel de
// familier du pacte de la chaîne.
export function canCastAsRitual(spell: { ritual: boolean }, { rules, isPrepared, source }: RitualContext): boolean {
  if (!spell.ritual) return false
  if (source === 'book_of_ancient_secrets' || source === 'pact_chain') return true
  if (rules?.ritualCasting === 'prepared') return isPrepared
  return rules?.ritualCasting === 'known'
}
