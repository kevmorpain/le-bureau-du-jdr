import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ScriptError, resolvePrivatePath } from './privateFiles.mjs'

const MANIFEST = 'pack.json'
const FILE_NAME = /^[a-z0-9][a-z0-9._-]*\.json$/
const SECTIONS = ['classes', 'subclasses', 'species', 'lineages', 'backgrounds', 'rollTables', 'features', 'spells', 'items']

const USAGE = `Usage : SEED_SECRET=… npm run content:pack -- <dossier> <url de base> [options]
  Sans option, contrôle le paquet et affiche ce qui changerait, sans rien écrire.
  --load=<code>      écrit ce que l'aperçu a montré, avec le code qu'il a donné
  --production       confirme l'écriture dans une base qui n'est pas locale
  --create-pack      crée le paquet s'il n'existe pas
  --allow-removals   autorise le retrait des éléments absents des fichiers`

export function parseArguments(args) {
  const options = { code: null, production: false, createPack: false, allowRemovals: false }
  const positional = []
  for (const arg of args) {
    if (arg === '--production') options.production = true
    else if (arg === '--create-pack') options.createPack = true
    else if (arg === '--allow-removals') options.allowRemovals = true
    else if (/^--load=[0-9a-f]{12}$/.test(arg)) options.code = arg.slice('--load='.length)
    else if (arg.startsWith('--')) throw new ScriptError(`Option inconnue ou incomplète : ${arg.split('=')[0]}\n\n${USAGE}`)
    else positional.push(arg)
  }
  if (positional.length !== 2) throw new ScriptError(USAGE)
  return { directory: positional[0], target: parseTarget(positional[1]), ...options }
}

export function parseTarget(baseUrl) {
  let url
  try {
    url = new URL(baseUrl)
  } catch {
    throw new ScriptError('L\'URL de base est invalide.')
  }
  const { hostname, protocol } = url
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new ScriptError('L\'URL de base ne doit contenir que le protocole, l\'hôte et le port.')
  }
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(hostname) || hostname.endsWith('.localhost')
  // The secret and the content would travel in clear text.
  if (protocol !== 'https:' && !(isLocal && protocol === 'http:')) throw new ScriptError('Une base qui n\'est pas locale demande https.')
  return { origin: url.origin, isLocal }
}

// Node's own message quotes the file.
function parseJson(path, name) {
  const text = readFileSync(path, 'utf8')
  try {
    return JSON.parse(text)
  } catch (error) {
    const position = /position (\d+)/.exec(error.message)?.[1]
    const line = position === undefined ? null : text.slice(0, Number(position)).split('\n').length
    throw new ScriptError(`${name} : JSON illisible${line ? `, vers la ligne ${line}` : ''}`)
  }
}

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Reads a pack. `origins` says which file each element comes from. */
export function readPack(directory) {
  const root = resolvePrivatePath(directory)
  const read = name => parseJson(resolvePrivatePath(join(root, name)), name)

  const manifest = read(MANIFEST)
  if (!isObject(manifest) || !Array.isArray(manifest.files)) throw new ScriptError(`${MANIFEST} : « files » doit être une liste de fichiers`)
  const { files, ...rest } = manifest
  files.forEach((file, i) => {
    if (typeof file !== 'string' || !FILE_NAME.test(file) || file === MANIFEST) throw new ScriptError(`${MANIFEST} : files[${i}] n'est pas un nom de fichier accepté`)
    if (files.indexOf(file) !== i) throw new ScriptError(`${MANIFEST} : ${file} est cité deux fois`)
  })
  const unlisted = readdirSync(root).filter(name => name.endsWith('.json') && name !== MANIFEST && !files.includes(name))
  if (unlisted.length) throw new ScriptError(`Absents de « files » dans ${MANIFEST} : ${unlisted.join(', ')}`)

  const content = Object.fromEntries(SECTIONS.map(section => [section, []]))
  const origins = Object.fromEntries(SECTIONS.map(section => [section, []]))
  for (const file of files) {
    const data = read(file)
    if (!isObject(data)) throw new ScriptError(`${file} : un objet est attendu`)
    for (const [section, elements] of Object.entries(data)) {
      if (!SECTIONS.includes(section)) throw new ScriptError(`${file} : « ${section} » n'est pas une section (${SECTIONS.join(', ')})`)
      if (!Array.isArray(elements)) throw new ScriptError(`${file} : « ${section} » doit être une liste`)
      elements.forEach((element, index) => {
        content[section].push(element)
        origins[section].push({ file, index })
      })
    }
  }
  return { payload: { ...rest, content }, origins }
}

const formatPath = path => path.map((part, i) => typeof part === 'number' ? `[${part}]` : i ? `.${part}` : part).join('')

export function locateIssue(path, origins) {
  const [root, section, index, ...field] = path
  const origin = root === 'content' && typeof index === 'number' ? origins[section]?.[index] : undefined
  return origin ? `${origin.file} : ${formatPath([section, origin.index, ...field])}` : `${MANIFEST} : ${formatPath(path) || '(racine)'}`
}

/** The target is part of the code: a local preview cannot be loaded elsewhere. */
export const getLoadCode = (target, digest) =>
  createHash('sha256').update(`${target.origin}\n${digest}`).digest('hex').slice(0, 12)

const list = (sign, values) => values.map(value => `    ${sign} ${value}`)

