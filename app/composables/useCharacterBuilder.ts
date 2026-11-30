import {
  ALIGNMENTS,
  ABILITIES,
  ABILITY_SHORT,
  SKILLS,
  abilityMod,
  formatMod,
  profBonusAtLevel,
  spellSlotsAtLevel,
  type AbilityKey,
  type SubraceData,
} from '~/data/character-builder'
import { ALL_TOOLS, SKILLED_FEAT_COUNT } from '~~/shared/rules/tools'
import { getActiveSubclass, getMaxSpellLevel, resolveClassSpellcasting, spellcastingInfoOf } from '~~/shared/rules/classSpellcasting'
import { spellsGained } from '~~/shared/rules/spellRules'
import { anyListSpellsGained, cantripsKnownAt, preparedSpellsLimit, spellsKnownAt } from '~~/shared/rules/spellsKnown'
import { SPELL_CHOICE_KINDS, type ChoiceKind } from '~~/shared/rules/choices'
import { isValidAbilityDistribution } from '~~/shared/rules/composite'
import { meetsBackgroundPrerequisite } from '~~/shared/rules/creatureTypes'
import { getEarlierFeatIds, getUnmetFeatRequirement, type TakenFeat } from '~~/shared/rules/featRequirements'
import { LANGUAGE_KEYS } from '~~/shared/rules/languages'
import { duplicatedValues, proficiencyDuplicates } from '~~/shared/rules/duplicateProficiencies'
import { classSkillChoice, isPickChoice, optionPickValue, type CharacterProjection, type ResolvedChoice } from '~~/shared/rules/resolve'
import { byFeaturePickOrder, isFeaturePickChoice, optionFeatureIds } from '~~/shared/rules/featurePicks'
import { pactBoonOfName, type PactBoon } from '~~/shared/rules/pactBoon'
import { resolveAbilityScore, sumAbilityIncreases, sumAbilityMaxIncreases } from '~~/shared/rules/abilityScores'
import { averageBaseHitPoints, averageHitDieValue, baseHitPoints, baseHitPointsBounds } from '~~/shared/rules/hitPoints'
import { emptySelection, expandEquipment, type EquipmentPacks, type EquipmentSelection, type EquipmentSources } from '~~/shared/rules/startingEquipment'
import type { Effect } from '~~/server/db/schema/effects'
import type { Ruleset } from '~~/shared/rules/ruleset'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface BuilderState {
  ruleset: Ruleset
  // Étape 1 — Race
  raceId: string | null
  isVariantHuman: boolean
  subraceId: string | null
  halfElfBonuses: AbilityKey[]
  variantHumanBonuses: AbilityKey[]
  variantHumanSkill: string | null
  // Bonus de caractéristiques FLEXIBLES (Fadette/MPMM : +2 sur une carac. et +1 sur une autre,
  // OU +1 sur trois). Distribution au choix du joueur ; somme attendue = 3, max 2 par carac.
  fairyAsiBonuses: Partial<Record<AbilityKey, number>>

  // Étape 2 — Classe
  classId: string | null
  subclass: string | null
  // Only the id tells a private subclass from a public one of the same name; `null` in a draft from before it.
  subclassId: number | null
  skills: string[]
  level: number
  expertiseSkills: string[]
  hpMode: 'average' | 'roll' | 'manual'
  hpRolled: number[] | null // jets pour niveaux 2+ (longueur = level - 1)
  hpManual: number | null

  // Étape 3 — Caractéristiques
  abilityMethod: 'standard' | 'pointbuy' | 'roll'
  abilities: Partial<Record<AbilityKey, number | null>>
  abilityAssigns: Partial<Record<AbilityKey, number>>
  pbScores: Record<AbilityKey, number>
  rolledSets: { dice: number[], total: number }[] | null

  // Étape 4 — Sorts
  selectedCantrips: number[]
  selectedSpells: number[]
  // Grimoire du Magicien : le sous-ensemble préparé de `selectedSpells`.
  preparedSpells: number[]

  // Étape 5 — Description
  name: string
  backgroundId: string | null
  alignment: string | null
  personality: string
  ideals: string
  bonds: string
  flaws: string

  age: string
  height: string
  weight: string
  eyes: string
  hair: string
  skin: string
  deity: string
  backstory: string
  allies: string
  portraitUrl: string

  // Picks des points de choix d'espèce, de lignée, d'historique ou de classe (compétence, outil, langue :
  // valeur ; sort mineur : id), par id de progression.
  choicePicks: Record<number, Array<string | number>>
  // Options de feature choisies (style de combat, pacte, manifestations, Métamagie, manœuvres, disciplines élémentaires), par id de progression.
  featurePicks: Record<number, number[]>
  // Ability bonuses chosen with the species, by progression id.
  abilityScorePicks: Record<number, Partial<Record<AbilityKey, number>>>
  // The draft may hold private content: it is checked again when the wizard opens.
  hadPrivateContent: boolean

  // Langues de l'Humain variant (clés de langue), faute d'espèce liée qui porte son choix
  selectedLanguages: string[]

  // Étape 5 — Background personnalisé
  customBackgroundName: string
  customBackgroundSkills: string[]

  // Étape 6 — Équipement
  equipmentSelection: EquipmentSelection

  // Accessoires de la faveur de pacte (le pacte lui-même est un pick de `featurePicks`)
  pactWeaponItemName: string | null
  selectedPactBoonCantripIds: number[]

  // Choix par palier d'ASI (niveau de classe) : carac ('asi') ou don ('feat').
  // Format : { 4: 'asi', 8: 'feat', 12: 'asi', ... }
  asiChoice: Record<number, 'asi' | 'feat'>

  // Bonus ASI répartis par palier d'ASI (uniquement quand asiChoice[lvl] === 'asi').
  // À chaque palier, le joueur dispose de 2 points à répartir (+2 sur une carac
  // OU +1+1 sur deux).
  // Format : { 4: { str: 2 }, 8: { dex: 1, con: 1 }, ... }
  asiBonuses: Record<number, Partial<Record<AbilityKey, number>>>

  // Don choisi par palier (uniquement quand asiChoice[lvl] === 'feat').
  // Valeur = features.id du don (résolu via useFeats). Persisté via
  // character_features avec source='asi'.
  asiFeats: Record<number, number>

  // Don bonus hors-palier (homebrew MJ). Choisi via le step dédié 'feats'.
  // Valeur = features.id du don. Persisté via character_features avec source='bonus'.
  bonusFeatureId: number | null

  // Choix résolus des dons (ex : caractéristique +1 d'Observateur), indexés par
  // features.id du don. Vaut pour le don bonus ET les dons d'ASI.
  featChoices: Record<number, { ability?: AbilityKey, spellId?: number, skills?: string[], tools?: string[], languages?: string[] }>

  // Arcanums mystiques (Occultiste niv 11/13/15/17). À la création d'un perso de haut
  // niveau, TOUS les arcanums débloqués (≤ niveau) sont configurables → map niveau de
  // sort (6/7/8/9) → id du sort choisi (lançable 1× par repos long, sans emplacement).
  arcaneMysteriumSpellIds: Record<number, number>

  bookOfAncientSecretsSpellIds: number[]
  // Flag positionné par StepSpells via watchEffect : true tant que la
  // manifestation est choisie → la validation step Sorts exige 2 rituels.
  bookOfAncientSecretsRequired: boolean
}

