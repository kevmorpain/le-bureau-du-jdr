import { describe, it, expect, beforeAll } from 'vitest'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { and, eq } from 'drizzle-orm'
import * as schema from '../../server/db/schema'
import { createCharacter, createCharacterSchema, CharacterValidationError } from '../../server/utils/characterCreate'
import { characterLevelUp, levelUpSchema } from '../../server/utils/characterLevelUp'
import { WARLOCK_PACT_BOON_OPTIONS, WARLOCK_PROGRESSION_CONTRACT } from '../fixtures/warlockProgression'
import { replayMigrations } from '../fixtures/migrations'
import { classSpellcasting, subclassSpellcasting } from '../fixtures/spellcasting'

// Montée de niveau testée contre libsql (migrations rejouées), sans auth : bump de niveau, recalcul
// et PURGE des emplacements de pacte, features débloquées, faveur de pacte, manifestation ajoutée,
// plus un rejet.

const WARLOCK = 1
const FIGHTER = 2
const FIGHTER_SUBCLASS = 10
const DRUID = 3
const WIZARD = 4
const ELDRITCH_KNIGHT = 22
const SPELL = { fireBolt: 700, mageHand: 701, shield: 710, magicMissile: 711, sleep: 712, rayOfSickness: 713, mageArmor: 714 }
const EARTH_CIRCLE = 20
const MOON_CIRCLE = 21
const OWNER = 1

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any
let terrainProgressionId = 0
let pactProgressionId = 0
let invocationsProgressionId = 0

const chain = () => ({ progressionId: pactProgressionId, featureId: 410 })
const invocations = (...featureIds: number[]) => featureIds.map(featureId => ({ progressionId: invocationsProgressionId, featureId }))

function createInput(over: Record<string, unknown> = {}) {
  return createCharacterSchema.parse({
    name: 'Occ', hpBase: 16, classId: WARLOCK, level: 2, speciesId: 1,
    abilityScores: { cha: 16 }, classSkills: [], classSavingThrows: [], backgroundSkills: [], spellIds: [],
    ...over,
  })
}
function luInput(over: Record<string, unknown> = {}) {
  return levelUpSchema.parse({ classId: WARLOCK, isMulticlass: false, hpDie: 5, ...over })
}

