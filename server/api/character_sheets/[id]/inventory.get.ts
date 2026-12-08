import { db, schema } from '~~/server/utils/db'
import { asc, eq, inArray } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  const { id } = getRouterParams(event)

  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'ID parameter is required' })
  }

  const charId = Number(id)

  const sheet = await db
    .select({ id: schema.characterSheets.id })
    .from(schema.characterSheets)
    .where(eq(schema.characterSheets.id, charId))
    .get()
  if (!sheet) throw createError({ statusCode: 404, statusMessage: 'Character sheet not found' })

  const rows = await db
    .select()
    .from(schema.characterInventory)
    .leftJoin(schema.items, eq(schema.characterInventory.itemId, schema.items.id))
    .where(eq(schema.characterInventory.characterSheetId, charId))
    .orderBy(asc(schema.characterInventory.id))

  const itemEffectsRows = rows.length
    ? await db
        .select({ itemId: schema.itemEffects.itemId, effect: schema.effects })
        .from(schema.itemEffects)
        .innerJoin(schema.effects, eq(schema.itemEffects.effectId, schema.effects.id))
        .where(inArray(schema.itemEffects.itemId, db
          .select({ itemId: schema.characterInventory.itemId })
          .from(schema.characterInventory)
          .where(eq(schema.characterInventory.characterSheetId, charId))))
    : []

  const effectsByItem = new Map<number, typeof schema.effects.$inferSelect[]>()
  for (const link of itemEffectsRows) {
    if (!effectsByItem.has(link.itemId)) effectsByItem.set(link.itemId, [])
    effectsByItem.get(link.itemId)!.push(link.effect)
  }

  return rows.map(r => ({
    ...r.character_inventory,
    item: r.items
      ? { ...r.items, effects: effectsByItem.get(r.items.id) ?? [] }
      : null,
  }))
})
