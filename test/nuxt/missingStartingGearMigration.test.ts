import { describe, it, expect, beforeEach } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../server/db/schema'
import { itemsData } from '../../server/db/seeds/data/items'
import { seedItems } from '../../server/db/seeds/lib/seedItems'
import type { Db } from '../../server/utils/db'
import { EQUIPMENT_PACKS, resolveLines, type CatalogItem } from '../../shared/rules/startingEquipment'
import { applyMigration, applyMigrationsAfter, migrationFiles, replayMigrations } from '../fixtures/migrations'

// Same state as production: custom items hold ids 120 to 133 before 0154 runs.

const GEAR_MIGRATION = '0154_starting_equipment_items.sql'
const WEIGHT_MIGRATION = '0155_item_weight_and_cost.sql'
const MIGRATION = '0187_missing_starting_gear.sql'
const CUSTOM_IDS = Array.from({ length: 14 }, (_, i) => 120 + i)
const BEFORE = '2026-08-03T14:13:54.895Z'
const EDITED_SINCE = '2026-11-20T10:00:00.000Z'
const gear = itemsData.filter(i => CUSTOM_IDS.includes(i.id))

let client: Client
let db: Db

const readItems = async (where: string) => (await client.execute(`SELECT * FROM items WHERE ${where} ORDER BY id`)).rows

const insertCustom = (id: number, updatedAt: string) => client.execute({
  sql: `INSERT INTO items (id, name, item_type, properties, description, is_custom, updated_at)
    VALUES (?, ?, 'equipment', '{"category":"x"}', 'Ma description', 1, ?)`,
  args: [id, `Perso ${id}`, updatedAt],
})

beforeEach(async () => {
  client = createClient({ url: ':memory:' })
  await replayMigrations(client, { before: GEAR_MIGRATION })
  for (const id of CUSTOM_IDS) await insertCustom(id, BEFORE)
  db = drizzle(client, { schema, casing: 'snake_case' }) as unknown as Db
  for (const file of [GEAR_MIGRATION, WEIGHT_MIGRATION]) await applyMigration(client, file)
})

const finishMigrations = async () => {
  for (const file of (await migrationFiles()).filter(f => f > WEIGHT_MIGRATION && f < MIGRATION)) await applyMigration(client, file)
}

describe('migration 0187 — équipement de départ manquant', () => {
  it('reproduit la panne : les 14 objets manquent et les objets personnalisés ont leur poids', async () => {
    expect(await readItems('id BETWEEN 120 AND 133 AND is_custom = 0')).toEqual([])
    expect((await readItems('id = 120'))[0]).toMatchObject({ name: 'Perso 120', weight_g: 500, cost_cp: 100, lot_size: 20 })
  })

  it('ajoute les 14 objets tels que le seed les écrit, sur des identifiants libres', async () => {
    await finishMigrations()
    await applyMigration(client, MIGRATION)
    for (const item of gear) {
      const rows = await readItems(`name = '${item.name.replace(/'/g, '\'\'')}' AND is_custom = 0`)
      expect(rows, item.name).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        item_type: item.itemType, properties: JSON.stringify(item.properties), description: null, source: 'core',
        weight_g: item.weightG, cost_cp: item.costCp, lot_size: item.lotSize ?? 1, pack_id: null,
      })
      expect(CUSTOM_IDS).not.toContain(Number(rows[0]!.id))
    }
  })

  it('rend aux objets personnalisés leur poids, leur prix et leur lot, sans toucher au reste', async () => {
    await finishMigrations()
    await applyMigration(client, MIGRATION)
    const customs = await readItems('is_custom = 1')
    expect(customs.map(c => Number(c.id))).toEqual(CUSTOM_IDS)
    for (const custom of customs) {
      expect(custom).toMatchObject({
        name: `Perso ${custom.id}`, description: 'Ma description', weight_g: null, cost_cp: null, lot_size: 1, updated_at: BEFORE,
      })
    }
  })

  it('garde le poids d\'un objet modifié depuis, ou dont la valeur n\'est pas celle de 0155', async () => {
    await finishMigrations()
    await client.execute({ sql: 'UPDATE items SET updated_at = ? WHERE id = 120', args: [EDITED_SINCE] })
    await client.execute('UPDATE items SET weight_g = 42 WHERE id = 121')
    await applyMigration(client, MIGRATION)
    expect((await readItems('id = 120'))[0]).toMatchObject({ weight_g: 500, cost_cp: 100, lot_size: 20 })
    expect((await readItems('id = 121'))[0]).toMatchObject({ weight_g: 42, cost_cp: 100 })
  })

  it('rejouée, n\'ajoute rien ; un objet personnalisé de même nom ne compte pas comme l\'objet public', async () => {
    await finishMigrations()
    await client.execute('UPDATE items SET name = \'Gamelle\' WHERE id = 127')
    await applyMigration(client, MIGRATION)
    const count = (await readItems('1')).length
    await applyMigration(client, MIGRATION)
    expect(await readItems('1')).toHaveLength(count)
    expect(await readItems('name = \'Gamelle\' AND is_custom = 0')).toHaveLength(1)
  })

  it('sur une base sans conflit, n\'ajoute rien', async () => {
    const fresh = createClient({ url: ':memory:' })
    await replayMigrations(fresh, { before: MIGRATION })
    const before = (await fresh.execute('SELECT * FROM items ORDER BY id')).rows
    await applyMigration(fresh, MIGRATION)
    expect((await fresh.execute('SELECT * FROM items ORDER BY id')).rows).toEqual(before)
  })
})

