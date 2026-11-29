import { describe, it, expect, vi } from 'vitest'

// Comme le loader de Nuxt (@nuxt/kit), qui expose `defineNuxtConfig` en global identité.
vi.stubGlobal('defineNuxtConfig', (config: unknown) => config)
const { default: config } = await import('../../nuxt.config')

describe('routeRules', () => {
  it('/characters/new est rendue côté client : le brouillon du builder est lu en localStorage à l\'init de useState', () => {
    expect(config.routeRules?.['/characters/new']).toEqual({ ssr: false })
  })

  it('/admin est rendue côté client, et le service worker ne garde aucune réponse de /api/access : les emails restent hors des caches', () => {
    expect(config.routeRules?.['/admin']).toEqual({ ssr: false })

    const url = new URL('https://example.test/api/access/packs')
    const rules = (config as { pwa: { workbox: { runtimeCaching: { urlPattern: (context: object) => boolean }[] } } }).pwa.workbox.runtimeCaching
    expect(rules.length).toBeGreaterThan(0)
    for (const { urlPattern } of rules) expect(urlPattern({ request: { mode: 'cors' }, url })).toBe(false)
  })
})