beforeAll(async () => {
  const client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  db = drizzle(client, { schema, casing: 'snake_case' })

  await db.insert(schema.magicSchools).values({ id: 1, name: 'Invocation' })
  await db.insert(schema.users).values({ id: OWNER, provider: 'discord', providerUserId: 'x', name: 'T' })
  await db.insert(schema.characterSpecies).values({ id: 1, name: 'Humain', size: 'medium', speed: 30 })
  await db.insert(schema.abilityScores).values(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id.toUpperCase() })))
  await db.insert(schema.classes).values([
    { id: WARLOCK, name: 'Occultiste', hitDice: '1d8', spellcastingType: 'pact', spellRules: classSpellcasting('Occultiste').spellRules },
    { id: FIGHTER, name: 'Guerrier', hitDice: '1d10', spellcastingType: 'none' },
    { id: DRUID, name: 'Druide', hitDice: '1d8', spellcastingType: 'full', spellRules: classSpellcasting('Druide').spellRules },
    { id: WIZARD, name: 'Magicien', hitDice: '1d6', spellcastingType: 'full', spellRules: classSpellcasting('Magicien').spellRules },
  ])
  await db.insert(schema.subclasses).values([
    { id: FIGHTER_SUBCLASS, classId: FIGHTER, name: 'Champion' },
    { id: ELDRITCH_KNIGHT, classId: FIGHTER, name: 'Chevalier occulte', ...subclassSpellcasting('Chevalier occulte') },
    { id: EARTH_CIRCLE, classId: DRUID, name: 'Cercle de la terre' },
    { id: MOON_CIRCLE, classId: DRUID, name: 'Cercle de la lune' },
  ])
  const [terrainOwner] = await db.insert(schema.features).values({ name: 'Terrain du cercle', featureType: 'choice_carrier', subclassId: EARTH_CIRCLE, levelRequired: 2 }).returning()
  const [terrainProgression] = await db.insert(schema.progression).values({
    featureId: terrainOwner.id, kind: 'terrain', count: { op: 'fixed', value: 1 }, optionSource: { type: 'enum', values: ['Forêt', 'Désert'] }, replaceable: false,
  }).returning()
  terrainProgressionId = terrainProgression.id
  for (let i = 0; i < WARLOCK_PROGRESSION_CONTRACT.length; i++) {
    const c = WARLOCK_PROGRESSION_CONTRACT[i]!
    await db.insert(schema.features).values({ id: 100 + i, name: c.ownerName, featureType: c.ownerFeatureType, classId: WARLOCK, levelRequired: c.ownerLevelRequired })
    const [progression] = await db.insert(schema.progression).values({ featureId: 100 + i, kind: c.kind, count: c.count, optionSource: c.optionSource, replaceable: c.replaceable }).returning()
    if (c.kind === 'pact_boon') pactProgressionId = progression.id
    if (c.kind === 'invocations') invocationsProgressionId = progression.id
  }
  // Options de pacte : ids 410 (Chaîne), 411 (Lame), 412 (Tome), dans l'ordre du contrat.
  await db.insert(schema.features).values(WARLOCK_PACT_BOON_OPTIONS.map((o, i) => ({
    id: 410 + i, name: o.name, featureType: o.featureType, classId: WARLOCK, levelRequired: o.levelRequired, tag: o.tag,
  })))
  await db.insert(schema.features).values([
    { id: 401, name: 'Manif A', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 1, tag: 'invocation' },
    { id: 402, name: 'Manif B', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 1, tag: 'invocation' },
    { id: 403, name: 'Manif C', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 1, tag: 'invocation' },
    { id: 404, name: 'Manif D', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 1, tag: 'invocation' },
    { id: 405, name: 'Manif E', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 1, tag: 'invocation' },
    { id: 406, name: 'Manif F', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 9, tag: 'invocation' },
  ])
  // « Manif D » et « Manif E » octroient chacune un sort, que le remplacement de l'une par l'autre déplace.
  for (const [featureId, spellName] of [[404, 'Fléau'], [405, 'Sanctuaire']] as const) {
    const [grant] = await db.insert(schema.effects).values({ type: 'spell_grant', value: { level: 1, spellcastingAbility: 'cha', spellName, countPerLongRest: 0 } }).returning()
    await db.insert(schema.featureEffects).values({ featureId, effectId: grant.id })
  }
  await db.insert(schema.spells).values([
    { id: 504, name: 'Fléau', level: 1, castingTime: '1 action', range: 0, duration: '1 min', schoolId: 1 },
    { id: 505, name: 'Sanctuaire', level: 1, castingTime: '1 bonus', range: 0, duration: '1 min', schoolId: 1 },
  ])
  await db.insert(schema.spells).values([
    { id: 500, name: 'Appel de familier', level: 1, castingTime: '1 action', range: 0, duration: '1 h', schoolId: 1 },
    { id: 501, name: 'Maléfice', level: 1, castingTime: '1 action', range: 0, duration: '1 h', schoolId: 1 },
    { id: 502, name: 'Sommeil', level: 1, castingTime: '1 action', range: 0, duration: '1 min', schoolId: 1 },
    { id: 503, name: 'Hypnose', level: 1, castingTime: '1 action', range: 0, duration: '1 min', schoolId: 1 },
    { id: 600, name: 'Cercle de mort', level: 6, castingTime: '1 action', range: 0, duration: 'Instantané', schoolId: 1 },
    { id: 601, name: 'Portail', level: 9, castingTime: '1 action', range: 0, duration: 'Instantané', schoolId: 1 },
  ])
  await db.insert(schema.spellClasses).values([501, 502, 503, 600, 601].map(spellId => ({ spellId, classId: WARLOCK })))
  // Sorts de Magicien dont dépend le Chevalier occulte : écoles variées.
  await db.insert(schema.magicSchools).values([
    { id: 2, name: 'Abjuration' }, { id: 3, name: 'Evocation' }, { id: 4, name: 'Enchantment' }, { id: 5, name: 'Necromancy' }, { id: 6, name: 'Transmutation' },
  ])
  const wizardSpell = (id: number, name: string, level: number, schoolId: number) =>
    ({ id, name, level, castingTime: '1 action', range: 0, duration: 'Instantané', schoolId })
  await db.insert(schema.spells).values([
    wizardSpell(SPELL.fireBolt, 'Trait de feu', 0, 3), wizardSpell(SPELL.mageHand, 'Main de mage', 0, 6),
    wizardSpell(SPELL.shield, 'Bouclier', 1, 2), wizardSpell(SPELL.magicMissile, 'Projectile magique', 1, 3),
    wizardSpell(SPELL.sleep, 'Sommeil', 1, 4), wizardSpell(SPELL.rayOfSickness, 'Rayon empoisonné', 1, 5),
    wizardSpell(SPELL.mageArmor, 'Armure de mage', 1, 2),
  ])
  await db.insert(schema.spellClasses).values(Object.values(SPELL).map(spellId => ({ spellId, classId: WIZARD })))
  const [asiOwner] = await db.insert(schema.features).values({ name: 'Amélioration de caractéristiques', featureType: 'choice_carrier', classId: FIGHTER, levelRequired: 4 }).returning()
  await db.insert(schema.progression).values({ featureId: asiOwner.id, kind: 'asi_or_feat', count: { op: 'fixed', value: 1 }, optionSource: { type: 'feats' }, replaceable: false })
  // Manifestation 5.5 (tag invocation VALIDE) — sert la garde de cohérence d'édition (Lot A) :
  // elle passe le contrôle de groupe mais est rejetée car incompatible avec une fiche 2014.
  await db.insert(schema.features).values({ id: 950, name: 'Manif 2024', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 1, tag: 'invocation', ruleset: '5.5' })
}, 60000)

