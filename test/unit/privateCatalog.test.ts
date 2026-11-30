import { readdir } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createClient, type Client } from '@libsql/client'
import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import * as h3 from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '../../server/db/schema'
import { loadContentPack, previewContentPack } from '../../server/utils/contentPackLoader'
import { isPrivateCatalogPath } from '../../server/utils/privateCatalog'
import type { PrivateCatalogDetails } from '../../shared/utils/privateCatalog'
import { createPack, HOMONYM_CLASS } from '../fixtures/contentPack'
import { enforceD1Limits, type D1Usage } from '../fixtures/d1Limits'
import { createFakeD1 } from '../fixtures/fakeD1'
import { replayMigrations } from '../fixtures/migrations'
import { createOriginPack } from '../fixtures/originPack'

// Made-up content only: the real one never enters the repository.

const MEMBER = 1
const STRANGER = 2
const PUBLIC_HOMONYM = 1
const PUBLIC_BACKGROUND = 50
const OTHER_PACK = 99
// What only the packs hold, whatever the route.
const PRIVATE_TEXT = /factice|fake-|Autre paquet/

const SERVER = join(process.cwd(), 'server')
const PRIVATE_API = join(SERVER, 'api', 'private-catalog')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const database = vi.hoisted(() => ({ current: null as any }))
vi.mock('~~/server/utils/db', async () => ({
  schema: await import('../../server/db/schema'),
  db: new Proxy({}, { get: (_, prop) => database.current[prop] }),
}))

let client: Client
let usage: D1Usage
let packId: number
let fetchApi: (path: string, userId?: number) => Promise<Response>

const importHandler = async (file: string): Promise<h3.EventHandler> => (await import(/* @vite-ignore */ pathToFileURL(file).href)).default

const listPrivateFiles = async () => (await readdir(PRIVATE_API, { recursive: true }))
  .filter(file => file.endsWith('.ts'))
  .map(file => file.split(sep).join('/'))

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const findId = async (table: any, key: string): Promise<number> => (await database.current
  .select({ id: table.id }).from(table).where(and(eq(table.contentKey, key), eq(table.packId, packId))))[0].id
const readJson = async (path: string, userId = MEMBER) => (await fetchApi(path, userId)).json()
const readNames = async (path: string, userId = MEMBER): Promise<string[]> =>
  (await readJson(path, userId)).map((row: { name: string }) => row.name)
const revokeAccess = () => database.current.delete(schema.contentPackUsers).where(eq(schema.contentPackUsers.userId, MEMBER))

/** Each private route, with the public one it must answer like for an account without access. */
const getPaths = async (): Promise<Record<string, { path: string, publicPath: string | null }>> => {
  const species = await findId(schema.characterSpecies, 'fake-species')
  const option = await findId(schema.features, 'option-first')
  return {
    'backgrounds.get.ts': { path: 'backgrounds', publicPath: 'catalog/backgrounds' },
    'class-features.get.ts': { path: 'class-features', publicPath: 'catalog/class-features' },
    'classes.get.ts': { path: 'classes', publicPath: 'catalog/classes' },
    'details.get.ts': { path: 'details', publicPath: null },
    'feats.get.ts': { path: 'feats', publicPath: 'catalog/feats' },
    'feature-options.get.ts': { path: `feature-options?ids=${option},1`, publicPath: `catalog/feature-options?ids=${option},1` },
    'invocations.get.ts': { path: 'invocations', publicPath: 'catalog/invocations' },
    'items.get.ts': { path: 'items', publicPath: 'items' },
    'progressions.get.ts': { path: 'progressions', publicPath: 'catalog/progressions' },
    'species.get.ts': { path: 'species', publicPath: 'catalog/species' },
    'species/[id].get.ts': { path: `species/${species}`, publicPath: `catalog/species/${species}` },
    'spells.get.ts': { path: 'spells', publicPath: 'spells' },
  }
}

