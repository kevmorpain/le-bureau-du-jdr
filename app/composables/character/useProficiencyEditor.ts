import type { ListedProficiencyType } from '~/utils/proficiencyOptions'
import type { ProficiencyLevel } from './useCharacterAbilities'

const LEVELS = ['none', 'proficient', 'expert'] as const satisfies ProficiencyLevel[]

export type LeveledProficiencyType = 'skill' | 'saving_throw'

export const useProficiencyEditor = (characterSheet: Ref<CharacterSheet>) => {
  const { getRuleProficiency, proficiencyOverrides, setProficiencyOverride, removeProficiencyOverride } = useCharacterSheet(characterSheet)

  // Manual changes add to what the rules give: nothing goes below it.
  const getAllowedLevels = (levelKey: string): ProficiencyLevel[] => LEVELS.slice(LEVELS.indexOf(getRuleProficiency(levelKey)))

  const setLevel = (type: LeveledProficiencyType, value: string, levelKey: string, level: ProficiencyLevel) => {
    if (!getAllowedLevels(levelKey).includes(level)) return
    if (level === getRuleProficiency(levelKey) || level === 'none') return removeProficiencyOverride(type, value)
    return setProficiencyOverride(type, value, level === 'expert' ? 'expertise' : 'grant')
  }

  const getOverride = (type: ListedProficiencyType, value: string) =>
    proficiencyOverrides.value.find(override => override.proficiencyType === type && override.value === value)

  const isManual = (type: ListedProficiencyType, value: string): boolean => getOverride(type, value)?.action === 'grant'

  // Adding back what had been removed by hand returns to what the rules give.
  const add = (type: ListedProficiencyType, value: string) =>
    (getOverride(type, value)?.action === 'revoke' ? removeProficiencyOverride(type, value) : setProficiencyOverride(type, value, 'grant'))

  const remove = (type: ListedProficiencyType, value: string) =>
    (isManual(type, value) ? removeProficiencyOverride(type, value) : setProficiencyOverride(type, value, 'revoke'))

  return { getAllowedLevels, setLevel, isManual, add, remove }
}
