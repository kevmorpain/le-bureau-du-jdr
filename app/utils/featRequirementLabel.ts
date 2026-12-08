import type { FeatRequirement, UnmetFeatRequirement } from '~~/shared/rules/featRequirements'

export interface RequiredContent {
  key: string
  params?: Record<string, string | number>
}

/** Translation that tells the player what a feat still needs. */
export function getFeatRequirementLabel(unmet: UnmetFeatRequirement, requirement: FeatRequirement): RequiredContent {
  return unmet === 'level'
    ? { key: 'private_content.feat_needs.level', params: { level: requirement.level! } }
    : { key: `private_content.feat_needs.${unmet}` }
}
