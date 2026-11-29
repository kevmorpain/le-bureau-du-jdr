import { db } from '~~/server/utils/db'
import { listAccessPacks } from '~~/server/utils/packAccess'

export default defineEventHandler(() => listAccessPacks(db))
