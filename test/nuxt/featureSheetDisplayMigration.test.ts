import { describe, it, expect, beforeAll } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { grandAncienFeatures, warlockSubclasses } from '../../server/db/seeds/data/warlock'
import { magicienSubclasses } from '../../server/db/seeds/data/magicien'
import { characterSpecies } from '../../server/db/seeds/data/character_species'
import { applyMigration, replayMigrations } from '../fixtures/migrations'

const MIGRATION = '0196_feature_sheet_display.sql'

let client: Client
const ids: Record<string, number> = {}

const insert = async (sql: string, args: (string | number | null)[] = []) =>
  Number((await client.execute({ sql, args })).lastInsertRowid)

const feature = (name: string, featureType: string, { meta = null, ruleset = '5', packId = null }: { meta?: string | null, ruleset?: string, packId?: number | null } = {}) =>
  insert(
    'INSERT INTO features (name, description, feature_type, level_required, meta, ruleset, pack_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [name, '', featureType, 1, meta, ruleset, packId],
  )

const metaOf = async (id: number) => {
  const meta = (await client.execute({ sql: 'SELECT meta FROM features WHERE id = ?', args: [id] })).rows[0]!.meta
  return meta == null ? null : JSON.parse(String(meta))
}

const speciesTrait = async (speciesName: string, traitName: string) => {
  const species = await insert('INSERT INTO character_species (name, size, speed) VALUES (?, ?, ?)', [speciesName, 'medium', 9])
  const id = await feature(traitName, 'species_trait')
  await client.execute({ sql: 'INSERT INTO species_features (species_id, feature_id) VALUES (?, ?)', args: [species, id] })
  return id
}

const seedMeta = (features: { name: string, meta?: unknown }[], name: string) => features.find(f => f.name === name)!.meta

beforeAll(async () => {
  client = createClient({ url: ':memory:' })
  await replayMigrations(client, { before: MIGRATION })
  await client.execute('PRAGMA foreign_keys = OFF')
  const pack = await insert('INSERT INTO content_packs (key, name) VALUES (?, ?)', ['private', 'Paquet'])

  ids.mindShield = await feature('Bouclier mental', 'subclass_feature')
  ids.undeath = await feature('Insensibilité à la non-vie', 'subclass_feature', { meta: '{"resource":"x"}' })
  ids.expanded = await feature('Sorts étendus', 'subclass_feature')
  ids.expandedList = await feature('Liste de sorts étendus', 'subclass_feature', { meta: 'null' })
  ids.fadetteFlight = await speciesTrait('Fadette', 'Vol')
  ids.otherFlight = await speciesTrait('Aarakocra', 'Vol')
  ids.packHomonym = await feature('Bouclier mental', 'subclass_feature', { packId: pack })
  ids.homonym55 = await feature('Sorts étendus', 'subclass_feature', { ruleset: '5.5' })

  for (let pass = 0; pass < 2; pass++) await applyMigration(client, MIGRATION)
})

describe('migration 0196 — place des capacités sur la fiche', () => {
  it('pose la même famille que le seed', async () => {
    const fadette = characterSpecies.find(species => species.name === 'Fadette')!
    const patronFeatures = warlockSubclasses.flatMap(subclass => subclass.features)
    expect(await metaOf(ids.mindShield!)).toEqual(seedMeta(grandAncienFeatures, 'Bouclier mental'))
    expect(await metaOf(ids.expanded!)).toEqual(seedMeta(grandAncienFeatures, 'Sorts étendus'))
    expect(await metaOf(ids.expandedList!)).toEqual(seedMeta(patronFeatures, 'Liste de sorts étendus'))
    expect(await metaOf(ids.fadetteFlight!)).toEqual(seedMeta(fadette.traits, 'Vol'))
    expect(seedMeta(magicienSubclasses.flatMap(subclass => subclass.features), 'Insensibilité à la non-vie')).toEqual({ sheetDisplay: 'reminder' })
  })

  it('garde le reste de meta', async () => {
    expect(await metaOf(ids.undeath!)).toEqual({ resource: 'x', sheetDisplay: 'reminder' })
  })

  it('ne touche ni un homonyme privé, ni la 5.5, ni le vol d\'une autre espèce', async () => {
    expect(await metaOf(ids.packHomonym!)).toBeNull()
    expect(await metaOf(ids.homonym55!)).toBeNull()
    expect(await metaOf(ids.otherFlight!)).toBeNull()
  })
})
