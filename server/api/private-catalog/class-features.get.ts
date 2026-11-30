import { requestedRuleset } from '~~/server/utils/catalogRequest'
import { loadClassFeatures } from '~~/server/utils/catalogSources'
import { db } from '~~/server/utils/db'
import { getRequestPackIds } from '~~/server/utils/privateCatalog'

export default defineEventHandler(async (event) => {
  return await loadClassFeatures(db, requestedRuleset(event), getRequestPackIds(event))
})
