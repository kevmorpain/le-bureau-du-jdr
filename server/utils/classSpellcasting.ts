import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { Db } from '~~/server/utils/db'
import { resolveClassSpellcasting, type ClassSpellcasting } from '~~/shared/rules/classSpellcasting'

export const spellcastingClassColumns = {
  id: schema.classes.id,
  name: schema.classes.name,
  ruleset: schema.classes.ruleset,
  spellcastingType: schema.classes.spellcastingType,
  spellcastingAbility: schema.classes.spellcastingAbility,
  spellRules: schema.classes.spellRules,
}

export type SpellcastingClass = Pick<typeof schema.classes.$inferSelect, keyof typeof spellcastingClassColumns>

export interface LoadedSpellcasting extends ClassSpellcasting {
  /** Class whose list gives the spells; `null`: it was not found. */
  listClassId: number | null
}

const findListClassId = async (db: Db, name: string, ruleset: SpellcastingClass['ruleset'], packId: number | null): Promise<number | null> => {
  const rows = await db
    .select({ id: schema.classes.id, packId: schema.classes.packId })
    .from(schema.classes)
    .where(and(
      eq(schema.classes.name, name),
      eq(schema.classes.ruleset, ruleset),
      packId == null ? isNull(schema.classes.packId) : or(eq(schema.classes.packId, packId), isNull(schema.classes.packId)),
    ))
  return (rows.find(row => row.packId === packId) ?? rows[0])?.id ?? null
}

const loadSubclassRows = async (db: Db, ids: Array<number | null | undefined>) => {
  const wanted = [...new Set(ids.filter((id): id is number => id != null))]
  if (!wanted.length) return []
  return await db
    .select({
      id: schema.subclasses.id,
      classId: schema.subclasses.classId,
      packId: schema.subclasses.packId,
      spellcastingAbility: schema.subclasses.spellcastingAbility,
      spellRules: schema.subclasses.spellRules,
    })
    .from(schema.subclasses)
    .where(inArray(schema.subclasses.id, wanted))
}

/** Spellcasting of each class with its subclass, in the same order. A subclass of another class is ignored. */
export async function loadSpellcastings(
  db: Db,
  owners: Array<{ cls: SpellcastingClass, subclassId?: number | null }>,
): Promise<ClassSpellcasting[]> {
  const subclasses = await loadSubclassRows(db, owners.map(owner => owner.subclassId))
  return owners.map(({ cls, subclassId }) =>
    resolveClassSpellcasting(cls, subclasses.find(sub => sub.id === subclassId && sub.classId === cls.id)))
}

export async function loadSpellcasting(db: Db, cls: SpellcastingClass, subclassId?: number | null): Promise<LoadedSpellcasting> {
  const subclass = (await loadSubclassRows(db, [subclassId])).find(sub => sub.classId === cls.id)
  const spellcasting = resolveClassSpellcasting(cls, subclass)
  return {
    ...spellcasting,
    listClassId: spellcasting.listClassName == null
      ? cls.id
      : await findListClassId(db, spellcasting.listClassName, cls.ruleset, subclass?.packId ?? null),
  }
}
