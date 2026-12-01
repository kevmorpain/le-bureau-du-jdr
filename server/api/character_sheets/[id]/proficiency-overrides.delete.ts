import { db, schema } from '~~/server/utils/db'
import { requireRouteId } from '~~/server/utils/routeId'
import { proficiencyOverrideDeleteSchema } from '~~/shared/utils/proficiency_overrides'

export default defineEventHandler(async (event) => {
  const characterSheetId = requireRouteId(event, 'id')
  const result = await getValidatedQuery(event, proficiencyOverrideDeleteSchema.safeParse)
  if (!result.success) {
    throw createError({ statusCode: 422, data: result.error })
  }
  const { proficiencyType, value } = result.data

  await db
    .delete(schema.characterProficiencyOverrides)
    .where(
      and(
        eq(schema.characterProficiencyOverrides.characterSheetId, characterSheetId),
        eq(schema.characterProficiencyOverrides.proficiencyType, proficiencyType),
        eq(schema.characterProficiencyOverrides.value, value),
      ),
    )

  await touchCharacterSheet(event, characterSheetId)
  return { success: true }
})
