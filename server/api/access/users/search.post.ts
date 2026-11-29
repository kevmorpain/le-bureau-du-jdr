import { db } from '~~/server/utils/db'
import { searchUsers } from '~~/server/utils/packAccess'
import { userSearchSchema } from '~~/shared/utils/packAccess'

// POST for a read: in a query string, the searched email would end up in the request logs.
export default defineEventHandler(async (event) => {
  const result = await readValidatedBody(event, userSearchSchema.safeParse)
  if (!result.success) throw createError({ statusCode: 422, data: result.error })

  return await searchUsers(db, result.data.query)
})