describe('seed des objets', () => {
  it('après la migration, n\'ajoute pas de doublon, ne touche à aucun objet personnalisé et résout tous les sacs', async () => {
    await finishMigrations()
    await applyMigration(client, MIGRATION)
    await applyMigrationsAfter(client, MIGRATION)
    const customs = await readItems('is_custom = 1')
    await seedItems(db)
    expect(await readItems('is_custom = 1')).toEqual(customs)
    expect(await readItems('is_custom = 0')).toHaveLength(itemsData.length)
    expect(await seedItems(db)).toEqual({ inserted: 0, updated: 0, skipped: itemsData.length })

    const catalog = (await db.select().from(schema.items)) as CatalogItem[]
    const lines = Object.values(EQUIPMENT_PACKS).flatMap(p => p.items.map(i => ({ name: i.item, quantity: 1 })))
    expect(resolveLines(lines, catalog).unresolved).toEqual([])
  })

  it('sans la migration, ajoute lui-même les objets manquants ailleurs que sur un identifiant pris', async () => {
    await finishMigrations()
    await applyMigrationsAfter(client, MIGRATION)
    const customs = await readItems('is_custom = 1')
    await seedItems(db)
    expect(await readItems('is_custom = 1')).toEqual(customs)
    expect(await readItems('is_custom = 0')).toHaveLength(itemsData.length)
  })

  it('ignore un objet privé de même type et de même nom', async () => {
    await finishMigrations()
    await applyMigrationsAfter(client, MIGRATION)
    await client.execute('INSERT INTO content_packs (id, key, name) VALUES (1, \'fake\', \'Paquet factice\')')
    await client.execute('INSERT INTO items (id, name, item_type, properties, description, pack_id) VALUES (900, \'Gamelle\', \'equipment\', \'{}\', \'Privé\', 1)')
    await seedItems(db)
    expect((await readItems('id = 900'))[0]).toMatchObject({ description: 'Privé', pack_id: 1 })
    expect(await readItems('name = \'Gamelle\' AND pack_id IS NULL')).toHaveLength(1)
  })

  it('sur une base vierge, garde les identifiants du seed', async () => {
    const fresh = createClient({ url: ':memory:' })
    await replayMigrations(fresh)
    await seedItems(drizzle(fresh, { schema, casing: 'snake_case' }) as unknown as Db)
    const rows = (await fresh.execute('SELECT id, name FROM items')).rows
    expect(new Map(rows.map(r => [Number(r.id), r.name]))).toEqual(new Map(itemsData.map(i => [i.id, i.name])))
  })
})
