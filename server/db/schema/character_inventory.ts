import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { relations } from 'drizzle-orm'
import characterSheets from './character_sheets'
import features from './features'
import items from './items'

const characterInventory = sqliteTable(
  'character_inventory',
  {
    id: integer().primaryKey().notNull(),
    characterSheetId: integer('character_sheet_id').notNull().references(() => characterSheets.id, { onDelete: 'cascade' }),
    itemId: integer('item_id').notNull().references(() => items.id),
    quantity: integer('quantity').default(1).notNull(),
    equipped: integer('equipped', { mode: 'boolean' }).default(false).notNull(),
    magicBonus: integer('magic_bonus').default(0).notNull(),
    // État par instance ; le max vient de `items.maxUses`.
    currentUses: integer('current_uses').default(0).notNull(),
    notes: text('notes'),
    usingTwoHanded: integer('using_two_handed', { mode: 'boolean' }).default(false).notNull(),
    isPactWeapon: integer('is_pact_weapon', { mode: 'boolean' }).default(false).notNull(),
    // État par instance ; `items.requiresAttunement` dit si l'objet l'exige.
    attuned: integer('attuned', { mode: 'boolean' }).default(false).notNull(),
    // Feature whose points this object holds (`meta.pointStore.items`). The points stay on the feature.
    storeFeatureId: integer('store_feature_id').references(() => features.id, { onDelete: 'set null' }),
  },
  table => [
    index('idx_character_inventory_sheet').on(table.characterSheetId),
    index('idx_character_inventory_item').on(table.itemId),
    // SQLite allows any number of NULL in a unique index.
    uniqueIndex('character_inventory_store_feature_idx').on(table.characterSheetId, table.storeFeatureId),
  ],
)

export const characterInventoryRelations = relations(characterInventory, ({ one }) => ({
  characterSheet: one(characterSheets, {
    fields: [characterInventory.characterSheetId],
    references: [characterSheets.id],
  }),
  item: one(items, {
    fields: [characterInventory.itemId],
    references: [items.id],
  }),
}))

export default characterInventory
