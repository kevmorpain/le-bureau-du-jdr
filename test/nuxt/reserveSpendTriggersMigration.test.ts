import { describe, it, expect, beforeAll } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import type { FeatureMeta } from '../../server/db/schema/features'
import { clercSubclasses } from '../../server/db/seeds/data/clerc'
import { maneuverFeatures } from '../../server/db/seeds/data/maneuvers'
import { moineFeatures } from '../../server/db/seeds/data/moine'
import { applyMigration, replayMigrations } from '../fixtures/migrations'

const MIGRATION = '0198_reserve_spend_triggers.sql'

const OLD_KI_SPENDS = [
  { label: 'Défense patiente', amount: 1 },
  { label: 'Déluge de coups', amount: 1 },
  { label: 'Déplacement aérien', amount: 1 },
  { label: 'Parade de projectiles (renvoi)', amount: 1, minClassLevel: 3 },
  { label: 'Frappe étourdissante', amount: 1, minClassLevel: 5 },
  { label: 'Âme de diamant', amount: 1, minClassLevel: 14 },
  { label: 'Vide immaculé', amount: 4, minClassLevel: 18 },
  { label: 'Projection astrale', amount: 8, minClassLevel: 18 },
]
const OLD_DESERTION = 'Au niveau 18, vous maîtrisez deux façons de projeter votre ki : **Vide immaculé (4 ki)**…'

const monk = (name: string) => moineFeatures.find(f => f.name === name)!
const guidedStrike = clercSubclasses.flatMap(s => s.features).find(f => f.name === 'Conduit divin : Frappe guidée')!

let client: Client

const insert = async (sql: string, args: (string | number | null)[]) =>
  Number((await client.execute({ sql, args })).lastInsertRowid)

interface Row { name: string, featureType: string, meta: FeatureMeta | null, description?: string, tag?: string | null, ruleset?: string, packId?: number | null }

const feature = ({ name, featureType, meta, description = '', tag = null, ruleset = '5', packId = null }: Row) => insert(
  'INSERT INTO features (name, description, feature_type, level_required, ruleset, pack_id, tag, meta) VALUES (?, ?, ?, 1, ?, ?, ?, ?)',
  [name, description, featureType, ruleset, packId, tag, meta === null ? null : JSON.stringify(meta)],
)

const rowOf = async (id: number) => {
  const row = (await client.execute({ sql: 'SELECT description, meta FROM features WHERE id = ?', args: [id] })).rows[0]!
  return { description: row.description, meta: row.meta == null ? null : JSON.parse(String(row.meta)) }
}

const oldManeuverMeta: FeatureMeta = { cost: { resource: 'superiority_dice', amount: 1 } }
const oldKiMeta = (): FeatureMeta => ({ ...monk('Ki').meta, spends: OLD_KI_SPENDS })
const ids: Record<string, number> = {}

beforeAll(async () => {
  client = createClient({ url: ':memory:' })
  await replayMigrations(client, { before: MIGRATION })
  await client.execute('PRAGMA foreign_keys = OFF')
  const pack = await insert('INSERT INTO content_packs (key, name) VALUES (?, ?)', ['private', 'Paquet'])

  for (const m of maneuverFeatures) ids[m.name] = await feature({ name: m.name, featureType: 'subclass_feature', tag: 'maneuver', meta: oldManeuverMeta })
  ids.guided = await feature({ name: guidedStrike.name, featureType: 'subclass_feature', meta: { cost: { resource: 'channel_divinity', amount: 1 } } })
  ids.stunning = await feature({ name: 'Frappe étourdissante', featureType: 'class_feature', meta: null })
  ids.ki = await feature({ name: 'Ki', featureType: 'class_feature', meta: oldKiMeta() })
  ids.desertion = await feature({ name: 'Désertion de l\'âme', featureType: 'class_feature', meta: null, description: OLD_DESERTION })

  ids.packManeuver = await feature({ name: 'Croc-en-jambe', featureType: 'subclass_feature', tag: 'maneuver', meta: oldManeuverMeta, packId: pack })
  ids.ki55 = await feature({ name: 'Ki', featureType: 'class_feature', meta: oldKiMeta(), ruleset: '5.5' })
  ids.stunningOption = await feature({ name: 'Frappe étourdissante', featureType: 'feat', meta: null })

  for (let pass = 0; pass < 2; pass++) await applyMigration(client, MIGRATION)
})

describe('migration 0198 — déclencheurs des dépenses de réserve', () => {
  it('pose le meta du seed sur chaque manœuvre, même rejouée', async () => {
    for (const m of maneuverFeatures) expect((await rowOf(ids[m.name]!)).meta, m.name).toEqual(m.meta)
  })

  it('pose le déclencheur de Frappe guidée, le coût de Frappe étourdissante et les dépenses du Ki', async () => {
    expect((await rowOf(ids.guided!)).meta).toEqual(guidedStrike.meta)
    expect((await rowOf(ids.stunning!)).meta).toEqual(monk('Frappe étourdissante').meta)
    expect((await rowOf(ids.ki!)).meta).toEqual(monk('Ki').meta)
  })

  it('corrige la description de Désertion de l\'âme', async () => {
    expect((await rowOf(ids.desertion!)).description).toBe(monk('Désertion de l\'âme').description)
  })

  it('ne touche ni un homonyme privé, ni la 5.5, ni une capacité d\'un autre type', async () => {
    expect((await rowOf(ids.packManeuver!)).meta).toEqual(oldManeuverMeta)
    expect((await rowOf(ids.ki55!)).meta).toEqual(oldKiMeta())
    expect((await rowOf(ids.stunningOption!)).meta).toBeNull()
  })
})