describe('characterLevelUp — Occultiste 2 → 3 (pacte + recalc des emplacements)', () => {
  it('monte le niveau, pose le pacte, purge l\'ancien emplacement et upsert le nouveau, ajoute la feature de palier', async () => {
    const { id } = await createCharacter(db, createInput({ level: 2, featurePicks: invocations(401, 402) }), OWNER)

    // Au niveau 2 : 2 emplacements de pacte de niveau 1
    let slots = await db.select().from(schema.characterSpellSlots).where(eq(schema.characterSpellSlots.characterSheetId, id))
    expect(slots).toHaveLength(1)
    expect(slots[0].slotLevel).toBe(1)
    expect(slots[0].total).toBe(2)

    const res = await characterLevelUp(db, id, luInput({ featurePicks: [chain()], hpDie: 6 }))
    expect(res.newLevel).toBe(3)

    const [cc] = await db.select().from(schema.characterClasses).where(eq(schema.characterClasses.characterSheetId, id))
    expect(cc.level).toBe(3)
    expect(cc.pactBoon).toBe('chain')

    // Niveau 3 : l'ancien emplacement de niveau 1 est PURGÉ, remplacé par 2 emplacements de niveau 2
    slots = await db.select().from(schema.characterSpellSlots).where(eq(schema.characterSpellSlots.characterSheetId, id))
    expect(slots).toHaveLength(1)
    expect(slots[0].slotLevel).toBe(2)
    expect(slots[0].total).toBe(2)

    // Le pacte choisi est matérialisé, pas son porteur « Faveur de pacte »
    const feats = await db.select().from(schema.characterFeatures).where(eq(schema.characterFeatures.characterSheetId, id))
    expect(feats.map((f: { featureId: number }) => f.featureId)).toContain(410)
    expect(feats.map((f: { featureId: number }) => f.featureId)).not.toContain(100)

    // Familier (Pacte de la Chaîne)
    const spells = await db.select().from(schema.characterSpells).where(eq(schema.characterSpells.characterSheetId, id))
    expect(spells.some((s: { spellId: number, source: string | null }) => s.spellId === 500 && s.source === 'pact_chain')).toBe(true)
  })
})