export const BOOK_OF_ANCIENT_SECRETS_NAME = 'Livre des secrets anciens'

const INIT_STATE: BuilderState = {
  ruleset: '5',
  raceId: null,
  isVariantHuman: false,
  subraceId: null,
  halfElfBonuses: [],
  variantHumanBonuses: [],
  variantHumanSkill: null,
  fairyAsiBonuses: {},
  classId: null,
  subclass: null,
  subclassId: null,
  skills: [],
  level: 1,
  expertiseSkills: [],
  hpMode: 'average',
  hpRolled: null,
  hpManual: null,
  abilityMethod: 'standard',
  abilities: { str: null, dex: null, con: null, int: null, wis: null, cha: null },
  abilityAssigns: {},
  pbScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  rolledSets: null,
  selectedCantrips: [],
  selectedSpells: [],
  preparedSpells: [],
  name: '',
  backgroundId: null,
  alignment: null,
  personality: '',
  ideals: '',
  bonds: '',
  flaws: '',
  age: '',
  height: '',
  weight: '',
  eyes: '',
  hair: '',
  skin: '',
  deity: '',
  backstory: '',
  allies: '',
  portraitUrl: '',
  choicePicks: {},
  featurePicks: {},
  abilityScorePicks: {},
  hadPrivateContent: false,
  selectedLanguages: [],
  customBackgroundName: '',
  customBackgroundSkills: [],
  equipmentSelection: emptySelection(),
  pactWeaponItemName: null,
  selectedPactBoonCantripIds: [],
  asiChoice: {},
  asiBonuses: {},
  asiFeats: {},
  bonusFeatureId: null,
  featChoices: {},
  arcaneMysteriumSpellIds: {},
  bookOfAncientSecretsSpellIds: [],
  bookOfAncientSecretsRequired: false,
}

// ─── Étapes ───────────────────────────────────────────────────────────────────

export interface BuilderStep {
  id: string
  label: string
  icon: string
}

const ALL_STEPS: BuilderStep[] = [
  { id: 'race', label: 'Race', icon: 'i-game-icons:dragon-head' },
  { id: 'class', label: 'Classe', icon: 'i-game-icons:sword' },
  { id: 'background', label: 'Historique', icon: 'i-heroicons:book-open' },
  { id: 'abilities', label: 'Carac.', icon: 'i-game-icons:muscle-up' },
  { id: 'asi', label: 'Bonus carac.', icon: 'i-heroicons:arrow-trending-up' },
  { id: 'feats', label: 'Don bonus', icon: 'i-heroicons:sparkles' },
  { id: 'spells', label: 'Sorts', icon: 'i-game-icons:spell-book' },
  { id: 'description', label: 'Description', icon: 'i-heroicons:document-text' },
  { id: 'equipment', label: 'Équipement', icon: 'i-game-icons:backpack' },
]

const LS_KEY = BUILDER_DRAFT_KEY

// Copie profonde : les étapes modifient tableaux et objets en place (push, splice…), ce qui
// polluerait INIT_STATE via une copie superficielle.
const freshState = (): BuilderState => structuredClone(INIT_STATE)

// ─── Composable ───────────────────────────────────────────────────────────────

