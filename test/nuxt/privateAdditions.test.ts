import { beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, getQuery, readBody } from 'h3'
import { clearNuxtState } from '#app'
import { useItemCatalogSearch } from '../../app/composables/character/useItemCatalog'
import { useContentAccess } from '../../app/composables/useContentAccess'
import { ConnectionRequiredError, useOfflineMutation } from '../../app/composables/useOfflineMutation'
import { enqueueMutation, readQueue } from '../../app/utils/offlineQueue'

// Made-up content only: the real one never enters the repository.

const SHEET_ID = 9501
const URL = `/api/character_sheets/${SHEET_ID}/private-test`
const ARGS = { endpoint: URL, method: 'PUT' as const, body: { id: 1 } }

let hasPrivateContent: boolean
let isRefused: boolean
const requests: string[] = []
const received: unknown[] = []

registerEndpoint('/api/account/permissions', () => ({ canManageAccess: false, hasPrivateContent }))
registerEndpoint('/api/items', (event) => {
  requests.push(`public:${getQuery(event).type ?? ''}`)
  return [{ id: 1, name: 'Objet public', itemType: 'tool' }]
})
registerEndpoint('/api/private-catalog/items', (event) => {
  requests.push(`private:${getQuery(event).type ?? ''}`)
  return [{ id: 2, name: 'Objet factice', itemType: 'tool', packId: 9 }]
})
registerEndpoint(URL, {
  method: 'PUT',
  handler: async (event) => {
    if (isRefused) throw createError({ statusCode: 404 })
    received.push(await readBody(event))
    return { ok: true }
  },
})

const runInSetup = async <T>(setup: () => T): Promise<T> => {
  let result!: T
  await mountSuspended(defineComponent({
    setup() {
      result = setup()
      return () => h('div')
    },
  }))
  return result
}

beforeEach(() => {
  localStorage.clear()
  clearNuxtState(['content-access', 'content-access-status'])
  hasPrivateContent = true
  isRefused = false
  requests.length = 0
  received.length = 0
})

describe('items to add', () => {
  it('are private only where it is asked, and only with the access', async () => {
    const search = await runInSetup(() => useItemCatalogSearch({ hasPrivateItems: true }))
    await search.fetchItems()
    search.typeFilter.value = 'tool'
    await search.fetchItems()
    expect(search.items.value).toMatchObject([{ name: 'Objet factice', packId: 9 }])

    // Read again each time: the access may be gone since.
    hasPrivateContent = false
    await search.fetchItems()
    expect(search.items.value).toMatchObject([{ name: 'Objet public' }])
    expect(requests).toEqual(['private:', 'private:tool', 'public:tool'])
  })

  it('stay public by default, even when the account has private content', async () => {
    await useContentAccess().loadAccess()
    const search = await runInSetup(() => useItemCatalogSearch())
    await search.fetchItems()
    expect(requests).toEqual(['public:'])
  })
})

describe('additions that need a connection', () => {
  it('are sent at once, or refused, but never queued', async () => {
    const { offlineMutate } = await runInSetup(() => useOfflineMutation(SHEET_ID))
    expect(await offlineMutate({ ...ARGS, requiresConnection: true })).toBe('sent')
    expect(received).toEqual([{ id: 1 }])

    isRefused = true
    await expect(offlineMutate({ ...ARGS, requiresConnection: true })).rejects.toMatchObject({ statusCode: 404 })
    expect(readQueue(SHEET_ID)).toEqual([])

    enqueueMutation({ id: 'pending', ts: 1, characterId: SHEET_ID, endpoint: URL, method: 'PUT' })
    await expect(offlineMutate({ ...ARGS, requiresConnection: true })).rejects.toBeInstanceOf(ConnectionRequiredError)
    expect(readQueue(SHEET_ID).map(op => op.id)).toEqual(['pending'])
  })

  it('are not queued either when the network fails, unlike the others', async () => {
    const { offlineMutate } = await runInSetup(() => useOfflineMutation(SHEET_ID))
    const original = globalThis.$fetch
    globalThis.$fetch = (() => Promise.reject(new TypeError('network'))) as unknown as typeof $fetch
    try {
      await expect(offlineMutate({ ...ARGS, requiresConnection: true })).rejects.toBeInstanceOf(ConnectionRequiredError)
      expect(readQueue(SHEET_ID)).toEqual([])
      expect(await offlineMutate(ARGS)).toBe('queued')
    } finally {
      globalThis.$fetch = original
    }
  })
})
