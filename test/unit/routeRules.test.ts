import { describe, it, expect, vi } from 'vitest'

// Comme le loader de Nuxt (@nuxt/kit), qui expose `defineNuxtConfig` en global identité.
vi.stubGlobal('defineNuxtConfig', (config: unknown) => config)
const { default: config } = await import('../../nuxt.config')

describe('routeRules', () => {
  it('/characters/new est rendue côté client : le brouillon du builder est lu en localStorage à l\'init de useState', () => {
    expect(config.routeRules?.['/characters/new']).toEqual({ ssr: false })
  })

  it('the level-up page is rendered by the client: the service worker would keep the catalog in its HTML', () => {
    expect(config.routeRules?.['/characters/*/level-up']).toEqual({ ssr: false })
  })

  it('the service worker keeps no response of the private catalog, nor the items that a sheet does not have', () => {
    const { runtimeCaching } = (config as { pwa: { workbox: { runtimeCaching: { urlPattern: (context: object) => boolean }[] } } }).pwa.workbox
    const isCached = (path: string) => runtimeCaching
      .some(({ urlPattern }) => urlPattern({ request: { mode: 'cors' }, url: new URL(path, 'https://example.test') }))
    for (const path of [
      '/api/private-catalog/classes', '/api/private-catalog/spells?classId=1', '/api/private-catalog/species/1',
      '/api/character_sheets/1/point-stores/2', '/api/account/permissions', '/api/_auth/session',
    ]) expect(isCached(path), path).toBe(false)
    // Controls: these stay available offline.
    for (const path of ['/api/catalog/classes', '/api/spells', '/api/items', '/api/character_sheets/1', '/api/character_sheets/1/spells']) {
      expect(isCached(path), path).toBe(true)
    }
    expect(Object.keys(config.routeRules ?? {}).filter(rule => rule.includes('private'))).toEqual([])
  })

  it('/admin est rendue côté client, et le service worker ne garde aucune réponse de /api/access : les emails restent hors des caches', () => {
    expect(config.routeRules?.['/admin']).toEqual({ ssr: false })

    const url = new URL('https://example.test/api/access/packs')
    const rules = (config as { pwa: { workbox: { runtimeCaching: { urlPattern: (context: object) => boolean }[] } } }).pwa.workbox.runtimeCaching
    expect(rules.length).toBeGreaterThan(0)
    for (const { urlPattern } of rules) expect(urlPattern({ request: { mode: 'cors' }, url })).toBe(false)
  })
})
