import { and, eq, inArray, lte, sql } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '~~/server/db/schema'
import { isPassiveGrant } from '~~/server/utils/features'
import { featurePickSchema, featurePickStmts, ownedFeatureIds, pickedPactBoon, replacedPickError } from '~~/server/utils/featurePicks'
import { featurePicksError, isFeaturePickChoice, type FeaturePick } from '~~/shared/rules/featurePicks'
import type { PactBoon } from '~~/shared/rules/pactBoon'
import { resolveExpertiseProgressionId, expertiseWriteStmts, expertiseGainedAtLevel } from '~~/server/utils/expertise'
import { CharacterValidationError, featChoicesSchema } from '~~/server/utils/characterCreate'
import { buildCatalog } from '~~/server/utils/catalog'
import { chunkRows } from '~~/server/utils/chunkRows'
import { getContentAccessError, isAccessible, loadSheetPackIds, type ContentRefs, type PackIds } from '~~/server/utils/contentPacks'
import { loadGrantedSpellIds } from '~~/server/utils/grantedSpells'
import { learnGivenSpell } from '~~/server/utils/learnGivenSpell'
import { levelUpReplacements } from '~~/server/utils/duplicateProficiencies'
import { hitDieSidesOf } from '~~/shared/rules/hitDice'
import { hitPointGain } from '~~/shared/rules/hitPoints'
import { loadSheetRelations, sheetHitPointsOf } from '~~/server/utils/characterSheetLoader'
import { getFeatError } from '~~/server/utils/feats'
import { getFeatChoices } from '~~/server/utils/featChoices'
import { getMulticlassError } from '~~/server/utils/multiclass'
import { combinedSpellSlots } from '~~/shared/rules/spellSlots'
import { multiclassSkillGrant } from '~~/shared/rules/multiclass'
import { isGrantSource } from '~~/shared/rules/spellGrants'
import { choicesGainedAtLevelUp, isPickChoice, type ResolvedChoice } from '~~/shared/rules/resolve'
import { loadBackgroundFeatureIds } from '~~/server/utils/sheetFeatures'
import { learnedSpellsError, replacedSpellError } from '~~/server/utils/spellLearning'
import { loadSpellcastings, spellcastingClassColumns } from '~~/server/utils/classSpellcasting'
import { ABILITY_KEYS, type AbilityKey } from '~~/shared/rules/abilities'
import { isValidAsiDistribution } from '~~/shared/rules/composite'
import { alreadyPickedError, choicePickSchema, choicePicksError, choicePickWriteStmts, type ChoicePick } from '~~/server/utils/choicePicks'
import { uniqueSkillKeysSchema, type SkillKey } from '~~/shared/rules/skills'
import type { Ruleset } from '~~/shared/rules/ruleset'
import type { Db } from '~~/server/utils/db'

const ARCANUM_LEVEL_TO_SOURCE: Record<number, 'arcanum_6' | 'arcanum_7' | 'arcanum_8' | 'arcanum_9'> = {
  11: 'arcanum_6',
  13: 'arcanum_7',
  15: 'arcanum_8',
  17: 'arcanum_9',
}

export const levelUpSchema = z.object({
  classId: z.number().int().positive(),
  isMulticlass: z.boolean(),
  // Valeur du dé de vie (lancé, saisi ou fixe) : le serveur la borne par le dé de la classe et en tire le gain.
  hpDie: z.number().int().min(1).max(12),
  subclassId: z.number().int().positive().nullable().optional(),
  expertiseSkills: uniqueSkillKeysSchema.optional(),
  asiChoice: z.enum(['asi', 'feat']).nullable().optional(),
  asiBonuses: z.record(z.string(), z.number().int().min(0).max(2)).nullable().optional(),
  featureId: z.number().int().positive().nullable().optional(),
  featChoices: featChoicesSchema,
  newSkills: uniqueSkillKeysSchema.optional(),
  // Maîtrises, sorts mineurs et terrain du cercle choisis à ce niveau (instrument du Barde rejoint par multiclassage).
  choicePicks: z.array(choicePickSchema).optional(),
  // Options de feature choisies à ce niveau : style de combat, pacte, manifestations, Métamagie, manœuvres, disciplines élémentaires.
  featurePicks: z.array(featurePickSchema).optional(),
  // Option déjà prise que l'on échange contre une nouvelle (manœuvres, disciplines, manifestations) : l'ancienne quitte la fiche.
  featureReplacements: z.array(featurePickSchema).optional(),
  newCantripIds: z.array(z.number().int()).optional(),
  newSpellIds: z.array(z.number().int()).optional(),
  replacedSpellId: z.number().int().positive().nullable().optional(),
  pactWeaponInventoryId: z.number().int().nullable().optional(),
  pactBoonCantripIds: z.array(z.number().int()).optional(),
  arcaneMysteriumSpellId: z.number().int().positive().nullable().optional(),
  bookOfAncientSecretsSpellIds: z.array(z.number().int().positive()).max(2).optional(),
})

