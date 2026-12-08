import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { drizzle as drizzleD1 } from 'drizzle-orm/d1'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../server/db/schema'
import { loadAlwaysPreparedSpells } from '../../server/utils/alwaysPreparedSpells'
import {
  loadBackgrounds, loadClasses, loadClassFeatures, loadFeats, loadInvocations, loadSpecies, loadSpells, loadSubclasses,
} from '../../server/utils/catalogSources'
import { buildCatalog } from '../../server/utils/catalog'
import { createCharacter, createCharacterSchema } from '../../server/utils/characterCreate'
import { characterLevelUp, levelUpSchema } from '../../server/utils/characterLevelUp'
import { loadCharacterSheet } from '../../server/utils/characterSheetLoader'
import { loadContentPack, previewContentPack, type PackPreview } from '../../server/utils/contentPackLoader'
import type { ContentPackInput, PackContent } from '../../shared/content-packs/pack'
import {
  createFeature, createItem, createPack, createSpell, dumpContent, dumpOutsidePack, dumpSheets, HOMONYM_CLASS, HOMONYM_SPELL,
  PACK_KEY, removeByKey,
} from '../fixtures/contentPack'
import { enforceD1Limits, type D1Usage } from '../fixtures/d1Limits'
import { createFakeD1 } from '../fixtures/fakeD1'
import { applyMigration, replayMigrations } from '../fixtures/migrations'

// Made-up content only: the real one never enters the repository.

const MEMBER = 1
const STRANGER = 2
const OTHER_PACK = 50
const PUBLIC = { class: 1, martial: 2, homonym: 3, homonym55: 4, spell: 100, otherSpell: 101, homonymSpell: 102, species: 1, feature: 500 }
// Same id as the seed, which some tests run.
const EVOCATION = 5
// Cloudflare: 50 queries per invocation on the Free plan.
const D1_FREE_QUERIES = 50

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TestDb = any

const database = vi.hoisted(() => ({ current: null as TestDb }))
vi.mock('~~/server/utils/db', async () => ({
  schema: await import('../../server/db/schema'),
  db: new Proxy({}, { get: (_, prop) => database.current[prop] }),
}))

let client: Client
let db: TestDb
let usage: D1Usage

const getPreview = async (pack: unknown, target: TestDb = db): Promise<PackPreview> => {
  const result = await previewContentPack(target, pack)
  if (result.status !== 'ready') throw new Error(JSON.stringify(result.issues))
  return result.preview
}

const load = async (pack: unknown, { target = db, createPack: canCreate = true, allowRemovals = false } = {}) => {
  const { digest } = await getPreview(pack)
  return loadContentPack(target, pack, { digest, createPack: canCreate, allowRemovals })
}

const getPackId = async (): Promise<number> =>
  (await db.select().from(schema.contentPacks).where(eq(schema.contentPacks.key, PACK_KEY)))[0].id

const findRow = async (table: TestDb, contentKey: string) => {
  const [row] = await db.select().from(table).where(and(eq(table.packId, await getPackId()), eq(table.contentKey, contentKey)))
  return row
}

const grantAccess = async () => db.insert(schema.contentPackUsers).values({ packId: await getPackId(), userId: MEMBER })

const getCharacterInput = (over: Record<string, unknown> = {}) => createCharacterSchema.parse({
  name: 'Test', hpBase: 8, classId: PUBLIC.class, level: 1, speciesId: PUBLIC.species,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, classSkills: [], spellIds: [],
  ...over,
})
const createSheet = async (over: Record<string, unknown> = {}, owner = MEMBER): Promise<number> =>
  (await createCharacter(db, getCharacterInput(over), owner)).id

beforeEach(async () => {
  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  usage = { queries: 0, batchStatements: 0 }
  db = drizzleD1(createFakeD1(enforceD1Limits(client, usage)), { schema })
  database.current = db

  await db.insert(schema.users).values([
    { id: MEMBER, provider: 'discord', providerUserId: 'member', name: 'Membre' },
    { id: STRANGER, provider: 'google', providerUserId: 'stranger', name: 'Inconnu' },
  ])
  await db.insert(schema.abilityScores).values(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id })))
  await db.insert(schema.magicSchools).values({ id: EVOCATION, name: 'Evocation' })
  await db.insert(schema.contentPacks).values({ id: OTHER_PACK, key: 'other-pack', name: 'Autre paquet' })
  await db.insert(schema.characterSpecies).values({ id: PUBLIC.species, name: 'Espèce publique', size: 'M', speed: 9 })
  await db.insert(schema.classes).values([
    { id: PUBLIC.class, name: 'Classe publique', hitDice: '1d8' },
    { id: PUBLIC.martial, name: 'Classe sans magie', hitDice: '1d10' },
    { id: PUBLIC.homonym, name: HOMONYM_CLASS, hitDice: '1d6' },
    { id: PUBLIC.homonym55, name: HOMONYM_CLASS, hitDice: '1d6', ruleset: '5.5' },
    { id: 5, name: HOMONYM_CLASS, hitDice: '1d6', packId: OTHER_PACK, contentKey: 'fake-class' },
    { id: 7, name: 'Classe 5.5', hitDice: '1d6', ruleset: '5.5' },
    { id: 6, name: 'Classe d\'un autre paquet', hitDice: '1d6', packId: OTHER_PACK, contentKey: 'other-class' },
  ])
  const spell = { level: 1, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: EVOCATION }
  await db.insert(schema.spells).values([
    { id: PUBLIC.spell, name: 'Sort public', ...spell },
    { id: PUBLIC.otherSpell, name: 'Autre sort public', ...spell },
    { id: PUBLIC.homonymSpell, name: HOMONYM_SPELL, ...spell },
  ])
  await db.insert(schema.spells).values([
    { id: 103, name: HOMONYM_SPELL, ...spell, ruleset: '5.5' },
    { id: 106, name: 'Sort 5.5', ...spell, ruleset: '5.5' },
    { id: 104, name: HOMONYM_SPELL, ...spell, packId: OTHER_PACK, contentKey: 'homonym-spell' },
    { id: 105, name: 'Sort d\'un autre paquet', ...spell, packId: OTHER_PACK, contentKey: 'other-spell' },
  ])
  await db.insert(schema.features).values({ id: PUBLIC.feature, name: 'Capacité publique', featureType: 'class_feature', classId: PUBLIC.class, levelRequired: 1 })
  // Same effect as the one of `passive`: the row is shared.
  const [shared] = await db.insert(schema.effects).values({ type: 'darkvision', value: { range: 18 } }).returning()
  await db.insert(schema.featureEffects).values({ featureId: PUBLIC.feature, effectId: shared.id })
})

