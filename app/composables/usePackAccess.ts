import type { AccessPack, UserSearchResult } from '~~/shared/utils/packAccess'

export type PackAccessStatus = 'loading' | 'ready' | 'signedOut' | 'forbidden' | 'failed'

const DENIED_STATUSES: Record<number, PackAccessStatus> = { 401: 'signedOut', 403: 'forbidden' }

export const usePackAccess = () => {
  const { t } = useI18n()
  const toast = useToast()

  const packs = ref<AccessPack[]>([])
  const status = ref<PackAccessStatus>('loading')

  // The role can be removed while the page is open: any refusal clears the accounts on screen.
  const handleDenied = (error: unknown): boolean => {
    const denied = DENIED_STATUSES[(error as { statusCode?: number }).statusCode ?? 0]
    if (!denied) return false
    packs.value = []
    status.value = denied
    return true
  }

  const load = async () => {
    try {
      packs.value = await $fetch<AccessPack[]>('/api/access/packs')
      status.value = 'ready'
    } catch (error) {
      if (!handleDenied(error)) status.value = 'failed'
    }
  }

  const handleActionError = (error: unknown, title: string) => {
    if (!handleDenied(error)) toast.add({ title, color: 'error' })
  }

  const grantAccess = async (packId: number, userId: number) => {
    try {
      await $fetch(`/api/access/packs/${packId}/users`, { method: 'POST', body: { userId } })
    } catch (error) {
      return handleActionError(error, t('admin.errors.grant'))
    }
    await load()
  }

  const revokeAccess = async (packId: number, userId: number) => {
    try {
      await $fetch(`/api/access/packs/${packId}/users/${userId}`, { method: 'DELETE' })
    } catch (error) {
      return handleActionError(error, t('admin.errors.revoke'))
    }
    await load()
  }

  const searchUsers = async (query: string): Promise<UserSearchResult | null> => {
    try {
      return await $fetch<UserSearchResult>('/api/access/users/search', { method: 'POST', body: { query } })
    } catch (error) {
      handleActionError(error, t('admin.errors.search'))
      return null
    }
  }

  return { packs, status, load, grantAccess, revokeAccess, searchUsers }
}
