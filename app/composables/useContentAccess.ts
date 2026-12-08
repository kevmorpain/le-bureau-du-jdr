interface AccountPermissions {
  canManageAccess: boolean
  hasPrivateContent: boolean
}

/** `failed`: nothing is known, so nothing may be removed because of a missing access. */
export type ContentAccessStatus = 'unknown' | 'ready' | 'failed'

/**
 * Whether the account has private content. It only chooses which catalog to ask for: the server checks each request.
 * It is never loaded while a page is rendered by the server, whose HTML the service worker keeps.
 */
export const useContentAccess = () => {
  const status = useState<ContentAccessStatus>('content-access-status', () => 'unknown')
  const hasPrivateContent = useState('content-access', () => false)

  const loadAccess = async () => {
    if (import.meta.server) return
    try {
      hasPrivateContent.value = (await $fetch<AccountPermissions>('/api/account/permissions')).hasPrivateContent
      status.value = 'ready'
    } catch {
      status.value = 'failed'
    }
  }

  return { status, hasPrivateContent, loadAccess }
}