describe('premier chargement et rechargement', () => {
  it('refuse de créer le paquet sans --create-pack, puis écrit tout, sans donner d\'accès', async () => {
    const before = await dumpContent(client)
    expect((await load(createPack(), { createPack: false })).status).toBe('missingPack')
    expect(await dumpContent(client)).toEqual(before)

    expect((await load(createPack())).status).toBe('loaded')
    const packId = await getPackId()
    for (const table of ['classes', 'subclasses', 'character_species', 'species_lineages', 'backgrounds', 'features', 'spells', 'items']) {
      const { rows } = await client.execute({ sql: `SELECT source, content_key FROM ${table} WHERE pack_id = ?`, args: [packId] })
      expect(rows.length, table).toBeGreaterThan(0)
      for (const row of rows) expect(row).toMatchObject({ source: 'core', content_key: expect.any(String) })
    }
    expect((await db.select().from(schema.contentPackUsers)).length).toBe(0)
    expect((await db.select().from(schema.users)).some((user: { isAdmin: boolean }) => user.isAdmin)).toBe(false)
  })

  it('lie les parents, les listes de sorts, les effets et les choix', async () => {
    await load(createPack())
    const cls = await findRow(schema.classes, 'fake-class')
    const subclass = await findRow(schema.subclasses, 'fake-subclass')
    const species = await findRow(schema.characterSpecies, 'fake-species')
    const trait = await findRow(schema.features, 'species-trait')
    const passive = await findRow(schema.features, 'passive')
    const spell = await findRow(schema.spells, 'homonym-spell')

    expect(subclass.classId).toBe(cls.id)
    expect((await findRow(schema.subclasses, 'caster-subclass')).classId).toBe(PUBLIC.martial)
    expect((await findRow(schema.features, 'subclass-feature')).subclassId).toBe(subclass.id)
    expect((await findRow(schema.features, 'lineage-trait')).lineageId).toBe((await findRow(schema.speciesLineages, 'fake-lineage')).id)
    expect(await db.select().from(schema.speciesFeatures)).toEqual([{ speciesId: species.id, featureId: trait.id }])
    expect((await db.select().from(schema.backgroundFeatures)).length).toBe(1)
    expect(spell).toMatchObject({ duration: 'Concentration, jusqu\'à 1 minute', components: ['V', 'S'], schoolId: EVOCATION, ruleset: '5' })

    const classesOf = async (spellId: number) => (await db.select().from(schema.spellClasses).where(eq(schema.spellClasses.spellId, spellId)))
      .map((link: { classId: number }) => link.classId).sort((a: number, b: number) => a - b)
    expect(await classesOf(spell.id)).toEqual([PUBLIC.class, cls.id].sort((a, b) => a - b))
    expect(await classesOf(PUBLIC.spell)).toEqual([cls.id])
    expect((await db.select().from(schema.spellSubclasses)).length).toBe(2)

    // The shared effect is linked, not copied.
    const darkvision = await db.select().from(schema.effects).where(eq(schema.effects.type, 'darkvision'))
    expect(darkvision).toHaveLength(1)
    expect((await db.select().from(schema.featureEffects).where(eq(schema.featureEffects.effectId, darkvision[0].id))).length).toBe(2)
    expect(passive.maxUsesFormula).toEqual({ op: 'var', name: 'prof_bonus' })
    expect((await db.select().from(schema.progression)).length).toBe(3)
  })

  it('recharger les mêmes fichiers ne change rien, même la révision', async () => {
    await load(createPack())
    const before = await dumpContent(client)
    const preview = await getPreview(createPack())
    expect(preview).toMatchObject({ hasChanges: false, removals: 0, pack: { revision: 1 } })
    expect((await load(createPack())).status).toBe('unchanged')
    expect(await dumpContent(client)).toEqual(before)
  })

  it('l\'aperçu n\'écrit rien', async () => {
    const before = await dumpContent(client)
    await getPreview(createPack())
    expect(await dumpContent(client)).toEqual(before)
  })
})

