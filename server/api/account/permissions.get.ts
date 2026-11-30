import { loadUserPackIds } from '~~/server/utils/contentPacks'
import { db } from '~~/server/utils/db'
import { canUserManageAccess } from '~~/server/utils/packAccess'

// Only decides what the interface asks for: the `access-authz` and `private-catalog-authz` middlewares are what
// protects the data.
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const { user } = await requireUserSession(event)
  return {
    canManageAccess: await canUserManageAccess(db, user.id),
    hasPrivateContent: (await loadUserPackIds(db, user.id)).length > 0,
  }
})
