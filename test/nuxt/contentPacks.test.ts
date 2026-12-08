import { describe, it, expect, beforeEach } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { eq } from 'drizzle-orm'
import * as schema from '../../server/db/schema'
import { loadAlwaysPreparedSpells } from '../../server/utils/alwaysPreparedSpells'
import { buildCatalog } from '../../server/utils/catalog'
import {
  loadBackgrounds, loadClasses, loadClassFeatures, loadFeats, loadFeatureOptions, loadInvocations, loadRollTable, loadSpecies,
  loadSpeciesLineages, loadSpells, loadSubclasses,
} from '../../server/utils/catalogSources'
import { createCharacter, createCharacterSchema } from '../../server/utils/characterCreate'
import { characterLevelUp, levelUpSchema } from '../../server/utils/characterLevelUp'
import {
  getContentAccessError, getSheetContentError, getSheetUpdateError, loadSheetPackIds, loadUserPackIds, PUBLIC_ONLY,
} from '../../server/utils/contentPacks'
import { seedBackgroundProficiencies } from '../../server/db/seeds/lib/seedBackgroundProficiencies'
import { loadSheetGrantedSpells } from '../../server/utils/sheetGrantedSpells'
import { seedRollTables } from '../../server/db/seeds/lib/seedRollTables'
import { replayMigrations } from '../fixtures/migrations'

// Made-up content only: the real one never enters the repository.

const MEMBER = 1
const STRANGER = 2
const PACK = 1
const OTHER_PACK = 2

const PUBLIC_CLASS = 1
const PRIVATE_CLASS = 2
const PUBLIC_SUBCLASS = 10
const PRIVATE_SUBCLASS = 11
const PRIVATE_SUBCLASS_OF_PUBLIC_CLASS = 12
const PUBLIC_SPECIES = 1
const PRIVATE_SPECIES = 2
const PRIVATE_LINEAGE = 20
const PRIVATE_BACKGROUND = 30
const PRIVATE_ITEM = 900
const FEATURE = { publicPassive: 100, privatePassive: 101, strayPassive: 102, privateFeat: 103, privateOption: 104, choiceOwner: 105, publicChoiceOwner: 106, speciesTrait: 107, publicTrait: 108, domain: 109, privateInvocation: 110, lineageTrait: 111, lineageChoice: 112 }
const SPELL = { publicSpell: 200, privateSpell: 201, publicHomonym: 202, privateHomonym: 203, otherPackHomonym: 204 }
const HOMONYM = 'Sort homonyme'

let client: Client
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any

const revokeAccess = () => db.delete(schema.contentPackUsers).where(eq(schema.contentPackUsers.userId, MEMBER))

const createInput = (over: Record<string, unknown> = {}) => createCharacterSchema.parse({
  name: 'Test',
  hpBase: 8,
  classId: PUBLIC_CLASS,
  level: 1,
  speciesId: PUBLIC_SPECIES,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  classSkills: [],
  spellIds: [],
  ...over,
})

const levelUpInput = (over: Record<string, unknown> = {}) =>
  levelUpSchema.parse({ classId: PRIVATE_CLASS, isMulticlass: false, hpDie: 5, ...over })

const spellIdsOf = async (sheetId: number): Promise<number[]> =>
  (await db.select().from(schema.characterSpells).where(eq(schema.characterSpells.characterSheetId, sheetId)))
    .map((r: { spellId: number }) => r.spellId)

const grantedIdsOf = async (sheetId: number) => (await loadSheetGrantedSpells(db, sheetId)).map(spell => spell.spellId)

const featureIdsOf = async (sheetId: number): Promise<number[]> =>
  (await db.select().from(schema.characterFeatures).where(eq(schema.characterFeatures.characterSheetId, sheetId)))
    .map((r: { featureId: number }) => r.featureId)

const addEffect = async (featureId: number, type: string, value: unknown) => {
  const [effect] = await db.insert(schema.effects).values({ type, value }).returning()
  await db.insert(schema.featureEffects).values({ featureId, effectId: effect.id })
}