describe('modification', () => {
  it('renommer garde les identifiants et les fiches', async () => {
    await load(createPack())
    await grantAccess()
    const cls = await findRow(schema.classes, 'fake-class')
    const spell = await findRow(schema.spells, 'second-spell')
    await createSheet({ classId: cls.id, spellIds: [spell.id] })
    const sheets = await dumpSheets(client)

    const renamed = createPack((content) => {
      content.classes[0]!.name = 'Nouveau nom'
      content.subclasses[1]!.spellRules!.casting!.listClassName = 'Nouveau nom'
      content.spells.find(s => s.key === 'second-spell')!.name = 'Sort renommé'
      content.features.find(f => f.key === 'passive')!.name = 'Capacité renommée'
    })
    expect((await getPreview(renamed)).changes.sections.classes).toEqual({ added: [], changed: [{ key: 'fake-class', fields: ['name'] }], removed: [] })
    expect((await load(renamed)).status).toBe('loaded')

    expect(await findRow(schema.classes, 'fake-class')).toMatchObject({ id: cls.id, name: 'Nouveau nom' })
    expect(await findRow(schema.spells, 'second-spell')).toMatchObject({ id: spell.id, name: 'Sort renommé' })
    expect(await dumpSheets(client)).toEqual(sheets)
  })

  it('retire un effet, un lien et une option sans toucher aux lignes partagées', async () => {
    await load(createPack())
    const effects = await db.select().from(schema.effects)
    const publicLinks = await db.select().from(schema.featureEffects).where(eq(schema.featureEffects.featureId, PUBLIC.feature))

    const edited = createPack((content) => {
      content.features.find(f => f.key === 'passive')!.effects = [{ type: 'darkvision', value: { range: 36 } }]
      content.classes[0]!.publicSpells = []
      content.spells[0]!.classes = [{ key: 'fake-class' }]
      content.subclasses[0]!.publicSpells = []
      content.features.find(f => f.key === 'class-skills')!.choices[0]!.count = { op: 'fixed', value: 3 }
    })
    const preview = await getPreview(edited)
    expect(preview.removals).toBe(0)
    expect(preview.changes.effects).toEqual({ added: ['passive: darkvision'], removed: ['passive: darkvision'] })
    expect(preview.changes.spellLinks.removed.sort()).toEqual([
      'Autre sort public → fake-subclass', 'Sort public → fake-class', 'homonym-spell → Classe publique',
    ])
    expect(preview.changes.choices.changed).toEqual(['class-skills/skill'])
    expect((await load(edited)).status).toBe('loaded')

    expect((await db.select().from(schema.effects)).slice(0, effects.length)).toEqual(effects)
    expect(await db.select().from(schema.featureEffects).where(eq(schema.featureEffects.featureId, PUBLIC.feature))).toEqual(publicLinks)
    expect((await db.select().from(schema.spellClasses).where(eq(schema.spellClasses.spellId, PUBLIC.spell))).length).toBe(0)
    expect((await getPreview(edited)).hasChanges).toBe(false)
  })

  it.each<[string, (content: PackContent) => void, string]>([
    ['la classe d\'une sous-classe', c => c.subclasses[1]!.class = { publicName: 'Classe publique' }, 'class'],
    ['l\'espèce d\'une lignée', c => c.lineages[0]!.species = { publicName: 'Espèce publique' }, 'species'],
    ['le propriétaire d\'une capacité', (c) => {
      const feature = c.features.find(f => f.key === 'later-passive')!
      Object.assign(feature, { owner: { type: 'class', key: 'second-class' } })
      c.classes.push({ ...c.classes[0]!, key: 'second-class', name: 'Deuxième classe' })
      c.features.push(createFeature({ key: 'second-proficiencies', featureType: 'proficiency_grant', owner: { type: 'class', key: 'second-class' } }))
    }, 'owner'],
    ['l\'espèce d\'un trait', (c) => {
      c.species.push({ ...c.species[0]!, key: 'second-species' })
      c.features.find(f => f.key === 'species-trait')!.owner = { type: 'species', key: 'second-species' }
    }, 'owner'],
    ['le type d\'une capacité', c => Object.assign(c.features.find(f => f.key === 'later-passive')!, { featureType: 'choice_carrier' }), 'featureType'],
  ])('refuse de changer %s', async (_, edit, field) => {
    await load(createPack())
    const before = await dumpContent(client)
    const result = await previewContentPack(db, createPack(edit))
    expect(result).toMatchObject({ status: 'invalid' })
    expect(result.status === 'invalid' && result.issues.map(issue => issue.path.at(-1))).toContain(field)
    expect(await dumpContent(client)).toEqual(before)
  })
})

