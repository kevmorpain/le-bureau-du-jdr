import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { getTableColumns } from 'drizzle-orm'
import * as schema from '../../server/db/schema'
import { migrationFiles, readMigration } from '../fixtures/migrations'

const PACK_MIGRATION = '0186_content_packs.sql'
const CONTENT_TABLES = ['classes', 'subclasses', 'features', 'spells', 'items', 'character_species', 'species_lineages', 'backgrounds', 'roll_tables']

// Content migrations find their rows by name: without a condition on `pack_id`, they would also change, or link to
// public content, a private row of the same name.
export const findUnscopedStatements = (sql: string): string[] => {
  const contentTable = new RegExp(`\\b(?:UPDATE|FROM|JOIN)\\s+[\`"]?(?:${CONTENT_TABLES.join('|')})\\b`, 'i')
  return sql
    .replace(/^\s*--.*$/gm, '')
    // String literals may hold a `;` or an SQL-looking word.
    .replace(/'(?:[^']|'')*'/g, '\'\'')
    .split(';')
    .map(statement => statement.trim())
    .filter(statement => contentTable.test(statement) && !/\bpack_id\b/i.test(statement))
}

describe('migrations de contenu et paquets privés', () => {
  it('repère une instruction qui ne filtre pas sur pack_id', () => {
    expect(findUnscopedStatements('UPDATE `spells` SET level = 1 WHERE name = \'A; FROM B\';')).toHaveLength(1)
    expect(findUnscopedStatements('INSERT INTO spell_classes SELECT s.id, 1 FROM spells s WHERE s.name = \'A\';')).toHaveLength(1)
    expect(findUnscopedStatements('UPDATE spells SET level = 1 WHERE name = \'A\' AND pack_id IS NULL;')).toEqual([])
    expect(findUnscopedStatements('-- FROM spells\nALTER TABLE `spells` ADD `x` text;\nUPDATE character_sheets SET name = \'\';')).toEqual([])
  })

  it('toute migration postérieure aux paquets filtre sur pack_id', async () => {
    const unscoped: string[] = []
    for (const file of (await migrationFiles()).filter(f => f > PACK_MIGRATION)) {
      unscoped.push(...findUnscopedStatements(await readMigration(file)).map(s => `${file}: ${s.slice(0, 120)}`))
    }
    expect(unscoped).toEqual([])
  })
})

describe('tables de contenu', () => {
  it('portent toutes un pack_id', () => {
    const tables = [
      schema.classes, schema.subclasses, schema.features, schema.spells, schema.items,
      schema.characterSpecies, schema.speciesLineages, schema.backgrounds, schema.rollTables,
    ]
    expect(tables).toHaveLength(CONTENT_TABLES.length)
    for (const table of tables) expect(getTableColumns(table)).toHaveProperty('packId')
  })
})

describe('routes de fiche', () => {
  const ROUTES = join(process.cwd(), 'server', 'api', 'character_sheets')
  // Written without a reference to content, or only to what the sheet already holds.
  const WITHOUT_CONTENT = ['portrait.post.ts', 'spell-slots.put.ts', 'ability-scores.put.ts', 'proficiency-overrides.put.ts', 'proficiency-overrides.delete.ts', join('inventory', '[entryId].put.ts')]

  it('toute route qui écrit directement sur la fiche contrôle l\'accès au contenu', async () => {
    const files = (await readdir(join(ROUTES, '[id]'), { recursive: true })).filter(f => f.endsWith('.ts'))
    const unchecked: string[] = []
    for (const file of files) {
      const source = await readFile(join(ROUTES, '[id]', file), 'utf8')
      const isWriting = /\.(?:insert|update)\(schema\.character[A-Z]\w+\)/.test(source)
      if (isWriting && !WITHOUT_CONTENT.includes(file) && !/await getSheet(?:Content|Update)Error\(/.test(source)) unchecked.push(file)
    }
    expect(unchecked).toEqual([])
  })
})
