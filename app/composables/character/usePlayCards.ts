import { isPlayableFeature, toFeatureCard, toItemCard, toSpellCard, toWeaponCard, type PlayCard, type PlayCardPayment } from '~/utils/playCards'
import { hasAvailableSlot, type CharacterSpellWithSpell } from './useCharacterSpells'
import type { SlotsByType } from './useCharacterSpellcasting'
import type { InventoryEntry, WeaponStats } from './useCharacterInventory'
import { getPayingGroups } from '~~/shared/rules/classResources'
import type { useGrantedCasting } from './useGrantedCasting'
import type { usePointCasting } from './usePointCasting'
import { isArcanumFeature, type useSpellCasting } from './useSpellCasting'

type CharacterSheetApi = ReturnType<typeof useCharacterSheet>
type PlayCardsDeps = Pick<CharacterSheetApi, 'characterSpells' | 'allCharacterFeatures' | 'resourceGroups' | 'equippedWeaponStats' | 'inventory'> & {
  spellSlots: Ref<SlotsByType>
  spellCasting: Pick<ReturnType<typeof useSpellCasting>, 'isCastable' | 'canPayCast' | 'isArcanumSpell' | 'isRitualOnly' | 'getArcanumRemaining'>
  pointCasting: Pick<ReturnType<typeof usePointCasting>, 'usesPoints' | 'canPay'>
  grantedCasting: Pick<ReturnType<typeof useGrantedCasting>, 'canCastByGrant'>
}

type PlayFeature = CharacterSheetApi['allCharacterFeatures']['value'][number]

// Each card keeps a link to what it was projected from: the drawer and the actions need the full entity.
export type PlayCardSource
  = | { kind: 'spell', characterSpell: CharacterSpellWithSpell }
    | { kind: 'feature', feature: PlayFeature }
    | { kind: 'weapon', weapon: WeaponStats, entry: InventoryEntry | undefined }
    | { kind: 'item', entry: InventoryEntry }

type FeatureCost = NonNullable<NonNullable<PlayFeature['meta']>['cost']>
type ResourceGroup = CharacterSheetApi['resourceGroups']['value'][number]

// A cost that depends on the spell being cast (Twinned Spell) is paid from the reserve's window.
const getFeaturePayment = (feature: PlayFeature, resourceGroups: ResourceGroup[]): PlayCardPayment | null => {
  const { id, meta } = feature
  const cost: FeatureCost | undefined = meta?.cost
  const groups = getPayingGroups({ tag: feature.tag, meta }, resourceGroups)
  const group = groups[0]
  if (!cost || !group || typeof cost.amount !== 'number') return null
  const remainings = groups.map(({ unlimited, max, spent }) => (unlimited || max === null ? null : Math.max(0, max - spent)))
  const remaining = remainings.reduce<number | null>((sum, left) => (sum === null || left === null ? null : sum + left), 0)
  return { resource: group.key, resources: groups.map(({ key }) => key), name: group.name, amount: cost.amount, remaining, upgrades: group.costs.find(({ featureId }) => featureId === id)?.upgrades ?? [] }
}

// Pact Magic, Mystic Arcanum and free casts are spent from the spell cards; a pooled feature counts its pool's uses.
const projectFeatures = (features: PlayFeature[], resourceGroups: ResourceGroup[]) => features
  .filter(feature => !isSpellSlotFeature(feature.meta) && !isArcanumFeature(feature.name) && !feature.meta?.freeCast)
  .map((feature) => {
    const pool = resourceGroups.find(group => group.featureIds.includes(feature.id))
    const ownMaxUses = hasInformativeCounter(feature.meta) ? null : feature.maxUses ?? null
    const payment = getFeaturePayment(feature, resourceGroups)
    return {
      feature,
      projected: {
        id: feature.id,
        name: feature.name,
        actionType: feature.actionType ?? null,
        rechargeType: pool?.rechargeType ?? feature.rechargeType ?? null,
        maxUses: pool ? pool.max : ownMaxUses,
        currentUses: pool ? pool.spent : feature.currentUses ?? 0,
        isPool: !!pool,
        payment,
        points: pool?.pool && pool.max !== null ? { resource: pool.key, max: pool.max, remaining: Math.max(0, pool.max - pool.spent) } : null,
        unlimited: pool ? pool.unlimited : 'unlimited' in feature ? feature.unlimited : false,
      },
    }
  })

