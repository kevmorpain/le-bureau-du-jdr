import { db } from '~~/server/utils/db'
import { grantPackAccess, type GrantError } from '~~/server/utils/packAccess'
import { requireRouteId } from '~~/server/utils/routeId'
import { grantPackAccessSchema } from '~~/shared/utils/packAccess'

const NOT_FOUND_MESSAGES: Record<GrantError, string> = { unknownPack: 'Pack not found', unknownUser: 'User not found' }

export default defineEventHandler(async (event) => {
  const packId = requireRouteId(event, 'packId')

  const result = await readValidatedBody(event, grantPackAccessSchema.safeParse)
  if (!result.success) throw createError({ statusCode: 422, data: result.error })

  const error = await grantPackAccess(db, packId, result.data.userId)
  if (error) throw createError({ statusCode: 404, statusMessage: NOT_FOUND_MESSAGES[error] })

  return { success: true }
})
