import type { BackgroundPrerequisite } from '~~/shared/rules/creatureTypes'
import { sheetTextField } from './sheetField'
import { useSheetResource } from './useSheetResource'

export type Background = {
  prerequisite?: BackgroundPrerequisite | null
  id: number
  name: string
  description: string
  skillProficiencies: string[]
  toolProficiencies: string[]
  languageProficiencies: string[]
  featureName: string
  featureDescription: string
  characterSheetId: number | null
}

export const useCharacterBackground = (characterSheet?: Ref<CharacterSheet>) => {
  const characterId = computed(() => characterSheet?.value?.id)

  // ─── Fetch ────────────────────────────────────────────────────────────────

  const { data: backgrounds } = useSheetResource<Background[]>(characterId, 'backgrounds', () => [])

  // ─── Background sélectionné ───────────────────────────────────────────────

  const selectedBackground = computed<Background | null>(() =>
    backgrounds.value.find(b => b.id === characterSheet?.value?.backgroundId) ?? null,
  )

  // ─── Champs de personnalité (auto-save via deep watch dans [id].vue) ──────

  const personalityTraits = sheetTextField(characterSheet, 'personalityTraits')
  const ideals = sheetTextField(characterSheet, 'ideals')
  const bonds = sheetTextField(characterSheet, 'bonds')
  const flaws = sheetTextField(characterSheet, 'flaws')

  return {
    backgrounds,
    selectedBackground,
    personalityTraits,
    ideals,
    bonds,
    flaws,
  }
}
