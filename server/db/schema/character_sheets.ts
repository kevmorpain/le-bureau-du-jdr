import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { relations } from 'drizzle-orm'
import type { CurrentHitDie } from '~~/shared/rules/hitDice'
import type { Preferences } from '~~/shared/rules/preferences'
import type { Ruleset } from '~~/shared/rules/ruleset'
import type { TemporaryEffect } from '~~/shared/utils/temporary_effects'
import characterSpecies from './character_species'
import characterClasses from './character_classes'
import characterAbilityScores from './character_ability_scores'
import characterAbilityScoreImprovements from './character_ability_score_improvements'
import characterSpells from './character_spells'
import characterSpellSlots from './character_spell_slots'
import characterSpellUses from './character_spell_uses'
import characterFeatures from './character_features'
import characterInventory from './character_inventory'
import characterProficiencyOverrides from './character_proficiency_overrides'
import backgrounds from './backgrounds'
import spells from './spells'
import users from './users'

export enum Alignment {
  LawfulGood = 'LG',
  NeutralGood = 'NG',
  ChaoticGood = 'CG',
  LawfulNeutral = 'LN',
  TrueNeutral = 'TN',
  ChaoticNeutral = 'CN',
  LawfulEvil = 'LE',
  NeutralEvil = 'NE',
  ChaoticEvil = 'CE',
}

const characterSheets = sqliteTable('character_sheets', {
  id: integer().primaryKey().notNull(),
  // Propriétaire de la fiche. Nullable pour permettre la migration des fiches
  // existantes (backfill manuel) ; toute nouvelle fiche pose toujours l'owner.
  ownerId: integer('owner_id').references(() => users.id),
  name: text('name').notNull(),
  ruleset: text('ruleset').$type<Ruleset>().notNull().default('5'),
  speciesId: integer('species_id').references(() => characterSpecies.id).notNull(),
  alignment: text().$type<Alignment>().default(Alignment.TrueNeutral).notNull(),
  // Part « dés » des PV max (dés lancés ou valeurs fixes) : le modificateur de CON et les bonus par niveau
  // s'ajoutent à la lecture (`shared/rules/hitPoints.ts`, ADR D19).
  hpBase: integer('hp_base').default(0).notNull(),
  // Added to the computed maximum by hand: kept apart so that the maximum still follows the level and Constitution.
  hpAdjustment: integer('hp_adjustment').default(0).notNull(),
  currentHp: integer('current_hp').default(0).notNull(),
  temporaryHp: integer('temporary_hp').default(0).notNull(),
  backgroundId: integer('background_id').references(() => backgrounds.id),
  personalityTraits: text('personality_traits').default('').notNull(),
  ideals: text().default('').notNull(),
  bonds: text().default('').notNull(),
  flaws: text().default('').notNull(),
  // Texte libre : accepte « 3 siècles », « 1,75 m », « 68 kg » sans imposer d'unité.
  age: text().default('').notNull(),
  height: text().default('').notNull(),
  weight: text().default('').notNull(),
  eyes: text().default('').notNull(),
  hair: text().default('').notNull(),
  skin: text().default('').notNull(),
  deity: text().default('').notNull(),
  backstory: text().default('').notNull(),
  allies: text().default('').notNull(),
  portraitUrl: text('portrait_url').default('').notNull(),
  currentHitDie: text('current_hit_die', { mode: 'json' }).$type<CurrentHitDie[]>(),
  inspiration: integer({ mode: 'boolean' }).default(false).notNull(),
  exhaustionLevel: integer('exhaustion_level').default(0).notNull(),
  deathSaveSuccesses: integer('death_save_successes').default(0).notNull(),
  deathSaveFailures: integer('death_save_failures').default(0).notNull(),
  pp: integer('pp').default(0).notNull(),
  po: integer('po').default(0).notNull(),
  pe: integer('pe').default(0).notNull(),
  pa: integer('pa').default(0).notNull(),
  pc: integer('pc').default(0).notNull(),
  concentratingSpellId: integer('concentrating_spell_id').references(() => spells.id, { onDelete: 'set null' }),
  // Concentration sur autre chose qu'un sort du catalogue (effet de monstre, sort non seedé, homebrew) : exclusif de la clé étrangère.
  concentratingOn: text('concentrating_on'),
  notes: text('notes').default('').notNull(),
  temporaryEffects: text('temporary_effects', { mode: 'json' }).$type<TemporaryEffect[]>().default([]).notNull(),
  // NULL = « hérite des défauts du compte », pas « désactivé » : jamais de DEFAULT (D18).
  preferences: text('preferences', { mode: 'json' }).$type<Preferences>(),
  createdAt: text('created_at').$defaultFn(() => new Date().toISOString()),
  updatedAt: text('updated_at'),
}, table => [
  index('idx_character_sheets_species').on(table.speciesId),
  index('idx_character_sheets_owner').on(table.ownerId),
])

export const characterSheetRelations = relations(characterSheets, ({ many, one }) => ({
  owner: one(users, {
    fields: [characterSheets.ownerId],
    references: [users.id],
  }),
  species: one(characterSpecies, {
    fields: [characterSheets.speciesId],
    references: [characterSpecies.id],
  }),
  background: one(backgrounds, {
    fields: [characterSheets.backgroundId],
    references: [backgrounds.id],
  }),
  classes: many(characterClasses),
  baseAbilityScores: many(characterAbilityScores),
  abilityScoreImprovements: many(characterAbilityScoreImprovements),
  spells: many(characterSpells),
  spellSlots: many(characterSpellSlots),
  spellUses: many(characterSpellUses),
  features: many(characterFeatures),
  inventory: many(characterInventory),
  proficiencyOverrides: many(characterProficiencyOverrides),
}))

export default characterSheets
