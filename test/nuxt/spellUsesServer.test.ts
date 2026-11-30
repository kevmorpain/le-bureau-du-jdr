import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { and, eq } from 'drizzle-orm'
import { drizzle as drizzleD1 } from 'drizzle-orm/d1'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../server/db/schema'
import { createCharacter, createCharacterSchema } from '../../server/utils/characterCreate'
import { characterLevelUp, levelUpSchema } from '../../server/utils/characterLevelUp'
import { characterRest, restSchema } from '../../server/utils/characterRest'
import { loadCharacterSheet } from '../../server/utils/characterSheetLoader'
import { learnGivenSpell } from '../../server/utils/learnGivenSpell'
import { loadSheetSpells } from '../../server/utils/sheetSpells'
import { saveSpellUse } from '../../server/utils/spellUses'
import { enforceD1Limits } from '../fixtures/d1Limits'
import { createFakeD1 } from '../fixtures/fakeD1'
import { replayMigrations } from '../fixtures/migrations'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TestDb = any

const database = vi.hoisted(() => ({ current: null as TestDb }))
vi.mock('~~/server/utils/db', async () => ({
  schema: await import('../../server/db/schema'),
  db: new Proxy({}, { get: (_, prop) => database.current[prop] }),
}))

let client: Client
let db: TestDb
let fighterId: number
let wizardId: number

const getId = async (sql: string, ...args: string[]): Promise<number> => Number((await client.execute({ sql, args })).rows[0]!.id)
const getSpellId = (name: string) => getId('SELECT id FROM spells WHERE name = ?', name)
const getFeatureId = (name: string, type: string) => getId('SELECT id FROM features WHERE name = ? AND feature_type = ?', name, type)

beforeAll(async () => {
  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  database.current = drizzle(client, { schema, casing: 'snake_case' })
  const seeds = await import('../../server/db/seeds') as unknown as Record<string, () => Promise<unknown>>
  for (const name of ['abilityScores', 'damageTypes', 'magicSchools', 'rollTables', 'characterSpecies', 'classes', 'backgrounds', 'guerrier', 'magicien', 'warlock', 'spells', 'feats', 'lineages']) {
    await seeds[name]!()
  }
  db = drizzleD1(createFakeD1(enforceD1Limits(client)), { schema })
  await db.insert(schema.users).values({ id: 1, provider: 'discord', providerUserId: 'member', name: 'Membre' })
  fighterId = await getId('SELECT id FROM classes WHERE name = ?', 'Guerrier')
  wizardId = await getId('SELECT id FROM classes WHERE name = ?', 'Magicien')
}, 120000)

beforeEach(async () => {
  await db.delete(schema.characterSheets)
})

const create = async (species: string, { lineage = '', level = 5, classId = fighterId, ...over }: Record<string, unknown> = {}): Promise<number> =>
  (await createCharacter(db, createCharacterSchema.parse({
    name: 'Test', hpBase: 6 + 4 * (Number(level) - 1), classId, level,
    speciesId: await getId('SELECT id FROM character_species WHERE name = ?', species),
    ...(lineage ? { selectedLineageId: await getId('SELECT id FROM species_lineages WHERE name = ?', lineage as string) } : {}),
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, classSkills: [], spellIds: [], ...over,
  }), 1)).id
const getSpell = async (id: number, name: string) => (await loadSheetSpells(db, id)).find(row => row.spell.name === name)
const store = async (id: number, name: string, over: Record<string, unknown> = {}) => db.insert(schema.characterSpells)
  .values({ characterSheetId: id, spellId: await getSpellId(name), isKnown: true, ...over })
const takeInvocation = async (id: number, name: string) => db.insert(schema.characterFeatures)
  .values({ characterSheetId: id, featureId: await getFeatureId(name, 'eldritch_invocation') })

describe('lancements d\'un sort donné', () => {
  it.each([
    ['Elfe', 'Drow', 'Lueurs féeriques', 1, 'none'],
    ['Elfe noir', '', 'Ténèbres', 2, 'none'],
    ['Tieffelin', 'Asmodée', 'Représailles infernales', 2, 'none'],
    ['Fadette', '', 'Agrandissement/rapetissement', 2, 'optional'],
  ])('%s %s : %s, une fois par repos long au niveau %i', async (species, lineage, name, castLevel, slotUse) => {
    expect(await getSpell(await create(species, { lineage }), name)).toMatchObject({
      source: 'species', isGrantOnly: slotUse === 'none',
      grants: [{ abilities: ['cha'], castLevel, uses: { kind: 'spell', max: 1 }, slotUse }],
    })
  })

  it('un sort mineur n\'a pas de lancement compté', async () => {
    expect(await getSpell(await create('Fadette'), 'Druidisme')).toMatchObject({ isGrantOnly: false, grants: [{ castLevel: null, uses: null }] })
  })

  it.each([
    ['Armure d\'ombres', 'Armure de mage', { kind: 'at_will' }, 'none'],
    ['Voleur des cinq destinées', 'Fléau', { kind: 'spell', max: 1 }, 'required'],
  ])('manifestation %s : son sort, sans doublon ni emplacement libre', async (invocation, name, uses, slotUse) => {
    const id = await create('Humain')
    await takeInvocation(id, invocation)
    await store(id, name, { classId: await getId('SELECT id FROM classes WHERE name = ?', 'Occultiste'), source: 'invocation' })
    const rows = (await loadSheetSpells(db, id)).filter(row => row.spell.name === name)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ source: 'invocation', isGrantOnly: true, grants: [{ name: invocation, abilities: ['cha'], castLevel: 1, uses, slotUse }] })
  })
})

