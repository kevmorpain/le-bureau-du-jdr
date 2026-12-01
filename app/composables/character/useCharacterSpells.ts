import type { SpellGrant } from '~~/shared/rules/spellGrants'
import { useSheetResource } from './useSheetResource'

// The server derives these: the spell may not be stored on the sheet.
export type CharacterSpellWithSpell = Omit<CharacterSpell, 'source'> & {
  source: CharacterSpell['source'] | 'background'
  spell: Spell
  alwaysPrepared?: boolean
  freeCast?: boolean
  grants?: SpellGrant[]
  isGrantOnly?: boolean
}

type SlotState = { max: number, current: number }
type SlotsByType = {
  spellcasting: Record<number, SlotState>
  pact_magic: Record<number, SlotState>
}

export type SlotType = 'spellcasting' | 'pact_magic'

export const hasAvailableSlot = (slots: SlotsByType, spellLevel: number): boolean =>
  [...Object.entries(slots.spellcasting), ...Object.entries(slots.pact_magic)]
    .some(([level, slot]) => Number(level) >= spellLevel && slot.current > 0)

export const useCharacterSpells = (
  characterSheet?: Ref<CharacterSheet>,
  deps?: {
    spellSlots: Ref<SlotsByType>
  },
) => {
  const characterId = computed(() => characterSheet?.value?.id)
  const { offlineMutate } = useOfflineMutation(() => characterId.value ?? 0)

  // ─── Fetch ────────────────────────────────────────────────────────────────

  const { data: characterSpells, refresh: refreshSpells } = useSheetResource<CharacterSpellWithSpell[]>(characterId, 'spells', () => [])

  // ─── Filters ──────────────────────────────────────────────────────────────

  const showPreparedOnly = ref(false)
  const showAvailableOnly = ref(false)

  // ─── Helpers ──────────────────────────────────────────────────────────────

  const isSpellAvailable = (spell: Spell): boolean => {
    if (spell.level === 0) return true
    const slots = deps?.spellSlots.value
    return slots ? hasAvailableSlot(slots, spell.level) : false
  }

  // ─── Computed: grouped by level ───────────────────────────────────────────

  const spellsByLevel = computed(() => {
    const spells = characterSpells.value ?? []
    const filtered = spells.filter((cs) => {
      if (showPreparedOnly.value && !cs.isPrepared) return false
      if (showAvailableOnly.value && !isSpellAvailable(cs.spell)) return false
      return true
    })

    const grouped: Record<number, CharacterSpellWithSpell[]> = {}
    for (const cs of filtered) {
      const level = cs.spell.level
      if (!grouped[level]) grouped[level] = []
      grouped[level].push(cs)
    }

    return Object.entries(grouped)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([level, spells]) => ({ level: Number(level), spells }))
  })

  // ─── Actions ──────────────────────────────────────────────────────────────

  const togglePrepared = async (spellId: number, isPrepared: boolean) => {
    if (!characterSpells.value) return

    characterSpells.value = characterSpells.value.map(cs =>
      cs.spellId === spellId ? { ...cs, isPrepared } : cs,
    )

    try {
      // dedupeKey par sort : la dernière action sur un sort gagne (la ligne est upsert par spellId).
      await offlineMutate({
        endpoint: `/api/character_sheets/${characterId.value}/spells`,
        method: 'PUT',
        body: [{ spellId, isKnown: true, isPrepared }],
        dedupeKey: `spell:${spellId}`,
        label: 'Sorts préparés',
      })
    } catch {
      // Erreur serveur réelle uniquement (hors-ligne est mis en file sans throw) → rollback.
      characterSpells.value = characterSpells.value.map(cs =>
        cs.spellId === spellId ? { ...cs, isPrepared: !isPrepared } : cs,
      )
    }
  }

  const addSpell = async (spellId: number, classId: number | null = null, { isPrivate = false } = {}) => {
    // Pas d'objet Spell complet ici pour un insert optimiste → en ligne on refresh, hors-ligne
    // le sort apparaît à la réconciliation post-synchro (le slideover n'émet que l'id).
    const outcome = await offlineMutate({
      endpoint: `/api/character_sheets/${characterId.value}/spells`,
      method: 'PUT',
      body: [{ spellId, classId, isKnown: true, isPrepared: false }],
      dedupeKey: `spell:${spellId}`,
      label: 'Sort ajouté',
      requiresConnection: isPrivate,
    })
    if (outcome === 'sent') await refreshSpells()
  }

  const removeSpell = async (spellId: number) => {
    // The fetched list is a shallow ref: only a new array is seen.
    const isGiven = !!characterSpells.value?.find(cs => cs.spellId === spellId)?.grants?.length
    characterSpells.value = (characterSpells.value ?? []).filter(cs => cs.spellId !== spellId)
    const outcome = await offlineMutate({
      endpoint: `/api/character_sheets/${characterId.value}/spells`,
      method: 'DELETE',
      query: { spellId },
      dedupeKey: `spell:${spellId}`,
      label: 'Sort retiré',
    })
    // Only the class forgets it: the server still derives what gives it.
    if (isGiven && outcome === 'sent') await refreshSpells()
  }

  const castSpell = (slotLevel: number, slotType: SlotType = 'spellcasting') => {
    const slot = deps?.spellSlots.value[slotType][slotLevel]
    if (slot && slot.current > 0) {
      slot.current--
    }
  }

  return {
    characterSpells,
    spellsByLevel,
    showPreparedOnly,
    showAvailableOnly,
    isSpellAvailable,
    togglePrepared,
    addSpell,
    removeSpell,
    castSpell,
    refreshSpells,
  }
}
