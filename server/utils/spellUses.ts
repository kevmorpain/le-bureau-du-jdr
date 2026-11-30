import { z } from 'zod'
import * as schema from '~~/server/db/schema'
import type { Db } from '~~/server/utils/db'
import { loadSheetGrantedSpells } from '~~/server/utils/sheetGrantedSpells'

export const spellUseSchema = z.object({
  featureId: z.number().int().positive(),
  spellId: z.number().int().positive(),
  used: z.number().int().min(0),
})

/**
 * Saves the casts spent on a spell that a feature gives. The sheet may have lost it since a cast made offline: this is
 * ignored, as an error would block everything queued after it.
 */
export async function saveSpellUse(db: Db, characterSheetId: number, { featureId, spellId, used }: z.infer<typeof spellUseSchema>): Promise<void> {
  const given = (await loadSheetGrantedSpells(db, characterSheetId)).find(row => row.spellId === spellId)
  if (!given?.grants.some(grant => grant.featureId === featureId && grant.uses?.kind === 'spell')) return

  await db
    .insert(schema.characterSpellUses)
    .values({ characterSheetId, featureId, spellId, used })
    .onConflictDoUpdate({
      target: [schema.characterSpellUses.characterSheetId, schema.characterSpellUses.featureId, schema.characterSpellUses.spellId],
      set: { used },
    })
}
