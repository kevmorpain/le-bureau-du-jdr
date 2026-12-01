type Fetch = typeof globalThis.$fetch

// Client only: on the server, they would be shared between users.
const sharedReads = new Map<string, Promise<unknown>>()
let readerCount = 0

const fetchShared = ((request: string, options: { signal?: AbortSignal, query?: object } = {}) => {
  // The signal only belongs to the reader that asks first: the others still wait for the answer.
  const { signal: _signal, ...sharedOptions } = options
  const key = JSON.stringify([request, sharedOptions.query])
  const current = sharedReads.get(key)
  if (current) return current

  const read: Promise<unknown> = $fetch(request, sharedOptions).finally(() => {
    if (sharedReads.get(key) === read) sharedReads.delete(key)
  })
  sharedReads.set(key, read)
  return read
}) as Fetch

/**
 * Fetch options of a list of the catalog: the components that ask for it at the same time share one request. Only for
 * a list that the app never refreshes after a write: a refresh would join a read that may predate it.
 *
 * Not `dedupe: 'defer'`: when all the readers of a key are replaced at once during a read, Nuxt makes the new ones wait
 * for it, but writes its answer for the old ones only, and the new ones stay empty.
 */
export function useSharedRequest(): { $fetch: Fetch } {
  if (import.meta.server) return { $fetch: useRequestFetch() as Fetch }

  // Once they have all left, a later visit must not wait for a stuck request.
  readerCount++
  onScopeDispose(() => {
    if (--readerCount === 0) sharedReads.clear()
  })
  return { $fetch: fetchShared }
}
