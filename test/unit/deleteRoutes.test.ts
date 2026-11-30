import { readdir, readFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createClient, type Client } from '@libsql/client'
import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import * as h3 from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '../../server/db/schema'
import { SHEET_VERSION_HEADER } from '../../shared/utils/sheetVersion'
import { replayMigrations } from '../fixtures/migrations'

const SERVER = join(process.cwd(), 'server')
const SHEET_API = join(SERVER, 'api', 'character_sheets', '[id]')

const OWNER = 1
const STRANGER = 2
const SHEET = 12
const OTHER_SHEET = 13
const SPELL = 901
const KEPT_SPELL = 902
const TOOL = 'Outils d\'artisan / forge & co + 100 % été'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const database = vi.hoisted(() => ({ current: null as any }))
vi.mock('~~/server/utils/db', async () => ({
  schema: await import('../../server/db/schema'),
  db: new Proxy({}, { get: (_, prop) => database.current[prop] }),
}))

describe('contrat : rien ne lit le corps d\'un DELETE', () => {
  // Vitest cannot see the hang: it only happens once Nitro's Cloudflare entry has dropped the body.
  const BODY_READER = /\b(?:read\w*(?:Body|FormData)|getRequestWebStream|toWebRequest)\b/

  const readSources = async (dir: string) => {
    const files = (await readdir(join(SERVER, dir), { recursive: true })).filter(file => file.endsWith('.ts'))
    return Promise.all(files.map(async file => ({
      file: `${dir}/${file.split(sep).join('/')}`,
      source: await readFile(join(SERVER, dir, file), 'utf8'),
    })))
  }

  it('reconnaît chaque lecture de corps de h3', () => {
    const readers = Object.keys(h3).filter(name => /body|formdata|webstream|webrequest/i.test(name))
    expect(readers).toContain('readValidatedBody')
    expect(readers.filter(name => !BODY_READER.test(name))).toEqual([])
  })

  it('ni une route, ni un middleware, ni par un utilitaire', async () => {
    const routes = [...await readSources('api'), ...await readSources('routes')]
    const bodyUtils = (await readSources('utils'))
      .filter(({ source }) => BODY_READER.test(source))
      .flatMap(({ source }) => [...source.matchAll(/export (?:async )?(?:function|const) (\w+)/g)].map(match => match[1]!))
    expect(bodyUtils).not.toEqual([])
    const bodyUtil = new RegExp(`\\b(?:${bodyUtils.join('|')})\\b`)

    const deleteRoutes = routes.filter(({ file }) => file.endsWith('.delete.ts'))
    expect(deleteRoutes).not.toEqual([])
    const offenders = [...deleteRoutes, ...await readSources('middleware')]
      .filter(({ source }) => BODY_READER.test(source) || bodyUtil.test(source))
      .map(({ file }) => file)
    expect(offenders).toEqual([])
  })

  it('aucune route ne répond à toutes les méthodes, DELETE compris', async () => {
    const routes = [...await readSources('api'), ...await readSources('routes')]
    expect(routes.map(({ file }) => file).filter(file => !/\.(?:get|post|put|patch|delete)\.ts$/.test(file))).toEqual([])
  })
})

