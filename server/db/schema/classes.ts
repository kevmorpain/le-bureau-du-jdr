import { check, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { relations, sql } from 'drizzle-orm'
import type { SpellcastingType } from '~~/shared/rules/spellcasting'
import type { Ruleset } from '~~/shared/rules/ruleset'
import type { Source } from '~~/shared/rules/source'
import type { SpellRules } from '~~/shared/rules/spellRules'
import type { MulticlassPrerequisites } from '~~/shared/rules/multiclass'
import type { EquipmentGroup } from '~~/shared/rules/startingEquipment'
import contentPacks from './content_packs'
import spellClasses from './spell_classes'

export type Die = string // e.g., "1d6", "1d8"

const classes = sqliteTable('classes', {
  id: integer().primaryKey().notNull(),
  name: text('name').notNull(),
  ruleset: text('ruleset').$type<Ruleset>().notNull().default('5'),
  source: text('source').$type<Source>().notNull().default('core'),
  packId: integer('pack_id').references(() => contentPacks.id),
  // Set by the loader of private content, which finds its rows by this key instead of their name.
  contentKey: text('content_key'),
  // NULL for public classes, whose text is in `app/data/character-builder.ts`. Never in the public catalog.
  description: text('description'),
  hitDice: text('hit_dice').$type<Die>().notNull(),
  spellcastingAbility: text('spellcasting_ability'),
  // Défaut 3 = le cas majoritaire en 2014 et la règle unique en 5.5.
  subclassLevel: integer('subclass_level').notNull().default(3),
  spellcastingType: text('spellcasting_type').$type<SpellcastingType>().notNull().default('none'),
  // NULL = the class does not cast spells by itself. Only `resolveClassSpellcasting` reads it, and checks its shape.
  spellRules: text('spell_rules', { mode: 'json' }).$type<SpellRules>(),
  // NULL = pas de maîtrise d'armes (toutes les classes 2014). Le `count` par niveau vit sur la progression.
  weaponMasteryCount: integer('weapon_mastery_count'),
  // Compétences gagnées en REJOIGNANT la classe par multiclassage ; la liste est celle de sa progression `skill`.
  multiclassSkillCount: integer('multiclass_skill_count').notNull().default(0),
  allowsMulticlass: integer('allows_multiclass', { mode: 'boolean' }).notNull().default(true),
  // NULL for public classes, whose equipment is in `app/data/character-builder.ts`.
  startingEquipment: text('starting_equipment', { mode: 'json' }).$type<EquipmentGroup[]>(),
  multiclassPrerequisites: text('multiclass_prerequisites', { mode: 'json' }).$type<MulticlassPrerequisites>().notNull().default([]),
  createdAt: text('created_at').$defaultFn(() => new Date().toISOString()),
  updatedAt: text('updated_at'),
}, table => [
  check('classes_spell_rules_json', sql`json_valid(${table.spellRules})`),
  uniqueIndex('classes_pack_content_key_idx').on(table.packId, table.contentKey).where(sql`content_key IS NOT NULL`),
])

export const classesRelations = relations(classes, ({ many }) => ({
  spellClasses: many(spellClasses),
}))

export default classes
