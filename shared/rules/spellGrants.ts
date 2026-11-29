import type { AbilityKey } from './abilities'

/** How a feature of the sheet gives a spell. */
export interface SpellGrant {
  featureId: number
  name: string
  /** The best one is used. */
  abilities: AbilityKey[]
  /** Level at which the uses of the feature cast the spell; `null`: the feature only gives it. */
  castLevel: number | null
}

export const getBestAbility = (
  abilities: readonly AbilityKey[],
  modifiers: Partial<Record<string, number>>,
): AbilityKey | null =>
  abilities.reduce<AbilityKey | null>((best, ability) =>
    best === null || (modifiers[ability] ?? 0) > (modifiers[best] ?? 0) ? ability : best, null)
