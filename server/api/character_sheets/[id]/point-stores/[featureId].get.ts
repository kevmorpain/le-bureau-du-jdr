import { CharacterValidationError } from '~~/server/utils/characterCreate'
import { db } from '~~/server/utils/db'
import { loadStoreItems } from '~~/server/utils/pointStore'
import { requireRouteId } from '~~/server/utils/routeId'

export default defineEventHandler(async (event) => {
  const characterSheetId = requireRouteId(event, 'id')
  const featureId = requireRouteId(event, 'featureId')

  try {
    return await loadStoreItems(db, characterSheetId, featureId)
  } catch (e) {
    if (e instanceof CharacterValidationError) throw createError({ statusCode: 404, statusMessage: e.message })
    throw e
  }
})
