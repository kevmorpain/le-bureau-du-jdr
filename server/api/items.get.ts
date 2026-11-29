import { db, schema } from '~~/server/utils/db'
import { like, eq, and } from 'drizzle-orm'
import { isAccessible, PUBLIC_ONLY } from '~~/server/utils/contentPacks'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const type = query.type as string | undefined
  const search = query.search as string | undefined

  const conditions = [isAccessible(schema.items.packId, PUBLIC_ONLY)]

  if (type) {
    conditions.push(eq(schema.items.itemType, type as 'weapon' | 'armor' | 'equipment' | 'tool'))
  }

  if (search) {
    conditions.push(like(schema.items.name, `%${search}%`))
  }

  return await db.query.items.findMany({
    where: and(...conditions),
    orderBy: (items, { asc }) => [asc(items.itemType), asc(items.name)],
  })
})
