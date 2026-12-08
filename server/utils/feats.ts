import { and, inArray, sql, type SQL } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { Db } from '~~/server/utils/db'
import { loadBackgroundFeatureIds } from '~~/server/utils/sheetFeatures'
import { getEarlierFeatIds, getUnmetFeatRequirement, type FeatRequirement, type TakenFeat } from '~~/shared/rules/featRequirements'

export type { TakenFeat } from '~~/shared/rules/featRequirements'

interface FeatOwner {
  speciesId: number | null
  backgroundId: number | null
  level: number
  /** Features already on the sheet. */
  heldIds: readonly number[]
}

interface KeyedRow { id: number, packId: number | null, contentKey: string | null }

type KeyedTable = typeof schema.characterSpecies | typeof schema.backgrounds | typeof schema.features

/** The keys of the prerequisites name elements of the pack of the feat. */
export async function loadFeatRequirements(db: Db, isWanted: SQL): Promise<Map<number, FeatRequirement & { name: string }>> {
  const rows = await db
    .select({
      id: schema.features.id,
      name: schema.features.name,
      packId: schema.features.packId,
      levelRequired: schema.features.levelRequired,
      prerequisites: schema.features.prerequisites,
    })
    .from(schema.features)
    .where(isWanted)
  if (!rows.length) return new Map()

  const given = await db
    .select({ id: schema.backgroundFeatures.featureId })
    .from(schema.backgroundFeatures)
    .where(inArray(schema.backgroundFeatures.featureId, db.select({ id: schema.features.id }).from(schema.features).where(isWanted)))
  const givenIds = new Set(given.map(row => row.id))

  const packIds = [...new Set(rows.flatMap(row => row.packId ?? []))]
  const loadKeyed = async (table: KeyedTable, keys: string[]): Promise<KeyedRow[]> => keys.length
    ? db
        .select({ id: table.id, packId: table.packId, contentKey: table.contentKey })
        .from(table)
        .where(and(inArray(table.packId, packIds), sql`${table.contentKey} IN (SELECT value FROM json_each(${JSON.stringify(keys)}))`))
    : []
  const species = await loadKeyed(schema.characterSpecies, rows.flatMap(row => row.prerequisites?.requiredSpeciesKey ?? []))
  const backgrounds = await loadKeyed(schema.backgrounds, rows.flatMap(row => row.prerequisites?.requiredBackgroundKey ?? []))
  const features = await loadKeyed(schema.features, rows.flatMap(row => row.prerequisites?.requiredFeatureKey ?? []))

  const findId = (keyed: KeyedRow[], packId: number | null, key: string | undefined): number | null =>
    key === undefined ? null : keyed.find(row => row.packId === packId && row.contentKey === key)?.id ?? 0

  return new Map(rows.map(({ id, name, packId, levelRequired, prerequisites }) => [id, {
    name,
    level: levelRequired,
    speciesId: findId(species, packId, prerequisites?.requiredSpeciesKey),
    backgroundId: findId(backgrounds, packId, prerequisites?.requiredBackgroundKey),
    featureId: findId(features, packId, prerequisites?.requiredFeatureKey),
    isGiven: givenIds.has(id),
  }]))
}

/**
 * Error for the first feat whose level, species, background or feat is missing. The other prerequisites stay with the
 * interface and the game master. A feat given by a background cannot be taken otherwise.
 */
export async function getFeatError(db: Db, taken: readonly TakenFeat[], owner: FeatOwner): Promise<string | null> {
  if (!taken.length) return null
  const requirements = await loadFeatRequirements(db, inArray(schema.features.id, taken.map(feat => feat.featureId)))
  const heldIds = [...owner.heldIds, ...await loadBackgroundFeatureIds(db, owner.backgroundId)]

  for (const feat of taken) {
    const requirement = requirements.get(feat.featureId)
    const unmet = getUnmetFeatRequirement(requirement, {
      level: feat.level ?? owner.level,
      speciesId: owner.speciesId,
      backgroundId: owner.backgroundId,
      featureIds: [...heldIds, ...getEarlierFeatIds(taken, feat)],
    })
    if (!requirement || !unmet) continue
    if (unmet === 'given') return `Le don « ${requirement.name} » ne s'obtient que par son historique.`
    if (unmet === 'level') return `Le don « ${requirement.name} » demande le niveau ${requirement.level}.`
    return `Les prérequis du don « ${requirement.name} » ne sont pas remplis.`
  }
  return null
}
