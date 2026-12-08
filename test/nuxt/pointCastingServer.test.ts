import { beforeEach, describe, expect, it } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../server/db/schema'
import { buildCatalog } from '../../server/utils/catalog'
import { loadSpells } from '../../server/utils/catalogSources'
import { createCharacter, createCharacterSchema } from '../../server/utils/characterCreate'
import { characterLevelUp, levelUpSchema } from '../../server/utils/characterLevelUp'
import { characterRest, restSchema } from '../../server/utils/characterRest'
import { loadContentPack, previewContentPack } from '../../server/utils/contentPackLoader'
import { countSheetsUsing } from '../../server/utils/contentPackUsage'
import { getSheetContentError } from '../../server/utils/contentPacks'
import { loadFreeCastSpells } from '../../server/utils/freeCastSpells'
import { getMulticlassError } from '../../server/utils/multiclass'
import { choicesGainedAtLevelUp } from '../../shared/rules/resolve'
import type { PackContent } from '../../shared/content-packs/pack'
import { removeByKey } from '../fixtures/contentPack'
import { enforceD1Limits } from '../fixtures/d1Limits'
import { createFakeD1 } from '../fixtures/fakeD1'
import { applyMigration, replayMigrations } from '../fixtures/migrations'
import { createPointPack, getPointPool, HIT_DICE_LIMIT, OPTION_GROUP, PREPARED_SPELLS } from '../fixtures/pointPack'

// Made-up content only: the real one never enters the repository.

const MEMBER = 1
const PUBLIC_CLASS = 1
const CON_MODIFIER = 2

let client: Client
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any

const load = async (pack: unknown, { allowRemovals = false } = {}) => {
  const preview = await previewContentPack(db, pack)
  if (preview.status !== 'ready') throw new Error(JSON.stringify(preview.issues))
  return loadContentPack(db, pack, { digest: preview.preview.digest, createPack: true, allowRemovals })
}

const findId = async (table: unknown, key: string): Promise<number> => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const content = table as any
  const [row] = await db.select({ id: content.id }).from(content).where(eq(content.contentKey, key))
  return row.id
}
const classId = () => findId(schema.classes, 'fake-class')
const featureId = (key: string) => findId(schema.features, key)
const spellId = (key: string) => findId(schema.spells, key)

const getInput = async (over: Record<string, unknown> = {}) => createCharacterSchema.parse({
  name: 'Test', hpBase: 8, classId: await classId(), level: 1, speciesId: 1,
  abilityScores: { str: 10, dex: 10, con: 10 + 2 * CON_MODIFIER, int: 10, wis: 10, cha: 10 }, classSkills: [], spellIds: [],
  ...over,
})
const createSheet = async (over: Record<string, unknown> = {}): Promise<number> => (await createCharacter(db, await getInput(over), MEMBER)).id
const levelUp = async (id: number, over: Record<string, unknown> = {}) =>
  characterLevelUp(db, id, levelUpSchema.parse({ classId: await classId(), isMulticlass: false, hpDie: 5, ...over }))

const progressionOf = async (key: string): Promise<number> =>
  (await db.select().from(schema.progression).where(eq(schema.progression.featureId, await featureId(key))))[0].id
const pick = async (key: string) => ({ progressionId: await progressionOf('options'), featureId: await featureId(key) })

const getUses = async (id: number, key: string): Promise<number | undefined> =>
  (await db.select().from(schema.characterFeatures).where(and(
    eq(schema.characterFeatures.characterSheetId, id), eq(schema.characterFeatures.featureId, await featureId(key)),
  )))[0]?.currentUses
const setUses = async (id: number, key: string, currentUses: number) => db.update(schema.characterFeatures).set({ currentUses }).where(and(
  eq(schema.characterFeatures.characterSheetId, id), eq(schema.characterFeatures.featureId, await featureId(key)),
))

const raiseTo = async (id: number, level: number) => db.update(schema.characterClasses).set({ level }).where(eq(schema.characterClasses.characterSheetId, id))

