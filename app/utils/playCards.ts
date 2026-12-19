import type { ActionType, RechargeType } from '~~/server/db/schema/features'
import type { SpellComponent } from '~~/server/db/schema/spells'
import type { CostUpgrade, ResourceKey } from '~~/shared/rules/classResources'
import { ACTION_COSTS, featureCostOf, spellCostOf, type ActionCost } from '~~/shared/rules/actionCost'
import { matchesSearch } from '~~/shared/utils/search'
import { isCastableWithout, type SpellComponentKey } from './spellComponents'

export const PLAY_CARD_KINDS = ['spell', 'feature', 'weapon', 'item'] as const
export type PlayCardKind = typeof PLAY_CARD_KINDS[number]

export const PLAY_CARD_ICONS = {
  spell: 'spell',
  feature: 'feature',
  weapon: 'weapon',
  item: 'item',
} as const satisfies Record<PlayCardKind, string>

// What a card spends when used: a spell slot, a feature's uses, an item's charges or a piece of ammunition.
export type PlayCardResource = 'slot' | 'arcanum' | 'uses' | 'charges' | 'ammunition'

export interface PlayCardUses {
  max: number
  remaining: number
}

export interface PlayCardPayment {
  resource: ResourceKey
  name: string
  amount: number
  // Every reserve that can pay, in the order they do.
  resources: readonly ResourceKey[]
  // Of all of them together. null: one never runs out.
  remaining: number | null
  // Stronger versions; their amount comes on top of `amount`.
  upgrades: readonly CostUpgrade[]
}

export interface PlayCardPoints extends PlayCardUses {
  resource: ResourceKey
}

export interface PlayCard {
  key: string
  kind: PlayCardKind
  id: number
  name: string
  cost: ActionCost
  resource: PlayCardResource | null
  uses: PlayCardUses | null
  isAvailable: boolean
  spellLevel: number | null
  isConcentration: boolean
  isRitual: boolean
  rechargeType: RechargeType | null
  reach: 'melee' | 'ranged' | null
  components: readonly SpellComponent[] | null
  payment: PlayCardPayment | null
  // A pool of points (Lay on Hands): spent by any amount, from its own window.
  points: PlayCardPoints | null
  waitsForAttack: boolean
  summary: string | null
}

export interface PlayCardSpell {
  spellId: number
  isArcanum: boolean
  isRitualOnly?: boolean
  hasSlotAvailable: boolean
  arcanumUses: PlayCardUses | null
  spell: { name: string, level: number, castingTime: string, concentration: boolean, ritual: boolean, components: readonly SpellComponent[] }
}

export interface PlayCardFeature {
  id: number
  name: string
  actionType: ActionType | null
  rechargeType: RechargeType | null
  maxUses: number | null
  currentUses: number
  unlimited?: boolean
  isPool?: boolean
  payment?: PlayCardPayment | null
  points?: PlayCardPoints | null
}

export interface PlayCardSpend {
  featureId: number
  index: number
  label: string
  actionType: ActionType
  rechargeType: RechargeType | null
  afterAttackAction: boolean
  summary: string | null
  payment: PlayCardPayment
}

export interface PlayCardWeapon {
  entryId: number
  name: string
  isRanged: boolean
  ammunition: { available: number } | null
  maxUses: number | null
  currentUses: number
  rechargeType: RechargeType | null
}

export interface PlayCardItem {
  entryId: number
  name: string
  maxUses: number
  currentUses: number
  rechargeType: RechargeType | null
}

const emptyCard = { resource: null, uses: null, spellLevel: null, isConcentration: false, isRitual: false, rechargeType: null, reach: null, components: null, payment: null, points: null, waitsForAttack: false, summary: null }

// Stored `currentUses` counts what has been SPENT; a card shows what is left.
const getUses = (max: number | null | undefined, spent: number): PlayCardUses | null =>
  max && max > 0 ? { max, remaining: Math.max(0, max - spent) } : null

export const toSpellCard = ({ spellId, isArcanum, isRitualOnly = false, hasSlotAvailable, arcanumUses, spell }: PlayCardSpell): PlayCard => {
  const isCantrip = spell.level === 0
  return {
    ...emptyCard,
    key: `spell-${spellId}`,
    kind: 'spell',
    id: spellId,
    name: spell.name,
    // A ritual takes ten minutes more than the spell.
    cost: isRitualOnly ? 'other' : spellCostOf(spell.castingTime),
    resource: isCantrip || isRitualOnly ? null : isArcanum ? 'arcanum' : 'slot',
    uses: isArcanum ? arcanumUses : null,
    isAvailable: isCantrip || isRitualOnly || (isArcanum ? (arcanumUses?.remaining ?? 0) > 0 : hasSlotAvailable),
    spellLevel: spell.level,
    isConcentration: spell.concentration,
    isRitual: spell.ritual,
    components: spell.components,
  }
}

const hasActionCost = (feature: PlayCardFeature): boolean => feature.actionType !== null && feature.actionType !== 'free'

// A passive feature (no action, no limited use) has nothing to do during play. A reserve is spent from the rail: its
// feature keeps a card only when using it is an action in itself.
export const isPlayableFeature = (feature: PlayCardFeature): boolean =>
  hasActionCost(feature) || (!feature.isPool && (feature.maxUses ?? 0) > 0)

