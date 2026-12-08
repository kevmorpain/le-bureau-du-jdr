import { eq, inArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { Db } from '~~/server/utils/db'
import { canCombineClasses } from '~~/shared/rules/multiclass'

/**
 * Error when a class is added to a sheet that cannot combine it with the others. A save that adds none is accepted: the
 * client sends its classes each time, and a refusal would block its offline queue.
 */
export async function getMulticlassError(db: Db, characterSheetId: number, classIds: readonly number[]): Promise<string | null> {
  if (classIds.length < 2) return null
  const held = await db
    .select({ classId: schema.characterClasses.classId })
    .from(schema.characterClasses)
    .where(eq(schema.characterClasses.characterSheetId, characterSheetId))
  const heldIds = new Set(held.map(cls => cls.classId))
  if (classIds.every(id => heldIds.has(id))) return null

  const classes = await db
    .select({ allowsMulticlass: schema.classes.allowsMulticlass })
    .from(schema.classes)
    .where(inArray(schema.classes.id, [...classIds]))
  return canCombineClasses(classes) ? null : 'Une de ces classes ne permet pas le multiclassage.'
}