export function useCharacterBuilder() {
  // Lu à l'init de `useState` : n'a lieu côté client que parce que /characters/new n'est pas
  // rendue en SSR (routeRules) — sinon l'état vide du payload l'emporte à l'hydratation.
  const state = useState<BuilderState>('character-builder', () => {
    if (import.meta.client) {
      try {
        const saved = localStorage.getItem(LS_KEY)
        // Merge avec INIT_STATE pour que les nouveaux champs (ex : featChoices)
        // ne soient pas undefined sur un état sauvegardé par une version antérieure.
        if (saved) return { ...freshState(), ...(JSON.parse(saved) as BuilderState) }
      } catch {
        // État sauvegardé illisible ou stockage indisponible : on repart d'un état neuf.
      }
    }
    return freshState()
  })

  if (import.meta.client) {
    watch(state, (val) => {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(val))
      } catch {
        // Stockage plein ou indisponible (navigation privée) : l'état reste en mémoire.
      }
    }, { deep: true })
  }

  // ─── Dons (liste + helpers pour les choix) ────────────────────────────────────

  const ruleset = computed(() => state.value.ruleset)
  const { feats, getById: getFeatById, needsAbility: featNeedsAbility, needsSkilled: featNeedsSkilled, languageCount: featLanguageCount } = useFeats(ruleset)
  const { choicesForClassLevel, choicesFor } = useCatalog()
  const { effectsAt: classFeatureEffectsAt } = useClassFeatureEffects(ruleset)
  const { hasPrivateContent } = useContentAccess()
  const { classCards, raceCards, backgroundCards, details, areDetailsReady } = useContentCards(ruleset)
  const { resolveClassId, resolveSpeciesId, resolveBackgroundId, resolveSubclassId, subclassCatalogFor, classProficienciesFor, hitDieFor, getClass } = useBuilderEntities(ruleset)

  // Un don requiert-il un choix de SORT (ex. Faveur des fées) ? Repéré par l'effet marqueur
  // `other:{kind:'fey_touched_spells'}` (data/feats.ts).
  const featNeedsSpell = (featureId: number | null | undefined): boolean => {
    if (featureId == null) return false
    const feat = getFeatById(featureId)
    return (feat?.effects ?? []).some(e => e.type === 'other' && e.value.kind === 'fey_touched_spells')
  }

  const featChoiceComplete = (featureId: number | null | undefined): boolean => {
    if (featureId == null) return true
    if (featNeedsAbility(featureId) && !state.value.featChoices[featureId]?.ability) return false
    if (featNeedsSpell(featureId) && !state.value.featChoices[featureId]?.spellId) return false
    if (featNeedsSkilled(featureId)) {
      const c = state.value.featChoices[featureId]
      if (((c?.skills?.length ?? 0) + (c?.tools?.length ?? 0)) !== SKILLED_FEAT_COUNT) return false
    }
    if ((state.value.featChoices[featureId]?.languages?.length ?? 0) !== featLanguageCount(featureId)) return false
    return choicesComplete(featChoicesOf(featureId))
  }

  // ─── Données dérivées ────────────────────────────────────────────────────────

  const raceData = computed(() => raceCards.value.find(r => r.id === state.value.raceId) ?? null)
  // Espèces « base + lignée » (D17) : sous-races PILOTÉES PAR LE CATALOGUE via le champ opt-in
  // `lineageBaseSpeciesName` ; repli transparent sur le blob `RaceData.subraces` sinon.
  const lineageBaseName = computed(() => raceData.value?.lineageBaseSpeciesName ?? null)
  // Espèce du catalogue de la race, avec ou sans lignée : ses effets alimentent le récapitulatif.
  const catalogSpecies = computed(() => raceData.value?.dbId ?? lineageBaseName.value ?? raceData.value?.dbName ?? null)
  const { baseSpeciesId: catalogSpeciesId, lineageSubraces, effectsFor, effectsLoaded: speciesEffectsLoaded } = useSpeciesLineages(catalogSpecies, ruleset)
  const hasCatalogLineages = computed(() => lineageBaseName.value !== null || raceData.value?.dbId !== undefined)
  const subraces = computed<SubraceData[]>(() => {
    if (hasCatalogLineages.value && lineageSubraces.value.length) return lineageSubraces.value
    return raceData.value?.subraces ?? []
  })
  const subraceData = computed(() => {
    if (!state.value.subraceId) return null
    return subraces.value.find(s => s.id === state.value.subraceId) ?? null
  })
  const selectedLineageId = computed(() => subraceData.value?.lineageId ?? null)
  // Lignée unique (ex. Tieffelin → Asmodée) : auto-sélection pour ne pas imposer un faux choix.
  watch(subraces, (subs) => {
    if (hasCatalogLineages.value && subs.length === 1 && !subs.some(s => s.id === state.value.subraceId)) {
      state.value.subraceId = subs[0]!.id
    }
  }, { immediate: true })
  const classData = computed(() => classCards.value.find(c => c.id === state.value.classId) ?? null)
  const backgroundData = computed(() => backgroundCards.value.find(b => b.id === state.value.backgroundId) ?? null)
  const equipmentSources = computed<EquipmentSources>(() => ({
    ...(classData.value ? { [`class:${classData.value.id}`]: classData.value.equipment } : {}),
    ...(backgroundData.value ? { [`background:${backgroundData.value.id}`]: backgroundData.value.equipment } : {}),
  }))
  const equipmentPacks = computed<EquipmentPacks>(() => ({
    ...(classData.value ? { [`class:${classData.value.id}`]: classData.value.packId } : {}),
    ...(backgroundData.value ? { [`background:${backgroundData.value.id}`]: backgroundData.value.packId } : {}),
  }))
  const startingEquipment = computed(() => expandEquipment(equipmentSources.value, state.value.equipmentSelection, equipmentPacks.value))

  // Points de choix lus dans le catalogue et résolus localement.
  const classDbId = computed(() => classData.value?.dbId ?? resolveClassId(classData.value?.dbName))
  const classHitDie = computed(() => hitDieFor(classDbId.value))
  const catalogChoices = computed(() =>
    choicesForClassLevel(classDbId.value, state.value.level),
  )
  const classSkillPoint = computed(() => classDbId.value != null ? classSkillChoice(catalogChoices.value, classDbId.value) : undefined)
  const classSkillCount = computed(() => classSkillPoint.value?.count ?? 0)
  const classSkillOptions = computed<string[]>(() => (classSkillPoint.value?.options ?? []).map(o => String(o.value)))

  // ─── Sous-classe (lue dans le CATALOGUE) ───────────────────────────────────
  const subclassCatalog = computed(() => subclassCatalogFor(classDbId.value))
  const subclassDbId = computed(() => {
    const { subclassId, subclass } = state.value
    if (subclassId === null) return resolveSubclassId(classDbId.value, subclass)
    return subclassCatalog.value?.subclasses.some(({ id }) => id === subclassId) ? subclassId : null
  })
  const classFeatureEffects = computed<Effect[]>(() => classFeatureEffectsAt(classDbId.value, subclassDbId.value, state.value.level))
  const subclassLevel = computed(() => subclassCatalog.value?.subclassLevel ?? null)
  const subclassOptions = computed(() => subclassCatalog.value?.subclasses ?? [])
  const needsSubclass = computed(() => catalogChoices.value.some(c => c.kind === 'subclass'))

  // ─── Expertise (lue dans le CATALOGUE, miroir de la sous-classe) ───────────
  // Éligibilité = toute compétence maîtrisée (classe, espèce, historique, variante) ; l'appartenance
  // reste front-autoritaire.
  const expertiseExpected = computed(() => catalogChoices.value.find(c => c.kind === 'expertise')?.count ?? 0)
  const needsExpertise = computed(() => expertiseExpected.value > 0)
  const isVariantHuman = computed(() => state.value.raceId === 'human' && state.value.isVariantHuman)
  // Humain variant : la création ne lie aucune espèce.
  const speciesEffects = computed<Effect[]>(() => isVariantHuman.value ? [] : effectsFor(selectedLineageId.value))
  const speciesSkillsLoaded = computed(() => isVariantHuman.value || speciesEffectsLoaded.value)
  // Octrois FIXES seulement ; les compétences au choix (Polyvalence) sont des picks (`chosenValues`).
  const speciesSkills = computed<string[]>(() =>
    speciesEffects.value.flatMap(e => e.type === 'skill_proficiency' ? [e.value.skill] : []),
  )
  const isCustomBackground = computed(() => backgroundData.value?.id === 'custom')
  const backgroundSkills = computed<string[]>(() =>
    isCustomBackground.value ? state.value.customBackgroundSkills : (backgroundData.value?.skillProficiencies ?? []),
  )

  // ─── Points de choix génériques (maîtrises au choix, sort mineur) ─────────
  // Espèce en base : l'Humain variant n'en lie aucune ; une sous-race du catalogue passe par l'espèce de base.
  const speciesDbId = computed<number | null>(() => {
    if (isVariantHuman.value) return null
    if (raceData.value?.dbId !== undefined) return raceData.value.dbId
    if (selectedLineageId.value != null) return catalogSpeciesId.value ?? null
    return resolveSpeciesId(subraceData.value?.dbName ?? raceData.value?.dbName ?? null)
  })
  const backgroundDbId = computed<number | null>(() =>
    isCustomBackground.value ? null : backgroundData.value?.dbId ?? resolveBackgroundId(backgroundData.value?.dbName ?? null),
  )
  // Maîtrises FIXES par source : une maîtrise reçue de deux d'entre elles ouvre un remplacement. Les compétences
  // d'un historique personnalisé sont des choix, pas des maîtrises fixes.
  const classFixedTools = computed<string[]>(() => classProficienciesFor(classDbId.value).start
    .flatMap(e => e.type === 'tool_proficiency' ? [e.value] : []))
  const backgroundFixedTools = computed<string[]>(() =>
    (backgroundData.value?.toolProficiencies ?? []).filter(t => ALL_TOOLS.includes(t)))
  const backgroundFixedSkills = computed<string[]>(() => isCustomBackground.value ? [] : backgroundSkills.value)
  const duplicateSkills = computed(() => duplicatedValues(speciesSkills.value, backgroundFixedSkills.value))
  const duplicateTools = computed(() => duplicatedValues(classFixedTools.value, backgroundFixedTools.value))

  // resolveChoices ne rend que les paliers ≤ niveau de classe → pas de filtre explicite ici.
  const asiLevelsForCharacter = computed<number[]>(() =>
    catalogChoices.value
      .filter(c => c.kind === 'asi_or_feat')
      .map(c => c.ownerLevelRequired)
      .sort((a, b) => a - b),
  )

  // Ceux que la création persistera : le don bonus + le don des paliers d'ASI dus où « don » est choisi
  // (un don resté dans `asiFeats` d'un palier désélectionné ou au-dessus du niveau n'est pas envoyé).
  const chosenFeatIds = computed<number[]>(() => [
    state.value.bonusFeatureId,
    ...asiLevelsForCharacter.value
      .filter(lvl => state.value.asiChoice[lvl] === 'feat')
      .map(lvl => state.value.asiFeats[lvl]),
  ].filter((id): id is number => id != null))

  const givenFeats = computed(() => backgroundData.value?.feats ?? [])
  // Taken, or given by the background.
  const heldFeatIds = computed<number[]>(() => [...new Set([...chosenFeatIds.value, ...givenFeats.value.map(feat => feat.id)])])
  const takenFeats = computed<TakenFeat[]>(() => [
    ...(state.value.bonusFeatureId === null ? [] : [{ featureId: state.value.bonusFeatureId, level: null }]),
    ...asiLevelsForCharacter.value.flatMap((level) => {
      const featureId = state.value.asiChoice[level] === 'feat' ? state.value.asiFeats[level] : undefined
      return featureId === undefined ? [] : [{ featureId, level }]
    }),
  ])
  /** `level`: the improvement that gives the feat; `null` for the bonus one. */
  const getUnmetRequirement = (featureId: number, level: number | null) =>
    getUnmetFeatRequirement(details.value.featRequirements[featureId], {
      level: level ?? state.value.level,
      speciesId: speciesDbId.value,
      backgroundId: backgroundDbId.value,
      featureIds: [...givenFeats.value.map(feat => feat.id), ...getEarlierFeatIds(takenFeats.value, { featureId, level })],
    })

  const projection = computed<CharacterProjection>(() => ({
    classLevels: classDbId.value != null ? { [classDbId.value]: state.value.level } : {},
    subclassIds: subclassDbId.value != null ? [subclassDbId.value] : [],
    speciesId: speciesDbId.value ?? undefined,
    lineageId: selectedLineageId.value ?? undefined,
    backgroundId: backgroundDbId.value ?? undefined,
    featIds: heldFeatIds.value,
    ignorePrerequisites: true,
    duplicates: proficiencyDuplicates({
      speciesSkills: speciesSkills.value,
      backgroundSkills: backgroundFixedSkills.value,
      classTools: [classFixedTools.value],
      backgroundTools: backgroundFixedTools.value,
    }),
  }))
  const featurePickChoices = computed<ResolvedChoice[]>(() =>
    choicesFor(projection.value).filter(isFeaturePickChoice).sort(byFeaturePickOrder))
  // An option picked above may open the spells of a feat.
  const resolvedChoices = computed<ResolvedChoice[]>(() => choicesFor({
    ...projection.value,
    featureIds: [...heldFeatIds.value, ...featurePickChoices.value.flatMap(validFeaturePicks)],
  }))
  // Les compétences de classe gardent leur propre étape (`state.skills`).
  const genericChoices = computed<ResolvedChoice[]>(() => resolvedChoices.value.filter(isPickChoice))
  const speciesChoices = computed(() => genericChoices.value.filter(c => c.ownerSpeciesId != null || c.ownerLineageId != null))
  const backgroundChoices = computed(() => genericChoices.value.filter(c => c.ownerBackgroundId != null))
  const classChoices = computed(() => genericChoices.value.filter(c => c.ownerClassId != null))
  const classFeaturePickChoices = computed(() => featurePickChoices.value.filter(c => c.ownerClassId != null))
  const backgroundOptionChoices = computed(() => featurePickChoices.value.filter(c => c.ownerBackgroundId != null))
  const featChoicesOf = (featureId: number): ResolvedChoice[] =>
    [...featurePickChoices.value, ...genericChoices.value].filter(c => c.ownerFeatId === featureId)
  const abilityScoreChoices = computed(() => resolvedChoices.value.flatMap(({ progressionId, kind, optionSource }) =>
    kind === 'ability_scores' && optionSource.type === 'abilities' ? [{ progressionId, source: optionSource }] : []))
  const abilityScorePicksComplete = computed(() => abilityScoreChoices.value.every(({ progressionId, source }) =>
    isValidAbilityDistribution(state.value.abilityScorePicks[progressionId] ?? {}, source).ok))
  const abilityScoreChoicesPayload = computed(() => abilityScoreChoices.value
    .map(({ progressionId }) => ({ progressionId, payload: state.value.abilityScorePicks[progressionId] ?? {} })))
  // Remplacements de maîtrises reçues en double : facultatifs (« il peut choisir »).
  const replacementChoices = computed(() => genericChoices.value.filter(c => c.global))

  const picksOf = (progressionId: number): Array<string | number> => state.value.choicePicks[progressionId] ?? []
  // The options may depend on another choice: a pick that is no longer one of them does not count.
  const validPicks = (c: ResolvedChoice): Array<string | number> => {
    const allowed = new Set(optionValuesOf(c))
    return picksOf(c.progressionId).filter(value => allowed.has(value)).slice(0, c.count)
  }
  const choicesComplete = (choices: ResolvedChoice[]) => choices.every(c =>
    (isFeaturePickChoice(c) ? validFeaturePicks(c) : validPicks(c)).length === c.count)
  const valuesOf = (choices: ResolvedChoice[], kind: ChoiceKind, exceptProgressionId?: number): string[] => choices
    .filter(c => c.kind === kind && c.progressionId !== exceptProgressionId)
    .flatMap(c => picksOf(c.progressionId) as string[])
  /** Valeurs choisies d'un type de maîtrise, sauf celles du point de choix `exceptProgressionId`. */
  const chosenValues = (kind: ChoiceKind, exceptProgressionId?: number) => valuesOf(genericChoices.value, kind, exceptProgressionId)
  // Un nombre dû peut baisser après coup (doublon disparu en changeant d'historique) : l'excédent ne part pas.
  const choicePicksPayload = computed(() => genericChoices.value.flatMap(c => validPicks(c).map(v =>
    (SPELL_CHOICE_KINDS as readonly ChoiceKind[]).includes(c.kind) ? { progressionId: c.progressionId, spellId: v as number } : { progressionId: c.progressionId, value: v as string })))

  const featurePicksOf = (progressionId: number): number[] => state.value.featurePicks[progressionId] ?? []
  // Un pick d'une option que le niveau ou la classe ne propose plus (niveau baissé) ne part pas, pas plus que l'excédent.
  const validFeaturePicks = (c: ResolvedChoice): number[] => {
    const allowed = new Set(optionFeatureIds(c))
    return featurePicksOf(c.progressionId).filter(id => allowed.has(id)).slice(0, c.count)
  }
  const featurePicksPayload = computed(() => featurePickChoices.value.flatMap(c =>
    validFeaturePicks(c).map(featureId => ({ progressionId: c.progressionId, featureId }))))
  // Les options prises sur les autres points de choix : le 2ᵉ style de combat diffère du premier.
  const featurePicksElsewhere = (progressionId: number): number[] => featurePickChoices.value
    .filter(c => c.progressionId !== progressionId)
    .flatMap(validFeaturePicks)

  // Le pacte, lu dans le nom de l'option choisie ; les manifestations choisies sont ses picks.
  const pactChoice = computed(() => featurePickChoices.value.find(c => c.kind === 'pact_boon'))
  const { nameOf: pactOptionName } = useFeatureOptions(() => pactChoice.value ? optionFeatureIds(pactChoice.value) : [])
  const pactBoon = computed<PactBoon | null>(() =>
    pactBoonOfName(pactChoice.value ? pactOptionName(validFeaturePicks(pactChoice.value)[0]) : null))
  const invocationPickIds = computed<number[]>(() => featurePickChoices.value
    .filter(c => c.kind === 'invocations')
    .flatMap(validFeaturePicks))

  const variantHumanSkills = computed<string[]>(() =>
    isVariantHuman.value && state.value.variantHumanSkill ? [state.value.variantHumanSkill] : [],
  )
  // Maîtrises hors classe, avec leur source (la compétence de l'Humain variant et celles de Polyvalence sont
  // des traits d'espèce).
  const grantedSkillSources = computed(() => {
    const sources = new Map<string, 'espèce' | 'historique'>()
    for (const skill of [...speciesSkills.value, ...variantHumanSkills.value, ...valuesOf(speciesChoices.value, 'skill')]) sources.set(skill, 'espèce')
    for (const skill of backgroundSkills.value) if (!sources.has(skill)) sources.set(skill, 'historique')
    return sources
  })
  const proficientSkills = computed<string[]>(() =>
    [...new Set([...state.value.skills, ...grantedSkillSources.value.keys(), ...valuesOf(replacementChoices.value, 'skill')])],
  )
  // Compétences de classe CHOISIES en doublon avec une source FIXE : le doublon est gaspillé (F3). On
  // l'INDIQUE (StepClass/StepDescription) pour que le joueur change son choix de classe — non bloquant.
  // L'historique étant choisi APRÈS la classe, son doublon n'apparaît qu'une fois l'historique choisi.
  const classSkillConflicts = computed<string[]>(() =>
    state.value.skills.filter(s => grantedSkillSources.value.has(s)),
  )
  const classSkillConflictLabels = computed(() => classSkillConflicts.value
    .map(k => `${SKILLS.find(s => s.key === k)?.label ?? k} (${grantedSkillSources.value.get(k)})`)
    .join(', '))
  // Compétences d'espèce CHOISIES (Polyvalence) que l'historique, choisi après, accorde aussi : même
  // traitement que ci-dessus, le joueur revient changer son choix d'espèce.
  const speciesSkillConflicts = computed<string[]>(() =>
    valuesOf(speciesChoices.value, 'skill').filter(s => backgroundSkills.value.includes(s)),
  )
  const speciesSkillConflictLabels = computed(() => speciesSkillConflicts.value
    .map(k => SKILLS.find(s => s.key === k)?.label ?? k)
    .join(', '))
  // Outils accordés d'office (classe, historique) : exclus des pickers pour ne pas gaspiller un choix. On ne
  // retient que les entrées CONCRÈTES de l'historique : ses « … au choix » sont des points de choix.
  const grantedTools = computed<string[]>(() => [...new Set([...classFixedTools.value, ...backgroundFixedTools.value])])
  const ownedTools = computed<string[]>(() => [...new Set([...grantedTools.value, ...chosenValues('tool')])])
  const speciesLanguages = computed<string[]>(() =>
    speciesEffects.value.flatMap(e => e.type === 'language_proficiency' ? [e.value] : []),
  )
  const featLanguages = (exceptFeatureId?: number): string[] => chosenFeatIds.value
    .filter(id => id !== exceptFeatureId)
    .flatMap(id => state.value.featChoices[id]?.languages ?? [])
  // Langues connues, hors celles du point de choix ou du don exclus. Un choix d'outil `orLanguages`
  // (Marchand de guilde) peut porter une langue.
  const knownLanguages = (except: { progressionId?: number, featureId?: number } = {}): string[] => [
    ...speciesLanguages.value,
    ...(backgroundData.value?.fixedLanguages ?? []),
    ...state.value.selectedLanguages,
    ...featLanguages(except.featureId),
    ...chosenValues('language', except.progressionId),
    ...chosenValues('tool', except.progressionId).filter(v => LANGUAGE_KEYS.includes(v)),
  ]
  // Acquis par une AUTRE source que ce point de choix : masqué de ses options pour ne pas gaspiller le choix.
  function ownedFor(choice: ResolvedChoice): Array<string | number> {
    const except = { progressionId: choice.progressionId }
    switch (choice.kind) {
      case 'skill': return [...speciesSkills.value, ...variantHumanSkills.value, ...backgroundSkills.value, ...state.value.skills, ...chosenValues('skill', choice.progressionId)]
      case 'tool': return [...grantedTools.value, ...chosenValues('tool', choice.progressionId), ...knownLanguages(except)]
      case 'language': return knownLanguages(except)
      case 'cantrip': return [...state.value.selectedCantrips]
      default: return []
    }
  }
  const ownedLanguagesForFeat = (featureId: number): string[] => knownLanguages({ featureId })
  const optionValuesOf = (choice: ResolvedChoice): Array<string | number> =>
    choice.options.map(optionPickValue).filter((v): v is string | number => v != null)
  // Un pick d'expertise sur une compétence qu'on ne maîtrise plus (désélection) ou d'une classe
  // sans expertise (changement de classe) ne doit pas survivre. Purge différée tant que les compétences
  // d'espèce arrivent (état restauré, changement de race) : un pick sur l'une d'elles serait perdu.
  watch([proficientSkills, speciesSkillsLoaded], ([prof, loaded]) => {
    if (!loaded) return
    state.value.expertiseSkills = state.value.expertiseSkills.filter(s => prof.includes(s))
  })
  watch(expertiseExpected, (count) => {
    if (state.value.expertiseSkills.length > count) state.value.expertiseSkills = state.value.expertiseSkills.slice(0, count)
  })

  const alignmentData = computed(() => ALIGNMENTS.find(a => a.id === state.value.alignment) ?? null)

  const raceBonuses = computed<Partial<Record<AbilityKey, number>>>(() => {
    const bonuses: Partial<Record<AbilityKey, number>> = {}
    const addBonus = (k: AbilityKey, v: number) => {
      bonuses[k] = (bonuses[k] ?? 0) + v
    }

    const race = raceData.value
    if (!race) return bonuses

    const hasSub = !!subraceData.value
    if (!hasSub || race.id === 'half-elf') {
      for (const [k, v] of Object.entries(race.abilityBonuses) as [AbilityKey, number][]) {
        addBonus(k, v)
      }
    }

    if (subraceData.value) {
      for (const [k, v] of Object.entries(subraceData.value.abilityBonuses) as [AbilityKey, number][]) {
        addBonus(k, v)
      }
    }

    if (race.id === 'human' && state.value.isVariantHuman) {
      // Variante humaine : on retire les +1 universels avant d'appliquer les +1+1 au choix.
      for (const k of ABILITIES) bonuses[k] = 0
    }

    for (const [k, v] of Object.entries(chosenRaceAbilityBonuses(state.value)) as [AbilityKey, number][]) {
      addBonus(k, v)
    }
    for (const { progressionId, source } of abilityScoreChoices.value) {
      for (const ability of source.from) addBonus(ability, state.value.abilityScorePicks[progressionId]?.[ability] ?? 0)
    }

    return bonuses
  })

  // Scores finaux, plafonnés comme la fiche les plafonne : 20, relevé par les capacités (Champion primitif).
  const finalAbilities = computed<Partial<Record<AbilityKey, number>>>(() => {
    const result: Partial<Record<AbilityKey, number>> = {}
    const classBonus = sumAbilityIncreases(classFeatureEffects.value)
    const maxIncrease = sumAbilityMaxIncreases([
      ...speciesEffects.value,
      ...classFeatureEffects.value,
      ...heldFeatIds.value.flatMap(id => getFeatById(id)?.effects ?? []),
    ])
    for (const ab of ABILITIES) {
      const base = state.value.abilities[ab]
      if (base != null) {
        const naturalBonus = (raceBonuses.value[ab] ?? 0) + (asiBonusByAbility.value[ab] ?? 0) + (featBonusByAbility.value[ab] ?? 0) + (classBonus[ab] ?? 0)
        result[ab] = resolveAbilityScore({ base, naturalBonus, maxIncrease: maxIncrease[ab] ?? 0, itemIncreases: [], itemSets: [] }).total
      }
    }
    return result
  })

  const hasAbilities = computed(() => ABILITIES.some(ab => finalAbilities.value[ab] != null))

  const level = computed(() => state.value.level)
  const profBonus = computed(() => profBonusAtLevel(level.value))

  const speed = computed(() => {
    if (subraceData.value?.speed) return subraceData.value.speed
    return raceData.value?.speed ?? 9
  })

  const conMod = computed(() => {
    const con = finalAbilities.value.con
    return con != null ? abilityMod(con) : 0
  })

  // Part « dés » des PV, la seule que le serveur stocke ; un dé non lancé compte pour sa valeur moyenne.
  const hpBase = computed(() => {
    const hitDie = classHitDie.value
    if (hitDie == null) return null
    const s = state.value

    if (s.hpMode === 'manual' && s.hpManual != null) {
      const { min, max } = baseHitPointsBounds(hitDie, level.value)
      return Math.min(max, Math.max(min, s.hpManual - conMod.value * level.value))
    }

    if (s.hpMode === 'roll' && s.hpRolled != null) {
      const rolled = Array.from({ length: level.value - 1 }, (_, i) => s.hpRolled?.[i] ?? averageHitDieValue(hitDie))
      return baseHitPoints(hitDie, rolled, conMod.value)
    }

    return averageBaseHitPoints(hitDie, level.value, conMod.value)
  })

  const hpMax = computed(() => hpBase.value == null ? null : hpBase.value + conMod.value * level.value)

  const baseAC = computed(() => {
    const dex = finalAbilities.value.dex
    return 10 + (dex != null ? abilityMod(dex) : 0)
  })

  const activeSubclass = computed(() => {
    const cls = getClass(classDbId.value)
    return cls ? getActiveSubclass(cls, cls.subclasses.find(s => s.id === subclassDbId.value), level.value) : null
  })
  const classSpellcasting = computed(() => {
    const cls = getClass(classDbId.value)
    return cls ? resolveClassSpellcasting(cls, activeSubclass.value) : null
  })
  const spellRules = computed(() => classSpellcasting.value?.rules ?? null)
  const areSpellRulesMissing = computed(() => classSpellcasting.value?.status === 'missing')
  const spellListClassName = computed(() => classSpellcasting.value?.listClassName ?? classData.value?.dbName ?? '')
  const classSpellQuery = computed(() => getClassSpellQuery(hasPrivateContent.value, {
    classId: classDbId.value,
    listClassName: spellListClassName.value,
    subclassId: activeSubclass.value?.id,
    backgroundId: backgroundDbId.value,
  }))
  const spellcastingInfo = computed(() => classSpellcasting.value ? spellcastingInfoOf(classSpellcasting.value) : null)
  const schoolRestriction = computed(() => {
    const restriction = classSpellcasting.value?.schoolRestriction
    return restriction ? { schools: restriction.schools, freePicks: spellsGained(restriction.anySchoolSpells, 0, level.value) } : null
  })
  const spellSlots = computed(() => {
    if (!spellcastingInfo.value || spellcastingInfo.value.type === 'points') return null
    return spellSlotsAtLevel(spellcastingInfo.value.type, level.value)
  })
  const maxSpellLevel = computed(() => {
    if (!spellcastingInfo.value || !classSpellcasting.value) return 0
    return getMaxSpellLevel(classSpellcasting.value, level.value)
  })
  // Langues au choix de l'Humain variant : l'espèce n'étant pas liée, son point de choix ne s'applique pas.
  const variantHumanLanguageCount = computed(() => {
    if (!isVariantHuman.value) return 0
    return (raceData.value?.languages ?? [])
      .reduce((n, l) => n + Number(/\+(\d+)\s+au choix/i.exec(l)?.[1] ?? 0), 0)
  })

  const cantripsNeeded = computed(() => cantripsKnownAt(spellRules.value, level.value))

  const preparedLimit = computed(() => {
    const ability = spellcastingInfo.value?.ability
    const mod = ability ? abilityMod(finalAbilities.value[ability] ?? 10) : 0
    return preparedSpellsLimit(spellRules.value, level.value, mod)
  })
  const anyListSpells = computed(() => classSpellcasting.value
    ? anyListSpellsGained(classSpellcasting.value, 0, level.value)
    : { anyList: 0, extra: 0 })
  const freeListPicks = computed(() => anyListSpells.value.anyList + anyListSpells.value.extra)
  // Sorts à choisir : sorts connus (grimoire compris) ou sorts préparés.
  const spellsNeeded = computed(() => {
    if (!spellRules.value || spellRules.value.learning === 'prepared') return preparedLimit.value ?? 0
    return spellsKnownAt(spellRules.value, level.value) + anyListSpells.value.extra
  })

  // ─── Arcanums mystiques (Occultiste niv 11/13/15/17) ──────────────────────
  // Tous les paliers débloqués (≤ niveau), pas seulement celui du niveau exact.
  const arcaneMysteriumSpellLevels = computed<number[]>(() =>
    catalogChoices.value
      .filter(ch => ch.kind === 'spell' && ch.optionSource.type === 'spells')
      .map(ch => (ch.optionSource.type === 'spells' ? ch.optionSource.maxLevel ?? null : null))
      .filter((l): l is number => l !== null)
      .sort((a, b) => a - b),
  )
  const needsArcaneMysterium = computed(() => arcaneMysteriumSpellLevels.value.length > 0)

  // ─── Livre des secrets anciens (manifestation) ────────────────────────────
  const picksBookOfAncientSecrets = (allInvocationsByName: Record<string, number>) => {
    const id = allInvocationsByName[BOOK_OF_ANCIENT_SECRETS_NAME]
    if (!id) return false
    return invocationPickIds.value.includes(id)
  }

  // ─── ASI (paliers de bonus de caractéristique) ────────────────────────────────

  const needsAsi = computed(() => asiLevelsForCharacter.value.length > 0)

  const asiBonusByAbility = computed<Partial<Record<AbilityKey, number>>>(() => {
    const sum: Partial<Record<AbilityKey, number>> = {}
    for (const lvl of asiLevelsForCharacter.value) {
      const bonuses = state.value.asiBonuses[lvl] ?? {}
      for (const [ab, amount] of Object.entries(bonuses) as [AbilityKey, number][]) {
        sum[ab] = (sum[ab] ?? 0) + amount
      }
    }
    return sum
  })

  // Bonus de carac. apportés par les dons choisis : sans ça, un demi-don n'était reflété ni dans
  // l'aperçu ni dans les paliers d'ASI suivants (bug B4).
  const featBonusByAbility = computed<Partial<Record<AbilityKey, number>>>(() => {
    const sum: Partial<Record<AbilityKey, number>> = {}
    for (const id of heldFeatIds.value) {
      for (const e of getFeatById(id)?.effects ?? []) {
        if (e.type === 'ability_increase') {
          const ab = e.value.ability as AbilityKey
          sum[ab] = (sum[ab] ?? 0) + e.value.amount
        } else if (e.type === 'ability_increase_choice') {
          const ab = state.value.featChoices[id]?.ability
          if (ab) sum[ab] = (sum[ab] ?? 0) + (e.value.amount ?? 0)
        }
      }
    }
    return sum
  })

  // ─── Étapes actives ───────────────────────────────────────────────────────────

  const activeSteps = computed<BuilderStep[]>(() => {
    return ALL_STEPS.filter((s) => {
      if (s.id === 'spells') return !!spellcastingInfo.value || areSpellRulesMissing.value
      if (s.id === 'asi') return needsAsi.value
      return true
    })
  })

  // ─── Validation des étapes ────────────────────────────────────────────────────

  const isStepComplete = computed(() => (stepId: string): boolean => {
    const s = state.value
    switch (stepId) {
      case 'race': {
        if (!s.raceId) return false
        if (subraces.value.length && !s.subraceId) return false
        if (s.raceId === 'half-elf' && s.halfElfBonuses.length < 2) return false
        if (s.raceId === 'human' && s.isVariantHuman) {
          if (s.variantHumanBonuses.length < 2 || !s.variantHumanSkill) return false
          if (s.selectedLanguages.length !== variantHumanLanguageCount.value) return false
        }
        // Fadette : les bonus flexibles doivent totaliser exactement 3 (+2/+1 ou +1/+1/+1).
        if (s.raceId === 'fairy' && Object.values(s.fairyAsiBonuses).reduce((a, b) => a + (b ?? 0), 0) !== 3) return false
        return abilityScorePicksComplete.value && choicesComplete(speciesChoices.value)
      }
      case 'class': {
        if (!s.classId || !classData.value) return false
        if (!classSkillPoint.value || s.skills.length < classSkillCount.value) return false
        if (needsSubclass.value && (s.subclassId === null ? !s.subclass : subclassDbId.value === null)) return false
        if (!choicesComplete(classFeaturePickChoices.value)) return false
        if (needsExpertise.value && s.expertiseSkills.length < expertiseExpected.value) return false
        return choicesComplete(classChoices.value)
      }
      case 'abilities': {
        return ABILITIES.every(ab => s.abilities[ab] != null)
      }
      case 'asi': {
        for (const lvl of asiLevelsForCharacter.value) {
          const choice = s.asiChoice[lvl]
          if (!choice) return false
          if (choice === 'asi') {
            const bonuses = s.asiBonuses[lvl] ?? {}
            const total = Object.values(bonuses).reduce((sum, v) => sum + (v ?? 0), 0)
            if (total !== 2) return false
            // Garde-fou : pas plus de +2 sur une seule carac à chaque ASI.
            if (Object.values(bonuses).some(v => (v ?? 0) > 2)) return false
          } else if (choice === 'feat') {
            if (s.asiFeats[lvl] == null) return false
            if (!featChoiceComplete(s.asiFeats[lvl]) || getUnmetRequirement(s.asiFeats[lvl]!, lvl)) return false
          }
        }
        return true
      }
      case 'feats': {
        // Le don bonus est optionnel, mais ses choix deviennent obligatoires s'il est choisi.
        if (s.bonusFeatureId != null && (!featChoiceComplete(s.bonusFeatureId) || getUnmetRequirement(s.bonusFeatureId, null))) return false
        return true
      }
      case 'spells': {
        if (areSpellRulesMissing.value) return false
        if (!spellcastingInfo.value) return true
        const cantripsDone = cantripsNeeded.value === 0 || s.selectedCantrips.length >= cantripsNeeded.value
        // Arcanums mystiques : un sort obligatoire par palier débloqué (≤ niveau)
        if (arcaneMysteriumSpellLevels.value.some(lvl => s.arcaneMysteriumSpellIds[lvl] == null)) return false
        // Livre des secrets anciens : 2 sorts rituels obligatoires si l'invocation est choisie.
        // (Flag positionné par le composant via watchEffect — cf. StepSpells.)
        if (s.bookOfAncientSecretsRequired && s.bookOfAncientSecretsSpellIds.length < 2) return false
        if (!spellRules.value || spellRules.value.learning === 'prepared') return cantripsDone
        const spellsDone = spellsNeeded.value === 0 || s.selectedSpells.length >= spellsNeeded.value
        if (pactBoon.value === 'tome' && s.selectedPactBoonCantripIds.length < 3) return false
        return cantripsDone && spellsDone
      }
      case 'background': {
        if (!backgroundData.value) return false
        if (s.backgroundId === 'custom') {
          if (!s.customBackgroundName.trim()) return false
          if (s.customBackgroundSkills.length < 2) return false
        }
        return choicesComplete([...backgroundChoices.value, ...backgroundOptionChoices.value])
          && givenFeats.value.every(feat => choicesComplete(featChoicesOf(feat.id)))
      }
      case 'description': {
        return s.name.trim() !== '' && s.alignment !== null
      }
      case 'equipment': {
        return classData.value != null && startingEquipment.value.missingPicks.length === 0
      }
      default:
        return false
    }
  })

  // ─── Navigation ───────────────────────────────────────────────────────────────

  const currentStepId = useState<string>('character-builder-step', () => 'race')

  const currentIdx = computed(() =>
    activeSteps.value.findIndex(s => s.id === currentStepId.value),
  )
  const currentStep = computed(() => activeSteps.value[currentIdx.value] ?? null)
  const canGoNext = computed(() => isStepComplete.value(currentStepId.value))
  const canGoPrev = computed(() => currentIdx.value > 0)
  const isLastStep = computed(() => currentIdx.value === activeSteps.value.length - 1)

  function goTo(stepId: string) {
    if (activeSteps.value.some(s => s.id === stepId)) {
      currentStepId.value = stepId
    }
  }

  function goNext() {
    if (!canGoNext.value) return
    if (isLastStep.value) return
    currentStepId.value = activeSteps.value[currentIdx.value + 1]!.id
  }

  function goPrev() {
    if (!canGoPrev.value) return
    currentStepId.value = activeSteps.value[currentIdx.value - 1]!.id
  }

  // ─── Résumé sidebar ───────────────────────────────────────────────────────────

  const stepSummaries = computed<Record<string, string | null>>(() => {
    const s = state.value
    const raceName = subraceData.value ? subraceData.value.name : raceData.value?.name
    const className = classData.value?.name

    const abilitiesDone = ABILITIES.filter(ab => s.abilities[ab] != null).length
    const cantripCount = s.selectedCantrips.length
    const spellCount = s.selectedSpells.length

    // ASI summary : nb de paliers complétés / total
    const asiCompleted = asiLevelsForCharacter.value.filter((lvl) => {
      const bonuses = s.asiBonuses[lvl] ?? {}
      return Object.values(bonuses).reduce((sum, v) => sum + (v ?? 0), 0) === 2
    }).length
    const asiTotal = asiLevelsForCharacter.value.length

    return {
      race: raceName ?? null,
      class: className ? `${className} niv.${s.level}` : null,
      background: (isCustomBackground.value && s.customBackgroundName.trim()) || (backgroundData.value?.name ?? null),
      abilities: abilitiesDone === 6 ? 'Assignées ✓' : `${abilitiesDone}/6 assignées`,
      asi: asiTotal === 0 ? null : `${asiCompleted}/${asiTotal} palier(s)`,
      feats: s.bonusFeatureId != null ? 'don bonus' : null,
      spells: cantripCount + spellCount > 0 ? `${cantripCount + spellCount} sorts` : null,
      description: s.name.trim() || null,
      equipment: startingEquipment.value.lines.length > 0 ? `${startingEquipment.value.lines.length} objets` : null,
    }
  })

  // ─── Changements d'origine ────────────────────────────────────────────────────

  // Another class, subclass or background may have another spell list: a hidden spell would stay chosen, and the server
  // would refuse it.
  function resetSpells() {
    state.value.selectedCantrips = []
    state.value.selectedSpells = []
    state.value.preparedSpells = []
  }

  function selectBackground(id: string) {
    const s = state.value
    if (s.backgroundId === id) return
    // Only private backgrounds add spells to the lists.
    if (getPrivateCardDbId(s.backgroundId) !== null || getPrivateCardDbId(id) !== null) resetSpells()
    s.backgroundId = id
    if (id !== 'custom') {
      s.customBackgroundName = ''
      s.customBackgroundSkills = []
    }
  }

  // A warning only: the game master has the last word.
  const unmetCreatureType = computed(() => {
    const prerequisite = backgroundData.value?.prerequisite
    const species = speciesDbId.value
    if (!prerequisite || species === null) return null
    const isMet = meetsBackgroundPrerequisite(prerequisite, details.value.creatureTypes[species])
    return isMet === true ? null : { ...prerequisite, isUnknown: isMet === null }
  })

  // A feat whose species, background, level or previous feat is gone would be refused at the end. Nothing is removed
  // before the cards that decide of it are known.
  const invalidFeats = computed(() => {
    const isKnown = areDetailsReady.value
      && (state.value.raceId === null || raceData.value !== null)
      && (state.value.backgroundId === null || backgroundData.value !== null)
    return isKnown ? takenFeats.value.filter(({ featureId, level }) => getUnmetRequirement(featureId, level)) : []
  })
  watch(invalidFeats, (invalid) => {
    for (const { level } of invalid) {
      if (level === null) {
        state.value.bonusFeatureId = null
      } else {
        const { [level]: _removed, ...feats } = state.value.asiFeats
        state.value.asiFeats = feats
      }
    }
  })

  // ─── Reset ────────────────────────────────────────────────────────────────────

  function resetBuilder() {
    state.value = freshState()
    currentStepId.value = 'race'
    if (import.meta.client) {
      try {
        localStorage.removeItem(LS_KEY)
      } catch {
        // Stockage indisponible : rien à effacer.
      }
    }
  }

  // ─── Exports ──────────────────────────────────────────────────────────────────

  return {
    // State
    state,
    // Data dérivée
    raceData,
    subraces,
    subraceData,
    selectedLineageId,
    catalogSpeciesId,
    speciesEffects,
    classFeatureEffects,
    classData,
    classDbId,
    subclassDbId,
    backgroundData,
    equipmentSources,
    startingEquipment,
    alignmentData,
    raceBonuses,
    finalAbilities,
    hasAbilities,
    // Stats
    level,
    profBonus,
    speed,
    conMod,
    hpBase,
    hpMax,
    baseAC,
    classHitDie,
    // Sorts
    spellcastingInfo,
    spellRules,
    areSpellRulesMissing,
    spellListClassName,
    classSpellQuery,
    schoolRestriction,
    spellSlots,
    maxSpellLevel,
    cantripsNeeded,
    spellsNeeded,
    preparedLimit,
    freeListPicks,
    variantHumanLanguageCount,
    ruleset,
    // Navigation
    activeSteps,
    currentStepId,
    currentIdx,
    currentStep,
    canGoNext,
    canGoPrev,
    isLastStep,
    isStepComplete,
    stepSummaries,
    goTo,
    goNext,
    goPrev,
    resetBuilder,
    resetSpells,
    selectBackground,
    unmetCreatureType,
    hasPrivateContent,
    details,
    // Constantes utiles
    ABILITIES,
    ABILITY_SHORT,
    SKILLS,
    raceCards,
    classCards,
    backgroundCards,
    ALIGNMENTS,
    // Utilitaires
    abilityMod,
    formatMod,
    profBonusAtLevel,
    // Compétences de classe (catalogue)
    classSkillCount,
    classSkillOptions,
    // Sous-classe (catalogue)
    needsSubclass,
    subclassLevel,
    subclassOptions,
    // Expertise (catalogue)
    needsExpertise,
    expertiseExpected,
    isVariantHuman,
    isCustomBackground,
    backgroundSkills,
    variantHumanSkills,
    proficientSkills,
    classSkillConflicts,
    classSkillConflictLabels,
    speciesSkillConflicts,
    speciesSkillConflictLabels,
    ownedTools,
    ownedFor,
    optionValuesOf,
    ownedLanguagesForFeat,
    // Points de choix génériques
    speciesDbId,
    backgroundDbId,
    genericChoices,
    speciesChoices,
    backgroundChoices,
    classChoices,
    replacementChoices,
    duplicateSkills,
    duplicateTools,
    picksOf,
    chosenValues,
    choicePicksPayload,
    abilityScoreChoices,
    abilityScoreChoicesPayload,
    featurePickChoices,
    classFeaturePickChoices,
    backgroundOptionChoices,
    featChoicesOf,
    featurePicksPayload,
    featurePicksElsewhere,
    validFeaturePicks,
    // Pacte et manifestations, lus dans les picks
    pactBoon,
    invocationPickIds,
    // ASI
    needsAsi,
    asiLevelsForCharacter,
    asiBonusByAbility,
    featBonusByAbility,
    // Dons
    feats,
    chosenFeatIds,
    heldFeatIds,
    givenFeats,
    getUnmetRequirement,
    getFeatById,
    featNeedsAbility,
    featNeedsSpell,
    featNeedsSkilled,
    featLanguageCount,
    featChoiceComplete,
    // Arcanums / Livre des secrets
    needsArcaneMysterium,
    arcaneMysteriumSpellLevels,
    picksBookOfAncientSecrets,
  }
}
