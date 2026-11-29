import { index, integer, primaryKey, sqliteTable } from 'drizzle-orm/sqlite-core'
import backgrounds from './backgrounds'
import spells from './spells'

// Spells a background adds to the list of every class its character casts with.
const spellBackgrounds = sqliteTable(
  'spell_backgrounds',
  {
    spellId: integer('spell_id').notNull().references(() => spells.id, { onDelete: 'cascade' }),
    backgroundId: integer('background_id').notNull().references(() => backgrounds.id, { onDelete: 'cascade' }),
  },
  table => [
    primaryKey({ columns: [table.spellId, table.backgroundId] }),
    index('spell_backgrounds_background_id_idx').on(table.backgroundId),
  ],
)

export default spellBackgrounds