export interface PassiveFeatureGroup {
  label: string
  features: PlayFeature[]
}

// What the play view leaves out: features with nothing to do during play, grouped by where they come from.
export const usePassiveFeatures = ({ allCharacterFeatures, resourceGroups }: Pick<CharacterSheetApi, 'allCharacterFeatures' | 'resourceGroups'>) =>
  computed<PassiveFeatureGroup[]>(() => {
    const groups = new Map<string, PlayFeature[]>()
    for (const { feature, projected } of projectFeatures(allCharacterFeatures.value, resourceGroups.value)) {
      if (isPlayableFeature(projected)) continue
      groups.set(feature.origin.label, [...(groups.get(feature.origin.label) ?? []), feature])
    }
    return [...groups].map(([label, features]) => ({ label, features }))
  })

export const usePlayCards = ({ characterSpells, allCharacterFeatures, resourceGroups, equippedWeaponStats, inventory, spellSlots, spellCasting, pointCasting, grantedCasting }: PlayCardsDeps) => {
  const entryById = computed(() => new Map((inventory.value ?? []).map(entry => [entry.id, entry])))

  const spellCards = computed(() => (characterSpells.value ?? [])
    .filter(spellCasting.isCastable)
    .map((characterSpell) => {
      const arcanumRemaining = spellCasting.getArcanumRemaining(characterSpell)
      const card = toSpellCard({
        spellId: characterSpell.spellId,
        isArcanum: spellCasting.isArcanumSpell(characterSpell),
        isRitualOnly: spellCasting.isRitualOnly(characterSpell),
        hasSlotAvailable: grantedCasting.canCastByGrant(characterSpell) || (spellCasting.canPayCast(characterSpell) && (pointCasting.usesPoints(characterSpell)
          ? pointCasting.canPay(characterSpell)
          : hasAvailableSlot(spellSlots.value, characterSpell.spell.level))),
        arcanumUses: arcanumRemaining === null ? null : { max: 1, remaining: arcanumRemaining },
        spell: characterSpell.spell,
      })
      return { card, source: { kind: 'spell', characterSpell } as const }
    }))

  const featureCards = computed(() => projectFeatures(allCharacterFeatures.value, resourceGroups.value)
    .filter(({ projected }) => isPlayableFeature(projected))
    .map(({ feature, projected }) => ({ card: toFeatureCard(projected), source: { kind: 'feature', feature } as const })))

  const weaponCards = computed(() => equippedWeaponStats.value.map((weapon) => {
    const entry = entryById.value.get(weapon.entryId)
    const card = toWeaponCard({
      entryId: weapon.entryId,
      name: weapon.name,
      isRanged: weapon.isRanged,
      ammunition: weapon.ammunition,
      maxUses: entry?.item?.maxUses ?? null,
      currentUses: entry?.currentUses ?? 0,
      rechargeType: entry?.item?.rechargeType ?? null,
    })
    return { card, source: { kind: 'weapon', weapon, entry } as const }
  }))

  const itemCards = computed(() => (inventory.value ?? [])
    .filter(entry => entry.item && entry.item.itemType !== 'weapon' && (entry.item.maxUses ?? 0) > 0)
    .map((entry) => {
      const card = toItemCard({
        entryId: entry.id,
        name: entry.item!.name,
        maxUses: entry.item!.maxUses!,
        currentUses: entry.currentUses,
        rechargeType: entry.item!.rechargeType,
      })
      return { card, source: { kind: 'item', entry } as const }
    }))

  const projections = computed<{ card: PlayCard, source: PlayCardSource }[]>(() => [
    ...spellCards.value,
    ...featureCards.value,
    ...weaponCards.value,
    ...itemCards.value,
  ])

  const cards = computed(() => projections.value.map(({ card }) => card))
  const sourceByKey = computed(() => new Map(projections.value.map(({ card, source }) => [card.key, source])))

  const getSource = (key: string): PlayCardSource | undefined => sourceByKey.value.get(key)

  return { cards, getSource }
}
