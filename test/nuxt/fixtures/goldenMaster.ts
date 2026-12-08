import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { and, eq } from 'drizzle-orm'
import * as schema from '../../../server/db/schema'
import { seedElfLineages } from '../../../server/db/seeds/lib/seedElfLineages'
import { seedBackgroundProficiencies } from '../../../server/db/seeds/lib/seedBackgroundProficiencies'
import { backgroundsData } from '../../../server/db/seeds/data/backgrounds'
import { expertiseProgression } from '../../../server/db/seeds/data/expertise'
import { CLASS_SKILL_CHOICES } from '../../../server/db/seeds/data/classSkills'
import { asiLevels } from '../../../server/db/seeds/data/asi'
import { WARLOCK_PROGRESSION_CONTRACT } from '../../fixtures/warlockProgression'
import { replayMigrations } from '../../fixtures/migrations'
import { classSpellcasting } from '../../fixtures/spellcasting'

// GOLDEN-MASTER — socle du filet d'équivalence création / level-up. Fournit une base libsql (chaîne
// de migrations de prod rejouée) + un catalogue 2014 représentatif hand-seedé, des identifiants
// stables, et `serializeCharacter()` : un instantané NORMALISÉ de tout l'état `character_*` d'une
// fiche, FK résolues en noms, id auto-incrément et horodatages retirés.
// Un `git diff` du snapshot montre alors EXACTEMENT ce qu'un changement de comportement modifie.
// Trou de couverture assumé : `characterRest`.

// Identifiants stables du catalogue
export const OWNER = 1

export const CLASS = { warlock: 1, fighter: 2, wizard: 3, rogue: 4, paladin: 5, druid: 6 } as const
export const SUBCLASS = { champion: 10, evocation: 20, thief: 30 } as const
export const SPECIES = { human: 1 } as const
export const BACKGROUND = { soldier: 1 } as const
export const MAGIC_SCHOOL = { evocation: 1 } as const
export const ITEM = { longsword: 1, dagger: 2 } as const

// Features — plages par classe (id explicites → stables entre exécutions).
export const FEATURE = {
  // Occultiste : 6 porteurs de progression (contrat 5a) = ids 100..105, dans l'ordre du contrat.
  warlockProgressionOwnerBase: 100,
  warlockEldritchCasting: 110, // passif niv 1 (matérialisé)
  pactChain: 120,
  pactBlade: 121,
  pactTome: 122,
  invocationGaze: 130, // « Regard de deux esprits » — niv 1
  invocationArmor: 131, // « Armure des ombres » — niv 1, octroie « Armure de mage »
  invocationMasks: 132, // « Maître des masques » — niv 5
  // Guerrier
  fighterSecondWind: 200, // passif niv 1
  fighterActionSurge: 201, // passif niv 2
  fighterExtraAttack: 202, // passif niv 5
  championImprovedCrit: 210, // sous-classe Champion, niv 3
  // Roublard
  rogueSneakAttack: 220, // passif niv 1
  rogueCunningAction: 221, // passif niv 2
  rogueExpertise: 222, // owner « Expertise » niv 1 — class_feature VISIBLE (le pick est une compétence 'expert')
  thiefFastHands: 230, // sous-classe Voleur, niv 3
  // Owners de choix de SOUS-CLASSE (F2) — feature_type `choice_carrier` (invisible), porte la
  // progression `kind:'subclass'` au niveau d'accès de la classe.
  fighterSubclassChoice: 240, // « Archétype martial », niv 3
  rogueSubclassChoice: 241, // « Archétype de roublard », niv 3
  wizardSubclassChoice: 340, // « Tradition arcanique », niv 2
  // Style de combat (F2 tranche 2) — owner `choice_carrier` (invisible) + options taguées `fighting_style`.
  fighterFightingStyle: 250, // owner « Style de combat », niv 1 (Guerrier)
  fighterFsDefense: 251, // option « Défense »
  fighterFsArchery: 252, // option « Archerie »
  // Paladin (style de combat au niv 2 — pour tester le gating par niveau + le level-up).
  paladinFightingStyle: 260, // owner « Style de combat », niv 2
  paladinFsDefense: 261, // option « Défense »
  paladinFsDueling: 262, // option « Duel »
  // Magicien
  wizardArcaneRecovery: 300, // passif niv 1
  evocationSculptSpells: 310, // sous-classe Évocation, niv 2
  // Dons (feature_type 'feat', sans classe) — pour ASI/dons à la création
  featTough: 400, // « Robuste » — don bonus (source 'bonus')
  featAlert: 401, // « Vigilant » — don d'ASI (source 'asi')
} as const

