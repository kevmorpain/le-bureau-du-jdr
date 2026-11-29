import type { SpellGrant } from '~~/shared/rules/spellGrants'
import type { CharacterSpellWithSpell } from './useCharacterSpells'

type CharacterSheetApi = ReturnType<typeof useCharacterSheet>

export interface GrantCastOption {
  grant: SpellGrant
  level: number
  remaining: number
  max: number
}

/** Spells that a species, a feat or a background casts with its own uses. */
export const useGrantedCasting = ({ resolvedFeatures }: Pick<CharacterSheetApi, 'resolvedFeatures'>) => {
  const getGrantOptions = (cs: CharacterSpellWithSpell): GrantCastOption[] => (cs.grants ?? []).flatMap((grant) => {
    const feature = resolvedFeatures.value.find(({ id }) => id === grant.featureId)
    if (grant.castLevel === null || !feature || feature.maxUses === null) return []
    return [{ grant, level: grant.castLevel, remaining: Math.max(0, feature.maxUses - feature.currentUses), max: feature.maxUses }]
  })

  const canCastByGrant = (cs: CharacterSpellWithSpell): boolean => getGrantOptions(cs).some(({ remaining }) => remaining > 0)

  return { getGrantOptions, canCastByGrant }
}
