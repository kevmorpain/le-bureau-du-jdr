import { computed, toValue, watch, type MaybeRefOrGetter } from 'vue'

// Per Nuxt app: on the server, a module-level map would be shared between users.
const sharedReadsByApp = new WeakMap<object, Map<string, Promise<unknown>>>()

function getSharedReads(nuxtApp: object) {
  const sharedReads = sharedReadsByApp.get(nuxtApp) ?? new Map<string, Promise<unknown>>()
  sharedReadsByApp.set(nuxtApp, sharedReads)
  return sharedReads
}

// Sous-ressource `/api/character_sheets/<id>/<resource>` : rien n'est demandé tant que la fiche n'a pas d'id (un
// `useFetch` sur une URL nulle part quand même), et la clé, par fiche et par ressource, est partagée par tous les
// composables qui la lisent.
//
// Every reader that mounts before the data is there runs the handler again, and Nuxt cancels the previous promise but
// not its request: the readers share the read. `dedupe: 'defer'` would also make `refresh` return a read older than
// the write, and leave empty the readers that replace all the others during a read.
export function useSheetResource<T>(sheetId: MaybeRefOrGetter<number | null | undefined>, resource: string, fallback: () => T) {
  const requestFetch = useRequestFetch()
  const sharedReads = getSharedReads(useNuxtApp())
  const key = computed(() => `sheet-${toValue(sheetId) ?? 'none'}-${resource}`)

  const startRead = (readKey: string, id: number) => {
    const forget = () => {
      if (sharedReads.get(readKey) === read) sharedReads.delete(readKey)
    }
    const read: Promise<T> = requestFetch<T>(`/api/character_sheets/${id}/${resource}`).then((data) => {
      // The server runs the handler for every reader, even once the data is there: one read serves the whole render.
      if (import.meta.client) forget()
      return data as T
    }, (error) => {
      forget()
      throw error
    })
    sharedReads.set(readKey, read)
    return read
  }

  // A reader that leaves stops sharing its read: a later visit must not wait for a stuck request, nor get its old data.
  watch(key, (current, _previous, onCleanup) => {
    onCleanup(() => sharedReads.delete(current))
  }, { immediate: true, flush: 'sync' })

  const { data, refresh: runHandler } = useAsyncData(
    key,
    (): Promise<T> => {
      const id = toValue(sheetId)
      if (id == null) return Promise.resolve(fallback())
      return (sharedReads.get(key.value) as Promise<T> | undefined) ?? startRead(key.value, id)
    },
    { default: fallback },
  )

  // Asked for after a write: a read already started may predate it.
  const refresh = () => {
    sharedReads.delete(key.value)
    return runHandler()
  }

  return { data, refresh }
}