export type LevelUpInput = z.infer<typeof levelUpSchema>

const getContentRefs = (d: LevelUpInput, subclassId: number | null): ContentRefs => ({
  subclass: [subclassId],
  feature: [d.featureId, ...(d.featurePicks ?? []).map(p => p.featureId)],
  spell: [
    ...(d.newCantripIds ?? []),
    ...(d.newSpellIds ?? []),
    ...(d.pactBoonCantripIds ?? []),
    d.arcaneMysteriumSpellId,
    ...(d.bookOfAncientSecretsSpellIds ?? []),
    d.featChoices?.spellId,
    ...(d.choicePicks ?? []).map(p => p.spellId),
  ],
})

async function validateLevelUp(db: Db, d: LevelUpInput, classId: number, subclassId: number | null): Promise<void> {
  if (subclassId != null) {
    const [sub] = await db
      .select({ classId: schema.subclasses.classId })
      .from(schema.subclasses)
      .where(eq(schema.subclasses.id, subclassId))
      .limit(1)
    if (!sub) throw new CharacterValidationError(`Sous-classe introuvable (id=${subclassId}).`)
    if (sub.classId !== classId) throw new CharacterValidationError(`La sous-classe (id=${subclassId}) n'appartient pas à la classe (id=${classId}).`)
  }
}

// « Compétence maîtrisée » reste front-autoritaire : la fiche permet déjà de passer n'importe quelle
// compétence en 'expert' à la main (override), et le set maîtrisé complet n'est composé que côté front.
// Borne haute seulement, comme à la création : le nombre exact est imposé par l'assistant.
async function validateLevelUpExpertise(db: Db, characterSheetId: number, classId: number, newLevel: number, skills: SkillKey[], packIds: PackIds): Promise<void> {
  if (!skills.length) return
  const gained = await expertiseGainedAtLevel(db, classId, newLevel, packIds)
  if (skills.length > gained) {
    throw new CharacterValidationError(gained === 0
      ? `Cette classe ne gagne pas d'expertise au niveau ${newLevel}.`
      : `Trop de compétences d'expertise (${skills.length} pour ${gained} gagnée${gained > 1 ? 's' : ''} au niveau ${newLevel}).`)
  }
  const alreadyExpert = (await expertSkillsOf(db, characterSheetId)).find(s => skills.includes(s as SkillKey))
  if (alreadyExpert) throw new CharacterValidationError(`La compétence « ${alreadyExpert} » a déjà l'expertise.`)
}

// Compétences en expertise par un choix de classe ou à la main.
async function expertSkillsOf(db: Db, characterSheetId: number): Promise<string[]> {
  const chosen = await db
    .select({ skill: schema.characterChoices.selectedValue })
    .from(schema.characterChoices)
    .innerJoin(schema.progression, eq(schema.progression.id, schema.characterChoices.progressionId))
    .where(and(eq(schema.characterChoices.characterSheetId, characterSheetId), eq(schema.progression.kind, 'expertise')))
  const manual = await db
    .select({ skill: schema.characterProficiencyOverrides.value })
    .from(schema.characterProficiencyOverrides)
    .where(and(
      eq(schema.characterProficiencyOverrides.characterSheetId, characterSheetId),
      eq(schema.characterProficiencyOverrides.proficiencyType, 'skill'),
      eq(schema.characterProficiencyOverrides.action, 'expertise'),
    ))
  return [...chosen, ...manual].flatMap(r => (r.skill ? [r.skill] : []))
}

