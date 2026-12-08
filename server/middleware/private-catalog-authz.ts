import { loadUserPackIds } from '~~/server/utils/contentPacks'
import { db } from '~~/server/utils/db'
import { isPrivateCatalogPath } from '~~/server/utils/privateCatalog'

// Default-deny, for every route under this prefix. The packs are read on each request: a removed access applies to the
// next one. `no-store` does not stop the service worker: its patterns must not match this prefix.
export default defineEventHandler(async (event) => {
  if (!isPrivateCatalogPath(event.path)) return

  setResponseHeader(event, 'Cache-Control', 'no-store')

  const { user } = await requireUserSession(event)
  event.context.packIds = await loadUserPackIds(db, user.id)
})
