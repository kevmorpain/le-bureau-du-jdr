import { db } from '~~/server/utils/db'
import { canUserManageAccess, isAccessApiPath } from '~~/server/utils/packAccess'

// Default-deny: every `/api/access/**` route is for admins, including the ones added later.
export default defineEventHandler(async (event) => {
  if (!isAccessApiPath(event.path)) return

  // The responses hold emails.
  setResponseHeader(event, 'Cache-Control', 'no-store')

  const { user } = await requireUserSession(event)
  if (!await canUserManageAccess(db, user.id)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
})