// « Déjà maîtrisée » reste front-autoritaire : le set maîtrisé complet (octrois d'espèce, dons) n'est
// composé que côté front. Borne haute seulement, comme les autres choix : l'assistant impose le nombre exact.
// Rend le point « Compétences de classe » de la classe rejointe, sur lequel les compétences sont consignées.
async function validateMulticlassSkills(db: Db, cls: { id: number, multiclassSkillCount: number }, joinsNewClass: boolean, skills: SkillKey[], packIds: PackIds): Promise<number | null> {
  if (!skills.length) return null
  if (!joinsNewClass) throw new CharacterValidationError(`Aucune compétence à choisir : seul le multiclassage vers une nouvelle classe en octroie au level-up.`)
  const grant = multiclassSkillGrant(cls.id, cls.multiclassSkillCount, await buildCatalog(db, { classIds: [cls.id], packIds }))
  if (skills.length > grant.count) {
    throw new CharacterValidationError(grant.count === 0
      ? `Rejoindre cette classe par multiclassage n'octroie aucune compétence.`
      : `Trop de compétences de multiclassage (${skills.length} pour ${grant.count}).`)
  }
  const bad = skills.find(s => !grant.options.includes(s))
  if (bad) throw new CharacterValidationError(`La compétence « ${bad} » n'est pas dans la liste de la classe.`)
  return grant.progressionId!
}

// Les picks portent sur les points de choix que CE niveau de classe rend dus (porteur de multiclassage d'une
// classe rejointe compris) et sur les remplacements de maîtrises qu'elle double, validés comme à la création.
async function validateLevelUpChoicePicks(db: Db, characterSheetId: number, gained: ResolvedChoice[], replacements: ResolvedChoice[], picks: ChoicePick[]): Promise<void> {
  if (!picks.length) return
  const error = choicePicksError(picks, [...gained.filter(isPickChoice), ...replacements]) ?? await alreadyPickedError(db, characterSheetId, picks)
  if (error) throw new CharacterValidationError(error)
}

async function validateLevelUpFeaturePicks(db: Db, characterSheetId: number, gained: ResolvedChoice[], picks: FeaturePick[], replacements: FeaturePick[]): Promise<void> {
  if (!picks.length && !replacements.length) return
  const error = featurePicksError(picks, gained.filter(isFeaturePickChoice), await ownedFeatureIds(db, characterSheetId), replacements)
    ?? await replacedPickError(db, characterSheetId, replacements)
  if (error) throw new CharacterValidationError(error)
}

type LevelUpClass = Parameters<typeof learnedSpellsError>[1]['cls']

const ARCANUM_SPELL_LEVEL: Record<number, number> = { 11: 6, 13: 7, 15: 8, 17: 9 }

async function validateLevelUpSpells(db: Db, characterSheetId: number, d: LevelUpInput, cls: LevelUpClass, newLevel: number, subclassId: number | null, backgroundId: number | null, gained: ResolvedChoice[], pactBoon: PactBoon | null): Promise<void> {
  const known = await db
    .select({ spellId: schema.characterSpells.spellId, source: schema.characterSpells.source })
    .from(schema.characterSpells)
    .where(eq(schema.characterSpells.characterSheetId, characterSheetId))
  const alreadyKnownIds = known.filter(k => !isGrantSource(k.source)).map(k => k.spellId)

  if (d.replacedSpellId != null) {
    const replaceError = await replacedSpellError(db, { cls, characterSheetId, fromLevel: newLevel - 1, replacedSpellId: d.replacedSpellId, subclassId })
    if (replaceError) throw new CharacterValidationError(replaceError)
  }

  const error = await learnedSpellsError(db, {
    cls,
    fromLevel: newLevel - 1,
    toLevel: newLevel,
    spellIds: [...(d.newCantripIds ?? []), ...(d.newSpellIds ?? [])],
    alreadyKnownIds,
    replacing: d.replacedSpellId != null,
    subclassId,
    backgroundId,
  })
  if (error) throw new CharacterValidationError(error)

  if (d.arcaneMysteriumSpellId != null) {
    const spellLevel = ARCANUM_SPELL_LEVEL[newLevel]
    const legal = spellLevel != null && gained.some(c =>
      c.kind === 'spell'
      && c.optionSource.type === 'spells'
      && c.optionSource.maxLevel === spellLevel
      && c.options.some(o => o.spellId === d.arcaneMysteriumSpellId))
    if (!legal) throw new CharacterValidationError(`Le sort d'arcanum mystique (id=${d.arcaneMysteriumSpellId}) n'est pas un choix légal au niveau ${newLevel}.`)
  }

  const pactCantrips = d.pactBoonCantripIds ?? []
  if (pactCantrips.length && (pactBoon !== 'tome' || pactCantrips.length > 3)) {
    throw new CharacterValidationError(`Les sorts mineurs du Pacte du grimoire ne se choisissent qu'avec cette faveur, au nombre de 3 au plus.`)
  }
  const ritualIds = d.bookOfAncientSecretsSpellIds ?? []
  const featureSpells = await (pactCantrips.length || ritualIds.length
    ? db.select({ id: schema.spells.id, name: schema.spells.name, level: schema.spells.level, ritual: schema.spells.ritual })
        .from(schema.spells)
        .where(inArray(schema.spells.id, [...pactCantrips, ...ritualIds]))
    : Promise.resolve([]))
  const notCantrip = featureSpells.find(s => pactCantrips.includes(s.id) && s.level !== 0)
  if (notCantrip) throw new CharacterValidationError(`Le sort « ${notCantrip.name} » n'est pas un sort mineur.`)
  const notRitual = featureSpells.find(s => ritualIds.includes(s.id) && (s.level !== 1 || !s.ritual))
  if (notRitual) throw new CharacterValidationError(`Le sort « ${notRitual.name} » n'est pas un sort rituel de niveau 1.`)
}

