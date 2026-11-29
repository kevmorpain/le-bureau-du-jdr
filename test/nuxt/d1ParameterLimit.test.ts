import { describe, it, expect, beforeEach } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import type { Table } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../server/db/schema'
import { loadClassFeatures, loadFeats, loadInvocations } from '../../server/utils/catalogSources'
import { createCharacter, createCharacterSchema } from '../../server/utils/characterCreate'
import { characterLevelUp, levelUpSchema } from '../../server/utils/characterLevelUp'
import { loadCharacterSheet } from '../../server/utils/characterSheetLoader'
import { choicePickWriteStmts } from '../../server/utils/choicePicks'
import { chunkRows, D1_MAX_PARAMETERS } from '../../server/utils/chunkRows'
import { featurePickStmts } from '../../server/utils/featurePicks'
import { replayMigrations } from '../fixtures/migrations'

// libsql accepts thousands of parameters where D1 stops at 100: this client refuses what D1 would.
function enforceD1Limit(client: Client): Client {
  const check = (stmt: unknown) => {
    const args = Array.isArray(stmt) ? stmt[1] : (stmt as { args?: unknown } | null)?.args
    const count = Array.isArray(args) ? args.length : Object.keys(args ?? {}).length
    if (count > D1_MAX_PARAMETERS) throw new Error(`too many SQL variables (${count})`)
  }
  return new Proxy(client, {
    get(target, prop) {
      if (prop === 'execute') {
        return (stmt: never, args?: never) => {
          check(args === undefined ? stmt : [stmt, args])
          return args === undefined ? target.execute(stmt) : target.execute(stmt, args)
        }
      }
      if (prop === 'batch') {
        return (stmts: never[], mode: never) => {
          stmts.forEach(check)
          return target.batch(stmts, mode)
        }
      }
      const value = Reflect.get(target, prop)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

const OWNER = 1
const CLASS = 1
const MANY = 60
const MORE_THAN_THE_LIMIT = 120
const range = (count: number, from = 1) => Array.from({ length: count }, (_, i) => from + i)

let client: Client
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let seedDb: any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any

const createInput = (over: Record<string, unknown> = {}) => createCharacterSchema.parse({
  name: 'Test',
  hpBase: 8,
  classId: CLASS,
  level: 1,
  speciesId: 1,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  classSkills: [],
  spellIds: [],
  ...over,
})

const insertOneByOne = async (table: never, rows: object[]) => {
  for (const row of rows) await seedDb.insert(table).values(row)
}

beforeEach(async () => {
  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  seedDb = drizzle(client, { schema, casing: 'snake_case' })
  db = drizzle(enforceD1Limit(client), { schema, casing: 'snake_case' })

  await seedDb.insert(schema.users).values({ id: OWNER, provider: 'discord', providerUserId: 'x', name: 'Testeur' })
  await seedDb.insert(schema.abilityScores).values(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id })))
  await seedDb.insert(schema.magicSchools).values({ id: 1, name: 'Evocation' })
  await seedDb.insert(schema.characterSpecies).values({ id: 1, name: 'Espèce', size: 'M', speed: 9 })
  await seedDb.insert(schema.classes).values({
    id: CLASS, name: 'Classe factice', hitDice: '1d8', spellcastingType: 'full',
    spellRules: { learning: 'known', cantripsKnown: Array(20).fill(0), ritualCasting: 'none', spellsKnown: [MANY, ...Array(19).fill(2 * MANY)], anyListSpells: [] },
  })
  await insertOneByOne(schema.features as never, range(MORE_THAN_THE_LIMIT, 1000).map(id => ({
    id, name: `Capacité ${id}`, featureType: 'class_feature', classId: CLASS, levelRequired: id < 1000 + MANY ? 1 : 2,
  })))
  await insertOneByOne(schema.spells as never, range(MANY).map(id => ({
    id, name: `Sort ${id}`, level: 1, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: 1,
  })))
  await insertOneByOne(schema.spellClasses as never, range(MANY).map(spellId => ({ spellId, classId: CLASS })))
  await insertOneByOne(schema.items as never, range(MORE_THAN_THE_LIMIT, 5000).map(id => ({
    id, name: `Objet ${id}`, itemType: 'equipment', properties: { category: 'Divers' },
  })))
})

const countRows = async (table: string, where = '1') =>
  Number((await client.execute(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)).rows[0]!.n)

describe('limite de 100 paramètres par requête de D1', () => {
  it('le client de test refuse ce que D1 refuserait', async () => {
    const rows = range(12, 5000).map(itemId => ({ characterSheetId: 1, itemId }))
    await expect((async () => db.insert(schema.characterInventory).values(rows))()).rejects.toThrow()
  })

  it.each<[string, Table, (i: number) => object]>([
    ['inventaire', schema.characterInventory, (i: number) => ({ characterSheetId: 1, itemId: i, quantity: 1, isPactWeapon: false })],
    ['capacités', schema.characterFeatures, (i: number) => ({ characterSheetId: 1, featureId: i, currentUses: 0 })],
    ['sorts', schema.characterSpells, (i: number) => ({ characterSheetId: 1, spellId: i, classId: 1, isKnown: true, isPrepared: false })],
    ['choix', schema.characterChoices, (i: number) => ({ characterSheetId: 1, progressionId: i, selectedValue: 'x' })],
  ])('chunkRows garde toutes les lignes, dans l\'ordre, sous la limite : %s', (_, table, toRow) => {
    const rows = range(MANY).map(toRow)
    const chunks = chunkRows(table, rows)
    expect(chunks.flat()).toEqual(rows)
    for (const chunk of chunks) {
      expect(seedDb.insert(table).values(chunk).toSQL().params.length).toBeLessThanOrEqual(D1_MAX_PARAMETERS)
    }
    expect(chunkRows(table, [])).toEqual([])
  })

  it('crée un personnage avec beaucoup d\'objets, de sorts et de capacités', async () => {
    const { id } = await createCharacter(db, createInput({
      spellIds: range(MANY),
      inventory: range(MANY, 5000).map(itemId => ({ itemId, quantity: 2 })),
    }), OWNER)
    expect(await countRows('character_inventory', `character_sheet_id = ${id} AND quantity = 2`)).toBe(MANY)
    expect(await countRows('character_spells', `character_sheet_id = ${id}`)).toBe(MANY)
    expect(await countRows('character_features', `character_sheet_id = ${id}`)).toBe(MANY)
    expect(await countRows('character_classes', `character_sheet_id = ${id}`)).toBe(1)
  })

  it('monte de niveau avec beaucoup de capacités et de sorts', async () => {
    const { id } = await createCharacter(db, createInput(), OWNER)
    await characterLevelUp(db, id, levelUpSchema.parse({ classId: CLASS, isMulticlass: false, hpDie: 5, newSpellIds: range(MANY) }))
    expect(await countRows('character_features', `character_sheet_id = ${id}`)).toBe(MORE_THAN_THE_LIMIT)
    expect(await countRows('character_spells', `character_sheet_id = ${id}`)).toBe(MANY)
  })

  it('les points de choix et les options choisies restent sous la limite', async () => {
    const featurePicks = range(MANY).map(i => ({ progressionId: i, featureId: i }))
    const stmts = [
      ...choicePickWriteStmts(seedDb, 1, range(MANY).map(i => ({ progressionId: i, value: 'x' }))),
      ...await featurePickStmts(seedDb, { characterSheetId: 1, classId: CLASS, ruleset: '5', picks: featurePicks, choices: [] }),
    ]
    expect(stmts.length).toBeGreaterThan(3)
    for (const stmt of stmts) expect(stmt.toSQL().params.length).toBeLessThanOrEqual(D1_MAX_PARAMETERS)
  })

  it('lit les effets d\'un catalogue et d\'un inventaire de plus de 100 lignes', async () => {
    await insertOneByOne(schema.features as never, [
      ...range(MORE_THAN_THE_LIMIT, 2000).map(id => ({ id, name: `Don ${id}`, featureType: 'feat' })),
      ...range(MORE_THAN_THE_LIMIT, 3000).map(id => ({ id, name: `Manifestation ${id}`, featureType: 'eldritch_invocation', tag: 'invocation' })),
    ])
    const [effect] = await seedDb.insert(schema.effects).values({ type: 'language_proficiency', value: 'test' }).returning()
    const lastOf = (from: number) => from + MORE_THAN_THE_LIMIT - 1
    for (const featureId of [lastOf(1000), lastOf(2000), lastOf(3000)]) {
      await seedDb.insert(schema.featureEffects).values({ featureId, effectId: effect.id })
    }
    await seedDb.insert(schema.itemEffects).values({ itemId: lastOf(5000), effectId: effect.id })

    expect(await loadClassFeatures(db)).toHaveLength(1)
    const getWithEffects = (rows: { id: number, effects: unknown[] }[]) => rows.filter(r => r.effects.length).map(r => r.id)
    const feats = await loadFeats(db)
    expect(feats).toHaveLength(MORE_THAN_THE_LIMIT)
    expect(getWithEffects(feats)).toEqual([lastOf(2000)])
    expect(getWithEffects(await loadInvocations(db))).toEqual([lastOf(3000)])

    const { id } = await createCharacter(db, createInput(), OWNER)
    await insertOneByOne(schema.characterInventory as never, range(MORE_THAN_THE_LIMIT, 5000).map(itemId => ({ characterSheetId: id, itemId })))
    const sheet = await loadCharacterSheet(db, id)
    expect(sheet.inventory).toHaveLength(MORE_THAN_THE_LIMIT)
    expect(getWithEffects(sheet.inventory.map((e: { item: { id: number, effects: unknown[] } }) => e.item))).toEqual([lastOf(5000)])
  })
})

describe('création interrompue', () => {
  const getFailingDb = (failure: Error) => new Proxy(db, {
    get: (target, prop) => prop === 'batch' ? () => Promise.reject(failure) : Reflect.get(target, prop),
  })

  it('ne laisse ni fiche ni historique personnalisé, et rend l\'erreur d\'origine', async () => {
    const kept = await createCharacter(db, createInput({ customBackgroundName: 'Gardé' }), OWNER)
    const failure = new Error('batch refused')
    await expect(createCharacter(getFailingDb(failure), createInput({ customBackgroundName: 'Perdu' }), OWNER)).rejects.toBe(failure)

    expect(await countRows('character_sheets')).toBe(1)
    expect(await countRows('character_sheets', `id = ${kept.id}`)).toBe(1)
    expect(await countRows('backgrounds', 'name = \'Perdu\'')).toBe(0)
    expect(await countRows('backgrounds', 'name = \'Gardé\'')).toBe(1)
  })

  it('ne supprime rien quand la création est refusée avant l\'écriture', async () => {
    const kept = await createCharacter(db, createInput(), OWNER)
    await expect(createCharacter(db, createInput({ classId: 999 }), OWNER)).rejects.toThrow(/Classe introuvable/)
    expect(await countRows('character_sheets', `id = ${kept.id}`)).toBe(1)
  })
})
