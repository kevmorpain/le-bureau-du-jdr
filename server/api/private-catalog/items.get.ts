import type { ItemType } from '~~/server/db/schema/items'
import { loadItems } from '~~/server/utils/catalogSources'
import { db } from '~~/server/utils/db'
import { getRequestPackIds } from '~~/server/utils/privateCatalog'

export default defineEventHandler(async (event) => {
  const { type, search } = getQuery(event) as { type?: ItemType, search?: string }
  return await loadItems(db, { type, search, packIds: getRequestPackIds(event) })
})
