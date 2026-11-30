import { isExtendedRequested } from '~~/server/utils/catalogRequest'
import { loadSpeciesLineages } from '~~/server/utils/catalogSources'
import { db } from '~~/server/utils/db'
import { getRequestPackIds } from '~~/server/utils/privateCatalog'
import { requireRouteId } from '~~/server/utils/routeId'

export default defineEventHandler(async (event) => {
  const species = await loadSpeciesLineages(db, requireRouteId(event, 'id'), isExtendedRequested(event), getRequestPackIds(event))
  if (!species) throw createError({ statusCode: 404, statusMessage: 'Espèce introuvable' })
  return species
})
