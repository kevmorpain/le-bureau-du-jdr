import { getActiveSubclass, resolveClassSpellcasting } from '~~/shared/rules/classSpellcasting'
import { countPreparedSpells, preparedSpellsLimit } from '~~/shared/rules/spellsKnown'

type PreparedSpellsDeps = Pick<ReturnType<typeof useCharacterSheet>, 'spellcasterClasses' | 'activeCasterClass' | 'statsForCasterClass' | 'characterSpells'>

export const usePreparedSpells = (characterSheet: Ref<CharacterSheet>, { spellcasterClasses, activeCasterClass, statsForCasterClass, characterSpells }: PreparedSpellsDeps) => {
  // null: the class prepares no spells.
  const getPreparedLimit = (classId: number | null | undefined): number | null => {
    const caster = spellcasterClasses.value.find(cls => cls.classId === classId)
    const owner = characterSheet.value.classes?.find(cls => cls.classId === caster?.classId)
    if (!caster || !owner?.class) return null
    const { rules } = resolveClassSpellcasting(owner.class, getActiveSubclass(owner.class, owner.subclass, owner.level))
    return preparedSpellsLimit(rules, owner.level, statsForCasterClass(caster.classId)?.modifier ?? 0)
  }

  const getPreparedCount = (classId: number | null | undefined): number => (classId == null
    ? 0
    : countPreparedSpells((characterSpells.value ?? []).map(cs => ({ ...cs, level: cs.spell.level })), classId))

  const preparedLimit = computed(() => getPreparedLimit(activeCasterClass.value?.classId))
  const preparedCount = computed(() => getPreparedCount(activeCasterClass.value?.classId))

  return { getPreparedLimit, getPreparedCount, preparedLimit, preparedCount }
}
