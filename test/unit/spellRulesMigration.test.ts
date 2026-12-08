import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../server/db/schema'
import seedClasses from '../../server/db/seeds/classes'
import seedBard from '../../server/db/seeds/barde'
import seedFighter from '../../server/db/seeds/guerrier'
import seedRogue from '../../server/db/seeds/roublard'
import { classesData } from '../../server/db/seeds/data/classes'
import { spellRulesSchema, subclassSpellRulesSchema } from '../../shared/rules/spellRules'
import { subclassSpellcasting } from '../fixtures/spellcasting'
import { applyMigration, applyMigrationsAfter, replayMigrations } from '../fixtures/migrations'

const MIGRATION = '0188_spell_rules.sql'
const PACK = 1
const SUBCLASSES = [['Barde', 'Collège du savoir'], ['Guerrier', 'Chevalier occulte'], ['Roublard', 'Escroc arcanique']] as const

const holder = vi.hoisted(() => ({ db: undefined as unknown }))
vi.mock('~~/server/utils/db', async () => ({
  schema: await import('../../server/db/schema'),
  db: new Proxy({}, { get: (_, prop) => Reflect.get(holder.db as object, prop) }),
}))

let client: Client

const openDb = async (options: Parameters<typeof replayMigrations>[1] = {}) => {
  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client, options)
  holder.db = drizzle(client, { schema, casing: 'snake_case' })
  await client.execute(`INSERT INTO content_packs (id, key, name) VALUES (${PACK}, 'fake', 'Paquet factice')`)
}

const insertClass = async (name: string, over: { ruleset?: string, packId?: number } = {}) => {
  const { lastInsertRowid } = await client.execute({
    sql: 'INSERT INTO classes (name, hit_dice, ruleset, pack_id) VALUES (?, ?, ?, ?)',
    args: [name, '1d8', over.ruleset ?? '5', over.packId ?? null],
  })
  return Number(lastInsertRowid)
}
const insertSubclass = async (classId: number, name: string, packId: number | null = null) => {
  const { lastInsertRowid } = await client.execute({ sql: 'INSERT INTO subclasses (class_id, name, pack_id) VALUES (?, ?, ?)', args: [classId, name, packId] })
  return Number(lastInsertRowid)
}

/** Raw text, so that a seed run after the migration has nothing to rewrite. */
const readPublicRules = async () => ({
  classes: (await client.execute('SELECT name, spell_rules FROM classes WHERE ruleset = \'5\' AND pack_id IS NULL ORDER BY name')).rows.map(r => [r.name, r.spell_rules]),
  subclasses: (await client.execute(`
    SELECT s.name, s.spell_rules, s.spellcasting_ability FROM subclasses s JOIN classes c ON c.id = s.class_id
    WHERE c.ruleset = '5' AND c.pack_id IS NULL AND s.pack_id IS NULL AND s.spell_rules IS NOT NULL ORDER BY s.name
  `)).rows.map(r => [r.name, r.spell_rules, r.spellcasting_ability]),
})

const EXPECTED = {
  classes: classesData.map(c => [c.name, c.spellRules && JSON.stringify(c.spellRules)]).sort((a, b) => (a[0]! < b[0]! ? -1 : 1)),
  subclasses: SUBCLASSES.map(([, name]) => {
    const { spellRules, spellcastingAbility } = subclassSpellcasting(name)
    return [name, JSON.stringify(spellRules), spellcastingAbility]
  }).sort((a, b) => (a[0]! < b[0]! ? -1 : 1)),
}

