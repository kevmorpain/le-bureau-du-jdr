// Explicit import (instead of the Nuxt auto-import) so that it can be tested outside Nuxt.
import { listQueuedCharacterIds } from './offlineQueue'

export const BUILDER_DRAFT_KEY = 'character-builder-state'

const LAST_ACCOUNT_KEY = 'last-account-id'
const SHEET_COPY_RE = /^char:(\d+):(?:syncQueue|snapshot:.+)$/

const getParkedPrefix = (userId: number): string => `account:${userId}:`

const listKeys = (): string[] =>
  Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key): key is string => key !== null)

export function readLastAccount(): number | null {
  try {
    const id = Number(localStorage.getItem(LAST_ACCOUNT_KEY))
    return Number.isInteger(id) && id > 0 ? id : null
  } catch {
    return null // storage blocked by the browser: nothing is kept either
  }
}

// The new key is longer: when the storage is full, the copy stays where it was, so that no change is lost.
function moveItem(from: string, to: string): void {
  const value = localStorage.getItem(from)!
  localStorage.removeItem(from)
  try {
    localStorage.setItem(to, value)
  } catch {
    localStorage.setItem(from, value)
  }
}

/**
 * Removes what another account could read: the draft and the copies of the sheets. A sheet with changes that were not
 * sent yet is set aside instead, out of reach of the app until this account comes back.
 */
export function leaveAccount(userId: number): void {
  const pendingIds = new Set(listQueuedCharacterIds())
  for (const key of listKeys()) {
    const sheetId = SHEET_COPY_RE.exec(key)?.[1]
    if (sheetId === undefined) continue
    if (pendingIds.has(Number(sheetId))) moveItem(key, getParkedPrefix(userId) + key)
    else localStorage.removeItem(key)
  }
  localStorage.removeItem(BUILDER_DRAFT_KEY)
  localStorage.removeItem(LAST_ACCOUNT_KEY)
}

/** Gives back to the account what was set aside when it left. */
export function enterAccount(userId: number): void {
  const prefix = getParkedPrefix(userId)
  for (const key of listKeys()) {
    if (key.startsWith(prefix)) moveItem(key, key.slice(prefix.length))
  }
  localStorage.setItem(LAST_ACCOUNT_KEY, String(userId))
}

/** Responses and pages that the service worker keeps for the account. */
export async function clearAccountCaches(): Promise<void> {
  if (typeof caches === 'undefined') return
  await Promise.all([caches.delete('api-character'), caches.delete('pages')])
}

/** Returns `true` when the data of another account was on this device. */
export async function switchAccount(userId: number): Promise<boolean> {
  const lastId = readLastAccount()
  if (lastId === userId) return false
  if (lastId !== null) {
    leaveAccount(lastId)
    await clearAccountCaches()
  }
  enterAccount(userId)
  return lastId !== null
}
