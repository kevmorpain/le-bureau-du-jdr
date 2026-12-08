import { describe, it, expect, beforeAll } from 'vitest'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { and, eq } from 'drizzle-orm'
import * as schema from '../../server/db/schema'
import { createCharacter, createCharacterSchema, CharacterValidationError } from '../../server/utils/characterCreate'
import { loadClassFeatures } from '../../server/utils/catalogSources'
import { seedElfLineages } from '../../server/db/seeds/lib/seedElfLineages'
import { CLASS_SKILL_CHOICES } from '../../server/db/seeds/data/classSkills'
import { deriveChosenLineage } from '../../server/utils/lineageDerivation'
import { deriveAbilityScoreChoices } from '../../server/utils/abilityScoreDerivation'
import { deriveWeaponMasteries } from '../../server/utils/weaponMasteryDerivation'
import { WARLOCK_PACT_BOON_OPTIONS, WARLOCK_PROGRESSION_CONTRACT } from '../fixtures/warlockProgression'
import { replayMigrations } from '../fixtures/migrations'
import { classSpellcasting } from '../fixtures/spellcasting'

// La logique de création extraite est testée contre libsql, SANS la barrière d'auth (DI du `db`) :
// round-trip d'une création valide, dérivation serveur des emplacements de sorts, et VALIDATION
// serveur qui rejette les choix illégaux avant toute écriture.
// FK désactivées : on teste la création, pas l'intégrité référentielle (couverte par migrations.test.ts).

const WARLOCK = 1
const FIGHTER = 2
const FIGHTER_SUBCLASS = 10 // appartient au Guerrier
const OWNER = 1 // users.id est un integer

let client: Client
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any
// Structure Elfe base+lignées (D17) — seedée dans beforeAll pour tester le choix de lignée à la création.
let elfBaseId: number
let highElfLineageId: number
let elfLineageProgId: number
let triadeProgId: number
let weaponMasteryProgId: number
let pactProgId: number
let invocationsProgId: number

const pactPick = (featureId: number) => ({ progressionId: pactProgId, featureId })
const invocationPicks = (...featureIds: number[]) => featureIds.map(featureId => ({ progressionId: invocationsProgId, featureId }))

// 1 PV par niveau : la borne basse, valable pour toute classe.
function baseInput(over: Partial<Parameters<typeof createCharacter>[1]> = {}) {
  return createCharacterSchema.parse({
    name: 'Test',
    hpBase: over.level ?? 1,
    classId: FIGHTER,
    level: 1,
    speciesId: 1,
    abilityScores: { str: 15, dex: 14, con: 13 },
    classSkills: [],
    classSavingThrows: [],
    backgroundSkills: [],
    spellIds: [],
    ...over,
  })
}