describe('retrait', () => {
  const withoutUnused = () => createPack((content) => {
    removeByKey(content.features, 'later-passive', 'fake-feat')
    removeByKey(content.spells, 'second-spell')
    removeByKey(content.items, 'fake-item')
    content.features.find(f => f.key === 'class-skills')!.choices = []
  })

  it('demande --allow-removals, puis retire les lignes et leurs liens', async () => {
    await load(createPack())
    const before = await dumpContent(client)
    expect((await getPreview(withoutUnused())).removals).toBe(5)
    expect((await load(withoutUnused())).status).toBe('removalsNotAllowed')
    expect(await dumpContent(client)).toEqual(before)

    expect((await load(withoutUnused(), { allowRemovals: true })).status).toBe('loaded')
    for (const [table, key] of [[schema.features, 'later-passive'], [schema.spells, 'second-spell'], [schema.items, 'fake-item']] as const) {
      expect(await findRow(table, key)).toBeUndefined()
    }
    expect((await db.select().from(schema.progression)).length).toBe(2)
    expect((await getPreview(withoutUnused())).hasChanges).toBe(false)
  })

  it('retire une classe entière que personne n\'utilise', async () => {
    await load(createPack())
    const packId = await getPackId()
    const outside = await dumpOutsidePack(client, packId)
    const smaller = createPack((content) => {
      content.classes = []
      content.subclasses = []
      content.features = content.features.filter(f => f.owner?.type !== 'class' && f.owner?.type !== 'subclass')
      content.spells.forEach((spell) => {
        spell.classes = []
        spell.subclasses = []
      })
    })
    expect((await load(smaller, { allowRemovals: true })).status).toBe('loaded')
    expect((await db.select().from(schema.classes).where(eq(schema.classes.packId, packId))).length).toBe(0)
    expect((await db.select().from(schema.features).where(and(isNull(schema.features.classId), eq(schema.features.name, 'Capacité passive')))).length).toBe(0)
    expect(await dumpOutsidePack(client, packId)).toEqual(outside)
  })

  const useOnSheet = {
    'une classe jouée': {
      use: async () => void await createSheet({ classId: (await findRow(schema.classes, 'fake-class')).id }),
      remove: (c: PackContent) => {
        removeByKey(c.subclasses, 'caster-subclass', 'fake-subclass')
        c.classes = []
        c.features = c.features.filter(f => f.owner?.type !== 'class' && f.owner?.type !== 'subclass')
        c.spells.forEach((spell) => {
          spell.classes = []
          spell.subclasses = []
        })
      },
      kind: 'classes',
    },
    'une sous-classe': {
      use: async () => {
        const id = await createSheet()
        await db.insert(schema.characterClasses).values({
          characterSheetId: id, classId: PUBLIC.martial, level: 3, subclassId: (await findRow(schema.subclasses, 'caster-subclass')).id,
        })
      },
      remove: (c: PackContent) => removeByKey(c.subclasses, 'caster-subclass'),
      kind: 'subclasses',
    },
    'une espèce': {
      use: async () => {
        const id = await createSheet()
        await db.update(schema.characterSheets).set({ speciesId: (await findRow(schema.characterSpecies, 'fake-species')).id }).where(eq(schema.characterSheets.id, id))
      },
      remove: (c: PackContent) => {
        c.species = []
        c.lineages = []
        removeByKey(c.features, 'species-trait', 'lineage-trait')
      },
      kind: 'species',
    },
    'un trait d\'espèce, qui n\'est pas stocké': {
      use: async () => {
        const id = await createSheet()
        await db.update(schema.characterSheets).set({ speciesId: (await findRow(schema.characterSpecies, 'fake-species')).id }).where(eq(schema.characterSheets.id, id))
      },
      remove: (c: PackContent) => removeByKey(c.features, 'species-trait'),
      kind: 'features',
    },
    'une lignée et son trait': {
      use: async () => {
        const id = await createSheet()
        const trait = await findRow(schema.features, 'species-trait')
        const [progression] = await db.select().from(schema.progression).where(eq(schema.progression.featureId, trait.id))
        await db.insert(schema.characterChoices).values({
          characterSheetId: id, progressionId: progression.id, selectedLineageId: (await findRow(schema.speciesLineages, 'fake-lineage')).id,
        })
      },
      remove: (c: PackContent) => {
        c.lineages = []
        removeByKey(c.features, 'lineage-trait')
      },
      kind: 'lineages',
    },
    'un historique': {
      use: async () => {
        const id = await createSheet()
        await db.update(schema.characterSheets).set({ backgroundId: (await findRow(schema.backgrounds, 'fake-background')).id }).where(eq(schema.characterSheets.id, id))
      },
      remove: (c: PackContent) => {
        c.backgrounds = []
        removeByKey(c.features, 'background-proficiencies')
      },
      kind: 'backgrounds',
    },
    'les maîtrises d\'un historique, qui ne sont pas stockées': {
      use: async () => {
        const id = await createSheet()
        await db.update(schema.characterSheets).set({ backgroundId: (await findRow(schema.backgrounds, 'fake-background')).id }).where(eq(schema.characterSheets.id, id))
      },
      remove: (c: PackContent) => removeByKey(c.features, 'background-proficiencies'),
      kind: 'features',
    },
    'un don': {
      use: async () => void await db.insert(schema.characterFeatures).values({
        characterSheetId: await createSheet(), featureId: (await findRow(schema.features, 'fake-feat')).id,
      }),
      remove: (c: PackContent) => removeByKey(c.features, 'fake-feat'),
      kind: 'features',
    },
    'une capacité de classe, même effacée de la fiche': {
      use: async () => {
        await createSheet({ classId: (await findRow(schema.classes, 'fake-class')).id })
        await db.delete(schema.characterFeatures)
      },
      remove: (c: PackContent) => removeByKey(c.features, 'passive'),
      kind: 'features',
    },
    'un sort connu': {
      use: async () => void await createSheet({
        classId: (await findRow(schema.classes, 'fake-class')).id, spellIds: [(await findRow(schema.spells, 'second-spell')).id],
      }),
      remove: (c: PackContent) => removeByKey(c.spells, 'second-spell'),
      kind: 'spells',
    },
    'un sort de concentration': {
      use: async () => {
        const id = await createSheet()
        await db.update(schema.characterSheets).set({ concentratingSpellId: (await findRow(schema.spells, 'second-spell')).id }).where(eq(schema.characterSheets.id, id))
      },
      remove: (c: PackContent) => removeByKey(c.spells, 'second-spell'),
      kind: 'spells',
    },
    'un sort suivi dans les effets temporaires': {
      use: async () => {
        const id = await createSheet()
        const spellId = (await findRow(schema.spells, 'second-spell')).id
        await db.update(schema.characterSheets).set({ temporaryEffects: [{ id: 1, name: 'x', active: true, effects: [], spellId }] }).where(eq(schema.characterSheets.id, id))
      },
      remove: (c: PackContent) => removeByKey(c.spells, 'second-spell'),
      kind: 'spells',
    },
    'un sort choisi avec un don': {
      use: async () => void await db.insert(schema.characterFeatures).values({
        characterSheetId: await createSheet(), featureId: PUBLIC.feature + 1, choices: { spellId: (await findRow(schema.spells, 'second-spell')).id },
      }),
      remove: (c: PackContent) => removeByKey(c.spells, 'second-spell'),
      kind: 'spells',
    },
    'un sort donné par son nom': {
      use: async () => {
        const id = await createSheet()
        await db.insert(schema.characterClasses).values({
          characterSheetId: id,
          classId: (await findRow(schema.classes, 'fake-class')).id,
          level: 2,
          subclassId: (await findRow(schema.subclasses, 'fake-subclass')).id,
        })
      },
      remove: (c: PackContent) => {
        removeByKey(c.spells, 'granted-spell')
        c.features.find(f => f.key === 'subclass-feature')!.effects = []
      },
      kind: 'spells',
    },
    'un objet': {
      use: async () => void await db.insert(schema.characterInventory).values({
        characterSheetId: await createSheet(), itemId: (await findRow(schema.items, 'fake-item')).id,
      }),
      remove: (c: PackContent) => removeByKey(c.items, 'fake-item'),
      kind: 'items',
    },
    'un point de choix auquel une fiche a répondu': {
      use: async () => {
        const carrier = await findRow(schema.features, 'class-skills')
        const [progression] = await db.select().from(schema.progression).where(eq(schema.progression.featureId, carrier.id))
        await db.insert(schema.characterChoices).values({ characterSheetId: await createSheet(), progressionId: progression.id, selectedValue: 'arcana' })
      },
      remove: (c: PackContent) => c.features.find(f => f.key === 'class-skills')!.choices = [],
      kind: 'choices',
    },
  }

  describe.each(Object.entries(useOnSheet))('%s', (_, { use, remove, kind }) => {
    const prepareUse = async () => {
      await db.insert(schema.features).values({ id: PUBLIC.feature + 1, name: 'Don public', featureType: 'feat' })
      await load(createPack())
      await grantAccess()
    }

    it('ne se retire pas, même avec --allow-removals', async () => {
      await prepareUse()
      await use()
      const before = { content: await dumpContent(client), sheets: await dumpSheets(client) }
      const result = await load(createPack(remove), { allowRemovals: true })
      expect(result.status).toBe('inUse')
      expect((await getPreview(createPack(remove))).inUse).toContainEqual(expect.objectContaining({ kind, sheets: 1 }))
      expect({ content: await dumpContent(client), sheets: await dumpSheets(client) }).toEqual(before)
    })

    it('ne se retire pas si une fiche commence à l\'utiliser juste avant l\'écriture', async () => {
      await prepareUse()
      const edited = createPack(remove)
      const { digest, inUse } = await getPreview(edited)
      expect(inUse).toEqual([])
      let before
      const racing = new Proxy(db, {
        get: (target, prop) => prop !== 'batch'
          ? Reflect.get(target, prop)
          : async (statements: unknown[]) => {
            await use()
            before = { content: await dumpContent(client), sheets: await dumpSheets(client) }
            return target.batch(statements)
          },
      })
      const result = await loadContentPack(racing, edited, { digest, createPack: false, allowRemovals: true })
      expect(result.status).toBe('conflict')
      expect({ content: await dumpContent(client), sheets: await dumpSheets(client) }).toEqual(before)
    })
  })

  it('une capacité d\'un niveau pas encore atteint peut être retirée', async () => {
    await load(createPack())
    await grantAccess()
    await createSheet({ classId: (await findRow(schema.classes, 'fake-class')).id })
    const edited = createPack(content => removeByKey(content.features, 'later-passive'))
    expect((await load(edited, { allowRemovals: true })).status).toBe('loaded')
  })
})

