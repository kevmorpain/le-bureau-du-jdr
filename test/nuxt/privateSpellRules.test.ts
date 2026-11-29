import { beforeEach, describe, expect, it } from 'vitest'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { eq } from 'drizzle-orm'
import * as schema from '../../server/db/schema'
import { loadClasses } from '../../server/utils/catalogSources'
import { createCharacter, createCharacterSchema } from '../../server/utils/characterCreate'
import { characterLevelUp, levelUpSchema } from '../../server/utils/characterLevelUp'
import { loadCharacterSheet } from '../../server/utils/characterSheetLoader'
import type { SpellRules, SubclassSpellRules } from '../../shared/rules/spellRules'
import { classSpellcasting } from '../fixtures/spellcasting'
import { replayMigrations } from '../fixtures/migrations'

// Made-up content only. These values match no class of the game on purpose: only the database can give them.

const MEMBER = 1
const STRANGER = 2
const PACK = 1
const CLASS = { private: 1, homonym: 2, wizard: 3, martial: 4, privateList: 5 }
const SUBCLASS = { generous: 10, casting: 11, publicCasting: 12 }
const FIRST_SPELL = 100
const FIRST_CANTRIP = 200
const spells = (count: number, from = 0) => Array.from({ length: count }, (_, i) => FIRST_SPELL + from + i)
const cantrips = (count: number, from = 0) => Array.from({ length: count }, (_, i) => FIRST_CANTRIP + from + i)
// Outside every class list but the one of each test that uses them.
const UNLISTED = [300, 301, 302]
const PRIVATE_LIST_SPELL = 310

const growing = (first: number, step: number) => Array.from({ length: 20 }, (_, i) => first + step * i)

const privateRules: SpellRules = {
  learning: 'known',
  cantripsKnown: growing(1, 1),
  ritualCasting: 'prepared',
  spellsKnown: growing(7, 3),
  anyListSpells: [{ level: 2, count: 1 }],
}
const homonymRules: SpellRules = { ...privateRules, cantripsKnown: growing(0, 0), spellsKnown: growing(1, 1), anyListSpells: [] }
const castingRules = (listClassName: string): SubclassSpellRules => ({
  casting: {
    type: 'third',
    listClassName,
    schools: ['Evocation'],
    anySchoolSpells: [],
    rules: { learning: 'known', cantripsKnown: growing(0, 0), ritualCasting: 'none', spellsKnown: [0, 0, ...Array(18).fill(1)], anyListSpells: [] },
  },
  extraSpells: [],
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any

const create = (over: Record<string, unknown>, ownerId = MEMBER) => createCharacter(db, createCharacterSchema.parse({
  name: 'Test', hpBase: 8, classId: CLASS.private, level: 1, speciesId: 1,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, classSkills: [], spellIds: [],
  ...over,
}), ownerId)
const levelUp = (sheetId: number, over: Record<string, unknown> = {}) =>
  characterLevelUp(db, sheetId, levelUpSchema.parse({ classId: CLASS.private, isMulticlass: false, hpDie: 5, ...over }))
const countSpells = async (sheetId: number) =>
  (await db.select().from(schema.characterSpells).where(eq(schema.characterSpells.characterSheetId, sheetId))).length

beforeEach(async () => {
  const client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  db = drizzle(client, { schema, casing: 'snake_case' })

  await db.insert(schema.users).values([
    { id: MEMBER, provider: 'discord', providerUserId: 'member', name: 'Membre' },
    { id: STRANGER, provider: 'google', providerUserId: 'stranger', name: 'Inconnu' },
  ])
  await db.insert(schema.contentPacks).values({ id: PACK, key: 'fake', name: 'Paquet factice' })
  await db.insert(schema.contentPackUsers).values({ packId: PACK, userId: MEMBER })
  await db.insert(schema.abilityScores).values(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id })))
  await db.insert(schema.magicSchools).values({ id: 1, name: 'Evocation' })
  await db.insert(schema.characterSpecies).values({ id: 1, name: 'Espèce publique', size: 'M', speed: 9 })

  const caster = { hitDice: '1d8', spellcastingType: 'full', spellcastingAbility: 'int' }
  await db.insert(schema.classes).values([
    { id: CLASS.private, name: 'Classe factice', ...caster, subclassLevel: 1, spellRules: privateRules, packId: PACK },
    { id: CLASS.homonym, name: 'Barde', ...caster, spellRules: homonymRules, packId: PACK },
    { id: CLASS.wizard, name: 'Magicien', hitDice: '1d6', ...classSpellcasting('Magicien') },
    { id: CLASS.martial, name: 'Classe sans magie', hitDice: '1d10' },
    { id: CLASS.privateList, name: 'Magicien', ...caster, packId: PACK },
  ])
  await db.insert(schema.subclasses).values([
    { id: SUBCLASS.generous, classId: CLASS.private, name: 'Sous-classe généreuse', spellRules: { casting: null, extraSpells: [{ level: 1, count: 2 }] }, packId: PACK },
    { id: SUBCLASS.casting, classId: CLASS.martial, name: 'Sous-classe lanceuse', spellcastingAbility: 'wis', spellRules: castingRules('Magicien'), packId: PACK },
    { id: SUBCLASS.publicCasting, classId: CLASS.martial, name: 'Sous-classe lanceuse publique', spellcastingAbility: 'wis', spellRules: castingRules('Magicien') },
  ])

  const spell = (id: number, level: number) => ({ id, name: `Sort ${id}`, level, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: 1 })
  await db.insert(schema.spells).values([
    ...spells(12).map(id => spell(id, 1)), ...cantrips(5).map(id => spell(id, 0)),
    ...UNLISTED.map(id => spell(id, 1)), spell(PRIVATE_LIST_SPELL, 1),
  ])
  for (const classId of [CLASS.private, CLASS.homonym, CLASS.wizard]) {
    await db.insert(schema.spellClasses).values([...spells(12), ...cantrips(5)].map(spellId => ({ spellId, classId })))
  }
  await db.insert(schema.spellClasses).values({ spellId: PRIVATE_LIST_SPELL, classId: CLASS.privateList })
})