beforeEach(async () => {
  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  db = drizzle(client, { schema, casing: 'snake_case' })

  await db.insert(schema.users).values([
    { id: MEMBER, provider: 'discord', providerUserId: 'member', name: 'Membre' },
    { id: STRANGER, provider: 'google', providerUserId: 'stranger', name: 'Inconnu' },
  ])
  await db.insert(schema.contentPacks).values([
    { id: PACK, key: 'fake', name: 'Paquet factice' },
    { id: OTHER_PACK, key: 'other-fake', name: 'Autre paquet factice' },
  ])
  await db.insert(schema.contentPackUsers).values({ packId: PACK, userId: MEMBER })

  await db.insert(schema.abilityScores).values(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id })))
  await db.insert(schema.magicSchools).values({ id: 1, name: 'Evocation' })
  await db.insert(schema.characterSpecies).values([
    { id: PUBLIC_SPECIES, name: 'Espèce publique', size: 'M', speed: 9 },
    { id: PRIVATE_SPECIES, name: 'Espèce factice', size: 'M', speed: 9, packId: PACK },
  ])
  await db.insert(schema.speciesLineages).values({ id: PRIVATE_LINEAGE, speciesId: PUBLIC_SPECIES, name: 'Lignée factice', packId: PACK })
  await db.insert(schema.classes).values([
    { id: PUBLIC_CLASS, name: 'Occultiste', hitDice: '1d8', spellcastingType: 'none' },
    { id: PRIVATE_CLASS, name: 'Classe factice', hitDice: '1d8', spellcastingType: 'full', spellcastingAbility: 'int', spellRules: { learning: 'known', cantripsKnown: Array(20).fill(0), ritualCasting: 'none', spellsKnown: Array.from({ length: 20 }, (_, i) => i + 2), anyListSpells: [] }, packId: PACK },
  ])
  await db.insert(schema.subclasses).values([
    { id: PUBLIC_SUBCLASS, classId: PUBLIC_CLASS, name: 'Sous-classe publique' },
    { id: PRIVATE_SUBCLASS, classId: PRIVATE_CLASS, name: 'Sous-classe factice', packId: PACK },
    { id: PRIVATE_SUBCLASS_OF_PUBLIC_CLASS, classId: PUBLIC_CLASS, name: 'Sous-classe ajoutée', packId: PACK },
  ])
  await db.insert(schema.backgrounds).values({ id: PRIVATE_BACKGROUND, name: 'Historique factice', packId: PACK })
  await db.insert(schema.items).values({ id: PRIVATE_ITEM, name: 'Objet factice', itemType: 'equipment', properties: { category: 'divers' }, packId: PACK })

  await db.insert(schema.features).values([
    { id: FEATURE.publicPassive, name: 'Capacité publique', featureType: 'class_feature', classId: PUBLIC_CLASS, levelRequired: 1 },
    { id: FEATURE.privatePassive, name: 'Capacité factice', featureType: 'class_feature', classId: PRIVATE_CLASS, levelRequired: 1, packId: PACK },
    { id: FEATURE.strayPassive, name: 'Capacité ajoutée', featureType: 'class_feature', classId: PUBLIC_CLASS, levelRequired: 1, packId: PACK },
    { id: FEATURE.privateFeat, name: 'Don factice', featureType: 'feat', packId: PACK },
    { id: FEATURE.privateOption, name: 'Option factice', featureType: 'class_feature', tag: 'metamagic', packId: PACK },
    { id: FEATURE.choiceOwner, name: 'Choix factice', featureType: 'class_feature', classId: PRIVATE_CLASS, levelRequired: 1, packId: PACK },
    { id: FEATURE.publicChoiceOwner, name: 'Choix public', featureType: 'class_feature', classId: PUBLIC_CLASS, levelRequired: 1 },
    { id: FEATURE.speciesTrait, name: 'Trait factice', featureType: 'species_trait', packId: PACK },
    { id: FEATURE.publicTrait, name: 'Trait public', featureType: 'species_trait' },
    { id: FEATURE.lineageChoice, name: 'Choix de lignée', featureType: 'species_trait' },
    { id: FEATURE.domain, name: 'Sorts de sous-classe', featureType: 'subclass_feature', subclassId: PUBLIC_SUBCLASS, levelRequired: 1 },
    { id: FEATURE.privateInvocation, name: 'Manifestation factice', featureType: 'eldritch_invocation', tag: 'invocation', packId: PACK },
    { id: FEATURE.lineageTrait, name: 'Trait de lignée factice', featureType: 'lineage_feature', lineageId: PRIVATE_LINEAGE, packId: PACK },
  ])
  await db.insert(schema.speciesFeatures).values([
    { speciesId: PRIVATE_SPECIES, featureId: FEATURE.speciesTrait },
    { speciesId: PUBLIC_SPECIES, featureId: FEATURE.publicTrait },
    { speciesId: PUBLIC_SPECIES, featureId: FEATURE.lineageChoice },
  ])
  for (const id of [FEATURE.publicPassive, FEATURE.privatePassive, FEATURE.strayPassive]) await addEffect(id, 'language_proficiency', `langue-${id}`)
  await addEffect(FEATURE.publicTrait, 'spell_grant', { spellName: HOMONYM })
  await addEffect(FEATURE.domain, 'always_prepared_spell', { spellName: HOMONYM, unlockLevel: 1 })
  await db.insert(schema.progression).values([
    { featureId: FEATURE.choiceOwner, kind: 'spell', count: { op: 'fixed', value: 1 }, optionSource: { type: 'enum', values: ['Secret'] } },
    { featureId: FEATURE.publicChoiceOwner, kind: 'metamagic', count: { op: 'fixed', value: 1 }, optionSource: { type: 'feature_group', group: 'metamagic' } },
    { featureId: FEATURE.publicPassive, kind: 'asi_or_feat', count: { op: 'fixed', value: 1 }, optionSource: { type: 'feats' } },
    { featureId: FEATURE.domain, kind: 'spell', count: { op: 'fixed', value: 1 }, optionSource: { type: 'spells', spellClass: 'warlock', maxLevel: 9 } },
    { featureId: FEATURE.lineageChoice, kind: 'lineage', count: { op: 'fixed', value: 1 }, optionSource: { type: 'lineages' } },
    { featureId: FEATURE.publicPassive, kind: 'subclass', count: { op: 'fixed', value: 1 }, optionSource: { type: 'subclasses' } },
  ])

  const spell = { level: 1, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: 1 }
  await db.insert(schema.spells).values([
    { ...spell, id: SPELL.publicSpell, name: 'Sort public' },
    { ...spell, id: SPELL.privateSpell, name: 'Sort factice', packId: PACK },
    { ...spell, id: SPELL.publicHomonym, name: HOMONYM },
    { ...spell, id: SPELL.privateHomonym, name: HOMONYM, packId: PACK },
    { ...spell, id: SPELL.otherPackHomonym, name: HOMONYM, packId: OTHER_PACK },
  ])
  await db.insert(schema.spellClasses).values([
    { spellId: SPELL.publicSpell, classId: PUBLIC_CLASS },
    { spellId: SPELL.privateSpell, classId: PUBLIC_CLASS },
    { spellId: SPELL.publicSpell, classId: PRIVATE_CLASS },
    { spellId: SPELL.privateSpell, classId: PRIVATE_CLASS },
  ])
})

