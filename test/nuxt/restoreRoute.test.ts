import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useNuxtApp, useRouter } from '#app'
import restoreRoute from '../../app/middleware/restore-route.global'
import { saveLastRoute } from '../../app/utils/lastRoute'

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateToMock)
mockNuxtImport('isStandaloneDisplay', () => () => true)

describe('reprise de la dernière page au démarrage de l\'app installée', () => {
  let wasHydrating: boolean | undefined

  beforeEach(() => {
    wasHydrating = useNuxtApp().isHydrating
    useNuxtApp().isHydrating = true
    navigateToMock.mockReset()
  })

  afterEach(() => {
    useNuxtApp().isHydrating = wasHydrating
    localStorage.clear()
  })

  const start = () => {
    const home = useRouter().resolve('/')
    return restoreRoute(home as Parameters<typeof restoreRoute>[0], home as Parameters<typeof restoreRoute>[1])
  }

  it('rouvre la fiche, sur la vue quittée', () => {
    saveLastRoute('/characters/12?view=grimoire')
    start()
    expect(navigateToMock).toHaveBeenCalledWith('/characters/12?view=grimoire', { replace: true })
  })

  it('reste à l\'accueil si la page mémorisée n\'existe plus', () => {
    saveLastRoute('/characters/12/nouvelle?view=grimoire')
    start()
    expect(navigateToMock).not.toHaveBeenCalled()
  })
})
