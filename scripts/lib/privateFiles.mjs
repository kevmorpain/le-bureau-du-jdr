import { readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Error whose message is meant for the person who runs the script. */
export class ScriptError extends Error {}

const getPackageName = (directory) => {
  try {
    return JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).name
  } catch {
    return undefined
  }
}

const PROJECT_NAME = getPackageName(fileURLToPath(new URL('../..', import.meta.url)))

/**
 * Real path of a private file or folder, refused inside any checkout, worktree or clone of this public repository.
 * Found by `package.json` and not with git, which cannot open every worktree from WSL.
 */
export function resolvePrivatePath(path) {
  if (!PROJECT_NAME) throw new ScriptError('Le package.json du projet est illisible : impossible de contrôler la source.')
  let real
  try {
    real = realpathSync(path)
  } catch {
    throw new ScriptError(`Introuvable : ${path}`)
  }
  for (let directory = real; ; directory = dirname(directory)) {
    if (getPackageName(directory) === PROJECT_NAME) {
      throw new ScriptError(`Refusé : ${path} est dans le dépôt public ou un de ses worktrees (${directory}).`)
    }
    if (directory === dirname(directory)) return real
  }
}
