import { db } from '~~/server/utils/db'
import { canUserManageAccess } from '~~/server/utils/packAccess'

// Only decides whether the link shows up: the `access-authz` middleware is what protects the data.
export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  return { canManageAccess: await canUserManageAccess(db, user.id) }
})
