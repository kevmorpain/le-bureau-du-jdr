import { beforeEach, describe, expect, it } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import type { Effect, ExtractEffect } from '../../server/db/schema/effects'
import { characterSpecies } from '../../server/db/seeds/data/character_species'
import { elf } from '../../server/db/seeds/data/elf'
import { tiefling } from '../../server/db/seeds/data/tiefling'
import { warlockInvocations } from '../../server/db/seeds/data/warlock_invocations'
import { applyMigration, replayMigrations } from '../fixtures/migrations'

const MIGRATION = '0193_spell_uses.sql'

type SpellGrant = ExtractEffect<'spell_grant'>['value']
interface Source { name: string, type: string, grants: SpellGrant[] }

const toSource = (type: string) => ({ name, effects = [] }: { name: string, effects?: Effect[] }): Source[] => {
  const grants = effects.flatMap(effect => (effect.type === 'spell_grant' ? [effect.value] : []))
  return grants.length ? [{ name, type, grants }] : []
}
const SOURCES: Source[] = [
  ...characterSpecies.flatMap(species => species.traits).flatMap(toSource('species_trait')),
  ...[elf, tiefling].flatMap(species => species.lineages).flatMap(lineage => lineage.traits).flatMap(toSource('lineage_feature')),
  ...warlockInvocations.flatMap(toSource('eldritch_invocation')),
]

let client: Client

const getAll = async (sql: string) => (await client.execute(sql)).rows.map(row => ({ ...row }))
const toOldJson = ({ slotUse: _, ...grant }: SpellGrant, type: string) =>
  JSON.stringify(type === 'eldritch_invocation' ? { ...grant, countPerLongRest: grant.countPerLongRest ?? 0 } : grant)

const addFeature = (id: number, name: string, type: string, pack: number | null = null) =>
  client.execute({ sql: 'INSERT INTO features (id, name, feature_type, pack_id) VALUES (?, ?, ?, ?)', args: [id, name, type, pack] })
const link = async (feature: number, value: string) => {
  await client.execute({
    sql: 'INSERT INTO effects (type, value) SELECT \'spell_grant\', ?1 WHERE NOT EXISTS (SELECT 1 FROM effects WHERE type = \'spell_grant\' AND value = ?1)',
    args: [value],
  })
  await client.execute({
    sql: 'INSERT INTO feature_effects (feature_id, effect_id) SELECT ?, id FROM effects WHERE type = \'spell_grant\' AND value = ?', args: [feature, value],
  })
}
const getValues = async (feature: number) => (await getAll(`
  SELECT e.value FROM feature_effects fe JOIN effects e ON e.id = fe.effect_id WHERE fe.feature_id = ${feature} ORDER BY e.value`)).map(row => row.value)

beforeEach(async () => {
  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client, { before: MIGRATION })
  await client.execute('INSERT INTO content_packs (id, key, name) VALUES (1, \'fake\', \'Factice\')')
})

describe('migration 0193', () => {
  it('écrit exactement ce que les seeds recherchent, pour chaque capacité publique', async () => {
    expect(SOURCES.flatMap(source => source.grants)).toHaveLength(34)
    for (const [id, { name, type, grants }] of SOURCES.entries()) {
      await addFeature(id, name, type)
      for (const grant of grants) await link(id, toOldJson(grant, type))
    }
    await applyMigration(client, MIGRATION)
    for (const [id, { name, grants }] of SOURCES.entries()) {
      expect(await getValues(id), name).toEqual(grants.map(grant => JSON.stringify(grant)).sort())
    }
    expect(await getAll('SELECT id FROM effects WHERE type = \'spell_grant\' AND value NOT LIKE \'%slotUse%\'')).toEqual([])
    expect(await getAll('SELECT name FROM sqlite_master WHERE name LIKE \'\\_\\_spell%\' ESCAPE \'\\\'')).toEqual([])
  })

  it('sépare une ligne partagée, sans toucher à celle d\'un paquet', async () => {
    const shared = JSON.stringify({ level: 1, spellcastingAbility: 'cha', spellName: 'Lueurs féeriques', countPerLongRest: 1, unlockLevel: 3 })
    await addFeature(1, 'Magie drow', 'lineage_feature')
    await addFeature(2, 'Magie des fées', 'species_trait')
    await addFeature(3, 'Magie des fées', 'species_trait', 1)
    for (const feature of [1, 2, 3]) await link(feature, shared)
    await applyMigration(client, MIGRATION)
    const getSlotUse = async (feature: number) => JSON.parse(String((await getValues(feature))[0])).slotUse
    expect([await getSlotUse(1), await getSlotUse(2), await getSlotUse(3)]).toEqual(['none', 'optional', undefined])
  })

  it('corrige le nom du sort dans la description publique du Drow', async () => {
    await addFeature(1, 'Magie drow', 'lineage_feature')
    await addFeature(2, 'Magie drow', 'species_trait', 1)
    await client.execute('UPDATE features SET description = \'lancer Feu féerique une fois\'')
    await applyMigration(client, MIGRATION)
    expect(await getAll('SELECT description FROM features ORDER BY id')).toEqual([
      { description: 'lancer Lueurs féeriques une fois' }, { description: 'lancer Feu féerique une fois' },
    ])
  })
})
