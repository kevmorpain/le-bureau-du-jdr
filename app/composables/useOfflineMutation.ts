import { toValue, type MaybeRefOrGetter } from 'vue'
import { getRequestOptions, readQueue, type MutationRequest } from '~/utils/offlineQueue'

type MutateArgs = MutationRequest & {
  endpoint: string
  // Ops « remplacement complet » (fiche entière, tableau de slots) : seule la dernière est gardée.
  dedupeKey?: string
  label?: string
  // Never queued: the server may refuse it later, and one refusal stops the whole queue of the sheet.
  requiresConnection?: boolean
  // Appelé avec la réponse serveur quand la mutation passe en direct (en ligne, sans backlog).
  // Sert à réconcilier (ex. id d'une entrée d'inventaire créée).
  onServerResponse?: (res: unknown) => void
}

export class ConnectionRequiredError extends Error {}

/**
 * En ligne et sans file en attente → requête directe ; sinon (hors-ligne, ou backlog à respecter) →
 * enfile pour rejeu. Les erreurs serveur réelles (validation, 4xx) ne sont PAS enfilées : elles ne
 * réussiraient jamais au rejeu. L'update optimiste de l'état local reste à la charge de l'appelant.
 */
export function useOfflineMutation(characterId: MaybeRefOrGetter<number>) {
  const { enqueue, online } = useOfflineSync()

  async function offlineMutate(args: MutateArgs): Promise<'sent' | 'queued'> {
    const id = toValue(characterId)
    const hasBacklog = readQueue(id).length > 0
    if (args.requiresConnection && (!online.value || hasBacklog)) throw new ConnectionRequiredError()

    if (online.value && !hasBacklog) {
      try {
        const res = await $fetch(args.endpoint, getRequestOptions(args))
        args.onServerResponse?.(res)
        return 'sent'
      } catch (err) {
        // ofetch : une `response` présente = le serveur a répondu (erreur métier) → ne pas enfiler.
        if ((err as { response?: unknown })?.response) throw err
        if (args.requiresConnection) throw new ConnectionRequiredError()
        // Sinon = échec réseau → on bascule sur la file.
      }
    }

    enqueue({
      characterId: id,
      endpoint: args.endpoint,
      method: args.method,
      body: args.body,
      query: args.query,
      dedupeKey: args.dedupeKey,
      label: args.label,
      baseVersion: getBaseVersion(id),
    })
    return 'queued'
  }

  return { offlineMutate }
}