// `asiBonuses` arrive avec ses six clés, zéros compris.
function validateLevelUpAsi(d: LevelUpInput, newLevel: number, gained: ResolvedChoice[]): void {
  const bonuses = Object.entries(d.asiBonuses ?? {}).filter(([, amount]) => amount > 0)
  if (!d.asiChoice) {
    if (bonuses.length || d.featureId != null) throw new CharacterValidationError(`Une amélioration de caractéristiques ou un don est envoyé sans choix d'ASI.`)
    return
  }
  if (!gained.some(c => c.kind === 'asi_or_feat')) {
    throw new CharacterValidationError(`Le niveau ${newLevel} de cette classe n'accorde pas d'amélioration de caractéristiques.`)
  }
  if (d.asiChoice === 'feat') {
    if (d.featureId == null) throw new CharacterValidationError('Aucun don sélectionné.')
    return
  }
  const unknown = bonuses.find(([ability]) => !(ABILITY_KEYS as readonly string[]).includes(ability))
  if (unknown) throw new CharacterValidationError(`Caractéristique inconnue : « ${unknown[0]} ».`)
  const check = isValidAsiDistribution(Object.fromEntries(bonuses) as Partial<Record<AbilityKey, number>>)
  if (!check.ok) throw new CharacterValidationError(check.reason ?? 'Répartition d\'ASI invalide.')
}

async function validateLevelUpRulesetCoherence(db: Db, d: LevelUpInput, ruleset: Ruleset): Promise<void> {
  const featureIds = [
    ...(d.featureId != null ? [d.featureId] : []),
    ...(d.featurePicks ?? []).map(p => p.featureId),
  ]
  if (featureIds.length) {
    const rows = await db
      .select({ id: schema.features.id, ruleset: schema.features.ruleset })
      .from(schema.features)
      .where(inArray(schema.features.id, featureIds))
    const bad = rows.find(r => r.ruleset !== ruleset)
    if (bad) throw new CharacterValidationError(`Une aptitude/un don référencé (id=${bad.id}, éd. ${bad.ruleset}) est incompatible avec l'édition de la fiche (${ruleset}).`)
  }

  const spellIds = [
    ...(d.newCantripIds ?? []),
    ...(d.newSpellIds ?? []),
    ...(d.pactBoonCantripIds ?? []),
    ...(d.arcaneMysteriumSpellId != null ? [d.arcaneMysteriumSpellId] : []),
    ...(d.bookOfAncientSecretsSpellIds ?? []),
  ]
  if (spellIds.length) {
    const rows = await db
      .select({ id: schema.spells.id, ruleset: schema.spells.ruleset })
      .from(schema.spells)
      .where(inArray(schema.spells.id, spellIds))
    const bad = rows.find(r => r.ruleset !== ruleset)
    if (bad) throw new CharacterValidationError(`Un sort référencé (id=${bad.id}, éd. ${bad.ruleset}) est incompatible avec l'édition de la fiche (${ruleset}).`)
  }
}

