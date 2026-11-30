import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILDER_DRAFT_KEY, enterAccount, leaveAccount, readLastAccount, switchAccount } from '../../app/utils/accountStorage'
import { listQueuedCharacterIds, readSnapshot } from '../../app/utils/offlineQueue'

class LocalStorageMock {
  private store = new Map<string, string>()
  maxKeyLength = Infinity
  get length() { return this.store.size }
  getItem(k: string) { return this.store.get(k) ?? null }
  setItem(k: string, v: string) {
    if (k.length > this.maxKeyLength) throw new Error('QuotaExceededError')
    this.store.set(k, String(v))
  }

  removeItem(k: string) { this.store.delete(k) }
  key(i: number) { return [...this.store.keys()][i] ?? null }
  dump() { return Object.fromEntries(this.store) }
}

const FIRST = 7
const SECOND = 8
const SYNCED_SHEET = 1
const PENDING_SHEET = 2
const QUEUE = JSON.stringify([{ id: 'op', characterId: PENDING_SHEET }])

let storage: LocalStorageMock
let deletedCaches: string[]

beforeEach(() => {
  storage = new LocalStorageMock()
  deletedCaches = []
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('caches', { delete: async (name: string) => deletedCaches.push(name) })
  storage.setItem('last-account-id', String(FIRST))
  storage.setItem(`char:${SYNCED_SHEET}:snapshot:base`, '"synced"')
  storage.setItem(`char:${SYNCED_SHEET}:syncQueue`, '[]')
  storage.setItem(`char:${SYNCED_SHEET}:initiative`, '12')
  storage.setItem(`char:${PENDING_SHEET}:snapshot:sheet`, '"pending"')
  storage.setItem(`char:${PENDING_SHEET}:syncQueue`, QUEUE)
  storage.setItem(BUILDER_DRAFT_KEY, '{"name":"Brouillon"}')
})

afterEach(() => vi.unstubAllGlobals())

describe('data of an account on the device', () => {
  it('is removed when another account opens a session, caches included', async () => {
    expect(await switchAccount(SECOND)).toBe(true)
    expect(deletedCaches.sort()).toEqual(['api-character', 'pages'])
    expect(readLastAccount()).toBe(SECOND)
    expect(storage.getItem(BUILDER_DRAFT_KEY)).toBeNull()
    expect(storage.getItem(`char:${SYNCED_SHEET}:snapshot:base`)).toBeNull()
    // The state of an encounter is not a copy of the sheet.
    expect(storage.getItem(`char:${SYNCED_SHEET}:initiative`)).toBe('12')
  })

  it('keeps the changes that were not sent, which the other account can neither read nor send', async () => {
    await switchAccount(SECOND)
    expect(listQueuedCharacterIds()).toEqual([])
    expect(readSnapshot(PENDING_SHEET)).toBeNull()

    await switchAccount(FIRST)
    expect(listQueuedCharacterIds()).toEqual([PENDING_SHEET])
    expect(readSnapshot(PENDING_SHEET)).toBe('pending')
    expect(Object.keys(storage.dump()).filter(key => key.startsWith('account:'))).toEqual([])
  })

  it('does not mix the changes of two accounts', async () => {
    await switchAccount(SECOND)
    storage.setItem('char:3:syncQueue', JSON.stringify([{ id: 'other', characterId: 3 }]))
    await switchAccount(FIRST)
    expect(listQueuedCharacterIds()).toEqual([PENDING_SHEET])
    await switchAccount(SECOND)
    expect(listQueuedCharacterIds()).toEqual([3])
  })

  it('stays for the same account, and for the first one known', async () => {
    const before = storage.dump()
    expect(await switchAccount(FIRST)).toBe(false)
    expect(storage.dump()).toEqual(before)

    storage.removeItem('last-account-id')
    expect(await switchAccount(SECOND)).toBe(false)
    expect(deletedCaches).toEqual([])
    expect(readSnapshot(PENDING_SHEET)).toBe('pending')
    expect(readLastAccount()).toBe(SECOND)
  })

  it('comes back after a logout, for this account only', () => {
    leaveAccount(FIRST)
    expect(readLastAccount()).toBeNull()
    enterAccount(SECOND)
    expect(listQueuedCharacterIds()).toEqual([])
    leaveAccount(SECOND)
    enterAccount(FIRST)
    expect(listQueuedCharacterIds()).toEqual([PENDING_SHEET])
  })

  it('never loses a change when the storage is full', () => {
    storage.maxKeyLength = `char:${PENDING_SHEET}:snapshot:sheet`.length
    leaveAccount(FIRST)
    expect(storage.getItem(`char:${PENDING_SHEET}:syncQueue`)).toBe(QUEUE)
  })

  it('reads no account when the browser blocks the storage', () => {
    vi.stubGlobal('localStorage', { getItem: () => {
      throw new Error('SecurityError')
    } })
    expect(readLastAccount()).toBeNull()
  })
})