describe('règles de sorts — migration 0188 sur une base déjà remplie', () => {
  let homonymIds: { classes: number[], subclasses: number[] }

  beforeEach(async () => {
    await openDb({ before: MIGRATION })
    homonymIds = { classes: [], subclasses: [] }
    for (const { name } of classesData) {
      const publicId = await insertClass(name)
      const others = [await insertClass(name, { ruleset: '5.5' }), await insertClass(name, { packId: PACK })]
      homonymIds.classes.push(...others)
      const subclassName = SUBCLASSES.find(([className]) => className === name)?.[1]
      if (!subclassName) continue
      await insertSubclass(publicId, subclassName)
      await insertSubclass(publicId, 'Autre sous-classe')
      homonymIds.subclasses.push(
        await insertSubclass(publicId, subclassName, PACK),
        await insertSubclass(others[0]!, subclassName),
        await insertSubclass(others[1]!, subclassName, PACK),
      )
    }
    await applyMigration(client, MIGRATION)
  })

  it('remplit les 8 classes lanceuses et les 3 sous-classes avec les valeurs du seed, qui passent le schéma', async () => {
    const rules = await readPublicRules()
    expect(rules).toEqual(EXPECTED)
    expect(rules.classes.filter(([, value]) => value != null)).toHaveLength(8)
    for (const [name, value] of rules.classes) {
      if (value != null) expect(spellRulesSchema.safeParse(JSON.parse(String(value))).success, String(name)).toBe(true)
    }
    for (const [name, value] of rules.subclasses) {
      expect(subclassSpellRulesSchema.safeParse(JSON.parse(String(value))).success, String(name)).toBe(true)
    }
  })

  it('ne touche ni un homonyme privé ni un homonyme 5.5', async () => {
    expect(homonymIds.classes).toHaveLength(24)
    expect(homonymIds.subclasses).toHaveLength(9)
    for (const table of ['classes', 'subclasses'] as const) {
      const { rows } = await client.execute(`SELECT spell_rules, spellcasting_ability FROM ${table} WHERE id IN (${homonymIds[table].join(',')})`)
      expect(rows).toHaveLength(homonymIds[table].length)
      for (const row of rows) expect([row.spell_rules, row.spellcasting_ability]).toEqual([null, null])
    }
  })

  it('le seed relancé ensuite ne change aucune règle', async () => {
    await applyMigrationsAfter(client, MIGRATION)
    const privateRules = '{"learning":"fake"}'
    await client.execute(`UPDATE classes SET spell_rules = '${privateRules}' WHERE pack_id IS NOT NULL`)
    await client.execute(`UPDATE subclasses SET spell_rules = '${privateRules}' WHERE pack_id IS NOT NULL`)

    expect(await seedClasses()).toMatchObject({ inserted: 0 })
    for (const seed of [seedBard, seedFighter, seedRogue]) await seed()

    expect(await readPublicRules()).toEqual(EXPECTED)
    expect((await client.execute(`SELECT id FROM classes WHERE spell_rules = '${privateRules}'`)).rows).toHaveLength(12)
    expect((await client.execute(`SELECT id FROM subclasses WHERE spell_rules = '${privateRules}'`)).rows).toHaveLength(6)
    expect(await seedClasses()).toMatchObject({ inserted: 0, updated: 0, skipped: 12 })
  })
})

describe('règles de sorts — texte mal formé', () => {
  it.each(['classes', 'subclasses'])('est refusé par la base : %s', async (table) => {
    await openDb()
    await insertSubclass(await insertClass('Classe factice'), 'Sous-classe factice')
    const write = (value: string | null) => client.execute({ sql: `UPDATE ${table} SET spell_rules = ?`, args: [value] })
    await expect(write('{not json')).rejects.toThrow(/CHECK constraint failed/)
    await expect(write('')).rejects.toThrow(/CHECK constraint failed/)
    expect((await write('{"learning":"known"}')).rowsAffected).toBe(1)
    expect((await write(null)).rowsAffected).toBe(1)
  })
})

describe('règles de sorts — base vierge seedée après les migrations', () => {
  it('pose les mêmes valeurs, même si un homonyme privé existe déjà', async () => {
    await openDb()
    const privateId = await insertClass('Magicien', { packId: PACK })

    expect(await seedClasses()).toMatchObject({ inserted: 12 })
    for (const seed of [seedBard, seedFighter, seedRogue]) await seed()

    expect(await readPublicRules()).toEqual(EXPECTED)
    const { rows } = await client.execute(`SELECT spell_rules FROM classes WHERE id = ${privateId}`)
    expect(rows[0]!.spell_rules).toBeNull()
  })

  it('remet une règle publique modifiée à la valeur du seed', async () => {
    await openDb()
    await seedClasses()
    await seedBard()
    await client.execute('UPDATE classes SET spell_rules = NULL WHERE name = \'Barde\'')
    await client.execute('UPDATE subclasses SET spell_rules = NULL')

    expect(await seedClasses()).toMatchObject({ updated: 1, skipped: 11 })
    await seedBard()
    expect((await readPublicRules()).classes).toEqual(EXPECTED.classes)
    expect((await readPublicRules()).subclasses).toEqual(EXPECTED.subclasses.filter(([name]) => name === 'Collège du savoir'))
  })
})
