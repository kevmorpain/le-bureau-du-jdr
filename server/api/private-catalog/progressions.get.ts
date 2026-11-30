import { buildCatalog } from '~~/server/utils/catalog'
import { isExtendedRequested } from '~~/server/utils/catalogRequest'
import { db } from '~~/server/utils/db'
import { getRequestPackIds } from '~~/server/utils/privateCatalog'

export default defineEventHandler(async (event) => {
  const packIds = getRequestPackIds(event)
  return await buildCatalog(db, { extended: isExtendedRequested(event), featIds: packIds.length ? 'all' : [], packIds })
})
