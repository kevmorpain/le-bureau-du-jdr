import type { Effect, StoreItemBonus } from '~~/server/db/schema/effects'
import type { FeatureMeta } from '~~/server/db/schema/features'

interface StoreFeature {
  id: number
  packId?: number | null
  meta?: FeatureMeta | null
  currentUses: number
}

interface StoreEntry {
  equipped: boolean
  storeFeatureId?: number | null
  item?: { name?: string, packId?: number | null, contentKey?: string | null, effects?: readonly Effect[] } | null
}

export interface PointStoreState<T extends StoreEntry = StoreEntry> {
  /** The store only works through an object that the feature creates. */
  needsItem: boolean
  /** The object in use: the one the feature created last, if it is still in the inventory. */
  entry: T | null
  held: number
  /** An object must be held, hence equipped, to move points. */
  canTransfer: boolean
}

/** What a removed object held is lost: without an object in use, the saved count does not matter. */
export function getPointStoreState<T extends StoreEntry>(feature: StoreFeature, inventory: readonly T[]): PointStoreState<T> {
  if (!feature.meta?.pointStore?.items) return { needsItem: false, entry: null, held: feature.currentUses, canTransfer: true }
  const entry = inventory.find(({ storeFeatureId }) => storeFeatureId === feature.id) ?? null
  return { needsItem: true, entry, held: entry ? feature.currentUses : 0, canTransfer: entry?.equipped ?? false }
}

type DamageBonus = Extract<StoreItemBonus, { kind: 'damage' }>

export interface StoreItemBonuses {
  name: string
  healingPerLevel: number
  damages: { count: number, sides: number, damageType: DamageBonus['damageType'] }[]
  summonArmorClass: number
  spellsWithoutMaterial: string[]
}

/** What the object in use gives now; `null` without one. Carrying it is enough, except for a material component. */
export function getStoreItemBonuses({ entry, held, canTransfer }: PointStoreState): StoreItemBonuses | null {
  if (!entry?.item) return null
  const bonuses = (entry.item.effects ?? []).flatMap(effect => (effect.type === 'store_item_bonus' ? [effect.value] : []))
  const hasBonus = (kind: StoreItemBonus['kind']) => bonuses.some(bonus => bonus.kind === kind)
  return {
    name: entry.item.name ?? '',
    healingPerLevel: hasBonus('healing') ? held : 0,
    damages: held > 0
      ? bonuses.flatMap(bonus => (bonus.kind === 'damage' ? [{ count: held, sides: bonus.sides, damageType: bonus.damageType }] : []))
      : [],
    summonArmorClass: hasBonus('summon_armor_class') ? held : 0,
    spellsWithoutMaterial: canTransfer ? bonuses.flatMap(bonus => (bonus.kind === 'no_material' ? [bonus.spellName] : [])) : [],
  }
}

export interface StoreSpellBonus extends Pick<StoreItemBonuses, 'name' | 'damages'> {
  healing: number
}

/** A spell cast at a higher level has that level. `null`: nothing for this spell. */
export function getStoreSpellBonus(
  { name, healingPerLevel, damages }: StoreItemBonuses,
  spell: { level: number, heal?: { heal_type: string } | null },
  castLevel: number,
): StoreSpellBonus | null {
  if (spell.level < 1) return null
  const healing = spell.heal?.heal_type === 'hit_points' ? healingPerLevel * castLevel : 0
  return healing || damages.length ? { name, healing, damages } : null
}

const canCreate = ({ packId, meta }: StoreFeature, item: StoreEntry['item']): boolean =>
  item?.packId != null && item.packId === packId && item.contentKey != null && !!meta?.pointStore?.items?.includes(item.contentKey)

export type StoreItemStatus = 'active' | 'inert'

/** `null`: not an object that a feature of the sheet creates. */
export function getStoreItemStatus({ storeFeatureId, item }: StoreEntry, features: readonly StoreFeature[]): StoreItemStatus | null {
  const creators = features.filter(feature => canCreate(feature, item))
  if (!creators.length) return null
  return creators.some(({ id }) => id === storeFeatureId) ? 'active' : 'inert'
}
