import { StorageSerializers, useStorage } from '@vueuse/core'
import type { ActionCost } from '~~/shared/rules/actionCost'

export interface InitiativeRecord {
  total: number
  natural: number
}

export const TURN_ACTIONS = ['action', 'bonus_action', 'reaction'] as const
export type TurnAction = typeof TURN_ACTIONS[number]
export type UsedActions = Record<TurnAction, boolean>

export interface AttackCount {
  made: number
  allowed: number
}

const TURN_ACTION_BY_COST: Record<Exclude<ActionCost, 'other'>, TurnAction> = { action: 'action', bonus: 'bonus_action', reaction: 'reaction' }

const MOVE_STEP = 1.5

const freshAttacks = (): AttackCount => ({ made: 0, allowed: 1 })

const freshActions = (): UsedActions => ({ action: false, bonus_action: false, reaction: false })

// État de rencontre d'un personnage (comme conditions et jets de mort) : dans le navigateur, pas en base.
export const useCombatTracker = (characterId: number | undefined) => {
  // Un défaut `null` ferait choisir à VueUse le sérialiseur « any » (`String(v)`) : l'objet s'écrirait « [object Object] ».
  const initiative = useStorage<InitiativeRecord | null>(characterStorageKey(characterId, 'initiative'), null, undefined, { serializer: StorageSerializers.object, initOnMounted: true })
  const round = useStorage<number>(characterStorageKey(characterId, 'round'), 1, undefined, { initOnMounted: true })
  const isActive = useStorage<boolean>(characterStorageKey(characterId, 'combat'), false, undefined, { initOnMounted: true })
  const movementUsed = useStorage<number>(characterStorageKey(characterId, 'movement'), 0, undefined, { initOnMounted: true })
  const usedActions = useStorage<UsedActions>(characterStorageKey(characterId, 'actions'), freshActions(), undefined, { mergeDefaults: true, initOnMounted: true })
  const attacks = useStorage<AttackCount>(characterStorageKey(characterId, 'attacks'), freshAttacks(), undefined, { initOnMounted: true })
  const lapseAsked = useStorage<number[]>(characterStorageKey(characterId, 'lapse'), [], undefined, { initOnMounted: true })

  const resetTurn = () => {
    usedActions.value = freshActions()
    attacks.value = freshAttacks()
    movementUsed.value = 0
  }
  const reset = () => {
    initiative.value = null
    round.value = 1
    isActive.value = false
    lapseAsked.value = []
    resetTurn()
  }
  const start = (record: InitiativeRecord | null) => {
    reset()
    initiative.value = record
    isActive.value = true
  }
  const nextRound = () => {
    round.value += 1
  }
  const previousRound = () => {
    round.value = Math.max(1, round.value - 1)
  }
  const toggleAction = (action: TurnAction) => {
    usedActions.value = { ...usedActions.value, [action]: !usedActions.value[action] }
    if (action === 'action') attacks.value = freshAttacks()
  }
  // Ticked for the player, never enforced: the combat bar unticks it.
  const spendAction = (cost: ActionCost) => {
    if (!isActive.value || cost === 'other') return
    usedActions.value = { ...usedActions.value, [TURN_ACTION_BY_COST[cost]]: true }
  }
  const spentCosts = computed(() => (isActive.value
    ? (Object.keys(TURN_ACTION_BY_COST) as Exclude<ActionCost, 'other'>[]).filter(cost => usedActions.value[TURN_ACTION_BY_COST[cost]])
    : []))
  const attacksLeft = computed(() => (attacks.value.made > 0 ? Math.max(0, attacks.value.allowed - attacks.value.made) : 0))
  const hasTakenAttackAction = computed(() => attacks.value.made > 0)
  // Only the Attack action makes several attacks; one made as a reaction is always alone.
  const recordAttack = (cost: ActionCost, allowed: number) => {
    spendAction(cost)
    if (isActive.value && cost === 'action') attacks.value = { made: attacks.value.made + 1, allowed }
  }
  // Dashing doubles the turn's movement: up to twice the speed.
  const moveBy = (steps: number, speed: number) => {
    movementUsed.value = Math.max(0, Math.min(speed * 2, movementUsed.value + steps * MOVE_STEP))
  }

  return { initiative, round, isActive, movementUsed, usedActions, attacks, spentCosts, attacksLeft, hasTakenAttackAction, lapseAsked, reset, start, resetTurn, nextRound, previousRound, toggleAction, spendAction, recordAttack, moveBy }
}