const idsOf = (rows: { id: number }[]) => rows.map(r => r.id).sort((a, b) => a - b)

describe('lecture du catalogue', () => {
  it('par défaut, aucun chargeur ne sert de contenu privé, même avec le contenu étendu', async () => {
    const classes = await loadClasses(db, '5', true)
    expect(idsOf(classes)).toEqual([PUBLIC_CLASS])
    expect(idsOf(classes[0]!.subclasses)).toEqual([PUBLIC_SUBCLASS])
    expect(await loadSubclasses(db, 'Classe factice', '5', true)).toEqual([])
    expect(idsOf(await loadSubclasses(db, 'Occultiste', '5', true))).toEqual([PUBLIC_SUBCLASS])
    expect(idsOf(await loadSpecies(db, '5', true))).toEqual([PUBLIC_SPECIES])
    expect(await loadSpeciesLineages(db, PRIVATE_SPECIES, true)).toBeNull()
    expect((await loadSpeciesLineages(db, PUBLIC_SPECIES, true))!.lineages).toEqual([])
    expect((await loadBackgrounds(db, undefined, '5', true)).map(b => b.id)).not.toContain(PRIVATE_BACKGROUND)
    expect(idsOf(await loadFeats(db, '5', true))).not.toContain(FEATURE.privateFeat)
    expect(idsOf(await loadInvocations(db, '5', true))).not.toContain(FEATURE.privateInvocation)
    expect(await loadFeatureOptions(db, [FEATURE.privateOption])).toEqual([])
    expect(JSON.stringify(await loadClassFeatures(db))).not.toMatch(/langue-10[12]/)
    expect(idsOf(await loadSpells(db, { extended: true }))).toEqual([SPELL.publicSpell, SPELL.publicHomonym])
  })

  it('la liste de sorts d\'une classe privée n\'est pas servie, même ses sorts publics', async () => {
    expect(await loadSpells(db, { className: 'Classe factice', extended: true })).toEqual([])
    expect(idsOf(await loadSpells(db, { className: 'Occultiste', extended: true }))).toEqual([SPELL.publicSpell])
  })

  it('the spells a private subclass adds to a list are not served, even the public ones', async () => {
    const list = async (subclassId: number, packIds?: number[]) =>
      idsOf(await loadSpells(db, { className: 'Occultiste', subclassId, extended: true, packIds }))
    await db.insert(schema.spellSubclasses).values([PUBLIC_SUBCLASS, PRIVATE_SUBCLASS, PRIVATE_SUBCLASS_OF_PUBLIC_CLASS].map(subclassId => ({ spellId: SPELL.publicHomonym, subclassId })))
    for (const subclassId of [PRIVATE_SUBCLASS, PRIVATE_SUBCLASS_OF_PUBLIC_CLASS]) {
      expect(await list(subclassId)).toEqual([SPELL.publicSpell])
      expect(await list(subclassId, [PACK])).toContain(SPELL.publicHomonym)
    }
    expect(await list(PUBLIC_SUBCLASS)).toEqual([SPELL.publicSpell, SPELL.publicHomonym])
  })

  it('une table à lancer privée est introuvable sans le paquet', async () => {
    const [table] = await db.insert(schema.rollTables)
      .values({ key: 'wild_magic_surge', name: 'Table factice', die: 4, entries: [], packId: PACK }).returning()
    expect(await loadRollTable(db, table.id)).toBeNull()
    expect(await loadRollTable(db, table.id, [PACK])).toMatchObject({ name: 'Table factice' })
  })

  it('les points de choix privés et les options privées des points publics restent cachés', async () => {
    const { progressions } = await buildCatalog(db, { extended: true })
    expect(progressions.map(p => p.ownerFeatureId)).not.toContain(FEATURE.choiceOwner)
    const optionsOf = (kind: string) => progressions.find(p => p.kind === kind)!.options
    expect(optionsOf('metamagic')).toEqual([])
    expect(optionsOf('asi_or_feat')).toEqual([])
    expect(optionsOf('subclass')).toEqual([{ subclassId: PUBLIC_SUBCLASS }])
    expect(optionsOf('spell')).toEqual([{ spellId: SPELL.publicSpell }])
    expect(optionsOf('lineage')).toEqual([])
  })

  it('une sous-classe oubliée sans paquet reste cachée avec sa classe privée', async () => {
    await db.insert(schema.subclasses).values({ id: 13, classId: PRIVATE_CLASS, name: 'Sous-classe oubliée' })
    expect(await loadSubclasses(db, 'Classe factice', '5', true)).toEqual([])
  })

  it('avec le paquet, tout est servi ; avec un autre paquet, rien', async () => {
    const packIds = await loadUserPackIds(db, MEMBER)
    expect(packIds).toEqual([PACK])
    expect(idsOf(await loadClasses(db, '5', true, packIds))).toEqual([PUBLIC_CLASS, PRIVATE_CLASS])
    expect(idsOf(await loadSubclasses(db, 'Classe factice', '5', true, packIds))).toEqual([PRIVATE_SUBCLASS])
    expect(idsOf(await loadSpells(db, { className: 'Classe factice', packIds }))).toEqual([SPELL.publicSpell, SPELL.privateSpell])
    expect(idsOf(await loadSpells(db, { packIds }))).not.toContain(SPELL.otherPackHomonym)
    const { progressions } = await buildCatalog(db, { packIds })
    expect(progressions.map(p => p.ownerFeatureId)).toContain(FEATURE.choiceOwner)
    expect(progressions.find(p => p.kind === 'metamagic')!.options).toEqual([{ featureId: FEATURE.privateOption }])

    expect(idsOf(await loadClasses(db, '5', true, [OTHER_PACK]))).toEqual([PUBLIC_CLASS])
    expect(await loadUserPackIds(db, STRANGER)).toEqual([])
  })
})

