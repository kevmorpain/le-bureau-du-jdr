import { and, eq, inArray, isNull, lte, sql } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '~~/server/db/schema'
import { isPassiveGrant } from '~~/server/utils/features'
import { buildCatalog } from '~~/server/utils/catalog'
import { chunkRows } from '~~/server/utils/chunkRows'
import { getContentAccessError, isAccessible, loadUserPackIds, type ContentRefs, type PackIds } from '~~/server/utils/contentPacks'
import { loadGrantedSpellIds } from '~~/server/utils/grantedSpells'
import { featurePickSchema, featurePickStmts, pickedPactBoon } from '~~/server/utils/featurePicks'
import { featurePicksError } from '~~/shared/rules/featurePicks'
import { resolveExpertiseProgressionId, expertiseWriteStmts } from '~~/server/utils/expertise'
import { choicePickSchema, choicePicksError, choicePickWriteStmts, type ChoicePick } from '~~/server/utils/choicePicks'
import { creationDuplicates } from '~~/server/utils/duplicateProficiencies'
import { learnedSpellsError } from '~~/server/utils/spellLearning'
import { subclassNamesById } from '~~/server/utils/subclassNames'
import { classSlugFromName } from '~~/shared/rules/classSlugs'
import { effectiveCasterType } from '~~/shared/rules/subclassCasting'
import { abilityEnum } from '~~/shared/rules/abilities'
import { hitDieSidesOf } from '~~/shared/rules/hitDice'
import { baseHitPointsBounds } from '~~/shared/rules/hitPoints'
import { loadSheetRelations, sheetHitPointsOf } from '~~/server/utils/characterSheetLoader'
import { SKILL_KEYS, skillEnum, uniqueSkillKeysSchema } from '~~/shared/rules/skills'
import { ALL_TOOLS } from '~~/shared/rules/tools'
import { LANGUAGE_KEYS } from '~~/shared/rules/languages'
import { slotsForLevel } from '~~/shared/rules/spellSlots'
import { classSkillChoice, resolveChoices, type ResolvedChoice } from '~~/shared/rules/resolve'
import { isValidAbilityDistribution } from '~~/shared/rules/composite'
import type { Ruleset } from '~~/shared/rules/ruleset'
import type { AbilityKey } from '~~/shared/rules/abilities'
import { alignmentCodeFromBuilderId } from '~~/shared/rules/alignments'
import type { Db } from '~~/server/utils/db'

export class CharacterValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CharacterValidationError'
  }
}

// Mapping niveau de SORT d'arcanum (6/7/8/9) → source DB. À la création, chaque arcanum
// débloqué porte son propre niveau de sort (contrairement au level-up, mono-palier, qui
// mappe le niveau d'occultiste atteint).
const ARCANUM_SPELL_LEVEL_TO_SOURCE: Record<number, 'arcanum_6' | 'arcanum_7' | 'arcanum_8' | 'arcanum_9'> = {
  6: 'arcanum_6',
  7: 'arcanum_7',
  8: 'arcanum_8',
  9: 'arcanum_9',
}

// Choix portés par un don : caractéristique (demi-don), sort (Faveur des fées), maîtrises au choix
// (Doué → compétences + outils) ou langues (Linguiste). Membership validée ici ; le compte reste
// front-autoritaire, comme pour les autres choix de don.
export const featChoicesSchema = z.object({
  ability: abilityEnum.optional(),
  spellId: z.number().int().positive().optional(),
  skills: z.array(skillEnum).optional(),
  tools: z.array(z.string()).refine(arr => arr.every(t => ALL_TOOLS.includes(t)), 'Outil inconnu').optional(),
  languages: z.array(z.string()).refine(arr => arr.every(l => LANGUAGE_KEYS.includes(l)), 'Langue inconnue').optional(),
}).nullable().optional()

