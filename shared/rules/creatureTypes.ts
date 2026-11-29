import { z } from 'zod'

// Only the types that a rule or a species needs so far.
export const CREATURE_TYPES = ['humanoid', 'fey'] as const

export type CreatureType = (typeof CREATURE_TYPES)[number]

export const creatureTypeEnum = z.enum(CREATURE_TYPES)

/** `isExcluded`: the character must not be of this type. */
export const backgroundPrerequisiteSchema = z.object({
  creatureType: creatureTypeEnum,
  isExcluded: z.boolean(),
}).strict()

export type BackgroundPrerequisite = z.infer<typeof backgroundPrerequisiteSchema>

/** `null` when the type of the species is not known: nothing to warn about. */
export const meetsBackgroundPrerequisite = (
  prerequisite: BackgroundPrerequisite | null | undefined,
  creatureTypes: readonly CreatureType[] | null | undefined,
): boolean | null => {
  if (!prerequisite) return true
  if (!creatureTypes) return null
  return creatureTypes.includes(prerequisite.creatureType) !== prerequisite.isExcluded
}