describe('création', () => {
  const REFUSED: [string, Record<string, unknown>][] = [
    ['classe', { classId: PRIVATE_CLASS }],
    ['sous-classe', { subclassId: PRIVATE_SUBCLASS_OF_PUBLIC_CLASS }],
    ['espèce', { speciesId: PRIVATE_SPECIES }],
    ['lignée', { selectedLineageId: PRIVATE_LINEAGE }],
    ['historique', { backgroundId: PRIVATE_BACKGROUND }],
    ['don bonus', { bonusFeatureId: FEATURE.privateFeat }],
    ['option', { featurePicks: [{ progressionId: 1, featureId: FEATURE.privateOption }] }],
    ['sort', { spellIds: [SPELL.privateSpell] }],
    ['don d\'ASI', { asiFeats: [{ classLevel: 4, featureId: FEATURE.privateFeat }] }],
    ['sort mineur de pacte', { pactBoonCantripIds: [SPELL.privateSpell] }],
    ['sort d\'arcanum', { arcaneMysteria: [{ spellLevel: 6, spellId: SPELL.privateSpell }] }],
    ['rituel', { bookOfAncientSecretsSpellIds: [SPELL.privateSpell] }],
    ['sort choisi par un don', { bonusFeatChoices: { spellId: SPELL.privateSpell } }],
    ['sort d\'un point de choix', { choicePicks: [{ progressionId: 1, spellId: SPELL.privateSpell }] }],
    ['objet', { inventory: [{ itemId: PRIVATE_ITEM, quantity: 1 }] }],
  ]

  it.each(REFUSED)('refuse à un autre compte : %s, sans rien écrire ni nommer le contenu', async (_, over) => {
    const error: Error = await createCharacter(db, createInput(over), STRANGER).then(() => new Error('accepted'), e => e)
    expect(error.message).toMatch(/introuvable \(id=\d+\)\.$/)
    expect(error.message).not.toContain('factice')
    expect(await db.select().from(schema.characterSheets)).toEqual([])
  })

  it('seul un membre peut utiliser un point de choix privé de caractéristiques ou de maîtrise d\'armes', async () => {
    const [scores] = await db.insert(schema.progression).values({
      featureId: FEATURE.speciesTrait, kind: 'ability_scores', count: { op: 'fixed', value: 1 },
      optionSource: { type: 'abilities', from: ['str', 'dex', 'con'], distributions: ['2+1'] },
    }).returning()
    const [mastery] = await db.insert(schema.progression).values({
      featureId: FEATURE.choiceOwner, kind: 'weapon_mastery', count: { op: 'fixed', value: 1 }, optionSource: { type: 'enum', values: [] },
    }).returning()
    for (const over of [
      { speciesId: PRIVATE_SPECIES, abilityScoreChoices: [{ progressionId: scores.id, payload: { str: 2, dex: 1 } }] },
      { weaponMasteryChoices: [{ progressionId: mastery.id, weapons: ['Épée longue'] }] },
    ]) {
      await expect(createCharacter(db, createInput(over), STRANGER)).rejects.toThrow(/est inconnu|Contenu introuvable/)
      expect(await createCharacter(db, createInput(over), MEMBER)).toHaveProperty('id')
    }
  })

  it('un membre crée un personnage de la classe privée, avec ses capacités et ses sorts', async () => {
    const { id } = await createCharacter(db, createInput({
      classId: PRIVATE_CLASS, subclassId: PRIVATE_SUBCLASS, spellIds: [SPELL.publicSpell, SPELL.privateSpell],
      inventory: [{ itemId: PRIVATE_ITEM, quantity: 1 }],
    }), MEMBER)
    expect(await featureIdsOf(id)).toContain(FEATURE.privatePassive)
    expect(await spellIdsOf(id)).toEqual(expect.arrayContaining([SPELL.publicSpell, SPELL.privateSpell]))
  })

  it('une capacité privée rattachée à une classe ou une sous-classe publique n\'est donnée qu\'aux membres', async () => {
    await db.insert(schema.features).values([
      { id: 120, name: 'Ajout de sous-classe', featureType: 'subclass_feature', subclassId: PUBLIC_SUBCLASS, levelRequired: 1, packId: PACK },
      { id: 121, name: 'Ajout de classe, niveau 2', featureType: 'class_feature', classId: PUBLIC_CLASS, levelRequired: 2, packId: PACK },
      { id: 122, name: 'Ajout de sous-classe, niveau 2', featureType: 'subclass_feature', subclassId: PUBLIC_SUBCLASS, levelRequired: 2, packId: PACK },
    ])
    const getStrayIds = async (owner: number) => {
      const { id } = await createCharacter(db, createInput({ subclassId: PUBLIC_SUBCLASS }), owner)
      const created = await featureIdsOf(id)
      await characterLevelUp(db, id, levelUpInput({ classId: PUBLIC_CLASS }))
      const leveled = await featureIdsOf(id)
      return [created, leveled].map(ids => ids.filter(i => [FEATURE.strayPassive, 120, 121, 122].includes(i)).sort((a, b) => a - b))
    }
    expect(await getStrayIds(STRANGER)).toEqual([[], []])
    expect(await getStrayIds(MEMBER)).toEqual([[FEATURE.strayPassive, 120], [FEATURE.strayPassive, 120, 121, 122]])
  })
})