export const createCharacterSchema = z.object({
  name: z.string().min(1).max(100),
  alignment: z.string().optional(),
  // Part « dés » des PV max (hors CON et bonus par niveau) : bornée par les dés de la classe à la création.
  hpBase: z.number().int().positive(),
  classId: z.number().int().positive(),
  subclassId: z.number().int().positive().nullable().optional(),
  expertiseSkills: uniqueSkillKeysSchema.optional().default([]),
  level: z.number().int().min(1).max(20),
  speciesId: z.number().int().positive().nullable().optional(),
  selectedLineageId: z.number().int().positive().nullable().optional(),
  backgroundId: z.number().int().positive().nullable().optional(),
  customBackgroundName: z.string().nullable().optional(),
  personality: z.string().optional(),
  ideals: z.string().optional(),
  bonds: z.string().optional(),
  flaws: z.string().optional(),
  age: z.string().max(50).optional(),
  height: z.string().max(50).optional(),
  weight: z.string().max(50).optional(),
  eyes: z.string().max(50).optional(),
  hair: z.string().max(50).optional(),
  skin: z.string().max(50).optional(),
  deity: z.string().max(100).optional(),
  backstory: z.string().max(10000).optional(),
  allies: z.string().max(5000).optional(),
  portraitUrl: z.string().max(2000).optional(),
  abilityScores: z.record(z.string(), z.number().int()),
  classSkills: z.array(z.string()),
  // classSavingThrows retiré : les JS sont dérivés du porteur de la classe principale (F3 tranche 2).
  armorProficiencyKeys: z.array(z.string()).optional().default([]),
  weaponProficiencyKeys: z.array(z.string()).optional().default([]),
  // Rangées dans l'historique personnalisé, d'où la fiche les dérive comme celles d'un historique seedé.
  customBackgroundSkills: z.array(skillEnum).max(SKILL_KEYS.length).optional().default([]),
  variantHumanSkill: skillEnum.nullable().optional(),
  selectedLanguages: z.array(z.string()).optional().default([]),
  spellIds: z.array(z.number().int()),
  inventory: z.array(z.object({
    itemId: z.number().int().positive(),
    quantity: z.number().int().min(1).max(1000),
  })).optional().default([]),
  pp: z.number().int().min(0).optional(),
  po: z.number().int().min(0).optional(),
  pe: z.number().int().min(0).optional(),
  pa: z.number().int().min(0).optional(),
  pc: z.number().int().min(0).optional(),
  pactWeaponItemId: z.number().int().positive().nullable().optional(),
  pactBoonCantripIds: z.array(z.number().int()).optional(),
  asiBonuses: z
    .array(z.object({
      classLevel: z.number().int().min(1).max(20),
      ability: abilityEnum,
      amount: z.number().int().min(1).max(2),
    }))
    .optional()
    .default([]),
  asiFeats: z
    .array(z.object({
      classLevel: z.number().int().min(1).max(20),
      featureId: z.number().int().positive(),
      choices: featChoicesSchema,
    }))
    .optional()
    .default([]),
  // Don bonus hors palier (homebrew MJ).
  bonusFeatureId: z.number().int().positive().nullable().optional(),
  bonusFeatChoices: featChoicesSchema,
  // Cumulatif à la création d'un perso de haut niveau : un sort par palier débloqué.
  arcaneMysteria: z.array(z.object({
    spellLevel: z.number().int().min(6).max(9),
    spellId: z.number().int().positive(),
  })).optional(),
  bookOfAncientSecretsSpellIds: z.array(z.number().int().positive()).max(2).optional(),
  abilityScoreChoices: z
    .array(z.object({
      progressionId: z.number().int().positive(),
      payload: z.record(abilityEnum, z.number().int().min(1).max(2)),
    }))
    .optional()
    .default([]),
  // Absent : tous les sorts choisis sont préparés. Présent (grimoire du Magicien) : seuls ceux-ci le sont.
  preparedSpellIds: z.array(z.number().int()).optional(),
  // Maîtrises et sorts mineurs choisis sur un point de choix d'espèce, de lignée, d'historique ou de classe.
  choicePicks: z.array(choicePickSchema).optional().default([]),
  // Options de feature choisies : style de combat, pacte, manifestations, Métamagie, manœuvres, disciplines élémentaires.
  featurePicks: z.array(featurePickSchema).optional().default([]),
  weaponMasteryChoices: z
    .array(z.object({
      progressionId: z.number().int().positive(),
      weapons: z.array(z.string().min(1)).min(1),
    }))
    .optional()
    .default([]),
})

export type CreateCharacterInput = z.infer<typeof createCharacterSchema>

