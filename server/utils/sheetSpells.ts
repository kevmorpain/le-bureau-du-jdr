import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { loadAlwaysPreparedSpells } from '~~/server/utils/alwaysPreparedSpells'
import type { Db } from '~~/server/utils/db'
import { loadFreeCastSpells } from '~~/server/utils/freeCastSpells'
import { loadSheetGrantedSpells } from '~~/server/utils/sheetGrantedSpells'
import { isClassSpell, type SpellGrant } from '~~/shared/rules/spellGrants'

/** Every spell of the sheet, once each: those it stores, with those it derives. */
export async function loadSheetSpells(db: Db, characterSheetId: number) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stored: any[] = await (db as any).query.characterSpells.findMany({
    where: eq(schema.characterSpells.characterSheetId, characterSheetId),
    with: { spell: { with: { school: true } } },
  })
  const rows = new Map(stored.map(row => [
    row.spellId as number,
    { ...row, alwaysPrepared: false, freeCast: false, grants: [] as SpellGrant[], isGrantOnly: false },
  ]))

  for (const granted of await loadSheetGrantedSpells(db, characterSheetId)) {
    const existing = rows.get(granted.spellId)
    if (!existing) rows.set(granted.spellId, granted)
    else {
      existing.grants = granted.grants
      existing.isGrantOnly = granted.isGrantOnly && !isClassSpell(existing)
      // Added by hand, for want of being given: it is not a spell of a class.
      if (existing.classId === null) existing.source ??= granted.source
    }
  }
  // Un sort de domaine ajouté aussi à la main n'apparaît qu'une fois, marqué toujours préparé.
  for (const prepared of await loadAlwaysPreparedSpells(db, characterSheetId)) {
    const existing = rows.get(prepared.spellId)
    if (!existing) rows.set(prepared.spellId, { ...prepared, freeCast: false, grants: [], isGrantOnly: false })
    else {
      Object.assign(existing, { alwaysPrepared: true, isPrepared: true })
      if (existing.isGrantOnly) Object.assign(existing, { isGrantOnly: false, classId: prepared.classId, source: null })
    }
  }
  for (const spell of await loadFreeCastSpells(db, characterSheetId)) {
    const existing = rows.get(spell.spellId)
    if (!existing) rows.set(spell.spellId, { ...spell, grants: [], isGrantOnly: false })
    else {
      existing.freeCast = true
      if (existing.isGrantOnly) Object.assign(existing, { isGrantOnly: false, classId: spell.classId, source: null })
    }
  }
  return [...rows.values()]
}
