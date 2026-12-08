// Previews, then loads, a private content pack kept outside the repository: docs/private-content.md.
import { run } from './lib/contentPack.mjs'
import { ScriptError } from './lib/privateFiles.mjs'

try {
  process.exitCode = await run(process.argv.slice(2), process.env)
} catch (error) {
  if (!(error instanceof ScriptError)) throw error
  console.error(error.message)
  process.exitCode = 2
}
