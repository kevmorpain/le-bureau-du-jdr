import type { SpendTrigger } from '~~/server/db/schema/features'
import type { ResourceKey } from './classResources'

// Battle Master: one maneuver per attack, whatever the maneuver.
const ONE_PER_ATTACK: readonly ResourceKey[] = ['superiority_dice']

export interface AttackSpend {
  featureId: number
  name: string
  trigger: SpendTrigger
  resource: ResourceKey
  amount: number
  // Of every reserve that can pay, together; null: one never runs out.
  remaining: number | null
}

export interface AttackState {
  isMelee: boolean
  // null: the player has not said yet whether the attack hit.
  hit: boolean | null
  paid: readonly number[]
}

export type AttackSpendBlock = 'paid' | 'result_known' | 'one_per_attack' | 'cannot_pay'

export interface AttackSpendOffer extends AttackSpend {
  blockedBy: AttackSpendBlock | null
}

const blockOf = (spend: AttackSpend, { hit, paid }: AttackState, paidResources: readonly ResourceKey[]): AttackSpendBlock | null => {
  if (paid.includes(spend.featureId)) return 'paid'
  // On the attack roll: before any effect of the attack applies, so before the result is known.
  if (spend.trigger.on === 'attack_roll' && hit !== null) return 'result_known'
  if (ONE_PER_ATTACK.includes(spend.resource) && paidResources.includes(spend.resource)) return 'one_per_attack'
  if (spend.remaining !== null && spend.remaining < spend.amount) return 'cannot_pay'
  return null
}

/** What the attack under way can still pay for: on its roll, then once it hit. A miss offers nothing more. */
export const offerAttackSpends = (spends: readonly AttackSpend[], state: AttackState): AttackSpendOffer[] => {
  const paidResources = spends.filter(spend => state.paid.includes(spend.featureId)).map(spend => spend.resource)
  return spends
    .filter(spend => (state.isMelee || !spend.trigger.meleeOnly) && (spend.trigger.on === 'attack_roll' || state.hit === true))
    .map(spend => ({ ...spend, blockedBy: blockOf(spend, state, paidResources) }))
}

/** Whether a weapon can ever use one of these spends: the drawer asks for the result only when one waits for a hit. */
export const hasHitSpends = (spends: readonly AttackSpend[], isMelee: boolean): boolean =>
  spends.some(spend => spend.trigger.on === 'hit' && (isMelee || !spend.trigger.meleeOnly))

export const isOnePerAttack = (resource: ResourceKey): boolean => ONE_PER_ATTACK.includes(resource)