describe('characterLevelUp — manifestations occultes', () => {
  const featureIdsOf = async (sheetId: number): Promise<number[]> =>
    (await db.select().from(schema.characterFeatures).where(eq(schema.characterFeatures.characterSheetId, sheetId)))
      .map((f: { featureId: number }) => f.featureId)
  const chosenOf = async (sheetId: number): Promise<number[]> =>
    (await db.select().from(schema.characterChoices).where(and(
      eq(schema.characterChoices.characterSheetId, sheetId),
      eq(schema.characterChoices.progressionId, invocationsProgressionId),
    ))).map((c: { selectedFeatureId: number }) => c.selectedFeatureId)
  const grantedSpellIdsOf = async (sheetId: number): Promise<number[]> =>
    (await db.select().from(schema.characterSpells).where(and(
      eq(schema.characterSpells.characterSheetId, sheetId),
      eq(schema.characterSpells.source, 'invocation'),
    ))).map((s: { spellId: number }) => s.spellId)
  const replacing = (featureId: number) => [{ progressionId: invocationsProgressionId, featureId }]

  it('ajoute la nouvelle manifestation en feature du personnage, et la consigne comme choix', async () => {
    const { id } = await createCharacter(db, createInput({ level: 4, featurePicks: [chain(), ...invocations(401, 402)] }), OWNER)
    await characterLevelUp(db, id, luInput({ featurePicks: invocations(403) }))

    expect(await featureIdsOf(id)).toContain(403)
    expect((await chosenOf(id)).sort()).toEqual([401, 402, 403])
  })

  it('refuse plus de manifestations que le niveau n\'en accorde, et une manifestation déjà prise', async () => {
    const { id } = await createCharacter(db, createInput({ level: 4, featurePicks: [chain(), ...invocations(401, 402)] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ featurePicks: invocations(403, 404) }))).rejects.toThrow(/Trop de choix/)
    await expect(characterLevelUp(db, id, luInput({ featurePicks: invocations(401) }))).rejects.toThrow(/déjà prise/)
  })

  it('refuse une manifestation d\'un niveau de classe que le personnage n\'a pas atteint', async () => {
    const { id } = await createCharacter(db, createInput({ level: 4, featurePicks: [chain(), ...invocations(401, 402)] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ featurePicks: invocations(406) }))).rejects.toThrow(/n'est pas proposée/)
  })

  it('une manifestation en remplace une autre à un niveau qui n\'en accorde aucune, et déplace le sort qu\'elle octroie', async () => {
    const { id } = await createCharacter(db, createInput({ level: 5, featurePicks: [chain(), ...invocations(401, 402, 404)] }), OWNER)
    expect(await grantedSpellIdsOf(id)).toEqual([504])

    await characterLevelUp(db, id, luInput({ featurePicks: invocations(405), featureReplacements: replacing(404) }))

    const features = await featureIdsOf(id)
    expect(features).toContain(405)
    expect(features).not.toContain(404)
    expect((await chosenOf(id)).sort()).toEqual([401, 402, 405])
    expect(await grantedSpellIdsOf(id)).toEqual([505])
  })

  it('refuse un remplacement sans manifestation pour remplacer, ou d\'une manifestation que le personnage n\'a pas choisie ici', async () => {
    const { id } = await createCharacter(db, createInput({ level: 5, featurePicks: [chain(), ...invocations(401, 402, 403)] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ featureReplacements: replacing(403) }))).rejects.toThrow(/exige une nouvelle option/)
    await expect(characterLevelUp(db, id, luInput({ featurePicks: invocations(405), featureReplacements: replacing(404) }))).rejects.toThrow(/n'est pas sur la fiche/)

    await db.insert(schema.characterFeatures).values({ characterSheetId: id, featureId: 404, currentUses: 0 })
    await expect(characterLevelUp(db, id, luInput({ featurePicks: invocations(405), featureReplacements: replacing(404) }))).rejects.toThrow(/n'a pas été choisie/)
  })

  it('un refus ne laisse aucune trace : la fiche garde sa manifestation et son niveau', async () => {
    const { id } = await createCharacter(db, createInput({ level: 5, featurePicks: [chain(), ...invocations(401, 402, 404)] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ featurePicks: invocations(401), featureReplacements: replacing(404) }))).rejects.toThrow(/déjà prise/)

    expect(await featureIdsOf(id)).toContain(404)
    expect(await grantedSpellIdsOf(id)).toEqual([504])
    const [cc] = await db.select().from(schema.characterClasses).where(eq(schema.characterClasses.characterSheetId, id))
    expect(cc.level).toBe(5)
  })
})

