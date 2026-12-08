import { sql } from 'drizzle-orm'
import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { Ruleset } from '~~/shared/rules/ruleset'
import type { RollTableEntry, RollTableKey } from '~~/shared/rules/rollTables'
import contentPacks from './content_packs'

// Les entrées sont toujours lues en entier et dans l'ordre : une colonne JSON plutôt qu'une ligne par
// entrée, qui coûterait une requête D1 de seed chacune.
const rollTables = sqliteTable(
  'roll_tables',
  {
    id: integer().primaryKey().notNull(),
    // A private table repeats its `contentKey` here: only public ones are found by this key.
    key: text('key').$type<RollTableKey | (string & {})>().notNull(),
    ruleset: text('ruleset').$type<Ruleset>().notNull().default('5'),
    packId: integer('pack_id').references(() => contentPacks.id),
    contentKey: text('content_key'),
    name: text('name').notNull(),
    die: integer('die').notNull(),
    entries: text('entries', { mode: 'json' }).$type<RollTableEntry[]>().notNull(),
    createdAt: text('created_at').$defaultFn(() => new Date().toISOString()),
    updatedAt: text('updated_at'),
  },
  table => [
    uniqueIndex('roll_tables_key_ruleset_idx').on(table.key, table.ruleset).where(sql`pack_id IS NULL`),
    uniqueIndex('roll_tables_pack_content_key_idx').on(table.packId, table.contentKey).where(sql`content_key IS NOT NULL`),
  ],
)

export default rollTables
