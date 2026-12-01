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
  item?: { packId?: number | null, contentKey?: string | null } | null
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

const canCreate = ({ packId, meta }: StoreFeature, item: StoreEntry['item']): boolean =>
  item?.packId != null && item.packId === packId && item.contentKey != null && !!meta?.pointStore?.items?.includes(item.contentKey)

export type StoreItemStatus = 'active' | 'inert'

/** `null`: not an object that a feature of the sheet creates. */
export function getStoreItemStatus({ storeFeatureId, item }: StoreEntry, features: readonly StoreFeature[]): StoreItemStatus | null {
  const creators = features.filter(feature => canCreate(feature, item))
  if (!creators.length) return null
  return creators.some(({ id }) => id === storeFeatureId) ? 'active' : 'inert'
}