describe('sorts octroyés par leur nom', () => {
  it('un trait public octroie le sort public, jamais son homonyme privé', async () => {
    for (const owner of [STRANGER, MEMBER]) {
      const { id } = await createCharacter(db, createInput(), owner)
      expect(await grantedIdsOf(id)).toEqual([SPELL.publicHomonym])
      expect(await spellIdsOf(id)).toEqual([])
    }
  })

  it('un trait privé octroie d\'abord le sort de son paquet, sinon le sort public', async () => {
    await addEffect(FEATURE.speciesTrait, 'spell_grant', { spellName: HOMONYM, unlockLevel: 0 })
    await addEffect(FEATURE.speciesTrait, 'spell_grant', { spellName: 'Sort public' })
    const { id } = await createCharacter(db, createInput({ speciesId: PRIVATE_SPECIES }), MEMBER)
    expect((await grantedIdsOf(id)).sort()).toEqual([SPELL.publicSpell, SPELL.privateHomonym])
  })

  it('un sort toujours préparé d\'une sous-classe publique est le sort public, même si l\'homonyme privé est seul en base', async () => {
    const { id } = await createCharacter(db, createInput({ subclassId: PUBLIC_SUBCLASS }), STRANGER)
    expect((await loadAlwaysPreparedSpells(db, id)).map(s => s.spellId)).toEqual([SPELL.publicHomonym])

    await db.delete(schema.spells).where(eq(schema.spells.id, SPELL.publicHomonym))
    expect(await loadAlwaysPreparedSpells(db, id)).toEqual([])
  })
})

