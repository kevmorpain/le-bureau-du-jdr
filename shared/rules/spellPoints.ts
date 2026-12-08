import { spellCostOf } from './actionCost'
import { hitDieSidesOf } from './hitDice'
import { featureUses, isFeatureUnlocked, ownerClassOf, type OwnerClass, type ResourceFeature, type ResourceKey } from './classResources'
import type { PointCasting } from './spellRules'
import type { FormulaContext } from '../utils/formula'

/** Pool of a class that casts with points: its maximum and its recharge are those of the feature that carries it. */
export const SPELL_POINTS = 'spell_points' satisfies ResourceKey

/** A spell cast at a higher level costs as much as a spell of that level. */
export const getPointCost = ({ costBase }: PointCasting, castLevel: number): number => castLevel + costBase

export const getReducedCost = (cost: number, reduction: number, minCost: number): number =>
  Math.min(cost, Math.max(minCost, cost - reduction))

const TOUCH_RANGE = 1.5

// Touch and a range of 5 feet are both stored as 1.5 m. Public spells leave `isTouch` empty: there, 1.5 m means touch.
export const isTouchSpell = ({ range, isTouch }: { range: number, isTouch?: boolean | null }): boolean =>
  isTouch ?? range === TOUCH_RANGE

/** An action or a bonus action, and a range of at least 5 feet: neither self nor touch. */
export const canReduceSpell = (spell: { castingTime: string, range: number, isTouch?: boolean | null }): boolean =>
  ['action', 'bonus'].includes(spellCostOf(spell.castingTime)) && spell.range >= TOUCH_RANGE && !isTouchSpell(spell)

const DIE_SIZES = [4, 6, 8, 10, 12]

/** Same number of dice, one size smaller (d4 at least): `3d8+2` gives `3d6+2`. */
export const reduceDice = (notation: string): string => notation.replace(/d(\d+)/g, (die, sides: string) => {
  const index = DIE_SIZES.indexOf(Number(sides))
  return index > 0 ? `d${DIE_SIZES[index - 1]}` : die
})

export interface FreeCast {
  featureId: number
  name: string
  /** Level the spell is cast at: that level or lower, without spending points. */
  spellLevel: number
  remaining: number
  max: number
}

/** Unlocked free casts, lowest level first. Each has its own uses. */
export const getFreeCasts = (
  features: readonly ResourceFeature[],
  classes: readonly OwnerClass[],
  getMaxUses: (feature: ResourceFeature) => number | null,
): FreeCast[] => features
  .filter(feature => feature.meta?.freeCast && isFeatureUnlocked(feature, classes))
  .map((feature) => {
    const max = getMaxUses(feature) ?? 0
    return { featureId: feature.id, name: feature.name, spellLevel: feature.meta!.freeCast!.spellLevel, remaining: Math.max(0, max - feature.currentUses), max }
  })
  .sort((a, b) => a.spellLevel - b.spellLevel)

/** Whether one of the effects of a reduced casting may be ignored, the smaller dice included. */
export const canKeepDice = (feature: ResourceFeature, classes: readonly OwnerClass[]): boolean =>
  (ownerClassOf(feature, classes)?.level ?? 0) >= (feature.meta?.reducedCasting?.ignoresOneFromClassLevel ?? Infinity)

export interface PointTransfer {
  /** Points spent from the pool, as stored. */
  spent: number
  poolMax: number
  /** Points kept in the store, as stored. */
  held: number
  storeMax: number
}

/**
 * Moves up to `amount` points to the store, or back to the pool when negative, within both maximums. The store may hold
 * more than its maximum if it went down: it can then only be emptied.
 */
export function transferPoints({ spent, poolMax, held, storeMax }: PointTransfer, amount: number): { spent: number, held: number } {
  const moved = amount >= 0
    ? Math.min(amount, Math.max(0, poolMax - spent), Math.max(0, storeMax - held))
    : -Math.min(-amount, held, Math.max(0, spent))
  return { spent: spent + moved, held: held + moved }
}

export interface HitDiceExchange {
  featureId: number
  name: string
  /** Sides of the hit die of the class, as `currentHitDie` stores them. */
  die: string
  /** Dice that may still be exchanged before a long rest. */
  remaining: number
  resource: ResourceKey
}

export function getHitDiceExchange(
  features: readonly ResourceFeature[],
  classes: readonly (OwnerClass & { class?: { hitDice?: string | null } | null })[],
  base: FormulaContext,
): HitDiceExchange | null {
  const feature = features.find(f => f.meta?.hitDiceExchange && isFeatureUnlocked(f, classes))
  const owner = feature && classes.find(cls => cls.classId === ownerClassOf(feature, classes)?.classId)
  const die = hitDieSidesOf(owner?.class?.hitDice)
  if (!feature || !die) return null
  const { maxUses } = featureUses(feature, base, classes)
  return {
    featureId: feature.id,
    name: feature.name,
    die,
    remaining: Math.max(0, (maxUses ?? 0) - feature.currentUses),
    resource: feature.meta!.hitDiceExchange!.resource,
  }
}

/** Points given back by hit dice: their total, or the Constitution modifier if it is higher. */
export const getHitDiceExchangeGain = (rolls: readonly number[], conModifier: number): number =>
  Math.max(rolls.reduce((sum, roll) => sum + roll, 0), conModifier)
