import type { Client } from '@libsql/client'
import { D1_MAX_PARAMETERS } from '../../server/utils/chunkRows'

const D1_MAX_STATEMENT_BYTES = 100_000

export interface D1Usage {
  /** Queries as Cloudflare counts them: a batch is one. */
  queries: number
  /** Statements of the largest batch. */
  batchStatements: number
}

// libsql accepts thousands of parameters where D1 stops at 100: this client refuses what D1 would.
export function enforceD1Limits(client: Client, usage: D1Usage = { queries: 0, batchStatements: 0 }): Client {
  const check = (stmt: unknown) => {
    const args = Array.isArray(stmt) ? stmt[1] : (stmt as { args?: unknown } | null)?.args
    const count = Array.isArray(args) ? args.length : Object.keys(args ?? {}).length
    if (count > D1_MAX_PARAMETERS) throw new Error(`too many SQL variables (${count})`)
    const text = Array.isArray(stmt) ? stmt[0] : typeof stmt === 'string' ? stmt : (stmt as { sql?: string } | null)?.sql ?? ''
    if (Buffer.byteLength(String(text)) > D1_MAX_STATEMENT_BYTES) throw new Error('statement too long')
  }
  return new Proxy(client, {
    get(target, prop) {
      if (prop === 'execute') {
        return (stmt: never, args?: never) => {
          usage.queries++
          check(args === undefined ? stmt : [stmt, args])
          return args === undefined ? target.execute(stmt) : target.execute(stmt, args)
        }
      }
      if (prop === 'batch') {
        return (stmts: never[], mode: never) => {
          usage.queries++
          usage.batchStatements = Math.max(usage.batchStatements, stmts.length)
          stmts.forEach(check)
          return target.batch(stmts, mode)
        }
      }
      const value = Reflect.get(target, prop)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
