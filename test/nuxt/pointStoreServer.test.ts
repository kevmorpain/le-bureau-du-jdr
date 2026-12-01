import { beforeEach, describe, expect, it } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { and, asc, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../server/db/schema'
import type { Effect } from '../../server/db/schema/effects'
import { createCharacter, createCharacterSchema } from '../../server/utils/characterCreate'
import { characterRest, restSchema } from '../../server/utils/characterRest'
import { loadSheetRelations } from '../../server/utils/characterSheetLoader'
import { loadContentPack, previewContentPack } from '../../server/utils/contentPackLoader'
import { createStoreItem, loadStoreItems } from '../../server/utils/pointStore'
import { getPointStoreState } from '../../shared/rules/pointStore'
import { createInventoryEntrySchema, updateInventoryEntrySchema } from '../../shared/utils/item'
import type { PackContent, PackFeature, PackItem } from '../../shared/content-packs/pack'
import { createFeature, createItem, removeByKey } from '../fixtures/contentPack'
import { enforceD1Limits } from '../fixtures/d1Limits'
import { createFakeD1 } from '../fixtures/fakeD1'
import { applyMigration, replayMigrations } from '../fixtures/migrations'
import { createPointPack } from '../fixtures/pointPack'

// Made-up content only: the real one never enters the repository.

const MEMBER = 1
const STORE_LEVEL = 3

let client: Client
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any

const createStorePack = (edit: (content: PackContent) => void = () => {}) => createPointPack((content) => {
  content.items.push(...['token-a', 'token-b', 'plain'].map(key => ({ ...createItem(key), effects: [] })))
  content.features.push(createFeature({
    key: 'object-store',
    name: 'Réceptacle factice',
    levelRequired: STORE_LEVEL,
    maxUsesFormula: { op: 'fixed', value: 4 },
    meta: { pointStore: { resource: 'spell_points', items: ['token-b', 'token-a'] } },
  }))
  edit(content)
})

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
const itemId = (key: string) => findId(schema.items, key)
const storeId = () => findId(schema.features, 'object-store')

const createSheet = async (level = STORE_LEVEL): Promise<number> => (await createCharacter(db, createCharacterSchema.parse({
  name: 'Test', hpBase: 8 + 5 * (level - 1), classId: await findId(schema.classes, 'fake-class'), level, speciesId: 1,
  subclassId: await findId(schema.subclasses, 'fake-subclass'),
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, classSkills: [], spellIds: [],
  featurePicks: [{
    progressionId: (await db.select().from(schema.progression).where(eq(schema.progression.featureId, await findId(schema.features, 'options'))))[0].id,
    featureId: await findId(schema.features, 'option-first'),
  }],
}), MEMBER)).id

const createObject = async (sheet: number, key: string) => createStoreItem(db, sheet, await storeId(), await itemId(key))
const getEntries = async (sheet: number) => {
  const keys = new Map(((await db.select().from(schema.items)) as { id: number, contentKey: string }[]).map(item => [item.id, item.contentKey]))
  const rows = await db.select().from(schema.characterInventory)
    .where(eq(schema.characterInventory.characterSheetId, sheet)).orderBy(asc(schema.characterInventory.id))
  return (rows as (typeof schema.characterInventory.$inferSelect)[])
    .map(row => ({ id: row.id, key: keys.get(row.itemId), quantity: row.quantity, equipped: row.equipped, isLinked: row.storeFeatureId !== null }))
}
const whereStore = async (sheet: number) =>
  and(eq(schema.characterFeatures.characterSheetId, sheet), eq(schema.characterFeatures.featureId, await storeId()))
const getSavedPoints = async (sheet: number): Promise<number | undefined> =>
  (await db.select().from(schema.characterFeatures).where(await whereStore(sheet)))[0]?.currentUses
const savePoints = async (sheet: number, currentUses: number) =>
  db.update(schema.characterFeatures).set({ currentUses }).where(await whereStore(sheet))

beforeEach(async () => {
  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  db = drizzle(createFakeD1(enforceD1Limits(client)), { schema })

  await db.insert(schema.users).values({ id: MEMBER, provider: 'discord', providerUserId: 'member', name: 'Membre' })
  await db.insert(schema.abilityScores).values(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id })))
  await db.insert(schema.magicSchools).values({ id: 5, name: 'Evocation' })
  await db.insert(schema.characterSpecies).values({ id: 1, name: 'Espèce publique', size: 'M', speed: 9 })
  await db.insert(schema.classes).values({ id: 1, name: 'Classe publique', hitDice: '1d8' })
  await db.insert(schema.spells).values(['Sort public', 'Autre sort public'].map((name, i) => (
    { id: 100 + i, name, level: 1, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: 5 })))

  expect((await load(createStorePack())).status).toBe('loaded')
  const [pack] = await db.select().from(schema.contentPacks)
  await db.insert(schema.contentPackUsers).values({ packId: pack.id, userId: MEMBER })
})