beforeEach(async () => {
  for (const name of ['defineEventHandler', 'createError', 'setResponseHeader', 'getRouterParam', 'getRouterParams', 'getQuery'] as const) {
    vi.stubGlobal(name, h3[name])
  }
  vi.stubGlobal('requireUserSession', (event: h3.H3Event) => {
    const id = Number(h3.getHeader(event, 'x-test-user'))
    if (!id) throw h3.createError({ statusCode: 401 })
    return { user: { id, name: 'Session', avatar: null } }
  })

  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  usage = { queries: 0, batchStatements: 0 }
  const db = database.current = drizzle(createFakeD1(enforceD1Limits(client, usage)), { schema })

  await db.insert(schema.users).values([
    { id: MEMBER, provider: 'discord', providerUserId: 'member', name: 'Membre' },
    { id: STRANGER, provider: 'google', providerUserId: 'stranger', name: 'Inconnu' },
  ])
  await db.insert(schema.abilityScores).values(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id })))
  await db.insert(schema.magicSchools).values([{ id: 1, name: 'Abjuration' }, { id: 5, name: 'Evocation' }])
  await db.insert(schema.characterSpecies).values({ id: 1, name: 'Espèce publique', size: 'M', speed: 9, creatureTypes: ['humanoid'] })
  await db.insert(schema.classes).values([
    { id: PUBLIC_HOMONYM, name: HOMONYM_CLASS, hitDice: '1d8', spellcastingType: 'full', spellcastingAbility: 'wis' },
    { id: 2, name: 'Classe publique', hitDice: '1d8' },
  ])
  await db.insert(schema.backgrounds).values({ id: PUBLIC_BACKGROUND, name: 'Historique public' })
  await db.insert(schema.items).values({ id: 800, name: 'Objet public', itemType: 'equipment', properties: { category: 'Divers' } })
  await db.insert(schema.spells).values(['Sort public', 'Autre sort public', 'Sort de l\'homonyme', 'Sort public sans liste'].map((name, i) => (
    { id: 100 + i, name, level: 1, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: 5 })))
  await db.insert(schema.spellClasses).values([{ spellId: 102, classId: PUBLIC_HOMONYM }, { spellId: 100, classId: 2 }])

  const pack = createOriginPack()
  const preview = await previewContentPack(db, pack)
  if (preview.status !== 'ready') throw new Error(JSON.stringify(preview.issues))
  expect((await loadContentPack(db, pack, { digest: preview.preview.digest, createPack: true, allowRemovals: false })).status).toBe('loaded')
  packId = (await db.select().from(schema.contentPacks))[0]!.id
  await db.insert(schema.contentPackUsers).values({ packId, userId: MEMBER })

  await db.insert(schema.contentPacks).values({ id: OTHER_PACK, key: 'other', name: 'Autre paquet' })
  await db.insert(schema.classes).values({ id: 900, name: 'Autre paquet : classe', hitDice: '1d8', packId: OTHER_PACK })
  await db.insert(schema.backgrounds).values({ id: 900, name: 'Autre paquet : historique', packId: OTHER_PACK })
  await db.insert(schema.characterSpecies).values({ id: 900, name: 'Autre paquet : espèce', size: 'M', speed: 9, creatureTypes: ['fey'], packId: OTHER_PACK })
  await db.insert(schema.features).values({ id: 900, name: 'Autre paquet : don', featureType: 'feat', levelRequired: 4, packId: OTHER_PACK })
  await db.insert(schema.spells).values({ id: 900, name: 'Autre paquet : sort', level: 1, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: 5, packId: OTHER_PACK })
  await db.insert(schema.spellBackgrounds).values({ spellId: 100, backgroundId: 900 })
  await db.insert(schema.spellClasses).values({ spellId: 103, classId: 900 })
  await db.insert(schema.characterSheets).values([
    { id: 1, ownerId: MEMBER, speciesId: 1, name: 'Fiche', backgroundId: await findId(schema.backgrounds, 'fake-background') },
    { id: 2, ownerId: MEMBER, speciesId: 1, name: 'Fiche publique', backgroundId: PUBLIC_BACKGROUND },
  ])

  const app = h3.createApp()
  const router = h3.createRouter()
  const addRoute = async (path: string, ...file: string[]) => router.get(path, await importHandler(join(SERVER, 'api', ...file)))
  app.use(await importHandler(join(SERVER, 'middleware', 'private-catalog-authz.ts')))
  for (const file of await listPrivateFiles()) {
    const route = file.replace(/\.get\.ts$/, '').replace(/\[(\w+)\]/g, ':$1')
    await addRoute(`/api/private-catalog/${route}`, 'private-catalog', ...file.split('/'))
    // Same route, outside the prefix that the middleware protects.
    await addRoute(`/api/unprotected/${route}`, 'private-catalog', ...file.split('/'))
  }
  for (const file of ['backgrounds', 'class-features', 'classes', 'feats', 'feature-options', 'invocations', 'progressions', 'species']) {
    await addRoute(`/api/catalog/${file}`, 'catalog', `${file}.get.ts`)
  }
  await addRoute('/api/catalog/species/:id', 'catalog', 'species', '[id].get.ts')
  await addRoute('/api/spells', 'spells.get.ts')
  await addRoute('/api/items', 'items.get.ts')
  await addRoute('/api/character_sheets/:id/backgrounds', 'character_sheets', '[id]', 'backgrounds.get.ts')
  app.use(router)

  const handler = h3.toWebHandler(app)
  fetchApi = (path, userId) => handler(new Request(`http://localhost/api/${path}`, { headers: userId ? { 'x-test-user': String(userId) } : {} }))
})

