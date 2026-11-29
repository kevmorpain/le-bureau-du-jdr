import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { Db } from '~~/server/utils/db'
import { getActiveSubclass, resolveClassSpellcasting, type ClassSpellcasting } from '~~/shared/rules/classSpellcasting'

export const spellcastingClassColumns = {
  id: schema.classes.id,
  name: schema.classes.name,
  ruleset: schema.classes.ruleset,
  spellcastingType: schema.classes.spellcastingType,
  spellcastingAbility: schema.classes.spellcastingAbility,
  spellRules: schema.classes.spellRules,
  subclassLevel: schema.classes.subclassLevel,
}

export type SpellcastingClass = Pick<typeof schema.classes.$inferSelect, keyof typeof spellcastingClassColumns>

export interface SpellcastingOwner {
  cls: SpellcastingClass
  subclassId?: number | null
  /** Level in the class. */
  level: number
}

export interface LoadedSpellcasting extends ClassSpellcasting {
  /** Class whose list gives the spells; `null`: it was not found. */
  listClassId: number | null
  /** Active subclass, which may add spells to that list. */
  listSubclassId: number | null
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

// In the same order. A subclass of another class is ignored, and so is one whose level is not reached.
const loadActiveSubclasses = async (db: Db, owners: SpellcastingOwner[]) => {
  const wanted = [...new Set(owners.flatMap(owner => owner.subclassId ?? []))]
  if (!wanted.length) return owners.map(() => null)
  const rows = await db
    .select({
      id: schema.subclasses.id,
      classId: schema.subclasses.classId,
      packId: schema.subclasses.packId,
      spellcastingAbility: schema.subclasses.spellcastingAbility,
      spellRules: schema.subclasses.spellRules,
    })
    .from(schema.subclasses)
    .where(inArray(schema.subclasses.id, wanted))
  return owners.map(({ cls, subclassId, level }) =>
    getActiveSubclass(cls, rows.find(row => row.id === subclassId && row.classId === cls.id), level))
}

/** Spellcasting of each class with its subclass, in the same order. */
export async function loadSpellcastings(db: Db, owners: SpellcastingOwner[]): Promise<ClassSpellcasting[]> {
  const subclasses = await loadActiveSubclasses(db, owners)
  return owners.map(({ cls }, i) => resolveClassSpellcasting(cls, subclasses[i]))
}

export async function loadSpellcasting(db: Db, owner: SpellcastingOwner): Promise<LoadedSpellcasting> {
  const { cls } = owner
  const [subclass] = await loadActiveSubclasses(db, [owner])
  const spellcasting = resolveClassSpellcasting(cls, subclass)
  return {
    ...spellcasting,
    listClassId: spellcasting.listClassName == null
      ? cls.id
      : await findListClassId(db, spellcasting.listClassName, cls.ruleset, subclass?.packId ?? null),
    listSubclassId: subclass?.id ?? null,
  }
}