beforeEach(async () => {
  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  db = drizzle(createFakeD1(enforceD1Limits(client)), { schema })

  await db.insert(schema.users).values({ id: MEMBER, provider: 'discord', providerUserId: 'member', name: 'Membre' })
  await db.insert(schema.abilityScores).values(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id })))
  await db.insert(schema.magicSchools).values({ id: 5, name: 'Evocation' })
  await db.insert(schema.characterSpecies).values({ id: 1, name: 'Espèce publique', size: 'M', speed: 9 })
  await db.insert(schema.classes).values({ id: PUBLIC_CLASS, name: 'Classe publique', hitDice: '1d8' })
  await db.insert(schema.spells).values(['Sort public', 'Autre sort public'].map((name, i) => (
    { id: 100 + i, name, level: 1, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: 5 })))

  expect((await load(createPointPack())).status).toBe('loaded')
  const [pack] = await db.select().from(schema.contentPacks)
  await db.insert(schema.contentPackUsers).values({ packId: pack.id, userId: MEMBER })
})

describe('création et montée de niveau', () => {
  it('ne donne aucun emplacement, à la création comme ensuite', async () => {
    const id = await createSheet({ spellIds: [await spellId('second-spell')] })
    expect(await db.select().from(schema.characterSpellSlots)).toEqual([])
    await levelUp(id, { subclassId: await findId(schema.subclasses, 'fake-subclass'), featurePicks: [await pick('option-first')] })
    expect(await db.select().from(schema.characterSpellSlots)).toEqual([])
    expect(await getUses(id, 'pool')).toBe(0)
  })

  it('limite les sorts par la table de la classe', async () => {
    await expect(createSheet({ spellIds: [await spellId('level-2')] })).rejects.toThrow(/dépasse le niveau 1/)
    await expect(createSheet({ level: 4, hpBase: 20, spellIds: [await spellId('level-2')] })).resolves.toBeTypeOf('number')
    await expect(createSheet({ level: 4, hpBase: 20, spellIds: [await spellId('level-3')] })).rejects.toThrow(/dépasse le niveau 2/)
  })

  it('accepte un rituel hors de sa liste jusqu\'au niveau accessible, pas un autre sort', async () => {
    await expect(createSheet({ spellIds: [await spellId('any-ritual')] })).resolves.toBeTypeOf('number')
    await expect(createSheet({ spellIds: [await spellId('high-ritual')] })).rejects.toThrow(/dépasse le niveau 1/)
    await expect(createSheet({ spellIds: [await spellId('unlisted')] })).rejects.toThrow(/liste de la classe/)
  })
})

describe('multiclassage interdit', () => {
  it('refusé dans les deux sens à la montée de niveau', async () => {
    const id = await createSheet()
    await expect(levelUp(id, { classId: PUBLIC_CLASS, isMulticlass: true })).rejects.toThrow(/multiclassage/)
    const other = await createSheet({ classId: PUBLIC_CLASS })
    await expect(levelUp(other, { isMulticlass: true })).rejects.toThrow(/multiclassage/)
    expect(await db.select().from(schema.characterClasses)).toHaveLength(2)
  })

  it('refusé dans les deux sens à la sauvegarde, sans bloquer celle d\'une fiche inchangée', async () => {
    const id = await createSheet()
    const other = await createSheet({ classId: PUBLIC_CLASS })
    const both = [PUBLIC_CLASS, await classId()]
    expect(await getMulticlassError(db, id, both)).toMatch(/multiclassage/)
    expect(await getMulticlassError(db, other, both)).toMatch(/multiclassage/)
    expect(await getMulticlassError(db, id, [await classId()])).toBeNull()

    await db.insert(schema.characterClasses).values({ characterSheetId: id, classId: PUBLIC_CLASS, level: 1 })
    expect(await getMulticlassError(db, id, both)).toBeNull()
  })

  it('les classes publiques se combinent toujours', async () => {
    await db.insert(schema.classes).values({ id: 90, name: 'Autre classe publique', hitDice: '1d8' })
    const id = await createSheet({ classId: PUBLIC_CLASS })
    await expect(levelUp(id, { classId: 90, isMulticlass: true })).resolves.toMatchObject({ success: true })
  })
})