afterEach(() => {
  client.close()
  vi.unstubAllGlobals()
})

describe('guard of /api/private-catalog', () => {
  it('covers the whole prefix, and nothing around it', () => {
    for (const path of ['/api/private-catalog', '/api/private-catalog/', '/api/private-catalog?x=1', '/api/private-catalog/a/1?x=1']) expect(isPrivateCatalogPath(path)).toBe(true)
    for (const path of ['/api/private-catalogs', '/api/catalog/classes', '/api/spells', '/private-catalog']) expect(isPrivateCatalogPath(path)).toBe(false)
  })

  it('knows every route: a new one must be added to these tests', async () => {
    expect((await listPrivateFiles()).sort()).toEqual(Object.keys(await getPaths()).sort())
  })

  it('refuses every route without a session, and none may be stored', async () => {
    for (const { path } of Object.values(await getPaths())) {
      const response = await fetchApi(`private-catalog/${path}`)
      expect(response.status, path).toBe(401)
      expect(await response.text(), path).not.toMatch(PRIVATE_TEXT)
      expect((await fetchApi(`private-catalog/${path}`, MEMBER)).headers.get('cache-control'), path).toBe('no-store')
    }
  })

  it('makes every route fail without it, even for an account with access', async () => {
    for (const { path } of Object.values(await getPaths())) {
      const response = await fetchApi(`unprotected/${path}`, MEMBER)
      expect(response.status, path).toBe(500)
      expect(await response.text(), path).not.toMatch(PRIVATE_TEXT)
    }
  })
})

describe('content by account', () => {
  it('answers exactly like the public routes without access, and after it is removed', async () => {
    const paths = Object.values(await getPaths())
    const check = async (userId: number) => {
      for (const { path, publicPath } of paths) {
        const response = await fetchApi(`private-catalog/${path}`, userId)
        const text = await response.text()
        expect(text, path).not.toMatch(PRIVATE_TEXT)
        if (publicPath === null) continue
        const expected = await fetchApi(publicPath)
        expect(response.status, path).toBe(expected.status)
        expect(text.replaceAll(/"stack":\[.*?\]/gs, ''), path).toBe((await expected.text()).replaceAll(/"stack":\[.*?\]/gs, ''))
      }
      expect(await readJson('private-catalog/details', userId)).toEqual({
        classes: [], species: [], creatureTypes: {}, backgrounds: [], featRequirements: {}, choiceOwnerNames: {},
      })
    }
    await check(STRANGER)
    for (const { path } of paths.filter(({ path }) => path !== 'invocations' && path !== 'progressions')) {
      expect(await (await fetchApi(`private-catalog/${path}`, MEMBER)).text(), path).toMatch(/factice|fake-|Option first|Capacité|darkvision/)
    }
    await revokeAccess()
    await check(MEMBER)
  })

  it('never serves another pack, with or without extended content', async () => {
    for (const { path } of Object.values(await getPaths())) {
      for (const suffix of ['', `${path.includes('?') ? '&' : '?'}extended=1`]) {
        expect(await (await fetchApi(`private-catalog/${path}${suffix}`, MEMBER)).text(), path).not.toContain('Autre paquet')
      }
    }
  })

  it('keeps the descriptions out of the public catalog', async () => {
    await database.current.update(schema.classes).set({ description: 'Texte interne' })
    await database.current.update(schema.characterSpecies).set({ description: 'Texte interne' })
    for (const path of ['catalog/classes', 'catalog/species', 'catalog/species/1']) {
      expect(await (await fetchApi(path)).text(), path).not.toMatch(/"description":("Texte interne"|null),"hitDice"|Texte interne/)
    }
    expect((await readJson('catalog/classes'))[0]).not.toHaveProperty('description')
  })
})

