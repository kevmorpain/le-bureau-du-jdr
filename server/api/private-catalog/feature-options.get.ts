import { loadFeatureOptions } from '~~/server/utils/catalogSources'
import { db } from '~~/server/utils/db'
import { getRequestPackIds } from '~~/server/utils/privateCatalog'
import { parseRouteId } from '~~/server/utils/routeId'

export default defineEventHandler(async (event) => {
  const ids = String(getQuery(event).ids ?? '').split(',').flatMap(id => parseRouteId(id) ?? [])
  return ids.length ? await loadFeatureOptions(db, ids, getRequestPackIds(event)) : []
})
