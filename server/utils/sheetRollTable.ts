import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { loadRollTable } from '~~/server/utils/catalogSources'
import { loadSheetRelations } from '~~/server/utils/characterSheetLoader'
import type { Db } from '~~/server/utils/db'
import type { RollTable } from '~~/shared/rules/rollTables'

/** A public table, or a private one that a feature of the sheet uses, even once its owner has lost access to the pack. */
export async function loadSheetRollTable(db: Db, characterSheetId: number, rollTableId: number): Promise<RollTable | null> {
  const publicTable = await loadRollTable(db, rollTableId)
  if (publicTable) return publicTable

  const sheet = await loadSheetRelations(db, characterSheetId)
  const features: { rollTableId: number | null }[] = [
    ...(sheet?.features ?? []), ...(sheet?.species?.speciesFeatures ?? []),
  ].map(row => row.feature)
  if (!features.some(feature => feature.rollTableId === rollTableId)) return null
  const [table] = await db
    .select({ name: schema.rollTables.name, die: schema.rollTables.die, entries: schema.rollTables.entries })
    .from(schema.rollTables)
    .where(eq(schema.rollTables.id, rollTableId))
  return table ?? null
}
