import type { D1Database } from '@cloudflare/workers-types'
import type { Client, InValue, ResultSet } from '@libsql/client'

interface Statement { sql: string, args: InValue[] }

const toRow = ({ columns }: ResultSet, row: ResultSet['rows'][number]) =>
  Object.fromEntries(columns.map((column, i) => [column, row[i]]))

const toResult = (result: ResultSet) => ({
  success: true,
  results: result.rows.map(row => toRow(result, row)),
  meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
})

/**
 * A D1 binding on top of libsql, to test with Drizzle's D1 driver. The libsql one accepts statements that the D1 one
 * cannot batch, such as `db.run()` with parameters.
 */
export function createFakeD1(client: Client): D1Database {
  const prepare = (sql: string, args: InValue[] = []) => ({
    sql,
    args,
    bind: (...values: InValue[]) => prepare(sql, values),
    run: async () => toResult(await client.execute({ sql, args })),
    all: async () => toResult(await client.execute({ sql, args })),
    raw: async () => (await client.execute({ sql, args })).rows.map(row => Array.from(row)),
    first: async () => {
      const result = await client.execute({ sql, args })
      return result.rows[0] ? toRow(result, result.rows[0]) : null
    },
  })
  return {
    prepare: (sql: string) => prepare(sql),
    batch: async (statements: Statement[]) =>
      (await client.batch(statements.map(({ sql, args }) => ({ sql, args })), 'write')).map(toResult),
  } as unknown as D1Database
}