export const SPELL = {
  findFamiliar: 500, // « Appel de familier » — familier du Pacte de la Chaîne
  mageArmor: 501, // « Armure de mage » — octroyé par l'invocation 131
  circleOfDeath: 600, // niv 6 — arcanum mystique (niveau 6)
  gate: 601, // niv 9 — arcanum mystique (niveau 9)
  fireBolt: 510, // sort mineur de Magicien
  magicMissile: 511, // niv 1 de Magicien
  shield: 512, // niv 1 de Magicien
  mageHand: 513, // sort mineur de Magicien
  guidance: 514, // sort mineur de Druide
} as const

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** Rejoue toute la chaîne de migrations (schéma de prod) sur une base libsql en mémoire. */
async function migratedDb(): Promise<{ client: Client, db: Db }> {
  const client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  const db = drizzle(client, { schema, casing: 'snake_case' })
  return { client, db }
}

/** Identifiants dérivés à l'exécution (auto-incrément) — l'espèce Elfe base+lignées (D17), le choix de jeu du Soldat. */
export interface GoldenIds {
  elfBaseId: number
  highElfLineageId: number
  soldierGameProgressionId: number
  pactBoonProgressionId: number
  invocationsProgressionId: number
  fighterStyleProgressionId: number
  paladinStyleProgressionId: number
}

/**
 * Seede le catalogue représentatif « édition 5 » (2014). Tout est en `ruleset: '5'` (défaut) :
 * le golden-master fige le socle 2014, cible de F2. Les FK sont actives (libsql) → on seede les
 * référentiels (utilisateur, école de magie, caractéristiques, espèce…). Renvoie les id de la
 * structure Elfe (base + lignée Haut-elfe), dont les auto-incrément ne sont connus qu'après seed.
 */
