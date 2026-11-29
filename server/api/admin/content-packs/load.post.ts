import { loadContentPack } from '~~/server/utils/contentPackLoader'
import { handlePackRequest } from '~~/server/utils/contentPackRequest'
import { db } from '~~/server/utils/db'

export default defineEventHandler(event =>
  handlePackRequest(event, ({ payload, digest = '', createPack = false, allowRemovals = false }) =>
    loadContentPack(db, payload, { digest, createPack, allowRemovals })))
