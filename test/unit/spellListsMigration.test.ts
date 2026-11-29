import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../server/db/schema'
import seedRollTables from '../../server/db/seeds/roll_tables'
import seedSpells from '../../server/db/seeds/spells'
import { spells } from '../../server/db/seeds/data/spells'
import { spellClassMappings } from '../../server/db/seeds/data/spell_class_mappings'
import { spellSubclassMappings } from '../../server/db/seeds/data/spell_subclass_mappings'
import { warlockSubclasses } from '../../server/db/seeds/data/warlock'
import { applyMigration, migrationFiles, replayMigrations } from '../fixtures/migrations'

const MIGRATION = '0189_spell_lists.sql'
const PACK = 1
const SHEET = 1
const CLASS_NAMES = ['Barde', 'Clerc', 'Druide', 'Ensorceleur', 'Magicien', 'Occultiste', 'Paladin', 'Rôdeur']

type Link = readonly [spell: string, className: string]

const REMOVED: Link[] = [
  ['Assistance', 'Magicien'],
  ['Contrôle des flammes', 'Occultiste'],
  ['Lame aux flammes vertes', 'Barde'],
  ['Lame retentissante', 'Barde'],
  ['Alarme', 'Occultiste'],
  ['Armure de mage', 'Barde'],
  ['Détection du poison et des maladies', 'Occultiste'],
  ['Protection contre le mal et le bien', 'Barde'],
  ['Immobilisation de personne', 'Paladin'],
  ['Pattes d\'araignée', 'Druide'],
  ['Pattes d\'araignée', 'Rôdeur'],
  ['Compulsion', 'Occultiste'],
  ['Flétrissement', 'Clerc'],
  ['Contact avec un autre plan', 'Clerc'],
  ['Désintégration', 'Occultiste'],
  ['Cécité/Surdité', 'Occultiste'],
  ['Force fantasmagorique', 'Occultiste'],
  ['Tentacules noirs d\'Evard', 'Occultiste'],
]
const ADDED: Link[] = [
  ['Druidisme', 'Druide'],
  ['Glas', 'Magicien'],
  ['Illusion mineure', 'Occultiste'],
  ['Injonction', 'Paladin'],
  ['Lueurs féeriques', 'Barde'],
  ['Lueurs féeriques', 'Druide'],
  ['Protection contre le mal et le bien', 'Occultiste'],
  ['Agrandissement/rapetissement', 'Ensorceleur'],
  ['Agrandissement/rapetissement', 'Magicien'],
  ['Espièglerie de nathair', 'Barde'],
  ['Force fantasmagorique', 'Ensorceleur'],
  ['Localisation d\'objet', 'Magicien'],
  ['Localisation d\'objet', 'Rôdeur'],
  ['Zone de vérité', 'Barde'],
  ['Prison mentale', 'Ensorceleur'],
]
// Already linked before the migration, as if they were in the Player's Handbook lists.
const FORMERLY_CORE: Link[] = [
  ['Communication avec les morts', 'Magicien'],
  ['Mot de guérison de groupe', 'Barde'],
]

const keyOf = ([spell, className]: Link) => `${spell} → ${className}`
const seededLinks = spellClassMappings.flatMap(({ spellName, classNames, source = 'core' }) =>
  classNames.map(className => ({ link: [spellName, className] as Link, source })))
const PATRONS = warlockSubclasses.map(({ name, features }) => {
  const feature = features.find(f => /sorts étendus/i.test(f.name))!
  return { name, featureName: feature.name, description: feature.description! }
})
const EXPECTED_SUBCLASS_LINKS = spellSubclassMappings
  .flatMap(({ className, subclassName, spellNames }) => spellNames.map(spell => `${spell} → ${subclassName} (${className})`))
  .sort()
// The texts before the migration, with only what it looks for.
const STALE_TEXTS: Record<string, string> = {
  'Le Grand Ancien': 'Ces sorts n\'entrent pas dans le nombre de sorts connus. Niveaux 9-10 : Domination de monstre, Vision lucide',
  'L\'Archifée': PATRONS.find(p => p.name === 'L\'Archifée')!.description.replace('Invisibilité supérieure', 'Invisibilité suprême'),
}
const staleTextOf = (patron: typeof PATRONS[number]) => STALE_TEXTS[patron.name] ?? patron.description

const EXPECTED = seededLinks.map(({ link, source }) => `${keyOf(link)} (${source})`).sort()

const holder = vi.hoisted(() => ({ db: undefined as unknown }))
vi.mock('~~/server/utils/db', async () => ({
  schema: await import('../../server/db/schema'),
  db: new Proxy({}, { get: (_, prop) => Reflect.get(holder.db as object, prop) }),
}))

let client: Client

const insertSpell = async (name: string, { ruleset = '5', packId = null }: { ruleset?: string, packId?: number | null } = {}) => {
  const { lastInsertRowid } = await client.execute({
    sql: 'INSERT INTO spells (name, level, casting_time, range, duration, school_id, ruleset, pack_id) VALUES (?, 1, \'1 action\', 0, \'\', 1, ?, ?)',
    args: [name, ruleset, packId],
  })
  return Number(lastInsertRowid)
}

