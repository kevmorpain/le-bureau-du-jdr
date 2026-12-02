import { NO_PRIVATE_DETAILS, type PrivateCatalogDetails } from '~~/shared/utils/privateCatalog'

export function usePrivateDetails() {
  const { hasPrivateContent } = useContentAccess()
  const { $fetch: fetchShared } = useSharedRequest()
  const { data, status } = useAsyncData<PrivateCatalogDetails>(
    () => `private-details-${hasPrivateContent.value}`,
    () => hasPrivateContent.value
      ? fetchShared<PrivateCatalogDetails>('/api/private-catalog/details')
      : Promise.resolve(NO_PRIVATE_DETAILS),
    { server: false, default: () => NO_PRIVATE_DETAILS },
  )
  const details = computed(() => data.value ?? NO_PRIVATE_DETAILS)
  const areDetailsReady = computed(() => !hasPrivateContent.value || status.value === 'success')

  return { details, areDetailsReady }
}
