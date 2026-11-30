import {
  ABILITIES,
  ABILITY_SHORT,
  ABILITY_LABELS,
  SKILLS,
  spellSlotsAtLevel,
  profBonusAtLevel,
  abilityMod,
  formatMod,
  type AbilityKey,
} from '~/data/character-builder'
import { SKILLED_FEAT_COUNT } from '~~/shared/rules/tools'
import { getActiveSubclass, getMaxSpellLevel, resolveClassSpellcasting, spellcastingInfoOf, type SpellcastingSubclassRow } from '~~/shared/rules/classSpellcasting'
import { spellsGained } from '~~/shared/rules/spellRules'
import { isGrantSource } from '~~/shared/rules/spellGrants'
import { anyListSpellsGained, spellsLearnedOnLevelUp } from '~~/shared/rules/spellsKnown'
import {
  meetsMulticlassPrerequisites,
  multiclassSkillGrant,
  type MulticlassPrerequisites,
  type MulticlassSkillGrant,
} from '~~/shared/rules/multiclass'
import { proficiencyLabels } from '~~/shared/utils/item'
import { SPELL_CHOICE_KINDS, type ChoiceKind } from '~~/shared/rules/choices'
import { getUnmetFeatRequirement } from '~~/shared/rules/featRequirements'
import { choicesGainedAtLevelUp, featChoicesAtLevelUp, isPickChoice, optionPickValue, type ResolvedChoice } from '~~/shared/rules/resolve'
import { byFeaturePickOrder, isFeaturePickChoice, optionFeatureIds } from '~~/shared/rules/featurePicks'
import { pactBoonOfName, type PactBoon } from '~~/shared/rules/pactBoon'
import type { LevelUpReplacements } from '~~/shared/rules/duplicateProficiencies'
import type { InjectionKey } from 'vue'
import type { CharacterSheet, Spell } from '~~/server/utils/drizzle'
import type { Effect } from '~~/server/db/schema/effects'
import { useCharacterAbilities, type ProficiencyLevel } from './character/useCharacterAbilities'
import { sheetActiveEffectSources, type ActiveEffectsSheet } from '~~/shared/rules/characterEffects'
import { withProficiencyOverrides } from '~~/shared/rules/proficiencyOverrides'
import { averageHitDieValue, hitPointGain, maxHitPoints } from '~~/shared/rules/hitPoints'
import { hitDieValueOf } from '~~/shared/rules/hitDice'
import { useAbilityEffectInputs } from './useCharacterSheet'

// ─── Types ────────────────────────────────────────────────────────────────────

export type AbilityBonuses = Record<AbilityKey, number>

export interface LevelUpState {
  pickedClassId: string | null
  isMulticlass: boolean
  fromLevel: number
  toLevel: number
  hpMethod: 'average' | 'roll' | 'manual'
  hpRolled: number | null
  hpManual: number | null
  newSubclassId: number | null
  newSubclassName: string | null
  expertiseSkills: string[]
  asiChoice: 'asi' | 'feat' | null
  asiBonuses: AbilityBonuses
  featureId: number | null
  featAbility: AbilityKey | null
  // Don Doué : 3 maîtrises au choix (compétences + outils, total = SKILLED_FEAT_COUNT).
  featSkills: string[]
  featTools: string[]
  // Don Linguiste : langues au choix.
  featLanguages: string[]
  newSkills: string[]
  // Picks des points de choix gagnés à ce niveau (instrument du Barde rejoint), par id de progression.
  choicePicks: Record<number, Array<string | number>>
  // Options de feature gagnées à ce niveau (style de combat, pacte, manifestations, Métamagie, manœuvres, disciplines élémentaires), par id de progression.
  featurePicks: Record<number, number[]>
  // Option déjà prise échangée contre une nouvelle sur un point de choix remplaçable (manœuvres, disciplines, manifestations), par id de progression.
  featureReplacements: Record<number, number | null>
  newCantripIds: number[]
  newSpellIds: number[]
  // Sort connu (Barde, Ensorceleur, Occultiste, Rôdeur) échangé contre un nouveau : ce dernier s'ajoute aux sorts dus.
  replacedSpellId: number | null
  pactWeaponInventoryId: number | null
  pactBoonCantripIds: number[]
  // Sort choisi pour l'Arcane Mystérieux (niveau 11/13/15/17). Le niveau du sort
  // dépend du niveau d'occultiste atteint (cf. arcaneMysteriumSpellLevel, dérivé du catalogue).
  arcaneMysteriumSpellId: number | null
  bookOfAncientSecretsSpellIds: number[]
  // Flag positionné par le composant Magie quand l'invocation « Livre des anciens
  // secrets » est dans les choix de cette montée de niveau. Sert à valider le
  // step (2 sorts rituels obligatoires).
  bookOfAncientSecretsRequired: boolean
}

export const BOOK_OF_ANCIENT_SECRETS_NAME = 'Livre des secrets anciens'

const INIT_STATE: LevelUpState = {
  pickedClassId: null,
  isMulticlass: false,
  fromLevel: 0,
  toLevel: 1,
  hpMethod: 'average',
  hpRolled: null,
  hpManual: null,
  newSubclassId: null,
  newSubclassName: null,
  expertiseSkills: [],
  asiChoice: null,
  asiBonuses: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
  featureId: null,
  featAbility: null,
  featSkills: [],
  featTools: [],
  featLanguages: [],
  newSkills: [],
  choicePicks: {},
  featurePicks: {},
  featureReplacements: {},
  newCantripIds: [],
  newSpellIds: [],
  replacedSpellId: null,
  pactWeaponInventoryId: null,
  pactBoonCantripIds: [],
  arcaneMysteriumSpellId: null,
  bookOfAncientSecretsSpellIds: [],
  bookOfAncientSecretsRequired: false,
}

// Copie profonde : les étapes modifient tableaux et objets en place (push, splice…), ce qui
// polluerait INIT_STATE via une copie superficielle.
const freshState = (): LevelUpState => structuredClone(INIT_STATE)

export interface LUStep {
  id: string
  label: string
  icon: string
}

const ALL_LU_STEPS: LUStep[] = [
  { id: 'class', label: 'Classe', icon: 'i-game-icons:sword' },
  { id: 'hp', label: 'Points de vie', icon: 'i-heroicons:heart' },
  { id: 'features', label: 'Aptitudes', icon: 'i-heroicons:sparkles' },
  { id: 'asi', label: 'Carac. / Don', icon: 'i-heroicons:arrow-trending-up' },
  { id: 'skills', label: 'Maîtrises', icon: 'i-heroicons:academic-cap' },
  { id: 'spells', label: 'Magie', icon: 'i-game-icons:spell-book' },
]

