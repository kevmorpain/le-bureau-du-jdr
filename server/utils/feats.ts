import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { FeaturePrerequisite } from '~~/server/db/schema/features'
import type { Db } from '~~/server/utils/db'
import { loadBackgroundFeatureIds } from '~~/server/utils/sheetFeatures'

export interface TakenFeat {
  featureId: number
  /** Character level at which it is taken; `null` for a bonus feat, which counts for all the others. */
  level: number | null
}

interface FeatOwner {
  speciesId: number | null
  backgroundId: number | null
  level: number
  /** Features already on the sheet. */
  heldIds: readonly number[]
}

type KeyedRow = { packId: number | null, contentKey: string | null }

const matches = (row: KeyedRow | undefined, packId: number | null, key: string | undefined): boolean =>
  key === undefined || (!!row && row.packId === packId && row.contentKey === key)

/**
 * Error for the first feat whose level, species, background or feat is missing. The other prerequisites stay with the
 * interface and the game master. A feat given by a background cannot be taken otherwise.
 */
export async function getFeatError(db: Db, taken: readonly TakenFeat[], owner: FeatOwner): Promise<string | null> {
  if (!taken.length) return null
  const takenIds = taken.map(feat => feat.featureId)
  const heldIds = [...owner.heldIds, ...await loadBackgroundFeatureIds(db, owner.backgroundId)]
  const rows = await db
    .select({
      id: schema.features.id,
      name: schema.features.name,
      packId: schema.features.packId,
      contentKey: schema.features.contentKey,
      levelRequired: schema.features.levelRequired,
      prerequisites: schema.features.prerequisites,
    })
    .from(schema.features)
    .where(inArray(schema.features.id, takenIds))
  const given = await db
    .select({ id: schema.backgroundFeatures.featureId })
    .from(schema.backgroundFeatures)
    .where(inArray(schema.backgroundFeatures.featureId, takenIds))
  const keyed = await db
    .select({ id: schema.features.id, packId: schema.features.packId, contentKey: schema.features.contentKey })
    .from(schema.features)
    .where(and(
      isNotNull(schema.features.contentKey),
      inArray(schema.features.packId, [...new Set(rows.flatMap(row => row.packId ?? []))]),
    ))
  const [species] = owner.speciesId === null
    ? []
    : await db.select().from(schema.characterSpecies).where(eq(schema.characterSpecies.id, owner.speciesId))
  const [background] = owner.backgroundId === null
    ? []
    : await db.select().from(schema.backgrounds).where(eq(schema.backgrounds.id, owner.backgroundId))

  for (const { featureId, level } of taken) {
    const feat = rows.find(row => row.id === featureId)
    if (!feat) continue
    if (given.some(row => row.id === featureId)) return `Le don « ${feat.name} » ne s'obtient que par son historique.`
    const reached = level ?? owner.level
    if (feat.levelRequired !== null && reached < feat.levelRequired) return `Le don « ${feat.name} » demande le niveau ${feat.levelRequired}.`

    const { requiredSpeciesKey, requiredBackgroundKey, requiredFeatureKey }: FeaturePrerequisite = feat.prerequisites ?? {}
    const earlier = taken.filter(other => other.featureId !== featureId && (other.level === null || (level !== null && other.level < level)))
    const held = new Set([...heldIds, ...earlier.map(other => other.featureId)])
    const hasFeature = requiredFeatureKey === undefined
      || keyed.some(row => held.has(row.id) && matches(row, feat.packId, requiredFeatureKey))
    if (!matches(species, feat.packId, requiredSpeciesKey) || !matches(background, feat.packId, requiredBackgroundKey) || !hasFeature) {
      return `Les prérequis du don « ${feat.name} » ne sont pas remplis.`
    }
  }
  return null
}
