import { describe, it, expect, beforeAll } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { moineFeatures } from '../../server/db/seeds/data/moine'
import { applyMigration, replayMigrations } from '../fixtures/migrations'

const MIGRATION = '0199_martial_arts_die.sql'
const martialArts = moineFeatures.find(f => f.name === 'Arts martiaux')!

let client: Client

const insert = async (sql: string, args: (string | number | null)[]) =>
  Number((await client.execute({ sql, args })).lastInsertRowid)

const feature = (name: string, classId: number, { ruleset = '5', packId = null }: { ruleset?: string, packId?: number | null } = {}) => insert(
  'INSERT INTO features (name, description, feature_type, level_required, class_id, ruleset, pack_id) VALUES (?, \'\', \'class_feature\', 1, ?, ?, ?)',
  [name, classId, ruleset, packId],
)

const effectsOf = async (featureId: number) => (await client.execute({
  sql: 'SELECT e.type, e.value FROM feature_effects fe JOIN effects e ON e.id = fe.effect_id WHERE fe.feature_id = ?',
  args: [featureId],
})).rows.map(row => ({ type: row.type, value: JSON.parse(String(row.value)) }))

const ids: Record<string, number> = {}

beforeAll(async () => {
  client = createClient({ url: ':memory:' })
  await replayMigrations(client, { before: MIGRATION })
  await client.execute('PRAGMA foreign_keys = OFF')
  const monk = await insert('INSERT INTO classes (name, hit_dice) VALUES (?, ?)', ['Moine', '1d8'])
  const monk55 = await insert('INSERT INTO classes (name, hit_dice, ruleset) VALUES (?, ?, ?)', ['Moine', '1d8', '5.5'])
  const other = await insert('INSERT INTO classes (name, hit_dice) VALUES (?, ?)', ['Classe privée', '1d8'])
  const pack = await insert('INSERT INTO content_packs (key, name) VALUES (?, ?)', ['private', 'Paquet'])

  ids.monk = await feature('Arts martiaux', monk)
  ids.monk55 = await feature('Arts martiaux', monk55, { ruleset: '5.5' })
  ids.other = await feature('Arts martiaux', other)
  ids.pack = await feature('Arts martiaux', monk, { packId: pack })

  for (let pass = 0; pass < 2; pass++) await applyMigration(client, MIGRATION)
})

describe('migration 0199 — dé d\'arts martiaux', () => {
  it('pose l\'effet du seed sur Arts martiaux du moine, une seule fois même rejouée', async () => {
    expect(await effectsOf(ids.monk!)).toEqual(martialArts.effects)
    expect((await client.execute('SELECT COUNT(*) AS n FROM effects WHERE type = \'martial_arts\'')).rows[0]!.n).toBe(1)
  })

  it('ignore les homonymes : 5.5, autre classe, paquet privé', async () => {
    for (const key of ['monk55', 'other', 'pack']) expect(await effectsOf(ids[key]!), key).toEqual([])
  })
})
