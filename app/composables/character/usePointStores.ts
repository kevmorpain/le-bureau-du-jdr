import type { ResourceKey } from '~~/shared/rules/classResources'
import { getPointStoreState, getStoreItemBonuses, getStoreItemStatus, type PointStoreState, type StoreItemBonuses } from '~~/shared/rules/pointStore'
import type { InventoryEntry } from './useCharacterInventory'

export interface PointStore extends PointStoreState<InventoryEntry> {
  featureId: number
  name: string
  description: string | null
  resource: ResourceKey
  max: number
  bonuses: StoreItemBonuses | null
}

type PointStoresDeps = Pick<ReturnType<typeof useCharacterSheet>, 'resolvedFeatures' | 'inventory'>

export const usePointStores = ({ resolvedFeatures, inventory }: PointStoresDeps) => {
  const storeFeatures = computed(() => resolvedFeatures.value.filter(feature => feature.meta?.pointStore && feature.maxUses !== null))

  const stores = computed<PointStore[]>(() => storeFeatures.value.map((feature) => {
    const state = getPointStoreState(feature, inventory.value ?? [])
    return {
      featureId: feature.id,
      name: feature.name,
      description: feature.description,
      resource: feature.meta!.pointStore!.resource,
      max: feature.maxUses!,
      bonuses: getStoreItemBonuses(state),
      ...state,
    }
  }))

  const getStore = (featureId: number | null | undefined): PointStore | null =>
    stores.value.find(store => store.featureId === featureId) ?? null

  const getItemStatus = (entry: InventoryEntry) => getStoreItemStatus(entry, storeFeatures.value)

  return { stores, getStore, getItemStatus }
}
