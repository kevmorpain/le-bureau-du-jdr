import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { sql } from 'drizzle-orm'
import type { Source } from '~~/shared/rules/source'
import characterSpecies from './character_species'
import contentPacks from './content_packs'

// Variante d'une espèce de base (sous-race 2014 / lignée 2024) — symétrique de `subclasses` (D17).
// Pas de colonne `ruleset` : parent-gated par l'espèce.
const speciesLineages = sqliteTable('species_lineages', {
  id: integer().primaryKey().notNull(),
  speciesId: integer('species_id').notNull().references(() => characterSpecies.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  // PAS parent-gated (contrairement au ruleset) : une lignée d'extension peut vivre sur une espèce socle.
  source: text('source').$type<Source>().notNull().default('core'),
  packId: integer('pack_id').references(() => contentPacks.id),
  contentKey: text('content_key'),
  createdAt: text('created_at').$defaultFn(() => new Date().toISOString()),
  updatedAt: text('updated_at'),
}, table => [uniqueIndex('species_lineages_pack_content_key_idx').on(table.packId, table.contentKey).where(sql`content_key IS NOT NULL`)])

export default speciesLineages
