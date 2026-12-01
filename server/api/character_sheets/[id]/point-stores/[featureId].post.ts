import { CharacterValidationError } from '~~/server/utils/characterCreate'
import { db } from '~~/server/utils/db'
import { createStoreItem } from '~~/server/utils/pointStore'
import { requireRouteId } from '~~/server/utils/routeId'
import { createStoreItemSchema } from '~~/shared/utils/item'

export default defineEventHandler(async (event) => {
  const characterSheetId = requireRouteId(event, 'id')
  const featureId = requireRouteId(event, 'featureId')
  const result = await readValidatedBody(event, createStoreItemSchema.safeParse)
  if (!result.success) throw createError({ statusCode: 422, data: result.error })

  try {
    await createStoreItem(db, characterSheetId, featureId, result.data.itemId)
  } catch (e) {
    if (e instanceof CharacterValidationError) throw createError({ statusCode: 404, statusMessage: e.message })
    throw e
  }
  await touchCharacterSheet(event, characterSheetId)
  return { success: true }
})