describe('montée de niveau', () => {
  it('refuse à un autre compte de rejoindre la classe privée', async () => {
    const { id } = await createCharacter(db, createInput(), STRANGER)
    await expect(characterLevelUp(db, id, levelUpInput({ isMulticlass: true }))).rejects.toThrow(/Classe introuvable/)
  })

  it('refuse à un autre compte une sous-classe, un don ou un sort privés', async () => {
    const { id } = await createCharacter(db, createInput(), STRANGER)
    for (const over of [
      { subclassId: PRIVATE_SUBCLASS_OF_PUBLIC_CLASS },
      { asiChoice: 'feat', featureId: FEATURE.privateFeat },
      { newSpellIds: [SPELL.privateSpell] },
      { newCantripIds: [SPELL.privateSpell] },
      { pactBoonCantripIds: [SPELL.privateSpell] },
      { arcaneMysteriumSpellId: SPELL.privateSpell },
      { bookOfAncientSecretsSpellIds: [SPELL.privateSpell] },
      { featChoices: { spellId: SPELL.privateSpell } },
      { choicePicks: [{ progressionId: 1, spellId: SPELL.privateSpell }] },
      { featurePicks: [{ progressionId: 1, featureId: FEATURE.privateOption }] },
    ]) {
      await expect(characterLevelUp(db, id, levelUpInput({ classId: PUBLIC_CLASS, ...over }))).rejects.toThrow(/Contenu introuvable/)
    }
  })

  it('un membre monte dans la classe privée, plus après le retrait de son accès', async () => {
    const { id } = await createCharacter(db, createInput({ classId: PRIVATE_CLASS }), MEMBER)
    expect(await characterLevelUp(db, id, levelUpInput())).toMatchObject({ newLevel: 2 })

    await revokeAccess()
    await expect(characterLevelUp(db, id, levelUpInput())).rejects.toThrow(/Classe introuvable/)
  })

  it('après le retrait, une sous-classe privée déjà prise bloque aussi sa classe publique', async () => {
    const { id } = await createCharacter(db, createInput({ subclassId: PRIVATE_SUBCLASS_OF_PUBLIC_CLASS }), MEMBER)
    await revokeAccess()
    await expect(characterLevelUp(db, id, levelUpInput({ classId: PUBLIC_CLASS }))).rejects.toThrow(/Contenu introuvable/)
  })
})

