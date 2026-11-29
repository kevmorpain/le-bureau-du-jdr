import { beforeEach, describe, expect, it } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { CREATURE_TYPES_BY_SPECIES } from '../../server/db/seeds/data/creatureTypes'
import { applyMigration, replayMigrations } from '../fixtures/migrations'

const MIGRATION = '0192_granted_content.sql'

let client: Client

const run = (sql: string) => client.execute(sql)
const getAll = async (sql: string) => (await run(sql)).rows.map(row => ({ ...row }))
const toGrant = (spellName: string) => JSON.stringify({ level: 1, spellcastingAbility: 'cha', spellName, countPerLongRest: 1, unlockLevel: 3 })
const insertEffect = (id: number, value: string) =>
  client.execute({ sql: 'INSERT INTO effects (id, type, value) VALUES (?, \'spell_grant\', ?)', args: [id, value] })
const getLinks = () => getAll(`
  SELECT fe.feature_id AS feature, json_extract(e.value, '$.spellName') AS spell
  FROM feature_effects fe JOIN effects e ON e.id = fe.effect_id ORDER BY feature, spell`)

beforeEach(async () => {
  client = createClient({ url: ':memory:' })
  await replayMigrations(client, { before: MIGRATION })
  await run('INSERT INTO content_packs (id, key, name) VALUES (1, \'fake\', \'Factice\')')
  for (const [id, pack] of [[1, 'NULL'], [2, 'NULL'], [3, '1']]) {
    await run(`INSERT INTO features (id, name, feature_type, pack_id) VALUES (${id}, 'F${id}', 'species_trait', ${pack})`)
  }
})

describe('migration 0192', () => {
  it('donne aux traits publics le nom des sorts, sans toucher au contenu privé', async () => {
    await insertEffect(1, toGrant('faerie_fire'))
    await insertEffect(2, toGrant('darkness'))
    await insertEffect(3, toGrant('Autre sort'))
    for (const [feature, effect] of [[1, 1], [1, 2], [2, 1], [2, 3], [3, 1]]) {
      await run(`INSERT INTO feature_effects (feature_id, effect_id) VALUES (${feature}, ${effect})`)
    }
    await applyMigration(client, MIGRATION)
    expect(await getLinks()).toEqual([
      { feature: 1, spell: 'Lueurs féeriques' }, { feature: 1, spell: 'Ténèbres' },
      { feature: 2, spell: 'Autre sort' }, { feature: 2, spell: 'Lueurs féeriques' },
      { feature: 3, spell: 'faerie_fire' },
    ])
    expect(await getAll('SELECT id FROM effects WHERE value LIKE \'%"darkness"%\'')).toEqual([])
    const [row] = await getAll('SELECT value FROM effects WHERE value LIKE \'%Lueurs%\'')
    expect(row!.value).toBe(toGrant('Lueurs féeriques'))
  })

  it('réutilise l\'effet qui a déjà le bon nom', async () => {
    await insertEffect(1, toGrant('faerie_fire'))
    await insertEffect(2, toGrant('Lueurs féeriques'))
    await run('INSERT INTO feature_effects (feature_id, effect_id) VALUES (1, 1), (2, 2)')
    await applyMigration(client, MIGRATION)
    expect(await getAll('SELECT feature_id AS feature, effect_id AS effect FROM feature_effects ORDER BY feature'))
      .toEqual([{ feature: 1, effect: 2 }, { feature: 2, effect: 2 }])
    expect(await getAll('SELECT id FROM effects WHERE type = \'spell_grant\'')).toEqual([{ id: 2 }])
  })

  it('donne les mêmes types de créature que le seed, aux seules espèces publiques', async () => {
    const names = [...Object.keys(CREATURE_TYPES_BY_SPECIES), 'Espèce inconnue']
    for (const name of names) await client.execute({ sql: 'INSERT INTO character_species (name, size, speed) VALUES (?, \'M\', 9)', args: [name] })
    await run('INSERT INTO character_species (name, size, speed, pack_id) VALUES (\'Fadette\', \'M\', 9, 1)')
    await applyMigration(client, MIGRATION)
    for (const { name, types, pack } of await getAll('SELECT name, creature_types AS types, pack_id AS pack FROM character_species')) {
      const expected = pack === null ? CREATURE_TYPES_BY_SPECIES[name as string] : undefined
      expect(JSON.parse((types as string | null) ?? 'null'), name as string).toEqual(expected ?? null)
    }
  })

  it('garde les tables publiques, uniques par clé, sans bloquer celles d\'un paquet', async () => {
    const insert = (pack: string, contentKey = 'NULL') =>
      run(`INSERT INTO roll_tables (key, name, die, entries, pack_id, content_key) VALUES ('confusion', 'T', 4, '[]', ${pack}, ${contentKey})`)
    await run('INSERT INTO roll_tables (key, name, die, entries) VALUES (\'confusion\', \'T\', 4, \'[]\')')
    await applyMigration(client, MIGRATION)
    await expect(insert('NULL')).rejects.toThrow(/UNIQUE/)
    await insert('1', '\'confusion\'')
    await expect(insert('1', '\'confusion\'')).rejects.toThrow(/UNIQUE/)
    expect(await getAll('SELECT count(*) AS n FROM roll_tables')).toEqual([{ n: 2 }])
  })
})