export async function seedGoldenCatalog(db: Db): Promise<GoldenIds> {
  await db.insert(schema.magicSchools).values({ id: MAGIC_SCHOOL.evocation, name: 'Invocation' })
  await db.insert(schema.users).values({ id: OWNER, provider: 'discord', providerUserId: 'x', name: 'Testeur' })
  await db.insert(schema.characterSpecies).values({ id: SPECIES.human, name: 'Humain', size: 'medium', speed: 30 })
  await db.insert(schema.abilityScores).values(
    ['str', 'dex', 'con', 'int', 'wis', 'cha'].map(id => ({ id, name: id.toUpperCase() })),
  )
  await db.insert(schema.backgrounds).values({ id: BACKGROUND.soldier, name: 'Soldat' })
  await db.insert(schema.items).values([
    { id: ITEM.longsword, name: 'Épée longue', itemType: 'weapon', properties: {} },
    { id: ITEM.dagger, name: 'Dague', itemType: 'weapon', properties: {} },
  ])

  await db.insert(schema.classes).values([
    { id: CLASS.warlock, name: 'Occultiste', hitDice: '1d8', spellcastingType: 'pact', spellRules: classSpellcasting('Occultiste').spellRules },
    { id: CLASS.fighter, name: 'Guerrier', hitDice: '1d10', spellcastingType: 'none' },
    { id: CLASS.wizard, name: 'Magicien', hitDice: '1d6', spellcastingType: 'full', spellRules: classSpellcasting('Magicien').spellRules },
    { id: CLASS.rogue, name: 'Roublard', hitDice: '1d8', spellcastingType: 'none', multiclassSkillCount: 1 },
    { id: CLASS.paladin, name: 'Paladin', hitDice: '1d10', spellcastingType: 'half', spellRules: classSpellcasting('Paladin').spellRules },
    { id: CLASS.druid, name: 'Druide', hitDice: '1d8', spellcastingType: 'full', spellRules: classSpellcasting('Druide').spellRules },
  ])
  await db.insert(schema.subclasses).values([
    { id: SUBCLASS.champion, classId: CLASS.fighter, name: 'Champion' },
    { id: SUBCLASS.evocation, classId: CLASS.wizard, name: 'École d\'Évocation' },
    { id: SUBCLASS.thief, classId: CLASS.rogue, name: 'Voleur' },
  ])

  // Occultiste : 6 porteurs de progression (contrat 5a) + leur progression
  for (let i = 0; i < WARLOCK_PROGRESSION_CONTRACT.length; i++) {
    const c = WARLOCK_PROGRESSION_CONTRACT[i]!
    const id = FEATURE.warlockProgressionOwnerBase + i
    await db.insert(schema.features).values({ id, name: c.ownerName, featureType: c.ownerFeatureType, classId: CLASS.warlock, levelRequired: c.ownerLevelRequired })
    await db.insert(schema.progression).values({ featureId: id, kind: c.kind, count: c.count, optionSource: c.optionSource, replaceable: c.replaceable })
  }

  // Occultiste : passif matérialisé d'office (non tagué) + faveurs de pacte + manifestations
  await db.insert(schema.features).values([
    { id: FEATURE.warlockEldritchCasting, name: 'Incantation occulte', featureType: 'class_feature', classId: CLASS.warlock, levelRequired: 1 },
    { id: FEATURE.pactChain, name: 'Pacte de la Chaîne', featureType: 'class_feature', classId: CLASS.warlock, levelRequired: 3, tag: 'pact_boon' },
    { id: FEATURE.pactBlade, name: 'Pacte de la Lame', featureType: 'class_feature', classId: CLASS.warlock, levelRequired: 3, tag: 'pact_boon' },
    { id: FEATURE.pactTome, name: 'Pacte du Tome', featureType: 'class_feature', classId: CLASS.warlock, levelRequired: 3, tag: 'pact_boon' },
    { id: FEATURE.invocationGaze, name: 'Regard de deux esprits', featureType: 'eldritch_invocation', classId: CLASS.warlock, levelRequired: 1, tag: 'invocation' },
    { id: FEATURE.invocationArmor, name: 'Armure des ombres', featureType: 'eldritch_invocation', classId: CLASS.warlock, levelRequired: 1, tag: 'invocation' },
    { id: FEATURE.invocationMasks, name: 'Maître des masques', featureType: 'eldritch_invocation', classId: CLASS.warlock, levelRequired: 5, tag: 'invocation' },
  ])
  // L'invocation « Armure des ombres » octroie le sort « Armure de mage » (spell_grant).
  const [grant] = await db.insert(schema.effects).values({ type: 'spell_grant', value: { level: 1, spellcastingAbility: 'cha', spellName: 'Armure de mage', countPerLongRest: 0 } }).returning()
  await db.insert(schema.featureEffects).values({ featureId: FEATURE.invocationArmor, effectId: grant.id })

  // Guerrier : passifs de palier + feature de sous-classe
  await db.insert(schema.features).values([
    { id: FEATURE.fighterSecondWind, name: 'Second souffle', featureType: 'class_feature', classId: CLASS.fighter, levelRequired: 1 },
    { id: FEATURE.fighterActionSurge, name: 'Fougue', featureType: 'class_feature', classId: CLASS.fighter, levelRequired: 2 },
    { id: FEATURE.fighterExtraAttack, name: 'Attaque supplémentaire', featureType: 'class_feature', classId: CLASS.fighter, levelRequired: 5 },
    { id: FEATURE.championImprovedCrit, name: 'Critique amélioré', featureType: 'subclass_feature', subclassId: SUBCLASS.champion, levelRequired: 3 },
  ])

  // Roublard : passifs de palier + owner d'expertise + feature de sous-classe
  await db.insert(schema.features).values([
    { id: FEATURE.rogueSneakAttack, name: 'Attaque sournoise', featureType: 'class_feature', classId: CLASS.rogue, levelRequired: 1 },
    { id: FEATURE.rogueCunningAction, name: 'Ruse', featureType: 'class_feature', classId: CLASS.rogue, levelRequired: 2 },
    { id: FEATURE.rogueExpertise, name: 'Expertise', featureType: 'class_feature', classId: CLASS.rogue, levelRequired: 1 },
    { id: FEATURE.thiefFastHands, name: 'Mains lestes', featureType: 'subclass_feature', subclassId: SUBCLASS.thief, levelRequired: 3 },
  ])
  await db.insert(schema.progression).values({ featureId: FEATURE.rogueExpertise, ...expertiseProgression('Roublard')! })

  // Magicien : passif de palier + feature de sous-classe
  await db.insert(schema.features).values([
    { id: FEATURE.wizardArcaneRecovery, name: 'Récupération arcanique', featureType: 'class_feature', classId: CLASS.wizard, levelRequired: 1 },
    { id: FEATURE.evocationSculptSpells, name: 'Façonnage des sorts', featureType: 'subclass_feature', subclassId: SUBCLASS.evocation, levelRequired: 2 },
  ])

  // ── Owners de choix de SOUS-CLASSE (F2) — `choice_carrier` (invisible) + progression `subclass` ──
  // Niveau d'accès = subclass_level de la classe (Guerrier/Roublard 3, Magicien 2). Le pick sera
  // enregistré en `character_choices.selected_subclass_id` par create/level-up (source), owner NON
  // matérialisé sur la fiche (option B).
  await db.insert(schema.features).values([
    { id: FEATURE.fighterSubclassChoice, name: 'Archétype martial', featureType: 'choice_carrier', classId: CLASS.fighter, levelRequired: 3 },
    { id: FEATURE.rogueSubclassChoice, name: 'Archétype de roublard', featureType: 'choice_carrier', classId: CLASS.rogue, levelRequired: 3 },
    { id: FEATURE.wizardSubclassChoice, name: 'Tradition arcanique', featureType: 'choice_carrier', classId: CLASS.wizard, levelRequired: 2 },
  ])
  await db.insert(schema.progression).values([
    { featureId: FEATURE.fighterSubclassChoice, kind: 'subclass', count: { op: 'fixed', value: 1 }, optionSource: { type: 'subclasses' }, replaceable: false },
    { featureId: FEATURE.rogueSubclassChoice, kind: 'subclass', count: { op: 'fixed', value: 1 }, optionSource: { type: 'subclasses' }, replaceable: false },
    { featureId: FEATURE.wizardSubclassChoice, kind: 'subclass', count: { op: 'fixed', value: 1 }, optionSource: { type: 'subclasses' }, replaceable: false },
  ])

  // ── Style de combat (F2 tranche 2) — owner `choice_carrier` + options `fighting_style`, par classe ──
  // Guerrier au niv 1, Paladin au niv 2 (gating par niveau). Le style choisi est enregistré en
  // `character_choices.selected_feature_id` + matérialisé (character_features).
  await db.insert(schema.features).values([
    { id: FEATURE.fighterFightingStyle, name: 'Style de combat', featureType: 'choice_carrier', classId: CLASS.fighter, levelRequired: 1 },
    { id: FEATURE.fighterFsDefense, name: 'Défense', featureType: 'fighting_style', classId: CLASS.fighter, tag: 'fighting_style' },
    { id: FEATURE.fighterFsArchery, name: 'Archerie', featureType: 'fighting_style', classId: CLASS.fighter, tag: 'fighting_style' },
    { id: FEATURE.paladinFightingStyle, name: 'Style de combat', featureType: 'choice_carrier', classId: CLASS.paladin, levelRequired: 2 },
    { id: FEATURE.paladinFsDefense, name: 'Défense', featureType: 'fighting_style', classId: CLASS.paladin, tag: 'fighting_style' },
    { id: FEATURE.paladinFsDueling, name: 'Duel', featureType: 'fighting_style', classId: CLASS.paladin, tag: 'fighting_style' },
  ])
  await db.insert(schema.progression).values([
    { featureId: FEATURE.fighterFightingStyle, kind: 'fighting_style', count: { op: 'fixed', value: 1 }, optionSource: { type: 'feature_group', group: 'fighting_style' }, replaceable: false },
    { featureId: FEATURE.paladinFightingStyle, kind: 'fighting_style', count: { op: 'fixed', value: 1 }, optionSource: { type: 'feature_group', group: 'fighting_style' }, replaceable: false },
  ])

  // ── Choix de COMPÉTENCES DE CLASSE (F3 tranche 3) — owner choice_carrier + progression `skill` ──
  // Le pick est enregistré en character_choices (progression skill) ; la maîtrise est dérivée à la
  // lecture (deriveChoiceProficiencies). Ids auto : le snapshot résout par nom.
  for (const [className, classId] of [['Occultiste', CLASS.warlock], ['Guerrier', CLASS.fighter], ['Magicien', CLASS.wizard], ['Roublard', CLASS.rogue], ['Paladin', CLASS.paladin], ['Druide', CLASS.druid]] as const) {
    const choice = CLASS_SKILL_CHOICES['5'][className]!
    const [f] = await db.insert(schema.features).values({ name: 'Compétences de classe', featureType: 'choice_carrier', classId, levelRequired: 1 }).returning()
    await db.insert(schema.progression).values({ featureId: f!.id, kind: 'skill', count: { op: 'fixed', value: choice.count }, optionSource: { type: 'skills', from: choice.from }, replaceable: false })
  }

  // ── Paliers d'ASI — owners invisibles (choice_carrier) : le serveur les lit pour valider l'ASI du level-up
  // sans qu'ils soient matérialisés sur la fiche (les snapshots ne bougent pas).
  for (const [className, classId] of [['Occultiste', CLASS.warlock], ['Guerrier', CLASS.fighter], ['Magicien', CLASS.wizard], ['Roublard', CLASS.rogue], ['Paladin', CLASS.paladin], ['Druide', CLASS.druid]] as const) {
    for (const level of asiLevels(className)) {
      const [f] = await db.insert(schema.features).values({ name: 'Amélioration de caractéristiques', featureType: 'choice_carrier', classId, levelRequired: level }).returning()
      await db.insert(schema.progression).values({ featureId: f!.id, kind: 'asi_or_feat', count: { op: 'fixed', value: 1 }, optionSource: { type: 'feats' }, replaceable: false })
    }
  }

  // ── Dons (feature_type 'feat', sans classe ni palier de sweep) — ASI/dons à la création ──
  await db.insert(schema.features).values([
    { id: FEATURE.featTough, name: 'Robuste', featureType: 'feat', levelRequired: 1 },
    { id: FEATURE.featAlert, name: 'Vigilant', featureType: 'feat', levelRequired: 1 },
  ])

  await db.insert(schema.spells).values([
    { id: SPELL.findFamiliar, name: 'Appel de familier', level: 1, castingTime: '1 action', range: 0, duration: '1 heure', schoolId: MAGIC_SCHOOL.evocation },
    { id: SPELL.mageArmor, name: 'Armure de mage', level: 1, castingTime: '1 action', range: 0, duration: '8 heures', schoolId: MAGIC_SCHOOL.evocation },
    { id: SPELL.circleOfDeath, name: 'Cercle de mort', level: 6, castingTime: '1 action', range: 0, duration: 'Instantané', schoolId: MAGIC_SCHOOL.evocation },
    { id: SPELL.gate, name: 'Portail', level: 9, castingTime: '1 action', range: 0, duration: 'Instantané', schoolId: MAGIC_SCHOOL.evocation },
    { id: SPELL.fireBolt, name: 'Trait de feu', level: 0, castingTime: '1 action', range: 36, duration: 'Instantané', schoolId: MAGIC_SCHOOL.evocation },
    { id: SPELL.magicMissile, name: 'Projectile magique', level: 1, castingTime: '1 action', range: 36, duration: 'Instantané', schoolId: MAGIC_SCHOOL.evocation },
    { id: SPELL.shield, name: 'Bouclier', level: 1, castingTime: '1 réaction', range: 0, duration: '1 round', schoolId: MAGIC_SCHOOL.evocation },
    { id: SPELL.mageHand, name: 'Main du mage', level: 0, castingTime: '1 action', range: 9, duration: '1 minute', schoolId: MAGIC_SCHOOL.evocation },
    { id: SPELL.guidance, name: 'Assistance', level: 0, castingTime: '1 action', range: 0, duration: '1 minute', schoolId: MAGIC_SCHOOL.evocation },
  ])
  // Sorts d'Occultiste pour les arcanums mystiques (filtrés par slug de classe « warlock »), sorts de Magicien.
  await db.insert(schema.spellClasses).values([
    { spellId: SPELL.circleOfDeath, classId: CLASS.warlock },
    { spellId: SPELL.gate, classId: CLASS.warlock },
    { spellId: SPELL.fireBolt, classId: CLASS.wizard },
    { spellId: SPELL.magicMissile, classId: CLASS.wizard },
    { spellId: SPELL.shield, classId: CLASS.wizard },
    { spellId: SPELL.mageHand, classId: CLASS.wizard },
    { spellId: SPELL.guidance, classId: CLASS.druid },
  ])

  // ── Espèce Elfe base + lignées (D17) — seed réel injectable, pour le chemin `character_choices`
  //    de la lignée à la création (le SEUL endroit où le 2014 écrit déjà un choix). Ids auto ⇒ on
  //    les relit. Inséré en dernier : ses auto-incrément de features/progression ne heurtent pas
  //    les id explicites (100..401) posés plus haut.
  await seedElfLineages(db)
  const [elfBase] = await db.select({ id: schema.characterSpecies.id }).from(schema.characterSpecies)
    .where(and(eq(schema.characterSpecies.name, 'Elfe'), eq(schema.characterSpecies.ruleset, '5')))
  const [highElf] = await db.select({ id: schema.speciesLineages.id }).from(schema.speciesLineages)
    .where(and(eq(schema.speciesLineages.speciesId, elfBase.id), eq(schema.speciesLineages.name, 'Haut-elfe')))

  // Porteur réel du Soldat : maîtrises fixes + point de choix « un jeu au choix ».
  await seedBackgroundProficiencies(db, backgroundsData.filter(b => b.name === 'Soldat'))
  const [soldierGame] = await db.select({ id: schema.progression.id }).from(schema.progression)
    .innerJoin(schema.backgroundFeatures, eq(schema.backgroundFeatures.featureId, schema.progression.featureId))
    .where(and(eq(schema.backgroundFeatures.backgroundId, BACKGROUND.soldier), eq(schema.progression.kind, 'tool')))
  const progressionOf = async (ownerFeatureId: number): Promise<number> => {
    const [p] = await db.select({ id: schema.progression.id }).from(schema.progression).where(eq(schema.progression.featureId, ownerFeatureId))
    return p.id
  }
  return {
    elfBaseId: elfBase.id,
    highElfLineageId: highElf.id,
    soldierGameProgressionId: soldierGame.id,
    pactBoonProgressionId: await progressionOf(FEATURE.warlockProgressionOwnerBase),
    invocationsProgressionId: await progressionOf(FEATURE.warlockProgressionOwnerBase + 1),
    fighterStyleProgressionId: await progressionOf(FEATURE.fighterFightingStyle),
    paladinStyleProgressionId: await progressionOf(FEATURE.paladinFightingStyle),
  }
}