describe('paquet refusé : rien n\'est écrit', () => {
  const invalid: [string, (pack: ContentPackInput) => unknown][] = [
    ['null', () => null],
    ['un champ inconnu', pack => ({ ...pack, extra: true })],
    ['un identifiant glissé dans une classe', (pack) => {
      Object.assign(pack.content.classes[0]!, { id: PUBLIC.class })
    }],
    ['un pack_id glissé dans un sort', (pack) => {
      Object.assign(pack.content.spells[0]!, { packId: null })
    }],
    ['une autre version du format', pack => ({ ...pack, formatVersion: 1 })],
    ['un nombre d\'éléments différent', (pack) => {
      pack.counts.spells++
    }],
    ['un fichier manquant (une section vide)', (pack) => {
      pack.content.items = []
    }],
    ['un paquet vide', (pack) => {
      for (const section of Object.keys(pack.content) as (keyof PackContent)[]) {
        pack.content[section] = []
        pack.counts[section] = 0
      }
    }],
  ]
  const invalidContent: [string, (content: PackContent) => void][] = [
    ['une clé en double', c => c.spells[1]!.key = c.spells[0]!.key],
    ['un nom de sort en double', c => c.spells[1]!.name = c.spells[0]!.name],
    ['un lien en double', c => c.spells[0]!.classes.push({ key: 'fake-class' })],
    ['un effet en double', c => c.items[0]!.effects.push(c.items[0]!.effects[0]!)],
    ['deux choix du même type', c => c.features[1]!.choices.push(c.features[1]!.choices[0]!)],
    ['un parent absent', c => c.features[3]!.owner = { type: 'class', key: 'missing' }],
    ['une clé d\'un autre paquet', c => c.spells[0]!.classes = [{ key: 'other-class' }]],
    ['une classe d\'un autre paquet, par son nom', c => c.subclasses[1]!.class = { publicName: 'Classe d\'un autre paquet' }],
    ['un sort d\'un autre paquet, par son nom', c => c.classes[0]!.publicSpells = ['Sort d\'un autre paquet']],
    ['une classe d\'une autre édition', c => c.subclasses[1]!.class = { publicName: 'Classe 5.5' }],
    ['un sort d\'une autre édition', c => c.classes[0]!.publicSpells = ['Sort 5.5']],
    ['un sort donné introuvable', c => c.features[3]!.effects = [{ type: 'always_prepared_spell', value: { spellName: 'Absent', unlockLevel: 1 } }]],
    ['un sort donné d\'un autre paquet', c => c.items[0]!.effects = [{ type: 'spell_grant', value: { level: 1, spellcastingAbility: 'wis', spellName: 'Sort d\'un autre paquet', countPerLongRest: 1, slotUse: 'none' } }]],
    ['un sort donné introuvable dans une capacité active', c => c.features[3]!.meta = { whileActive: [{ type: 'always_prepared_spell', value: { spellName: 'Absent', unlockLevel: 1 } }] }],
    ['un sort prérequis introuvable', c => c.features.at(-1)!.prerequisites = { requiredSpellName: 'Absent' }],
    ['une manifestation prérequise introuvable', c => c.features.at(-1)!.prerequisites = { requiredInvocationName: 'Absente' }],
    ['une école inconnue', c => c.spells[0]!.school = 'Absente'],
    ['une école inconnue dans une sous-classe', c => c.subclasses[1]!.spellRules!.casting!.schools = ['Absente']],
    ['une liste de classe inconnue', c => c.subclasses[1]!.spellRules!.casting!.listClassName = 'Classe d\'un autre paquet'],
    ['une classe lanceuse sans règles', c => c.classes[0]!.spellRules = null],
    ['une classe lanceuse sans caractéristique', c => c.classes[0]!.spellcastingAbility = null],
    ['des règles sur une classe qui n\'incante pas', c => c.classes[0]!.spellcastingType = 'none'],
    ['une sous-classe lanceuse sans caractéristique', c => c.subclasses[1]!.spellcastingAbility = null],
    ['une sous-classe lanceuse dans une classe qui incante', c => c.subclasses[1]!.class = { key: 'fake-class' }],
    ['un gain avant la sous-classe', c => c.subclasses[0]!.spellRules = { casting: null, extraSpells: [{ level: 1, count: 1 }] }],
    ['un gain avant la sous-classe d\'une classe publique', c => c.subclasses[1]!.spellRules!.extraSpells = [{ level: 2, count: 1 }]],
    ['une classe sans maîtrises', c => removeByKey(c.features, 'class-proficiencies')],
    ['des sous-classes sans choix de sous-classe', c => removeByKey(c.features, 'subclass-choice')],
    ['un choix de sous-classe au mauvais niveau', c => c.features[2]!.levelRequired = 3],
    ['une capacité de classe sans niveau', c => c.features[3]!.levelRequired = null],
    ['une capacité sans propriétaire ni groupe', c => c.features[3]!.owner = null],
    ['un choix que l\'application ne gère pas', c => c.features[1]!.choices[0]!.kind = 'weapon_mastery'],
    ['le groupe d\'un autre choix', c => c.features[1]!.choices = [{ kind: 'metamagic', count: { op: 'fixed', value: 1 }, optionSource: { type: 'feature_group', group: 'maneuver' }, replaceable: false }]],
    ['une durée sans nombre', c => c.spells[0]!.durationValue = null],
    ['une composante matérielle sans texte', c => c.spells[0]!.components = ['V', 'M']],
    ['des dégâts à un niveau impossible', c => c.spells[1]!.damages = [{ damage_type: 'fire', damage_at_slot_level: { 10: '1d6' } }]],
    ['un effet que rien ne lit', c => c.items[0]!.effects = [{ type: 'other', value: {} }]],
    ['une propriété d\'objet inconnue', c => Object.assign(c.items[0]!.properties, { extra: true })],
    ['une table à lancer', c => Object.assign(c.features[3]!, { rollTable: 'confusion' })],
  ]

  const cases = [
    ...invalid,
    ...invalidContent.map(([name, edit]): [string, (pack: ContentPackInput) => unknown] => [name, (pack) => {
      edit(pack.content)
      for (const section of Object.keys(pack.counts) as (keyof PackContent)[]) pack.counts[section] = pack.content[section].length
    }]),
  ]

  it.each(cases)('%s', async (_, edit) => {
    for (const isLoaded of [false, true]) {
      if (isLoaded) expect((await load(createPack())).status).toBe('loaded')
      const before = await dumpContent(client)
      const pack = createPack()
      const payload = edit(pack) ?? (edit === invalid[0]![1] ? null : pack)
      const result = await loadContentPack(db, payload, { digest: '', createPack: true, allowRemovals: true })
      expect(result.status).toBe('invalid')
      expect(await dumpContent(client)).toEqual(before)
    }
  })

  it('un paquet dont des lignes n\'ont pas de clé n\'est pas modifié', async () => {
    await load(createPack())
    await db.insert(schema.spells).values({ name: 'Ajouté à la main', level: 1, castingTime: 'x', range: 0, duration: 'x', schoolId: EVOCATION, packId: await getPackId() })
    expect(await previewContentPack(db, createPack())).toMatchObject({ status: 'invalid' })
  })

  it('les erreurs disent où, sans répéter les valeurs du paquet', async () => {
    const secret = 'Texte confidentiel'
    const result = await previewContentPack(db, createPack((content) => {
      content.spells[1]!.level = secret as never
      content.spells[2]!.durationUnit = secret as never
      content.features[0]!.effects = [{ type: secret, value: secret } as never]
      content.items[0]!.itemType = secret as never
    }))
    expect(result).toMatchObject({ status: 'invalid' })
    expect(result.status === 'invalid' && result.issues.map(issue => issue.path.join('.'))).toEqual(expect.arrayContaining([
      'content.spells.1.level', 'content.spells.2.durationUnit', 'content.features.0.effects.0.type', 'content.items.0.itemType',
    ]))
    expect(JSON.stringify(result)).not.toContain(secret)
  })
})