describe('écritures sur une fiche existante', () => {
  const PRIVATE_REFS = [
    { spell: [SPELL.privateSpell] }, { feature: [FEATURE.privatePassive] }, { feature: [FEATURE.speciesTrait] }, { feature: [FEATURE.lineageTrait] },
    { item: [PRIVATE_ITEM] }, { background: [PRIVATE_BACKGROUND] }, { class: [PRIVATE_CLASS] },
  ]

  it('un autre compte ne peut rien poser de privé sur sa fiche, un membre si', async () => {
    const stranger = await createCharacter(db, createInput(), STRANGER)
    const member = await createCharacter(db, createInput(), MEMBER)
    expect(await loadSheetPackIds(db, stranger.id)).toEqual([])
    for (const refs of PRIVATE_REFS) {
      expect(await getSheetContentError(db, stranger.id, refs, { allowsOwned: true })).toMatch(/Contenu introuvable/)
      expect(await getSheetContentError(db, member.id, refs)).toBeNull()
    }
  })

  it('une fiche sans propriétaire n\'a accès à aucun paquet', async () => {
    await db.insert(schema.characterSheets).values({ id: 500, name: 'Orpheline', speciesId: PUBLIC_SPECIES })
    expect(await getSheetContentError(db, 500, { spell: [SPELL.privateSpell] }, { allowsOwned: true })).not.toBeNull()
  })

  it('refuse par la sauvegarde de la fiche une classe, une sous-classe, une espèce ou un sort concentré privés', async () => {
    const { id } = await createCharacter(db, createInput(), STRANGER)
    const publicClass = { classId: PUBLIC_CLASS, level: 1 }
    expect(await getSheetUpdateError(db, id, { speciesId: PUBLIC_SPECIES, classes: [publicClass] })).toBeNull()
    for (const update of [
      { classes: [publicClass, { classId: PRIVATE_CLASS, level: 1 }] },
      { classes: [{ ...publicClass, subclassId: PRIVATE_SUBCLASS_OF_PUBLIC_CLASS }] },
      { speciesId: PRIVATE_SPECIES },
      { concentratingSpellId: SPELL.privateSpell },
    ]) {
      expect(await getSheetUpdateError(db, id, update)).toMatch(/Contenu introuvable/)
    }
  })

  it('après le retrait, la fiche se sauvegarde et se joue toujours, sans rien gagner de plus', async () => {
    const { id } = await createCharacter(db, createInput({
      classId: PRIVATE_CLASS, subclassId: PRIVATE_SUBCLASS, speciesId: PRIVATE_SPECIES, backgroundId: PRIVATE_BACKGROUND,
      spellIds: [SPELL.privateSpell], inventory: [{ itemId: PRIVATE_ITEM, quantity: 1 }],
    }), MEMBER)
    await revokeAccess()

    const held = { classId: PRIVATE_CLASS, level: 1, subclassId: PRIVATE_SUBCLASS }
    expect(await getSheetUpdateError(db, id, { speciesId: PRIVATE_SPECIES, concentratingSpellId: SPELL.privateSpell, classes: [held] })).toBeNull()
    expect(await getSheetUpdateError(db, id, { classes: [{ ...held, level: 2 }] })).not.toBeNull()

    const owned = { spell: [SPELL.privateSpell], feature: [FEATURE.privatePassive, FEATURE.speciesTrait], background: [PRIVATE_BACKGROUND] }
    expect(await getSheetContentError(db, id, owned, { allowsOwned: true })).toBeNull()
    expect(await getSheetContentError(db, id, { feature: [FEATURE.privateFeat] }, { allowsOwned: true })).not.toBeNull()
    expect(await getSheetContentError(db, id, { item: [PRIVATE_ITEM] })).not.toBeNull()

    expect(idsOf(await loadBackgrounds(db, id, '5', true, await loadSheetPackIds(db, id)))).toContain(PRIVATE_BACKGROUND)
  })

  it('après le retrait, les usages d\'un trait de la lignée choisie restent modifiables', async () => {
    const { id } = await createCharacter(db, createInput(), MEMBER)
    const [progression] = await db.select().from(schema.progression).limit(1)
    await db.insert(schema.characterChoices).values({ characterSheetId: id, progressionId: progression.id, selectedLineageId: PRIVATE_LINEAGE })
    await revokeAccess()
    expect(await getSheetContentError(db, id, { feature: [FEATURE.lineageTrait] }, { allowsOwned: true })).toBeNull()
  })

  it('contrôle toutes les références, au-delà des 100 paramètres d\'une requête D1', async () => {
    const ids = [...Array.from({ length: 250 }, (_, i) => 10_000 + i), SPELL.privateSpell]
    expect(await getContentAccessError(db, PUBLIC_ONLY, { spell: ids })).toContain(`id=${SPELL.privateSpell}`)
    expect(await getContentAccessError(db, [PACK], { spell: ids })).toBeNull()
  })
})

