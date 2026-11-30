import { db, schema } from '~~/server/utils/db'
import { requireRouteId } from '~~/server/utils/routeId'
import { characterSpellDeleteSchema } from '~~/shared/utils/character_spells'

export default defineEventHandler(async (event) => {
  const characterSheetId = requireRouteId(event, 'id')
  const { spellId } = await getValidatedQuery(event, characterSpellDeleteSchema.parse)

  await db
    .delete(schema.characterSpells)
    .where(
      and(
        eq(schema.characterSpells.characterSheetId, characterSheetId),
        eq(schema.characterSpells.spellId, spellId),
      ),
    )

  await touchCharacterSheet(event, characterSheetId)
  return { success: true }
})
