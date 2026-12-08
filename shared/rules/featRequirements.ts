export interface TakenFeat {
  featureId: number
  /** Character level at which it is taken; `null` for a bonus feat, which counts for all the others. */
  level: number | null
}

/** Ids: `null` when nothing is required, 0 when what is required no longer exists. */
export interface FeatRequirement {
  level: number | null
  speciesId: number | null
  backgroundId: number | null
  featureId: number | null
  /** A background gives it: it cannot be taken. */
  isGiven: boolean
}

export interface FeatTaker {
  level: number
  speciesId: number | null
  backgroundId: number | null
  /** Features held before this feat, those that the background gives included. */
  featureIds: readonly number[]
}

export type UnmetFeatRequirement = 'given' | 'level' | 'species' | 'background' | 'feature'

/** Feats already taken when this one is. */
export const getEarlierFeatIds = (taken: readonly TakenFeat[], { featureId, level }: TakenFeat): number[] => taken
  .filter(other => other.featureId !== featureId && (other.level === null || (level !== null && other.level < level)))
  .map(other => other.featureId)

export function getUnmetFeatRequirement(requirement: FeatRequirement | undefined, taker: FeatTaker): UnmetFeatRequirement | null {
  if (!requirement) return null
  const { level, speciesId, backgroundId, featureId, isGiven } = requirement
  if (isGiven) return 'given'
  if (level !== null && taker.level < level) return 'level'
  if (speciesId !== null && taker.speciesId !== speciesId) return 'species'
  if (backgroundId !== null && taker.backgroundId !== backgroundId) return 'background'
  return featureId !== null && !taker.featureIds.includes(featureId) ? 'feature' : null
}
