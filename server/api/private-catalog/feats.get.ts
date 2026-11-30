import { isExtendedRequested, requestedRuleset } from '~~/server/utils/catalogRequest'
import { loadFeats } from '~~/server/utils/catalogSources'
import { db } from '~~/server/utils/db'
import { getRequestPackIds } from '~~/server/utils/privateCatalog'

export default defineEventHandler(async (event) => {
  return await loadFeats(db, requestedRuleset(event), isExtendedRequested(event), getRequestPackIds(event))
})