export function formatPreview({ changes, inUse }) {
  const lines = []
  if (changes.isNewPack) lines.push('  Nouveau paquet : aucun compte n\'y aura accès.')
  if (changes.isPackRenamed) lines.push('  Le nom du paquet change.')
  const groups = [
    ...SECTIONS.map((section) => {
      const { added, changed, removed } = changes.sections[section]
      return [section, { added, changed: changed.map(({ key, fields }) => `${key} (${fields.join(', ')})`), removed }]
    }),
    ['choices', changes.choices],
    ['effects', { changed: [], ...changes.effects }],
    ['liens de sorts', { changed: [], ...changes.spellLinks }],
  ]
  for (const [name, { added, changed, removed }] of groups) {
    if (!added.length && !changed.length && !removed.length) continue
    lines.push(`  ${name} : ${added.length} ajout(s), ${changed.length} modification(s), ${removed.length} retrait(s)`)
    lines.push(...list('+', added), ...list('~', changed), ...list('-', removed))
  }
  if (inUse.length) {
    lines.push('', 'Encore utilisés par des fiches, donc chargement impossible :')
    lines.push(...inUse.map(({ kind, key, sheets }) => `    ${kind} ${key} : ${sheets} fiche(s)`))
  }
  return lines
}

const REFUSALS = {
  conflict: 'La base ou les fichiers ont changé depuis l\'aperçu. Rien n\'a été écrit par cette commande : refais un aperçu.',
  missingPack: 'Le paquet n\'existe pas. Rien n\'a été écrit : vérifie sa clé, puis ajoute --create-pack pour le créer.',
  removalsNotAllowed: 'Des éléments seraient retirés. Rien n\'a été écrit : vérifie l\'aperçu, puis ajoute --allow-removals.',
  inUse: 'Des fiches utilisent encore des éléments retirés. Rien n\'a été écrit.',
  failed: 'Échec du serveur. Refais un aperçu : il dira si quelque chose a été écrit.',
}

async function post(target, route, secret, body) {
  let response
  try {
    response = await fetch(`${target.origin}/api/admin/content-packs/${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-seed-secret': secret },
      body: JSON.stringify(body),
      // A redirect would send the secret and the content to another address.
      redirect: 'error',
    })
  } catch {
    throw new ScriptError('Pas de réponse du serveur. Refais un aperçu avant toute nouvelle écriture : il dira si quelque chose a changé.')
  }
  if (response.status === 401) throw new ScriptError('Secret refusé : vérifie SEED_SECRET.')
  if (response.status === 404) throw new ScriptError('Route absente : cette instance n\'a pas encore le chargeur.')
  const result = await response.json().catch(() => null)
  if (!result || typeof result.status !== 'string') throw new ScriptError(`Réponse inattendue du serveur (${response.status}).`)
  return result
}

export async function run(args, env, log = console.log) {
  const { directory, target, code, production, createPack, allowRemovals } = parseArguments(args)
  const secret = env.SEED_SECRET
  if (!secret) throw new ScriptError(`SEED_SECRET est absent.\n\n${USAGE}`)
  if (code && !target.isLocal && !production) throw new ScriptError('Cette base n\'est pas locale : ajoute --production pour confirmer l\'écriture.')
  if (production && target.isLocal) throw new ScriptError('--production ne va pas avec une base locale.')

  const { payload, origins } = readPack(directory)
  log(`Base visée : ${target.isLocal ? 'LOCALE' : 'PRODUCTION (distante)'}, ${target.origin}`)

  const checked = await post(target, 'preview', secret, { payload })
  const reportIssues = ({ issues }) => {
    log('Paquet refusé, rien n\'a été écrit :')
    for (const { path, message } of issues) log(`  ${locateIssue(path, origins)} : ${message}`)
    return 1
  }
  if (checked.status === 'invalid') return reportIssues(checked)
  if (checked.status !== 'ready') throw new ScriptError(REFUSALS[checked.status] ?? REFUSALS.failed)

  const { preview } = checked
  if (!preview.hasChanges) {
    log(`Paquet ${preview.pack.key} : déjà à jour (révision ${preview.pack.revision}), rien à écrire.`)
    return 0
  }
  log(`Paquet ${preview.pack.key}, révision ${preview.pack.revision} :`)
  for (const line of formatPreview(preview)) log(line)

  const expected = getLoadCode(target, preview.digest)
  if (!code) {
    if (preview.inUse.length) return 1
    const needed = [
      `--load=${expected}`,
      ...target.isLocal ? [] : ['--production'],
      ...preview.changes.isNewPack ? ['--create-pack'] : [],
      ...preview.removals ? ['--allow-removals'] : [],
    ]
    log(`\nAperçu seulement, rien n'a été écrit. Pour écrire exactement ceci, ajoute : ${needed.join(' ')}`)
    return 0
  }
  if (code !== expected) {
    log(`\n${REFUSALS.conflict}`)
    return 1
  }

  const loaded = await post(target, 'load', secret, { payload, digest: preview.digest, createPack, allowRemovals })
  if (loaded.status === 'invalid') return reportIssues(loaded)
  if (loaded.status === 'loaded') {
    log('\nChargé.')
    return 0
  }
  if (loaded.status === 'unchanged') {
    log('\nDéjà à jour, rien à écrire.')
    return 0
  }
  log(`\n${REFUSALS[loaded.status] ?? REFUSALS.failed}`)
  return 1
}
