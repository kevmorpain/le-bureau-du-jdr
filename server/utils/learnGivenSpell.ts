import { sql } from 'drizzle-orm'
import { GRANT_SOURCES } from '~~/shared/rules/spellGrants'

const isLearned = sql.raw(`excluded.class_id IS NOT NULL AND (
  character_spells.source IN (${GRANT_SOURCES.map(source => `'${source}'`).join(', ')})
  OR (character_spells.class_id IS NULL AND character_spells.source IS NULL)
)`)

/** For `onConflictDoUpdate`: a class that learns a spell which the sheet was only given takes over its stored row. */
export const learnGivenSpell = {
  classId: sql`CASE WHEN ${isLearned} THEN excluded.class_id ELSE character_spells.class_id END`,
  source: sql`CASE WHEN ${isLearned} THEN NULL ELSE character_spells.source END`,
}