const insertClass = async (name: string, { ruleset = '5', packId = null }: { ruleset?: string, packId?: number | null } = {}) => {
  const { lastInsertRowid } = await client.execute({
    sql: 'INSERT INTO classes (name, hit_dice, ruleset, pack_id) VALUES (?, \'1d8\', ?, ?)',
    args: [name, ruleset, packId],
  })
  return Number(lastInsertRowid)
}

const insertSubclass = async (classId: number, name: string, packId: number | null = null) => {
  const { lastInsertRowid } = await client.execute({ sql: 'INSERT INTO subclasses (class_id, name, pack_id) VALUES (?, ?, ?)', args: [classId, name, packId] })
  return Number(lastInsertRowid)
}

const insertFeature = async (subclassId: number, name: string, description: string, packId: number | null = null) => {
  const { lastInsertRowid } = await client.execute({
    sql: 'INSERT INTO features (name, feature_type, description, subclass_id, level_required, pack_id) VALUES (?, \'subclass_feature\', ?, ?, 1, ?)',
    args: [name, description, subclassId, packId],
  })
  return Number(lastInsertRowid)
}

const descriptionOf = async (featureId: number) =>
  (await client.execute({ sql: 'SELECT description FROM features WHERE id = ?', args: [featureId] })).rows[0]!.description

const insertLink = (spellId: number, classId: number, ruleset = '5') => client.execute({
  sql: 'INSERT INTO spell_classes (spell_id, class_id, ruleset) VALUES (?, ?, ?)',
  args: [spellId, classId, ruleset],
})

const readPublicLinks = async () => (await client.execute(`
  SELECT s.name AS spell, c.name AS class, sc.source FROM spell_classes sc
  JOIN spells s ON s.id = sc.spell_id JOIN classes c ON c.id = sc.class_id
  WHERE s.ruleset = '5' AND c.ruleset = '5' AND s.pack_id IS NULL AND c.pack_id IS NULL
`)).rows.map(r => `${keyOf([String(r.spell), String(r.class)])} (${r.source})`).sort()

const readSubclassLinks = async () => (await client.execute(`
  SELECT s.name AS spell, sub.name AS subclass, c.name AS class FROM spell_subclasses ss
  JOIN spells s ON s.id = ss.spell_id JOIN subclasses sub ON sub.id = ss.subclass_id JOIN classes c ON c.id = sub.class_id
`)).rows.map(r => `${r.spell} → ${r.subclass} (${r.class})`).sort()

const openDb = async (options: Parameters<typeof replayMigrations>[1] = {}) => {
  client = createClient({ url: ':memory:' })
  await replayMigrations(client, options)
  await client.execute('PRAGMA foreign_keys = OFF')
  holder.db = drizzle(client, { schema, casing: 'snake_case' })
}

// A later migration may change these links again: the seed is the state after all of them.
const finishMigrations = async () => {
  for (const file of (await migrationFiles()).filter(f => f >= MIGRATION)) await applyMigration(client, file)
}

