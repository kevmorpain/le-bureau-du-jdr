import { describe, it, expect, beforeAll } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { warlockInvocationFeatures } from '../../server/db/seeds/data/warlock_invocations'
import { applyMigration, replayMigrations } from '../fixtures/migrations'

const MIGRATION = '0197_gift_of_the_protectors.sql'
const NAME = 'Don des protecteurs'
const OLD_DESCRIPTION = 'Quand une créature visible dont le nom est inscrit dans votre Livre des Ombres tombe à 0 point de vie…'

let client: Client
const ids: Record<string, number> = {}

const insert = async (sql: string, args: (string | number | null)[] = []) =>
  Number((await client.execute({ sql, args })).lastInsertRowid)

const feature = ({ featureType = 'eldritch_invocation', ruleset = '5', packId = null }: { featureType?: string, ruleset?: string, packId?: number | null } = {}) =>
  insert(
    'INSERT INTO features (name, description, feature_type, level_required, ruleset, pack_id) VALUES (?, ?, ?, ?, ?, ?)',
    [NAME, OLD_DESCRIPTION, featureType, 9, ruleset, packId],
  )

const rowOf = async (id: number) => {
  const row = (await client.execute({ sql: 'SELECT description, max_uses_formula, recharge_type FROM features WHERE id = ?', args: [id] })).rows[0]!
  return {
    description: row.description,
    maxUsesFormula: row.max_uses_formula == null ? null : JSON.parse(String(row.max_uses_formula)),
    rechargeType: row.recharge_type,
  }
}

const untouched = { description: OLD_DESCRIPTION, maxUsesFormula: null, rechargeType: null }

beforeAll(async () => {
  client = createClient({ url: ':memory:' })
  await replayMigrations(client, { before: MIGRATION })
  await client.execute('PRAGMA foreign_keys = OFF')
  const pack = await insert('INSERT INTO content_packs (key, name) VALUES (?, ?)', ['private', 'Paquet'])

  ids.public = await feature()
  ids.packHomonym = await feature({ packId: pack })
  ids.homonym55 = await feature({ ruleset: '5.5' })
  ids.otherType = await feature({ featureType: 'class_feature' })

  for (let pass = 0; pass < 2; pass++) await applyMigration(client, MIGRATION)
})

describe('migration 0197 — Don des protecteurs', () => {
  it('pose le compteur et la description du seed, même rejouée', async () => {
    const seed = warlockInvocationFeatures.find(f => f.name === NAME)!
    expect(seed.maxUsesFormula).toEqual({ op: 'fixed', value: 1 })
    expect(seed.rechargeType).toBe('long_rest')
    expect(await rowOf(ids.public!)).toEqual({
      description: seed.description,
      maxUsesFormula: seed.maxUsesFormula,
      rechargeType: seed.rechargeType,
    })
  })

  it('ne touche ni un homonyme privé, ni la 5.5, ni une capacité d\'un autre type', async () => {
    expect(await rowOf(ids.packHomonym!)).toEqual(untouched)
    expect(await rowOf(ids.homonym55!)).toEqual(untouched)
    expect(await rowOf(ids.otherType!)).toEqual(untouched)
  })
})
