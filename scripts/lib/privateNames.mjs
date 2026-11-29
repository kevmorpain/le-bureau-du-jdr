import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ScriptError, resolvePrivatePath } from './privateFiles.mjs'

const USAGE = `Usage : npm run check:private-names -- <liste des noms, hors du dépôt> [fichiers de texte à publier…]
  Lance git : à exécuter là où git ouvre ce dossier. Affiche des nombres, jamais les noms.`

const strip = text => ` ${text
  .normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim()} `

/** Finds whole names despite accents, case, separators, escapes and camelCase. */
export function createNameMatcher(names) {
  const needles = [...new Set(names.map(strip))].filter(needle => needle.trim())
  return (text) => {
    const decoded = text.replace(/\\u([0-9a-f]{4})/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)))
    const forms = [strip(decoded), strip(decoded.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2'))]
    return needles.filter(needle => forms.some(form => form.includes(needle))).length
  }
}

/** One name per line; `#` starts a comment. */
export function readNames(path) {
  const names = readFileSync(resolvePrivatePath(path), 'utf8')
    .split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'))
  if (!names.length) throw new ScriptError('La liste des noms est vide.')
  return names
}

function listFiles(directory) {
  return readdirSync(directory, { recursive: true }).map(name => join(directory, name)).filter(path => statSync(path).isFile())
}

export function run(args, { cwd = process.cwd(), log = console.log } = {}) {
  const [namesPath, ...texts] = args
  if (!namesPath) throw new ScriptError(USAGE)
  const names = readNames(namesPath)
  const countMatches = createNameMatcher(names)

  const git = (...command) => {
    try {
      return execFileSync('git', command, { cwd, encoding: 'utf8', maxBuffer: 1024 ** 3, stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      throw new ScriptError(`git ${command[0]} a échoué : le contrôle n'est pas fait. Lance-le là où git ouvre ce dossier.`)
    }
  }

  const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean)
  const build = join(cwd, '.output')
  const hasBuild = existsSync(build)
  const areas = [
    ['fichiers suivis ou nouveaux', files.filter(file => existsSync(join(cwd, file))).map(file => () => `${file}\n${readFileSync(join(cwd, file), 'utf8')}`)],
    ['modifications indexées', [() => git('diff', '--cached', '--no-color', '--text')]],
    ['commits depuis origin/main', [() => git('log', '-p', '--no-color', '--text', '--format=%an%n%ae%n%B', 'origin/main..HEAD')]],
    ['nom de la branche', [() => git('rev-parse', '--abbrev-ref', 'HEAD')]],
    ['build (.output)', hasBuild ? listFiles(build).map(file => () => `${file.slice(build.length)}\n${readFileSync(file, 'utf8')}`) : []],
    ['textes à publier', texts.map(file => () => readFileSync(file, 'utf8'))],
  ]

  let total = 0
  for (const [area, sources] of areas) {
    const found = sources.reduce((sum, read) => sum + (countMatches(read()) > 0 ? 1 : 0), 0)
    total += found
    log(`${area} : ${found} élément(s) avec un nom privé sur ${sources.length}`)
  }
  if (!hasBuild) log('Attention : pas de build, il n\'est donc pas contrôlé.')
  if (!texts.length) log('Attention : aucun texte de commit ou de PR n\'a été donné.')
  log(total ? 'ÉCHEC : ne publie rien avant d\'avoir corrigé.' : `Aucun des ${names.length} noms trouvé.`)
  return total ? 1 : 0
}