describe('création de l\'objet d\'une réserve', () => {
  it('propose les objets de la capacité, dans l\'ordre du paquet', async () => {
    expect(await loadStoreItems(db, await createSheet(), await storeId()))
      .toEqual(await Promise.all(['token-b', 'token-a'].map(async key => ({ id: await itemId(key), name: `Objet ${key}`, description: null }))))
  })

  it('ajoute un objet lié, équipé et vide', async () => {
    const sheet = await createSheet()
    await savePoints(sheet, 3)
    await createObject(sheet, 'token-a')
    expect(await getEntries(sheet)).toMatchObject([{ key: 'token-a', quantity: 1, equipped: true, isLinked: true }])
    expect(await getSavedPoints(sheet)).toBe(0)
  })

  it('enregistre aussi une réserve qui n\'a pas encore de ligne à elle', async () => {
    const sheet = await createSheet()
    await db.update(schema.features).set({ featureType: 'background_feature', classId: null }).where(eq(schema.features.id, await storeId()))
    await db.insert(schema.backgrounds).values({
      id: 50, name: 'Historique', skillProficiencies: [], toolProficiencies: [], languageProficiencies: [], featureName: '', featureDescription: '', description: '',
    })
    await db.insert(schema.backgroundFeatures).values({ backgroundId: 50, featureId: await storeId() })
    await db.update(schema.characterSheets).set({ backgroundId: 50 }).where(eq(schema.characterSheets.id, sheet))
    await db.delete(schema.characterFeatures).where(await whereStore(sheet))
    await createObject(sheet, 'token-a')
    expect(await getSavedPoints(sheet)).toBe(0)
  })

  it.each(['token-a', 'token-b'])('remplacer par « %s » rend l\'ancien objet inerte et perd ses points', async (key) => {
    const sheet = await createSheet()
    await createObject(sheet, 'token-a')
    await savePoints(sheet, 2)
    await createObject(sheet, key)
    expect(await getEntries(sheet)).toMatchObject([
      { key: 'token-a', equipped: false, isLinked: false },
      { key, equipped: true, isLinked: true },
    ])
    expect(await getSavedPoints(sheet)).toBe(0)
  })

  it('un objet retiré emporte ses points, et le suivant est vide', async () => {
    const sheet = await createSheet()
    await createObject(sheet, 'token-a')
    await savePoints(sheet, 2)
    await db.delete(schema.characterInventory).where(eq(schema.characterInventory.characterSheetId, sheet))
    const feature = { ...(await db.select().from(schema.features).where(eq(schema.features.id, await storeId())))[0], currentUses: await getSavedPoints(sheet) }
    expect(getPointStoreState(feature, [])).toMatchObject({ entry: null, held: 0 })
    await createObject(sheet, 'token-b')
    expect(await getSavedPoints(sheet)).toBe(0)
  })

  it('deux créations simultanées ne laissent qu\'un objet actif', async () => {
    const sheet = await createSheet()
    await Promise.all([createObject(sheet, 'token-a'), createObject(sheet, 'token-b')])
    expect((await getEntries(sheet)).filter(entry => entry.isLinked)).toHaveLength(1)
  })

  it('ne touche pas aux autres fiches', async () => {
    const [sheet, other] = [await createSheet(), await createSheet()]
    await createObject(other, 'token-a')
    await savePoints(other, 2)
    await createObject(sheet, 'token-b')
    expect(await getEntries(other)).toMatchObject([{ key: 'token-a', equipped: true, isLinked: true }])
    expect(await getSavedPoints(other)).toBe(2)
  })

  it('n\'écrit rien si une des écritures échoue', async () => {
    const sheet = await createSheet()
    await createObject(sheet, 'token-a')
    await savePoints(sheet, 2)
    await client.execute('CREATE TRIGGER refuse_entry BEFORE INSERT ON character_inventory BEGIN SELECT RAISE(ABORT, \'refused\'); END')
    await expect(createObject(sheet, 'token-b')).rejects.toThrow()
    expect(await getEntries(sheet)).toMatchObject([{ key: 'token-a', equipped: true, isLinked: true }])
    expect(await getSavedPoints(sheet)).toBe(2)
  })

  it('un repos garde l\'objet et ses points', async () => {
    const sheet = await createSheet()
    await createObject(sheet, 'token-a')
    await savePoints(sheet, 2)
    for (const type of ['short', 'long']) await characterRest(db, sheet, restSchema.parse({ type }))
    expect(await getEntries(sheet)).toMatchObject([{ key: 'token-a', equipped: true, isLinked: true }])
    expect(await getSavedPoints(sheet)).toBe(2)
  })
})

