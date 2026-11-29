import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { CharacterFeatureSource } from '~~/server/db/schema/character_features'
import type { FeatureType } from '~~/server/db/schema/features'
import type { Db } from '~~/server/utils/db'

type Feature = typeof schema.features.$inferSelect
type FeatureEffects = { effect: typeof schema.effects.$inferSelect }[]
type SheetFeature = typeof schema.characterFeatures.$inferSelect & { feature: Feature & { featureEffects: FeatureEffects } }
type SpeciesTrait = { feature?: (Feature & { featureEffects?: FeatureEffects }) | null }

const TRAIT_TYPES: readonly FeatureType[] = ['species_trait', 'lineage_feature']
const BACKGROUND_TYPES: FeatureType[] = ['feat', 'background_feature']

const toRow = (characterSheetId: number, feature: SheetFeature['feature'], source: CharacterFeatureSource): SheetFeature => ({
  characterSheetId, featureId: feature.id, currentUses: 0, active: false, source, classLevel: null, choices: null, feature,
})

/** Features that the background gives by itself; its options, which have a tag, are picked. */
export async function loadBackgroundFeatureIds(db: Db, backgroundId: number | null): Promise<number[]> {
  if (backgroundId === null) return []
  const rows = await db
    .select({ id: schema.features.id })
    .from(schema.backgroundFeatures)
    .innerJoin(schema.features, eq(schema.features.id, schema.backgroundFeatures.featureId))
    .where(and(
      eq(schema.backgroundFeatures.backgroundId, backgroundId),
      inArray(schema.features.featureType, BACKGROUND_TYPES),
      isNull(schema.features.tag),
    ))
  return rows.map(row => row.id)
}

async function loadBackgroundLinks(db: Db, characterSheetId: number, backgroundId: number | null) {
  const stored = db
    .select({ id: schema.characterFeatures.featureId })
    .from(schema.characterFeatures)
    .where(eq(schema.characterFeatures.characterSheetId, characterSheetId))
  return db
    .select({ backgroundId: schema.backgroundFeatures.backgroundId, feature: schema.features })
    .from(schema.backgroundFeatures)
    .innerJoin(schema.features, eq(schema.features.id, schema.backgroundFeatures.featureId))
    .where(and(
      inArray(schema.features.featureType, BACKGROUND_TYPES),
      or(
        backgroundId === null ? undefined : eq(schema.backgroundFeatures.backgroundId, backgroundId),
        inArray(schema.backgroundFeatures.featureId, stored),
      ),
    ))
}

async function loadEffects(db: Db, featureIds: number[]): Promise<Map<number, FeatureEffects>> {
  const byFeature = new Map<number, FeatureEffects>()
  if (!featureIds.length) return byFeature
  const rows = await db
    .select({ featureId: schema.featureEffects.featureId, effect: schema.effects })
    .from(schema.featureEffects)
    .innerJoin(schema.effects, eq(schema.effects.id, schema.featureEffects.effectId))
    .where(inArray(schema.featureEffects.featureId, featureIds))
  for (const { featureId, effect } of rows) byFeature.set(featureId, [...byFeature.get(featureId) ?? [], { effect }])
  return byFeature
}

/**
 * Features of the sheet with those its species and background give. These are derived: a stored row only holds their
 * uses, and no longer counts once the species or the background has changed.
 */
export async function deriveSheetFeatures(
  db: Db,
  sheet: { id: number, backgroundId: number | null, features: SheetFeature[] },
  speciesTraits: readonly SpeciesTrait[],
): Promise<SheetFeature[]> {
  const links = await loadBackgroundLinks(db, sheet.id, sheet.backgroundId)
  const ownIds = new Set(links.filter(link => link.backgroundId === sheet.backgroundId).map(link => link.feature.id))
  const otherIds = new Set(links.map(link => link.feature.id).filter(id => !ownIds.has(id)))

  const kept = sheet.features.filter(({ feature }) => !TRAIT_TYPES.includes(feature.featureType) && !otherIds.has(feature.id))
  const keptIds = new Set(kept.map(row => row.featureId))
  const given = links.filter(({ feature }) => ownIds.has(feature.id) && feature.tag === null && !keptIds.has(feature.id))
  const effects = await loadEffects(db, given.map(({ feature }) => feature.id))

  // Their effects are read with the species: here they would apply twice.
  const counted = speciesTraits.flatMap(({ feature }) => feature?.maxUsesFormula ? [{ ...feature, featureEffects: [] }] : [])
  return [
    ...kept.map(row => (ownIds.has(row.featureId) ? { ...row, source: 'background' as const } : row)),
    ...given.map(({ feature }) => toRow(sheet.id, { ...feature, featureEffects: effects.get(feature.id) ?? [] }, 'background')),
    ...counted.map((feature) => {
      const stored = sheet.features.find(row => row.featureId === feature.id)
      return stored ? { ...stored, source: 'species' as const, feature } : toRow(sheet.id, feature, 'species')
    }),
  ]
}