describe('options de la classe', () => {
  const getOptions = async (subclassKey: string | null) => {
    const [pack] = await db.select().from(schema.contentPacks)
    const subclassIdsAfter = subclassKey ? [await findId(schema.subclasses, subclassKey)] : []
    const catalog = await buildCatalog(db, { classIds: [await classId()], packIds: [pack.id] })
    const gained = choicesGainedAtLevelUp(catalog, { classId: await classId(), fromLevel: 1, toLevel: 2, mainClassId: await classId(), subclassIdsAfter })
    const ids = gained.find(choice => choice.kind === 'class_options')!.options.map(option => option.featureId!)
    const rows = await db.select({ id: schema.features.id, key: schema.features.contentKey }).from(schema.features)
    return ids.map(id => rows.find((row: { id: number }) => row.id === id).key).sort()
  }

  it('propose celles de la classe et de la sous-classe choisie, même choisie au même niveau', async () => {
    const common = ['option-first', 'option-second', 'option-third']
    expect(await getOptions(null)).toEqual(common)
    expect(await getOptions('fake-subclass')).toEqual([...common.slice(0, 1), 'option-of-fake-subclass', ...common.slice(1)].sort())
    expect(await getOptions('other-subclass')).toEqual([...common, 'option-of-other-subclass'].sort())
  })

  it('n\'y mêle ni un autre groupe, ni une autre classe, ni une option publique', async () => {
    const [pack] = await db.select().from(schema.contentPacks)
    const option = { featureType: 'class_feature', tag: 'class_option', levelRequired: 1 } as const
    await db.insert(schema.features).values([
      { ...option, name: 'Autre groupe', classId: await classId(), optionKey: 'other-group', packId: pack.id, contentKey: 'x1' },
      { ...option, name: 'Autre classe', classId: PUBLIC_CLASS, optionKey: OPTION_GROUP, packId: pack.id, contentKey: 'x2' },
      { ...option, name: 'Sans propriétaire', optionKey: OPTION_GROUP, packId: pack.id, contentKey: 'x3' },
    ])
    expect(await getOptions(null)).toEqual(['option-first', 'option-second', 'option-third'])
  })

  it('refuse au serveur l\'option d\'une autre sous-classe', async () => {
    const id = await createSheet()
    const subclassId = await findId(schema.subclasses, 'fake-subclass')
    await expect(levelUp(id, { subclassId, featurePicks: [await pick('option-of-other-subclass')] })).rejects.toThrow(/n'est pas proposée/)
    await levelUp(id, { subclassId, featurePicks: [await pick('option-of-fake-subclass')] })
    expect(await getUses(id, 'option-of-fake-subclass')).toBe(0)
    expect(await getUses(id, 'option-first')).toBeUndefined()
  })

  it('en échange une seule à chaque niveau, même sans nouvelle option', async () => {
    const id = await createSheet()
    await levelUp(id, { subclassId: await findId(schema.subclasses, 'fake-subclass'), featurePicks: [await pick('option-first')] })
    await expect(levelUp(id, { featurePicks: [await pick('option-second')] })).rejects.toThrow()
    await levelUp(id, { featurePicks: [await pick('option-second')], featureReplacements: [await pick('option-first')] })
    expect(await getUses(id, 'option-first')).toBeUndefined()
    expect(await getUses(id, 'option-second')).toBe(0)
  })

  it('une option choisie ne peut plus être retirée du paquet, les autres si', async () => {
    const id = await createSheet()
    await levelUp(id, { subclassId: await findId(schema.subclasses, 'fake-subclass'), featurePicks: [await pick('option-first')] })
    expect((await load(createPointPack(c => removeByKey(c.features, 'option-first')), { allowRemovals: true })).status).toBe('inUse')
    expect((await load(createPointPack(c => removeByKey(c.features, 'option-second')), { allowRemovals: true })).status).toBe('loaded')
  })
})

describe('sorts lancés sans points', () => {
  const getNames = async (id: number) => (await loadFreeCastSpells(db, id)).map(row => row.spell.name)

  it('donne les sorts de la liste au-dessus de ce que les points payent, selon le niveau', async () => {
    const id = await createSheet()
    expect(await getNames(id)).toEqual([])
    await raiseTo(id, 5)
    expect(await getNames(id)).toEqual(['Sort de niveau 3', 'Sort de niveau 4', 'Sort de niveau 5'])
    await raiseTo(id, 8)
    expect(await getNames(id)).toEqual([4, 5, 6, 7].map(level => `Sort de niveau ${level}`))
  })

  it('ne les enregistre pas et ne les prépare pas', async () => {
    const id = await createSheet()
    await raiseTo(id, 8)
    expect(await loadFreeCastSpells(db, id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ freeCast: true, isPrepared: false, alwaysPrepared: false, classId: await classId() }),
    ]))
    expect(await db.select().from(schema.characterSpells)).toEqual([])
  })

  it('permet de s\'y concentrer, sans ouvrir les autres sorts, même après le retrait de l\'accès', async () => {
    const id = await createSheet()
    await raiseTo(id, 5)
    const check = async (key: string) => getSheetContentError(db, id, { spell: [await spellId(key)] }, { allowsOwned: true })
    await db.delete(schema.contentPackUsers)
    expect(await check('level-5')).toBeNull()
    expect(await check('level-6')).toMatch(/introuvable/)
    expect(await check('unlisted')).toMatch(/introuvable/)
    expect(await getNames(id)).toHaveLength(3)
  })

  it('le chargeur ne retire pas ceux d\'une fiche, mais retire les autres', async () => {
    const id = await createSheet()
    await raiseTo(id, 5)
    const remove = (...keys: string[]) => load(createPointPack((content) => {
      for (const key of keys) removeByKey(content.spells, key)
    }), { allowRemovals: true })
    for (const key of ['level-3', 'level-5']) expect((await remove(key)).status, key).toBe('inUse')
    expect((await remove('level-2', 'level-6', 'level-7', 'unlisted')).status).toBe('loaded')
    expect(await getNames(id)).toEqual(['Sort de niveau 3', 'Sort de niveau 4', 'Sort de niveau 5'])
  })

  it('le chargeur protège aussi ceux de la liste de sa sous-classe, pas d\'une autre', async () => {
    const id = await createSheet()
    await raiseTo(id, 5)
    const subclasses = [await findId(schema.subclasses, 'fake-subclass'), await findId(schema.subclasses, 'other-subclass')]
    const spells = [await spellId('level-4'), await spellId('level-5')]
    await db.delete(schema.spellClasses)
    await db.insert(schema.spellSubclasses).values(subclasses.map((subclassId, i) => ({ subclassId, spellId: spells[i]! })))
    await db.update(schema.characterClasses).set({ subclassId: subclasses[0] })
    expect(await getNames(id)).toEqual(['Sort de niveau 4'])
    expect([...await countSheetsUsing(db, 'spells', spells)]).toEqual([[spells[0], 1]])
  })

  it('n\'apparaît pas dans le catalogue public', async () => {
    const names = (await loadSpells(db, { extended: true })).map(spell => spell.name).sort()
    expect(names).toEqual(['Autre sort public', 'Sort public'])
  })
})