describe('suppressions d\'une fiche', () => {
  let client: Client
  let remove: (path: string, userId?: number) => Promise<Response>

  const importHandler = async (file: string): Promise<h3.EventHandler> => (await import(/* @vite-ignore */ pathToFileURL(file).href)).default

  beforeEach(async () => {
    for (const name of ['defineEventHandler', 'createError', 'getRouterParam', 'getValidatedQuery'] as const) vi.stubGlobal(name, h3[name])
    vi.stubGlobal('and', and)
    vi.stubGlobal('eq', eq)
    vi.stubGlobal('touchCharacterSheet', (await import('../../server/utils/touchCharacter')).touchCharacterSheet)
    vi.stubGlobal('requireUserSession', (event: h3.H3Event) => {
      const id = Number(h3.getHeader(event, 'x-test-user'))
      if (!id) throw h3.createError({ statusCode: 401 })
      return { user: { id } }
    })

    client = createClient({ url: ':memory:' })
    await replayMigrations(client)
    // The catalogue rows the sheet points to play no part here.
    await client.execute('PRAGMA foreign_keys = OFF')
    const db = database.current = drizzle(client, { schema, casing: 'snake_case' })
    await db.insert(schema.users).values([OWNER, STRANGER].map(id => ({ id, provider: 'discord' as const, providerUserId: String(id), name: 'Test' })))
    await db.insert(schema.characterSheets).values([SHEET, OTHER_SHEET].map(id => ({ id, name: 'Cobaye', speciesId: 1, ownerId: OWNER, updatedAt: 'before' })))
    await db.insert(schema.characterSpells).values([
      { characterSheetId: SHEET, spellId: SPELL },
      { characterSheetId: SHEET, spellId: KEPT_SPELL },
      { characterSheetId: OTHER_SHEET, spellId: SPELL },
    ])
    await db.insert(schema.characterProficiencyOverrides).values([
      { characterSheetId: SHEET, proficiencyType: 'tool', value: TOOL, action: 'grant' },
      { characterSheetId: SHEET, proficiencyType: 'language', value: TOOL, action: 'grant' },
      { characterSheetId: OTHER_SHEET, proficiencyType: 'tool', value: TOOL, action: 'grant' },
    ])

    const app = h3.createApp()
    const router = h3.createRouter()
    app.use(await importHandler(join(SERVER, 'middleware', 'character-sheets-authz.ts')))
    for (const name of ['spells', 'proficiency-overrides']) {
      router.delete(`/api/character_sheets/:id/${name}`, await importHandler(join(SHEET_API, `${name}.delete.ts`)))
    }
    app.use(router)
    const handler = h3.toWebHandler(app)
    remove = (path, userId = OWNER) => handler(new Request(`http://localhost/api/character_sheets/${path}`, {
      method: 'DELETE',
      headers: userId ? { 'x-test-user': String(userId) } : {},
    }))
  })

  afterEach(() => {
    client.close()
    vi.unstubAllGlobals()
  })

  const loadSpells = async () => (await database.current.select().from(schema.characterSpells))
    .map((row: { characterSheetId: number, spellId: number }) => [row.characterSheetId, row.spellId])
  const loadOverrides = async () => (await database.current.select().from(schema.characterProficiencyOverrides))
    .map((row: { characterSheetId: number, proficiencyType: string }) => [row.characterSheetId, row.proficiencyType])
  const loadVersion = async () => (await database.current.select().from(schema.characterSheets).where(eq(schema.characterSheets.id, SHEET)))[0].updatedAt

  const overrideQuery = `proficiency-overrides?${new URLSearchParams({ proficiencyType: 'tool', value: TOOL })}`

  it('retire le sort nommé dans la requête, sur cette fiche seulement, et annonce la version', async () => {
    const response = await remove(`${SHEET}/spells?spellId=${SPELL}`)

    expect(response.status).toBe(200)
    expect(await loadSpells()).toEqual([[SHEET, KEPT_SPELL], [OTHER_SHEET, SPELL]])
    expect(response.headers.get(SHEET_VERSION_HEADER)).toBe(await loadVersion())
    expect(await loadVersion()).not.toBe('before')
  })

  it('retire la maîtrise nommée dans la requête, caractères spéciaux compris, et annonce la version', async () => {
    const response = await remove(`${SHEET}/${overrideQuery}`)

    expect(response.status).toBe(200)
    expect(await loadOverrides()).toEqual(expect.arrayContaining([[SHEET, 'language'], [OTHER_SHEET, 'tool']]))
    expect(await loadOverrides()).toHaveLength(2)
    expect(response.headers.get(SHEET_VERSION_HEADER)).toBe(await loadVersion())
    expect(await loadVersion()).not.toBe('before')
  })

  it('refuse une requête incomplète ou mal formée sans rien écrire', async () => {
    for (const query of ['', '?spellId=', '?spellId=0', '?spellId=0x385', '?spellId=901.0', '?spellId=901&spellId=902', '?spellId=99999999999999999999']) {
      expect((await remove(`${SHEET}/spells${query}`)).status, query).toBe(400)
    }
    for (const query of ['', '?proficiencyType=tool', '?proficiencyType=tool&value=', '?proficiencyType=unknown&value=x']) {
      expect((await remove(`${SHEET}/proficiency-overrides${query}`)).status, query).toBe(422)
    }
    expect(await loadSpells()).toHaveLength(3)
    expect(await loadOverrides()).toHaveLength(3)
    expect(await loadVersion()).toBe('before')
  })

  it('refuse le visiteur (401) et le compte qui ne possède pas la fiche (403)', async () => {
    for (const path of [`spells?spellId=${SPELL}`, overrideQuery]) {
      expect((await remove(`${SHEET}/${path}`, 0)).status).toBe(401)
      expect((await remove(`${SHEET}/${path}`, STRANGER)).status).toBe(403)
    }
    expect(await loadSpells()).toHaveLength(3)
    expect(await loadOverrides()).toHaveLength(3)
  })
})
