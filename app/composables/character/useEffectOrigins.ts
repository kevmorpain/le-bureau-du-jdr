import type { Effect } from '~~/server/db/schema/effects'
import type { ChoiceHistoryEntry } from '~~/server/utils/choiceHistory'
import { resolveFeatEffects } from '~~/shared/rules/characterEffects'
import type { EffectSource } from '~~/shared/rules/effectBonuses'

type CharacterSheetApi = ReturnType<typeof useCharacterSheet>
type SheetFeature = CharacterSheetApi['allCharacterFeatures']['value'][number]
type ChoiceCarrier = ChoiceHistoryEntry['carrier']

// A feat, an invocation or a boon says more by its own name than by its group (« Don », « Manifestation »).
const SELF_NAMED_TYPES = new Set<string>(['feat', 'eldritch_invocation', 'boon', 'fighting_style'])

export const choiceHistoryOf = (characterSheet: CharacterSheet): ChoiceHistoryEntry[] =>
  (characterSheet as { choiceHistory?: ChoiceHistoryEntry[] }).choiceHistory ?? []

const classGrantSourcesOf = (characterSheet: CharacterSheet): { classId: number, effects: Effect[] }[] =>
  (characterSheet as { classGrantSources?: { classId: number, effects: Effect[] }[] }).classGrantSources ?? []

// Where each proficiency, sense or defense of the sheet comes from: the class, the species, the background, a feat…
export const useEffectOrigins = (characterSheet: Ref<CharacterSheet>, sheet: CharacterSheetApi) => {
  const { t } = useI18n()

  const classOf = (classId: number | null) => (characterSheet.value.classes ?? []).find(cls => cls.classId === classId)
  const subclassName = (subclassId: number | null) =>
    ((characterSheet.value.classes ?? []).find(cls => (cls.subclass as { id?: number } | null)?.id === subclassId)?.subclass as { name?: string } | null)?.name

  // Who owns a choice point that the sheet does not list (choice of subclass or lineage, class skills).
  const ownerLabel = (carrier: ChoiceCarrier): string => {
    if (carrier.subclassId != null) return subclassName(carrier.subclassId) ?? carrier.name
    if (carrier.classId != null) return classOf(carrier.classId)?.class?.name ?? carrier.name
    if (carrier.featureType === 'species_trait' || carrier.featureType === 'lineage_feature') return sheet.species.value?.name ?? carrier.name
    if (carrier.featureType === 'background_feature') return t('sheet.character.background')
    return carrier.name
  }

  const backgroundName = computed(() => sheet.selectedBackground.value?.name ?? t('sheet.character.background'))

  const featureLabel = (feature: SheetFeature): string => {
    if (SELF_NAMED_TYPES.has(feature.featureType)) return feature.name
    if (feature.featureType === 'background_feature' || feature.source === 'background') return backgroundName.value
    return feature.origin.label
  }

  const featureById = computed(() => new Map(sheet.allCharacterFeatures.value.map(feature => [feature.id, feature])))

  const choiceLabel = (entry: ChoiceHistoryEntry): string => {
    const feature = featureById.value.get(entry.carrier.id)
    return feature ? featureLabel(feature) : ownerLabel(entry.carrier)
  }

  const sources = computed<EffectSource[]>(() => [
    ...sheet.allCharacterFeatures.value.map(feature => ({
      label: featureLabel(feature),
      effects: feature.featureType === 'feat' && 'choices' in feature
        ? resolveFeatEffects(feature.effects as Effect[], feature.choices)
        : feature.effects as Effect[],
    })),
    { label: backgroundName.value, effects: sheet.backgroundEffects.value },
    ...classGrantSourcesOf(characterSheet.value).map(({ classId, effects }) => ({ label: classOf(classId)?.class?.name ?? '', effects })),
    ...choiceHistoryOf(characterSheet.value).flatMap(entry => (entry.effect ? [{ label: choiceLabel(entry), effects: [entry.effect] }] : [])),
    ...sheet.activeItemSources.value,
    ...sheet.temporaryEffectSources.value,
  ])

  // `manual`: the proficiency the player added by hand, if this one was.
  const originsOf = (matches: (effect: Effect) => boolean, manual?: { type: string, value: string }): string[] => {
    const labels = sources.value.filter(source => source.label && source.effects.some(matches)).map(source => source.label)
    const isManual = manual && sheet.proficiencyOverrides.value.some(row =>
      row.proficiencyType === manual.type && row.value === manual.value && row.action !== 'revoke')
    return [...new Set([...labels, ...(isManual ? [t('sheet.character.manual')] : [])])]
  }

  return { originsOf, ownerLabel }
}