describe('repos', () => {
  const rest = (id: number, over: Record<string, unknown>) => characterRest(db, id, restSchema.parse({ type: 'short', ...over }))
  const exchange = async (rolls: number[]) => ({ hitDiceExchange: { featureId: await featureId('exchange'), rolls } })

  it('échange des dés de vie contre des points, au moins le modificateur de Constitution', async () => {
    const id = await createSheet()
    await setUses(id, 'pool', getPointPool(1))
    await rest(id, await exchange([1]))
    expect([await getUses(id, 'pool'), await getUses(id, 'exchange')]).toEqual([getPointPool(1) - CON_MODIFIER, 1])
    await rest(id, await exchange([1, 8]))
    expect([await getUses(id, 'pool'), await getUses(id, 'exchange')]).toEqual([0, 3])
  })

  it('refuse trop de dés, un jet impossible, une autre capacité et un repos long, sans rien écrire', async () => {
    const id = await createSheet()
    await setUses(id, 'pool', 4)
    const tooMany = Array<number>(HIT_DICE_LIMIT + 1).fill(1)
    await expect(rest(id, await exchange(tooMany))).rejects.toThrow(/Trop de dés/)
    await expect(rest(id, await exchange([11]))).rejects.toThrow(/dépasse le d10/)
    await expect(rest(id, { hitDiceExchange: { featureId: await featureId('pool'), rolls: [1] } })).rejects.toThrow(/ne peut pas/)
    await expect(rest(id, { type: 'long', ...await exchange([1]) })).rejects.toThrow(/repos court/)
    expect(restSchema.safeParse({ type: 'short', ...await exchange([]) }).success).toBe(false)
    expect(restSchema.safeParse({ type: 'short', ...await exchange([0]) }).success).toBe(false)
    expect([await getUses(id, 'pool'), await getUses(id, 'exchange')]).toEqual([4, 0])
  })

  it('accepte l\'échange même si les dés restants enregistrés sont déjà à zéro', async () => {
    // Offline, the sheet with its remaining dice may be sent before the rest.
    const id = await createSheet()
    await db.update(schema.characterSheets).set({ currentHitDie: [{ die: '8', count: 0 }] })
    await setUses(id, 'pool', 4)
    await rest(id, await exchange([3]))
    expect(await getUses(id, 'pool')).toBe(1)
  })

  it('un repos long rend les points et les utilisations, et garde ce qui est stocké', async () => {
    const id = await createSheet({ level: 8, hpBase: 40 })
    for (const key of ['pool', 'exchange', 'free-5', 'free-7']) await setUses(id, key, 1)
    await setUses(id, 'store', 3)
    await rest(id, { type: 'short' })
    expect([await getUses(id, 'pool'), await getUses(id, 'free-5'), await getUses(id, 'store')]).toEqual([1, 1, 3])
    await rest(id, { type: 'long' })
    for (const key of ['pool', 'exchange', 'free-5', 'free-7']) expect(await getUses(id, key), key).toBe(0)
    expect(await getUses(id, 'store')).toBe(3)
  })
})

