type CounterMeta = {
  slotLevelFormula?: unknown
  hideCounter?: boolean
  resource?: string
  pointStore?: unknown
  hitDiceExchange?: unknown
} | null | undefined

// Pact Magic's count is its spell slots, and `hideCounter` marks a count that is information only (invocations known).
// A store counts what it holds, from the window of its pool, and exchanged hit dice are counted by the short rest.
export const hasInformativeCounter = (meta: CounterMeta): boolean =>
  Boolean(meta?.slotLevelFormula) || Boolean(meta?.hideCounter) || Boolean(meta?.pointStore) || Boolean(meta?.hitDiceExchange)

export const hasPoolCounter = (meta: CounterMeta): boolean => Boolean(meta?.resource)

export const isSpellSlotFeature = (meta: CounterMeta): boolean => Boolean(meta?.slotLevelFormula)