describe('intégrité', () => {
  it('supprimer un paquet qui a du contenu est refusé : il deviendrait public', async () => {
    await expect(client.execute(`DELETE FROM content_packs WHERE id = ${PACK}`)).rejects.toThrow(/FOREIGN KEY/)
    const [cls] = await db.select().from(schema.classes).where(eq(schema.classes.id, PRIVATE_CLASS))
    expect(cls.packId).toBe(PACK)
  })

  it('un compte n\'est pas admin par défaut', async () => {
    expect((await db.select().from(schema.users)).map((u: { isAdmin: boolean }) => u.isAdmin)).toEqual([false, false])
  })

  it('un seed public complète la ligne publique, pas son homonyme privé créé avant elle', async () => {
    const name = 'Historique homonyme'
    await db.insert(schema.backgrounds).values([{ id: 40, name, packId: PACK }, { id: 41, name }])
    await seedBackgroundProficiencies(db, [{ name, skillProficiencies: ['arcana'], toolProficiencies: [], languageProficiencies: [] }])
    const links = await db.select().from(schema.backgroundFeatures)
    expect(links.map((l: { backgroundId: number }) => l.backgroundId)).toEqual([41])
  })

  it('un seed public ne réécrit pas une ligne privée de même clé', async () => {
    const [table] = await db.insert(schema.rollTables)
      .values({ key: 'confusion', ruleset: '5.5', name: 'Table factice', die: 4, entries: [], packId: PACK }).returning()
    await seedRollTables(db, [{ key: 'confusion', ruleset: '5.5', name: 'Table publique', die: 10, entries: [] }]).catch(() => undefined)
    const [row] = await db.select().from(schema.rollTables).where(eq(schema.rollTables.id, table.id))
    expect(row).toMatchObject({ name: 'Table factice', die: 4 })
  })
})