describe('homonyms and spell lists', () => {
  const readSpells = (query: string) => readNames(`private-catalog/spells?${query}`)

  it('tells a private class from the public one of the same name', async () => {
    const privateId = await findId(schema.classes, 'fake-class')
    const classes: { id: number, name: string, packId: number | null }[] = await readJson('private-catalog/classes')
    expect(classes.filter(cls => cls.name === HOMONYM_CLASS).map(({ id, packId: pack }) => [id, pack]))
      .toEqual([[PUBLIC_HOMONYM, null], [privateId, packId]])
    expect(await readSpells(`classId=${PUBLIC_HOMONYM}`)).toEqual(['Sort de l\'homonyme'])
    const names = await readSpells(`classId=${privateId}`)
    expect(names).toContain('Sort public')
    expect(names).not.toContain('Sort de l\'homonyme')
  })

  it('marks only the private species', async () => {
    expect(await readJson('private-catalog/species')).toEqual([
      { id: await findId(schema.characterSpecies, 'fake-species'), name: 'Espèce factice', packId },
      { id: 1, name: 'Espèce publique' },
    ])
  })

  it('adds the spells of the subclass and of the background, if the account may use them', async () => {
    const classId = await findId(schema.classes, 'fake-class')
    const subclassId = await findId(schema.subclasses, 'fake-subclass')
    const backgroundId = await findId(schema.backgrounds, 'fake-background')
    expect(await readSpells(`classId=${classId}`)).not.toContain('Sort subclass-spell')
    expect(await readSpells(`classId=${classId}&subclassId=${subclassId}`)).toEqual(expect.arrayContaining(['Sort subclass-spell', 'Autre sort public']))
    expect(await readSpells(`classId=${PUBLIC_HOMONYM}&backgroundId=${backgroundId}`)).toEqual(expect.arrayContaining(['Sort d\'historique', 'Sort public']))
    expect(await readSpells(`classId=${PUBLIC_HOMONYM}&backgroundId=900`)).toEqual(['Sort de l\'homonyme'])
    expect(await readSpells('classId=900')).toEqual([])
    await revokeAccess()
    expect(await readSpells(`classId=${classId}`)).toEqual([])
    expect(await readSpells(`classId=${PUBLIC_HOMONYM}&backgroundId=${backgroundId}`)).toEqual(['Sort de l\'homonyme'])
  })

  it('reads the list of another class for a casting subclass', async () => {
    await database.current.insert(schema.classes).values({ id: 950, name: 'Classe sans magie', hitDice: '1d8', spellcastingType: 'none', subclassLevel: 3 })
    const { spellRules } = createPack().content.subclasses.find(sub => sub.key === 'caster-subclass')!
    const base = { classId: 950, spellcastingAbility: 'int' as const, spellRules }
    await database.current.insert(schema.subclasses).values([
      { ...base, id: 700, name: 'Lanceuse privée', packId },
      { ...base, id: 701, name: 'Lanceuse publique' },
    ])
    // The list is named: it is the one of the pack for a private subclass, the public one otherwise.
    expect(await readSpells('classId=950&subclassId=700')).toContain('Sort public')
    expect(await readSpells('classId=950&subclassId=701')).toEqual(['Sort de l\'homonyme'])
    // A class of another pack gives no list, even one that is public.
    await database.current.update(schema.classes).set({ packId: OTHER_PACK }).where(eq(schema.classes.id, 950))
    expect(await readSpells('classId=950&subclassId=701')).toEqual([])
  })

  it('finds the spells of no class list, whatever the lists of the packs it cannot use', async () => {
    const unlisted = await readSpells('unlisted=1')
    expect(unlisted).toEqual(expect.arrayContaining(['Rituel hors liste', 'Sort hors liste', 'Sort public sans liste']))
    for (const listed of ['Sort public', 'Sort de l\'homonyme', 'Sort second-spell']) expect(unlisted).not.toContain(listed)
  })
})

