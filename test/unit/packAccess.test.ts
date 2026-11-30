import { readdir, readFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { eq } from 'drizzle-orm'
import * as h3 from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '../../server/db/schema'
import { loadUserPackIds } from '../../server/utils/contentPacks'
import { isAccessApiPath } from '../../server/utils/packAccess'
import { MAX_USER_SEARCH_RESULTS } from '../../shared/utils/packAccess'
import { replayMigrations } from '../fixtures/migrations'

// Made-up content only: the real one never enters the repository.

const ADMIN = 1
const MEMBER = 2
const DISCORD_HOMONYM = 3
const GOOGLE_HOMONYM = 4
const PACK = 1
const EMPTY_PACK = 2

const SERVER = join(process.cwd(), 'server')
const ACCESS_API = join(SERVER, 'api', 'access')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const database = vi.hoisted(() => ({ current: null as any }))
vi.mock('~~/server/utils/db', async () => ({
  schema: await import('../../server/db/schema'),
  db: new Proxy({}, { get: (_, prop) => database.current[prop] }),
}))

let client: Client
let fetchApi: (path: string, options?: { userId?: number, method?: string, body?: unknown, headers?: Record<string, string> }) => Promise<Response>

interface Route { path: string, method: string, file: string }

const listRoutes = async (): Promise<Route[]> =>
  (await readdir(ACCESS_API, { recursive: true }))
    .filter(file => file.endsWith('.ts'))
    .map((file) => {
      const [, name, method] = /^(.*)\.(get|post|put|patch|delete)\.ts$/.exec(file.split(sep).join('/'))!
      const path = `/api/access/${name}`.replace(/\/index$/, '').replace(/\[(\w+)\]/g, ':$1')
      return { path, method: method!.toUpperCase(), file: join(ACCESS_API, file) }
    })

const importHandler = async (file: string): Promise<h3.EventHandler> => (await import(/* @vite-ignore */ pathToFileURL(file).href)).default

beforeEach(async () => {
  // Nitro auto-imports. The sealed cookie is replaced by a header; the role still comes from the database.
  for (const name of ['defineEventHandler', 'createError', 'setResponseHeader', 'getRouterParam', 'readValidatedBody', 'readBody', 'getHeader', 'getQuery'] as const) {
    vi.stubGlobal(name, h3[name])
  }
  vi.stubGlobal('requireUserSession', (event: h3.H3Event) => {
    const id = Number(h3.getHeader(event, 'x-test-user'))
    if (!id) throw h3.createError({ statusCode: 401 })
    return { user: { id, name: 'Session', avatar: null, isAdmin: true } }
  })

  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  database.current = drizzle(client, { schema, casing: 'snake_case' })

  await database.current.insert(schema.users).values([
    { id: ADMIN, provider: 'discord', providerUserId: 'admin', name: 'Admin', email: 'admin@example.test', isAdmin: true },
    { id: MEMBER, provider: 'google', providerUserId: 'member', name: 'Membre', preferences: { theme: 'plum' } },
    { id: DISCORD_HOMONYM, provider: 'discord', providerUserId: 'same-1', name: 'Élodie', email: 'same@example.test' },
    { id: GOOGLE_HOMONYM, provider: 'google', providerUserId: 'same-2', name: 'Élodie', email: 'same@example.test' },
  ])
  await database.current.insert(schema.contentPacks).values([
    { id: PACK, key: 'fake', name: 'Paquet factice' },
    { id: EMPTY_PACK, key: 'empty', name: 'Autre paquet factice' },
  ])
  await database.current.insert(schema.contentPackUsers).values({ packId: PACK, userId: MEMBER })

  const app = h3.createApp()
  const router = h3.createRouter()
  app.use(await importHandler(join(SERVER, 'middleware', 'access-authz.ts')))
  for (const { path, method, file } of await listRoutes()) router.add(path, await importHandler(file), method.toLowerCase() as 'get')
  router.get('/api/account/permissions', await importHandler(join(SERVER, 'api', 'account', 'permissions.get.ts')))
  router.get('/api/admin/ker-nethalas/content', await importHandler(join(SERVER, 'api', 'admin', 'ker-nethalas', 'content', 'index.get.ts')))
  app.use(router)

  const handler = h3.toWebHandler(app)
  fetchApi = (path, { userId, method = 'GET', body, headers } = {}) => handler(new Request(`http://localhost${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(userId && { 'x-test-user': String(userId) }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
})

afterEach(() => {
  client.close()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const search = (query: unknown, userId = ADMIN) => fetchApi('/api/access/users/search', { userId, method: 'POST', body: { query } })
const grant = (packId: number | string, userId: unknown) => fetchApi(`/api/access/packs/${packId}/users`, { userId: ADMIN, method: 'POST', body: { userId } })
const revoke = (packId: number | string, userId: number | string) => fetchApi(`/api/access/packs/${packId}/users/${userId}`, { userId: ADMIN, method: 'DELETE' })
const loadAccesses = () => database.current.select({ packId: schema.contentPackUsers.packId, userId: schema.contentPackUsers.userId }).from(schema.contentPackUsers)
const removeAdminRole = () => client.execute(`UPDATE users SET is_admin = 0 WHERE id = ${ADMIN}`)

describe('garde de /api/access', () => {
  it('couvre tout le préfixe, sans déborder sur ses voisins', () => {
    for (const path of ['/api/access', '/api/access/', '/api/access?x=1', '/api/access/packs/1/users?x=1']) expect(isAccessApiPath(path)).toBe(true)
    for (const path of ['/api/accessx', '/api/admin/seed', '/api/admin/ker-nethalas/content', '/api/account/permissions', '/admin']) expect(isAccessApiPath(path)).toBe(false)
  })

  it('refuse chaque route au visiteur (401) et au compte non admin, même membre d\'un paquet (403)', async () => {
    const routes = await listRoutes()
    expect(routes.map(r => `${r.method} ${r.path}`).sort()).toEqual([
      'DELETE /api/access/packs/:packId/users/:userId',
      'GET /api/access/packs',
      'POST /api/access/packs/:packId/users',
      'POST /api/access/users/search',
    ])
    for (const { path, method } of routes) {
      const url = path.replace(':packId', String(PACK)).replace(':userId', String(MEMBER))
      const body = method === 'POST' ? { userId: DISCORD_HOMONYM, query: 'admin' } : undefined
      expect((await fetchApi(url, { method, body })).status).toBe(401)
      expect((await fetchApi(url, { method, body, userId: MEMBER })).status).toBe(403)
    }
    expect(await loadAccesses()).toEqual([{ packId: PACK, userId: MEMBER }])
  })

  it('refuse aussi une route qui n\'existe pas encore', async () => {
    expect((await fetchApi('/api/access/later')).status).toBe(401)
    expect((await fetchApi('/api/access/later', { userId: MEMBER })).status).toBe(403)
    expect((await fetchApi('/api/access/later', { userId: ADMIN })).status).toBe(404)
  })

  it('refuse l\'admin dès que son rôle est retiré, sans nouvelle session', async () => {
    expect((await fetchApi('/api/access/packs', { userId: ADMIN })).status).toBe(200)
    await removeAdminRole()
    expect((await fetchApi('/api/access/packs', { userId: ADMIN })).status).toBe(403)
    expect((await grant(PACK, DISCORD_HOMONYM)).status).toBe(403)
    expect((await revoke(PACK, MEMBER)).status).toBe(403)
    expect(await loadAccesses()).toEqual([{ packId: PACK, userId: MEMBER }])
  })

  it('refuse une session dont le compte n\'existe plus', async () => {
    expect((await fetchApi('/api/access/packs', { userId: 999 })).status).toBe(403)
  })

  it('interdit de mettre les réponses en cache', async () => {
    expect((await fetchApi('/api/access/packs', { userId: ADMIN })).headers.get('cache-control')).toBe('no-store')
    expect((await search('admin')).headers.get('cache-control')).toBe('no-store')
  })
})

describe('gestion des accès', () => {
  it('liste les paquets et de quoi distinguer leurs comptes, rien de plus', async () => {
    expect(await (await fetchApi('/api/access/packs', { userId: ADMIN })).json()).toEqual([
      { id: EMPTY_PACK, key: 'empty', name: 'Autre paquet factice', users: [] },
      { id: PACK, key: 'fake', name: 'Paquet factice', users: [{ id: MEMBER, name: 'Membre', avatar: null, provider: 'google', email: null }] },
    ])
  })

  it('ajoute et retire un accès ; refaire l\'action ne change rien', async () => {
    for (let i = 0; i < 2; i++) {
      expect((await grant(PACK, GOOGLE_HOMONYM)).status).toBe(200)
      expect(await loadUserPackIds(database.current, GOOGLE_HOMONYM)).toEqual([PACK])
    }
    expect(await loadUserPackIds(database.current, DISCORD_HOMONYM)).toEqual([])
    for (let i = 0; i < 2; i++) {
      expect((await revoke(PACK, GOOGLE_HOMONYM)).status).toBe(200)
      expect(await loadAccesses()).toEqual([{ packId: PACK, userId: MEMBER }])
    }
  })

  it('ne retire l\'accès qu\'au paquet visé', async () => {
    await grant(EMPTY_PACK, MEMBER)
    await revoke(PACK, MEMBER)
    expect(await loadAccesses()).toEqual([{ packId: EMPTY_PACK, userId: MEMBER }])
  })

  it('être admin ne donne pas accès au contenu : il faut s\'ajouter', async () => {
    expect(await loadUserPackIds(database.current, ADMIN)).toEqual([])
    expect((await grant(PACK, ADMIN)).status).toBe(200)
    expect(await loadUserPackIds(database.current, ADMIN)).toEqual([PACK])
  })

  it('refuse un paquet ou un compte inconnu', async () => {
    expect((await grant(999, MEMBER)).status).toBe(404)
    expect((await grant(PACK, 999)).status).toBe(404)
    expect(await loadAccesses()).toHaveLength(1)
  })

  it('refuse un identifiant de route qui n\'est pas fait que de chiffres', async () => {
    for (const id of ['0x1', '1.0', '+1', '1e0', '-1', '1abc', '%201', '9'.repeat(20)]) {
      expect((await grant(id, DISCORD_HOMONYM)).status, id).toBe(400)
      expect((await revoke(id, MEMBER)).status, id).toBe(400)
      expect((await revoke(PACK, id)).status, id).toBe(400)
    }
    expect(await loadAccesses()).toEqual([{ packId: PACK, userId: MEMBER }])
  })

  it('n\'accepte qu\'un compte par id : ni email, ni texte, ni autre champ', async () => {
    for (const userId of ['3', '0x3', 'same@example.test', 3.5, -3, 0, null, [3]]) expect((await grant(PACK, userId)).status).toBe(422)
    const withRole = await fetchApi(`/api/access/packs/${PACK}/users`, { userId: ADMIN, method: 'POST', body: { userId: 3, isAdmin: true } })
    expect(withRole.status).toBe(422)
    expect(await loadAccesses()).toHaveLength(1)
  })
})

describe('recherche d\'un compte', () => {
  const searchIds = async (query: string) => (await (await search(query)).json()).users.map((u: { id: number }) => u.id)

  it('cherche dans le nom et l\'email, sans casse ni accents, et distingue les fournisseurs', async () => {
    expect(await searchIds('ELO')).toEqual([DISCORD_HOMONYM, GOOGLE_HOMONYM])
    expect(await searchIds('SAME@')).toEqual([DISCORD_HOMONYM, GOOGLE_HOMONYM])
    expect(await searchIds('%%')).toEqual([])
    const { users } = await (await search('elodie')).json()
    expect(users.map((u: { provider: string }) => u.provider)).toEqual(['discord', 'google'])
    expect(Object.keys(users[0]).sort()).toEqual(['avatar', 'email', 'id', 'name', 'provider'])
  })

  it('refuse une recherche trop courte, qui listerait tous les comptes', async () => {
    for (const query of ['', 'a', '  a  ', '́́', 'a'.repeat(101), 12, null]) expect((await search(query)).status).toBe(422)
  })

  it('limite le nombre de résultats et le dit', async () => {
    const add = (n: number, from: number) => database.current.insert(schema.users).values(
      Array.from({ length: n }, (_, i) => ({ provider: 'google', providerUserId: `many-${from + i}`, name: `Nombreux ${from + i}` })),
    )
    await add(MAX_USER_SEARCH_RESULTS, 0)
    expect(await (await search('nombreux')).json()).toMatchObject({ users: { length: MAX_USER_SEARCH_RESULTS }, hasMore: false })
    await add(1, MAX_USER_SEARCH_RESULTS)
    expect(await (await search('nombreux')).json()).toMatchObject({ users: { length: MAX_USER_SEARCH_RESULTS }, hasMore: true })
  })
})

describe('rôle admin', () => {
  it('/api/account/permissions relit le rôle en base', async () => {
    const readPermissions = async (userId: number) => (await fetchApi('/api/account/permissions', { userId })).json()
    expect((await fetchApi('/api/account/permissions')).status).toBe(401)
    expect(await readPermissions(MEMBER)).toEqual({ canManageAccess: false, hasPrivateContent: true })
    expect(await readPermissions(ADMIN)).toEqual({ canManageAccess: true, hasPrivateContent: false })
    await removeAdminRole()
    expect(await readPermissions(ADMIN)).toEqual({ canManageAccess: false, hasPrivateContent: false })
  })

  it('seule la lecture du rôle nomme is_admin côté serveur : rien ne l\'écrit', async () => {
    const files = (await readdir(SERVER, { recursive: true })).filter(f => f.endsWith('.ts'))
    const mentions: string[] = []
    for (const file of files) {
      if (/\bisAdmin\b|\bis_admin\b/.test(await readFile(join(SERVER, file), 'utf8'))) mentions.push(file.split(sep).join('/'))
    }
    expect(mentions.sort()).toEqual(['db/schema/users.ts', 'utils/packAccess.ts'])

    const source = await readFile(join(SERVER, 'utils', 'packAccess.ts'), 'utf8')
    expect(source).not.toMatch(/\.(?:insert|update)\(schema\.users\)/)
    const [member] = await database.current.select().from(schema.users).where(eq(schema.users.id, MEMBER))
    expect(member.isAdmin).toBe(false)
  })
})

describe('routes à SEED_SECRET', () => {
  it('passent avec le secret et sans session ; une session admin ne le remplace pas', async () => {
    vi.stubEnv('SEED_SECRET', 'test-secret')
    const path = '/api/admin/ker-nethalas/content'
    expect((await fetchApi(path, { headers: { 'x-seed-secret': 'test-secret' } })).status).toBe(200)
    expect((await fetchApi(path)).status).toBe(401)
    expect((await fetchApi(path, { userId: ADMIN })).status).toBe(401)
  })
})
