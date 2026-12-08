import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../server/db/schema'
import { createCharacter, createCharacterSchema } from '../../server/utils/characterCreate'
import { characterLevelUp, levelUpSchema } from '../../server/utils/characterLevelUp'
import { loadSheetSpells } from '../../server/utils/sheetSpells'
import { replayMigrations } from '../fixtures/migrations'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TestDb = any

const database = vi.hoisted(() => ({ current: null as TestDb }))
vi.mock('~~/server/utils/db', async () => ({
  schema: await import('../../server/db/schema'),
  db: new Proxy({}, { get: (_, prop) => database.current[prop] }),
}))

const FAIRY_SPELLS = ['Agrandissement/rapetissement', 'Druidisme', 'Lueurs féeriques']

let client: Client
let db: TestDb
let fighterId: number

const getId = async (sql: string, ...args: string[]): Promise<number> => Number((await client.execute({ sql, args })).rows[0]!.id)

beforeAll(async () => {
  client = createClient({ url: ':memory:' })
  await replayMigrations(client)
  db = drizzle(client, { schema, casing: 'snake_case' })
  database.current = db
  const seeds = await import('../../server/db/seeds') as unknown as Record<string, () => Promise<unknown>>
  for (const name of ['abilityScores', 'damageTypes', 'magicSchools', 'rollTables', 'characterSpecies', 'classes', 'backgrounds', 'guerrier', 'spells', 'feats', 'lineages']) {
    await seeds[name]!()
  }
  await db.insert(schema.users).values({ id: 1, provider: 'discord', providerUserId: 'member', name: 'Membre' })
  fighterId = await getId('SELECT id FROM classes WHERE name = ?', 'Guerrier')
}, 60000)

beforeEach(async () => {
  await db.delete(schema.characterSheets)
})

const create = async (species: string, level: number, { lineage = '', ...over }: Record<string, unknown> = {}): Promise<number> => {
  const speciesId = await getId('SELECT id FROM character_species WHERE name = ?', species)
  return (await createCharacter(db, createCharacterSchema.parse({
    name: 'Test', hpBase: 10 + 6 * (level - 1), classId: fighterId, level, speciesId,
    ...(lineage ? { selectedLineageId: await getId('SELECT id FROM species_lineages WHERE name = ?', lineage as string) } : {}),
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, classSkills: [], spellIds: [], ...over,
  }), 1)).id
}
const raiseTo = async (id: number, level: number, feat?: object) => {
  const subclassId = await getId(`SELECT id FROM subclasses WHERE class_id = ${fighterId} LIMIT 1`)
  const current = Number((await client.execute(`SELECT level FROM character_classes WHERE character_sheet_id = ${id}`)).rows[0]!.level)
  for (let next = current + 1; next <= level; next++) {
    const over = { ...(next === 3 ? { subclassId } : {}), ...(next === 4 ? feat : {}) }
    await characterLevelUp(db, id, levelUpSchema.parse({ classId: fighterId, isMulticlass: false, hpDie: 6, ...over }))
  }
}
const getSpells = async (id: number) => (await loadSheetSpells(db, id)).map(row => row.spell.name).sort()

describe('sorts donnés par une espèce publique', () => {
  it.each([
    ['Fadette', '', FAIRY_SPELLS.slice(1, 2), FAIRY_SPELLS.slice(1), FAIRY_SPELLS],
    ['Elfe', 'Drow', ['Lumières dansantes'], ['Lueurs féeriques', 'Lumières dansantes'], ['Lueurs féeriques', 'Lumières dansantes', 'Ténèbres']],
    ['Elfe noir', '', ['Lumières dansantes'], ['Lueurs féeriques', 'Lumières dansantes'], ['Lueurs féeriques', 'Lumières dansantes', 'Ténèbres']],
    ['Tieffelin', 'Asmodée', ['Thaumaturgie'], ['Représailles infernales', 'Thaumaturgie'], ['Représailles infernales', 'Thaumaturgie', 'Ténèbres']],
  ])('%s %s : aux niveaux 1, 3 et 5, à la création comme en montant', async (species, lineage, first, third, fifth) => {
    for (const [level, expected] of [[1, first], [3, third], [5, fifth]] as const) {
      expect(await getSpells(await create(species, level, { lineage })), `créé au niveau ${level}`).toEqual(expected)
      const raised = await create(species, 1, { lineage })
      await raiseTo(raised, level)
      expect(await getSpells(raised), `monté au niveau ${level}`).toEqual(expected)
    }
  })

  it('tous les noms donnés désignent un sort', async () => {
    const { rows } = await client.execute(`
      SELECT DISTINCT json_extract(e.value, '$.spellName') AS name FROM effects e JOIN feature_effects fe ON fe.effect_id = e.id
      WHERE e.type = 'spell_grant' AND name NOT IN (SELECT name FROM spells)`)
    expect(rows).toEqual([])
  })

  it('une ancienne fiche, où ils sont enregistrés, n\'a pas de doublon', async () => {
    const id = await create('Fadette', 5)
    for (const name of FAIRY_SPELLS) {
      await db.insert(schema.characterSpells).values({
        characterSheetId: id, spellId: await getId('SELECT id FROM spells WHERE name = ?', name), isKnown: true, source: 'species',
      })
    }
    expect(await getSpells(id)).toEqual(FAIRY_SPELLS)
  })
})

it('toutes les espèces publiques ont un type de créature', async () => {
  const { rows } = await client.execute('SELECT name, creature_types AS types FROM character_species')
  expect(rows).toHaveLength(20)
  expect(rows.filter(row => row.types === null).map(row => row.name)).toEqual([])
  expect(rows.filter(row => row.types !== '["humanoid"]').map(row => row.name)).toEqual(['Fadette'])
})

describe('Faveur des fées', () => {
  it.each([['à la création', true], ['en montant de niveau', false]])('donne ses deux sorts %s, avec la caractéristique du don', async (_, isCreation) => {
    const featureId = await getId('SELECT id FROM features WHERE name = ? AND feature_type = \'feat\'', 'Faveur des fées')
    const spellId = await getId('SELECT id FROM spells WHERE name = ?', 'Injonction')
    const choices = { ability: 'wis', spellId }
    const id = await create('Humain', isCreation ? 4 : 3, isCreation ? { asiFeats: [{ classLevel: 4, featureId, choices }] } : {})
    if (!isCreation) await raiseTo(id, 4, { asiChoice: 'feat', featureId, featChoices: choices })

    expect(await getSpells(id)).toEqual(['Foulée brumeuse', 'Injonction'])
    for (const row of await loadSheetSpells(db, id)) {
      expect(row).toMatchObject({ source: 'feat', isGrantOnly: false, grants: [{ abilities: ['wis'], castLevel: row.spell.level, uses: { kind: 'spell', max: 1 }, slotUse: 'optional' }] })
    }
  })
})
