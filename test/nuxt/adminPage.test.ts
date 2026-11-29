import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import AppUserMenu from '../../app/components/AppUserMenu.vue'
import AdminPage from '../../app/pages/admin.vue'
import type { AccessUser } from '../../shared/utils/packAccess'

const MEMBER: AccessUser = { id: 2, name: 'Membre', avatar: null, provider: 'google', email: null }
const CANDIDATE: AccessUser = { id: 3, name: 'Élodie', avatar: null, provider: 'discord', email: 'elodie@example.test' }

const server = { status: 200, users: [MEMBER], calls: [] as unknown[], canManageAccess: true }
const checkStatus = () => {
  if (server.status !== 200) throw createError({ statusCode: server.status })
}

registerEndpoint('/api/access/packs', () => {
  checkStatus()
  return [{ id: 1, key: 'fake', name: 'Paquet factice', users: server.users }]
})
registerEndpoint('/api/access/users/search', {
  method: 'POST',
  handler: async (event) => {
    checkStatus()
    server.calls.push(await readBody(event))
    return { users: [MEMBER, CANDIDATE], hasMore: true }
  },
})
registerEndpoint('/api/access/packs/1/users', {
  method: 'POST',
  handler: async (event) => {
    checkStatus()
    server.calls.push(await readBody(event))
    server.users = [MEMBER, CANDIDATE]
    return { success: true }
  },
})
registerEndpoint('/api/access/packs/1/users/2', {
  method: 'DELETE',
  handler: () => {
    server.calls.push('revoke')
    server.users = []
    return { success: true }
  },
})
registerEndpoint('/api/account/permissions', () => {
  server.calls.push('permissions')
  return { canManageAccess: server.canManageAccess }
})

mockNuxtImport('useUserSession', () => () => ({
  loggedIn: ref(true),
  user: ref({ id: 1, name: 'Compte', avatar: null }),
  clear: async () => {},
  // Called by the session plugin: without it, the next plugins, i18n included, would not be installed.
  fetch: async () => {},
}))

const mounted: { unmount: () => void }[] = []
beforeEach(() => {
  Object.assign(server, { status: 200, users: [MEMBER], calls: [], canManageAccess: true })
})
afterEach(() => mounted.splice(0).forEach(wrapper => wrapper.unmount()))

const mountPage = async () => {
  const wrapper = await mountSuspended(AdminPage)
  mounted.push(wrapper)
  return wrapper
}

const searchCandidate = async (wrapper: Awaited<ReturnType<typeof mountPage>>) => {
  await wrapper.find('input').setValue('elodie')
  await wrapper.find('form').trigger('submit')
  await vi.waitFor(() => expect(wrapper.findAll('[data-test="search-result"]')).toHaveLength(2))
}

describe('page /admin', () => {
  it('cherche un compte, l\'ajoute, et signale celui qui a déjà accès', async () => {
    const wrapper = await mountPage()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="member"]')).toHaveLength(1))

    await searchCandidate(wrapper)
    const [member, candidate] = wrapper.findAll('[data-test="search-result"]')
    expect(member!.text()).toContain('A déjà accès')
    expect(member!.find('button').exists()).toBe(false)
    for (const text of ['Élodie', 'elodie@example.test', 'Discord', 'n° 3']) expect(candidate!.text()).toContain(text)
    expect(wrapper.text()).toContain('Seuls les 20 premiers')

    expect(candidate!.find('button').attributes('aria-label')).toBe('Donner l\'accès à Élodie (Discord, compte n° 3)')
    await candidate!.find('button').trigger('click')
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="member"]')).toHaveLength(2))
    expect(server.calls).toEqual([{ query: 'elodie' }, { userId: 3 }])
  })

  it('ne retire un accès qu\'après confirmation', async () => {
    const wrapper = await mountPage()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="member"]')).toHaveLength(1))

    await wrapper.find('[data-test="member"] button').trigger('click')
    const getConfirm = () => document.body.querySelector<HTMLButtonElement>('[data-test="confirm-revoke"]')
    await vi.waitFor(() => expect(getConfirm()).not.toBeNull())
    expect(server.calls).toEqual([])

    getConfirm()!.click()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="member"]')).toHaveLength(0))
    expect(server.calls).toEqual(['revoke'])
  })

  it.each([
    [401, 'Ta session a expiré'],
    [403, 'réservée aux admins'],
    [500, 'Impossible de lire les accès'],
  ])('explique un refus ou une erreur du serveur (%i)', async (status, message) => {
    server.status = status
    const wrapper = await mountPage()
    await vi.waitFor(() => expect(wrapper.text()).toContain(message))
    expect(wrapper.text()).not.toContain('Paquet factice')
  })

  it('efface les comptes affichés quand le rôle est retiré pendant la session', async () => {
    const wrapper = await mountPage()
    await vi.waitFor(() => expect(wrapper.findAll('[data-test="member"]')).toHaveLength(1))
    await searchCandidate(wrapper)

    server.status = 403
    await wrapper.findAll('[data-test="search-result"]')[1]!.find('button').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('réservée aux admins'))
    expect(wrapper.text()).not.toContain('elodie@example.test')
    expect(wrapper.text()).not.toContain('Membre')
  })
})

describe('lien vers /admin', () => {
  it.each([[true, 1], [false, 0]])('selon le rôle renvoyé par le serveur (%s)', async (canManageAccess, count) => {
    server.canManageAccess = canManageAccess
    const wrapper = await mountSuspended(AppUserMenu)
    mounted.push(wrapper)
    await vi.waitFor(() => expect(server.calls).toEqual(['permissions']))
    // Leaves time for the response, so that a missing link is not just a late one.
    await new Promise(resolve => setTimeout(resolve, 50))

    await wrapper.find('button').trigger('click')
    await vi.waitFor(() => expect(document.body.textContent).toContain('Déconnexion'))
    expect(document.body.querySelectorAll('a[href="/admin"]')).toHaveLength(count)
  })
})
