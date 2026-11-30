import { db } from '~~/server/utils/db'
import { getRequestPackIds, loadPrivateDetails } from '~~/server/utils/privateCatalog'

export default defineEventHandler(async (event) => {
  return await loadPrivateDetails(db, getRequestPackIds(event))
})
