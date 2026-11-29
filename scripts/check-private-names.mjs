// Looks for private names in what would be published, before a commit or a push: docs/private-content.md.
import { ScriptError } from './lib/privateFiles.mjs'
import { run } from './lib/privateNames.mjs'

try {
  process.exitCode = run(process.argv.slice(2))
} catch (error) {
  if (!(error instanceof ScriptError)) throw error
  console.error(error.message)
  process.exitCode = 2
}
