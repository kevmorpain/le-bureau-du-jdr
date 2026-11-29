import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { relations, sql } from 'drizzle-orm'
import type { Ruleset } from '~~/shared/rules/ruleset'
import type { BackgroundPrerequisite } from '~~/shared/rules/creatureTypes'
import type { Source } from '~~/shared/rules/source'
import type { EquipmentGroup } from '~~/shared/rules/startingEquipment'
import contentPacks from './content_packs'

export interface BackgroundSuggestions {
  personality: string[]
  ideals: string[]
  bonds: string[]
  flaws: string[]
}

const backgrounds = sqliteTable('backgrounds', {
  id: integer().primaryKey().notNull(),
  name: text().notNull(),
  ruleset: text('ruleset').$type<Ruleset>().notNull().default('5'),
  source: text('source').$type<Source>().notNull().default('core'),
  packId: integer('pack_id').references(() => contentPacks.id),
  contentKey: text('content_key'),
  description: text().default('').notNull(),
  skillProficiencies: text('skill_proficiencies', { mode: 'json' }).$type<string[]>().default([]).notNull(),
  toolProficiencies: text('tool_proficiencies', { mode: 'json' }).$type<string[]>().default([]).notNull(),
  languageProficiencies: text('language_proficiencies', { mode: 'json' }).$type<string[]>().default([]).notNull(),
  featureName: text('feature_name').default('').notNull(),
  featureDescription: text('feature_description').default('').notNull(),
  prerequisite: text('prerequisite', { mode: 'json' }).$type<BackgroundPrerequisite>(),
  // Both NULL for public backgrounds, whose values are in `app/data/character-builder.ts`.
  startingEquipment: text('starting_equipment', { mode: 'json' }).$type<EquipmentGroup[]>(),
  suggestions: text('suggestions', { mode: 'json' }).$type<BackgroundSuggestions>(),
  // null = prédéfini global ; non-null = custom lié à un personnage (pas de FK pour éviter la référence circulaire)
  characterSheetId: integer('character_sheet_id'),
}, table => [uniqueIndex('backgrounds_pack_content_key_idx').on(table.packId, table.contentKey).where(sql`content_key IS NOT NULL`)])

// FK non contrainte côté DB : elle créerait une référence circulaire avec character_sheets.
export const backgroundRelations = relations(backgrounds, () => ({}))

export default backgrounds