export const featurePick = (progressionId: number, featureId: number) => ({ progressionId, featureId })

/** Base + catalogue prêts à l'emploi. */
export async function bootstrapGoldenDb(): Promise<{ client: Client, db: Db, ids: GoldenIds }> {
  const { client, db } = await migratedDb()
  const ids = await seedGoldenCatalog(db)
  return { client, db, ids }
}

// Sérialiseur d'état normalisé

/** Tri stable par la représentation JSON des champs (déterministe, indépendant de l'ordre DB). */
function sortStable<T>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
}

/**
 * Instantané NORMALISÉ de tout l'état `character_*` d'une fiche. Les clés étrangères vers le
 * catalogue sont résolues en NOMS (lisible en `git diff`) ; les id auto-incrément et horodatages
 * (non déterministes) sont écartés. Toute écriture de `createCharacter` / `characterLevelUp` a
 * ici son reflet.
 */
export async function serializeCharacter(db: Db, sheetId: number) {
  // Tables de correspondance id → nom (résolution lisible).
  const nameOf = async (rows: Promise<Array<{ id: number, name: string | null }>>) => {
    const m = new Map<number, string | null>()
    for (const r of await rows) m.set(r.id, r.name)
    return m
  }
  const featureName = await nameOf(db.select({ id: schema.features.id, name: schema.features.name }).from(schema.features))
  const spellName = await nameOf(db.select({ id: schema.spells.id, name: schema.spells.name }).from(schema.spells))
  const className = await nameOf(db.select({ id: schema.classes.id, name: schema.classes.name }).from(schema.classes))
  const subclassName = await nameOf(db.select({ id: schema.subclasses.id, name: schema.subclasses.name }).from(schema.subclasses))
  const itemName = await nameOf(db.select({ id: schema.items.id, name: schema.items.name }).from(schema.items))
  const backgroundName = await nameOf(db.select({ id: schema.backgrounds.id, name: schema.backgrounds.name }).from(schema.backgrounds))
  const lineageName = await nameOf(db.select({ id: schema.speciesLineages.id, name: schema.speciesLineages.name }).from(schema.speciesLineages))
  const speciesName = await nameOf(db.select({ id: schema.characterSpecies.id, name: schema.characterSpecies.name }).from(schema.characterSpecies))

  // progression.id → descripteur lisible (porteur + kind), pour les character_choices.
  const progRows = await db
    .select({ id: schema.progression.id, kind: schema.progression.kind, ownerFeatureId: schema.progression.featureId })
    .from(schema.progression)
  const progDesc = new Map<number, string>()
  for (const p of progRows) progDesc.set(p.id, `${p.kind}:${featureName.get(p.ownerFeatureId) ?? p.ownerFeatureId}`)

  const nullableName = (m: Map<number, string | null>, id: number | null) => (id == null ? null : m.get(id) ?? `#${id}`)

  const [sheet] = await db.select().from(schema.characterSheets).where(eq(schema.characterSheets.id, sheetId))

  const classes = await db.select().from(schema.characterClasses).where(eq(schema.characterClasses.characterSheetId, sheetId))
  const abilityScores = await db.select().from(schema.characterAbilityScores).where(eq(schema.characterAbilityScores.characterSheetId, sheetId))
  const asis = await db.select().from(schema.characterAbilityScoreImprovements).where(eq(schema.characterAbilityScoreImprovements.characterSheetId, sheetId))
  const overrides = await db.select().from(schema.characterProficiencyOverrides).where(eq(schema.characterProficiencyOverrides.characterSheetId, sheetId))
  const features = await db.select().from(schema.characterFeatures).where(eq(schema.characterFeatures.characterSheetId, sheetId))
  const choices = await db.select().from(schema.characterChoices).where(eq(schema.characterChoices.characterSheetId, sheetId))
  const slots = await db.select().from(schema.characterSpellSlots).where(eq(schema.characterSpellSlots.characterSheetId, sheetId))
  const spells = await db.select().from(schema.characterSpells).where(eq(schema.characterSpells.characterSheetId, sheetId))
  const inventory = await db.select().from(schema.characterInventory).where(eq(schema.characterInventory.characterSheetId, sheetId))
  const [customBackground] = await db.select({ skills: schema.backgrounds.skillProficiencies }).from(schema.backgrounds)
    .where(and(eq(schema.backgrounds.characterSheetId, sheetId), eq(schema.backgrounds.id, sheet.backgroundId ?? -1)))

  return {
    sheet: {
      name: sheet.name,
      ruleset: sheet.ruleset,
      species: nullableName(speciesName, sheet.speciesId),
      background: nullableName(backgroundName, sheet.backgroundId),
      ...(customBackground ? { customBackgroundSkills: [...customBackground.skills].sort() } : {}),
      alignment: sheet.alignment,
      hpBase: sheet.hpBase,
      currentHp: sheet.currentHp,
      temporaryHp: sheet.temporaryHp,
      currentHitDie: sheet.currentHitDie,
      inspiration: sheet.inspiration,
      exhaustionLevel: sheet.exhaustionLevel,
      money: { pp: sheet.pp, po: sheet.po, pe: sheet.pe, pa: sheet.pa, pc: sheet.pc },
    },
    classes: sortStable(classes.map((c: typeof classes[number]) => ({
      class: nullableName(className, c.classId),
      level: c.level,
      isMain: c.isMain,
      subclass: nullableName(subclassName, c.subclassId),
      pactBoon: c.pactBoon,
    }))),
    abilityScores: sortStable(abilityScores.map((a: typeof abilityScores[number]) => ({ ability: a.abilityId, value: a.value }))),
    abilityScoreImprovements: sortStable(asis.map((a: typeof asis[number]) => ({
      class: nullableName(className, a.classId),
      classLevel: a.classLevel,
      ability: a.ability,
      amount: a.amount,
    }))),
    proficiencyOverrides: sortStable(overrides.map((o: typeof overrides[number]) => ({ type: o.proficiencyType, value: o.value, action: o.action }))),
    features: sortStable(features.map((f: typeof features[number]) => ({
      feature: nullableName(featureName, f.featureId),
      source: f.source,
      classLevel: f.classLevel,
      choices: f.choices,
    }))),
    choices: sortStable(choices.map((c: typeof choices[number]) => ({
      progression: progDesc.get(c.progressionId) ?? `#${c.progressionId}`,
      classLevel: c.classLevel,
      selectedSubclass: nullableName(subclassName, c.selectedSubclassId),
      selectedLineage: nullableName(lineageName, c.selectedLineageId),
      selectedFeature: nullableName(featureName, c.selectedFeatureId),
      selectedSpell: nullableName(spellName, c.selectedSpellId),
      selectedAbility: c.selectedAbilityId,
      selectedValue: c.selectedValue,
      payload: c.payload,
    }))),
    spellSlots: sortStable(slots.map((s: typeof slots[number]) => ({ slotLevel: s.slotLevel, slotType: s.slotType, total: s.total, used: s.used }))),
    spells: sortStable(spells.map((s: typeof spells[number]) => ({
      spell: nullableName(spellName, s.spellId),
      source: s.source,
      isKnown: s.isKnown,
      isPrepared: s.isPrepared,
    }))),
    inventory: sortStable(inventory.map((i: typeof inventory[number]) => ({
      item: nullableName(itemName, i.itemId),
      quantity: i.quantity,
      equipped: i.equipped,
      isPactWeapon: i.isPactWeapon,
    }))),
  }
}
