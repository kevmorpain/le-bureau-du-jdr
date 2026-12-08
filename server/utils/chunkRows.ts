import { getTableColumns, type Table } from 'drizzle-orm'

export const D1_MAX_PARAMETERS = 100

/**
 * Splits the rows of one insert: D1 refuses a statement above 100 parameters, and Drizzle binds up to one per column and
 * per row, omitted columns with a default included. No statement at all for an empty list.
 */
export function chunkRows<T>(table: Table, rows: readonly T[]): T[][] {
  const rowsPerStatement = Math.max(1, Math.floor(D1_MAX_PARAMETERS / Object.keys(getTableColumns(table)).length))
  return Array.from({ length: Math.ceil(rows.length / rowsPerStatement) }, (_, i) =>
    rows.slice(i * rowsPerStatement, (i + 1) * rowsPerStatement))
}