export const toFeatureCard = (feature: PlayCardFeature): PlayCard => {
  const uses = feature.unlimited || feature.points ? null : getUses(feature.maxUses, feature.currentUses)
  return {
    ...emptyCard,
    key: `feature-${feature.id}`,
    kind: 'feature',
    id: feature.id,
    name: feature.name,
    cost: featureCostOf(feature.actionType),
    resource: uses ? 'uses' : null,
    uses,
    isAvailable: (!uses || uses.remaining > 0) && (feature.payment?.remaining ?? Infinity) >= (feature.payment?.amount ?? 0),
    rechargeType: feature.rechargeType,
    payment: feature.payment ?? null,
    points: feature.points ?? null,
  }
}

export const toSpendCard = (spend: PlayCardSpend): PlayCard => ({
  ...emptyCard,
  key: `spend-${spend.featureId}-${spend.index}`,
  kind: 'feature',
  id: spend.featureId,
  name: spend.label,
  cost: featureCostOf(spend.actionType),
  isAvailable: (spend.payment.remaining ?? Infinity) >= spend.payment.amount,
  rechargeType: spend.rechargeType,
  payment: spend.payment,
  waitsForAttack: spend.afterAttackAction,
  summary: spend.summary,
})

export const toWeaponCard = (weapon: PlayCardWeapon): PlayCard => {
  const uses = getUses(weapon.maxUses, weapon.currentUses)
  return {
    ...emptyCard,
    key: `weapon-${weapon.entryId}`,
    kind: 'weapon',
    id: weapon.entryId,
    name: weapon.name,
    cost: 'action',
    resource: uses ? 'charges' : weapon.ammunition ? 'ammunition' : null,
    uses,
    isAvailable: !weapon.ammunition || weapon.ammunition.available > 0,
    rechargeType: weapon.rechargeType,
    reach: weapon.isRanged ? 'ranged' : 'melee',
  }
}

export const toItemCard = (item: PlayCardItem): PlayCard => {
  const uses = getUses(item.maxUses, item.currentUses)
  return {
    ...emptyCard,
    key: `item-${item.entryId}`,
    kind: 'item',
    id: item.entryId,
    name: item.name,
    cost: 'other',
    resource: 'charges',
    uses,
    isAvailable: (uses?.remaining ?? 0) > 0,
    rechargeType: item.rechargeType,
  }
}

// What the turn under way has already spent; null out of combat.
export interface PlayTurn {
  spentCosts: readonly ActionCost[]
  // Attacks the Attack action still grants after the first one (Extra Attack).
  attacksLeft: number
  hasTakenAttackAction: boolean
}

export const isSpentThisTurn = (card: PlayCard, turn: PlayTurn | null): boolean =>
  !!turn
  && turn.spentCosts.includes(card.cost)
  && !(card.kind === 'weapon' && card.cost === 'action' && turn.attacksLeft > 0)

export const isWaitingForAttack = (card: PlayCard, turn: PlayTurn | null): boolean =>
  !!turn && card.waitsForAttack && !turn.hasTakenAttackAction

export const PLAY_FACETS = {
  available: (card: PlayCard, turn: PlayTurn | null) => card.isAvailable && !isSpentThisTurn(card, turn) && !isWaitingForAttack(card, turn),
  concentration: (card: PlayCard) => card.isConcentration,
  ritual: (card: PlayCard) => card.isRitual,
  cantrip: (card: PlayCard) => card.spellLevel === 0,
  leveled: (card: PlayCard) => (card.spellLevel ?? 0) > 0,
  short_rest: (card: PlayCard) => card.rechargeType === 'short_rest',
  long_rest: (card: PlayCard) => card.rechargeType === 'long_rest',
  melee: (card: PlayCard) => card.reach === 'melee',
  ranged: (card: PlayCard) => card.reach === 'ranged',
} satisfies Record<string, (card: PlayCard, turn: PlayTurn | null) => boolean>

export type PlayFacet = keyof typeof PLAY_FACETS

export const FACETS_BY_KIND: Record<PlayCardKind | 'all', PlayFacet[]> = {
  all: ['available', 'concentration'],
  spell: ['available', 'cantrip', 'leveled', 'concentration', 'ritual'],
  feature: ['available', 'short_rest', 'long_rest'],
  weapon: ['available', 'melee', 'ranged'],
  item: ['available'],
}

// Casting takes an action on every turn it lasts, whatever the spell's casting time.
export const needsToAct = (card: PlayCard): boolean => card.kind === 'spell' || card.cost !== 'other'

export interface PlayCardFilters {
  kind: PlayCardKind | 'all'
  cost: ActionCost | 'all'
  facets: readonly PlayFacet[]
  missingComponents: readonly SpellComponentKey[]
  search: string
  turn?: PlayTurn | null
}

export const filterPlayCards = (cards: readonly PlayCard[], { kind, cost, facets, missingComponents, search, turn = null }: PlayCardFilters): PlayCard[] =>
  cards.filter(card =>
    (kind === 'all' || card.kind === kind)
    && (cost === 'all' || card.cost === cost)
    && facets.every(facet => PLAY_FACETS[facet](card, turn))
    && isCastableWithout(card.components ?? [], missingComponents)
    && matchesSearch(card.name, search))

export const groupPlayCardsByCost = (cards: readonly PlayCard[]): { cost: ActionCost, cards: PlayCard[] }[] =>
  ACTION_COSTS
    .map(cost => ({ cost, cards: cards.filter(card => card.cost === cost) }))
    .filter(group => group.cards.length > 0)
