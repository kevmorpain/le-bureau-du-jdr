import type { MaybeRefOrGetter } from 'vue'

const ROOT_LISTS = ['spells', 'items']

export const getPublicCatalogUrl = (path: string): string => ROOT_LISTS.includes(path) ? `/api/${path}` : `/api/catalog/${path}`

/**
 * Fetch options of a list: several composables of a page read it at the same time, and the private one is not cached.
 * By default, each of them would cancel the request of the previous one and send its own.
 */
export const SHARED_REQUEST = { dedupe: 'defer' } as const

/**
 * URL of a list of the catalog. An account with private content reads all of it under a prefix of its own, which no
 * shared cache and no pattern of the service worker covers.
 */
export function useCatalogUrl(path: MaybeRefOrGetter<string>) {
  const { hasPrivateContent } = useContentAccess()
  return computed(() => hasPrivateContent.value ? `/api/private-catalog/${toValue(path)}` : getPublicCatalogUrl(toValue(path)))
}
