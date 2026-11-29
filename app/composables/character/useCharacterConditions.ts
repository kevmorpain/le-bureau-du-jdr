import { useStorage } from '@vueuse/core'
import type { Effect, ConditionKey } from '~~/server/db/schema/effects'
import { damageTypeLabels, conditionLabels, immunityLabels, allConditions } from '~~/shared/utils/labels'
import { conditionMechanics, exhaustionImpactLines } from '~~/shared/utils/condition-effects'
import { elapseConditionRounds } from '~~/shared/rules/durations'
import { initialMaxHitPoints, maxHitPoints } from '~~/shared/rules/hitPoints'
import { situationLabel } from '~~/shared/rules/rolls'
import type { DefenseLevel } from '~~/shared/rules/damage'

// ─── Module-level constants ──────────────────────────────────────────────────

export const binaryConditions = allConditions.filter(c => c !== 'exhaustion')

// ─── Types ────────────────────────────────────────────────────────────────────

type DefenseEntry = { key: string, label: string, level: DefenseLevel, temporary?: boolean }
type SaveStatus = { disadvantage: boolean, autoFail: boolean, reasons: string[] }

const ADVANTAGE_ROLL_KINDS = {
  saving_throw: { key: 'jds', label: 'JdS' },
  check: { key: 'jdc', label: 'JdC' },
  attack: { key: 'jda', label: 'JdA' },
  initiative: { key: 'init', label: 'Initiative' },
} as const

const defenseLevelPriority: Record<DefenseLevel, number> = {
  vulnerability: 0,
  resistance: 1,
  immunity: 2,
}

// ─── Composable ──────────────────────────────────────────────────────────────

