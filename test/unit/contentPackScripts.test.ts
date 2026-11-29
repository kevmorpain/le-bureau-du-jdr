import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspect } from 'node:util'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as h3 from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLoadCode, locateIssue, parseArguments, parseTarget, readPack, run } from '../../scripts/lib/contentPack.mjs'
import { resolvePrivatePath } from '../../scripts/lib/privateFiles.mjs'
import { createNameMatcher, readNames, run as checkNames } from '../../scripts/lib/privateNames.mjs'
import * as schema from '../../server/db/schema'
import type { ContentPackInput } from '../../shared/content-packs/pack'
import { createPack, dumpContent } from '../fixtures/contentPack'
import { replayMigrations } from '../fixtures/migrations'

// Made-up content only: the real one never enters the repository.

const SECRET = 'fake-secret-for-tests'
const CONFIDENTIAL = 'Texte confidentiel'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const database = vi.hoisted(() => ({ current: null as any }))
vi.mock('~~/server/utils/db', async () => ({
  schema: await import('../../server/db/schema'),
  db: new Proxy({}, { get: (_, prop) => database.current[prop] }),
}))

let client: Client
let directory: string
let server: Server
let origin: string
let output: string[]
let nitroErrors: unknown[]
let requests: string[]

const log = (line: string) => void output.push(line)
const runScript = (...options: string[]) => run([directory, origin, ...options], { SEED_SECRET: SECRET }, log)
const getOutput = () => output.join('\n')

async function writePack(pack: ContentPackInput = createPack()) {
  const { content, ...manifest } = pack
  const { spells, ...others } = content
  await writeFile(join(directory, 'pack.json'), JSON.stringify({ ...manifest, files: ['main.json', 'spells-a.json', 'spells-b.json'] }))
  await writeFile(join(directory, 'main.json'), JSON.stringify(others))
  await writeFile(join(directory, 'spells-a.json'), JSON.stringify({ spells: spells.slice(0, 1) }))
  await writeFile(join(directory, 'spells-b.json'), JSON.stringify({ spells: spells.slice(1) }))
}