describe('interruption et concurrence', () => {
  const update = () => createPack((content) => {
    content.classes[0]!.hitDice = '1d12'
    content.features.find(f => f.key === 'passive')!.effects = [{ type: 'darkvision', value: { range: 36 } }]
    content.spells.push(createSpell({ key: 'new-spell' }))
    removeByKey(content.items, 'fake-item')
  })

  it.each([
    ['premier chargement', false, createPack],
    ['mise à jour', true, update],
  ])('%s : une coupure à n\'importe quelle instruction n\'écrit rien, puis le chargement reprend', async (_, isLoaded, getPack) => {
    if (isLoaded) await load(createPack())
    const before = await dumpContent(client)
    const { digest } = await getPreview(getPack())
    const options = { digest, createPack: true, allowRemovals: true }

    let length = 1
    for (let position = 0; position <= length; position++) {
      const failing = new Proxy(db, {
        get: (target, prop) => prop !== 'batch'
          ? Reflect.get(target, prop)
          : (statements: unknown[]) => {
              length = statements.length
              return target.batch([...statements.slice(0, position), target.run(sql`INSERT INTO missing_table VALUES (1)`), ...statements.slice(position)])
            },
      })
      expect(await loadContentPack(failing, getPack(), options)).toEqual({ status: 'failed' })
    }
    expect(length).toBeGreaterThan(5)
    expect(await dumpContent(client)).toEqual(before)

    expect((await loadContentPack(db, getPack(), options)).status).toBe('loaded')
    expect((await getPreview(getPack())).hasChanges).toBe(false)
  })

  it('une réponse perdue après l\'écriture : le rechargement ne change rien', async () => {
    const { digest } = await getPreview(createPack())
    const lossy = new Proxy(db, {
      get: (target, prop) => prop !== 'batch'
        ? Reflect.get(target, prop)
        : async (statements: unknown[]) => {
          await target.batch(statements)
          throw new Error('network lost')
        },
    })
    expect((await loadContentPack(lossy, createPack(), { digest, createPack: true, allowRemovals: false })).status).toBe('conflict')
    expect(await getPreview(createPack())).toMatchObject({ hasChanges: false, pack: { revision: 1 } })
  })

  it.each([
    ['création', false],
    ['mise à jour', true],
  ])('deux chargements en même temps (%s) : un seul écrit', async (_, isLoaded) => {
    if (isLoaded) await load(createPack())
    const first = createPack(content => content.spells.push(createSpell({ key: 'first' })))
    const second = createPack(content => content.spells.push(createSpell({ key: 'second' })))
    const options = { createPack: true, allowRemovals: true }
    const { digest: secondDigest } = await getPreview(second)

    // The other load commits between the checks and the batch of this one.
    const racing = new Proxy(db, {
      get: (target, prop) => prop !== 'batch'
        ? Reflect.get(target, prop)
        : async (statements: unknown[]) => {
          expect((await load(first)).status).toBe('loaded')
          return target.batch(statements)
        },
    })
    expect((await loadContentPack(racing, second, { digest: secondDigest, ...options })).status).toBe('conflict')
    expect(await findRow(schema.spells, 'first')).toBeDefined()
    expect(await findRow(schema.spells, 'second')).toBeUndefined()
    expect((await getPreview(first)).hasChanges).toBe(false)
  })

  it('refuse le code d\'un autre aperçu', async () => {
    const { digest } = await getPreview(createPack())
    const before = await dumpContent(client)
    for (const [pack, code] of [[update(), digest], [createPack(), ''], [createPack(), '0'.repeat(64)]] as const) {
      expect((await loadContentPack(db, pack, { digest: code, createPack: true, allowRemovals: true })).status).toBe('conflict')
    }
    expect(await dumpContent(client)).toEqual(before)
  })
})

