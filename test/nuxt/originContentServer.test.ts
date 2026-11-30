import { beforeEach, describe, expect, it } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../server/db/schema'
import { loadFeats, loadRollTable } from '../../server/utils/catalogSources'
import { buildCatalog } from '../../server/utils/catalog'
import { createCharacter, createCharacterSchema } from '../../server/utils/characterCreate'
import { characterLevelUp, levelUpSchema } from '../../server/utils/characterLevelUp'
import { characterRest, restSchema } from '../../server/utils/characterRest'
import { loadCharacterSheet } from '../../server/utils/characterSheetLoader'
import { deleteBackgroundChoicePicks } from '../../server/utils/choicePicks'
import { loadContentPack, previewContentPack } from '../../server/utils/contentPackLoader'
import { countSheetsUsing } from '../../server/utils/contentPackUsage'
import { getSheetContentError } from '../../server/utils/contentPacks'
import { loadOptionSwaps, swapOption } from '../../server/utils/optionSwap'
import { loadSheetRollTable } from '../../server/utils/sheetRollTable'
import { loadSheetSpells } from '../../server/utils/sheetSpells'
import type { PackContent } from '../../shared/content-packs/pack'
import { createFeature, removeByKey } from '../fixtures/contentPack'
import { enforceD1Limits } from '../fixtures/d1Limits'
import { createFakeD1 } from '../fixtures/fakeD1'
import { replayMigrations } from '../fixtures/migrations'
import { createOriginPack, FEAT_LEVEL, RESERVED_POINTS, TABLE_ENTRIES } from '../fixtures/originPack'

// Made-up content only: the real one never enters the repository.

const MEMBER = 1
const PUBLIC_CLASS = 1
const PUBLIC_SPECIES = 1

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
  return (await db.select({ id: content.id }).from(content).where(eq(content.contentKey, key)))[0].id
}
const featureId = (key: string) => findId(schema.features, key)
const spellId = (key: string) => findId(schema.spells, key)
const backgroundId = (key = 'fake-background') => findId(schema.backgrounds, key)
const progressionId = async (key: string): Promise<number> =>
  (await db.select().from(schema.progression).where(eq(schema.progression.featureId, await featureId(key))))[0].id
const pickFeature = async (owner: string, key: string) => ({ progressionId: await progressionId(owner), featureId: await featureId(key) })

const create = async (over: Record<string, unknown> = {}): Promise<number> => (await createCharacter(db, createCharacterSchema.parse({
  name: 'Test', hpBase: 8 + 5 * (Number(over.level ?? 1) - 1), classId: PUBLIC_CLASS, level: 1, speciesId: PUBLIC_SPECIES,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, classSkills: [], spellIds: [], ...over,
}), MEMBER)).id
const levelUp = (id: number, over: Record<string, unknown> = {}) =>
  characterLevelUp(db, id, levelUpSchema.parse({ classId: PUBLIC_CLASS, isMulticlass: false, hpDie: 5, ...over }))
const takeFeat = async (key: string, over: Record<string, unknown> = {}) => ({ asiChoice: 'feat', featureId: await featureId(key), ...over })

const getFeatures = async (id: number) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ((await loadCharacterSheet(db, id)).features as any[]).map(row => ({ key: row.feature.contentKey, source: row.source, uses: row.currentUses }))
const getSpell = async (id: number, key: string) => (await loadSheetSpells(db, id)).find(row => row.spell.contentKey === key)
const revokeAccess = () => db.delete(schema.contentPackUsers)

beforeEach(async () => {
  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  db = drizzle(createFakeD1(enforceD1Limits(client)), { schema })

  await db.insert(schema.users).values({ id: MEMBER, provider: 'discord', providerUserId: 'member', name: 'Membre' })
  await db.insert(schema.abilityScores).values(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id })))
  await db.insert(schema.magicSchools).values([{ id: 1, name: 'Abjuration' }, { id: 5, name: 'Evocation' }])
  await db.insert(schema.characterSpecies).values({ id: PUBLIC_SPECIES, name: 'Espèce publique', size: 'M', speed: 9 })
  await db.insert(schema.classes).values({
    id: PUBLIC_CLASS, name: 'Classe publique', hitDice: '1d8', spellcastingType: 'full', spellcastingAbility: 'wis', subclassLevel: 20,
    spellRules: { learning: 'known', cantripsKnown: Array(20).fill(0), ritualCasting: 'none', spellsKnown: Array(20).fill(2), anyListSpells: [] },
  })
  await db.insert(schema.features).values({ id: 900, name: 'Amélioration', featureType: 'class_feature', classId: PUBLIC_CLASS, levelRequired: 2 })
  await db.insert(schema.progression).values({
    featureId: 900, kind: 'asi_or_feat', count: { op: 'lookup', table: [0, 1, 2, 3] }, optionSource: { type: 'abilities', from: ['str'], distributions: ['2+1'] },
  })
  await db.insert(schema.spells).values(['Sort public', 'Autre sort public'].map((name, i) => (
    { id: 100 + i, name, level: 1, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: 5 })))

  expect((await load(createOriginPack())).status).toBe('loaded')
  const [pack] = await db.select().from(schema.contentPacks)
  await db.insert(schema.contentPackUsers).values({ packId: pack.id, userId: MEMBER })
})

