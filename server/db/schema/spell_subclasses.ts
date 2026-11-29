import { index, integer, primaryKey, sqliteTable } from 'drizzle-orm/sqlite-core'
import spells from './spells'
import subclasses from './subclasses'

// Spells a subclass adds to the list of its class, to be learned or prepared like the others. A spell that is given
// and always prepared is an `always_prepared_spell` effect instead. No `ruleset`: it is the one of the class.
const spellSubclasses = sqliteTable(
  'spell_subclasses',
  {
    spellId: integer('spell_id').notNull().references(() => spells.id, { onDelete: 'cascade' }),
    subclassId: integer('subclass_id').notNull().references(() => subclasses.id, { onDelete: 'cascade' }),
  },
  table => [
    primaryKey({ columns: [table.spellId, table.subclassId] }),
    index('spell_subclasses_subclass_id_idx').on(table.subclassId),
  ],
)

export default spellSubclasses
