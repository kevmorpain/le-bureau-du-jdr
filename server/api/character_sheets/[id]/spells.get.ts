import { db, schema } from '~~/server/utils/db'
import { loadSheetSpells } from '~~/server/utils/sheetSpells'

export default defineEventHandler(async (event) => {
  const { id } = getRouterParams(event)

  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'ID parameter is required' })
  }

  const sheet = await db.query.characterSheets.findFirst({
    where: eq(schema.characterSheets.id, Number(id)),
    columns: { id: true },
  })
  if (!sheet) throw createError({ statusCode: 404, statusMessage: 'Character sheet not found' })

  return loadSheetSpells(db, sheet.id)
})