describe('contenu public et autres paquets', () => {
  it('ne modifie aucune autre ligne, même avec le même nom ou la même clé', async () => {
    const outside = await dumpOutsidePack(client, -1)
    await load(createPack())
    const packId = await getPackId()
    expect(await dumpOutsidePack(client, packId)).toEqual(outside)
    await load(createPack((content) => {
      content.classes[0]!.hitDice = '1d12'
      content.spells[0]!.level = 3
      removeByKey(content.items, 'fake-item')
    }), { allowRemovals: true })
    expect(await dumpOutsidePack(client, packId)).toEqual(outside)
  })

  it('les seeds publics ne modifient pas le contenu chargé', async () => {
    await load(createPack())
    const packId = await getPackId()
    const dumpPack = async () => {
      const dump: Record<string, unknown[]> = {}
      for (const table of ['classes', 'subclasses', 'features', 'spells', 'items', 'character_species', 'species_lineages', 'backgrounds']) {
        dump[table] = (await client.execute({ sql: `SELECT * FROM ${table} WHERE pack_id = ? ORDER BY id`, args: [packId] })).rows.map(row => ({ ...row }))
      }
      return { dump, links: (await getPreview(createPack())).hasChanges }
    }
    const before = await dumpPack()
    const plain = drizzle(client, { schema, casing: 'snake_case' })
    database.current = plain
    const seeds = await import('../../server/db/seeds')
    for (const name of ['damageTypes', 'magicSchools', 'rollTables', 'classes', 'characterSpecies', 'backgrounds', 'barde', 'spells', 'items', 'feats'] as const) {
      const seed = (seeds as unknown as Record<string, () => Promise<unknown>>)[name]
      expect(seed, name).toBeTypeOf('function')
      await seed!()
    }
    expect(await dumpPack()).toEqual(before)
  })

  it.each([false, true])('le catalogue public ne montre rien de privé (contenu étendu : %s)', async (extended) => {
    const getPublic = async () => JSON.stringify([
      await loadClasses(db, '5', extended), await loadClassFeatures(db), await loadSubclasses(db, HOMONYM_CLASS, '5', extended),
      await loadSubclasses(db, 'Classe sans magie', '5', extended), await loadSpecies(db, '5', extended), await loadFeats(db, '5', extended),
      await loadInvocations(db, '5', extended), await loadBackgrounds(db, undefined, '5', extended), await buildCatalog(db, { extended }),
      await loadSpells(db, { extended }), await loadSpells(db, { className: 'Classe publique', extended }),
      await loadSpells(db, { className: HOMONYM_CLASS, subclassId: 1, extended }),
    ])
    const before = await getPublic()
    await load(createPack())
    expect(await getPublic()).toBe(before)
  })
})