beforeAll(async () => {
  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  db = drizzle(client, { schema, casing: 'snake_case' })

  // Référentiels (cibles de FK — libsql applique les FK) : école de magie, propriétaire,
  // espèce (speciesId est notNull sur character_sheets), caractéristiques.
  await db.insert(schema.magicSchools).values({ id: 1, name: 'Invocation' })
  await db.insert(schema.users).values({ id: OWNER, provider: 'discord', providerUserId: 'x', name: 'Testeur' })
  await db.insert(schema.characterSpecies).values({ id: 1, name: 'Humain', size: 'medium', speed: 30 })
  // Espèce 5.5 (Goliath) — sert la garde de cohérence d'édition (Lot A) : incompatible avec
  // une classe 2014. Tout le reste de la fixture est en '5' (défaut).
  await db.insert(schema.characterSpecies).values({ id: 9, name: 'Goliath', size: 'medium', speed: 30, ruleset: '5.5' })
  await db.insert(schema.abilityScores).values(
    ['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id.toUpperCase() })),
  )

  await db.insert(schema.classes).values([
    { id: WARLOCK, name: 'Occultiste', hitDice: '1d8', spellcastingType: 'pact', spellRules: classSpellcasting('Occultiste').spellRules },
    { id: FIGHTER, name: 'Guerrier', hitDice: '1d10', spellcastingType: 'none' },
  ])
  await db.insert(schema.subclasses).values({ id: FIGHTER_SUBCLASS, classId: FIGHTER, name: 'Champion' })

  // Features propriétaires + progressions de l'Occultiste (= contrat 5a → catalogue de validation)
  for (let i = 0; i < WARLOCK_PROGRESSION_CONTRACT.length; i++) {
    const c = WARLOCK_PROGRESSION_CONTRACT[i]!
    await db.insert(schema.features).values({ id: 100 + i, name: c.ownerName, featureType: c.ownerFeatureType, classId: WARLOCK, levelRequired: c.ownerLevelRequired })
    const [progression] = await db.insert(schema.progression).values({ featureId: 100 + i, kind: c.kind, count: c.count, optionSource: c.optionSource, replaceable: c.replaceable }).returning()
    if (c.kind === 'pact_boon') pactProgId = progression.id
    if (c.kind === 'invocations') invocationsProgId = progression.id
  }
  // Options de pacte : ids 410 (Chaîne), 411 (Lame), 412 (Tome), dans l'ordre du contrat.
  await db.insert(schema.features).values(WARLOCK_PACT_BOON_OPTIONS.map((o, i) => ({
    id: 410 + i, name: o.name, featureType: o.featureType, classId: WARLOCK, levelRequired: o.levelRequired, tag: o.tag,
  })))

  await db.insert(schema.features).values([
    { id: 200, name: 'Incantation occulte', featureType: 'class_feature', classId: WARLOCK, levelRequired: 1 }, // passif, non tagué
    { id: 300, name: 'Second souffle', featureType: 'class_feature', classId: FIGHTER, levelRequired: 1 }, // passif Guerrier
  ])

  // Owner de choix de SOUS-CLASSE (F2, option B) : type `choice_carrier` → lu par le catalogue mais
  // JAMAIS matérialisé par le sweep de grants passifs, bien que ce soit une feature de classe de
  // niveau ≤ à celui du perso. Porte une progression `subclass` (réaliste, Champion déjà seedé).
  await db.insert(schema.features).values({ id: 250, name: 'Archétype martial', featureType: 'choice_carrier', classId: FIGHTER, levelRequired: 1 })
  await db.insert(schema.progression).values({ featureId: 250, kind: 'subclass', count: { op: 'fixed', value: 1 }, optionSource: { type: 'subclasses' }, replaceable: false })

  // Owner de choix de COMPÉTENCES DE CLASSE (F3 tranche 3) : progression `skill` → le pick va en
  // character_choices, dérivé à la lecture (plus matérialisé en character_skills).
  await db.insert(schema.features).values({ id: 260, name: 'Compétences de classe', featureType: 'choice_carrier', classId: FIGHTER, levelRequired: 1 })
  await db.insert(schema.progression).values({ featureId: 260, kind: 'skill', count: { op: 'fixed', value: CLASS_SKILL_CHOICES['5'].Guerrier!.count }, optionSource: { type: 'skills', from: CLASS_SKILL_CHOICES['5'].Guerrier!.from }, replaceable: false })

  await db.insert(schema.features).values([
    { id: 401, name: 'Regard de deux esprits', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 1, tag: 'invocation' },
    { id: 402, name: 'Armure des ombres', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 1, tag: 'invocation' },
    { id: 403, name: 'Maître des masques', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 1, tag: 'invocation' },
  ])
  // 401 octroie « Armure de mage » (spell_grant) → doit être matérialisé (source='invocation').
  // Sort DIFFÉRENT du familier du Pacte de la Chaîne, pour éviter la collision d'unicité
  // (character_spells est unique par (sheet, spell) : deux sources ne peuvent porter le même sort).
  const [eff] = await db.insert(schema.effects).values({ type: 'spell_grant', value: { level: 1, spellcastingAbility: 'cha', spellName: 'Armure de mage', countPerLongRest: 0 } }).returning()
  await db.insert(schema.featureEffects).values({ featureId: 401, effectId: eff.id })

  // Don Doué : `feat` + marqueur skilled_choice, pour tester la persistance des choix (compétences/outils).
  await db.insert(schema.features).values({ id: 810, name: 'Doué', featureType: 'feat', levelRequired: 1 })
  const [skilledEff] = await db.insert(schema.effects).values({ type: 'other', value: { kind: 'skilled_choice' } }).returning()
  await db.insert(schema.featureEffects).values({ featureId: 810, effectId: skilledEff.id })

  await db.insert(schema.spells).values([
    { id: 500, name: 'Appel de familier', level: 1, castingTime: '1 action', range: 0, duration: '1 heure', schoolId: 1 },
    { id: 501, name: 'Armure de mage', level: 1, castingTime: '1 action', range: 0, duration: '8 heures', schoolId: 1 },
    { id: 600, name: 'Cercle de mort', level: 6, castingTime: '1 action', range: 0, duration: 'Instantané', schoolId: 1 },
    { id: 601, name: 'Portail', level: 9, castingTime: '1 action', range: 0, duration: 'Instantané', schoolId: 1 },
    { id: 502, name: 'Maléfice', level: 1, castingTime: '1 action', range: 0, duration: '1 heure', schoolId: 1 },
  ])
  await db.insert(schema.spellClasses).values([{ spellId: 600, classId: WARLOCK }, { spellId: 601, classId: WARLOCK }, { spellId: 502, classId: WARLOCK }])

  // Progression `ability_scores` (triade d'origine 2024) — pour tester le pick composite C3.
  await db.insert(schema.features).values({ id: 700, name: 'Bonus d\'origine', featureType: 'background_feature', levelRequired: 1 })
  const [triadeProg] = await db.insert(schema.progression).values({
    featureId: 700,
    kind: 'ability_scores',
    count: { op: 'fixed', value: 1 },
    optionSource: { type: 'abilities', from: ['str', 'dex', 'con', 'int', 'wis', 'cha'], distributions: ['2+1', '1+1+1'] },
    replaceable: false,
  }).returning()
  triadeProgId = triadeProg.id
  await db.insert(schema.backgrounds).values({ id: 70, name: 'Historique à triade' })
  await db.insert(schema.backgroundFeatures).values({ backgroundId: 70, featureId: 700 })

  // Progression `weapon_mastery` (maîtrise d'armes 2024) — pour tester le pick composite C4.
  await db.insert(schema.features).values({ id: 800, name: 'Maîtrise d\'armes', featureType: 'class_feature', classId: FIGHTER, levelRequired: 1 })
  const [wmProg] = await db.insert(schema.progression).values({
    featureId: 800,
    kind: 'weapon_mastery',
    count: { op: 'fixed', value: 2 },
    optionSource: { type: 'proficient_weapons' },
    replaceable: true,
  }).returning()
  weaponMasteryProgId = wmProg.id

  // Structure Elfe base + 3 lignées (D17) — pour tester le choix de lignée à la création.
  await seedElfLineages(db)
  const [elfBase] = await db.select().from(schema.characterSpecies)
    .where(and(eq(schema.characterSpecies.name, 'Elfe'), eq(schema.characterSpecies.ruleset, '5')))
  elfBaseId = elfBase.id
  const [highElf] = await db.select().from(schema.speciesLineages)
    .where(and(eq(schema.speciesLineages.speciesId, elfBaseId), eq(schema.speciesLineages.name, 'Haut-elfe')))
  highElfLineageId = highElf.id
  const [prog] = await db.select({ id: schema.progression.id }).from(schema.progression)
    .innerJoin(schema.speciesFeatures, eq(schema.speciesFeatures.featureId, schema.progression.featureId))
    .where(and(eq(schema.progression.kind, 'lineage'), eq(schema.speciesFeatures.speciesId, elfBaseId)))
  elfLineageProgId = prog.id
}, 60000) // rejoue toute la chaîne de migrations + seed → au-delà du timeout de hook par défaut (10s)

// Round-trip : créations valides

describe('createCharacter — round-trip Guerrier niveau 1', () => {
  it('persiste fiche, classe, feature passive, caracs, compétences ; pas d\'emplacement de sort', async () => {
    const { id } = await createCharacter(db, baseInput({
      classId: FIGHTER, level: 1, hpBase: 10,
      // @ts-expect-error champ retiré du schéma : envoyé par un ancien client, il est ignoré
      classSkills: ['athletics'], classSavingThrows: ['str'],
    }), OWNER)

    const [sheet] = await db.select().from(schema.characterSheets).where(eq(schema.characterSheets.id, id))
    expect(sheet.ownerId).toBe(OWNER)
    expect(sheet.hpBase).toBe(10)

    const classes = await db.select().from(schema.characterClasses).where(eq(schema.characterClasses.characterSheetId, id))
    expect(classes).toHaveLength(1)
    expect(classes[0].classId).toBe(FIGHTER)
    expect(classes[0].isMain).toBe(true)

    const feats = await db.select().from(schema.characterFeatures).where(eq(schema.characterFeatures.characterSheetId, id))
    expect(feats.map((f: { featureId: number }) => f.featureId)).toContain(300) // Second souffle (passif)

    // La compétence de classe choisie est un choix, dérivé à la lecture ; le JS (str) l'est du porteur de la classe.
    const overrides = await db.select().from(schema.characterProficiencyOverrides).where(eq(schema.characterProficiencyOverrides.characterSheetId, id))
    expect(overrides).toEqual([])
    const choices = await db.select({ v: schema.characterChoices.selectedValue }).from(schema.characterChoices).where(eq(schema.characterChoices.characterSheetId, id))
    expect(choices.map((c: { v: string | null }) => c.v).sort()).toEqual(['athletics'])

    const slots = await db.select().from(schema.characterSpellSlots).where(eq(schema.characterSpellSlots.characterSheetId, id))
    expect(slots).toHaveLength(0) // Guerrier = non-lanceur
  })
})

describe('createCharacter — don Doué (choix compétences/outils)', () => {
  it('persiste les compétences et outils choisis dans character_features.choices', async () => {
    const { id } = await createCharacter(db, baseInput({
      bonusFeatureId: 810,
      bonusFeatChoices: { skills: ['perception', 'stealth'], tools: ['Outils de voleur'] },
    }), OWNER)

    const [feat] = await db.select().from(schema.characterFeatures)
      .where(and(eq(schema.characterFeatures.characterSheetId, id), eq(schema.characterFeatures.featureId, 810)))
    expect(feat.source).toBe('bonus')
    expect(feat.choices).toEqual({ skills: ['perception', 'stealth'], tools: ['Outils de voleur'] })
  })

  it('rejette un outil ou une compétence inconnus (validation de membership)', () => {
    expect(() => baseInput({ bonusFeatureId: 810, bonusFeatChoices: { tools: ['Bâton magique'] } })).toThrow()
    // @ts-expect-error compétence inconnue, que le schéma doit rejeter
    expect(() => baseInput({ bonusFeatureId: 810, bonusFeatChoices: { skills: ['voler'] } })).toThrow()
    expect(() => baseInput({ bonusFeatureId: 810, bonusFeatChoices: { languages: ['Elfique'] } })).toThrow()
    expect(() => baseInput({ bonusFeatureId: 810, bonusFeatChoices: { languages: ['elvish'] } })).not.toThrow()
  })
})

describe('createCharacter — identité & description (lot 1)', () => {
  it('persiste apparence, divinité, histoire, alliés et portrait saisis au builder', async () => {
    const { id } = await createCharacter(db, baseInput({
      name: 'Ambroise',
      age: '27 ans', height: '1,75 m', weight: '68 kg',
      eyes: 'Verts', hair: 'Bruns', skin: 'Hâlée',
      deity: 'Tyr',
      backstory: 'Orphelin de Neverwinter.',
      allies: 'Ordre du Gantelet',
      portraitUrl: 'https://exemple.test/ambroise.png',
    }), OWNER)

    const [sheet] = await db.select().from(schema.characterSheets).where(eq(schema.characterSheets.id, id))
    expect(sheet).toMatchObject({
      name: 'Ambroise',
      age: '27 ans', height: '1,75 m', weight: '68 kg',
      eyes: 'Verts', hair: 'Bruns', skin: 'Hâlée',
      deity: 'Tyr',
      backstory: 'Orphelin de Neverwinter.',
      allies: 'Ordre du Gantelet',
      portraitUrl: 'https://exemple.test/ambroise.png',
    })
  })

  it('création sans description : colonnes vides, jamais NULL (contrat NOT NULL de la migration)', async () => {
    const { id } = await createCharacter(db, baseInput(), OWNER)

    const [sheet] = await db.select().from(schema.characterSheets).where(eq(schema.characterSheets.id, id))
    expect(sheet).toMatchObject({
      age: '', height: '', weight: '', eyes: '', hair: '', skin: '',
      deity: '', backstory: '', allies: '', portraitUrl: '',
    })
  })
})

describe('createCharacter — owner de choix invisible (choice_carrier, F2 option B)', () => {
  it('ne matérialise PAS la porteuse du choix de sous-classe, mais matérialise le class_feature passif', async () => {
    const { id } = await createCharacter(db, baseInput({ classId: FIGHTER, level: 1 }), OWNER)
    const ids = (await db.select().from(schema.characterFeatures).where(eq(schema.characterFeatures.characterSheetId, id)))
      .map((f: { featureId: number }) => f.featureId)
    expect(ids).toContain(300) // « Second souffle » (class_feature passif) → matérialisé
    expect(ids).not.toContain(250) // « Archétype martial » (choice_carrier) → invisible
  })
})

describe('createCharacter — pick de sous-classe → character_choices (F2, tranche 2)', () => {
  it('enregistre le pick en character_choices.selectedSubclassId ET conserve character_classes.subclassId', async () => {
    const { id } = await createCharacter(db, baseInput({ classId: FIGHTER, level: 3, subclassId: FIGHTER_SUBCLASS }), OWNER)

    // Projection dénormalisée conservée (read-model / matérialisation des features de sous-classe).
    const [cc] = await db.select().from(schema.characterClasses).where(eq(schema.characterClasses.characterSheetId, id))
    expect(cc.subclassId).toBe(FIGHTER_SUBCLASS)

    // Source de la décision : une ligne character_choices rattachée à la progression `subclass` (owner 250).
    const [prog] = await db.select({ id: schema.progression.id }).from(schema.progression).where(eq(schema.progression.featureId, 250))
    const choices = await db.select().from(schema.characterChoices).where(eq(schema.characterChoices.characterSheetId, id))
    const sub = choices.find((c: { selectedSubclassId: number | null }) => c.selectedSubclassId === FIGHTER_SUBCLASS)
    expect(sub, 'character_choices du pick de sous-classe').toBeDefined()
    expect(sub!.progressionId).toBe(prog.id)
  })
})

describe('createCharacter — maîtrises (volet B étape 3)', () => {
  it('ne matérialise PLUS les maîtrises de BASE (armes/armures de classe), garde les langues de l\'Humain variant', async () => {
    const { id } = await createCharacter(db, baseInput({
      classId: FIGHTER, level: 1,
      armorProficiencyKeys: ['all_armor', 'shield'],
      weaponProficiencyKeys: ['simple_weapons', 'martial_weapons'],
      selectedLanguages: ['elvish'],
    }), OWNER)

    // Plus AUCUNE ligne d'arme/armure : dérivées du porteur de classe (étape 4). Seules restent les
    // langues de l'Humain variant, faute d'espèce liée qui porte son choix.
    const overrides = await db.select().from(schema.characterProficiencyOverrides).where(eq(schema.characterProficiencyOverrides.characterSheetId, id))
    expect(overrides.map((o: { proficiencyType: string, value: string }) => `${o.proficiencyType}:${o.value}`).sort())
      .toEqual(['language:elvish'])
  })
})

describe('createCharacter — round-trip Occultiste niveau 3 (pacte + manifestation)', () => {
  it('dérive les emplacements de pacte, persiste le pacte, la manifestation et son sort octroyé', async () => {
    const { id } = await createCharacter(db, baseInput({
      classId: WARLOCK, level: 3,
      featurePicks: [pactPick(410), ...invocationPicks(401)],
    }), OWNER)

    const [cc] = await db.select().from(schema.characterClasses).where(eq(schema.characterClasses.characterSheetId, id))
    expect(cc.pactBoon).toBe('chain')

    // Emplacements de pacte DÉRIVÉS serveur : niveau 3 → 2 emplacements de niveau 2
    const slots = await db.select().from(schema.characterSpellSlots).where(eq(schema.characterSpellSlots.characterSheetId, id))
    expect(slots).toHaveLength(1)
    expect(slots[0].slotType).toBe('pact_magic')
    expect(slots[0].slotLevel).toBe(2)
    expect(slots[0].total).toBe(2)

    const feats = await db.select().from(schema.characterFeatures).where(eq(schema.characterFeatures.characterSheetId, id))
    expect(feats.map((f: { featureId: number }) => f.featureId)).toContain(401) // manifestation choisie
    expect(feats.map((f: { featureId: number }) => f.featureId)).toContain(200) // passif warlock
    expect(feats.map((f: { featureId: number }) => f.featureId)).toContain(410) // Pacte de la Chaîne
    expect(feats.map((f: { featureId: number }) => f.featureId)).not.toContain(100) // porteur « Faveur de pacte » invisible

    // Chaque option est aussi une décision, consignée sur son point de choix.
    const choices = await db.select().from(schema.characterChoices).where(eq(schema.characterChoices.characterSheetId, id))
    expect(choices.map((c: { progressionId: number, selectedFeatureId: number }) => [c.progressionId, c.selectedFeatureId]).sort())
      .toEqual([[pactProgId, 410], [invocationsProgId, 401]].sort())

    const spells = await db.select().from(schema.characterSpells).where(eq(schema.characterSpells.characterSheetId, id))
    const bySource = new Map(spells.map((s: { source: string | null, spellId: number }) => [s.source, s.spellId]))
    expect(bySource.get('pact_chain')).toBe(500) // familier (Pacte de la Chaîne)
    expect(bySource.get('invocation')).toBe(501) // « Armure de mage » octroyé par la manifestation 401
  })

  it('chaque pacte donne sa propre ligne, et sans pacte aucune n\'est posée', async () => {
    const featureIdsOf = async (sheetId: number) => (await db.select().from(schema.characterFeatures)
      .where(eq(schema.characterFeatures.characterSheetId, sheetId)) as { featureId: number }[]).map(f => f.featureId)

    const blade = await createCharacter(db, baseInput({ classId: WARLOCK, level: 3, featurePicks: [pactPick(411)] }), OWNER)
    const tome = await createCharacter(db, baseInput({ classId: WARLOCK, level: 3, featurePicks: [pactPick(412)] }), OWNER)
    const none = await createCharacter(db, baseInput({ classId: WARLOCK, level: 2 }), OWNER)

    expect((await featureIdsOf(blade.id)).filter(id => id >= 410 && id <= 412)).toEqual([411])
    expect((await featureIdsOf(tome.id)).filter(id => id >= 410 && id <= 412)).toEqual([412])
    expect((await featureIdsOf(none.id)).filter(id => id >= 410 && id <= 412)).toEqual([])
  })

  it('preparedSpellIds : seuls ces sorts sont préparés, les autres restent connus (grimoire)', async () => {
    const { id } = await createCharacter(db, baseInput({ classId: WARLOCK, level: 3, spellIds: [502], preparedSpellIds: [] }), OWNER)
    const [row] = await db.select().from(schema.characterSpells).where(and(
      eq(schema.characterSpells.characterSheetId, id),
      eq(schema.characterSpells.spellId, 502),
    ))
    expect(row).toMatchObject({ isKnown: true, isPrepared: false })
  })

  it('sans preparedSpellIds : tout est préparé, comme avant', async () => {
    const { id } = await createCharacter(db, baseInput({ classId: WARLOCK, level: 3, spellIds: [502] }), OWNER)
    const [row] = await db.select().from(schema.characterSpells).where(and(
      eq(schema.characterSpells.characterSheetId, id),
      eq(schema.characterSpells.spellId, 502),
    ))
    expect(row.isPrepared).toBe(true)
  })

  it('un sort préparé qui n\'est pas dans les sorts choisis → rejet', async () => {
    await expect(createCharacter(db, baseInput({ classId: WARLOCK, level: 3, spellIds: [502], preparedSpellIds: [600] }), OWNER))
      .rejects.toThrow(/ne fait pas partie des sorts choisis/)
  })

  it('rattache à l\'Occultiste chaque sort qu\'il apprend (colonne class_id)', async () => {
    const { id } = await createCharacter(db, baseInput({
      classId: WARLOCK, level: 3,
      featurePicks: [pactPick(410), ...invocationPicks(401)],
      spellIds: [502],
    }), OWNER)

    const spells = await db.select().from(schema.characterSpells).where(eq(schema.characterSpells.characterSheetId, id))
    expect(spells.length).toBeGreaterThanOrEqual(3)
    expect(spells.map((s: { classId: number | null }) => s.classId)).toEqual(spells.map(() => WARLOCK))
  })
})

// Validation serveur : rejets

describe('createCharacter — validation serveur (rejette les choix illégaux)', () => {
  it('sous-classe n\'appartenant pas à la classe → 422', async () => {
    await expect(createCharacter(db, baseInput({ classId: WARLOCK, level: 3, subclassId: FIGHTER_SUBCLASS }), OWNER))
      .rejects.toThrow(CharacterValidationError)
  })

  it('manifestation inconnue / non taguée → rejet', async () => {
    await expect(createCharacter(db, baseInput({ classId: WARLOCK, level: 3, featurePicks: invocationPicks(999999) }), OWNER))
      .rejects.toThrow(/n'est pas proposée/)
  })

  it('trop de manifestations pour le niveau (3 pour un max de 2 au niveau 3) → rejet', async () => {
    await expect(createCharacter(db, baseInput({ classId: WARLOCK, level: 3, featurePicks: invocationPicks(401, 402, 403) }), OWNER))
      .rejects.toThrow(/Trop de choix/)
  })

  it('faveur de pacte à un niveau trop bas (Occultiste 2) → rejet', async () => {
    await expect(createCharacter(db, baseInput({ classId: WARLOCK, level: 2, featurePicks: [pactPick(411)] }), OWNER))
      .rejects.toThrow(/n'est pas proposé à ce personnage/)
  })

  it('sort d\'arcanum illégal (sort niv. 9 pour l\'arcanum niv. 6 d\'un occultiste 11) → rejet', async () => {
    await expect(createCharacter(db, baseInput({ classId: WARLOCK, level: 11, arcaneMysteria: [{ spellLevel: 6, spellId: 601 }] }), OWNER))
      .rejects.toThrow(CharacterValidationError)
  })

  it('arcanum d\'un palier non débloqué (arcanum niv. 9 pour un occultiste 11) → rejet', async () => {
    await expect(createCharacter(db, baseInput({ classId: WARLOCK, level: 11, arcaneMysteria: [{ spellLevel: 9, spellId: 601 }] }), OWNER))
      .rejects.toThrow(CharacterValidationError)
  })

  it('sort d\'arcanum légal (sort niv. 6 pour l\'arcanum niv. 6 d\'un occultiste 11) → accepté', async () => {
    const { id } = await createCharacter(db, baseInput({ classId: WARLOCK, level: 11, arcaneMysteria: [{ spellLevel: 6, spellId: 600 }] }), OWNER)
    const spells = await db.select().from(schema.characterSpells).where(eq(schema.characterSpells.characterSheetId, id))
    expect(spells.some((s: { spellId: number, source: string | null }) => s.spellId === 600 && s.source === 'arcanum_6')).toBe(true)
  })

  it('arcanums CUMULATIFS (occultiste 17) : niv. 6 ET niv. 9 → deux sources distinctes écrites', async () => {
    const { id } = await createCharacter(db, baseInput({
      classId: WARLOCK,
      level: 17,
      arcaneMysteria: [{ spellLevel: 6, spellId: 600 }, { spellLevel: 9, spellId: 601 }],
    }), OWNER)
    const spells = await db.select().from(schema.characterSpells).where(eq(schema.characterSpells.characterSheetId, id))
    const arcana = spells
      .filter((s: { source: string | null }) => s.source?.startsWith('arcanum_'))
      .map((s: { spellId: number, source: string | null }) => ({ spellId: s.spellId, source: s.source }))
      .sort((a: { source: string | null }, b: { source: string | null }) => (a.source! < b.source! ? -1 : 1))
    expect(arcana).toEqual([
      { spellId: 600, source: 'arcanum_6' },
      { spellId: 601, source: 'arcanum_9' },
    ])
  })
})

// Cohérence d'édition : garde défense-en-profondeur (Lot A)

describe('createCharacter — cohérence d\'édition (garde Lot A)', () => {
  const GOLIATH_55 = 9 // espèce ruleset '5.5'

  it('requête forgée : espèce 5.5 sur une classe 2014 → 422 (avant toute écriture)', async () => {
    await expect(createCharacter(db, baseInput({ classId: FIGHTER, level: 1, speciesId: GOLIATH_55 }), OWNER))
      .rejects.toThrow(/édition/i)
  })

  it('création 2014 normale : la fiche est estampillée ruleset \'5\' (no-op)', async () => {
    const { id } = await createCharacter(db, baseInput({ classId: FIGHTER, level: 1 }), OWNER)
    const [sheet] = await db.select().from(schema.characterSheets).where(eq(schema.characterSheets.id, id))
    expect(sheet.ruleset).toBe('5')
  })
})

// Triade d'origine 2024 : pick composite ability_scores (C3)

describe('createCharacter — triade d\'origine 2024 (ability_scores, C3)', () => {
  it('répartition valide → character_choices.payload écrit + dérivé par le serveur', async () => {
    const { id } = await createCharacter(db, baseInput({
      classId: FIGHTER, level: 1, backgroundId: 70,
      abilityScoreChoices: [{ progressionId: triadeProgId, payload: { str: 2, dex: 1 } }],
    }), OWNER)

    const choices = await db.select().from(schema.characterChoices)
      .where(and(eq(schema.characterChoices.characterSheetId, id), eq(schema.characterChoices.progressionId, triadeProgId)))
    expect(choices).toHaveLength(1)
    expect(choices[0].payload).toEqual({ str: 2, dex: 1 })

    // Dérivation serveur (ce que la fiche exposera dans originAbilityBonuses).
    expect(await deriveAbilityScoreChoices(db, id)).toEqual({ str: 2, dex: 1 })
  })

  it('la triade d\'un autre historique, ou prise deux fois → 422', async () => {
    const choice = { progressionId: triadeProgId, payload: { str: 2, dex: 1 } }
    await expect(createCharacter(db, baseInput({ classId: FIGHTER, level: 1, abilityScoreChoices: [choice] }), OWNER))
      .rejects.toThrow(/n'est pas proposé/)
    await expect(createCharacter(db, baseInput({ classId: FIGHTER, level: 1, backgroundId: 70, abilityScoreChoices: [choice, choice] }), OWNER))
      .rejects.toThrow(/deux fois/)
  })

  it('répartition illégale (2+2, hors distributions) → 422', async () => {
    await expect(createCharacter(db, baseInput({
      classId: FIGHTER, level: 1,
      abilityScoreChoices: [{ progressionId: triadeProgId, payload: { str: 2, dex: 2 } }],
    }), OWNER)).rejects.toThrow(CharacterValidationError)
  })

  it('progression inexistante ou non-triade → 422', async () => {
    await expect(createCharacter(db, baseInput({
      classId: FIGHTER, level: 1,
      abilityScoreChoices: [{ progressionId: 999999, payload: { str: 2, dex: 1 } }],
    }), OWNER)).rejects.toThrow(CharacterValidationError)
  })
})

// Maîtrise d'armes 2024 : pick composite weapon_mastery (C4)

describe('createCharacter — maîtrise d\'armes 2024 (weapon_mastery, C4)', () => {
  it('armes choisies → une ligne character_choices.selected_value par arme + dérivées par le serveur', async () => {
    const { id } = await createCharacter(db, baseInput({
      classId: FIGHTER, level: 1,
      weaponMasteryChoices: [{ progressionId: weaponMasteryProgId, weapons: ['épée longue', 'dague'] }],
    }), OWNER)

    const choices = await db.select().from(schema.characterChoices)
      .where(and(eq(schema.characterChoices.characterSheetId, id), eq(schema.characterChoices.progressionId, weaponMasteryProgId)))
    expect(choices.map((c: { selectedValue: string | null }) => c.selectedValue).sort()).toEqual(['dague', 'épée longue'])

    expect((await deriveWeaponMasteries(db, id)).sort()).toEqual(['dague', 'épée longue'])
  })

  it('progression non-weapon_mastery (ici la triade) → 422', async () => {
    await expect(createCharacter(db, baseInput({
      classId: FIGHTER, level: 1,
      weaponMasteryChoices: [{ progressionId: triadeProgId, weapons: ['épée longue'] }],
    }), OWNER)).rejects.toThrow(CharacterValidationError)
  })
})

// Choix de lignée à la création (D17, lot 5a)

describe('createCharacter — lignée (D17)', () => {
  it('elfe base + lignée Haut-elfe → character_choices écrit, fiche sur la base, lignée dérivée', async () => {
    const { id } = await createCharacter(db, baseInput({
      classId: FIGHTER, level: 1, speciesId: elfBaseId, selectedLineageId: highElfLineageId,
    }), OWNER)

    const [sheet] = await db.select().from(schema.characterSheets).where(eq(schema.characterSheets.id, id))
    expect(sheet.speciesId).toBe(elfBaseId)

    const choices = await db.select().from(schema.characterChoices).where(eq(schema.characterChoices.characterSheetId, id))
    expect(choices).toHaveLength(1)
    expect(choices[0].selectedLineageId).toBe(highElfLineageId)
    expect(choices[0].progressionId).toBe(elfLineageProgId)

    // La fiche dérive bien la lignée choisie (Haut-elfe → Int +1 entre autres).
    const derived = await deriveChosenLineage(db, id, elfBaseId, 1)
    expect(derived.features.length).toBeGreaterThan(0)
    const effects = derived.features.flatMap((f: { feature: { featureEffects: { effect: { type: string, value: unknown } }[] } }) =>
      f.feature.featureEffects.map(fe => ({ type: fe.effect.type, value: fe.effect.value })))
    expect(effects).toContainEqual({ type: 'ability_increase', value: { ability: 'int', amount: 1 } })
  })

  it('lignée n\'appartenant pas à l\'espèce (Humain + lignée elfe) → rejet', async () => {
    await expect(createCharacter(db, baseInput({ speciesId: 1, selectedLineageId: highElfLineageId }), OWNER))
      .rejects.toThrow(CharacterValidationError)
  })

  it('lignée choisie sans espèce → rejet', async () => {
    await expect(createCharacter(db, baseInput({ speciesId: null, selectedLineageId: highElfLineageId }), OWNER))
      .rejects.toThrow(CharacterValidationError)
  })

  it('sans lignée (création classique) → aucun character_choices (no-op, non-régression)', async () => {
    const { id } = await createCharacter(db, baseInput({ classId: FIGHTER, level: 1, speciesId: 1 }), OWNER)
    const choices = await db.select().from(schema.characterChoices).where(eq(schema.characterChoices.characterSheetId, id))
    expect(choices).toHaveLength(0)
  })
})

// Le builder projette les effets annoncés par /api/catalog/class-features : ce sont ceux que la création attribue.
describe('createCharacter — capacités passives annoncées au builder (loadClassFeatures)', () => {
  beforeAll(async () => {
    await db.insert(schema.effects).values([
      { id: 9101, type: 'initiative_bonus', value: { amount: 1 } },
      { id: 9102, type: 'ability_increase', value: { ability: 'str', amount: 4 } },
      { id: 9103, type: 'hp_per_level', value: { amount: 1 } },
    ])
    await db.insert(schema.features).values([
      { id: 910, name: 'Capacité niveau 1', featureType: 'class_feature', classId: FIGHTER, levelRequired: 1 },
      { id: 911, name: 'Capacité niveau 5', featureType: 'class_feature', classId: FIGHTER, levelRequired: 5 },
      { id: 912, name: 'Capacité de sous-classe', featureType: 'subclass_feature', subclassId: FIGHTER_SUBCLASS, levelRequired: 3 },
      { id: 913, name: 'Option taguée', featureType: 'class_feature', classId: FIGHTER, levelRequired: 1, tag: 'fighting_style' },
    ])
    await db.insert(schema.featureEffects).values([
      { featureId: 910, effectId: 9101 },
      { featureId: 911, effectId: 9102 },
      { featureId: 912, effectId: 9103 },
      { featureId: 913, effectId: 9101 },
    ])
  })

  const byJson = (a: unknown, b: unknown) => JSON.stringify(a).localeCompare(JSON.stringify(b))

  const attributedEffects = async (sheetId: number) =>
    (await db.select({ type: schema.effects.type, value: schema.effects.value })
      .from(schema.characterFeatures)
      .innerJoin(schema.featureEffects, eq(schema.featureEffects.featureId, schema.characterFeatures.featureId))
      .innerJoin(schema.effects, eq(schema.effects.id, schema.featureEffects.effectId))
      .where(eq(schema.characterFeatures.characterSheetId, sheetId)) as { type: string, value: unknown }[]).sort(byJson)

  const announcedEffects = async (level: number, subclassId: number | null) =>
    (await loadClassFeatures(db))
      .filter(f => f.levelRequired <= level
        && (f.featureType === 'class_feature' ? f.classId === FIGHTER : f.subclassId === subclassId))
      .flatMap(f => f.effects)
      .sort(byJson)

  it.each([
    { level: 1, subclassId: null, types: ['initiative_bonus'] },
    { level: 3, subclassId: FIGHTER_SUBCLASS, types: ['hp_per_level', 'initiative_bonus'] },
    { level: 5, subclassId: FIGHTER_SUBCLASS, types: ['ability_increase', 'hp_per_level', 'initiative_bonus'] },
  ])('niveau $level : le catalogue annonce ce que la fiche reçoit', async ({ level, subclassId, types }) => {
    const { id } = await createCharacter(db, baseInput({ classId: FIGHTER, level, subclassId }), OWNER)
    const attributed = await attributedEffects(id)
    expect(attributed.map(e => e.type).sort()).toEqual(types)
    expect(await announcedEffects(level, subclassId)).toEqual(attributed)
  })
})
