import { getSpellUsed, type SpellGrant } from '~~/shared/rules/spellGrants'
import { useClassResources } from './useClassResources'
import type { CharacterSpellWithSpell } from './useCharacterSpells'
import type { SlotsByType } from './useCharacterSpellcasting'

type CharacterSheetApi = ReturnType<typeof useCharacterSheet>

export interface GrantCastOption {
  key: string
  grant: SpellGrant
  level: number
  // null: at will.
  uses: { remaining: number, max: number } | null
  spendsPactSlot: boolean
  isAvailable: boolean
}

/** Spells that a species, a feat, a background or an invocation casts in its own way. */
export const useGrantedCasting = (
  characterSheet: Ref<CharacterSheet>,
  { resolvedFeatures, spellSlots }: Pick<CharacterSheetApi, 'resolvedFeatures'> & { spellSlots: Ref<SlotsByType> },
) => {
  const { t } = useI18n()
  const toaster = useToast()
  const { offlineMutate } = useOfflineMutation(() => characterSheet.value.id)
  const { setFeatureSpent } = useClassResources(characterSheet)

  const getUses = ({ featureId, uses }: SpellGrant, spellId: number): GrantCastOption['uses'] | undefined => {
    if (uses?.kind === 'at_will') return null
    if (uses?.kind === 'spell') {
      return { max: uses.max, remaining: Math.max(0, uses.max - getSpellUsed(characterSheet.value.spellUses, featureId, spellId)) }
    }
    const feature = resolvedFeatures.value.find(({ id }) => id === featureId)
    return feature && feature.maxUses !== null
      ? { max: feature.maxUses, remaining: Math.max(0, feature.maxUses - feature.currentUses) }
      : undefined
  }

  const getGrantOptions = (cs: CharacterSpellWithSpell): GrantCastOption[] => (cs.grants ?? []).flatMap((grant): GrantCastOption[] => {
    const { castLevel, featureId, slotUse } = grant
    const uses = getUses(grant, cs.spellId)
    if (castLevel === null || uses === undefined) return []
    const isLeft = uses === null || uses.remaining > 0
    if (slotUse !== 'required') {
      return [{ key: `grant-${featureId}`, grant, level: castLevel, uses, spendsPactSlot: false, isAvailable: isLeft }]
    }
    return Object.entries(spellSlots.value.pact_magic)
      .filter(([level, slot]) => Number(level) >= castLevel && slot.max > 0)
      .map(([level, slot]) => ({
        key: `grant-${featureId}-${level}`, grant, level: Number(level), uses, spendsPactSlot: true, isAvailable: isLeft && slot.current > 0,
      }))
  })

  const canCastByGrant = (cs: CharacterSpellWithSpell): boolean => getGrantOptions(cs).some(({ isAvailable }) => isAvailable)

  const writeUsed = (featureId: number, spellId: number, used: number) => {
    const sheet = characterSheet.value
    // A local copy saved by an older version has no list.
    sheet.spellUses ??= []
    const row = sheet.spellUses.find(use => use.featureId === featureId && use.spellId === spellId)
    if (row) row.used = used
    else sheet.spellUses.push({ characterSheetId: sheet.id, featureId, spellId, used })
  }

  // The total is sent, not the cast: sending it again offline never counts a cast twice.
  const setUsed = async (featureId: number, spellId: number, used: number, label: string): Promise<boolean> => {
    const previous = getSpellUsed(characterSheet.value.spellUses, featureId, spellId)
    writeUsed(featureId, spellId, used)
    try {
      await offlineMutate({
        endpoint: `/api/character_sheets/${characterSheet.value.id}/spell-uses`,
        method: 'PUT',
        body: { featureId, spellId, used },
        dedupeKey: `spell-use:${featureId}:${spellId}`,
        label,
      })
      return true
    } catch {
      writeUsed(featureId, spellId, previous)
      toaster.add({ title: t('class_resources.update_error'), color: 'error' })
      return false
    }
  }

  /** False when the server refused it: nothing is then spent. */
  const spendGrant = async (cs: CharacterSpellWithSpell, { grant, level, uses, spendsPactSlot }: GrantCastOption): Promise<boolean> => {
    if (uses) {
      const used = uses.max - uses.remaining + 1
      const isSaved = grant.uses?.kind === 'spell'
        ? await setUsed(grant.featureId, cs.spellId, used, cs.spell.name)
        : await setFeatureSpent(grant.featureId, used)
      if (!isSaved) return false
    }
    const slot = spendsPactSlot ? spellSlots.value.pact_magic[level] : undefined
    if (slot && slot.current > 0) slot.current--
    return true
  }

  return { getGrantOptions, canCastByGrant, spendGrant }
}