describe('personnages', () => {
  beforeEach(async () => void await load(createPack()))

  it('création et montée de niveau avec l\'accès, selon les règles chargées', async () => {
    await grantAccess()
    const classId = (await findRow(schema.classes, 'fake-class')).id
    const [homonym, second, subclassSpell] = await Promise.all(['homonym-spell', 'second-spell', 'subclass-spell']
      .map(async key => (await findRow(schema.spells, key)).id as number))

    await expect(createSheet({ classId, spellIds: [homonym, second, PUBLIC.spell] })).rejects.toThrow(/Trop de sorts/)
    await expect(createSheet({ classId, spellIds: [subclassSpell] })).rejects.toThrow(/liste de la classe/)
    const id = await createSheet({ classId, spellIds: [homonym, PUBLIC.spell] })

    const subclassId = (await findRow(schema.subclasses, 'fake-subclass')).id
    await characterLevelUp(db, id, levelUpSchema.parse({ classId, isMulticlass: false, hpDie: 5, subclassId, newSpellIds: [subclassSpell] }))
    const sheet = await loadCharacterSheet(db, id)
    const featureIds = sheet.features.map((feature: { featureId: number }) => feature.featureId)
    expect(featureIds).toContain((await findRow(schema.features, 'passive')).id)
    expect(featureIds).toContain((await findRow(schema.features, 'subclass-feature')).id)
    expect((await loadAlwaysPreparedSpells(db, id)).map(spell => spell.spellId)).toEqual([(await findRow(schema.spells, 'granted-spell')).id])
  })

  it('sans accès, ou après son retrait : plus rien de nouveau, mais la fiche reste lisible', async () => {
    const classId = (await findRow(schema.classes, 'fake-class')).id
    await expect(createSheet({ classId })).rejects.toThrow(/introuvable/)
    await grantAccess()
    await expect(createSheet({ classId }, STRANGER)).rejects.toThrow(/introuvable/)

    const id = await createSheet({ classId })
    await db.delete(schema.contentPackUsers)
    await expect(characterLevelUp(db, id, levelUpSchema.parse({ classId, isMulticlass: false, hpDie: 5 }))).rejects.toThrow()
    expect((await loadCharacterSheet(db, id)).classes).toHaveLength(1)
  })
})

describe('gros volume', () => {
  const MANY = 150
  const keys = (prefix: string) => Array.from({ length: MANY }, (_, i) => `${prefix}-${i}`)
  const createLargePack = (edit: (content: PackContent) => void = () => {}) => createPack((content) => {
    content.features.push(...keys('feature').map((key, i) => createFeature({ key, levelRequired: 3, effects: [{ type: 'darkvision', value: { range: i } }] })))
    content.spells.push(...keys('spell').map(key => createSpell({ key })))
    content.items.push(...keys('item').map(createItem))
    edit(content)
  })

  it('tient dans les limites de D1, au chargement, à la mise à jour et au retrait', async () => {
    const measure = async (pack: ContentPackInput) => {
      const { digest } = await getPreview(pack)
      Object.assign(usage, { queries: 0, batchStatements: 0 })
      expect((await loadContentPack(db, pack, { digest, createPack: true, allowRemovals: true })).status).toBe('loaded')
      expect(usage.queries).toBeLessThanOrEqual(D1_FREE_QUERIES)
      return { ...usage }
    }
    const first = await measure(createLargePack())
    const updated = await measure(createLargePack((content) => {
      for (const spell of content.spells) spell.level = 2
    }))
    const removed = await measure(createPack((content) => {
      for (const spell of content.spells) spell.level = 2
    }))
    expect(first.batchStatements).toBeGreaterThan(3 * MANY)
    expect(first.queries).toBeLessThan(40)
    expect(updated.queries).toBeLessThan(40)
    expect(removed.queries).toBeLessThan(40)
    expect((await getPreview(createPack((content) => {
      for (const spell of content.spells) spell.level = 2
    }))).hasChanges).toBe(false)
  })
})

describe('requêtes du pire cas', () => {
  it('un lot refusé avec des retraits de tous les types reste sous la limite de D1', async () => {
    await load(createPack())
    const edited = createPack((content) => {
      content.classes = []
      content.subclasses = []
      content.lineages = []
      content.backgrounds = []
      content.spells = []
      content.items = []
      content.features = content.features.filter(feature => feature.key === 'species-trait')
      content.features[0]!.choices = []
      content.species.push({ ...content.species[0]!, key: 'kept-species' })
    })
    const { digest, removals } = await getPreview(edited)
    expect(removals).toBeGreaterThan(15)
    const failing = new Proxy(db, {
      get: (target, prop) => prop !== 'batch'
        ? Reflect.get(target, prop)
        : (statements: unknown[]) => target.batch([...statements, target.run(sql`INSERT INTO missing_table VALUES (1)`)]),
    })
    Object.assign(usage, { queries: 0, batchStatements: 0 })
    expect((await loadContentPack(failing, edited, { digest, createPack: false, allowRemovals: true })).status).toBe('failed')
    // Every kind but the species, whose trait is kept to lose its choice: one more query before and after the batch.
    expect(usage.queries + 2).toBeLessThanOrEqual(D1_FREE_QUERIES)
  })
})

describe('migration 0190', () => {
  it('garde les lignes d\'une base existante, sans clé ni révision', async () => {
    const existing = createClient({ url: ':memory:' })
    await existing.execute('PRAGMA foreign_keys = ON')
    await replayMigrations(existing, { before: '0190_content_pack_keys.sql' })
    await existing.execute('INSERT INTO content_packs (id, key, name) VALUES (1, \'old\', \'Ancien\')')
    await existing.execute('INSERT INTO classes (id, name, hit_dice, pack_id) VALUES (900, \'A\', \'1d6\', 1), (901, \'B\', \'1d6\', 1), (902, \'C\', \'1d6\', NULL)')
    await applyMigration(existing, '0190_content_pack_keys.sql')

    const { rows } = await existing.execute('SELECT id, pack_id, content_key FROM classes WHERE id >= 900 ORDER BY id')
    expect(rows.map(row => [row.id, row.pack_id, row.content_key])).toEqual([[900, 1, null], [901, 1, null], [902, null, null]])
    expect((await existing.execute('SELECT revision FROM content_packs')).rows[0]!.revision).toBe(0)
  })

  it('refuse deux fois la même clé dans un paquet, pas dans deux paquets', async () => {
    await expect((async () => db.insert(schema.classes).values({ name: 'x', hitDice: '1d6', packId: OTHER_PACK, contentKey: 'other-class' }))()).rejects.toThrow()
    await db.insert(schema.contentPacks).values({ id: 51, key: 'third-pack', name: 'Troisième paquet' })
    await db.insert(schema.classes).values({ name: 'x', hitDice: '1d6', packId: 51, contentKey: 'other-class' })
  })
})