describe('migration 0189 — spell lists of a deployed database', () => {
  const classIds = new Map<string, number>()
  const spellIds = new Map<string, number>()
  const featureIds = new Map<string, number>()
  let homonymFeatures: { id: number, description: string }[]
  let linksBefore: Link[]
  let others: { spellIds: number[], classIds: number[] }

  beforeEach(async () => {
    await openDb({ before: MIGRATION })
    for (const name of CLASS_NAMES) classIds.set(name, await insertClass(name))
    for (const { name } of spells) spellIds.set(name, await insertSpell(name))

    homonymFeatures = []
    const otherWarlock = await insertClass('Occultiste', { ruleset: '5.5' })
    const privateWarlock = await insertClass('Occultiste', { packId: PACK })
    for (const patron of PATRONS) {
      const description = staleTextOf(patron)
      const publicSubclass = await insertSubclass(classIds.get('Occultiste')!, patron.name)
      featureIds.set(patron.name, await insertFeature(publicSubclass, patron.featureName, description))
      const homonyms = [
        [await insertSubclass(otherWarlock, patron.name), null],
        [await insertSubclass(privateWarlock, patron.name), null],
        [await insertSubclass(classIds.get('Occultiste')!, patron.name, PACK), null],
        [publicSubclass, PACK],
      ] as const
      for (const [subclassId, packId] of homonyms) {
        homonymFeatures.push({ id: await insertFeature(subclassId, patron.featureName, description, packId), description })
      }
    }

    const added = new Set(ADDED.map(keyOf))
    linksBefore = [
      ...seededLinks.filter(({ link, source }) => source === 'core' && !added.has(keyOf(link))).map(({ link }) => link),
      ...REMOVED,
      ...FORMERLY_CORE,
    ]
    for (const [spell, className] of linksBefore) await insertLink(spellIds.get(spell)!, classIds.get(className)!)

    // Homonyms of another edition and of a pack: on either side of a removed link, and without the link to add.
    others = { spellIds: [], classIds: [] }
    for (const over of [{ ruleset: '5.5' }, { packId: PACK }]) {
      const bard = await insertClass('Barde', over)
      const [mageArmor, faerieFire] = [await insertSpell('Armure de mage', over), await insertSpell('Lueurs féeriques', over)]
      await insertLink(mageArmor, bard, over.ruleset)
      await insertLink(mageArmor, classIds.get('Barde')!)
      await insertLink(spellIds.get('Armure de mage')!, bard)
      others.spellIds.push(mageArmor, faerieFire)
      others.classIds.push(bard)
    }
    await client.execute({
      sql: 'INSERT INTO character_spells (character_sheet_id, spell_id, class_id, is_known) VALUES (?, ?, ?, 1)',
      args: [SHEET, spellIds.get('Armure de mage')!, classIds.get('Barde')!],
    })
  })

  it('gives exactly the links of the seed, with their source', async () => {
    await finishMigrations()
    expect(await readPublicLinks()).toEqual(EXPECTED)
  })

  it('leaves nothing for the seed to change', async () => {
    await finishMigrations()
    await seedRollTables()
    expect(await seedSpells()).toMatchObject({ inserted: 0, classLinksInserted: 0, classLinksUpdated: 0, subclassLinksInserted: 0 })
    expect(await readPublicLinks()).toEqual(EXPECTED)
  })

  it('links the spells of each patron to its public 2014 subclass only, as the seed does', async () => {
    await finishMigrations()
    expect(EXPECTED_SUBCLASS_LINKS).toHaveLength(30)
    expect(await readSubclassLinks()).toEqual(EXPECTED_SUBCLASS_LINKS)
  })

  it('gives the patrons the texts of the seed, and leaves their homonyms alone', async () => {
    await applyMigration(client, MIGRATION)
    for (const { name, description } of PATRONS) expect(await descriptionOf(featureIds.get(name)!), name).toBe(description)
    for (const { id, description } of homonymFeatures) expect(await descriptionOf(id)).toBe(description)
  })

  it('keeps a patron text fixed by hand', async () => {
    const id = featureIds.get('Le Grand Ancien')!
    await client.execute({ sql: 'UPDATE features SET description = ? WHERE id = ?', args: ['Fixed by hand.', id] })
    await applyMigration(client, MIGRATION)
    expect(await descriptionOf(id)).toBe('Fixed by hand.')
  })

  it('removes, adds and marks the expected links only', async () => {
    const before = new Set(linksBefore.map(link => `${keyOf(link)} (core)`))
    await applyMigration(client, MIGRATION)
    const after = new Set(await readPublicLinks())
    const asCore = (links: Link[]) => links.map(link => `${keyOf(link)} (core)`)
    const appeared = [...after].filter(link => !before.has(link))

    expect([...before].filter(link => !after.has(link)).sort()).toEqual(asCore([...REMOVED, ...FORMERLY_CORE]).sort())
    expect(appeared.filter(link => link.endsWith('(core)')).sort()).toEqual(asCore(ADDED).sort())
    expect(appeared.filter(link => link.endsWith('(tasha)'))).toHaveLength(65)
  })

  it('does not touch the links of another edition or of a pack', async () => {
    const read = async () => (await client.execute(`
      SELECT spell_id, class_id, ruleset FROM spell_classes
      WHERE spell_id IN (${others.spellIds.join(', ')}) OR class_id IN (${others.classIds.join(', ')})
      ORDER BY spell_id, class_id
    `)).rows.map(r => [r.spell_id, r.class_id, r.ruleset])
    const before = await read()
    await applyMigration(client, MIGRATION)
    expect(before).toHaveLength(6)
    expect(await read()).toEqual(before)
  })

  it('keeps a spell already on a sheet when its class loses it', async () => {
    await applyMigration(client, MIGRATION)
    const { rows } = await client.execute('SELECT character_sheet_id, spell_id, class_id FROM character_spells')
    expect(rows.map(r => [r.character_sheet_id, r.spell_id, r.class_id]))
      .toEqual([[SHEET, spellIds.get('Armure de mage'), classIds.get('Barde')]])
  })
})

describe('spell seed — class and subclass links', () => {
  beforeEach(async () => {
    await openDb()
    for (const name of CLASS_NAMES) {
      const classId = await insertClass(name)
      if (name === 'Occultiste') for (const patron of PATRONS) await insertSubclass(classId, patron.name)
    }
    await seedRollTables()
    await seedSpells()
  })

  it('writes the links and their source on an empty database, once', async () => {
    expect(await seedSpells()).toMatchObject({ subclassLinksInserted: 0 })
    expect(await readPublicLinks()).toEqual(EXPECTED)
    expect(await readSubclassLinks()).toEqual(EXPECTED_SUBCLASS_LINKS)
  })

  it('restores the source of an existing link, then has nothing left to do', async () => {
    await client.execute('UPDATE spell_classes SET source = \'core\'')
    expect(await seedSpells()).toMatchObject({ classLinksInserted: 0, classLinksUpdated: 65 })
    expect(await readPublicLinks()).toEqual(EXPECTED)
    expect(await seedSpells()).toMatchObject({ classLinksInserted: 0, classLinksUpdated: 0 })
  })
})
