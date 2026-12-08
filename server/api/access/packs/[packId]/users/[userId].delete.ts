import { db } from '~~/server/utils/db'
import { revokePackAccess } from '~~/server/utils/packAccess'
import { requireRouteId } from '~~/server/utils/routeId'

export default defineEventHandler(async (event) => {
  await revokePackAccess(db, requireRouteId(event, 'packId'), requireRouteId(event, 'userId'))

  return { success: true }
})
