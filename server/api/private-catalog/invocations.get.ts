import { isExtendedRequested, requestedRuleset } from '~~/server/utils/catalogRequest'
import { loadInvocations } from '~~/server/utils/catalogSources'
import { db } from '~~/server/utils/db'
import { getRequestPackIds } from '~~/server/utils/privateCatalog'

export default defineEventHandler(async (event) => {
  return await loadInvocations(db, requestedRuleset(event), isExtendedRequested(event), getRequestPackIds(event))
})
