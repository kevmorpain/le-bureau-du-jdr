import { db, schema } from '~~/server/utils/db'
import { getSheetUpdateError } from '~~/server/utils/contentPacks'
import { getMulticlassError } from '~~/server/utils/multiclass'
import { sql, eq, and, notInArray } from 'drizzle-orm'
import { updateCharacterSheetSchema } from '~~/shared/utils/character_sheet'

export default defineEventHandler(async (event) => {
  const { id } = getRouterParams(event)
  const characterSheetId = Number(id)

  const result = await readValidatedBody(event, updateCharacterSheetSchema.safeParse)

  if (!result.success) {
    throw createError({ statusCode: 422, data: result.error })
  }

  const accessError = await getSheetUpdateError(db, characterSheetId, result.data)
  if (accessError) throw createError({ statusCode: 404, statusMessage: accessError })

  const multiclassError = await getMulticlassError(db, characterSheetId, [...new Set((result.data.classes ?? []).map(cls => cls.classId))])
  if (multiclassError) throw createError({ statusCode: 422, statusMessage: multiclassError })

  const { classes, ...fields } = result.data
  const updates = Object.fromEntries(
    Object.entries(fields).filter(([_, v]) => v !== undefined),
  )

  try {
    const updated = await db
      .update(schema.characterSheets)
      .set({ ...updates, updatedAt: stampSheetVersion(event) })
      .where(eq(schema.characterSheets.id, characterSheetId))
      .returning()

    if (classes?.length) {
      await db
        .insert(schema.characterClasses)
        .values(classes.map(cls => ({
          characterSheetId,
          classId: cls.classId,
          level: cls.level,
          isMain: cls.isMain,
          subclassId: cls.subclassId ?? null,
        })))
        .onConflictDoUpdate({
          target: [schema.characterClasses.characterSheetId, schema.characterClasses.classId],
          set: {
            level: sql`excluded.level`,
            isMain: sql`excluded.is_main`,
            subclassId: sql`excluded.subclass_id`,
          },
        })

      await db
        .delete(schema.characterClasses)
        .where(
          and(
            eq(schema.characterClasses.characterSheetId, characterSheetId),
            notInArray(schema.characterClasses.classId, classes.map(cls => cls.classId)),
          ),
        )
    }

    return updated
  } catch (e) {
    const cause = e instanceof Error ? (e.cause as Error | undefined) : undefined
    const message = e instanceof Error ? e.message : ''
    const causeMessage = cause?.message ?? ''
    console.error('[PUT character_sheet] DB error:', message, '| cause:', causeMessage)
    if (message.includes('FOREIGN KEY') || causeMessage.includes('FOREIGN KEY')) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid speciesId or classId' })
    }
    throw createError({ statusCode: 500, statusMessage: 'Database error' })
  }
})