// Défense en profondeur : une requête forgée pourrait poser une entité 5.5 sur une fiche 2014. La classe sert d'ancre.
async function validateRulesetCoherence(db: Db, d: CreateCharacterInput, ruleset: Ruleset): Promise<void> {
  if (d.speciesId != null) {
    const [sp] = await db
      .select({ ruleset: schema.characterSpecies.ruleset })
      .from(schema.characterSpecies)
      .where(eq(schema.characterSpecies.id, d.speciesId))
      .limit(1)
    if (sp && sp.ruleset !== ruleset) throw new CharacterValidationError(`L'espèce (id=${d.speciesId}, éd. ${sp.ruleset}) est incompatible avec l'édition de la fiche (${ruleset}).`)
  }

  if (d.backgroundId != null) {
    const [bg] = await db
      .select({ ruleset: schema.backgrounds.ruleset })
      .from(schema.backgrounds)
      .where(eq(schema.backgrounds.id, d.backgroundId))
      .limit(1)
    if (bg && bg.ruleset !== ruleset) throw new CharacterValidationError(`L'historique (id=${d.backgroundId}, éd. ${bg.ruleset}) est incompatible avec l'édition de la fiche (${ruleset}).`)
  }

  const featureIds = [
    ...(d.asiFeats ?? []).map(f => f.featureId),
    ...(d.bonusFeatureId != null ? [d.bonusFeatureId] : []),
    ...d.featurePicks.map(p => p.featureId),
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
    ...d.spellIds,
    ...(d.pactBoonCantripIds ?? []),
    ...(d.arcaneMysteria ?? []).map(a => a.spellId),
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

const getContentRefs = (d: CreateCharacterInput): ContentRefs => ({
  subclass: [d.subclassId],
  species: [d.speciesId],
  lineage: [d.selectedLineageId],
  background: [d.backgroundId],
  feature: [
    ...(d.asiFeats ?? []).map(f => f.featureId),
    d.bonusFeatureId,
    ...d.featurePicks.map(p => p.featureId),
  ],
  spell: [
    ...d.spellIds,
    ...(d.pactBoonCantripIds ?? []),
    ...(d.arcaneMysteria ?? []).map(a => a.spellId),
    ...(d.bookOfAncientSecretsSpellIds ?? []),
    ...(d.asiFeats ?? []).map(f => f.choices?.spellId),
    d.bonusFeatChoices?.spellId,
    ...d.choicePicks.map(p => p.spellId),
  ],
  item: d.inventory.map(entry => entry.itemId),
})

async function validateInventory(db: Db, inventory: CreateCharacterInput['inventory']): Promise<void> {
  if (!inventory.length) return
  const ids = [...new Set(inventory.map(e => e.itemId))]
  const rows = await db
    .select({ id: schema.items.id })
    .from(schema.items)
    .where(and(inArray(schema.items.id, ids), isNull(schema.items.deletedAt)))
  const known = new Set(rows.map(r => r.id))
  const unknown = ids.find(id => !known.has(id))
  if (unknown != null) throw new CharacterValidationError(`Objet introuvable (id=${unknown}).`)
}

interface ValidatedPicks {
  picks: ChoicePick[]
  choices: ResolvedChoice[]
}

// Conservatrice : ne rejette que les violations non ambiguës, pour ne jamais recaler une création légitime.
// Renvoie les picks génériques à enregistrer (compétences de classe comprises).
async function validateChoices(db: Db, d: CreateCharacterInput, classId: number, subclassId: number | null, backgroundId: number | null, packIds: PackIds): Promise<ValidatedPicks> {
  if (subclassId != null) {
    const [sub] = await db
      .select({ classId: schema.subclasses.classId })
      .from(schema.subclasses)
      .where(eq(schema.subclasses.id, subclassId))
      .limit(1)
    if (!sub) throw new CharacterValidationError(`Sous-classe introuvable (id=${subclassId}).`)
    if (sub.classId !== classId) throw new CharacterValidationError(`La sous-classe (id=${subclassId}) n'appartient pas à la classe (id=${classId}).`)
  }

  if (d.selectedLineageId != null) {
    if (d.speciesId == null) throw new CharacterValidationError(`Une lignée (id=${d.selectedLineageId}) est choisie sans espèce.`)
    const [lin] = await db
      .select({ speciesId: schema.speciesLineages.speciesId })
      .from(schema.speciesLineages)
      .where(eq(schema.speciesLineages.id, d.selectedLineageId))
      .limit(1)
    if (!lin) throw new CharacterValidationError(`Lignée introuvable (id=${d.selectedLineageId}).`)
    if (lin.speciesId !== d.speciesId) throw new CharacterValidationError(`La lignée (id=${d.selectedLineageId}) n'appartient pas à l'espèce (id=${d.speciesId}).`)
  }

  for (const asc of d.abilityScoreChoices ?? []) {
    const [prog] = await db
      .select({ kind: schema.progression.kind, optionSource: schema.progression.optionSource })
      .from(schema.progression)
      .innerJoin(schema.features, eq(schema.features.id, schema.progression.featureId))
      .where(and(eq(schema.progression.id, asc.progressionId), isAccessible(schema.features.packId, packIds)))
      .limit(1)
    if (!prog || prog.kind !== 'ability_scores') throw new CharacterValidationError(`Le point de choix de caractéristiques (id=${asc.progressionId}) est inconnu ou n'est pas une triade.`)
    const source = prog.optionSource as { type: string, from?: AbilityKey[], distributions?: readonly ('2+1' | '1+1+1')[] }
    if (source.type !== 'abilities' || !source.from || !source.distributions) throw new CharacterValidationError(`Le point de choix (id=${asc.progressionId}) n'offre pas de répartition de caractéristiques.`)
    const check = isValidAbilityDistribution(asc.payload as Partial<Record<AbilityKey, number>>, { from: source.from, distributions: source.distributions })
    if (!check.ok) throw new CharacterValidationError(check.reason ?? `Répartition de caractéristiques invalide (progression id=${asc.progressionId}).`)
  }

  // Le nombre et la maîtrise réelle des armes restent front-autoritaires.
  for (const wm of d.weaponMasteryChoices ?? []) {
    const [prog] = await db
      .select({ kind: schema.progression.kind })
      .from(schema.progression)
      .innerJoin(schema.features, eq(schema.features.id, schema.progression.featureId))
      .where(and(eq(schema.progression.id, wm.progressionId), isAccessible(schema.features.packId, packIds)))
      .limit(1)
    if (!prog || prog.kind !== 'weapon_mastery') throw new CharacterValidationError(`Le point de choix de maîtrise d'armes (id=${wm.progressionId}) est inconnu ou n'est pas une maîtrise d'armes.`)
  }

  const expertiseSkills = d.expertiseSkills ?? []
  const classSkills = d.classSkills ?? []
  const choicePicks = d.choicePicks ?? []
  const featurePicks = d.featurePicks ?? []
  const needsCatalog = (d.arcaneMysteria?.length ?? 0) > 0 || expertiseSkills.length > 0 || classSkills.length > 0 || choicePicks.length > 0 || featurePicks.length > 0
  if (!needsCatalog) return { picks: [], choices: [] }

  const speciesId = d.speciesId ?? undefined
  const lineageId = d.selectedLineageId ?? undefined
  const catalog = await buildCatalog(db, {
    classIds: [classId],
    speciesIds: speciesId != null ? [speciesId] : [],
    lineageIds: lineageId != null ? [lineageId] : [],
    backgroundIds: backgroundId != null ? [backgroundId] : [],
    packIds,
  })
  const { choices } = resolveChoices({
    classLevels: { [classId]: d.level },
    subclassIds: subclassId != null ? [subclassId] : [],
    speciesId,
    lineageId,
    backgroundId: backgroundId ?? undefined,
    duplicates: await creationDuplicates(db, { classId, speciesId: speciesId ?? null, lineageId: lineageId ?? null, backgroundId }),
    ignorePrerequisites: true,
  }, catalog)

  // Matcher par maxLevel évite d'accepter un arcanum niv. 9 pour un occultiste 13.
  for (const arc of d.arcaneMysteria ?? []) {
    const legal = choices.some(c =>
      c.kind === 'spell'
      && c.optionSource.type === 'spells'
      && c.optionSource.maxLevel === arc.spellLevel
      && c.options.some(o => o.spellId === arc.spellId))
    if (!legal) throw new CharacterValidationError(`Le sort d'arcanum mystique de niveau ${arc.spellLevel} (id=${arc.spellId}) n'est pas un choix légal au niveau ${d.level}.`)
  }

  // L'appartenance des compétences reste front-autoritaire : le set maîtrisé (octrois d'espèce
  // inclus) n'est pas connu ici. On ne borne donc qu'au total cumulatif dû.
  if (expertiseSkills.length > 0) {
    const expChoice = choices.find(c => c.kind === 'expertise')
    if (!expChoice) throw new CharacterValidationError(`Cette classe ne peut pas choisir d'expertise au niveau ${d.level}.`)
    if (expertiseSkills.length > expChoice.count) throw new CharacterValidationError(`Trop de compétences d'expertise (${expertiseSkills.length} pour un maximum de ${expChoice.count}).`)
  }

  // Compétences de classe : un pick sur le point de choix `skill` de la classe, validé comme les autres.
  const classSkillPicks: ChoicePick[] = []
  if (classSkills.length > 0) {
    const skillChoice = classSkillChoice(choices, classId)
    if (!skillChoice) throw new CharacterValidationError(`Cette classe ne définit pas de choix de compétences.`)
    classSkillPicks.push(...classSkills.map(value => ({ progressionId: skillChoice.progressionId, value })))
  }

  const picks = [...classSkillPicks, ...choicePicks]
  const error = choicePicksError(picks, choices)
  if (error) throw new CharacterValidationError(error)

  const featureError = featurePicksError(featurePicks, choices, new Set())
  if (featureError) throw new CharacterValidationError(featureError)
  return { picks, choices }
}

// Set as soon as the sheet row is written, for the cleanup of a creation that fails afterwards.
interface CreationProgress { sheetId: number | null }

// The sheet row is written before the batch, which needs its id: without this, a failed creation leaves an empty sheet.
export async function createCharacter(db: Db, d: CreateCharacterInput, ownerId: number): Promise<{ id: number }> {
  const progress: CreationProgress = { sheetId: null }
  try {
    return await writeCharacter(db, d, ownerId, progress)
  } catch (error) {
    if (progress.sheetId != null) {
      await deletePartialSheet(db, progress.sheetId).catch((cleanupError: unknown) => {
        console.error('[createCharacter] partial sheet not deleted:', progress.sheetId, cleanupError)
      })
    }
    throw error
  }
}

async function deletePartialSheet(db: Db, sheetId: number): Promise<void> {
  await db.delete(schema.characterSheets).where(eq(schema.characterSheets.id, sheetId))
  // No foreign key links a custom background to its sheet.
  await db.delete(schema.backgrounds).where(eq(schema.backgrounds.characterSheetId, sheetId))
}

async function writeCharacter(db: Db, d: CreateCharacterInput, ownerId: number, progress: CreationProgress): Promise<{ id: number }> {
  const packIds = await loadUserPackIds(db, ownerId)

  // 1. Lectures des entités résolues côté client
  const [cls] = await db
    .select({ id: schema.classes.id, name: schema.classes.name, hitDice: schema.classes.hitDice, spellcastingType: schema.classes.spellcastingType, ruleset: schema.classes.ruleset })
    .from(schema.classes)
    .where(and(eq(schema.classes.id, d.classId), isAccessible(schema.classes.packId, packIds)))
    .limit(1)
  if (!cls) throw new CharacterValidationError(`Classe introuvable (id=${d.classId}).`)

  // Before any other validation: their messages name spells and features.
  const accessError = await getContentAccessError(db, packIds, getContentRefs(d))
  if (accessError) throw new CharacterValidationError(accessError)

  const subclassId: number | null = d.subclassId ?? null
  const speciesId: number | null = d.speciesId ?? null

  // Les maîtrises fixes de l'historique sont dérivées par la fiche, pas matérialisées ici.
  let backgroundId: number | null = d.backgroundId ?? null
  if (backgroundId) {
    const [bg] = await db
      .select({ id: schema.backgrounds.id })
      .from(schema.backgrounds)
      .where(and(eq(schema.backgrounds.id, backgroundId), sql`${schema.backgrounds.characterSheetId} IS NULL`))
      .limit(1)
    if (!bg) {
      console.warn(`[createCharacter] backgroundId=${backgroundId} non trouvé en DB (ignoré)`)
      backgroundId = null
    }
  }

  // 2. Validation serveur (autorité) — AVANT toute écriture
  const ruleset: Ruleset = cls.ruleset
  await validateRulesetCoherence(db, d, ruleset)
  await validateInventory(db, d.inventory)
  const validated = await validateChoices(db, d, cls.id, subclassId, backgroundId, packIds)
  const hitDieSides = hitDieSidesOf(cls.hitDice)
  if (hitDieSides) {
    const { min, max } = baseHitPointsBounds(Number(hitDieSides), d.level)
    if (d.hpBase < min || d.hpBase > max) throw new CharacterValidationError(`Les PV de base (${d.hpBase}) sortent de ce que permettent les dés de la classe au niveau ${d.level} (${min} à ${max}).`)
  }
  const spellsError = await learnedSpellsError(db, { cls, fromLevel: 0, toLevel: d.level, spellIds: d.spellIds, alreadyKnownIds: [], atCreation: true, subclassId })
  if (spellsError) throw new CharacterValidationError(spellsError)
  const notChosen = (d.preparedSpellIds ?? []).find(id => !d.spellIds.includes(id))
  if (notChosen != null) throw new CharacterValidationError(`Le sort préparé (id=${notChosen}) ne fait pas partie des sorts choisis.`)

  // ── 3. Lectures dépendantes (features passifs, sorts octroyés) — avant le batch ──
  const classFeatureRows = await db
    .select({ id: schema.features.id })
    .from(schema.features)
    .where(and(
      eq(schema.features.classId, cls.id),
      eq(schema.features.featureType, 'class_feature'),
      lte(schema.features.levelRequired, d.level),
      isPassiveGrant(),
      isAccessible(schema.features.packId, packIds),
    ))
  const subclassFeatureRows = subclassId
    ? await db
        .select({ id: schema.features.id })
        .from(schema.features)
        .where(and(
          eq(schema.features.subclassId, subclassId),
          eq(schema.features.featureType, 'subclass_feature'),
          lte(schema.features.levelRequired, d.level),
          isPassiveGrant(),
          isAccessible(schema.features.packId, packIds),
        ))
    : []
  const passiveFeatureIds = [...classFeatureRows, ...subclassFeatureRows].map(f => f.id)

  const pactBoon = await pickedPactBoon(db, d.featurePicks, validated.choices)

  let familiarSpellId: number | null = null
  if (pactBoon === 'chain') {
    const [familiarId] = await loadGrantedSpellIds(db, [{ spellName: 'Appel de familier', packId: null }], ruleset)
    familiarSpellId = familiarId ?? null
  }

  // Sorts innés d'espèce (+ lignée) matérialisés en `character_spells`, sinon ils restent en prose.
  // Nom → id filtré par `ruleset` : deux éditions peuvent partager un nom.
  let speciesGrantSpellIds: number[] = []
  if (speciesId != null) {
    const baseFeatureRows = await db
      .select({ featureId: schema.speciesFeatures.featureId })
      .from(schema.speciesFeatures)
      .where(eq(schema.speciesFeatures.speciesId, speciesId))
    const lineageFeatureRows = d.selectedLineageId != null
      ? await db
          .select({ id: schema.features.id })
          .from(schema.features)
          .where(eq(schema.features.lineageId, d.selectedLineageId))
      : []
    const featureIds = [...baseFeatureRows.map(r => r.featureId), ...lineageFeatureRows.map(r => r.id)]
    if (featureIds.length) {
      const grants = await db
        .select({ packId: schema.features.packId, value: schema.effects.value })
        .from(schema.featureEffects)
        .innerJoin(schema.features, eq(schema.features.id, schema.featureEffects.featureId))
        .innerJoin(schema.effects, eq(schema.featureEffects.effectId, schema.effects.id))
        .where(and(inArray(schema.featureEffects.featureId, featureIds), eq(schema.effects.type, 'spell_grant')))
      speciesGrantSpellIds = await loadGrantedSpellIds(db, grants.flatMap((grant) => {
        const value = grant.value as { spellName?: string, unlockLevel?: number } | null
        return typeof value?.spellName === 'string' && (value.unlockLevel ?? 0) <= d.level
          ? [{ spellName: value.spellName, packId: grant.packId }]
          : []
      }), ruleset)
    }
  }

  let lineageProgressionId: number | null = null
  if (d.selectedLineageId != null && speciesId != null) {
    const [prog] = await db
      .select({ id: schema.progression.id })
      .from(schema.progression)
      .innerJoin(schema.speciesFeatures, eq(schema.speciesFeatures.featureId, schema.progression.featureId))
      .where(and(eq(schema.progression.kind, 'lineage'), eq(schema.speciesFeatures.speciesId, speciesId)))
      .limit(1)
    if (!prog) throw new CharacterValidationError(`L'espèce (id=${speciesId}) n'a pas de point de choix de lignée — structure non seedée ?`)
    lineageProgressionId = prog.id
  }

  // `character_choices` est la source de la décision ; `character_classes.subclass_id` reste écrit (projection).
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

  // 4. Insert de la fiche (HORS batch — id auto-incrément)
  const currentHitDie = hitDieSides ? [{ die: hitDieSides, count: d.level }] : []

  const [sheet] = await db
    .insert(schema.characterSheets)
    .values({
      ownerId,
      name: d.name,
      ruleset,
      speciesId: speciesId ?? undefined,
      backgroundId: backgroundId ?? undefined,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      alignment: alignmentCodeFromBuilderId(d.alignment) as any,
      hpBase: d.hpBase,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      currentHitDie: currentHitDie as any,
      personalityTraits: d.personality ?? '',
      ideals: d.ideals ?? '',
      bonds: d.bonds ?? '',
      flaws: d.flaws ?? '',
      age: d.age ?? '',
      height: d.height ?? '',
      weight: d.weight ?? '',
      eyes: d.eyes ?? '',
      hair: d.hair ?? '',
      skin: d.skin ?? '',
      deity: d.deity ?? '',
      backstory: d.backstory ?? '',
      allies: d.allies ?? '',
      portraitUrl: d.portraitUrl ?? '',
      pp: d.pp ?? 0,
      po: d.po ?? 0,
      pe: d.pe ?? 0,
      pa: d.pa ?? 0,
      pc: d.pc ?? 0,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)
    .returning()
  const sheetId = sheet!.id
  progress.sheetId = sheetId

  // Hors batch : son id est requis pour la liaison.
  let customBackgroundId: number | null = null
  if (d.customBackgroundName) {
    const [customBg] = await db
      .insert(schema.backgrounds)
      .values({ name: d.customBackgroundName, characterSheetId: sheetId, skillProficiencies: d.customBackgroundSkills })
      .returning()
    customBackgroundId = customBg!.id
  }

  // 5. Écritures dépendantes — un seul db.batch() atomique
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stmts: any[] = []

  if (customBackgroundId != null) {
    stmts.push(db.update(schema.characterSheets).set({ backgroundId: customBackgroundId }).where(eq(schema.characterSheets.id, sheetId)))
  }

  stmts.push(db.insert(schema.characterClasses).values({
    characterSheetId: sheetId,
    classId: cls.id,
    level: d.level,
    isMain: true,
    subclassId,
    pactBoon,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any))

  if (d.selectedLineageId != null && lineageProgressionId != null) {
    stmts.push(db.insert(schema.characterChoices).values({
      characterSheetId: sheetId,
      progressionId: lineageProgressionId,
      selectedLineageId: d.selectedLineageId,
    }))
  }

  if (subclassId != null && subclassProgressionId != null) {
    stmts.push(db.insert(schema.characterChoices).values({
      characterSheetId: sheetId,
      progressionId: subclassProgressionId,
      selectedSubclassId: subclassId,
    }).onConflictDoNothing())
  }

  stmts.push(...await featurePickStmts(db, { characterSheetId: sheetId, classId: cls.id, ruleset, picks: d.featurePicks, choices: validated.choices }))

  const abilityScoreChoiceRows = (d.abilityScoreChoices ?? []).map(asc => ({
    characterSheetId: sheetId,
    progressionId: asc.progressionId,
    payload: asc.payload as Partial<Record<AbilityKey, number>>,
  }))
  stmts.push(...chunkRows(schema.characterChoices, abilityScoreChoiceRows)
    .map(rows => db.insert(schema.characterChoices).values(rows)))

  const weaponMasteryRows = (d.weaponMasteryChoices ?? []).flatMap(wm =>
    wm.weapons.map(weapon => ({ characterSheetId: sheetId, progressionId: wm.progressionId, selectedValue: weapon })),
  )
  stmts.push(...chunkRows(schema.characterChoices, weaponMasteryRows)
    .map(rows => db.insert(schema.characterChoices).values(rows).onConflictDoNothing()))

  const passiveFeatureRows = passiveFeatureIds.map(featureId => ({ characterSheetId: sheetId, featureId, currentUses: 0 }))
  stmts.push(...chunkRows(schema.characterFeatures, passiveFeatureRows)
    .map(rows => db.insert(schema.characterFeatures).values(rows)))

  const asiBonusRows = (d.asiBonuses ?? []).map(b => ({
    characterSheetId: sheetId,
    classId: cls.id,
    classLevel: b.classLevel,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ability: b.ability as any,
    amount: b.amount,
  }))
  stmts.push(...chunkRows(schema.characterAbilityScoreImprovements, asiBonusRows)
    .map(rows => db.insert(schema.characterAbilityScoreImprovements).values(rows)))

  const featRows = [
    ...(d.asiFeats ?? []).map(f => ({
      characterSheetId: sheetId,
      featureId: f.featureId,
      currentUses: 0,
      source: 'asi' as const,
      classLevel: f.classLevel,
      choices: f.choices ?? null,
    })),
    ...(d.bonusFeatureId
      ? [{
          characterSheetId: sheetId,
          featureId: d.bonusFeatureId,
          currentUses: 0,
          source: 'bonus' as const,
          classLevel: null as number | null,
          choices: d.bonusFeatChoices ?? null,
        }]
      : []),
  ]
  stmts.push(...chunkRows(schema.characterFeatures, featRows)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map(rows => db.insert(schema.characterFeatures).values(rows as any).onConflictDoNothing()))

  // Faveur des fées (dons marqués `other:{kind:'fey_touched_spells'}`) : octroie Foulée brumeuse
  // (fixe) + le sort de niveau 1 choisi (choices.spellId) comme sorts connus (source 'feat').
  const feyFeatEntries = [
    ...(d.asiFeats ?? []).map(f => ({ featureId: f.featureId, spellId: f.choices?.spellId })),
    ...(d.bonusFeatureId ? [{ featureId: d.bonusFeatureId, spellId: d.bonusFeatChoices?.spellId }] : []),
  ]
  if (feyFeatEntries.length) {
    const markers = await db
      .select({ featureId: schema.featureEffects.featureId, value: schema.effects.value })
      .from(schema.featureEffects)
      .innerJoin(schema.effects, eq(schema.featureEffects.effectId, schema.effects.id))
      .where(and(
        inArray(schema.featureEffects.featureId, feyFeatEntries.map(f => f.featureId)),
        eq(schema.effects.type, 'other'),
      ))
    const feyFeatIds = new Set(
      markers.filter(m => (m.value as { kind?: string } | null)?.kind === 'fey_touched_spells').map(m => m.featureId),
    )
    if (feyFeatIds.size) {
      const featSpellIds = new Set(await loadGrantedSpellIds(db, [{ spellName: 'Foulée brumeuse', packId: null }], ruleset))
      for (const entry of feyFeatEntries) {
        if (feyFeatIds.has(entry.featureId) && entry.spellId != null) featSpellIds.add(entry.spellId)
      }
      if (featSpellIds.size) {
        stmts.push(db.insert(schema.characterSpells)
          .values([...featSpellIds].map(spellId => ({ characterSheetId: sheetId, spellId, isKnown: true, isPrepared: false, source: 'feat' as const })))
          .onConflictDoNothing())
      }
    }
  }

  const abilityScoreRows = Object.entries(d.abilityScores).map(([key, value]) => ({ characterSheetId: sheetId, abilityId: key, value }))
  stmts.push(...chunkRows(schema.characterAbilityScores, abilityScoreRows)
    .map(rows => db.insert(schema.characterAbilityScores).values(rows)))

  // Picks génériques (compétences de classe comprises) → character_choices ; les maîtrises sont dérivées à la lecture.
  stmts.push(...choicePickWriteStmts(db, sheetId, validated.picks))

  if (d.expertiseSkills?.length && expertiseProgressionId != null) {
    stmts.push(...expertiseWriteStmts(db, sheetId, expertiseProgressionId, d.expertiseSkills))
  }

  // Langues et compétence de l'Humain variant, faute d'espèce liée qui porte son choix : stockées comme des ajouts.
  // `armorProficiencyKeys` / `weaponProficiencyKeys` sont vestigiaux (acceptés, ignorés).
  const variantHumanGrants = [
    ...d.selectedLanguages.map(value => ({ proficiencyType: 'language' as const, value })),
    ...(d.variantHumanSkill ? [{ proficiencyType: 'skill' as const, value: d.variantHumanSkill }] : []),
  ]
  const variantHumanRows = variantHumanGrants.map(g => ({ characterSheetId: sheetId, ...g, action: 'grant' as const }))
  stmts.push(...chunkRows(schema.characterProficiencyOverrides, variantHumanRows)
    .map(rows => db.insert(schema.characterProficiencyOverrides).values(rows)))

  const subclassName = (await subclassNamesById(db, [subclassId])).get(subclassId ?? -1) ?? null
  const casterType = effectiveCasterType(cls.ruleset, cls.spellcastingType, classSlugFromName(cls.name) ?? '', subclassName)
  if (casterType !== 'none') {
    const slots = slotsForLevel(casterType, d.level)
    const slotType = casterType === 'pact' ? 'pact_magic' : 'spellcasting'
    const slotRows = slots
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((total, i) => ({ characterSheetId: sheetId, slotLevel: i + 1, slotType: slotType as any, total, used: 0 }))
      .filter(r => r.total > 0)
    stmts.push(...chunkRows(schema.characterSpellSlots, slotRows)
      .map(rows => db.insert(schema.characterSpellSlots).values(rows)))
  }

  const spellRows = d.spellIds.map(spellId => ({ characterSheetId: sheetId, spellId, classId: cls.id, isKnown: true, isPrepared: d.preparedSpellIds?.includes(spellId) ?? true }))
  stmts.push(...chunkRows(schema.characterSpells, spellRows)
    .map(rows => db.insert(schema.characterSpells).values(rows)))

  // isPactWeapon posé à l'insert pour éviter un read+update.
  const inventoryRows = d.inventory.map(({ itemId, quantity }) => ({
    characterSheetId: sheetId,
    itemId,
    quantity,
    isPactWeapon: pactBoon === 'blade' && d.pactWeaponItemId === itemId,
  }))
  stmts.push(...chunkRows(schema.characterInventory, inventoryRows)
    .map(rows => db.insert(schema.characterInventory).values(rows)))

  if (pactBoon === 'chain' && familiarSpellId != null) {
    stmts.push(db.insert(schema.characterSpells)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .values({ characterSheetId: sheetId, spellId: familiarSpellId, classId: cls.id, isKnown: true, isPrepared: false, source: 'pact_chain' } as any)
      .onConflictDoNothing())
  } else if (pactBoon === 'tome' && d.pactBoonCantripIds?.length) {
    const pactCantripRows = d.pactBoonCantripIds.map(spellId => ({ characterSheetId: sheetId, spellId, classId: cls.id, isKnown: true, isPrepared: false, source: 'pact_tome' as const }))
    stmts.push(...chunkRows(schema.characterSpells, pactCantripRows)
      .map(rows => db.insert(schema.characterSpells).values(rows).onConflictDoNothing()))
  }

  // Sort mineur choisi par un trait d'espèce ou de lignée (Haut-elfe) : rangé avec les sorts innés.
  const speciesChoiceSpellIds = validated.picks
    .filter(p => p.spellId != null && validated.choices.some(c =>
      c.progressionId === p.progressionId && (c.ownerSpeciesId != null || c.ownerLineageId != null)))
    .map(p => p.spellId!)
  const speciesSpellIds = [...new Set([...speciesGrantSpellIds, ...speciesChoiceSpellIds])]
  const speciesSpellRows = speciesSpellIds.map(spellId => ({ characterSheetId: sheetId, spellId, isKnown: true, isPrepared: false, source: 'species' as const }))
  stmts.push(...chunkRows(schema.characterSpells, speciesSpellRows)
    .map(rows => db.insert(schema.characterSpells).values(rows).onConflictDoNothing()))

  for (const arc of d.arcaneMysteria ?? []) {
    const source = ARCANUM_SPELL_LEVEL_TO_SOURCE[arc.spellLevel]
    if (source) {
      stmts.push(db.insert(schema.characterSpells)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .values({ characterSheetId: sheetId, spellId: arc.spellId, classId: cls.id, isKnown: true, isPrepared: false, source } as any)
        .onConflictDoNothing())
    }
  }

  if (d.bookOfAncientSecretsSpellIds?.length) {
    stmts.push(db.insert(schema.characterSpells)
      .values(d.bookOfAncientSecretsSpellIds.map(spellId => ({ characterSheetId: sheetId, spellId, classId: cls.id, isKnown: true, isPrepared: false, source: 'book_of_ancient_secrets' as const })))
      .onConflictDoNothing())
  }

  if (stmts.length) {
    // `.batch()` n'est pas sur `BaseSQLiteDatabase` (il vit sur les drivers d1/libsql) → cast.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (db as any).batch(stmts as [any, ...any[]])
  }

  // Les PV courants partent du maximum dérivé : la CON (espèce, ASI, dons) n'est lisible qu'une fois la fiche écrite.
  const written = await loadSheetRelations(db, sheetId)
  await db.update(schema.characterSheets)
    .set({ currentHp: sheetHitPointsOf(written).maxHp })
    .where(eq(schema.characterSheets.id, sheetId))

  return { id: sheetId }
}