export async function characterLevelUp(db: Db, characterSheetId: number, d: LevelUpInput): Promise<{ success: true, newLevel: number, hpGained: number }> {
  const packIds = await loadSheetPackIds(db, characterSheetId)

  // 1. Classe (hitDice pour les PV)
  const [cls] = await db
    .select({ ...spellcastingClassColumns, hitDice: schema.classes.hitDice, multiclassSkillCount: schema.classes.multiclassSkillCount })
    .from(schema.classes)
    .where(and(eq(schema.classes.id, d.classId), isAccessible(schema.classes.packId, packIds)))
    .limit(1)
  if (!cls) throw new CharacterValidationError(`Classe introuvable (id=${d.classId}).`)

  const subclassId: number | null = d.subclassId ?? null

  // 2. État courant (classes + fiche)
  const currentClasses = await db
    .select()
    .from(schema.characterClasses)
    .where(eq(schema.characterClasses.characterSheetId, characterSheetId))
  const existingClass = currentClasses.find(c => c.classId === cls.id)
  const newLevel = (existingClass?.level ?? 0) + 1

  // Before any other validation: their messages name spells and features.
  const accessError = await getContentAccessError(db, packIds, getContentRefs(d, subclassId ?? existingClass?.subclassId ?? null))
  if (accessError) throw new CharacterValidationError(accessError)

  const [charSheet] = await db
    .select({ hpBase: schema.characterSheets.hpBase, currentHitDie: schema.characterSheets.currentHitDie, ruleset: schema.characterSheets.ruleset, speciesId: schema.characterSheets.speciesId, backgroundId: schema.characterSheets.backgroundId })
    .from(schema.characterSheets)
    .where(eq(schema.characterSheets.id, characterSheetId))
    .limit(1)
  if (!charSheet) throw new CharacterValidationError('Personnage introuvable.')

  // 3. Validation serveur (avant écritures)
  // `isMulticlass` atteste l'état de la fiche sur lequel le client a composé ses choix : s'il ne tient
  // plus (onglet périmé, envoi rejoué), rejeter plutôt qu'appliquer des choix prévus pour un autre niveau.
  if (d.isMulticlass !== (existingClass == null)) {
    throw new CharacterValidationError(existingClass
      ? `La classe (id=${cls.id}) est déjà au niveau ${existingClass.level} sur la fiche : ce n'est pas un multiclassage.`
      : `La classe (id=${cls.id}) n'est pas sur la fiche : seul un multiclassage peut l'ajouter.`)
  }
  const multiclassError = await getMulticlassError(db, characterSheetId, [...new Set([...currentClasses.map(c => c.classId), cls.id])])
  if (multiclassError) throw new CharacterValidationError(multiclassError)
  const hitDieSides = hitDieSidesOf(cls.hitDice)
  if (hitDieSides && d.hpDie > Number(hitDieSides)) throw new CharacterValidationError(`Le dé de vie (${d.hpDie}) dépasse le d${hitDieSides} de la classe.`)
  const hpGained = hitPointGain(d.hpDie, sheetHitPointsOf(await loadSheetRelations(db, characterSheetId)).naturalConMod)
  const ruleset: Ruleset = charSheet.ruleset
  if (cls.ruleset !== ruleset) throw new CharacterValidationError(`La classe (id=${cls.id}, éd. ${cls.ruleset}) est incompatible avec l'édition de la fiche (${ruleset}).`)
  await validateLevelUpRulesetCoherence(db, d, ruleset)
  await validateLevelUp(db, d, cls.id, subclassId)
  await validateLevelUpExpertise(db, characterSheetId, cls.id, newLevel, d.expertiseSkills ?? [], packIds)
  const multiclassSkillProgressionId = await validateMulticlassSkills(db, cls, existingClass == null && currentClasses.length > 0, d.newSkills ?? [], packIds)
  const mainClassId = currentClasses.find(c => c.isMain)?.classId ?? currentClasses[0]?.classId ?? cls.id
  const subclassIdsBefore = existingClass?.subclassId != null ? [existingClass.subclassId] : []
  const subclassAfter = subclassId ?? existingClass?.subclassId
  const gainedByClass = choicesGainedAtLevelUp(await buildCatalog(db, { classIds: [cls.id], packIds }), {
    classId: cls.id,
    fromLevel: newLevel - 1,
    toLevel: newLevel,
    mainClassId,
    subclassIdsBefore,
    subclassIdsAfter: subclassAfter != null ? [subclassAfter] : [],
  })
  const totalLevel = currentClasses.reduce((sum, { level }) => sum + level, 0) + 1
  const heldIds = [...new Set([...await ownedFeatureIds(db, characterSheetId), ...await loadBackgroundFeatureIds(db, charSheet.backgroundId)])]
  if (d.asiChoice === 'feat' && d.featureId != null) {
    const featError = await getFeatError(db, [{ featureId: d.featureId, level: totalLevel }], {
      speciesId: charSheet.speciesId, backgroundId: charSheet.backgroundId, level: totalLevel, heldIds,
    })
    if (featError) throw new CharacterValidationError(featError)
  }
  const gained = [...gainedByClass, ...await getFeatChoices(db, {
    newFeatId: d.asiChoice === 'feat' ? d.featureId ?? null : null,
    heldIds,
    // A feat lets its options change at the levels that give an improvement.
    isImprovementLevel: gainedByClass.some(choice => choice.kind === 'asi_or_feat'),
    classLevels: { ...Object.fromEntries(currentClasses.map(owner => [owner.classId, owner.level])), [cls.id]: newLevel },
    subclassIds: [...currentClasses.filter(owner => owner.classId !== cls.id).flatMap(owner => owner.subclassId ?? []), ...(subclassAfter != null ? [subclassAfter] : [])],
    packIds,
  })]
  const replacements = existingClass == null && currentClasses.length > 0
    ? (await levelUpReplacements(db, characterSheetId, cls.id)).choices
    : []
  await validateLevelUpChoicePicks(db, characterSheetId, gained, replacements, d.choicePicks ?? [])
  await validateLevelUpFeaturePicks(db, characterSheetId, gained, d.featurePicks ?? [], d.featureReplacements ?? [])
  const pactBoon = await pickedPactBoon(db, d.featurePicks ?? [], gained)
  await validateLevelUpSpells(db, characterSheetId, d, cls, newLevel, subclassAfter ?? null, charSheet.backgroundId, gained, pactBoon)
  validateLevelUpAsi(d, newLevel, gained)

  // 4. Lectures dépendantes (features débloquées, familier, slots)
  const newClassFeatures = await db
    .select({ id: schema.features.id })
    .from(schema.features)
    .where(and(
      eq(schema.features.classId, cls.id),
      eq(schema.features.featureType, 'class_feature'),
      eq(schema.features.levelRequired, newLevel),
      isPassiveGrant(),
      isAccessible(schema.features.packId, packIds),
    ))

  const effectiveSubclassId = subclassId ?? existingClass?.subclassId ?? null
  const newSubclassFeatures = effectiveSubclassId
    ? await db
        .select({ id: schema.features.id })
        .from(schema.features)
        .where(and(
          eq(schema.features.subclassId, effectiveSubclassId),
          eq(schema.features.featureType, 'subclass_feature'),
          subclassId !== null ? lte(schema.features.levelRequired, newLevel) : eq(schema.features.levelRequired, newLevel),
          isPassiveGrant(),
          isAccessible(schema.features.packId, packIds),
        ))
    : []
  const newFeatureIds = [...newClassFeatures, ...newSubclassFeatures].map(f => f.id)

  let familiarSpellId: number | null = null
  if (pactBoon === 'chain') {
    const [familiarId] = await loadGrantedSpellIds(db, [{ spellName: 'Appel de familier', packId: null }], ruleset)
    familiarSpellId = familiarId ?? null
  }

  let subclassProgressionId: number | null = null
  if (subclassId != null) {
    const [prog] = await db
      .select({ id: schema.progression.id })
      .from(schema.progression)
      .innerJoin(schema.features, eq(schema.features.id, schema.progression.featureId))
      .where(and(eq(schema.progression.kind, 'subclass'), eq(schema.features.classId, cls.id)))
      .limit(1)
    subclassProgressionId = prog?.id ?? null
  }

  const expertiseProgressionId = d.expertiseSkills?.length
    ? await resolveExpertiseProgressionId(db, cls.id)
    : null

  const newClassesList = currentClasses
    .filter(c => c.classId !== cls.id)
    .map(c => ({ classId: c.classId, level: c.level }))
  newClassesList.push({ classId: cls.id, level: newLevel })

  const classRows = await db
    .select(spellcastingClassColumns)
    .from(schema.classes)
    .where(inArray(schema.classes.id, newClassesList.map(c => c.classId)))
  const subclassOfClass = new Map<number, number | null>(currentClasses.map(c => [c.classId, c.subclassId]))
  subclassOfClass.set(cls.id, subclassAfter ?? null)
  const owners = classRows.map(row => ({
    cls: row,
    subclassId: subclassOfClass.get(row.id),
    level: newClassesList.find(c => c.classId === row.id)?.level ?? 0,
  }))
  const spellcastings = await loadSpellcastings(db, owners)
  const classesForSlots = owners.map(({ level }, i) => ({ casterType: spellcastings[i]!.type, level }))
  const { regular: regSlots, pact: pactSlots } = combinedSpellSlots(classesForSlots)

  const existingSlots = await db
    .select()
    .from(schema.characterSpellSlots)
    .where(eq(schema.characterSpellSlots.characterSheetId, characterSheetId))
  const slotsByKey = new Map(existingSlots.map(s => [`${s.slotLevel}:${s.slotType}`, s]))

  const slotsToUpsert: Array<{ characterSheetId: number, slotLevel: number, slotType: 'spellcasting' | 'pact_magic', total: number, used: number }> = []
  if (regSlots) {
    for (let i = 0; i < 9; i++) {
      const total = regSlots[i] ?? 0
      if (total > 0) {
        const existing = slotsByKey.get(`${i + 1}:spellcasting`)
        slotsToUpsert.push({ characterSheetId, slotLevel: i + 1, slotType: 'spellcasting', total, used: Math.min(existing?.used ?? 0, total) })
      }
    }
  }
  let newPactLevel: number | null = null
  if (pactSlots) {
    for (let i = 0; i < 9; i++) {
      const total = pactSlots[i] ?? 0
      if (total > 0) {
        newPactLevel = i + 1
        const previousPactUsed = existingSlots.filter(s => s.slotType === 'pact_magic').reduce((max, s) => Math.max(max, s.used), 0)
        slotsToUpsert.push({ characterSheetId, slotLevel: newPactLevel, slotType: 'pact_magic', total, used: Math.min(previousPactUsed, total) })
        break
      }
    }
  }
  const pactSlotsToDelete = existingSlots.filter(s => s.slotType === 'pact_magic' && s.slotLevel !== newPactLevel)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const currentHitDie: Array<{ die: string, count: number }> = (charSheet.currentHitDie as any) ?? []
  let updatedHitDie = [...currentHitDie]
  if (hitDieSides) {
    const existing = updatedHitDie.find(hd => hd.die === hitDieSides)
    if (existing) updatedHitDie = updatedHitDie.map(hd => hd.die === hitDieSides ? { ...hd, count: hd.count + 1 } : hd)
    else updatedHitDie.push({ die: hitDieSides, count: 1 })
  }

  // 5. Écritures dépendantes — un seul db.batch() atomique
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stmts: any[] = []

  // Classe (insert nouvelle classe en multiclasse, sinon bump du niveau via conflit)
  stmts.push(db
    .insert(schema.characterClasses)
    .values({
      characterSheetId,
      classId: cls.id,
      level: newLevel,
      isMain: existingClass?.isMain ?? (currentClasses.length === 0),
      subclassId: subclassId ?? existingClass?.subclassId ?? null,
      pactBoon,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)
    .onConflictDoUpdate({
      target: [schema.characterClasses.characterSheetId, schema.characterClasses.classId],
      set: {
        level: sql`excluded.level`,
        subclassId: subclassId !== null ? sql`excluded.subclass_id` : schema.characterClasses.subclassId,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        pactBoon: pactBoon != null ? sql`excluded.pact_boon` : (schema.characterClasses as any).pactBoon,
      },
    }))

  if (subclassId != null && subclassProgressionId != null) {
    stmts.push(db.insert(schema.characterChoices)
      .values({ characterSheetId, progressionId: subclassProgressionId, selectedSubclassId: subclassId })
      .onConflictDoNothing())
  }

  stmts.push(...await featurePickStmts(db, {
    characterSheetId,
    classId: cls.id,
    ruleset,
    picks: d.featurePicks ?? [],
    replacements: d.featureReplacements ?? [],
    choices: gained,
  }))

  const newFeatureRows = newFeatureIds.map(featureId => ({ characterSheetId, featureId, currentUses: 0 }))
  stmts.push(...chunkRows(schema.characterFeatures, newFeatureRows)
    .map(rows => db.insert(schema.characterFeatures).values(rows).onConflictDoNothing()))

  stmts.push(db.update(schema.characterSheets)
    .set({ hpBase: charSheet.hpBase + hpGained, currentHitDie: updatedHitDie as unknown as typeof charSheet.currentHitDie })
    .where(eq(schema.characterSheets.id, characterSheetId)))

  if (d.asiChoice === 'asi' && d.asiBonuses) {
    const improvements = Object.entries(d.asiBonuses)
      .filter(([, v]) => v > 0)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map(([ability, amount]) => ({ characterSheetId, classId: cls.id, classLevel: newLevel, ability: ability as any, amount }))
    if (improvements.length) stmts.push(db.insert(schema.characterAbilityScoreImprovements).values(improvements))
  }

  if (d.asiChoice === 'feat' && d.featureId) {
    stmts.push(db.insert(schema.characterFeatures)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .values({ characterSheetId, featureId: d.featureId, currentUses: 0, source: 'asi', classLevel: newLevel, choices: d.featChoices ?? null } as any)
      .onConflictDoNothing())
  }

  if (d.replacedSpellId != null) {
    stmts.push(db.delete(schema.characterSpells).where(and(
      eq(schema.characterSpells.characterSheetId, characterSheetId),
      eq(schema.characterSpells.spellId, d.replacedSpellId),
    )))
  }

  const newSpellRows = [...(d.newCantripIds ?? []), ...(d.newSpellIds ?? [])]
    .map(spellId => ({ characterSheetId, spellId, classId: cls.id, isKnown: true, isPrepared: false }))
  stmts.push(...chunkRows(schema.characterSpells, newSpellRows)
    .map(rows => db.insert(schema.characterSpells).values(rows).onConflictDoUpdate({
      target: [schema.characterSpells.characterSheetId, schema.characterSpells.spellId],
      set: learnGivenSpell,
    })))

  if (pactBoon === 'chain' && familiarSpellId != null) {
    stmts.push(db.insert(schema.characterSpells)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .values({ characterSheetId, spellId: familiarSpellId, classId: cls.id, isKnown: true, isPrepared: false, source: 'pact_chain' } as any)
      .onConflictDoNothing())
  } else if (pactBoon === 'tome' && d.pactBoonCantripIds?.length) {
    stmts.push(db.insert(schema.characterSpells)
      .values(d.pactBoonCantripIds.map(spellId => ({ characterSheetId, spellId, classId: cls.id, isKnown: true, isPrepared: false, source: 'pact_tome' as const })))
      .onConflictDoNothing())
  } else if (pactBoon === 'blade' && d.pactWeaponInventoryId) {
    stmts.push(db.update(schema.characterInventory).set({ isPactWeapon: false }).where(eq(schema.characterInventory.characterSheetId, characterSheetId)))
    stmts.push(db.update(schema.characterInventory).set({ isPactWeapon: true }).where(and(
      eq(schema.characterInventory.id, d.pactWeaponInventoryId),
      eq(schema.characterInventory.characterSheetId, characterSheetId),
    )))
  }

  // Arcane Mystérieux — écrase le sort du même palier s'il existe
  if (d.arcaneMysteriumSpellId != null) {
    const source = ARCANUM_LEVEL_TO_SOURCE[newLevel]
    if (source) {
      stmts.push(db.delete(schema.characterSpells).where(and(
        eq(schema.characterSpells.characterSheetId, characterSheetId),
        eq(schema.characterSpells.source, source),
      )))
      stmts.push(db.insert(schema.characterSpells)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .values({ characterSheetId, spellId: d.arcaneMysteriumSpellId, classId: cls.id, isKnown: true, isPrepared: false, source } as any)
        .onConflictDoNothing())
    }
  }

  if (d.bookOfAncientSecretsSpellIds?.length) {
    stmts.push(db.insert(schema.characterSpells)
      .values(d.bookOfAncientSecretsSpellIds.map(spellId => ({ characterSheetId, spellId, classId: cls.id, isKnown: true, isPrepared: false, source: 'book_of_ancient_secrets' as const })))
      .onConflictDoNothing())
  }

  const multiclassSkillPicks = multiclassSkillProgressionId == null
    ? []
    : (d.newSkills ?? []).map(value => ({ progressionId: multiclassSkillProgressionId, value }))
  stmts.push(...choicePickWriteStmts(db, characterSheetId, [...multiclassSkillPicks, ...(d.choicePicks ?? [])]))

  if (d.expertiseSkills?.length && expertiseProgressionId != null) {
    stmts.push(...expertiseWriteStmts(db, characterSheetId, expertiseProgressionId, d.expertiseSkills))
  }

  // Emplacements de sorts : supprimer les anciens pact_magic périmés, upsert les nouveaux
  for (const s of pactSlotsToDelete) {
    stmts.push(db.delete(schema.characterSpellSlots).where(and(
      eq(schema.characterSpellSlots.characterSheetId, characterSheetId),
      eq(schema.characterSpellSlots.slotLevel, s.slotLevel),
      eq(schema.characterSpellSlots.slotType, 'pact_magic'),
    )))
  }
  if (slotsToUpsert.length) {
    stmts.push(db.insert(schema.characterSpellSlots)
      .values(slotsToUpsert)
      .onConflictDoUpdate({
        target: [schema.characterSpellSlots.characterSheetId, schema.characterSpellSlots.slotLevel, schema.characterSpellSlots.slotType],
        set: { total: sql`excluded.total`, used: sql`excluded.used` },
      }))
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (db as any).batch(stmts as [any, ...any[]])

  return { success: true, newLevel, hpGained }
}
