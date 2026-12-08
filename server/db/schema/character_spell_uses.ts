import { integer, primaryKey, sqliteTable } from 'drizzle-orm/sqlite-core'
import { relations } from 'drizzle-orm'
import characterSheets from './character_sheets'
import features from './features'
import spells from './spells'

// Casts spent since the last long rest. A feature may give several spells, and each has its own count.
const characterSpellUses = sqliteTable(
  'character_spell_uses',
  {
    characterSheetId: integer('character_sheet_id').notNull().references(() => characterSheets.id, { onDelete: 'cascade' }),
    featureId: integer('feature_id').notNull().references(() => features.id, { onDelete: 'cascade' }),
    spellId: integer('spell_id').notNull().references(() => spells.id, { onDelete: 'cascade' }),
    used: integer('used').default(0).notNull(),
  },
  table => [primaryKey({ columns: [table.characterSheetId, table.featureId, table.spellId] })],
)

export const characterSpellUsesRelations = relations(characterSpellUses, ({ one }) => ({
  characterSheet: one(characterSheets, {
    fields: [characterSpellUses.characterSheetId],
    references: [characterSheets.id],
  }),
}))

export default characterSpellUses