describe('refus', () => {
  it('refuse un objet que la capacité ne crée pas', async () => {
    const sheet = await createSheet()
    await expect(createObject(sheet, 'plain')).rejects.toThrow(/introuvable/)
    expect(await getEntries(sheet)).toEqual([])
  })

  it('refuse une capacité sans objets, d\'un niveau trop haut ou absente de la fiche', async () => {
    const sheet = await createSheet()
    await expect(loadStoreItems(db, sheet, await findId(schema.features, 'store'))).rejects.toThrow(/introuvable/)
    await db.update(schema.characterClasses).set({ level: STORE_LEVEL - 1 }).where(eq(schema.characterClasses.characterSheetId, sheet))
    await expect(createObject(sheet, 'token-a')).rejects.toThrow(/introuvable/)
    await expect(createObject(await createSheet(STORE_LEVEL - 1), 'token-a')).rejects.toThrow(/introuvable/)
    await expect(createObject(9999, 'token-a')).rejects.toThrow(/introuvable/)
  })

  it('sans accès, garde l\'objet mais n\'en crée plus', async () => {
    const sheet = await createSheet()
    await createObject(sheet, 'token-a')
    await db.delete(schema.contentPackUsers)
    await expect(loadStoreItems(db, sheet, await storeId())).rejects.toThrow(/introuvable/)
    await expect(createObject(sheet, 'token-b')).rejects.toThrow(/introuvable/)
    expect(await getEntries(sheet)).toMatchObject([{ key: 'token-a', isLinked: true }])
  })

  it('les autres routes de l\'inventaire n\'écrivent pas le lien', () => {
    expect(createInventoryEntrySchema.parse({ itemId: 1, storeFeatureId: 2 })).not.toHaveProperty('storeFeatureId')
    expect(updateInventoryEntrySchema.parse({ equipped: true, storeFeatureId: 2 })).toEqual({ equipped: true })
  })
})

describe('chargement d\'un paquet', () => {
  const dropToken = (content: PackContent) => {
    content.features.find(feature => feature.key === 'object-store')!.meta = { pointStore: { resource: 'spell_points', items: ['token-b'] } }
  }

  it('recharger les mêmes fichiers ne change rien', async () => {
    expect(await load(createStorePack())).toMatchObject({ status: 'unchanged' })
  })

  it('refuse d\'enlever de la liste un objet actif, pas un objet inerte', async () => {
    const sheet = await createSheet()
    await createObject(sheet, 'token-a')
    expect(await load(createStorePack(dropToken))).toMatchObject({
      status: 'inUse', preview: { inUse: [{ kind: 'storeItems', key: 'object-store/token-a', sheets: 1 }] },
    })
    await createObject(sheet, 'token-b')
    expect(await load(createStorePack(dropToken))).toMatchObject({ status: 'loaded', preview: { removals: 0 } })
  })

  it('refuse aussi si l\'objet est créé entre l\'aperçu et le chargement', async () => {
    const sheet = await createSheet()
    const pack = createStorePack(dropToken)
    const preview = await previewContentPack(db, pack)
    if (preview.status !== 'ready') throw new Error('not ready')
    await createObject(sheet, 'token-a')
    const result = await loadContentPack(db, pack, { digest: preview.preview.digest, createPack: true, allowRemovals: false })
    expect(result.status).toBe('conflict')
    expect(await loadStoreItems(db, sheet, await storeId())).toHaveLength(2)
  })

  it('refuse de retirer la capacité ou l\'objet tant qu\'une fiche les utilise', async () => {
    const sheet = await createSheet()
    await createObject(sheet, 'token-a')
    await db.delete(schema.characterFeatures).where(await whereStore(sheet))
    await db.update(schema.characterClasses).set({ level: 1 }).where(eq(schema.characterClasses.characterSheetId, sheet))
    const removed = await load(createStorePack(content => removeByKey(content.features, 'object-store')), { allowRemovals: true })
    expect(removed).toMatchObject({ status: 'inUse', preview: { inUse: [{ kind: 'features', key: 'object-store' }] } })
    expect(await load(createStorePack((content) => {
      dropToken(content)
      removeByKey(content.items, 'token-a')
    }), { allowRemovals: true })).toMatchObject({ status: 'inUse', preview: { inUse: [{ kind: 'items', key: 'token-a' }] } })
  })

  const editStore = (content: PackContent, items: string[]) => {
    (content.features.find(feature => feature.key === 'object-store') as PackFeature).meta!.pointStore!.items = items
  }
  const editItem = (content: PackContent, over: Partial<PackItem>) => Object.assign(content.items.find(item => item.key === 'token-a')!, over)

  it.each<[string, (content: PackContent) => void]>([
    ['une liste vide', content => editStore(content, [])],
    ['un objet inconnu', content => editStore(content, ['unknown'])],
    ['un objet cité deux fois', content => editStore(content, ['token-a', 'token-a'])],
    ['un objet cité par deux capacités', (content) => {
      content.features.find(feature => feature.key === 'store')!.meta!.pointStore!.items = ['token-a']
    }],
    ['un objet à charges', content => editItem(content, { maxUses: 3 })],
    ['un objet à harmoniser', content => editItem(content, { requiresAttunement: true })],
    ['un bonus de réserve sur un objet qu\'aucune capacité ne crée', (content) => {
      content.items.find(item => item.key === 'plain')!.effects = [{ type: 'store_item_bonus', value: { kind: 'healing' } }]
    }],
    ['un bonus de réserve sur une capacité', (content) => {
      content.features.find(feature => feature.key === 'object-store')!.effects = [{ type: 'store_item_bonus', value: { kind: 'healing' } }]
    }],
    ['un bonus de réserve sur une capacité active', (content) => {
      content.features.find(feature => feature.key === 'passive')!.meta = { whileActive: [{ type: 'store_item_bonus', value: { kind: 'healing' } }] }
    }],
    ['un bonus de réserve inconnu', content => editItem(content, { effects: [{ type: 'store_item_bonus', value: { kind: 'other' } }] as unknown as Effect[] })],
    ['un bonus de dégâts sans dé', content => editItem(content, { effects: [{ type: 'store_item_bonus', value: { kind: 'damage', damageType: 'fire' } }] as unknown as Effect[] })],
    ['un sort inconnu sans composante', content => editItem(content, { effects: [{ type: 'store_item_bonus', value: { kind: 'no_material', spellName: 'Inconnu' } }] })],
    ['un objet qui a d\'autres effets', content => editItem(content, { effects: createItem('other').effects })],
    ['un objet d\'un autre type', content => editItem(content, { itemType: 'tool', properties: { tool_type: 'other', category: 'Divers' } } as Partial<PackItem>)],
    ['un choix que l\'on peut changer à tout moment', (content) => {
      Object.assign(content.features.find(feature => feature.key === 'options')!.choices[0]!.optionSource, { isSwappable: true })
    }],
  ])('refuse %s', async (_, edit) => {
    expect(await previewContentPack(db, createStorePack(edit))).toMatchObject({ status: 'invalid' })
  })
})

