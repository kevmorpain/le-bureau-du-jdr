import { db } from '~~/server/utils/db'
import { CharacterValidationError } from '~~/server/utils/characterCreate'
import { optionSwapSchema, swapOption } from '~~/server/utils/optionSwap'
import { requireRouteId } from '~~/server/utils/routeId'

export default defineEventHandler(async (event) => {
  const characterSheetId = requireRouteId(event, 'id')
  const result = await readValidatedBody(event, optionSwapSchema.safeParse)
  if (!result.success) throw createError({ statusCode: 422, data: result.error })

  try {
    await swapOption(db, characterSheetId, result.data)
  } catch (e) {
    if (e instanceof CharacterValidationError) throw createError({ statusCode: 422, statusMessage: e.message })
    throw e
  }
  await touchCharacterSheet(event, characterSheetId)
  return { success: true }
})