describe('classe privée d\'un nom inconnu du code', () => {
  it('à la création, suit ses propres nombres de sorts', async () => {
    const { id } = await create({ spellIds: [...cantrips(1), ...spells(7)] })
    expect(await countSpells(id)).toBe(8)
    await expect(create({ spellIds: spells(8) })).rejects.toThrow(/Trop de sorts \(8 pour 7/)
    await expect(create({ spellIds: cantrips(2) })).rejects.toThrow(/Trop de sorts mineurs \(2 pour 1/)
    await expect(create({ spellIds: [UNLISTED[0]] })).rejects.toThrow(/n'est pas dans la liste/)
  })

  it('à la montée de niveau aussi, sorts d\'une autre liste et remplacement compris', async () => {
    const { id } = await create({ spellIds: [...cantrips(1), ...spells(7)] })
    await expect(levelUp(id, { newSpellIds: spells(4, 7) })).rejects.toThrow(/Trop de sorts \(4 pour 3/)
    await expect(levelUp(id, { newCantripIds: cantrips(2, 1) })).rejects.toThrow(/Trop de sorts mineurs \(2 pour 1/)
    await expect(levelUp(id, { newSpellIds: UNLISTED.slice(0, 2) })).rejects.toThrow(/n'est pas dans la liste/)
    await levelUp(id, { newCantripIds: cantrips(1, 1), newSpellIds: [...spells(3, 7), UNLISTED[0]], replacedSpellId: FIRST_SPELL })
    expect(await countSpells(id)).toBe(12)
    await expect(levelUp(id, { newSpellIds: [UNLISTED[1]] })).rejects.toThrow(/n'est pas dans la liste/)
  })

  it('sa sous-classe donne ses sorts en plus', async () => {
    const input = { spellIds: [...spells(7), ...UNLISTED.slice(0, 2)] }
    await expect(create(input)).rejects.toThrow(/n'est pas dans la liste/)
    const { id } = await create({ ...input, subclassId: SUBCLASS.generous })
    expect(await countSpells(id)).toBe(9)
    await expect(create({ subclassId: SUBCLASS.generous, spellIds: [...spells(7), ...UNLISTED] })).rejects.toThrow(/n'est pas dans la liste/)
  })

  it('avant le niveau qui la donne, la sous-classe n\'ajoute aucun sort, à la création comme à la montée de niveau', async () => {
    await db.update(schema.classes).set({ subclassLevel: 3 }).where(eq(schema.classes.id, CLASS.private))
    const withSubclass = { subclassId: SUBCLASS.generous }
    await expect(create({ ...withSubclass, spellIds: spells(8) })).rejects.toThrow(/Trop de sorts \(8 pour 7/)

    await db.update(schema.subclasses).set({ spellRules: { casting: null, extraSpells: [{ level: 2, count: 1 }] } }).where(eq(schema.subclasses.id, SUBCLASS.generous))
    const { id } = await create({ ...withSubclass, spellIds: spells(7) })
    await expect(levelUp(id, { newSpellIds: spells(4, 7) })).rejects.toThrow(/Trop de sorts \(4 pour 3/)

    await db.update(schema.subclasses).set({ spellRules: { casting: null } }).where(eq(schema.subclasses.id, SUBCLASS.generous))
    expect(await levelUp(id, { replacedSpellId: FIRST_SPELL, newSpellIds: spells(4, 7) })).toMatchObject({ newLevel: 2 })
    await expect(levelUp(id, { newSpellIds: spells(1) })).rejects.toThrow(/absentes ou invalides/)
  })

  it('aucun emplacement avant le niveau de la sous-classe lanceuse', async () => {
    await db.update(schema.classes).set({ subclassLevel: 5 }).where(eq(schema.classes.id, CLASS.martial))
    const slotsOf = async (sheetId: number) =>
      (await db.select().from(schema.characterSpellSlots).where(eq(schema.characterSpellSlots.characterSheetId, sheetId))).length
    const { id } = await create({ classId: CLASS.martial, level: 3, hpBase: 22, subclassId: SUBCLASS.publicCasting })
    expect(await slotsOf(id)).toBe(0)
    await levelUp(id, { classId: CLASS.martial })
    expect(await slotsOf(id)).toBe(0)
    await levelUp(id, { classId: CLASS.martial })
    expect(await slotsOf(id)).toBe(1)
  })

  it('sans accès, la création, le multiclassage et la montée après un retrait sont refusés', async () => {
    await expect(create({ spellIds: spells(1) }, STRANGER)).rejects.toThrow(/Classe introuvable/)
    const { id: wizardId } = await create({ classId: CLASS.wizard, hpBase: 6 }, STRANGER)
    await expect(levelUp(wizardId, { isMulticlass: true, newSpellIds: spells(1) })).rejects.toThrow(/Classe introuvable/)

    const { id } = await create({})
    await db.delete(schema.contentPackUsers)
    await expect(levelUp(id, { newSpellIds: spells(1) })).rejects.toThrow(/Classe introuvable/)
  })

  it('n\'a aucun sort sans règles valides, mais peut être créée et monter de niveau', async () => {
    for (const spellRules of [null, { learning: 'known' }]) {
      await db.update(schema.classes).set({ spellRules }).where(eq(schema.classes.id, CLASS.private))
      await expect(create({ spellIds: spells(1) })).rejects.toThrow(/absentes ou invalides/)
      const { id } = await create({})
      await expect(levelUp(id, { newSpellIds: spells(1) })).rejects.toThrow(/absentes ou invalides/)
      expect(await levelUp(id)).toMatchObject({ newLevel: 2 })
    }
  })

  it('le serveur ignore les règles envoyées par le client', async () => {
    const generous = { ...privateRules, spellsKnown: growing(12, 0) }
    await expect(create({ spellIds: spells(12), spellRules: generous, class: { spellRules: generous } })).rejects.toThrow(/Trop de sorts \(12 pour 7/)
    const { id } = await create({})
    await expect(levelUp(id, { newSpellIds: spells(12), spellRules: generous })).rejects.toThrow(/Trop de sorts \(12 pour 3/)
  })
})

describe('homonymes et multiclassage', () => {
  it('une classe privée qui porte le nom d\'une classe publique suit ses propres règles', async () => {
    await expect(create({ classId: CLASS.homonym, spellIds: spells(2) })).rejects.toThrow(/Trop de sorts \(2 pour 1/)
    await create({ classId: CLASS.homonym, spellIds: spells(1) })
  })

  it('chaque classe suit ses règles à son propre niveau', async () => {
    const { id } = await create({ level: 2, spellIds: spells(1) })
    const join = { classId: CLASS.wizard, isMulticlass: true }
    await expect(levelUp(id, { ...join, newSpellIds: spells(7, 1) })).rejects.toThrow(/Trop de sorts \(7 pour 6/)
    await levelUp(id, { ...join, newCantripIds: cantrips(3), newSpellIds: spells(6, 1) })
    await expect(levelUp(id, { newSpellIds: spells(4, 7) })).rejects.toThrow(/Trop de sorts \(4 pour 3/)
    await levelUp(id, { newSpellIds: spells(3, 7) })
    await expect(levelUp(id, { classId: CLASS.wizard, replacedSpellId: FIRST_SPELL + 1, newSpellIds: spells(1, 11) })).rejects.toThrow(/ne remplace pas/)
  })
})

describe('sous-classe lanceuse', () => {
  const asMartial = (subclassId: number, spellIds: number[]) => create({ classId: CLASS.martial, level: 3, hpBase: 22, subclassId, spellIds })

  it('lit la liste de la classe de son paquet d\'abord, la publique sinon', async () => {
    const { id } = await asMartial(SUBCLASS.casting, [PRIVATE_LIST_SPELL])
    const slots = await db.select().from(schema.characterSpellSlots).where(eq(schema.characterSpellSlots.characterSheetId, id))
    expect(slots.map((s: { slotLevel: number, total: number }) => [s.slotLevel, s.total])).toEqual([[1, 2]])
    await expect(asMartial(SUBCLASS.casting, spells(1))).rejects.toThrow(/n'est pas dans la liste/)

    await db.delete(schema.spellClasses).where(eq(schema.spellClasses.classId, CLASS.privateList))
    await db.delete(schema.classes).where(eq(schema.classes.id, CLASS.privateList))
    expect(await countSpells((await asMartial(SUBCLASS.casting, spells(1))).id)).toBe(1)
  })

  it('une sous-classe publique ne lit jamais la liste d\'une classe privée', async () => {
    await asMartial(SUBCLASS.publicCasting, spells(1))
    await expect(asMartial(SUBCLASS.publicCasting, [PRIVATE_LIST_SPELL])).rejects.toThrow(/n'est pas dans la liste/)

    await db.update(schema.classes).set({ name: 'Autre classe' }).where(eq(schema.classes.id, CLASS.wizard))
    await expect(asMartial(SUBCLASS.publicCasting, [PRIVATE_LIST_SPELL])).rejects.toThrow(/liste de sorts de la sous-classe est introuvable/)
  })
})

describe('règles servies au client', () => {
  it('le catalogue public porte les règles publiques, jamais les privées', async () => {
    const classes = await loadClasses(db, '5', true)
    expect(classes.map(c => c.id).sort()).toEqual([CLASS.wizard, CLASS.martial])
    expect(classes.find(c => c.id === CLASS.wizard)!.spellRules).toEqual(classSpellcasting('Magicien').spellRules)
    expect(classes.flatMap(c => c.subclasses.map(s => s.id))).toEqual([SUBCLASS.publicCasting])
    expect(JSON.stringify(classes)).not.toContain(JSON.stringify(privateRules.spellsKnown))
  })

  it('la fiche porte les règles de ses classes et sous-classes', async () => {
    const { id } = await create({ subclassId: SUBCLASS.generous })
    const [owner] = (await loadCharacterSheet(db, id)).classes
    expect(owner.class.spellRules).toEqual(privateRules)
    expect(owner.subclass.spellRules).toEqual({ casting: null, extraSpells: [{ level: 1, count: 2 }] })
  })
})
