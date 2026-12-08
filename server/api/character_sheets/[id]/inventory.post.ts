import { db, schema } from '~~/server/utils/db'
import { getSheetContentError } from '~~/server/utils/contentPacks'
import { createInventoryEntrySchema } from '~~/shared/utils/item'

export default defineEventHandler(async (event) => {
  const { id } = getRouterParams(event)

  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'ID parameter is required' })
  }

  const body = await readValidatedBody(event, createInventoryEntrySchema.parse)

  const accessError = await getSheetContentError(db, Number(id), { item: [body.itemId] })
  if (accessError) throw createError({ statusCode: 404, statusMessage: accessError })

  const inserted = await db
    .insert(schema.characterInventory)
    .values({
      characterSheetId: Number(id),
      itemId: body.itemId,
      quantity: body.quantity,
      equipped: body.equipped,
      magicBonus: body.magicBonus,
      notes: body.notes ?? null,
    })
    .returning()

  const entry = inserted[0]
  if (!entry) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to create inventory entry' })
  }

  await touchCharacterSheet(event, Number(id))
  setResponseStatus(event, 201)
  return await db.query.characterInventory.findFirst({
    where: eq(schema.characterInventory.id, entry.id),
    with: { item: true },
  })
})
