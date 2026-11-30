import { db } from '~~/server/utils/db'
import { requireRouteId } from '~~/server/utils/routeId'
import { saveSpellUse, spellUseSchema } from '~~/server/utils/spellUses'

export default defineEventHandler(async (event) => {
  const characterSheetId = requireRouteId(event, 'id')
  await saveSpellUse(db, characterSheetId, await readValidatedBody(event, spellUseSchema.parse))
  await touchCharacterSheet(event, characterSheetId)
  return { success: true }
})
