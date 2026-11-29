import { db } from '~~/server/utils/db'
import { requireRouteId } from '~~/server/utils/routeId'
import { loadSheetRollTable } from '~~/server/utils/sheetRollTable'

export default defineEventHandler(async (event) => {
  const table = await loadSheetRollTable(db, requireRouteId(event, 'id'), requireRouteId(event, 'tableId'))
  if (!table) throw createError({ statusCode: 404, statusMessage: 'Table introuvable' })
  return table
})
