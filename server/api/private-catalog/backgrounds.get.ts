import { isExtendedRequested, requestedRuleset } from '~~/server/utils/catalogRequest'
import { loadBackgrounds } from '~~/server/utils/catalogSources'
import { db } from '~~/server/utils/db'
import { getRequestPackIds } from '~~/server/utils/privateCatalog'

export default defineEventHandler(async (event) => {
  return await loadBackgrounds(db, undefined, requestedRuleset(event), isExtendedRequested(event), getRequestPackIds(event))
})
