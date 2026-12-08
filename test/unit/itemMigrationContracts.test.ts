import { describe, it, expect } from 'vitest'
import { itemsData } from '../../server/db/seeds/data/items'
import { migrationFiles, readMigration } from '../fixtures/migrations'

const LAST_UNGUARDED_MIGRATION = '0186_content_packs.sql'

// Custom items take the next free ids: an item written or found by a fixed id may be a player's own.
const findUnsafeItemStatements = (sql: string): string[] =>
  sql
    .replace(/^\s*--.*$/gm, '')
    .replace(/'(?:[^']|'')*'/g, '\'\'')
    .split(';')
    .map(statement => statement.trim())
    .filter((statement) => {
      const columns = /\bINTO\s+[`"]?items[`"]?\s*(?:\(([^)]*)\))?/i.exec(statement)
      // Without a column list, the id is one of the values.
      if (columns && (columns[1] === undefined || /(?:^|,)\s*[`"]?id[`"]?\s*(?:,|$)/i.test(columns[1]))) return true
      return /\b(?:UPDATE|DELETE\s+FROM)\s+[`"]?items\b/i.test(statement) && !/\bis_custom\b/i.test(statement)
    })

describe('migrations et objets personnalisés', () => {
  it('repère un identifiant imposé et une écriture sans condition sur is_custom', () => {
    expect(findUnsafeItemStatements('INSERT OR IGNORE INTO items (id, name) VALUES (1, \'a; b\');')).toHaveLength(1)
    expect(findUnsafeItemStatements('INSERT INTO `items` (`name`, `id`) VALUES (\'a\', 1);')).toHaveLength(1)
    expect(findUnsafeItemStatements('INSERT INTO items VALUES (1);')).toHaveLength(1)
    expect(findUnsafeItemStatements('UPDATE items SET weight_g = 1 WHERE id = 120;')).toHaveLength(1)
    expect(findUnsafeItemStatements('DELETE FROM items WHERE id = 120;')).toHaveLength(1)
    expect(findUnsafeItemStatements('INSERT INTO items (name) VALUES (\'a\'); UPDATE items SET weight_g = 1 WHERE name = \'a\' AND is_custom = 0;')).toEqual([])
    expect(findUnsafeItemStatements('INSERT INTO item_effects (item_id) VALUES (1);')).toEqual([])
  })

  it('aucune migration récente n\'impose l\'identifiant d\'un objet ni n\'écrit sans regarder is_custom', async () => {
    const unsafe: string[] = []
    for (const file of (await migrationFiles()).filter(f => f > LAST_UNGUARDED_MIGRATION)) {
      unsafe.push(...findUnsafeItemStatements(await readMigration(file)).map(s => `${file}: ${s.slice(0, 120)}`))
    }
    expect(unsafe).toEqual([])
  })

  it('le type et le nom identifient chaque objet du seed', () => {
    const keys = itemsData.map(i => `${i.itemType}|${i.name}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
