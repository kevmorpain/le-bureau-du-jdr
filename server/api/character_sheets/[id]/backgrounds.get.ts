import { eq } from 'drizzle-orm'
import { db, schema } from '~~/server/utils/db'
import { loadBackgrounds } from '~~/server/utils/catalogSources'
import { isExtendedRequested } from '~~/server/utils/catalogRequest'

// Public backgrounds, and those of the sheet. The page and the service worker keep this answer: the other private
// backgrounds would stay on the device after their access is removed.
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParams(event).id)
  const sheet = await db.select({ ruleset: schema.characterSheets.ruleset }).from(schema.characterSheets).where(eq(schema.characterSheets.id, id)).get()
  if (!sheet) throw createError({ statusCode: 404, statusMessage: 'Character sheet not found' })
  return await loadBackgrounds(db, id, sheet.ruleset, isExtendedRequested(event))
})
