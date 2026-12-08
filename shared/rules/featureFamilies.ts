import type { Effect } from '~~/server/db/schema/effects'

// Where a passive feature belongs on the character view: a reminder to keep in mind, something the sheet
// already counts and shows elsewhere, or a step of the character's progression (a choice, a list to pick from).
export const FEATURE_FAMILIES = ['reminder', 'counted', 'progression'] as const
export type FeatureFamily = typeof FEATURE_FAMILIES[number]

// Effects folded into a value that the character view always shows, whatever the preferences.
const COUNTED_EFFECT_TYPES = new Set<Effect['type']>([
  'ability_increase',
  'ability_increase_choice',
  'ability_max_increase',
  'walking_speed',
  'flying_speed',
  'swimming_speed',
  'climbing_speed',
  'burrowing_speed',
  'darkvision',
  'passive_skill_bonus',
  'damage_resistance',
  'damage_immunity',
  'condition_immunity',
  'vulnerability',
  'hp_per_level',
  'skill_proficiency',
  'skill_expertise',
  'saving_throw_proficiency',
  'proficiency',
  'weapon_proficiency',
  'tool_proficiency',
  'language_proficiency',
])

export interface FamilyFeature {
  id: number
  effects?: readonly unknown[] | null
  meta?: { sheetDisplay?: FeatureFamily } | null
}

// Improvements and the spells a subclass adds level by level.
const PROGRESSION_EFFECT_TYPES = new Set<Effect['type']>(['asi_or_feat', 'always_prepared_spell'])

// `meta.sheetDisplay` corrects the features whose text says more than their effects (Mind Shield).
export const featureFamily = (feature: FamilyFeature, choiceCarrierIds: ReadonlySet<number>): FeatureFamily => {
  if (feature.meta?.sheetDisplay) return feature.meta.sheetDisplay
  const effects = (feature.effects ?? []) as Effect[]
  if (choiceCarrierIds.has(feature.id) || effects.some(effect => PROGRESSION_EFFECT_TYPES.has(effect.type))) return 'progression'
  return effects.length && effects.every(effect => COUNTED_EFFECT_TYPES.has(effect.type)) ? 'counted' : 'reminder'
}