describe('format d\'un paquet', () => {
  const find = (content: PackContent, key: string) => content.features.find(feature => feature.key === key)!

  it.each<[string, (content: PackContent) => void]>([
    ['une classe à points sans réserve', c => removeByKey(c.features, 'pool')],
    ['une réserve qui ne se recharge pas au repos long', c => find(c, 'pool').rechargeType = 'short_rest'],
    ['une réserve sans maximum', c => find(c, 'pool').maxUsesFormula = null],
    ['une réserve donnée trop tard', c => find(c, 'pool').levelRequired = 2],
    ['une réserve qui n\'est pas une réserve de points', c => find(c, 'pool').meta = { resource: 'spell_points' }],
    ['une classe à points sans ses règles', c => delete c.classes[0]!.spellRules!.points],
    ['des points sur une classe à emplacements', c => c.classes[0]!.spellcastingType = 'full'],
    ['une classe à points qui permet le multiclassage', c => c.classes[0]!.allowsMulticlass = true],
    ['une option sans groupe', c => find(c, 'option-first').optionKey = null],
    ['un groupe sur une capacité ordinaire', c => find(c, 'passive').optionKey = OPTION_GROUP],
    ['une option sans propriétaire', c => find(c, 'option-first').owner = null],
    ['une option dans un groupe que rien ne propose', c => find(c, 'option-first').optionKey = 'other-group'],
    ['un choix dont le groupe est vide', (c) => {
      const source = find(c, 'options').choices[0]!.optionSource
      if (source.type === 'feature_group') source.key = 'other-group'
    }],
    ['un choix sans groupe', (c) => {
      const source = find(c, 'options').choices[0]!.optionSource
      if (source.type === 'feature_group') delete source.key
    }],
    ['un lancement gratuit sans utilisations', c => find(c, 'free-5').maxUsesFormula = null],
    ['un lancement gratuit au repos court', c => find(c, 'free-5').rechargeType = 'short_rest'],
    ['un lancement gratuit donné par une sous-classe', c => Object.assign(find(c, 'free-5'), { featureType: 'subclass_feature', owner: { type: 'subclass', key: 'fake-subclass' } })],
    ['une réserve secondaire vidée par un repos', c => find(c, 'store').rechargeType = 'long_rest'],
    ['une réserve secondaire sans maximum', c => find(c, 'store').maxUsesFormula = null],
    ['un échange sans limite', c => find(c, 'exchange').maxUsesFormula = null],
    ['un sort de contact avec une autre portée', c => Object.assign(c.spells[0]!, { isTouch: true, range: 9 })],
    ['un sort sans dire s\'il est de contact', c => Object.assign(c.spells[0]!, { isTouch: undefined })],
  ])('refuse %s', async (_, edit) => {
    expect(await previewContentPack(db, createPointPack(edit))).toMatchObject({ status: 'invalid' })
  })

  it('accepte un sort de contact et un sort à 1,5 m, et les distingue en base', async () => {
    await load(createPointPack((content) => {
      Object.assign(content.spells[0]!, { isTouch: true, range: 1.5 })
      Object.assign(content.spells[1]!, { isTouch: false, range: 1.5 })
    }))
    const rows = await db.select().from(schema.spells)
    const find = (key: string) => rows.find((row: { contentKey: string | null }) => row.contentKey === key)
    expect([find('homonym-spell').isTouch, find('homonym-spell').range]).toEqual([true, 1.5])
    expect([find('second-spell').isTouch, find('second-spell').range]).toEqual([false, 1.5])
    expect(rows.find((row: { name: string }) => row.name === 'Sort public').isTouch).toBeNull()
  })

  it('enregistre les règles telles quelles', async () => {
    const [cls] = await db.select().from(schema.classes).where(eq(schema.classes.contentKey, 'fake-class'))
    expect(cls).toMatchObject({ spellcastingType: 'points', allowsMulticlass: false, spellRules: { preparedSpells: PREPARED_SPELLS } })
  })
})

describe('migration 0191', () => {
  it('garde les lignes existantes, dont les classes se combinent toujours', async () => {
    const existing = createClient({ url: ':memory:' })
    await replayMigrations(existing, { before: '0191_point_casting.sql' })
    await existing.execute('INSERT INTO classes (id, name, hit_dice) VALUES (900, \'A\', \'1d6\')')
    await existing.execute('INSERT INTO magic_schools (id, name) VALUES (900, \'E\')')
    await existing.execute('INSERT INTO spells (id, name, level, casting_time, range, duration, school_id) VALUES (900, \'S\', 1, \'1 action\', 1.5, \'x\', 900)')
    await applyMigration(existing, '0191_point_casting.sql')
    expect((await existing.execute('SELECT allows_multiclass FROM classes WHERE id = 900')).rows[0]!.allows_multiclass).toBe(1)
    const [spell] = (await existing.execute('SELECT range, is_touch FROM spells WHERE id = 900')).rows
    expect([spell!.range, spell!.is_touch]).toEqual([1.5, null])
  })
})
