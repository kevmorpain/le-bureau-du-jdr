import { and, asc, eq, inArray, isNotNull, or } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { Db } from '~~/server/utils/db'
import { resolveClassSpellcasting, getMaxSpellLevel } from '~~/shared/rules/classSpellcasting'

/**
 * Spells that only a free cast (`meta.freeCast`) can use: those of the class list above what points or slots can pay
 * for, at the levels unlocked. They are chosen when cast, so they are derived and never stored or prepared. Like the
 * always prepared ones, they stay on the sheet when its owner loses access to a pack.
 */
export async function loadFreeCastSpells(db: Db, characterSheetId: number) {
  const owners = await db
    .select({ level: schema.characterClasses.level, subclassId: schema.characterClasses.subclassId, cls: schema.classes })
    .from(schema.characterClasses)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.characterClasses.classId))
    .where(eq(schema.characterClasses.characterSheetId, characterSheetId))
  if (!owners.length) return []

  const features = await db
    .select({ classId: schema.features.classId, levelRequired: schema.features.levelRequired, meta: schema.features.meta })
    .from(schema.features)
    .where(and(
      inArray(schema.features.classId, owners.map(({ cls }) => cls.id)),
      eq(schema.features.featureType, 'class_feature'),
      isNotNull(schema.features.meta),
    ))

  const spells = []
  for (const { cls, level, subclassId } of owners) {
    const paidUpTo = getMaxSpellLevel(resolveClassSpellcasting(cls), level)
    const castLevels = features
      .filter(feature => feature.classId === cls.id && (feature.levelRequired ?? 1) <= level)
      .flatMap(feature => feature.meta?.freeCast?.spellLevel ?? [])
    const highest = Math.max(0, ...castLevels)
    const spellLevels = Array.from({ length: Math.max(0, highest - paidUpTo) }, (_, i) => paidUpTo + 1 + i)
    if (!spellLevels.length) continue

    const classList = db
      .select({ spellId: schema.spellClasses.spellId })
      .from(schema.spellClasses)
      .where(and(eq(schema.spellClasses.classId, cls.id), eq(schema.spellClasses.ruleset, cls.ruleset)))
    const subclassList = subclassId === null || level < cls.subclassLevel
      ? null
      : db.select({ spellId: schema.spellSubclasses.spellId }).from(schema.spellSubclasses).where(eq(schema.spellSubclasses.subclassId, subclassId))
    const rows = await db
      .select({ spell: schema.spells, school: schema.magicSchools })
      .from(schema.spells)
      .innerJoin(schema.magicSchools, eq(schema.magicSchools.id, schema.spells.schoolId))
      .where(and(
        or(inArray(schema.spells.id, classList), subclassList ? inArray(schema.spells.id, subclassList) : undefined),
        inArray(schema.spells.level, spellLevels),
        eq(schema.spells.ruleset, cls.ruleset),
      ))
      .orderBy(asc(schema.spells.level), asc(schema.spells.name))
    spells.push(...rows.map(({ spell, school }) => ({
      characterSheetId,
      spellId: spell.id,
      classId: cls.id,
      isKnown: true,
      isPrepared: false,
      source: null,
      alwaysPrepared: false,
      freeCast: true,
      spell: { ...spell, school },
    })))
  }
  return spells
}