describe('emplacements d\'un sort d\'espèce', () => {
  it.each([
    ['copié sur une ancienne fiche', { source: 'species' }, true],
    ['ajouté à la main sans classe', {}, true],
    ['du Livre des secrets anciens', { classId: 'wizard', source: 'book_of_ancient_secrets' }, true],
    ['connu d\'une classe', { classId: 'wizard' }, false],
  ])('%s', async (_, { classId, ...row }: { classId?: string, source?: string }, isGrantOnly) => {
    const id = await create('Elfe', { lineage: 'Drow', classId: wizardId })
    await store(id, 'Ténèbres', { ...row, classId: classId ? wizardId : null })
    const rows = (await loadSheetSpells(db, id)).filter(({ spell }) => spell.name === 'Ténèbres')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ isGrantOnly, grants: [{ name: 'Magie drow', castLevel: 2 }] })
  })
})

describe('apprendre par sa classe un sort déjà donné', () => {
  const getRow = async (id: number, name: string) => (await db.select().from(schema.characterSpells).where(and(
    eq(schema.characterSpells.characterSheetId, id), eq(schema.characterSpells.spellId, await getSpellId(name)),
  )))[0]
  const save = async (id: number, name: string, classId: number | null) => db.insert(schema.characterSpells)
    .values({ characterSheetId: id, spellId: await getSpellId(name), classId, isKnown: true, isPrepared: false })
    .onConflictDoUpdate({ target: [schema.characterSpells.characterSheetId, schema.characterSpells.spellId], set: learnGivenSpell })

  it('en montant de niveau, même si une ancienne fiche en garde une copie', async () => {
    const id = await create('Elfe', { lineage: 'Drow', level: 2, classId: wizardId, hpBase: 10 })
    await store(id, 'Ténèbres', { source: 'species' })
    await characterLevelUp(db, id, levelUpSchema.parse({ classId: wizardId, isMulticlass: false, hpDie: 4, newSpellIds: [await getSpellId('Ténèbres')] }))
    expect(await getRow(id, 'Ténèbres')).toMatchObject({ classId: wizardId, source: null })
  })

  it('refuse toujours un sort que la classe connaît', async () => {
    const id = await create('Elfe', { lineage: 'Drow', level: 2, classId: wizardId, hpBase: 10 })
    await store(id, 'Ténèbres', { classId: wizardId })
    await expect(characterLevelUp(db, id, levelUpSchema.parse({
      classId: wizardId, isMulticlass: false, hpDie: 4, newSpellIds: [await getSpellId('Ténèbres')],
    }))).rejects.toThrow(/déjà sur la fiche/)
  })

  it('ne reprend que les lignes d\'un sort donné, et seulement pour une classe', async () => {
    const id = await create('Humain', { classId: wizardId })
    await store(id, 'Ténèbres', { source: 'feat' })
    await save(id, 'Ténèbres', null)
    expect(await getRow(id, 'Ténèbres')).toMatchObject({ classId: null, source: 'feat' })
    await save(id, 'Ténèbres', wizardId)
    expect(await getRow(id, 'Ténèbres')).toMatchObject({ classId: wizardId, source: null })
    await store(id, 'Fléau', { classId: wizardId, source: 'arcanum_6' })
    await save(id, 'Fléau', fighterId)
    expect(await getRow(id, 'Fléau')).toMatchObject({ classId: wizardId, source: 'arcanum_6' })
  })
})

describe('compteur', () => {
  it('compte chaque sort d\'un même trait, jusqu\'au repos long de sa seule fiche', async () => {
    const featureId = await getFeatureId('Magie drow', 'lineage_feature')
    const [id, otherId] = [await create('Elfe', { lineage: 'Drow' }), await create('Elfe', { lineage: 'Drow' })]
    const [lights, darkness] = [await getSpellId('Lueurs féeriques'), await getSpellId('Ténèbres')]
    const getUses = async (sheetId: number) => (await loadCharacterSheet(db, sheetId)).spellUses
    for (const sheetId of [id, id, otherId]) await saveSpellUse(db, sheetId, { featureId, spellId: lights, used: 1 })
    expect(await getUses(id)).toEqual([{ characterSheetId: id, featureId, spellId: lights, used: 1 }])
    await saveSpellUse(db, id, { featureId, spellId: darkness, used: 1 })
    expect(await getUses(id)).toHaveLength(2)
    for (const type of ['short', 'dawn'] as const) await characterRest(db, id, restSchema.parse({ type }))
    expect(await getUses(id)).toContainEqual({ characterSheetId: id, featureId, spellId: lights, used: 1 })
    await characterRest(db, id, restSchema.parse({ type: 'long' }))
    expect(await getUses(id)).toEqual([])
    expect(await getUses(otherId)).toHaveLength(1)
  })

  it('ignore, sans erreur qui bloquerait la file hors ligne, ce que la fiche ne compte pas', async () => {
    const id = await create('Elfe', { lineage: 'Drow' })
    await takeInvocation(id, 'Armure d\'ombres')
    const drowMagic = await getFeatureId('Magie drow', 'lineage_feature')
    const others = [
      { featureId: 999999, spellId: await getSpellId('Ténèbres') },
      { featureId: drowMagic, spellId: 999999 },
      { featureId: drowMagic, spellId: await getSpellId('Fléau') },
      { featureId: drowMagic, spellId: await getSpellId('Lumières dansantes') },
      { featureId: await getFeatureId('Armure d\'ombres', 'eldritch_invocation'), spellId: await getSpellId('Armure de mage') },
    ]
    for (const other of others) await saveSpellUse(db, id, { ...other, used: 1 })
    expect((await loadCharacterSheet(db, id)).spellUses).toEqual([])
  })
})
