/** Ends the session, then removes what the account leaves on the device: it may be shared. */
export function useLogout() {
  const { user, clear } = useUserSession()

  async function logout() {
    const userId = user.value?.id
    await clear()
    if (userId !== undefined) leaveAccount(userId)
    await clearAccountCaches()

    // A full load: nothing of the account stays in memory either.
    await navigateTo('/login', { external: true })
  }

  return { logout }
}