describe('characterLevelUp — classe des sorts appris (character_spells.class_id)', () => {
  const classOfSpell = async (sheetId: number, spellId: number) => {
    const [row] = await db.select().from(schema.characterSpells).where(and(
      eq(schema.characterSpells.characterSheetId, sheetId),
      eq(schema.characterSpells.spellId, spellId),
    ))
    return row?.classId
  }

  it('le sort appris au level-up porte la classe montée, et le familier de pacte aussi', async () => {
    const { id } = await createCharacter(db, createInput({ level: 2, featurePicks: invocations(401, 402) }), OWNER)
    await characterLevelUp(db, id, luInput({ featurePicks: [chain()], newSpellIds: [501] }))

    expect(await classOfSpell(id, 501)).toBe(WARLOCK)
    expect(await classOfSpell(id, 500)).toBe(WARLOCK)
  })

  it('multiclassage : les sorts de la classe rejointe portent cette classe, pas la principale', async () => {
    const { id } = await createCharacter(db, createInput({ classId: FIGHTER, level: 3, abilityScores: { str: 15 } }), OWNER)
    await characterLevelUp(db, id, luInput({ isMulticlass: true, newSpellIds: [501] }))

    expect(await classOfSpell(id, 501)).toBe(WARLOCK)
  })
})

describe('characterLevelUp — autorité serveur sur les sorts (F12)', () => {
  it('refuse un sort hors de la liste de la classe', async () => {
    const { id } = await createCharacter(db, createInput({ level: 2, featurePicks: invocations(401, 402) }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ newSpellIds: [500] })))
      .rejects.toThrow(/n'est pas dans la liste de la classe Occultiste/)
  })

  it('refuse plus de sorts connus que le niveau n\'en accorde (Occultiste 2 → 3 : un seul)', async () => {
    const { id } = await createCharacter(db, createInput({ level: 2, featurePicks: invocations(401, 402) }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ newSpellIds: [501, 600] })))
      .rejects.toThrow(/Trop de sorts \(2 pour 1/)
  })

  it('arcanum : le sort de niveau 6 au niveau 11 passe, un sort de niveau 9 est refusé', async () => {
    const { id } = await createCharacter(db, createInput({ level: 10, featurePicks: [chain(), ...invocations(401, 402)] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ arcaneMysteriumSpellId: 601 })))
      .rejects.toThrow(/arcanum mystique/)
    await characterLevelUp(db, id, luInput({ arcaneMysteriumSpellId: 600 }))
  })

  it('arcanum : refusé à un niveau qui n\'en accorde pas', async () => {
    const { id } = await createCharacter(db, createInput({ level: 4, featurePicks: [chain(), ...invocations(401, 402)] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ arcaneMysteriumSpellId: 600 })))
      .rejects.toThrow(/arcanum mystique/)
  })

  it('Pacte du grimoire : les sorts mineurs exigent cette faveur', async () => {
    const { id } = await createCharacter(db, createInput({ level: 2, featurePicks: invocations(401, 402) }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ featurePicks: [chain()], pactBoonCantripIds: [500] })))
      .rejects.toThrow(/Pacte du grimoire/)
  })
})