describe('what the wizards need', () => {
  it('describes the private classes, species, backgrounds, feats and choices', async () => {
    const details: PrivateCatalogDetails = await readJson('private-catalog/details')
    const ids = {
      species: await findId(schema.characterSpecies, 'fake-species'),
      background: await findId(schema.backgrounds, 'fake-background'),
      given: await findId(schema.features, 'given-feat'),
      next: await findId(schema.features, 'next-feat'),
      options: await findId(schema.features, 'options'),
    }
    const [cls] = details.classes
    expect(cls).toMatchObject({ description: 'Description de classe factice', spellPoints: { op: 'mul' } })
    expect(cls!.features).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Capacité passive', level: 1, subclassId: null }),
      expect.objectContaining({ name: 'Capacité subclass-feature', level: 2, subclassId: await findId(schema.subclasses, 'fake-subclass') }),
    ]))
    // Options and carriers are not given: they are chosen, or only hold a choice.
    expect(cls!.features.map(feature => feature.name)).not.toEqual(expect.arrayContaining(['Option first']))
    expect(details.species).toEqual([expect.objectContaining({ id: ids.species, description: 'Description d\'espèce factice', size: 'M', speed: 9 })])
    expect(details.creatureTypes).toEqual({ 1: ['humanoid'], [ids.species]: ['humanoid'] })
    expect(details.backgrounds.find(({ id }) => id === ids.background)).toEqual({
      id: ids.background,
      feats: [{ id: ids.given, name: 'Don offert', description: 'Description factice' }],
      effects: [{ type: 'skill_proficiency', value: { skill: 'arcana' } }],
    })
    expect(details.featRequirements[ids.given]).toMatchObject({ isGiven: true, backgroundId: ids.background })
    expect(details.featRequirements[ids.next]).toEqual({ level: 3, speciesId: null, backgroundId: null, featureId: ids.given, isGiven: false })
    // Not even the ids of another pack.
    expect(details.featRequirements).not.toHaveProperty('900')
    expect(details.choiceOwnerNames[ids.options]).toBe('Capacité options')
  })

  it('offers the choices of the feats, which only resolve for who has them', async () => {
    const feat = await findId(schema.features, 'option-feat')
    const owners = async (path: string) => (await readJson(path)).progressions.map((p: { ownerFeatId?: number }) => p.ownerFeatId)
    expect(await owners('private-catalog/progressions')).toContain(feat)
    expect(await owners('catalog/progressions')).not.toContain(feat)
  })

  it('reads every choice in a few queries, however many there are', async () => {
    const count = async () => {
      usage.queries = 0
      expect((await fetchApi('private-catalog/progressions', MEMBER)).status).toBe(200)
      return usage.queries
    }
    const before = await count()
    for (let i = 0; i < 60; i++) {
      await database.current.insert(schema.features).values({ id: 5000 + i, name: 'Choix', featureType: 'class_feature', classId: PUBLIC_HOMONYM, packId })
      await database.current.insert(schema.progression).values({ featureId: 5000 + i, kind: 'subclass', count: { op: 'fixed', value: 1 }, optionSource: { type: 'subclasses' } })
    }
    expect(await count()).toBe(before)
    expect(before).toBeLessThanOrEqual(8)
  })

  it('names more than 100 options at once', async () => {
    await database.current.insert(schema.features).values({ id: 6120, name: 'Dernière option', featureType: 'class_feature', tag: 'metamagic', packId })
    const ids = Array.from({ length: 121 }, (_, i) => 6000 + i).join(',')
    expect(await readNames(`private-catalog/feature-options?ids=${ids}`)).toEqual(['Dernière option'])
  })

  it('ignores malformed ids', async () => {
    expect(await readJson('private-catalog/feature-options?ids=0x1,1.0,,abc')).toEqual([])
    expect((await fetchApi('private-catalog/species/0x1', MEMBER)).status).toBe(400)
  })
})

describe('backgrounds of a sheet', () => {
  it('only holds its own private one, even for an account with access', async () => {
    expect(await readNames('character_sheets/1/backgrounds')).toEqual(['Historique factice', 'Historique public'])
    expect(await readNames('character_sheets/2/backgrounds')).toEqual(['Historique public'])
    await revokeAccess()
    expect(await readNames('character_sheets/1/backgrounds')).toEqual(['Historique factice', 'Historique public'])
  })
})