beforeEach(async () => {
  directory = await realpath(await mkdtemp(join(tmpdir(), 'content-pack-')))
  output = []
  nitroErrors = []
  requests = []
  vi.stubEnv('SEED_SECRET', SECRET)

  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  database.current = drizzle(client, { schema, casing: 'snake_case' })
  const db = database.current
  await db.insert(schema.magicSchools).values({ id: 5, name: 'Evocation' })
  await db.insert(schema.classes).values([{ name: 'Classe publique', hitDice: '1d8' }, { name: 'Classe sans magie', hitDice: '1d10' }])
  await db.insert(schema.spells).values(['Sort public', 'Autre sort public'].map(name => (
    { name, level: 1, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: 5 })))

  // The handlers rely on Nitro's auto-imports.
  for (const name of ['defineEventHandler', 'createError', 'getHeader'] as const) vi.stubGlobal(name, h3[name])
  const app = h3.createApp({ onError: error => void nitroErrors.push(error) })
  const router = h3.createRouter()
  router.post('/api/admin/content-packs/preview', (await import('../../server/api/admin/content-packs/preview.post')).default)
  router.post('/api/admin/content-packs/load', (await import('../../server/api/admin/content-packs/load.post')).default)
  app.use(router)
  const listener = h3.toNodeListener(app)
  server = createServer((request, response) => {
    requests.push(request.url ?? '')
    listener(request, response)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise(resolve => server.close(resolve))
  await rm(directory, { recursive: true, force: true })
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('npm run content:pack', () => {
  it('affiche un aperçu sans rien écrire, puis charge avec son code', async () => {
    await writePack()
    const before = await dumpContent(client)
    expect(await runScript()).toBe(0)
    expect(getOutput()).toContain(`Base visée : LOCALE, ${origin}`)
    expect(getOutput()).toContain('+ homonym-spell')
    expect(await dumpContent(client)).toEqual(before)

    const options = /ajoute : (.*)$/m.exec(getOutput())![1]!.split(' ')
    expect(options).toEqual([expect.stringMatching(/^--load=[0-9a-f]{12}$/), '--create-pack'])
    expect(await runScript(options[0]!)).toBe(1)
    expect(await dumpContent(client)).toEqual(before)

    expect(await runScript(...options)).toBe(0)
    expect(getOutput()).toContain('Chargé.')
    output = []
    expect(await runScript()).toBe(0)
    expect(getOutput()).toContain('déjà à jour (révision 1)')
    for (const url of requests) expect(url).not.toContain(SECRET)
  })

  it('n\'écrit rien avec le code d\'autres fichiers', async () => {
    await writePack()
    await runScript()
    const [code, flag] = /ajoute : (.*)$/m.exec(getOutput())![1]!.split(' ')
    const before = await dumpContent(client)
    await writePack(createPack(content => void (content.classes[0]!.hitDice = '1d12')))
    requests = []
    expect(await runScript(code!, flag!)).toBe(1)
    expect(requests).toEqual(['/api/admin/content-packs/preview'])
    expect(await dumpContent(client)).toEqual(before)
  })

  it('situe chaque erreur dans son fichier', async () => {
    await writePack(createPack((content) => {
      content.spells[2]!.level = 12
      content.spells[3]!.school = 'Absente'
    }))
    expect(await runScript()).toBe(1)
    expect(getOutput()).toContain('spells-b.json : spells[1].level : Too big')

    await writePack(createPack(content => void (content.spells[3]!.school = CONFIDENTIAL)))
    output = []
    expect(await runScript()).toBe(1)
    expect(getOutput()).toContain('spells-b.json : spells[2].school')
    expect(getOutput()).not.toContain(CONFIDENTIAL)
    expect(locateIssue(['counts', 'spells'], {})).toBe('pack.json : counts.spells')
    expect(locateIssue([], {})).toBe('pack.json : (racine)')
  })

  it('refuse un secret faux ou absent, sans jamais l\'afficher', async () => {
    await writePack()
    const wrong = 'wrong-secret'
    await expect(run([directory, origin], { SEED_SECRET: wrong }, log)).rejects.toThrow(/Secret refusé/)
    await expect(run([directory, origin], {}, log)).rejects.toThrow(/SEED_SECRET est absent/)
    expect(getOutput()).not.toContain(wrong)
    expect(getOutput()).not.toContain(SECRET)
  })

  it('ne suit pas une redirection, qui recevrait le secret', async () => {
    await writePack()
    const received = vi.fn()
    const other = createServer((_, response) => {
      received()
      response.end('{}')
    })
    await new Promise<void>(resolve => other.listen(0, '127.0.0.1', resolve))
    const redirecting = createServer((_, response) => {
      response.writeHead(307, { location: `http://127.0.0.1:${(other.address() as AddressInfo).port}/` }).end()
    })
    await new Promise<void>(resolve => redirecting.listen(0, '127.0.0.1', resolve))
    const target = `http://127.0.0.1:${(redirecting.address() as AddressInfo).port}`
    await expect(run([directory, target], { SEED_SECRET: SECRET }, log)).rejects.toThrow(/Pas de réponse/)
    expect(received).not.toHaveBeenCalled()
    for (const opened of [other, redirecting]) await new Promise(resolve => opened.close(resolve))
  })

  it('distingue la base locale de la production', async () => {
    expect(parseTarget('http://localhost:3000')).toEqual({ origin: 'http://localhost:3000', isLocal: true })
    expect(parseTarget('http://test.localhost:8787/').isLocal).toBe(true)
    expect(parseTarget('https://example.com')).toEqual({ origin: 'https://example.com', isLocal: false })
    expect(parseTarget('https://localhost.example.com').isLocal).toBe(false)
    for (const url of ['http://example.com', 'ftp://localhost', 'https://user:pw@example.com', 'https://example.com/?a=1', 'https://example.com/path', 'x']) {
      expect(() => parseTarget(url), url).toThrow()
    }
    const digest = '0'.repeat(64)
    expect(getLoadCode(parseTarget('http://localhost:3000'), digest)).not.toBe(getLoadCode(parseTarget('https://example.com'), digest))

    await writePack()
    const request = vi.spyOn(globalThis, 'fetch')
    await expect(run([directory, 'https://example.com', '--load=0123456789ab'], { SEED_SECRET: SECRET }, log)).rejects.toThrow(/--production/)
    await expect(run([directory, origin, '--production'], { SEED_SECRET: SECRET }, log)).rejects.toThrow(/locale/)
    expect(request).not.toHaveBeenCalled()
  })

  it('refuse les options inconnues ou mal écrites', () => {
    for (const option of ['--load', '--load=xyz', '--laod=0123456789ab', '--force']) {
      expect(() => parseArguments([directory, origin, option]), option).toThrow(/Option inconnue/)
    }
    expect(() => parseArguments([directory])).toThrow(/Usage/)
  })
})

describe('fichiers d\'un paquet', () => {
  it('refuse une source dans le projet, par un chemin direct ou un lien symbolique', async () => {
    const project = join(directory, 'clone')
    await mkdir(join(project, 'nested', 'pack'), { recursive: true })
    await writeFile(join(project, 'package.json'), JSON.stringify({ name: 'le-bureau-du-jdr' }))
    await writeFile(join(project, 'nested', 'pack', 'pack.json'), '{}')

    expect(() => resolvePrivatePath(process.cwd())).toThrow(/Refusé/)
    expect(() => resolvePrivatePath(join(process.cwd(), 'test'))).toThrow(/Refusé/)
    expect(() => readPack(join(project, 'nested', 'pack'))).toThrow(/Refusé/)
    await symlink(join(project, 'nested', 'pack'), join(directory, 'link'))
    expect(() => readPack(join(directory, 'link'))).toThrow(/Refusé/)

    await writePack()
    await writeFile(join(project, 'main.json'), '{}')
    await rm(join(directory, 'main.json'))
    await symlink(join(project, 'main.json'), join(directory, 'main.json'))
    expect(() => readPack(directory)).toThrow(/Refusé/)
    expect(resolvePrivatePath(directory)).toBe(directory)
  })

  it.each<[string, () => Promise<void>, RegExp]>([
    ['un fichier absent', () => rm(join(directory, 'spells-b.json')), /Introuvable/],
    ['un fichier oublié dans la liste', () => writeFile(join(directory, 'forgotten.json'), '{}'), /forgotten\.json/],
    ['un chemin dans la liste', () => writeFile(join(directory, 'pack.json'), JSON.stringify({ files: ['../x.json'] })), /files\[0\]/],
    ['un fichier cité deux fois', () => writeFile(join(directory, 'pack.json'), JSON.stringify({ files: ['main.json', 'main.json'] })), /deux fois/],
    ['une section inconnue', () => writeFile(join(directory, 'main.json'), '{"spels":[]}'), /main\.json.*spels/],
    ['une section qui n\'est pas une liste', () => writeFile(join(directory, 'main.json'), '{"spells":{}}'), /main\.json/],
    ['une liste de fichiers absente', () => writeFile(join(directory, 'pack.json'), '{}'), /files/],
  ])('refuse %s', async (_, edit, message) => {
    await writePack()
    await edit()
    expect(() => readPack(directory)).toThrow(message)
  })

  it('situe un JSON illisible sans citer son contenu', async () => {
    await writePack()
    await writeFile(join(directory, 'main.json'), `{\n  "classes": [\n    ${CONFIDENTIAL}\n]}`)
    let message = ''
    try {
      readPack(directory)
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toMatch(/^main\.json : JSON illisible/)
    expect(message).not.toContain('confidentiel')
    expect(message).not.toContain('Texte')
  })
})

describe('routes /api/admin/content-packs', () => {
  const send = (route: string, body: unknown, headers: Record<string, string> = { 'x-seed-secret': SECRET }) =>
    fetch(`${origin}/api/admin/content-packs/${route}`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  // Not `JSON.stringify`, which turns an error into `{}`.
  const getText = (value: unknown) => inspect(value, { depth: null, showHidden: true, maxStringLength: null })

  it.each(['preview', 'load'])('%s : refuse sans le bon secret, avant de lire quoi que ce soit', async (route) => {
    const before = await dumpContent(client)
    for (const headers of [{}, { 'x-seed-secret': '' }, { 'x-seed-secret': 'wrong' }]) {
      expect((await send(route, { payload: createPack(), createPack: true }, headers)).status).toBe(401)
    }
    vi.stubEnv('SEED_SECRET', '')
    expect((await send(route, { payload: createPack() }, { 'x-seed-secret': '' })).status).toBe(401)
    expect(await dumpContent(client)).toEqual(before)
  })

  it('répond par un message neutre à un corps illisible, inattendu ou trop gros', async () => {
    for (const [body, status] of [
      [`{"payload": ${CONFIDENTIAL}`, 400],
      [{ payload: {}, [CONFIDENTIAL]: true }, 400],
      ['', 400],
      [{ payload: 'x'.repeat(5_000_001) }, 413],
    ] as const) {
      const response = await send('preview', body)
      expect(response.status).toBe(status)
      expect(await response.text()).not.toContain(CONFIDENTIAL)
    }
    expect(getText(nitroErrors)).not.toContain(CONFIDENTIAL)
  })

  it('ne met jamais en cache une réponse', async () => {
    expect((await send('preview', { payload: createPack() })).headers.get('cache-control')).toBe('no-store')
  })

  it('cache les erreurs de la base, qui citent le contenu', async () => {
    const pack = createPack(content => void (content.spells[0]!.description = CONFIDENTIAL))
    const { preview } = await (await send('preview', { payload: pack })).json()
    const printed = ['log', 'info', 'warn', 'error', 'debug'].map(method => vi.spyOn(console, method as 'log').mockImplementation(() => {}))
    const real = database.current
    const options = { payload: pack, digest: preview.digest, createPack: true }

    database.current = new Proxy(real, {
      get: (target, prop) => prop === 'batch'
        ? () => Promise.reject(new Error(`Failed query: INSERT … params: ${CONFIDENTIAL}`))
        : Reflect.get(target, prop),
    })
    const failedWrite = await send('load', options)
    expect([failedWrite.status, await failedWrite.json()]).toEqual([500, { status: 'failed' }])

    database.current = new Proxy(real, {
      get: () => () => {
        throw new Error(`Failed query: SELECT … params: ${CONFIDENTIAL}`)
      },
    })
    for (const route of ['preview', 'load']) {
      const failedRead = await send(route, options)
      expect([failedRead.status, await failedRead.json()]).toEqual([500, { status: 'failed' }])
    }
    expect(nitroErrors).toEqual([])
    expect(getText(printed.map(spy => spy.mock.calls))).not.toContain(CONFIDENTIAL)
  })
})

describe('npm run check:private-names', () => {
  it('trouve un nom malgré les accents, la casse et les séparateurs, sans bloquer un mot proche', () => {
    const countMatches = createNameMatcher(['Épine Grise', 'Zorvax'])
    for (const text of ['une épine grise', 'EPINE-GRISE', 'epine_grise.json', 'const epineGrise = 1', '\\u00e9pine grise', '« Zorvax »', 'l\'zorvax']) {
      expect(countMatches(text), text).toBe(1)
    }
    expect(countMatches('épine grise et Zorvax')).toBe(2)
    for (const text of ['épines grises', 'zorvaxe', 'épine', '']) expect(countMatches(text), text).toBe(0)
  })

  it('contrôle les fichiers, l\'index, les commits, la branche, le build et les textes, sans afficher les noms', async () => {
    const names = join(directory, 'names.txt')
    const repository = join(directory, 'repository')
    await writeFile(names, '# Commentaire\nÉpine Grise\n\n')
    await mkdir(repository)
    const git = (...command: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...command], { cwd: repository, stdio: 'pipe' })
    git('init', '-b', 'main')
    await writeFile(join(repository, 'a.txt'), 'public')
    git('add', '.')
    git('commit', '-m', 'Premier')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    const check = (...texts: string[]) => {
      output = []
      return checkNames([names, ...texts], { cwd: repository, log })
    }
    expect(check()).toBe(0)
    expect(getOutput()).toContain('pas de build')

    const expectFound = (area: string, ...texts: string[]) => {
      expect(check(...texts), area).toBe(1)
      expect(getOutput(), area).toContain(`${area} : 1 élément(s)`)
      expect(getOutput().toLowerCase()).not.toMatch(/[ée]pine/)
    }
    await writeFile(join(repository, 'new.txt'), 'epine grise')
    expectFound('fichiers suivis ou nouveaux')
    git('add', '.')
    await writeFile(join(repository, 'new.txt'), 'public')
    expectFound('modifications indexées')
    // Removed since, but the commit would still be pushed.
    git('commit', '-m', 'Deuxième')
    git('commit', '-am', 'Troisième')
    expectFound('commits depuis origin/main')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    expect(check()).toBe(0)

    git('checkout', '-b', 'epine-grise')
    expectFound('nom de la branche')
    git('checkout', 'main')
    git('branch', '-D', 'epine-grise')

    await writeFile(join(directory, 'pr.md'), 'La classe Épine grise')
    expectFound('textes à publier', join(directory, 'pr.md'))

    await mkdir(join(repository, '.output', 'public'), { recursive: true })
    await writeFile(join(repository, '.gitignore'), '.output\n')
    await writeFile(join(repository, '.output', 'public', 'a.js'), 'x="Epine Grise"')
    expectFound('build (.output)')
  })

  it('échoue au lieu de valider quand il ne peut pas contrôler', async () => {
    const names = join(directory, 'names.txt')
    await writeFile(names, 'Zorvax')
    expect(() => checkNames([names], { cwd: directory, log })).toThrow(/contrôle n'est pas fait/)
    await writeFile(names, '# vide\n')
    expect(() => readNames(names)).toThrow(/vide/)
    expect(() => readNames(join(process.cwd(), 'package.json'))).toThrow(/Refusé/)
    expect(() => checkNames([], { cwd: directory, log })).toThrow(/Usage/)
  })
})
