import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { relations, sql } from 'drizzle-orm'
import type { Ruleset } from '~~/shared/rules/ruleset'
import type { CreatureType } from '~~/shared/rules/creatureTypes'
import type { Source } from '~~/shared/rules/source'
import contentPacks from './content_packs'
import speciesFeatures from './species_features'

export enum CreatureSize {
  Tiny = 'T',
  Small = 'S',
  Medium = 'M',
  Large = 'L',
  Huge = 'H',
  Gargantuan = 'G',
}

const characterSpecies = sqliteTable('character_species', {
  id: integer().primaryKey().notNull(),
  name: text('name').notNull(),
  ruleset: text('ruleset').$type<Ruleset>().notNull().default('5'),
  source: text('source').$type<Source>().notNull().default('core'),
  packId: integer('pack_id').references(() => contentPacks.id),
  contentKey: text('content_key'),
  // NULL for public species, whose text is in `app/data/character-builder.ts`.
  description: text('description'),
  size: text('size').$type<CreatureSize>().notNull(),
  speed: integer('speed').notNull(),
  // NULL: not known.
  creatureTypes: text('creature_types', { mode: 'json' }).$type<CreatureType[]>(),
  createdAt: text('created_at').$defaultFn(() => new Date().toISOString()),
  updatedAt: text('updated_at'),
}, table => [uniqueIndex('character_species_pack_content_key_idx').on(table.packId, table.contentKey).where(sql`content_key IS NOT NULL`)])

export const characterSpeciesRelations = relations(characterSpecies, ({ many }) => ({
  speciesFeatures: many(speciesFeatures),
}))

export default characterSpecies
