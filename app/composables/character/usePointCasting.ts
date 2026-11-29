import { featureFormulaContext, resourceFeaturesOf } from '~~/shared/rules/classResources'
import { getActiveSubclass, getMaxSpellLevel, resolveClassSpellcasting } from '~~/shared/rules/classSpellcasting'
import { SPELL_POINTS, canKeepDice, canReduceSpell, getFreeCasts, getPointCost, getReducedCost } from '~~/shared/rules/spellPoints'
import { evaluate } from '~~/shared/utils/formula'
import type { CharacterSpellWithSpell } from './useCharacterSpells'

type CharacterSheetApi = ReturnType<typeof useCharacterSheet>
type PointCastingDeps = Pick<CharacterSheetApi, 'resourceGroups' | 'resolvedFeatures' | 'formulaContext'>

export type PointPayment = { kind: 'points', cost: number } | { kind: 'free', featureId: number, name: string, remaining: number, max: number }

export interface PointCastOption {
  key: string
  level: number
  payment: PointPayment
  isAvailable: boolean
  /** The dice are one size smaller. */
  reducesDice: boolean
}

// A class that casts with points cannot be combined with another one: a sheet has one at most.
export const usePointCasting = (characterSheet: Ref<CharacterSheet>, { resourceGroups, resolvedFeatures, formulaContext }: PointCastingDeps) => {
  const classes = computed(() => characterSheet.value.classes ?? [])
  const features = computed(() => resourceFeaturesOf(characterSheet.value.features ?? []))

  const caster = computed(() => {
    for (const owner of classes.value) {
      if (!owner.class) continue
      const spellcasting = resolveClassSpellcasting(owner.class, getActiveSubclass(owner.class, owner.subclass, owner.level))
      const points = spellcasting.type === 'points' ? spellcasting.rules?.points : undefined
      if (points) return { classId: owner.classId, points, maxSpellLevel: getMaxSpellLevel(spellcasting, owner.level) }
    }
    return null
  })

  const pool = computed(() => resourceGroups.value.find(group => group.key === SPELL_POINTS))
  const pointsLeft = computed(() => (pool.value ? Math.max(0, (pool.value.max ?? 0) - pool.value.spent) : 0))

  const freeCasts = computed(() => getFreeCasts(features.value, classes.value, feature =>
    resolvedFeatures.value.find(({ id }) => id === feature.id)?.maxUses ?? null))

  const reduction = computed(() => {
    const feature = features.value.find(({ meta }) => meta?.reducedCasting)
    if (!feature) return null
    const { reduction: amount, minCost } = feature.meta!.reducedCasting!
    return {
      name: feature.name,
      description: resolvedFeatures.value.find(({ id }) => id === feature.id)?.description ?? null,
      amount: evaluate(amount, featureFormulaContext(formulaContext.value, feature, classes.value)),
      minCost,
      canKeepDice: canKeepDice(feature, classes.value),
    }
  })

  // Choice of the player for the next cast.
  const isReduced = ref(false)
  const keepsDice = ref(false)
  const resetReduction = () => {
    isReduced.value = false
    keepsDice.value = false
  }

  const usesPoints = (cs: CharacterSpellWithSpell): boolean =>
    !!caster.value && cs.spell.level > 0 && !cs.source && (cs.classId == null || cs.classId === caster.value.classId)

  const canReduce = (cs: CharacterSpellWithSpell): boolean =>
    !!reduction.value && usesPoints(cs) && cs.spell.level <= caster.value!.maxSpellLevel && canReduceSpell(cs.spell)

  const getOptions = (cs: CharacterSpellWithSpell): PointCastOption[] => {
    if (!caster.value || !usesPoints(cs)) return []
    const { points, maxSpellLevel } = caster.value
    const applied = isReduced.value && canReduce(cs) ? reduction.value : null
    const reducesDice = !!applied && !(keepsDice.value && applied.canKeepDice)
    const paid = Array.from({ length: Math.max(0, maxSpellLevel - cs.spell.level + 1) }, (_, i): PointCastOption => {
      const level = cs.spell.level + i
      const fullCost = getPointCost(points, level)
      const cost = applied ? getReducedCost(fullCost, applied.amount, applied.minCost) : fullCost
      return { key: `points-${level}`, level, payment: { kind: 'points', cost }, isAvailable: cost <= pointsLeft.value, reducesDice }
    })
    // A free cast spends nothing, so there is nothing to reduce.
    const free = applied
      ? []
      : freeCasts.value
          .filter(({ spellLevel }) => spellLevel >= cs.spell.level)
          .map(({ featureId, name, spellLevel, remaining, max }): PointCastOption => ({
            key: `free-${featureId}`,
            level: spellLevel,
            payment: { kind: 'free', featureId, name, remaining, max },
            isAvailable: remaining > 0,
            reducesDice: false,
          }))
    return [...paid, ...free]
  }

  // Not `getOptions`: the choice made for the open spell must not change the other cards.
  const canPay = (cs: CharacterSpellWithSpell): boolean => {
    if (!caster.value || !usesPoints(cs)) return false
    const { points, maxSpellLevel } = caster.value
    const cost = getPointCost(points, cs.spell.level)
    const lowestCost = canReduce(cs) ? getReducedCost(cost, reduction.value!.amount, reduction.value!.minCost) : cost
    return (cs.spell.level <= maxSpellLevel && lowestCost <= pointsLeft.value)
      || freeCasts.value.some(({ spellLevel, remaining }) => spellLevel >= cs.spell.level && remaining > 0)
  }

  return { caster, pool, freeCasts, reduction, isReduced, keepsDice, resetReduction, usesPoints, canReduce, getOptions, canPay }
}