describe('bonus d\'un objet', () => {
  it('se chargent, se relisent avec l\'inventaire et ne changent pas au rechargement', async () => {
    const effects: Effect[] = [
      { type: 'store_item_bonus', value: { kind: 'damage', sides: 6, damageType: 'fire' } },
      { type: 'store_item_bonus', value: { kind: 'no_material', spellName: 'Sort public' } },
    ]
    const pack = createStorePack((content) => {
      content.items.find(item => item.key === 'token-a')!.effects = effects
    })
    expect(await load(pack)).toMatchObject({ status: 'loaded' })
    expect(await load(pack)).toMatchObject({ status: 'unchanged' })
    const sheet = await createSheet()
    await createObject(sheet, 'token-a')
    const { inventory } = await loadSheetRelations(db, sheet)
    expect(inventory[0].item.effects.map(({ type, value }: Effect) => ({ type, value }))).toEqual(effects)
  })
})

describe('migration 0195', () => {
  it('garde les objets existants, sans lien, et n\'accepte qu\'un objet actif', async () => {
    const old = createClient({ url: ':memory:' })
    await old.execute('PRAGMA foreign_keys = ON')
    await replayMigrations(old, { before: '0195_store_items.sql' })
    await old.execute('INSERT INTO character_species (id, name, size, speed) VALUES (1, \'Espèce\', \'M\', 9)')
    await old.execute('INSERT INTO character_sheets (id, name, species_id) VALUES (1, \'Test\', 1)')
    await old.execute('INSERT INTO items (id, name, item_type, properties) VALUES (900001, \'Objet\', \'equipment\', \'{}\')')
    await old.execute('INSERT INTO features (id, name, feature_type) VALUES (900001, \'Capacité\', \'class_feature\')')
    const add = (feature: string) => `INSERT INTO character_inventory (character_sheet_id, item_id${feature && ', store_feature_id'}) VALUES (1, 900001${feature})`
    await old.execute(add(''))
    await old.execute(add(''))

    await applyMigration(old, '0195_store_items.sql')
    const getLinks = async () => (await old.execute('SELECT store_feature_id AS link FROM character_inventory ORDER BY id')).rows.map(row => row.link)
    expect(await getLinks()).toEqual([null, null])

    await old.execute(add(', 900001'))
    await expect(old.execute(add(', 900001'))).rejects.toThrow(/UNIQUE/)
    await old.execute('DELETE FROM features WHERE id = 900001')
    expect(await getLinks()).toEqual([null, null, null])
  })
})