export const useCharacterConditions = (
  characterSheet?: Ref<CharacterSheet>,
  deps?: {
    allEffects: ComputedRef<Effect[]>
    speed: ComputedRef<number>
    abilityModifiers: ComputedRef<Record<string, number>>
    hpPerLevelBonus?: ComputedRef<number>
    // Appelé quand la concentration change : les sorts suivis qui en dépendaient prennent fin.
    onConcentrationChange?: (spellId: number | null) => void
  },
) => {
  const storageKey = (suffix: string) => characterStorageKey(characterSheet?.value?.id, suffix)

  // ─── Active conditions & exhaustion ───────────────────────────────────────

  // The server cannot see these: read before mount, they would differ from its HTML, and hydration leaves the classes
  // of the blocked cards as the server rendered them.
  const options = { initOnMounted: true }
  const storedActiveConditions = useStorage<ConditionKey[]>(storageKey('activeConditions'), [], undefined, options)
  const storedDisabledConditions = useStorage<ConditionKey[]>(storageKey('disabledConditions'), [], undefined, options)

  // Concentration is persisted via DB : un sort du catalogue (concentratingSpellId) ou un libellé libre
  // (concentratingOn : effet de monstre, sort non seedé, homebrew), jamais les deux. The 'concentrating'
  // condition is derived; we never store it in localStorage.
  const concentratingSpellId = computed<number | null>({
    get: () => characterSheet?.value?.concentratingSpellId ?? null,
    set: (v) => {
      if (characterSheet?.value) characterSheet.value.concentratingSpellId = v
    },
  })
  const concentratingOn = computed<string | null>({
    get: () => characterSheet?.value?.concentratingOn ?? null,
    set: (v) => {
      if (characterSheet?.value) characterSheet.value.concentratingOn = v
    },
  })

  const isConcentrating = computed(() => concentratingSpellId.value !== null || concentratingOn.value !== null)

  const setConcentration = (spellId: number | null) => {
    concentratingSpellId.value = spellId
    concentratingOn.value = null
    deps?.onConcentrationChange?.(spellId)
  }

  const setFreeConcentration = (label: string) => {
    concentratingSpellId.value = null
    concentratingOn.value = label.trim() || null
    deps?.onConcentrationChange?.(null)
  }

  if (import.meta.client) {
    onMounted(() => {
      const idx = storedActiveConditions.value.indexOf('concentrating' as ConditionKey)
      if (idx !== -1) storedActiveConditions.value.splice(idx, 1)
    })
  }

  // 'concentrating' a sa propre UI (SheetConcentrationManageWindow) et reste hors des états stockés.
  // Every consequence reads `activeConditions`: a disabled condition is still present, but has none.
  const presentConditions = computed<ConditionKey[]>(() => storedActiveConditions.value)
  const disabledConditions = computed<ConditionKey[]>(() =>
    storedActiveConditions.value.filter(c => storedDisabledConditions.value.includes(c)))
  const activeConditions = computed<ConditionKey[]>(() =>
    storedActiveConditions.value.filter(c => !storedDisabledConditions.value.includes(c)))
  const blockingConditions = computed<ConditionKey[]>(() =>
    activeConditions.value.filter(c => conditionMechanics[c]?.incapacitating))

  // Rounds restants des états à durée (hors d'une durée, l'état reste jusqu'à ce qu'on le retire).
  const conditionRounds = useStorage<Partial<Record<ConditionKey, number>>>(storageKey('conditionRounds'), {}, undefined, options)

  const setConditionRounds = (condition: ConditionKey, rounds?: number) => {
    const { [condition]: _previous, ...others } = conditionRounds.value
    conditionRounds.value = rounds ? { ...others, [condition]: rounds } : others
  }

  // Concentration : « Vous perdez automatiquement la concentration de votre sort si vous êtes incapable d'agir ».
  const loseConcentrationTo = (condition: ConditionKey) => {
    if (!isConcentrating.value || !conditionMechanics[condition]?.incapacitating) return
    setConcentration(null)
    useToast().add({ title: 'Concentration perdue', description: `${conditionLabels[condition]} : vous ne pouvez plus agir.`, color: 'error' })
  }

  const setConditionDisabled = (condition: ConditionKey, isDisabled: boolean) => {
    if (!storedActiveConditions.value.includes(condition)) return
    const others = storedDisabledConditions.value.filter(c => c !== condition)
    storedDisabledConditions.value = isDisabled ? [...others, condition] : others
    if (!isDisabled) loseConcentrationTo(condition)
  }

  const removeCondition = (condition: ConditionKey) => {
    storedActiveConditions.value = storedActiveConditions.value.filter(c => c !== condition)
    storedDisabledConditions.value = storedDisabledConditions.value.filter(c => c !== condition)
    setConditionRounds(condition)
  }

  // The old sheet does not show a disabled condition: ticking it there enables it again instead of removing it unseen.
  const toggleCondition = (condition: ConditionKey, rounds?: number) => {
    if (activeConditions.value.includes(condition)) {
      removeCondition(condition)
      return
    }
    if (disabledConditions.value.includes(condition)) {
      setConditionDisabled(condition, false)
      return
    }
    storedActiveConditions.value = [...storedActiveConditions.value, condition]
    setConditionRounds(condition, rounds)
    loseConcentrationTo(condition)
  }

  const exhaustionLevel = computed({
    get: () => characterSheet?.value?.exhaustionLevel ?? 0,
    set: (v: number) => { if (characterSheet?.value) characterSheet.value.exhaustionLevel = v },
  })

  const exhaustionTooltip = computed(() =>
    exhaustionImpactLines.slice(0, exhaustionLevel.value).join('\n'),
  )

  // ─── Defense entries ──────────────────────────────────────────────────────

  const defenseEntries = computed((): DefenseEntry[] => {
    const map = new Map<string, DefenseEntry>()

    const add = (key: string, label: string, level: DefenseLevel) => {
      const existing = map.get(key)
      if (!existing || defenseLevelPriority[level] > defenseLevelPriority[existing.level]) {
        map.set(key, { key, label, level })
      }
    }

    for (const effect of (deps?.allEffects.value ?? [])) {
      if (effect.type === 'damage_immunity') {
        const dt = effect.value.damageType
        add(`dmg:${dt}`, damageTypeLabels[dt], 'immunity')
      } else if (effect.type === 'damage_resistance') {
        const dt = effect.value.damageType
        add(`dmg:${dt}`, damageTypeLabels[dt], 'resistance')
      } else if (effect.type === 'vulnerability') {
        const dt = effect.value.damageType
        add(`dmg:${dt}`, damageTypeLabels[dt], 'vulnerability')
      } else if (effect.type === 'condition_immunity') {
        const cond = effect.value.condition
        add(`cond:${cond}`, conditionLabels[cond], 'immunity')
      } else if (effect.type === 'immunity') {
        add(`imm:${effect.value}`, immunityLabels[effect.value], 'immunity')
      } else if (effect.type === 'advantage' && effect.value.condition) {
        const cond = effect.value.condition
        const kind = ADVANTAGE_ROLL_KINDS[effect.value.rollType] ?? ADVANTAGE_ROLL_KINDS.check
        const label = `${situationLabel(cond)} (${kind.label})`
        // Distinct key so it coexists with damage resistance on the same condition
        add(`${kind.key}:${cond}`, label, 'resistance')
      }
    }

    for (const c of activeConditions.value) {
      const m = conditionMechanics[c]
      if (m?.resistAllDamage) {
        map.set('dmg:all', { key: 'dmg:all', label: 'Tous', level: 'resistance', temporary: true })
      }
      if (m?.immunePoison) {
        add('dmg:poison', damageTypeLabels['poison'], 'immunity')
        map.get('dmg:poison')!.temporary = true
      }
    }

    return Array.from(map.values())
  })

  // ─── Speed impacts ────────────────────────────────────────────────────────

  const conditionSpeedZero = computed(() =>
    exhaustionLevel.value >= 5
    || activeConditions.value.some(c => conditionMechanics[c]?.speedZero),
  )

  const effectiveSpeed = computed(() => {
    const speed = deps?.speed.value ?? 0
    if (conditionSpeedZero.value) return 0
    if (exhaustionLevel.value >= 2) return speed / 2
    return speed
  })

  const speedModifiers = computed<string[]>(() => {
    const reasons: string[] = []
    if (exhaustionLevel.value >= 5) reasons.push('Épuisement niv. 5 : vitesse = 0')
    else if (exhaustionLevel.value >= 2) reasons.push('Épuisement niv. 2 : vitesse ÷ 2')
    for (const c of activeConditions.value) {
      if (conditionMechanics[c]?.speedZero) reasons.push(`${conditionLabels[c]} : vitesse = 0`)
    }
    return reasons
  })

  // ─── HP impact ────────────────────────────────────────────────────────────

  const hitPointParts = computed(() => ({
    hpBase: characterSheet?.value?.hpBase ?? 0,
    totalLevel: (characterSheet?.value?.classes ?? []).reduce((sum, c) => sum + c.level, 0),
    conMod: deps?.abilityModifiers.value.con ?? 0,
    perLevelBonus: deps?.hpPerLevelBonus?.value ?? 0,
  }))
  const initialMaxHp = computed(() => initialMaxHitPoints(hitPointParts.value))
  const maxHitPointsFor = (exhaustionLevel: number) =>
    maxHitPoints({ ...hitPointParts.value, adjustment: characterSheet?.value?.hpAdjustment, exhaustionLevel })

  // Maximum affiché sur la fiche, avant l'épuisement ; le maximum effectif en tient compte (niveau 4 : moitié).
  const fullMaxHp = computed(() => maxHitPointsFor(0))
  const effectiveMaxHp = computed(() => maxHitPointsFor(exhaustionLevel.value))

  // ─── Skill & save impacts ─────────────────────────────────────────────────

  const skillDisadvantageReasons = computed<string[]>(() => {
    const reasons: string[] = []
    if (exhaustionLevel.value >= 1) reasons.push('Épuisement niv. 1+')
    if (activeConditions.value.includes('poisoned')) reasons.push('Empoisonné')
    if (activeConditions.value.includes('frightened')) reasons.push('Effrayé (si source visible)')
    return reasons
  })

  const saveStatuses = computed<Record<string, SaveStatus>>(() => {
    const abilityKeys = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
    const result: Record<string, SaveStatus> = {}

    for (const key of abilityKeys) {
      const reasons: string[] = []
      let disadvantage = false
      let autoFail = false

      if (exhaustionLevel.value >= 3) {
        disadvantage = true
        reasons.push('Épuisement niv. 3+')
      }

      for (const c of activeConditions.value) {
        const m = conditionMechanics[c]
        if (m?.saveAutoFail?.includes(key)) {
          autoFail = true
          reasons.push(`${conditionLabels[c]} : rate automatiquement`)
        } else if (m?.saveDisadvantage?.includes(key)) {
          disadvantage = true
          reasons.push(`${conditionLabels[c]} : désavantage`)
        }
      }

      result[key] = { disadvantage, autoFail, reasons }
    }

    return result
  })

  const elapseConditionRound = (): ConditionKey[] => {
    const { rounds, ended } = elapseConditionRounds(conditionRounds.value, storedActiveConditions.value)
    conditionRounds.value = rounds
    storedActiveConditions.value = storedActiveConditions.value.filter(c => !ended.includes(c))
    storedDisabledConditions.value = storedDisabledConditions.value.filter(c => !ended.includes(c))
    return ended
  }

  return {
    activeConditions,
    presentConditions,
    disabledConditions,
    blockingConditions,
    conditionRounds,
    setConditionRounds,
    toggleCondition,
    removeCondition,
    setConditionDisabled,
    elapseConditionRound,
    concentratingSpellId,
    concentratingOn,
    isConcentrating,
    setConcentration,
    setFreeConcentration,
    exhaustionLevel,
    exhaustionTooltip,
    defenseEntries,
    effectiveSpeed,
    speedModifiers,
    hitPointParts,
    initialMaxHp,
    fullMaxHp,
    effectiveMaxHp,
    maxHitPointsFor,
    skillDisadvantageReasons,
    saveStatuses,
  }
}