describe('espèce', () => {
  const createFake = async (over: Record<string, unknown> = {}) => create({
    speciesId: await findId(schema.characterSpecies, 'fake-species'), selectedLineageId: await findId(schema.speciesLineages, 'fake-lineage'), ...over,
  })

  it('répartit ses bonus au choix, pour elle seule', async () => {
    const abilityScoreChoices = [{ progressionId: await progressionId('species-scores'), payload: { str: 2, con: 1 } }]
    const id = await createFake({ abilityScoreChoices })
    expect((await loadCharacterSheet(db, id)).originAbilityBonuses).toEqual({ str: 2, con: 1 })
    await expect(create({ abilityScoreChoices })).rejects.toThrow(/n'est pas proposé/)
  })

  it('compte les utilisations d\'un trait, rendues au repos, sans appliquer ses effets deux fois', async () => {
    const id = await createFake()
    const magic = await featureId('lineage-magic')
    expect(await getFeatures(id)).toContainEqual({ key: 'lineage-magic', source: 'species', uses: 0 })
    await db.insert(schema.characterFeatures).values({ characterSheetId: id, featureId: magic, currentUses: 2 })
    expect(await getFeatures(id)).toContainEqual({ key: 'lineage-magic', source: 'species', uses: 2 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const row = (await loadCharacterSheet(db, id)).features.find((r: any) => r.featureId === magic)
    expect(row.feature.featureEffects).toEqual([])
    await characterRest(db, id, restSchema.parse({ type: 'short' }))
    expect(await getFeatures(id)).toContainEqual({ key: 'lineage-magic', source: 'species', uses: 2 })
    await characterRest(db, id, restSchema.parse({ type: 'long' }))
    expect(await getFeatures(id)).toContainEqual({ key: 'lineage-magic', source: 'species', uses: 0 })
  })

  it('un lancement compté ne bloque pas le retrait d\'un contenu que la fiche n\'a plus, et part avec lui', async () => {
    const id = await create()
    const [feature, spell] = [await featureId('lineage-magic'), await spellId('granted-spell')]
    await db.insert(schema.characterSpellUses).values({ characterSheetId: id, featureId: feature, spellId: spell, used: 1 })
    expect(await countSheetsUsing(db, 'features', [feature])).toEqual(new Map())
    expect(await countSheetsUsing(db, 'spells', [spell])).toEqual(new Map())
    await db.delete(schema.spells).where(eq(schema.spells.id, spell))
    expect(await db.select().from(schema.characterSpellUses)).toEqual([])
  })

  it('sans réserve commune, compte les lancements du sort, ou laisse faire les emplacements', async () => {
    const setGrant = (over: object) => createOriginPack((content) => {
      const magic = content.features.find(feature => feature.key === 'lineage-magic')!
      Object.assign(magic, { meta: null, maxUsesFormula: null, rechargeType: null })
      Object.assign(magic.effects[0]!.value as object, over)
    })
    await load(setGrant({ level: 3, countPerLongRest: 2 }))
    const id = await createFake()
    expect(await getSpell(id, 'granted-spell')).toMatchObject({ isGrantOnly: true, grants: [{ castLevel: 3, uses: { kind: 'spell', max: 2 } }] })
    await load(setGrant({ countPerLongRest: 0, slotUse: 'optional' }))
    expect(await getSpell(id, 'granted-spell')).toMatchObject({ isGrantOnly: false, grants: [{ castLevel: null, uses: null }] })
  })

  it('oublie les utilisations d\'un trait que l\'espèce n\'a plus', async () => {
    const id = await create()
    await db.insert(schema.characterFeatures).values({ characterSheetId: id, featureId: await featureId('lineage-magic'), currentUses: 1 })
    expect((await getFeatures(id)).map(row => row.key)).not.toContain('lineage-magic')
  })

  it('donne un sort lancé par le trait, au niveau qui suit celui du personnage', async () => {
    const castLevelAt = async (level: number) => (await getSpell(await createFake({ level }), 'granted-spell'))!.grants[0]!.castLevel
    expect(await castLevelAt(1)).toBe(1)
    expect(await castLevelAt(9)).toBe(3)
    expect(await getSpell(await createFake(), 'granted-spell')).toMatchObject({
      source: 'species', isGrantOnly: true, grants: [{ featureId: await featureId('lineage-magic'), abilities: ['int', 'cha'] }],
    })
  })

  it('ne dépasse pas le niveau de sort 9', async () => {
    await load(createOriginPack((content) => {
      content.features.find(feature => feature.key === 'lineage-magic')!.meta!.grantedSpells!.castLevel = { op: 'var', name: 'level' }
    }))
    expect((await getSpell(await createFake({ level: 20 }), 'granted-spell'))!.grants[0]!.castLevel).toBe(9)
  })

  it('un sort aussi appris par la classe se lance des deux façons', async () => {
    const id = await createFake()
    await db.insert(schema.characterSpells).values({ characterSheetId: id, spellId: await spellId('granted-spell'), classId: PUBLIC_CLASS, isKnown: true })
    const rows = (await loadSheetSpells(db, id)).filter(row => row.spell.contentKey === 'granted-spell')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ classId: PUBLIC_CLASS, source: null, isGrantOnly: false, grants: [{ name: 'Magie factice' }] })
  })

  it('un sort ajouté à la main sans classe, puis donné, n\'est plus à préparer', async () => {
    const id = await createFake()
    await db.insert(schema.characterSpells).values({ characterSheetId: id, spellId: await spellId('granted-spell'), isKnown: true })
    expect(await getSpell(id, 'granted-spell')).toMatchObject({ source: 'species' })
  })
})

describe('historique', () => {
  const createWithPath = async (path = 'first', over: Record<string, unknown> = {}) => create({
    backgroundId: await backgroundId(),
    featurePicks: [await pickFeature('paths', `path-${path}`)],
    choicePicks: [{ progressionId: await progressionId('given-feat'), value: 'cha' }],
    ...over,
  })

  it('donne son don sans l\'enregistrer, et l\'option choisie seulement', async () => {
    const id = await createWithPath()
    expect((await getFeatures(id)).filter(row => row.source === 'background').map(row => row.key).sort()).toEqual(['given-feat', 'path-first'])
    const stored = await db.select().from(schema.characterFeatures).where(eq(schema.characterFeatures.characterSheetId, id))
    expect(stored.map((row: { featureId: number }) => row.featureId)).not.toContain(await featureId('given-feat'))
  })

  it('refuse une option ou un choix d\'un autre historique', async () => {
    const featurePicks = [await pickFeature('paths', 'path-first')]
    const choicePicks = [{ progressionId: await progressionId('given-feat'), value: 'cha' }]
    const other = await backgroundId('other-background')
    await expect(create({ backgroundId: other, featurePicks })).rejects.toThrow(/n'est pas proposé/)
    await expect(createWithPath('other')).rejects.toThrow(/n'est pas proposée/)
    await expect(create({ backgroundId: other, choicePicks })).rejects.toThrow(/n'est pas proposé/)
    await expect(createWithPath('first', { choicePicks: [{ ...choicePicks[0], value: 'str' }] })).rejects.toThrow(/n'est pas une option/)
  })

  it('donne le sort mineur de l\'option, avec la caractéristique choisie sur le don', async () => {
    const id = await createWithPath('second')
    expect(await getSpell(id, 'trick-second')).toMatchObject({ source: 'background', isGrantOnly: false, grants: [{ abilities: ['cha'], castLevel: null }] })
    expect(await getSpell(id, 'trick-first')).toBeUndefined()
  })

  it('suit un changement d\'historique, sans garder ni choix, ni option, ni utilisations', async () => {
    const id = await createWithPath()
    await db.insert(schema.characterFeatures).values({ characterSheetId: id, featureId: await featureId('given-feat'), currentUses: 1 })
    expect(await getFeatures(id)).toContainEqual({ key: 'given-feat', source: 'background', uses: 1 })

    await db.update(schema.characterSheets).set({ backgroundId: await backgroundId('other-background') })
    expect((await getFeatures(id)).filter(row => row.source === 'background' || row.key?.startsWith('path'))).toEqual([])
    expect(await getSpell(id, 'trick-first')).toBeUndefined()

    await deleteBackgroundChoicePicks(db, id)
    await db.update(schema.characterSheets).set({ backgroundId: await backgroundId() })
    expect((await getFeatures(id)).filter(row => row.source === 'background')).toEqual([{ key: 'given-feat', source: 'background', uses: 0 }])
  })

  it('ajoute ses sorts à la liste de la classe, à la création et ensuite', async () => {
    const spellIds = [await spellId('background-spell'), 100]
    await expect(create({ spellIds })).rejects.toThrow(/liste de la classe/)
    await expect(create({ backgroundId: await backgroundId('other-background'), spellIds })).rejects.toThrow(/liste de la classe/)
    await expect(createWithPath('first', { spellIds })).resolves.toBeTypeOf('number')

    await db.update(schema.classes)
      .set({ spellRules: { learning: 'known', cantripsKnown: Array(20).fill(0), ritualCasting: 'none', spellsKnown: [0, ...Array(19).fill(2)], anyListSpells: [] } })
      .where(eq(schema.classes.id, PUBLIC_CLASS))
    await expect(levelUp(await create(), { newSpellIds: spellIds })).rejects.toThrow(/liste de la classe/)
    await expect(levelUp(await createWithPath(), { newSpellIds: spellIds })).resolves.toMatchObject({ newLevel: 2 })
  })

  it('garde tout après le retrait de l\'accès, sans rien ouvrir de plus', async () => {
    const id = await createWithPath()
    await revokeAccess()
    const check = async (refs: object) => getSheetContentError(db, id, refs, { allowsOwned: true })
    expect((await getFeatures(id)).map(row => row.key)).toEqual(expect.arrayContaining(['given-feat', 'path-first']))
    expect(await getSpell(id, 'trick-first')).toBeDefined()
    expect(await check({ feature: [await featureId('given-feat')], spell: [await spellId('trick-first')] })).toBeNull()
    expect(await check({ feature: [await featureId('species-feat')] })).toMatch(/introuvable/)
    expect(await check({ spell: [await spellId('trick-second')] })).toMatch(/introuvable/)
  })
})

describe('tables à lancer', () => {
  it('ne se lit que par la fiche qui l\'utilise, même sans accès', async () => {
    const tableId = await findId(schema.rollTables, 'fake-table')
    const owner = await create({ backgroundId: await backgroundId() })
    const other = await create()
    expect(await loadRollTable(db, tableId)).toBeNull()
    expect(await loadSheetRollTable(db, other, tableId)).toBeNull()
    await revokeAccess()
    expect(await loadSheetRollTable(db, owner, tableId)).toEqual({ name: 'Table factice', die: 6, entries: TABLE_ENTRIES })
  })

  it('une table publique se lit depuis toute fiche', async () => {
    const [table] = await db.insert(schema.rollTables).values({ key: 'confusion', name: 'Publique', die: 4, entries: [] }).returning()
    expect(await loadSheetRollTable(db, await create(), table.id)).toMatchObject({ name: 'Publique' })
  })

  it('une table privée peut avoir la même clé qu\'une publique', async () => {
    await db.insert(schema.rollTables).values({ key: 'fake-table', name: 'Publique', die: 4, entries: [] })
    await expect(db.insert(schema.rollTables).values({ key: 'fake-table', name: 'Doublon', die: 4, entries: [] })).rejects.toThrow()
    expect((await load(createOriginPack(content => content.rollTables[0]!.name = 'Renommée'))).status).toBe('loaded')
  })

  it('se change ou s\'enlève d\'une capacité, mais ne se supprime pas si une fiche l\'utilise', async () => {
    await create({ backgroundId: await backgroundId() })
    const without = (content: PackContent) => {
      content.features.find(feature => feature.key === 'given-feat')!.rollTable = null
    }
    const both = createOriginPack((content) => {
      without(content)
      removeByKey(content.rollTables, 'fake-table')
    })
    expect((await load(both, { allowRemovals: true })).status).toBe('inUse')
    expect((await load(createOriginPack(without))).status).toBe('loaded')
    const [feat] = await db.select().from(schema.features).where(eq(schema.features.contentKey, 'given-feat'))
    expect(feat.rollTableId).toBeNull()
    expect((await load(both, { allowRemovals: true })).status).toBe('loaded')
  })
})

describe('dons', () => {
  const asi = async (key: string, classLevel = 2) => ({ asiFeats: [{ classLevel, featureId: await featureId(key) }] })

  it.each([
    ['l\'espèce', 'species-feat', async () => ({ speciesId: await findId(schema.characterSpecies, 'fake-species') })],
    ['l\'historique', 'background-feat', async () => ({ backgroundId: await backgroundId() })],
    ['le don précédent', 'next-feat', async () => ({ backgroundId: await backgroundId() })],
  ])('demande %s, à la création et à la montée de niveau', async (_, key, getOrigin) => {
    const level = 4
    await expect(create({ level, ...await asi(key, level) })).rejects.toThrow(/prérequis/)
    await expect(create({ level, ...await getOrigin(), ...await asi(key, level) })).resolves.toBeTypeOf('number')
    await expect(levelUp(await create({ level: 3 }), await takeFeat(key))).rejects.toThrow(/prérequis/)
    await expect(levelUp(await create({ level: 3, ...await getOrigin() }), await takeFeat(key))).resolves.toMatchObject({ newLevel: 4 })
  })

  it('demande le niveau du personnage', async () => {
    const origin = { backgroundId: await backgroundId() }
    await expect(create({ level: 4, ...origin, ...await asi('next-feat', FEAT_LEVEL - 1) })).rejects.toThrow(/demande le niveau 3/)
    await expect(levelUp(await create(origin), await takeFeat('next-feat'))).rejects.toThrow(/demande le niveau 3/)
    await expect(create({ ...origin, bonusFeatureId: await featureId('next-feat') })).rejects.toThrow(/demande le niveau 3/)
    await expect(create({ level: 3, ...origin, bonusFeatureId: await featureId('next-feat') })).resolves.toBeTypeOf('number')
  })

  it('un don pris plus tard ne remplit pas le prérequis d\'un don plus ancien', async () => {
    await load(createOriginPack((content) => {
      content.features.push(createFeature({
        key: 'after-species', name: 'Suite', featureType: 'feat', owner: null, levelRequired: null, prerequisites: { requiredFeatureKey: 'option-feat' },
      }))
    }))
    const feats = async (first: string, second: string) => ({
      level: 4, asiFeats: [{ classLevel: 2, featureId: await featureId(first) }, { classLevel: 4, featureId: await featureId(second) }],
    })
    await expect(create(await feats('after-species', 'option-feat'))).rejects.toThrow(/prérequis/)
    await expect(create(await feats('option-feat', 'after-species'))).resolves.toBeTypeOf('number')
  })

  it('un don d\'historique ne se prend pas autrement, même avec cet historique', async () => {
    for (const over of [{}, { backgroundId: await backgroundId() }]) {
      await expect(create({ level: 2, ...over, ...await asi('given-feat') })).rejects.toThrow(/que par son historique/)
      await expect(levelUp(await create(over), await takeFeat('given-feat'))).rejects.toThrow(/que par son historique/)
    }
  })

  it('un don sans ces prérequis reste libre', async () => {
    await db.insert(schema.features).values({ id: 950, name: 'Don public', featureType: 'feat', prerequisites: { requiresSpellcasting: true } })
    await expect(create({ level: 2, asiFeats: [{ classLevel: 2, featureId: 950 }] })).resolves.toBeTypeOf('number')
  })

  describe('sort choisi', () => {
    const pickSpell = async (key: string) => [{ progressionId: await progressionId('next-feat'), spellId: await spellId(key) }]
    const createReady = async (path: string) => create({
      level: 3, backgroundId: await backgroundId(), featurePicks: [await pickFeature('paths', `path-${path}`)],
      choicePicks: [{ progressionId: await progressionId('given-feat'), value: 'int' }],
    })

    it('vient des écoles de l\'option, dans n\'importe quelle liste, jamais hors liste', async () => {
      const first = await createReady('first')
      for (const key of ['warding', 'granted-spell', 'level-2']) {
        await expect(levelUp(first, await takeFeat('next-feat', { choicePicks: await pickSpell(key) })), key).rejects.toThrow(/n'est pas une option/)
      }
      await levelUp(first, await takeFeat('next-feat', { choicePicks: await pickSpell('second-spell') }))
      await levelUp(await createReady('second'), await takeFeat('next-feat', { choicePicks: await pickSpell('warding') }))
    })

    it('ne se lance que par le don, avec la caractéristique du premier don', async () => {
      const id = await createReady('first')
      await levelUp(id, await takeFeat('next-feat', { choicePicks: await pickSpell('second-spell') }))
      expect(await getSpell(id, 'second-spell')).toMatchObject({
        source: 'feat', isGrantOnly: true, grants: [{ name: 'Don suivant', abilities: ['int'], castLevel: 2 }],
      })
      expect(await countSheetsUsing(db, 'spells', [await spellId('second-spell')])).toEqual(new Map([[await spellId('second-spell'), 1]]))
    })

    it('se choisit aussi à la création, avec l\'option prise en même temps', async () => {
      const input = async (path: string) => ({
        level: 4, backgroundId: await backgroundId(), ...await asi('next-feat', 4),
        featurePicks: [await pickFeature('paths', `path-${path}`)], choicePicks: await pickSpell('second-spell'),
      })
      await expect(create(await input('second'))).rejects.toThrow(/n'est pas une option/)
      expect(await getSpell(await create(await input('first')), 'second-spell')).toMatchObject({ source: 'feat' })
    })
  })

  describe('options d\'une classe', () => {
    const pick = (key: string) => pickFeature('option-feat', key)

    it('propose les options sans sous-classe, même sans avoir la classe', async () => {
      await expect(levelUp(await create(), await takeFeat('option-feat', { featurePicks: [await pick('option-of-fake-subclass')] })))
        .rejects.toThrow(/n'est pas proposée/)
      await expect(levelUp(await create(), await takeFeat('option-feat', { featurePicks: [await pick('tool-first')] })))
        .rejects.toThrow(/n'est pas proposée/)
      const id = await create()
      await levelUp(id, await takeFeat('option-feat', { featurePicks: [await pick('option-first')] }))
      expect((await getFeatures(id)).map(row => row.key)).toEqual(expect.arrayContaining(['option-feat', 'option-first']))
    })

    it('sans le don, refuse ses choix', async () => {
      await expect(levelUp(await create(), { featurePicks: [await pick('option-first')] })).rejects.toThrow(/n'est pas proposé/)
      await expect(create({ featurePicks: [await pick('option-first')] })).rejects.toThrow(/n'est pas proposé/)
    })

    it('accepte une option de sa sous-classe', async () => {
      const cls = await findId(schema.classes, 'fake-class')
      const subclass = await findId(schema.subclasses, 'fake-subclass')
      const input = async (key: string) => ({
        classId: cls, level: 2, hpBase: 12, subclassId: subclass, bonusFeatureId: await featureId('option-feat'), featurePicks: [await pick(key)],
      })
      await expect(create(await input('option-of-other-subclass'))).rejects.toThrow(/n'est pas proposée/)
      await expect(create(await input('option-of-fake-subclass'))).resolves.toBeTypeOf('number')
    })

    it('accepte aussi une option de sa sous-classe en montant de niveau', async () => {
      const classId = await findId(schema.classes, 'fake-class')
      await db.insert(schema.features).values({ id: 9901, name: 'Amélioration factice', featureType: 'class_feature', classId, levelRequired: 3 })
      await db.insert(schema.progression).values({
        featureId: 9901, kind: 'asi_or_feat', count: { op: 'fixed', value: 1 }, optionSource: { type: 'abilities', from: ['str'], distributions: ['2+1'] },
      })
      const createFake = async () => create({ classId, level: 2, hpBase: 12, subclassId: await findId(schema.subclasses, 'fake-subclass') })
      const input = async (key: string) => ({ classId, ...await takeFeat('option-feat', { featurePicks: [await pick(key)] }) })
      await expect(levelUp(await createFake(), await input('option-of-other-subclass'))).rejects.toThrow(/n'est pas proposée/)
      await expect(levelUp(await createFake(), await input('option-of-fake-subclass'))).resolves.toMatchObject({ newLevel: 3 })
    })

    it('s\'échange seulement à un niveau d\'amélioration', async () => {
      const id = await create()
      await levelUp(id, await takeFeat('option-feat', { featurePicks: [await pick('option-first')] }))
      const swap = { featurePicks: [await pick('option-second')], featureReplacements: [await pick('option-first')] }
      await db.update(schema.progression).set({ count: { op: 'lookup', table: [0, 1, 1, 2] } }).where(eq(schema.progression.featureId, 900))
      await expect(levelUp(id, swap)).rejects.toThrow()
      await levelUp(id)
      await levelUp(id, swap)
      const keys = (await getFeatures(id)).map(row => row.key)
      expect(keys).toContain('option-second')
      expect(keys).not.toContain('option-first')
    })

    it('s\'échange aussi quand l\'historique a donné le don', async () => {
      const loaded = await load(createOriginPack((content) => {
        const given = content.features.find(feature => feature.key === 'given-feat')!
        const { choices } = content.features.find(feature => feature.key === 'option-feat')!
        given.choices = structuredClone(choices)
        for (const { meta } of content.features) if (meta?.grantedSpells?.abilityFrom) meta.grantedSpells = { abilities: ['int'], castLevel: meta.grantedSpells.castLevel }
      }), { allowRemovals: true })
      expect(loaded.status).toBe('loaded')
      const pickGiven = (key: string) => pickFeature('given-feat', key)
      const id = await create({ backgroundId: await backgroundId(), featurePicks: [await pickGiven('option-first')] })
      await levelUp(id, { asiChoice: 'asi', asiBonuses: { str: 2 }, featurePicks: [await pickGiven('option-second')], featureReplacements: [await pickGiven('option-first')] })
      const keys = (await getFeatures(id)).map(row => row.key)
      expect(keys).toEqual(expect.arrayContaining(['given-feat', 'option-second']))
      expect(keys).not.toContain('option-first')
    })

    it('rend ses points au repos long', async () => {
      const id = await create({ bonusFeatureId: await featureId('option-feat') })
      await db.update(schema.characterFeatures).set({ currentUses: RESERVED_POINTS })
      await characterRest(db, id, restSchema.parse({ type: 'long' }))
      expect(await getFeatures(id)).toContainEqual({ key: 'option-feat', source: 'bonus', uses: 0 })
    })
  })

  it('les choix d\'un don ne sortent pas du catalogue ordinaire, ni le contenu privé du public', async () => {
    const [pack] = await db.select().from(schema.contentPacks)
    const feat = await featureId('option-feat')
    const owners = (catalog: Awaited<ReturnType<typeof buildCatalog>>) => catalog.progressions.map(choice => choice.ownerFeatId)
    expect(owners(await buildCatalog(db, { packIds: [pack.id] }))).not.toContain(feat)
    expect(owners(await buildCatalog(db, { packIds: [pack.id], featIds: [feat] }))).toContain(feat)
    expect(owners(await buildCatalog(db, { featIds: [feat] }))).not.toContain(feat)
    expect(await loadFeats(db)).toEqual([])
  })
})

describe('option que l\'on peut changer à tout moment', () => {
  const createWithTool = async () => create({
    classId: await findId(schema.classes, 'fake-class'), level: 2, hpBase: 12, subclassId: await findId(schema.subclasses, 'fake-subclass'),
    featurePicks: [await pickFeature('tools', 'tool-first'), await pickFeature('options', 'option-first')],
  })
  const swap = async (id: number, owner: string, from: string, to: string) => swapOption(db, id, {
    progressionId: await progressionId(owner), fromFeatureId: await featureId(from), toFeatureId: await featureId(to),
  })

  it('propose les autres, et remplace celle de la fiche', async () => {
    const id = await createWithTool()
    expect(await loadOptionSwaps(db, id)).toMatchObject([{ featureId: await featureId('tool-first'), options: [{ name: 'Outil second' }] }])
    await swap(id, 'tools', 'tool-first', 'tool-second')
    expect(await loadOptionSwaps(db, id)).toMatchObject([{ featureId: await featureId('tool-second'), options: [{ name: 'Outil first' }] }])
    const picks = await db.select().from(schema.characterChoices).where(and(
      eq(schema.characterChoices.characterSheetId, id), eq(schema.characterChoices.progressionId, await progressionId('tools')),
    ))
    expect(picks).toHaveLength(1)
    const keys = (await getFeatures(id)).map(row => row.key)
    expect(keys).toContain('tool-second')
    expect(keys).not.toContain('tool-first')
  })

  it('refuse une option ordinaire, une option d\'un autre groupe ou qu\'on n\'a pas', async () => {
    const id = await createWithTool()
    await expect(swap(id, 'options', 'option-first', 'option-second')).rejects.toThrow(/ne peut pas être changée/)
    await expect(swap(id, 'tools', 'tool-first', 'option-second')).rejects.toThrow(/n'est pas proposée/)
    await expect(swap(id, 'tools', 'option-first', 'tool-second')).rejects.toThrow(/n'a pas été choisie/)
    await expect(swap(await create(), 'tools', 'tool-first', 'tool-second')).rejects.toThrow(/ne peut pas être changée/)
    expect((await getFeatures(id)).map(row => row.key)).toContain('tool-first')
  })

  it('sans accès, garde l\'option mais ne la change plus', async () => {
    const id = await createWithTool()
    await revokeAccess()
    expect(await loadOptionSwaps(db, id)).toEqual([])
    await expect(swap(id, 'tools', 'tool-first', 'tool-second')).rejects.toThrow(/ne peut pas être changée/)
    expect((await getFeatures(id)).map(row => row.key)).toContain('tool-first')
  })
})

describe('chargement', () => {
  it('recharger les mêmes fichiers ne change rien', async () => {
    expect((await previewContentPack(db, createOriginPack()) as { preview: { hasChanges: boolean } }).preview.hasChanges).toBe(false)
  })

  it('enregistre les données de l\'historique, de la classe, de l\'espèce et des sorts', async () => {
    const [row] = await db.select().from(schema.backgrounds).where(eq(schema.backgrounds.contentKey, 'fake-background'))
    expect(row).toMatchObject({
      prerequisite: { creatureType: 'fey', isExcluded: true },
      startingEquipment: [{ fixed: [{ item: 'Objet fake-item' }, { po: 7 }] }],
      suggestions: { personality: ['Trait factice'] },
    })
    const [cls] = await db.select().from(schema.classes).where(eq(schema.classes.contentKey, 'fake-class'))
    expect(cls.startingEquipment).toHaveLength(1)
    const [species] = await db.select().from(schema.characterSpecies).where(eq(schema.characterSpecies.contentKey, 'fake-species'))
    expect(species.creatureTypes).toEqual(['humanoid'])
    const [spell] = await db.select().from(schema.spells).where(eq(schema.spells.contentKey, 'background-spell'))
    expect(spell.rangeLabel).toBe('À vue')
    expect(await db.select().from(schema.spellBackgrounds)).toHaveLength(2)
  })

  it('ajoute et retire les liens entre sorts et historiques, sans toucher aux autres', async () => {
    await load(createOriginPack((content) => {
      content.backgrounds[0]!.publicSpells = ['Autre sort public']
      content.spells.find(spell => spell.key === 'background-spell')!.backgrounds = []
    }))
    expect(await db.select().from(schema.spellBackgrounds)).toEqual([{ spellId: 101, backgroundId: await backgroundId() }])
  })
})

describe('format d\'un paquet', () => {
  const find = (content: PackContent, key: string) => content.features.find(feature => feature.key === key)!
  const editGrant = (content: PackContent, over: object) => Object.assign(find(content, 'lineage-magic').effects[0]!.value as object, over)
  const sourceOf = (content: PackContent, key: string) => find(content, key).choices[0]!.optionSource

  it.each<[string, (content: PackContent) => void]>([
    ['une table incomplète', c => c.rollTables[0]!.entries = [{ min: 1, max: 5, text: 'Presque' }]],
    ['une table avec un trou', c => c.rollTables[0]!.entries = [{ min: 1, max: 2, text: 'A' }, { min: 4, max: 6, text: 'B' }]],
    ['une table inconnue', c => find(c, 'given-feat').rollTable = 'unknown'],
    ['un objet de départ inconnu', c => c.backgrounds[0]!.startingEquipment = [{ fixed: [{ item: 'Objet inconnu' }] }]],
    ['un objet de départ du mauvais type', c => c.classes[0]!.startingEquipment = [{ fixed: [{ item: 'Objet fake-item', itemType: 'weapon' }] }]],
    ['une espèce sans type de créature', c => c.species[0]!.creatureTypes = []],
    ['un sort public d\'historique inconnu', c => c.backgrounds[0]!.publicSpells = ['Inconnu']],
    ['un sort d\'un historique inconnu', c => c.spells[0]!.backgrounds = [{ key: 'unknown' }]],
    ['un prérequis d\'espèce inconnu', c => find(c, 'species-feat').prerequisites = { requiredSpeciesKey: 'unknown' }],
    ['ces prérequis sur autre chose qu\'un don', c => find(c, 'passive').prerequisites = { requiredSpeciesKey: 'fake-species' }],
    ['une option d\'historique que rien ne propose', c => removeByKey(c.features, 'paths')],
    ['un groupe d\'historique vide', c => removeByKey(c.features, 'path-first', 'path-second')],
    ['une option d\'historique sans groupe', c => find(c, 'path-first').optionKey = null],
    ['un don qui propose un groupe inconnu', (c) => {
      const source = sourceOf(c, 'option-feat')
      if (source.type === 'feature_group') source.key = 'unknown'
    }],
    ['un choix modifiable ailleurs que sur des options de classe', (c) => {
      const source = sourceOf(c, 'paths')
      if (source.type === 'feature_group') source.isSwappable = true
    }],
    ['des écoles liées à autre chose qu\'une option d\'historique', (c) => {
      const source = sourceOf(c, 'next-feat')
      if (source.type === 'listed_spells') source.schoolsByOption = { passive: ['Evocation'] }
    }],
    ['une école inconnue', (c) => {
      const source = sourceOf(c, 'next-feat')
      if (source.type === 'listed_spells') source.schoolsByOption = { 'path-first': ['Inconnue'] }
    }],
    ['un sort choisi que rien ne permet de lancer', c => find(c, 'next-feat').meta = null],
    ['une caractéristique prise sur une capacité sans ce choix', c => find(c, 'path-first').meta = { grantedSpells: { abilityFrom: 'passive' } }],
    ['une caractéristique de sort qui n\'existe pas', (c) => {
      const source = sourceOf(c, 'given-feat')
      if (source.type === 'enum') source.values = ['chance']
    }],
    ['deux façons de donner la caractéristique', c => find(c, 'path-first').meta = { grantedSpells: { abilityFrom: 'given-feat', abilities: ['int'] } }],
    ['des sorts lancés sans utilisations', c => find(c, 'lineage-magic').maxUsesFormula = null],
    ['des sorts lancés par une capacité de classe', c => find(c, 'passive').meta = { grantedSpells: {} }],
    ['un emplacement de pacte hors d\'une manifestation', c => editGrant(c, { slotUse: 'required' })],
    ['un sort sans lancement, ni du trait, ni par emplacement', c => editGrant(c, { countPerLongRest: 0 })],
    ['un sort donné sans règle d\'emplacement', c => editGrant(c, { slotUse: undefined })],
    ['des points réservés sans options', c => find(c, 'option-feat').choices = []],
    ['des points réservés hors d\'un don', c => Object.assign(find(c, 'passive'), { meta: { resource: 'option_points', pool: true } })],
    ['un choix d\'effet sur un don offert', c => find(c, 'given-feat').effects = [{ type: 'ability_increase_choice', value: { count: 1, amount: 1 } }]],
    ['un choix de classe sur un don', c => find(c, 'species-feat').choices[0] = { kind: 'skill', count: { op: 'fixed', value: 1 }, optionSource: { type: 'skills', from: 'all' }, replaceable: false }],
    ['un trait de choix de lignée qui donne autre chose', c => find(c, 'species-trait').effects = [{ type: 'darkvision', value: { range: 9 } }]],
    ['des bonus au choix ailleurs que sur une espèce', c => find(c, 'passive').choices = find(c, 'species-scores').choices],
  ])('refuse %s', async (_, edit) => {
    expect(await previewContentPack(db, createOriginPack(edit))).toMatchObject({ status: 'invalid' })
  })

  it('demande qu\'un don ne propose les options que d\'une seule classe', async () => {
    expect(await previewContentPack(db, createOriginPack((content) => {
      const proficiencies = find(content, 'class-proficiencies')
      content.classes.push({ ...content.classes[0]!, key: 'second-class', name: 'Deuxième classe' })
      const owner = { type: 'class' as const, key: 'second-class' }
      content.features.push(
        { ...proficiencies, key: 'second-proficiencies', owner }, { ...find(content, 'pool'), key: 'second-pool', owner },
        { ...find(content, 'options'), key: 'second-options', owner }, { ...find(content, 'option-first'), key: 'second-option', owner },
      )
    }))).toMatchObject({ status: 'invalid', issues: [{ message: expect.stringContaining('exactly one class') }] })
  })
})
