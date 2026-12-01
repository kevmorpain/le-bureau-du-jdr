import { and, eq, inArray, isNull } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { CharacterValidationError } from '~~/server/utils/characterCreate'
import { loadSheetRelations } from '~~/server/utils/characterSheetLoader'
import { getSheetContentError } from '~~/server/utils/contentPacks'
import type { Db } from '~~/server/utils/db'
import { isFeatureUnlocked, resourceFeaturesOf } from '~~/shared/rules/classResources'

/** Objects that a feature of the sheet can create, in the order of the pack. */
export async function loadStoreItems(db: Db, characterSheetId: number, featureId: number) {
  const notFound = () => new CharacterValidationError(`Contenu introuvable (id=${featureId}).`)
  if (await getSheetContentError(db, characterSheetId, { feature: [featureId] })) throw notFound()

  const sheet = await loadSheetRelations(db, characterSheetId)
  const feature = resourceFeaturesOf(sheet?.features ?? []).find(({ id }) => id === featureId)
  const keys: string[] | undefined = feature?.meta?.pointStore?.items
  if (!feature || !keys || !isFeatureUnlocked(feature, sheet.classes)) throw notFound()

  const packId = db.select({ id: schema.features.packId }).from(schema.features).where(eq(schema.features.id, featureId))
  const { id, name, description, contentKey } = schema.items
  const rows = await db
    .select({ id, name, description, contentKey })
    .from(schema.items)
    .where(and(inArray(schema.items.packId, packId), isNull(schema.items.deletedAt)))
  return keys.flatMap(key => rows
    .filter(row => row.contentKey === key)
    .map(row => ({ id: row.id, name: row.name, description: row.description })))
}

/** The new object replaces the one in use, which stays in the inventory, and starts empty. */
export async function createStoreItem(db: Db, characterSheetId: number, featureId: number, itemId: number): Promise<void> {
  const items = await loadStoreItems(db, characterSheetId, featureId)
  if (!items.some(({ id }) => id === itemId)) throw new CharacterValidationError(`Contenu introuvable (id=${itemId}).`)

  const { characterInventory, characterFeatures } = schema
  // The old object goes first: the unique index allows only one.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (db as any).batch([
    db.update(characterInventory)
      .set({ storeFeatureId: null, equipped: false })
      .where(and(eq(characterInventory.characterSheetId, characterSheetId), eq(characterInventory.storeFeatureId, featureId))),
    db.insert(characterFeatures)
      .values({ characterSheetId, featureId, currentUses: 0 })
      .onConflictDoUpdate({ target: [characterFeatures.characterSheetId, characterFeatures.featureId], set: { currentUses: 0 } }),
    db.insert(characterInventory).values({ characterSheetId, itemId, equipped: true, storeFeatureId: featureId }),
  ])
}
