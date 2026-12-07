import type { ChoiceHistoryEntry } from '~~/server/utils/choiceHistory'
import { featureFamily } from '~~/shared/rules/featureFamilies'
import { SKILL_ABILITY, type SkillKey } from '~~/shared/rules/skills'
import { languageLabel } from '~~/shared/rules/languages'
import { SPELL_CHOICE_KINDS } from '~~/shared/rules/choices'
import type { FeatureFact, useFeatureFacts } from './useFeatureFacts'
import { usePassiveFeatures } from './usePlayCards'
import { choiceHistoryOf, type useEffectOrigins } from './useEffectOrigins'

type CharacterSheetApi = ReturnType<typeof useCharacterSheet>
type SheetFeature = CharacterSheetApi['allCharacterFeatures']['value'][number]

export interface TraitGroup {
  label: string
  features: SheetFeature[]
}

export interface ProgressionEntry {
  key: string
  level: number | null
  name: string
  feature: SheetFeature | null
  facts: FeatureFact[]
}

export interface ProgressionGroup {
  label: string
  entries: ProgressionEntry[]
}

const groupByOrigin = (features: SheetFeature[]): TraitGroup[] => {
  const groups = new Map<string, SheetFeature[]>()
  for (const feature of features) groups.set(feature.origin.label, [...(groups.get(feature.origin.label) ?? []), feature])
  return [...groups].map(([label, grouped]) => ({ label, features: grouped }))
}

// Passive features split in three: what to keep in mind, what the sheet already counts, and the character's
// progression (choices made level by level, lists a subclass adds).
export const useCharacterTraits = (
  characterSheet: Ref<CharacterSheet>,
  sheet: CharacterSheetApi,
  getFacts: ReturnType<typeof useFeatureFacts>['getFacts'],
  ownerLabel: ReturnType<typeof useEffectOrigins>['ownerLabel'],
) => {
  const { t } = useI18n()
  const passiveFeatures = usePassiveFeatures(sheet)
  const history = computed(() => choiceHistoryOf(characterSheet.value))
  const picksByCarrier = computed(() => {
    const picks = new Map<number, ChoiceHistoryEntry[]>()
    for (const entry of history.value) picks.set(entry.carrier.id, [...(picks.get(entry.carrier.id) ?? []), entry])
    return picks
  })
  // A pick that gives a proficiency is shown with the others; any other pick is a step of the progression.
  const choiceCarrierIds = computed(() => new Set(history.value.filter(entry => !entry.effect).map(entry => entry.carrier.id)))

  const familyOf = (feature: SheetFeature) => featureFamily({
    ...feature,
    effects: [...feature.effects, ...(picksByCarrier.value.get(feature.id) ?? []).flatMap(entry => entry.effect ?? [])],
  }, choiceCarrierIds.value)

  const reminderGroups = computed(() => groupByOrigin(passiveFeatures.value.filter(feature => familyOf(feature) === 'reminder')))
  const countedGroups = computed(() => groupByOrigin(passiveFeatures.value.filter(feature => familyOf(feature) === 'counted')))

  const skillName = (key: string) => (key in SKILL_ABILITY ? t(`skills.${SKILL_ABILITY[key as SkillKey]}.${key}`) : key)

  const pickLabel = (entry: ChoiceHistoryEntry): string => {
    if (entry.kind === 'skill' || entry.kind === 'expertise') return skillName(entry.value ?? '')
    if (entry.kind === 'language') return languageLabel(entry.value ?? '')
    if (entry.kind === 'spellcasting_ability' && entry.value) return t(`ability_scores.${entry.value}`)
    if (entry.payload) {
      return Object.entries(entry.payload).map(([ability, amount]) => `${t(`ability_scores.${ability}`)} ${formatModifier(amount ?? 0)}`).join(', ')
    }
    if ((SPELL_CHOICE_KINDS as readonly string[]).includes(entry.kind) || entry.kind === 'spell') return entry.spellName ?? ''
    if (entry.abilityId) return t(`ability_scores.${entry.abilityId}`)
    return entry.optionName ?? entry.subclassName ?? entry.lineageName ?? entry.value ?? ''
  }

  // One line per level when the picks were made at several levels (invocations), else one line.
  const pickFacts = (entries: ChoiceHistoryEntry[]): FeatureFact[] => {
    const levels = [...new Set(entries.map(entry => entry.classLevel))].sort((a, b) => (a ?? 0) - (b ?? 0))
    return levels.map(level => ({
      label: levels.length < 2 ? t('sheet.character.choice') : level == null ? t('sheet.character.at_creation') : t('sheet.character.level', { n: level }),
      value: entries.filter(entry => entry.classLevel === level).map(pickLabel).filter(Boolean).join(', '),
    }))
  }

  const getTraitFacts = (feature: SheetFeature): FeatureFact[] => [
    ...pickFacts(picksByCarrier.value.get(feature.id) ?? []),
    ...getFacts({ ...feature, picks: [] }),
  ]

  const progressionGroups = computed<ProgressionGroup[]>(() => {
    const featureById = new Map(sheet.allCharacterFeatures.value.map(feature => [feature.id, feature]))
    const entries = new Map<number, { group: string, feature: SheetFeature | null, name: string, level: number | null, picks: ChoiceHistoryEntry[] }>()
    for (const feature of passiveFeatures.value) {
      if (familyOf(feature) !== 'progression') continue
      entries.set(feature.id, { group: feature.origin.label, feature, name: feature.name, level: feature.levelRequired ?? null, picks: [] })
    }
    for (const pick of history.value) {
      const feature = featureById.get(pick.carrier.id) ?? null
      const entry = entries.get(pick.carrier.id) ?? {
        group: feature?.origin.label ?? ownerLabel(pick.carrier),
        feature,
        name: pick.carrier.name,
        level: pick.carrier.levelRequired,
        picks: [],
      }
      entry.picks.push(pick)
      entries.set(pick.carrier.id, entry)
    }

    const groups = new Map<string, ProgressionEntry[]>()
    for (const [id, entry] of entries) {
      const pickLevels = entry.picks.map(pick => pick.classLevel)
      const level = pickLevels.length && pickLevels.every(pickLevel => pickLevel != null) ? Math.min(...pickLevels as number[]) : entry.level
      const facts = entry.feature ? getTraitFacts(entry.feature) : pickFacts(entry.picks)
      const item = { key: `progression-${id}`, level, name: entry.name, feature: entry.feature, facts }
      groups.set(entry.group, [...(groups.get(entry.group) ?? []), item])
    }
    const originOrder = [...new Set(sheet.allCharacterFeatures.value.map(feature => feature.origin.label))]
    const rank = (label: string) => (originOrder.includes(label) ? originOrder.indexOf(label) : originOrder.length)
    return [...groups]
      .sort(([a], [b]) => rank(a) - rank(b))
      .map(([label, grouped]) => ({ label, entries: grouped.sort((a, b) => (a.level ?? 0) - (b.level ?? 0)) }))
  })

  return { reminderGroups, countedGroups, progressionGroups, getTraitFacts }
}
