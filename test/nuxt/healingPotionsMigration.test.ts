import { describe, it, expect, beforeEach } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../server/db/schema'
import { itemsData } from '../../server/db/seeds/data/items'
import { seedItems } from '../../server/db/seeds/lib/seedItems'
import type { Db } from '../../server/utils/db'
import { isConsumable } from '../../app/utils/inventoryView'
import type { InventoryItem } from '../../app/composables/character/useCharacterInventory'
import { applyMigration, applyMigrationsAfter, replayMigrations } from '../fixtures/migrations'

const MIGRATION = '0200_healing_potions.sql'
const potions = itemsData.filter(i => i.name.startsWith('Potion de guérison'))
const potionNames = new Set(potions.map(p => p.name))

let client: Client
let db: Db

const readItems = async (where: string) => (await client.execute(`SELECT * FROM items WHERE ${where} ORDER BY id`)).rows

// Same state as production: the seed ran before the potions existed, and custom items hold ids 203 and 204.
beforeEach(async () => {
  client = createClient({ url: ':memory:' })
  await replayMigrations(client, { before: MIGRATION })
  db = drizzle(client, { schema, casing: 'snake_case' }) as unknown as Db
  await seedItems(db, itemsData.filter(i => !potionNames.has(i.name)))
  await client.execute(`INSERT INTO items (id, name, item_type, properties, is_custom) VALUES
    (203, 'Potion de soin mineur', 'equipment', '{"category":"Potion"}', 1),
    (204, 'Potion de guérison suprême', 'equipment', '{"category":"Potion"}', 1)`)
})

describe('migration 0200 — potions de guérison', () => {
  it('ajoute les 4 potions telles que le seed les écrit, sur des identifiants libres', async () => {
    expect(potions.map(p => [p.name, p.rarity])).toEqual([
      ['Potion de guérison', 'common'],
      ['Potion de guérison majeure', 'uncommon'],
      ['Potion de guérison supérieure', 'rare'],
      ['Potion de guérison suprême', 'very_rare'],
    ])
    await applyMigration(client, MIGRATION)
    for (const potion of potions) {
      const rows = await readItems(`name = '${potion.name}' AND is_custom = 0`)
      expect(rows, potion.name).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        item_type: potion.itemType, properties: JSON.stringify(potion.properties), description: potion.description,
        source: 'core', rarity: potion.rarity, requires_attunement: 0,
        weight_g: potion.weightG ?? null, cost_cp: potion.costCp ?? null, lot_size: 1, pack_id: null,
      })
      expect([203, 204]).not.toContain(Number(rows[0]!.id))
    }
  })

  it('ne touche pas aux objets personnalisés, même de même nom', async () => {
    const customs = await readItems('is_custom = 1')
    await applyMigration(client, MIGRATION)
    expect(await readItems('is_custom = 1')).toEqual(customs)
  })

  it('suivie du seed, n\'ajoute ni ne modifie rien', async () => {
    await applyMigration(client, MIGRATION)
    await applyMigrationsAfter(client, MIGRATION)
    expect(await seedItems(db)).toEqual({ inserted: 0, updated: 0, skipped: itemsData.length })
  })

  it('sur une base que le seed n\'a pas remplie, n\'ajoute rien', async () => {
    const fresh = createClient({ url: ':memory:' })
    await replayMigrations(fresh, { before: MIGRATION })
    const before = (await fresh.execute('SELECT * FROM items ORDER BY id')).rows
    await applyMigration(fresh, MIGRATION)
    expect((await fresh.execute('SELECT * FROM items ORDER BY id')).rows).toEqual(before)
  })

  it('range les potions parmi les consommables', () => {
    for (const potion of potions) expect(isConsumable(potion as unknown as InventoryItem), potion.name).toBe(true)
  })
})