// ─── Extended character type (includes abilityScoreImprovements from GET) ─────

export type CharacterSheetWithASI = CharacterSheet & {
  abilityScoreImprovements?: Array<{ ability: AbilityKey, amount: number, classId: number, classLevel: number }>
}

// ─── Composable ───────────────────────────────────────────────────────────────

export const levelUpSheetKey: InjectionKey<Ref<CharacterSheetWithASI | null>> = Symbol('levelUpSheet')

export function injectLevelUpSheet(): Ref<CharacterSheetWithASI | null> {
  const sheet = inject(levelUpSheetKey)
  if (!sheet) throw new Error('La fiche du level-up n\'est pas fournie (levelUpSheetKey).')
  return sheet
}

export function useLevelUp(charSheet: Ref<CharacterSheetWithASI | null>) {
  const state = useState<LevelUpState>('level-up-state', freshState)
  const toast = useToast()

  const ruleset = computed(() => charSheet.value?.ruleset ?? '5')
  const { needsAbility: featNeedsAbility, needsSkilled: featNeedsSkilled, languageCount: featLanguageCount } = useFeats(ruleset)
  const { hasPrivateContent } = useContentAccess()
  const { classCards: catalogCards, classLabels, details } = useContentCards(ruleset)
  const getChoiceTitle = useChoiceTitle()
  const {
    classes: catalogClasses,
    resolveClassId,
    subclassCatalogFor,
    multiclassSkillCountFor,
    multiclassPrerequisitesFor,
    classProficienciesFor,
    hitDieFor,
    getClass,
  } = useBuilderEntities(ruleset)
  const buildFeatChoices = (s: LevelUpState): { ability?: AbilityKey, skills?: string[], tools?: string[], languages?: string[] } | null => {
    if (s.featureId == null) return null
    if (featNeedsSkilled(s.featureId)) return { skills: s.featSkills, tools: s.featTools }
    if (featLanguageCount(s.featureId) > 0) return { languages: s.featLanguages }
    if (s.featAbility) return { ability: s.featAbility }
    return null
  }

  // ── Derived character data ─────────────────────────────────────────────────

  // A class of the sheet stays known after its access is removed, by its name only.
  const classCards = computed<ClassCard[]>(() => [
    ...catalogCards.value,
    ...(charSheet.value?.classes ?? []).flatMap(({ classId, class: cls }) =>
      cls?.packId != null && !catalogCards.value.some(card => card.dbId === classId)
        ? [createClassCard({ ...cls, id: classId }, undefined, classLabels.value)]
        : []),
  ])
  const getClassDbId = (cardId: string | null | undefined): number | null => {
    const card = classCards.value.find(c => c.id === cardId)
    return card?.dbId ?? resolveClassId(card?.dbName)
  }
  const isCatalogLoaded = computed(() => (catalogClasses.value ?? []).length > 0)
  /** The server refuses a level in private content that the account can no longer use. */
  const canLevelUp = (classId: number, classPackId?: number | null, subclass?: { id: number, packId?: number | null } | null) => {
    if (classPackId == null && subclass?.packId == null) return true
    const cls = getClass(classId)
    return !!cls && (subclass?.packId == null || cls.subclasses.some(({ id }) => id === subclass.id))
  }

  const charClasses = computed(() => {
    return (charSheet.value?.classes ?? []).map((cc) => {
      // By id for a private class, which may share its name with a public one.
      const cls = classCards.value.find(c => (cc.class?.packId == null ? c.dbId === undefined && c.dbName === cc.class?.name : c.dbId === cc.classId))
      return {
        dbClassId: cc.classId,
        isAvailable: canLevelUp(cc.classId, cc.class?.packId, cc.subclass),
        classId: cls?.id ?? cc.class?.name?.toLowerCase() ?? '',
        className: cc.class?.name ?? '',
        level: cc.level,
        isMain: cc.isMain,
        dbSubclassId: cc.subclassId ?? null,
        subclassName: cc.subclass?.name ?? null,
        pactBoon: cc.pactBoon ?? null,
        hitDie: hitDieValueOf(cc.class?.hitDice) ?? 8,
        color: cls?.color ?? '#a1a1aa',
        emoji: cls?.emoji ?? '⚔️',
        data: cls ?? null,
        spellcasting: cc.class ? spellcastingInfoOf(resolveClassSpellcasting(cc.class, getActiveSubclass(cc.class, cc.subclass, cc.level))) : null,
      }
    })
  })

  const totalLevel = computed(() => charClasses.value.reduce((s, c) => s + c.level, 0))

  const isMulticlassAllowed = computed(() => (charSheet.value?.classes ?? []).every(cc => cc.class?.allowsMulticlass !== false))

  // Caractéristiques et maîtrises lues dans la MÊME couche que la fiche : le stocké ne porte ni les bonus
  // d'espèce fixes ni ceux des dons, et `character_skills` que les overrides et l'expertise.
  const abilityInputs = useAbilityEffectInputs(charSheet)
  const sheetAbilities = useCharacterAbilities(charSheet, {
    ...abilityInputs,
    proficiencyBonus: computed(() => profBonusAtLevel(totalLevel.value)),
  })

  const finalAbilities = computed<Record<AbilityKey, number>>(() =>
    Object.fromEntries(ABILITIES.map(ab => [ab, sheetAbilities.abilityScores.value[ab]?.total ?? 10])) as Record<AbilityKey, number>,
  )

  const skillsWhere = (keep: (level: ProficiencyLevel) => boolean) =>
    SKILLS.filter(s => keep(sheetAbilities.getEffectiveProficiency(s.key)))

  const expertSkills = computed<string[]>(() => skillsWhere(l => l === 'expert').map(s => s.key))
  const proficientSkills = computed<string[]>(() => skillsWhere(l => l !== 'none').map(s => s.key))
  const eligibleExpertiseSkills = computed(() => skillsWhere(l => l === 'proficient'))

  // Maîtrises d'outils ou de langues déjà acquises : sans les objets ni les effets temporaires de la fiche,
  // qui ne donnent pas de maîtrise durable à exclure des choix.
  const ownedProficiencies = (type: 'tool' | 'language') => {
    const effectType = type === 'tool' ? 'tool_proficiency' : 'language_proficiency'
    const classEffects = (charSheet.value as { classEffects?: Effect[] } | null)?.classEffects ?? []
    const fromEffects = [
      ...abilityInputs.speciesEffects.value,
      ...abilityInputs.featureEffects.value,
      ...abilityInputs.backgroundEffects.value,
      ...abilityInputs.choiceEffects.value,
      ...classEffects,
    ].filter(e => e.type === effectType).map(e => e.value as string)
    return withProficiencyOverrides(fromEffects, charSheet.value?.proficiencyOverrides ?? [], type)
  }
  const ownedTools = computed<string[]>(() => ownedProficiencies('tool'))
  const knownLanguages = computed<string[]>(() => ownedProficiencies('language'))

  const currentSpellIds = computed<number[]>(() => {
    // A class can learn a spell that something else gives.
    return (charSheet.value?.spells ?? []).filter(s => !isGrantSource(s.source)).map(s => s.spellId)
  })

  // ── Picked class data ──────────────────────────────────────────────────────

  const pickedClass = computed(() => {
    if (!state.value.pickedClassId) return null
    return classCards.value.find(c => c.id === state.value.pickedClassId) ?? null
  })

  const pickedCharClass = computed(() => {
    if (!state.value.pickedClassId || state.value.isMulticlass) return null
    return charClasses.value.find(c => c.classId === state.value.pickedClassId) ?? null
  })

  // Modificateur de CON naturel : celui du gain de PV, que ni les objets ni les effets temporaires ne rendent permanent.
  const conMod = computed(() => abilityMod(finalAbilities.value.con))

  // La fiche affiche le maximum avec ses objets et effets temporaires : le même calcul, pour que « avant → après » le soit aussi.
  const liveAbilities = useCharacterAbilities(charSheet, {
    ...abilityInputs,
    activeEffectSources: computed(() => sheetActiveEffectSources(charSheet.value as unknown as ActiveEffectsSheet | null)),
    proficiencyBonus: computed(() => profBonusAtLevel(totalLevel.value)),
  })

  const maxHpAtLevel = (level: number, hpBase: number) => maxHitPoints({
    hpBase,
    adjustment: charSheet.value?.hpAdjustment,
    totalLevel: level,
    conMod: liveAbilities.abilityModifiers.value.con ?? 0,
    perLevelBonus: liveAbilities.hpPerLevelBonus.value,
    exhaustionLevel: 0,
  })
  const currentHpMax = computed(() => maxHpAtLevel(totalLevel.value, charSheet.value?.hpBase ?? 0))

  // Valeur du dé de vie envoyée au serveur, qui en tire le gain (minimum 1 PV par niveau compris).
  const hpDie = computed<number | null>(() => {
    const s = state.value
    if (s.hpMethod === 'average') return pickedHitDie.value != null ? averageHitDieValue(pickedHitDie.value) : null
    return s.hpMethod === 'manual' ? s.hpManual : s.hpRolled
  })

  const hpIncreaseFor = (die: number | null): number | null =>
    die == null
      ? null
      : maxHpAtLevel(totalLevel.value + 1, (charSheet.value?.hpBase ?? 0) + hitPointGain(die, conMod.value)) - currentHpMax.value

  const averageHpGain = computed(() => pickedHitDie.value != null ? hpIncreaseFor(averageHitDieValue(pickedHitDie.value)) ?? 0 : 0)

  // Augmentation du maximum affiché : dé, CON et bonus par niveau du niveau gagné.
  const hpGained = computed(() => hpIncreaseFor(hpDie.value))

  // ── Choix de progression lus dans le CATALOGUE (/api/catalog, lot 6a) ──────
  // Choix résolus aux niveaux d'ARRIVÉE et de DÉPART : le delta pilote le nombre de nouvelles
  // invocations et compétences d'expertise.
  const { catalog, choicesForClassLevel } = useCatalog()
  const luClassDbId = computed(() =>
    charClasses.value.find(c => c.classId === state.value.pickedClassId)?.dbClassId
    ?? getClassDbId(state.value.pickedClassId),
  )
  // Classe déjà sur la fiche : sa ligne servie par le GET ; classe rejointe : le catalogue.
  const pickedHitDie = computed(() =>
    hitDieValueOf(charSheet.value?.classes?.find(cc => cc.classId === luClassDbId.value)?.class?.hitDice)
    ?? hitDieFor(luClassDbId.value))
  const hitDieOfClass = (classSlug: string) => hitDieFor(getClassDbId(classSlug))
  const choicesAtToLevel = computed(() => choicesForClassLevel(luClassDbId.value, state.value.toLevel))
  const choicesAtFromLevel = computed(() => choicesForClassLevel(luClassDbId.value, state.value.fromLevel))

  const multiclassSkills = computed<MulticlassSkillGrant>(() => {
    const dbId = luClassDbId.value
    if (!state.value.isMulticlass || dbId == null) return { count: 0, options: [] }
    return multiclassSkillGrant(dbId, multiclassSkillCountFor(dbId), catalog.value)
  })

  // Prérequis de multiclassage, affichés sans bloquer : « les valeurs de caractéristiques requises
  // par votre classe actuelle et par la nouvelle classe » — pour un personnage déjà multiclassé, chaque
  // classe détenue.
  const currentClassesPrerequisites = computed(() => charClasses.value.map(c => ({
    className: c.className,
    prerequisites: multiclassPrerequisitesFor(c.dbClassId),
  })))
  const multiclassPrerequisitesOf = (classSlug: string): MulticlassPrerequisites =>
    multiclassPrerequisitesFor(getClassDbId(classSlug))
  const meetsCurrentClassesPrerequisites = computed(() =>
    currentClassesPrerequisites.value.every(c => meetsMulticlassPrerequisites(c.prerequisites, finalAbilities.value)))
  const meetsTargetPrerequisites = (classSlug: string): boolean =>
    meetsMulticlassPrerequisites(multiclassPrerequisitesOf(classSlug), finalAbilities.value)

  // Ce que rejoindre une classe accorde : son porteur de
  // multiclassage et son nombre de compétences, lus dans le catalogue comme les prérequis.
  const multiclassGainsOf = (classSlug: string): { proficiencies: string[], skillCount: number } => {
    const dbId = getClassDbId(classSlug)
    return {
      proficiencies: proficiencyLabels(classProficienciesFor(dbId).multiclass),
      skillCount: multiclassSkillCountFor(dbId),
    }
  }

  const knownSpellNames = computed<string[]>(() => {
    return (charSheet.value?.spells ?? []).map(s => s.spell?.name ?? '').filter(Boolean)
  })

  // ── Arcane Mystérieux (Occultiste niveaux 11 / 13 / 15 / 17) ───────────────

  const arcaneMysteriumSpellLevel = computed<number | null>(() => {
    const c = choicesAtToLevel.value.find(ch => ch.kind === 'spell' && ch.ownerLevelRequired === state.value.toLevel)
    return c && c.optionSource.type === 'spells' ? c.optionSource.maxLevel ?? null : null
  })
  const needsArcaneMysterium = computed(() => arcaneMysteriumSpellLevel.value !== null)

  // ── Livre des anciens secrets — sorts rituels (manifestation TCoE) ─────────

  const picksBookOfAncientSecrets = (allInvocationsByName: Record<string, number>) => {
    const id = allInvocationsByName[BOOK_OF_ANCIENT_SECRETS_NAME]
    if (!id) return false
    return invocationPickIds.value.includes(id)
  }

  // ── Subclass availability (lue dans le CATALOGUE, F2 tranche 3) ────────────

  const isSubclassLevel = computed(() => {
    if (!state.value.pickedClassId) return false
    // Classe existante ayant déjà sa sous-classe → ne pas re-demander.
    if (!state.value.isMulticlass && pickedCharClass.value?.subclassName) return false
    return choicesAtToLevel.value.some(c => c.kind === 'subclass' && c.ownerLevelRequired === state.value.toLevel)
  })

  function subclassLevelFor(builderClassId: string): number | null {
    return subclassCatalogFor(getClassDbId(builderClassId))?.subclassLevel ?? null
  }

  // ── Step visibility ────────────────────────────────────────────────────────

  // Owner discret par palier (count 1) — dû au niveau d'arrivée, PAS un delta cumulatif comme l'expertise.
  const isAsiLevel = computed(() => {
    if (!state.value.pickedClassId) return false
    return choicesAtToLevel.value.some(c => c.kind === 'asi_or_feat' && c.ownerLevelRequired === state.value.toLevel)
  })

  // Badge de LevelUpStepClass — discret (pas un delta), cf. isAsiLevel.
  function asiDueForClassLevel(builderClassId: string, level: number): boolean {
    if (level < 1) return false
    const dbId = getClassDbId(builderClassId)
    if (!dbId) return false
    return choicesForClassLevel(dbId, level).some(c => c.kind === 'asi_or_feat' && c.ownerLevelRequired === level)
  }

  // Niveau d'accès au style de combat d'une classe (par builderId), lu dans le catalogue — sert au
  // badge de LevelUpStepClass. On résout au niveau 20 (le point de choix est alors présent) et on lit
  // son `ownerLevelRequired`. `null` si la classe n'a pas de style (ou catalogue pas chargé).
  function fightingStyleLevelFor(builderClassId: string): number | null {
    const dbId = getClassDbId(builderClassId)
    if (!dbId) return null
    return choicesForClassLevel(dbId, 20).find(c => c.kind === 'fighting_style')?.ownerLevelRequired ?? null
  }

  // Expertise : count CUMULATIF (comme les invocations) — le delta départ→arrivée donne le nombre
  // de nouvelles compétences à doubler.
  const expertiseAtToLevel = computed(() => choicesAtToLevel.value.find(c => c.kind === 'expertise')?.count ?? 0)
  const expertiseAtFromLevel = computed(() => choicesAtFromLevel.value.find(c => c.kind === 'expertise')?.count ?? 0)
  const newExpertiseCount = computed(() => Math.max(0, expertiseAtToLevel.value - expertiseAtFromLevel.value))
  const needsExpertise = computed(() => newExpertiseCount.value > 0)

  // Un palier d'expertise tombe-t-il à ce niveau de classe ? (delta > 0) — sert au badge de LevelUpStepClass.
  function expertiseDueForClassLevel(builderClassId: string, level: number): boolean {
    if (level < 1) return false
    const dbId = getClassDbId(builderClassId)
    if (!dbId) return false
    const at = choicesForClassLevel(dbId, level).find(c => c.kind === 'expertise')?.count ?? 0
    const prev = choicesForClassLevel(dbId, level - 1).find(c => c.kind === 'expertise')?.count ?? 0
    return at - prev > 0
  }

  /** Classes that this character may join. */
  const joinableClasses = computed(() => catalogCards.value.filter(card =>
    !charClasses.value.some(cc => cc.classId === card.id) && getClass(getClassDbId(card.id))?.allowsMulticlass !== false))
  const subclassOptions = computed(() => subclassCatalogFor(luClassDbId.value)?.subclasses ?? [])

  // Points de choix de maîtrise que ce niveau de classe rend dus : porteur de multiclassage d'une classe
  // rejointe (instrument du Barde)…
  const mainClassDbId = computed(() => charClasses.value.find(c => c.isMain)?.dbClassId ?? charClasses.value[0]?.dbClassId)
  const gainedChoices = computed<ResolvedChoice[]>(() => {
    const classId = luClassDbId.value
    if (classId == null) return []
    const subclassBefore = charClasses.value.find(c => c.classId === state.value.pickedClassId)?.dbSubclassId
    const subclassAfter = state.value.newSubclassId ?? subclassBefore
    return choicesGainedAtLevelUp(catalog.value, {
      classId,
      fromLevel: state.value.fromLevel,
      toLevel: state.value.toLevel,
      mainClassId: mainClassDbId.value ?? classId,
      subclassIdsBefore: subclassBefore != null ? [subclassBefore] : [],
      subclassIdsAfter: subclassAfter != null ? [subclassAfter] : [],
    })
  })
  const newPickChoices = computed(() => gainedChoices.value.filter(isPickChoice))
  // Options de feature à choisir (style de combat, pacte, manifestations, Métamagie, manœuvres, disciplines élémentaires) ; celles que la fiche porte déjà ne se reprennent pas.
  const newFeaturePickChoices = computed(() => gainedChoices.value.filter(isFeaturePickChoice).sort(byFeaturePickOrder))
  const ownedFeatureIds = computed<number[]>(() => ((charSheet.value?.features ?? []) as Array<{ featureId: number }>).map(f => f.featureId))
  const optionPicks = computed(() => (charSheet.value as { optionPicks?: Array<{ progressionId: number, featureId: number }> } | null)?.optionPicks)
  /** Options that this choice gave: another one may offer the same group. */
  const replaceableIdsOf = (c: ResolvedChoice): number[] => {
    if (!c.replaceable) return []
    if (!optionPicks.value) return ownedFeatureIds.value
    return optionPicks.value.filter(pick => pick.progressionId === c.progressionId).map(pick => pick.featureId)
  }
  const hasReplaceableOption = (c: ResolvedChoice): boolean => {
    const replaceableIds = replaceableIdsOf(c)
    return optionFeatureIds(c).some(id => replaceableIds.includes(id))
  }

  // Choices of the feat taken at this level, and those of the older ones whose option may be replaced.
  const featChoices = computed<ResolvedChoice[]>(() => {
    const classId = luClassDbId.value
    if (classId == null) return []
    const others = charClasses.value.filter(c => c.dbClassId !== classId)
    const subclassId = state.value.newSubclassId ?? charClasses.value.find(c => c.dbClassId === classId)?.dbSubclassId
    return featChoicesAtLevelUp(catalog.value, {
      newFeatId: state.value.asiChoice === 'feat' ? state.value.featureId : null,
      heldIds: ownedFeatureIds.value,
      isImprovementLevel: isAsiLevel.value,
      classLevels: { ...Object.fromEntries(others.map(c => [c.dbClassId, c.level])), [classId]: state.value.toLevel },
      subclassIds: [...others.flatMap(c => c.dbSubclassId ?? []), ...(subclassId == null ? [] : [subclassId])],
    }).filter(c => c.count > 0 || hasReplaceableOption(c))
  })
  const featOptionChoices = computed(() => featChoices.value.filter(isFeaturePickChoice))
  const featPickChoices = computed(() => featChoices.value.filter(isPickChoice))
  const optionChoices = computed(() => [...newFeaturePickChoices.value, ...featOptionChoices.value])
  const unmetFeatRequirement = (featureId: number) => getUnmetFeatRequirement(details.value.featRequirements[featureId], {
    level: totalLevel.value + 1,
    speciesId: charSheet.value?.speciesId ?? null,
    backgroundId: charSheet.value?.backgroundId ?? null,
    featureIds: ownedFeatureIds.value,
  })

  const featurePicksOf = (progressionId: number): number[] => state.value.featurePicks[progressionId] ?? []
  // Échanger une option déjà prise (manœuvres, disciplines) ajoute une option à apprendre.
  const featureReplacementOf = (c: ResolvedChoice): number | null => c.replaceable ? state.value.featureReplacements[c.progressionId] ?? null : null
  const featurePicksDue = (c: ResolvedChoice): number => c.count + (featureReplacementOf(c) != null ? 1 : 0)
  // Une option que le niveau ou la classe ne propose plus ne part pas, pas plus que l'excédent.
  const validFeaturePicks = (c: ResolvedChoice): number[] => {
    const allowed = new Set(optionFeatureIds(c))
    return featurePicksOf(c.progressionId).filter(id => allowed.has(id)).slice(0, featurePicksDue(c))
  }
  const featurePicksPayload = computed(() => optionChoices.value.flatMap(c =>
    validFeaturePicks(c).map(featureId => ({ progressionId: c.progressionId, featureId }))))
  const featureReplacementsPayload = computed(() => optionChoices.value.flatMap((c) => {
    const featureId = featureReplacementOf(c)
    return featureId != null ? [{ progressionId: c.progressionId, featureId }] : []
  }))
  // Ce qui n'est plus à prendre sur ce point de choix : ce que la fiche porte, et ce qu'un autre point de choix de ce
  // level-up a pris (le 2ᵉ style de combat diffère du premier).
  const featurePicksUnavailable = (progressionId: number): number[] => [
    ...ownedFeatureIds.value,
    ...optionChoices.value.filter(c => c.progressionId !== progressionId).flatMap(validFeaturePicks),
  ]

  // Le pacte pris à ce niveau, lu dans le nom de l'option choisie ; sinon celui que la classe a déjà.
  const pactChoice = computed(() => newFeaturePickChoices.value.find(c => c.kind === 'pact_boon'))
  const { nameOf: pactOptionName } = useFeatureOptions(() => pactChoice.value ? optionFeatureIds(pactChoice.value) : [])
  const pickedPactBoon = computed<PactBoon | null>(() =>
    pactBoonOfName(pactChoice.value ? pactOptionName(validFeaturePicks(pactChoice.value)[0]) : null))
  const effectivePactBoon = computed<PactBoon | null>(() => pickedCharClass.value?.pactBoon ?? pickedPactBoon.value)
  const invocationPickIds = computed<number[]>(() => newFeaturePickChoices.value
    .filter(c => c.kind === 'invocations')
    .flatMap(validFeaturePicks))
  // Les manifestations que la fiche porte déjà : certaines en exigent une autre.
  const knownInvocationNames = computed<string[]>(() =>
    ((charSheet.value as { features?: Array<{ feature?: { name: string, featureType: string } }> } | null)?.features ?? [])
      .flatMap(f => f.feature?.featureType === 'eldritch_invocation' ? [f.feature.name] : []))

  // Ce que le joueur a choisi à ce niveau, nommé pour l'aperçu et le récapitulatif.
  const pickedFeatureIds = computed(() => [
    ...optionChoices.value.flatMap(validFeaturePicks),
    ...featureReplacementsPayload.value.map(r => r.featureId),
  ])
  const { nameOf: pickedFeatureName } = useFeatureOptions(pickedFeatureIds)
  const pickedFeatureGroups = computed(() => optionChoices.value
    .map(c => ({ title: getChoiceTitle(c) ?? 'Choix', names: validFeaturePicks(c).flatMap(id => pickedFeatureName(id) ?? []) }))
    .filter(g => g.names.length))
  const replacedFeatureNames = computed(() => featureReplacementsPayload.value.flatMap(r => pickedFeatureName(r.featureId) ?? []))
  // Remplacements ouverts par une maîtrise que la classe rejointe double, calculés par le
  // serveur qui seul connaît les picks déjà enregistrés. Facultatifs, comme à la création.
  const NO_REPLACEMENTS: LevelUpReplacements = { choices: [], duplicated: { skills: [], tools: [] } }
  const { data: replacementsData } = useAsyncData<LevelUpReplacements>(
    () => `level-up-replacements:${charSheet.value?.id}:${state.value.isMulticlass ? luClassDbId.value : 'none'}`,
    () => (state.value.isMulticlass && charSheet.value?.id != null && luClassDbId.value != null
      ? $fetch<LevelUpReplacements>(`/api/character_sheets/${charSheet.value.id}/level-up-replacements`, { query: { classId: luClassDbId.value } })
      : Promise.resolve(NO_REPLACEMENTS)),
    { default: () => NO_REPLACEMENTS },
  )
  const replacementChoices = computed<ResolvedChoice[]>(() => replacementsData.value?.choices ?? [])
  const duplicatedProficiencies = computed(() => [
    ...(replacementsData.value?.duplicated.skills ?? []).map(k => SKILLS.find(s => s.key === k)?.label ?? k),
    ...(replacementsData.value?.duplicated.tools ?? []),
  ])
  const picksOf = (progressionId: number): Array<string | number> => state.value.choicePicks[progressionId] ?? []
  const validPicks = (c: ResolvedChoice): Array<string | number> => {
    const allowed = new Set(c.options.map(optionPickValue))
    return picksOf(c.progressionId).filter(value => allowed.has(value)).slice(0, c.count)
  }
  const areFeatChoicesComplete = computed(() =>
    featOptionChoices.value.every(c => validFeaturePicks(c).length === featurePicksDue(c))
    && featPickChoices.value.every(c => validPicks(c).length === c.count))
  const choicePicksPayload = (choices: ResolvedChoice[]) => choices.flatMap(c => validPicks(c).map(v =>
    (SPELL_CHOICE_KINDS as readonly ChoiceKind[]).includes(c.kind) ? { progressionId: c.progressionId, spellId: v as number } : { progressionId: c.progressionId, value: v as string }))
  // Ennemis et terrains déjà pris sur ce point de choix : un point de choix qui grandit ne les reprend pas.
  const labelPicks = computed(() => (charSheet.value as { labelPicks?: Array<{ featureId: number, value: string }> } | null | undefined)?.labelPicks ?? [])
  const ownedFor = (choice: ResolvedChoice): string[] => {
    if (choice.kind === 'skill') return proficientSkills.value
    if (choice.kind === 'language') return knownLanguages.value
    if (choice.kind === 'terrain' || choice.kind === 'favored_enemy') {
      return labelPicks.value.filter(p => p.featureId === choice.ownerFeatureId).map(p => p.value)
    }
    return [...ownedTools.value, ...knownLanguages.value]
  }

  const needsMulticlassSkills = computed(() => multiclassSkills.value.count > 0)
  // Plafonné aux compétences pas encore maîtrisées, comme les sorts : une liste épuisée ne bloque pas l'étape.
  const requiredMulticlassSkillPicks = computed(() => {
    const owned = new Set(proficientSkills.value)
    return Math.min(multiclassSkills.value.count, multiclassSkills.value.options.filter(k => !owned.has(k)).length)
  })

  // Comme le dé de vie : la ligne de la fiche si elle porte déjà la classe, sinon celle du catalogue. Une sous-classe
  // choisie à ce niveau n'est que dans le catalogue.
  const spellcastingOwner = computed(() => {
    const catalogClass = getClass(luClassDbId.value)
    const owned = charSheet.value?.classes?.find(cc => cc.classId === luClassDbId.value)
    const cls = owned?.class ?? catalogClass
    if (!cls) return null
    const newSubclassId = state.value.newSubclassId
    // A subclass that the catalog does not hold has unknown rules: they are missing, not absent.
    const subclass: SpellcastingSubclassRow & { id: number } | null | undefined = newSubclassId == null
      ? owned?.subclass
      : catalogClass?.subclasses.find(sub => sub.id === newSubclassId) ?? { id: newSubclassId }
    return { cls, subclass: getActiveSubclass(cls, subclass, state.value.toLevel) }
  })
  const classSpellcasting = computed(() => spellcastingOwner.value
    ? resolveClassSpellcasting(spellcastingOwner.value.cls, spellcastingOwner.value.subclass)
    : null)
  const areSpellRulesMissing = computed(() => classSpellcasting.value?.status === 'missing')
  const levelUpSpellcasting = computed(() => classSpellcasting.value ? spellcastingInfoOf(classSpellcasting.value) : null)

  const hasSpellcasting = computed(() => {
    if (!levelUpSpellcasting.value) return false
    const startsAt = levelUpSpellcasting.value.startsAtLevel ?? 1
    return state.value.toLevel >= startsAt
  })

  // ── Nouveaux sorts (étape Magie) ──────────────────────────────────────────

  const spellRules = computed(() => classSpellcasting.value?.rules ?? null)
  const spellPointsFormula = computed(() => details.value.classes.find(({ id }) => id === luClassDbId.value)?.spellPoints)
  const spellLearning = computed(() => spellRules.value?.learning ?? null)
  const spellsLearned = computed(() => hasSpellcasting.value
    ? spellsLearnedOnLevelUp(spellRules.value, state.value.fromLevel, state.value.toLevel)
    : { cantrips: 0, spells: 0 })
  const cantripsToLearn = computed(() => spellsLearned.value.cantrips)
  const spellsToLearn = computed(() => spellsLearned.value.spells)

  const anyListSpells = computed(() => classSpellcasting.value && hasSpellcasting.value
    ? anyListSpellsGained(classSpellcasting.value, state.value.fromLevel, state.value.toLevel)
    : { anyList: 0, extra: 0 })
  const freeListPicks = computed(() => anyListSpells.value.anyList + anyListSpells.value.extra)

  // Plafonné par le niveau DANS la classe montée, pas par les emplacements combinés du multiclassage.
  const maxLearnableSpellLevel = computed(() => (classSpellcasting.value && hasSpellcasting.value
    ? getMaxSpellLevel(classSpellcasting.value, state.value.toLevel)
    : 0))

  const catalogQuery = useCatalogQuery(ruleset)
  const spellsUrl = useCatalogUrl('spells')
  const classSpellsQuery = computed(() => hasSpellcasting.value
    ? {
        ...getClassSpellQuery(hasPrivateContent.value, {
          classId: luClassDbId.value,
          listClassName: classSpellcasting.value?.listClassName ?? pickedClass.value?.dbName ?? '',
          subclassId: spellcastingOwner.value?.subclass?.id,
          backgroundId: charSheet.value?.backgroundId,
        }),
        ...catalogQuery.value,
      }
    : null)
  const { data: classSpellsData, pending: classSpellsPending } = useAsyncData<Spell[]>(
    () => `level-up-class-spells:${spellsUrl.value}:${JSON.stringify(classSpellsQuery.value)}`,
    (): Promise<Spell[]> => (classSpellsQuery.value
      ? $fetch(spellsUrl.value, { query: classSpellsQuery.value })
      : Promise.resolve([])),
    { default: () => [] },
  )
  const classSpells = computed<Spell[]>(() => classSpellsData.value ?? [])

  const { data: anySpellsData, pending: anySpellsPending } = useAsyncData<Spell[]>(
    () => `level-up-any-spells:${spellsUrl.value}:${freeListPicks.value > 0}:${JSON.stringify(catalogQuery.value)}`,
    (): Promise<Spell[]> => (freeListPicks.value > 0 ? $fetch(spellsUrl.value, { query: catalogQuery.value }) : Promise.resolve([])),
    { default: () => [] },
  )
  const classSpellIds = computed(() => new Set(classSpells.value.map(s => s.id)))
  const isOutsideClassList = (id: number) => freeListPicks.value > 0 && !classSpellIds.value.has(id)
  const outsidePicks = computed(() => state.value.newSpellIds.filter(isOutsideClassList).length)
  const canPickOutsideClassList = computed(() => outsidePicks.value < freeListPicks.value)

  // Chevalier occulte, Escroc arcanique : la plupart des sorts viennent de deux écoles ; quelques-uns sont d'école libre.
  const schoolRestriction = computed(() => {
    const restriction = classSpellcasting.value?.schoolRestriction
    if (!restriction) return null
    return {
      schools: restriction.schools,
      freePicks: spellsGained(restriction.anySchoolSpells, state.value.fromLevel, state.value.toLevel) + (state.value.replacedSpellId != null ? 1 : 0),
    }
  })
  const isOutsideSchool = (spell: Spell) => !!schoolRestriction.value && !schoolRestriction.value.schools.includes(spell.school?.name ?? '')
  const outsideSchoolPicks = computed(() => state.value.newSpellIds
    .filter(id => classSpells.value.some(s => s.id === id && isOutsideSchool(s))).length)
  const isSchoolBlocked = (spell: Spell) =>
    isOutsideSchool(spell) && !state.value.newSpellIds.includes(spell.id) && outsideSchoolPicks.value >= (schoolRestriction.value?.freePicks ?? 0)

  const learnableCantrips = computed(() => classSpells.value.filter(s => s.level === 0))
  const learnableSpells = computed(() =>
    (freeListPicks.value > 0 ? anySpellsData.value ?? [] : classSpells.value)
      .filter(s => s.level >= 1 && s.level <= maxLearnableSpellLevel.value),
  )

  // Choix exigés = dû, plafonné aux candidats encore inconnus : un catalogue incomplet ne doit pas
  // bloquer l'étape. Pendant le chargement, on exige le dû entier.
  const requiredPicks = (due: number, candidates: Spell[]) => {
    if (classSpellsPending.value || anySpellsPending.value) return due
    const available = candidates.filter(s => !currentSpellIds.value.includes(s.id)).length
    return Math.min(due, available)
  }
  const requiredCantripPicks = computed(() => requiredPicks(cantripsToLearn.value, learnableCantrips.value))
  // Remplacement (Barde, Ensorceleur, Occultiste, Rôdeur) : à chaque niveau gagné dans une classe qu'on
  // possède déjà, un sort connu de la classe peut être échangé contre un autre de sa liste.
  const replaceableSpells = computed(() => {
    const classId = charClasses.value.find(c => c.classId === state.value.pickedClassId)?.dbClassId
    if (spellLearning.value !== 'known' || state.value.isMulticlass || !hasSpellcasting.value || classId == null) return []
    return (charSheet.value?.spells ?? []).flatMap(cs =>
      cs.spell && cs.spell.level >= 1 && cs.source == null && (cs.classId === classId || cs.classId == null)
        ? [{ id: cs.spellId, name: cs.spell.name, level: cs.spell.level }]
        : [])
  })
  const spellPicksDue = computed(() => spellsToLearn.value + anyListSpells.value.extra + (state.value.replacedSpellId != null ? 1 : 0))
  const requiredSpellPicks = computed(() => requiredPicks(spellPicksDue.value, learnableSpells.value))

  // ── Active steps ───────────────────────────────────────────────────────────

  const activeSteps = computed(() => ALL_LU_STEPS.filter((s) => {
    if (s.id === 'asi') return isAsiLevel.value
    if (s.id === 'skills') return needsMulticlassSkills.value || newPickChoices.value.length > 0 || replacementChoices.value.length > 0
    if (s.id === 'spells') return hasSpellcasting.value || areSpellRulesMissing.value
    return true
  }))

  // ── Navigation ─────────────────────────────────────────────────────────────

  const currentStepId = useState<string>('level-up-step', () => 'class')

  const currentIdx = computed(() => activeSteps.value.findIndex(s => s.id === currentStepId.value))
  const currentStep = computed(() => activeSteps.value[currentIdx.value] ?? null)
  const isLastStep = computed(() => currentIdx.value === activeSteps.value.length - 1)
  const canGoPrev = computed(() => currentIdx.value > 0)

  // ── Step validation ────────────────────────────────────────────────────────

  const isStepComplete = computed(() => (stepId: string): boolean => {
    const s = state.value
    switch (stepId) {
      case 'class':
        return !!s.pickedClassId

      case 'hp':
        return hpDie.value != null && hpDie.value >= 1 && hpDie.value <= (pickedHitDie.value ?? 12)

      case 'features': {
        if (isSubclassLevel.value && !s.newSubclassId) return false
        if (!newFeaturePickChoices.value.every(c => validFeaturePicks(c).length === featurePicksDue(c))) return false
        if (needsExpertise.value && s.expertiseSkills.length < newExpertiseCount.value) return false
        return true
      }

      case 'asi': {
        if (!areFeatChoicesComplete.value) return false
        if (s.asiChoice === 'feat') {
          if (s.featureId == null || unmetFeatRequirement(s.featureId)) return false
          if (featNeedsAbility(s.featureId) && !s.featAbility) return false
          if (featNeedsSkilled(s.featureId) && (s.featSkills.length + s.featTools.length) !== SKILLED_FEAT_COUNT) return false
          if (s.featLanguages.length !== featLanguageCount(s.featureId)) return false
          return true
        }
        if (s.asiChoice !== 'asi') return false
        const total = Object.values(s.asiBonuses).reduce((a, b) => a + b, 0)
        return total === 2
      }

      case 'skills':
        return s.newSkills.length >= requiredMulticlassSkillPicks.value
          && newPickChoices.value.every(c => picksOf(c.progressionId).length === c.count)

      case 'spells':
        if (areSpellRulesMissing.value) return false
        if (s.newCantripIds.length < requiredCantripPicks.value) return false
        if (s.newSpellIds.length < requiredSpellPicks.value) return false
        if (pickedPactBoon.value === 'tome' && s.pactBoonCantripIds.length < 3) return false
        if (needsArcaneMysterium.value && s.arcaneMysteriumSpellId === null) return false
        if (s.bookOfAncientSecretsRequired && s.bookOfAncientSecretsSpellIds.length < 2) return false
        return true

      default:
        return false
    }
  })

  const canGoNext = computed(() => isStepComplete.value(currentStepId.value))

  // ── Step summaries ─────────────────────────────────────────────────────────

  // L'option prise quand il n'y en a qu'une, sinon leur nombre.
  const featureSummary = computed(() => {
    const names = pickedFeatureGroups.value.flatMap(g => g.names)
    return names.length === 1 ? names[0]! : names.length ? `${names.length} options` : null
  })

  const stepSummaries = computed<Record<string, string | null>>(() => {
    const s = state.value
    const cls = pickedClass.value
    return {
      class: cls
        ? `${cls.name}${s.isMulticlass ? ' (nouveau)' : ` niv.${s.toLevel}`}`
        : null,
      hp: hpGained.value != null ? `+${hpGained.value} PV` : null,
      features: s.newSubclassName ?? featureSummary.value,
      asi: s.asiChoice === 'feat'
        ? (s.featureId != null ? 'don' : null)
        : (Object.values(s.asiBonuses).some(v => v > 0) ? '+2 carac.' : null),
      skills: s.newSkills.length > 0 ? `${s.newSkills.length} compétence(s)` : null,
      spells: (s.newCantripIds.length + s.newSpellIds.length) > 0
        ? `${s.newCantripIds.length + s.newSpellIds.length} sorts`
        : null,
    }
  })

  function goTo(stepId: string) {
    if (activeSteps.value.some(s => s.id === stepId)) {
      currentStepId.value = stepId
    }
  }

  function goNext() {
    if (!canGoNext.value || isLastStep.value) return
    currentStepId.value = activeSteps.value[currentIdx.value + 1]!.id
  }

  function goPrev() {
    if (!canGoPrev.value) return
    currentStepId.value = activeSteps.value[currentIdx.value - 1]!.id
  }

  function resetWizard() {
    state.value = freshState()
    currentStepId.value = 'class'
  }

  // Tous les choix en aval dépendent de la classe : en changer repart d'un état vierge.
  function selectClass(classId: string, fromLevel: number) {
    const s = state.value
    if (s.pickedClassId === classId && s.fromLevel === fromLevel) return
    state.value = { ...freshState(), pickedClassId: classId, isMulticlass: fromLevel === 0, fromLevel, toLevel: fromLevel + 1 }
  }

  // ── Submit ─────────────────────────────────────────────────────────────────

  async function submit() {
    const id = charSheet.value?.id
    if (!id || !pickedClass.value) return

    const s = state.value

    // Classe déjà possédée : son dbClassId est connu ; en multiclasse, il faut le résoudre.
    const existingDbClassId = charClasses.value.find(c => c.classId === s.pickedClassId)?.dbClassId
    const classId = existingDbClassId ?? getClassDbId(s.pickedClassId)
    if (!classId) {
      toast.add({
        title: 'Classe introuvable en base',
        description: `Aucune classe "${pickedClass.value.dbName}" en DB.`,
        color: 'error',
      })
      return
    }

    await $fetch(`/api/character_sheets/${id}/level-up`, {
      method: 'POST',
      body: {
        classId,
        isMulticlass: s.isMulticlass,
        hpDie: hpDie.value,
        subclassId: s.newSubclassId,
        expertiseSkills: s.expertiseSkills,
        asiChoice: s.asiChoice,
        asiBonuses: s.asiChoice === 'asi' ? s.asiBonuses : null,
        featureId: s.asiChoice === 'feat' ? s.featureId : null,
        featChoices: s.asiChoice === 'feat' ? buildFeatChoices(s) : null,
        newSkills: s.newSkills,
        choicePicks: choicePicksPayload([...newPickChoices.value, ...featPickChoices.value, ...replacementChoices.value]),
        featurePicks: featurePicksPayload.value,
        featureReplacements: featureReplacementsPayload.value,
        newCantripIds: s.newCantripIds,
        newSpellIds: s.newSpellIds,
        pactWeaponInventoryId: s.pactWeaponInventoryId,
        pactBoonCantripIds: s.pactBoonCantripIds,
        replacedSpellId: s.replacedSpellId,
        arcaneMysteriumSpellId: s.arcaneMysteriumSpellId,
        bookOfAncientSecretsSpellIds: s.bookOfAncientSecretsSpellIds,
      },
    })
  }

  return {
    // State
    state,
    ruleset,
    pickedHitDie,
    hitDieOfClass,
    // Character data
    charClasses,
    totalLevel,
    finalAbilities,
    conMod,
    expertSkills,
    proficientSkills,
    eligibleExpertiseSkills,
    ownedTools,
    knownLanguages,
    currentSpellIds,
    // Picked class
    pickedClass,
    pickedCharClass,
    // HP
    averageHpGain,
    hpGained,
    hpDie,
    hpPerLevelBonus: liveAbilities.hpPerLevelBonus,
    currentHpMax,
    // Step conditions
    isSubclassLevel,
    subclassLevelFor,
    isAsiLevel,
    asiDueForClassLevel,
    fightingStyleLevelFor,
    needsExpertise,
    newExpertiseCount,
    expertiseDueForClassLevel,
    needsMulticlassSkills,
    multiclassSkills,
    requiredMulticlassSkillPicks,
    newPickChoices,
    newFeaturePickChoices,
    featurePicksPayload,
    featureReplacementsPayload,
    ownedFeatureIds,
    featurePicksUnavailable,
    pickedFeatureGroups,
    replacedFeatureNames,
    replacementChoices,
    duplicatedProficiencies,
    ownedFor,
    currentClassesPrerequisites,
    meetsCurrentClassesPrerequisites,
    multiclassPrerequisitesOf,
    meetsTargetPrerequisites,
    multiclassGainsOf,
    hasSpellcasting,
    spellRules,
    spellPointsFormula,
    spellLearning,
    areSpellRulesMissing,
    cantripsToLearn,
    spellsToLearn,
    maxLearnableSpellLevel,
    classSpells,
    classSpellsPending,
    learnableCantrips,
    learnableSpells,
    requiredCantripPicks,
    requiredSpellPicks,
    replaceableSpells,
    spellPicksDue,
    freeListPicks,
    isOutsideClassList,
    canPickOutsideClassList,
    schoolRestriction,
    outsideSchoolPicks,
    isSchoolBlocked,
    levelUpSpellcasting,
    pickedPactBoon,
    effectivePactBoon,
    knownInvocationNames,
    knownSpellNames,
    needsArcaneMysterium,
    arcaneMysteriumSpellLevel,
    picksBookOfAncientSecrets,
    // Navigation
    activeSteps,
    currentStepId,
    currentStep,
    currentIdx,
    isLastStep,
    canGoNext,
    canGoPrev,
    isStepComplete,
    stepSummaries,
    goTo,
    goNext,
    goPrev,
    resetWizard,
    selectClass,
    submit,
    featNeedsAbility,
    featNeedsSkilled,
    featLanguageCount,
    classCards,
    joinableClasses,
    subclassOptions,
    isCatalogLoaded,
    featOptionChoices,
    featPickChoices,
    replaceableIdsOf,
    hasReplaceableOption,
    unmetFeatRequirement,
    details,
    // Re-exports for step components
    ABILITIES,
    ABILITY_SHORT,
    ABILITY_LABELS,
    SKILLS,
    profBonusAtLevel,
    abilityMod,
    formatMod,
    spellSlotsAtLevel,
    isMulticlassAllowed,
    toast,
  }
}
