// A session can end without a logout, then another account opens one: the data of the first one must not stay.
// Runs before `offline-sync`, which reads the queues.
export default defineNuxtPlugin(async (nuxtApp) => {
  const { user } = useUserSession()

  // Asked to the server: a page kept by the service worker may hold an older session. `null`: offline or signed out.
  const loadUserId = async (): Promise<number | null> => {
    try {
      return (await $fetch<{ user?: { id: number } }>('/api/_auth/session', { retry: false })).user?.id ?? null
    } catch {
      return null
    }
  }

  const syncAccount = async (): Promise<boolean> => {
    const userId = await loadUserId()
    try {
      return userId !== null && await switchAccount(userId)
    } catch {
      return false // storage full or blocked: the app must still start
    }
  }

  if (user.value && user.value.id !== readLastAccount()) await syncAccount()

  // What this page already read belongs to the other account.
  nuxtApp.hook('app:mounted', async () => {
    if (await syncAccount()) window.location.reload()
  })
})
