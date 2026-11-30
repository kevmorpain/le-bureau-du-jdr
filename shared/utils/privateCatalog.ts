import type { Effect } from '../../server/db/schema/effects'
import type { CreatureType } from '../rules/creatureTypes'
import type { FeatRequirement } from '../rules/featRequirements'
import type { Formula } from './formula'

export interface ContentText {
  id: number
  name: string
  description: string | null
}

export interface PrivateClassFeature extends ContentText {
  level: number
  /** Subclass that gives it; `null`: the class itself. */
  subclassId: number | null
}

/** What the public cards have in `app/data/character-builder.ts`, and what only private content needs. */
export interface PrivateCatalogDetails {
  classes: { id: number, description: string | null, features: PrivateClassFeature[], spellPoints: Formula | null }[]
  species: { id: number, description: string | null, size: string, speed: number, traits: ContentText[], effects: Effect[] }[]
  /** Public species included: a private background may ask for a type. */
  creatureTypes: Record<number, CreatureType[] | null>
  /** Feats that each private background gives, and its fixed proficiencies. */
  backgrounds: { id: number, feats: ContentText[], effects: Effect[] }[]
  featRequirements: Record<number, FeatRequirement>
  /** Feature that gives each choice: several choices of one class may be of the same kind. */
  choiceOwnerNames: Record<number, string>
}

export const NO_PRIVATE_DETAILS: PrivateCatalogDetails = {
  classes: [], species: [], creatureTypes: {}, backgrounds: [], featRequirements: {}, choiceOwnerNames: {},
}