describe('characterLevelUp — autorité serveur sur l\'amélioration de caractéristiques (F12)', () => {
  const fighterAt = (level: number) => createCharacter(db, createInput({ classId: FIGHTER, level, abilityScores: { str: 15 } }), OWNER)
  const fighterLu = (over: Record<string, unknown>) => luInput({ classId: FIGHTER, ...over })

  it('+2 sur une caractéristique au palier 4 : accepté, les six clés (zéros compris) comme le front les envoie', async () => {
    const { id } = await fighterAt(3)
    await characterLevelUp(db, id, fighterLu({ asiChoice: 'asi', asiBonuses: { str: 2, dex: 0, con: 0, int: 0, wis: 0, cha: 0 } }))
    const rows = await db.select().from(schema.characterAbilityScoreImprovements).where(eq(schema.characterAbilityScoreImprovements.characterSheetId, id))
    expect(rows.map((r: { ability: string, amount: number }) => [r.ability, r.amount])).toEqual([['str', 2]])
  })

  it('+1 sur deux caractéristiques : accepté', async () => {
    const { id } = await fighterAt(3)
    await characterLevelUp(db, id, fighterLu({ asiChoice: 'asi', asiBonuses: { str: 1, dex: 1 } }))
  })

  it('un niveau sans palier d\'ASI : refusé', async () => {
    const { id } = await fighterAt(2)
    await expect(characterLevelUp(db, id, fighterLu({ asiChoice: 'asi', asiBonuses: { str: 2 } })))
      .rejects.toThrow(/n'accorde pas d'amélioration/)
  })

  it('+2 et +1 en même temps : refusé', async () => {
    const { id } = await fighterAt(3)
    await expect(characterLevelUp(db, id, fighterLu({ asiChoice: 'asi', asiBonuses: { str: 2, dex: 1 } })))
      .rejects.toThrow(/Répartition d'ASI/)
  })

  it('une caractéristique inconnue : refusée', async () => {
    const { id } = await fighterAt(3)
    await expect(characterLevelUp(db, id, fighterLu({ asiChoice: 'asi', asiBonuses: { luck: 2 } })))
      .rejects.toThrow(/Caractéristique inconnue/)
  })

  it('un don sans don choisi, ou des bonus sans choix d\'ASI : refusés', async () => {
    const { id } = await fighterAt(3)
    await expect(characterLevelUp(db, id, fighterLu({ asiChoice: 'feat' }))).rejects.toThrow(/Aucun don/)
    await expect(characterLevelUp(db, id, fighterLu({ asiBonuses: { str: 2 } }))).rejects.toThrow(/sans choix d'ASI/)
  })
})

describe('characterLevelUp — remplacement d\'un sort connu (B11b)', () => {
  const knownIds = async (sheetId: number) =>
    (await db.select().from(schema.characterSpells).where(eq(schema.characterSpells.characterSheetId, sheetId)))
      .map((r: { spellId: number }) => r.spellId)

  it('échange un sort connu contre un autre : l\'ancien disparaît, le nouveau s\'ajoute au sort dû', async () => {
    const { id } = await createCharacter(db, createInput({ level: 2, featurePicks: invocations(401, 402), spellIds: [501] }), OWNER)
    await characterLevelUp(db, id, luInput({ replacedSpellId: 501, newSpellIds: [502, 503] }))

    const ids = await knownIds(id)
    expect(ids).not.toContain(501)
    expect(ids).toEqual(expect.arrayContaining([502, 503]))
  })

  it('le remplaçant est compté en plus : sans lui, le remplacement est refusé', async () => {
    const { id } = await createCharacter(db, createInput({ level: 2, featurePicks: invocations(401, 402), spellIds: [501] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ replacedSpellId: 501 })))
      .rejects.toThrow(/sans sort pour le remplacer/)
  })

  it('un troisième sort malgré le remplacement : trop de sorts', async () => {
    const { id } = await createCharacter(db, createInput({ level: 2, featurePicks: invocations(401, 402), spellIds: [501] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ replacedSpellId: 501, newSpellIds: [502, 503, 600] })))
      .rejects.toThrow(/Trop de sorts \(3 pour 2/)
  })

  it('un sort qui n\'est pas sur la fiche, ou octroyé par autre chose que la classe : refusé', async () => {
    const { id } = await createCharacter(db, createInput({ level: 3, featurePicks: [chain(), ...invocations(401, 402)], spellIds: [501] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ replacedSpellId: 503, newSpellIds: [502] })))
      .rejects.toThrow(/n'est pas sur la fiche/)
    await expect(characterLevelUp(db, id, luInput({ replacedSpellId: 500, newSpellIds: [502] })))
      .rejects.toThrow(/n'est pas un sort connu/)
  })

  it('un refus ne retire rien de la fiche', async () => {
    const { id } = await createCharacter(db, createInput({ level: 2, featurePicks: invocations(401, 402), spellIds: [501] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ replacedSpellId: 501 }))).rejects.toThrow(CharacterValidationError)
    expect(await knownIds(id)).toContain(501)
  })
})

describe('Chevalier occulte — lanceur du tiers', () => {
  const fighterAt = (level: number, over: Record<string, unknown> = {}) =>
    createCharacter(db, createInput({ classId: FIGHTER, level, abilityScores: { str: 15 }, ...over }), OWNER)
  const slotsOf = async (sheetId: number) =>
    (await db.select().from(schema.characterSpellSlots).where(eq(schema.characterSpellSlots.characterSheetId, sheetId)))
      .map((s: { slotLevel: number, total: number }) => [s.slotLevel, s.total])
  const eldritchLu = (over: Record<string, unknown>) => luInput({ classId: FIGHTER, ...over })

  it('créé au niveau 3, il a ses sorts (deux d\'école libre au plus un), le Magicien pour liste, et ses emplacements du tiers', async () => {
    const { id } = await fighterAt(3, {
      subclassId: ELDRITCH_KNIGHT,
      spellIds: [SPELL.fireBolt, SPELL.mageHand, SPELL.shield, SPELL.magicMissile, SPELL.sleep],
    })
    expect(await slotsOf(id)).toEqual([[1, 2]])
    const spells = await db.select().from(schema.characterSpells).where(eq(schema.characterSpells.characterSheetId, id))
    expect(spells).toHaveLength(5)
    expect(spells.every((s: { classId: number }) => s.classId === FIGHTER)).toBe(true)
  })

  it('au niveau 3, un seul des trois sorts de niveau 1 peut sortir des écoles d\'abjuration et d\'évocation', async () => {
    await expect(fighterAt(3, { subclassId: ELDRITCH_KNIGHT, spellIds: [SPELL.shield, SPELL.sleep, SPELL.rayOfSickness] }))
      .rejects.toThrow(/n'est pas d'une école/)
  })

  it('trop de sorts mineurs ou de sorts pour le niveau : refusé', async () => {
    await expect(fighterAt(3, { subclassId: ELDRITCH_KNIGHT, spellIds: [SPELL.fireBolt, SPELL.mageHand, SPELL.shield, SPELL.magicMissile, SPELL.mageArmor, SPELL.sleep] }))
      .rejects.toThrow(/Trop de sorts/)
  })

  it('un Guerrier d\'une autre sous-classe n\'a aucun sort, ni emplacement', async () => {
    await expect(fighterAt(3, { subclassId: FIGHTER_SUBCLASS, spellIds: [SPELL.shield] })).rejects.toThrow(/n'est pas dans la liste de la classe Guerrier/)
    const { id } = await fighterAt(3, { subclassId: FIGHTER_SUBCLASS })
    expect(await slotsOf(id)).toEqual([])
  })

  it('en choisissant la sous-classe au niveau 3, il apprend ses sorts et reçoit ses emplacements', async () => {
    const { id } = await fighterAt(2)
    await characterLevelUp(db, id, eldritchLu({
      subclassId: ELDRITCH_KNIGHT,
      newCantripIds: [SPELL.fireBolt, SPELL.mageHand],
      newSpellIds: [SPELL.shield, SPELL.magicMissile, SPELL.sleep],
    }))
    expect(await slotsOf(id)).toEqual([[1, 2]])
  })

  it('les emplacements suivent la table du tiers : trois au niveau 4, puis quatre et deux au niveau 7', async () => {
    const { id } = await fighterAt(3, { subclassId: ELDRITCH_KNIGHT })
    await characterLevelUp(db, id, eldritchLu({ newSpellIds: [SPELL.shield] }))
    expect(await slotsOf(id)).toEqual([[1, 3]])
  })

  it('au niveau 4, le nouveau sort doit être d\'abjuration ou d\'évocation, pas d\'une autre école', async () => {
    const { id } = await fighterAt(3, { subclassId: ELDRITCH_KNIGHT })
    await expect(characterLevelUp(db, id, eldritchLu({ newSpellIds: [SPELL.rayOfSickness] }))).rejects.toThrow(/n'est pas d'une école/)
    await characterLevelUp(db, id, eldritchLu({ newSpellIds: [SPELL.mageArmor] }))
  })

  it('niveau 4 → 5 : aucun sort de plus, la table n\'avance pas', async () => {
    const { id } = await fighterAt(4, { subclassId: ELDRITCH_KNIGHT })
    await expect(characterLevelUp(db, id, eldritchLu({ newSpellIds: [SPELL.shield] }))).rejects.toThrow(/Trop de sorts/)
  })
})

describe('characterLevelUp — terrain du Cercle de la terre', () => {
  const druidAt = (level: number) => createCharacter(db, createInput({ classId: DRUID, level, hpBase: 8 * level, abilityScores: { wis: 15 } }), OWNER)
  const druidLu = (over: Record<string, unknown>) => luInput({ classId: DRUID, ...over })
  const picksOf = async (sheetId: number) =>
    (await db.select().from(schema.characterChoices).where(eq(schema.characterChoices.characterSheetId, sheetId)))
      .filter((c: { progressionId: number }) => c.progressionId === terrainProgressionId)
      .map((c: { selectedValue: string }) => c.selectedValue)

  it('en choisissant le Cercle de la terre au niveau 2, le terrain est enregistré', async () => {
    const { id } = await druidAt(1)
    await characterLevelUp(db, id, druidLu({ subclassId: EARTH_CIRCLE, choicePicks: [{ progressionId: terrainProgressionId, value: 'Forêt' }] }))
    expect(await picksOf(id)).toEqual(['Forêt'])
  })

  it('un terrain hors de la liste : refusé', async () => {
    const { id } = await druidAt(1)
    await expect(characterLevelUp(db, id, druidLu({ subclassId: EARTH_CIRCLE, choicePicks: [{ progressionId: terrainProgressionId, value: 'Lune' }] })))
      .rejects.toThrow(/n'est pas une option/)
  })

  it('un autre cercle, ou aucun : le terrain n\'est pas proposé', async () => {
    const { id } = await druidAt(1)
    await expect(characterLevelUp(db, id, druidLu({ subclassId: MOON_CIRCLE, choicePicks: [{ progressionId: terrainProgressionId, value: 'Forêt' }] })))
      .rejects.toThrow(/n'est pas proposé/)
    await expect(characterLevelUp(db, id, druidLu({ choicePicks: [{ progressionId: terrainProgressionId, value: 'Forêt' }] })))
      .rejects.toThrow(/n'est pas proposé/)
  })

  it('plus tard, le terrain déjà choisi n\'est pas redemandé', async () => {
    const { id } = await druidAt(1)
    await characterLevelUp(db, id, druidLu({ subclassId: EARTH_CIRCLE, choicePicks: [{ progressionId: terrainProgressionId, value: 'Désert' }] }))
    await expect(characterLevelUp(db, id, druidLu({ choicePicks: [{ progressionId: terrainProgressionId, value: 'Forêt' }] })))
      .rejects.toThrow(/n'est pas proposé/)
    expect(await picksOf(id)).toEqual(['Désert'])
  })
})

describe('characterLevelUp — validation serveur', () => {
  it('rejette une sous-classe n\'appartenant pas à la classe', async () => {
    const { id } = await createCharacter(db, createInput({ level: 2, featurePicks: invocations(401, 402) }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ subclassId: FIGHTER_SUBCLASS })))
      .rejects.toThrow(CharacterValidationError)
  })

  it('cohérence d\'édition (Lot A) : manifestation 5.5 sur une fiche 2014 → 422', async () => {
    const { id } = await createCharacter(db, createInput({ level: 4, featurePicks: [chain(), ...invocations(401, 402)] }), OWNER)
    await expect(characterLevelUp(db, id, luInput({ featurePicks: invocations(950) })))
      .rejects.toThrow(/édition/i)
  })
})
