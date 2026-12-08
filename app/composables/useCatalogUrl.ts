import type { MaybeRefOrGetter } from 'vue'

const ROOT_LISTS = ['spells', 'items']

export const getPublicCatalogUrl = (path: string): string => ROOT_LISTS.includes(path) ? `/api/${path}` : `/api/catalog/${path}`

/**
 * URL of a list of the catalog. An account with private content reads all of it under a prefix of its own, which no
 * shared cache and no pattern of the service worker covers.
 */
export function useCatalogUrl(path: MaybeRefOrGetter<string>) {
  const { hasPrivateContent } = useContentAccess()
  return computed(() => hasPrivateContent.value ? `/api/private-catalog/${toValue(path)}` : getPublicCatalogUrl(toValue(path)))
}
