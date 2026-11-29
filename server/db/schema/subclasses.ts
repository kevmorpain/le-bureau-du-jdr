import { check, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { relations, sql } from 'drizzle-orm'
import type { Source } from '~~/shared/rules/source'
import type { SubclassSpellRules } from '~~/shared/rules/spellRules'
import classes from './classes'
import contentPacks from './content_packs'

const subclasses = sqliteTable('subclasses', {
  id: integer().primaryKey().notNull(),
  classId: integer('class_id').notNull().references(() => classes.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  // PAS parent-gated (contrairement au ruleset) : une sous-classe d'extension peut vivre sur une classe socle.
  source: text('source').$type<Source>().notNull().default('core'),
  packId: integer('pack_id').references(() => contentPacks.id),
  spellcastingAbility: text('spellcasting_ability'),
  // NULL = adds nothing to the spells of its class. Only `resolveClassSpellcasting` reads it, and checks its shape.
  spellRules: text('spell_rules', { mode: 'json' }).$type<SubclassSpellRules>(),
  createdAt: text('created_at').$defaultFn(() => new Date().toISOString()),
  updatedAt: text('updated_at'),
}, table => [check('subclasses_spell_rules_json', sql`json_valid(${table.spellRules})`)])

export const subclassesRelations = relations(subclasses, ({ one }) => ({
  class: one(classes, {
    fields: [subclasses.classId],
    references: [classes.id],
  }),
}))

export default subclasses
