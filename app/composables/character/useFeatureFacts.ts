import type { Effect } from '~~/server/db/schema/effects'

interface FeatureWithChoices {
  classId?: number | null
  levelRequired?: number | null
  featureType?: string
  effects?: unknown[]
  picks?: string[]
  choices?: { ability?: string } | null
}

export interface FeatureFact {
  label: string
  value: string
}

// What was chosen in a feature, and what the sheet computes from it.
export const useFeatureFacts = (characterSheet: Ref<CharacterSheet>) => {
  const { t } = useI18n()

  const formatIncrease = (ability: string, amount: number): string => `${t(`ability_scores.${ability}`)} ${formatModifier(amount)}`

  // Each improvement feature is one level of its class: it shows that level's improvements only.
  const getImprovements = (classId: number | null | undefined, level: number | null | undefined): FeatureFact[] => {
    const rows = (characterSheet.value.abilityScoreImprovements ?? [])
      .filter(row => row.classId === classId && (level == null || row.classLevel === level))
    return [...new Set(rows.map(row => row.classLevel))].sort((a, b) => a - b).map(level => ({
      label: t('sheet.character.level', { n: level }),
      value: rows.filter(row => row.classLevel === level).map(row => formatIncrease(row.ability, row.amount)).join(', '),
    }))
  }

  const getFacts = (feature: FeatureWithChoices): FeatureFact[] => {
    const effects = (feature.effects ?? []) as Effect[]
    const increase = effects.find(effect => effect.type === 'ability_increase_choice')
    const labels = labelledEffects(effects).map(({ label }) => label)
    return [
      ...(feature.picks?.length ? [{ label: t('sheet.character.choice'), value: feature.picks.join(', ') }] : []),
      ...(increase && feature.choices?.ability
        ? [{ label: t('sheet.character.increase'), value: formatIncrease(feature.choices.ability, (increase.value as { amount?: number }).amount ?? 1) }]
        : []),
      ...(labels.length ? [{ label: t('sheet.character.on_sheet'), value: labels.join(', ') }] : []),
      ...(effects.some(effect => effect.type === 'asi_or_feat') ? getImprovements(feature.classId, feature.levelRequired) : []),
    ]
  }

  return { getFacts }
}
