import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { relations, sql } from 'drizzle-orm'
import type { MasteryProperty } from '~~/shared/rules/masteryProperties'
import type { Source } from '~~/shared/rules/source'
import type { Rarity } from '~~/shared/rules/itemRarity'
import type { AmmunitionType } from '~~/shared/rules/ammunition'
import type { DamageTypeKey } from './effects'
import characterInventory from './character_inventory'
import contentPacks from './content_packs'
import itemEffects from './item_effects'

export type WeaponProperty
  = | 'finesse' | 'light' | 'heavy' | 'two_handed' | 'thrown'
    | 'reach' | 'loading' | 'ammunition' | 'versatile'

export type WeaponCategory = 'simple_melee' | 'simple_ranged' | 'martial_melee' | 'martial_ranged'

export interface WeaponProperties {
  damage_dice: string // "1d6", "2d6"
  damage_type: DamageTypeKey
  weapon_category: WeaponCategory
  weapon_properties: WeaponProperty[]
  range?: { normal: number, long: number }
  versatile_damage?: string // "1d10" pour les armes polyvalentes
  ammunition_type?: AmmunitionType
}

export type ArmorType = 'light' | 'medium' | 'heavy' | 'shield'

export interface ArmorProperties {
  armor_type: ArmorType
  base_ac: number
  dex_limit: number | null // null = pas de limite, 0 = sans DEX, 2 = max +2
  strength_requirement?: number
  stealth_disadvantage: boolean
}

export interface EquipmentProperties {
  category: string
  ammunition_type?: AmmunitionType
}

export type ToolType = 'artisan' | 'gaming' | 'musical' | 'other'

export interface ToolProperties {
  tool_type: ToolType
  category: string
}

export type ItemType = 'weapon' | 'armor' | 'equipment' | 'tool'

export type ItemProperties = WeaponProperties | ArmorProperties | EquipmentProperties | ToolProperties

export type ItemRechargeType = 'short_rest' | 'long_rest' | 'dawn'

const items = sqliteTable('items', {
  id: integer().primaryKey().notNull(),
  name: text('name').notNull(),
  itemType: text('item_type').$type<ItemType>().notNull(),
  properties: text('properties', { mode: 'json' }).$type<ItemProperties>().notNull(),
  description: text('description'),
  source: text('source').$type<Source>().notNull().default('core'),
  packId: integer('pack_id').references(() => contentPacks.id),
  contentKey: text('content_key'),
  // Maîtrise d'armes 2024 — au plus une par arme. NULL en 2014.
  masteryProperty: text('mastery_property').$type<MasteryProperty>(),
  // rechargeDice : null = recharge complète ; sinon dés à ajouter, plafonné à maxUses.
  maxUses: integer('max_uses'),
  rechargeType: text('recharge_type').$type<ItemRechargeType>(),
  rechargeDice: text('recharge_dice'),
  // rarity NULL = objet non magique ; l'harmonisation est un état par instance (character_inventory.attuned).
  rarity: text('rarity').$type<Rarity>(),
  requiresAttunement: integer('requires_attunement', { mode: 'boolean' }).default(false).notNull(),
  attunementNote: text('attunement_note'),
  // NULL = la règle n'en donne pas. Poids en grammes, prix en pièces de cuivre, pour un lot de `lot_size` unités
  // (munitions : 20 flèches pour 1 po, donc 37,5 g le carreau, que des entiers par unité ne rendent pas).
  weightG: integer('weight_g'),
  costCp: integer('cost_cp'),
  lotSize: integer('lot_size').default(1).notNull(),
  isCustom: integer('is_custom', { mode: 'boolean' }).default(false).notNull(),
  createdAt: text('created_at').$defaultFn(() => new Date().toISOString()),
  updatedAt: text('updated_at').$onUpdateFn(() => new Date().toISOString()),
  deletedAt: text('deleted_at'),
}, table => [uniqueIndex('items_pack_content_key_idx').on(table.packId, table.contentKey).where(sql`content_key IS NOT NULL`)])

export const itemsRelations = relations(items, ({ many }) => ({
  inventoryEntries: many(characterInventory),
  itemEffects: many(itemEffects),
}))

export default items
