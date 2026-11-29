import type { H3Event } from 'h3'

// Digits only: `Number()` also reads `0x1`, `1.0` or `+1`, which the path checks of the middlewares do not recognize.
export function parseRouteId(raw: string | undefined): number | null {
  if (raw === undefined || !/^\d+$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) ? id : null
}

export function requireRouteId(event: H3Event, name: string): number {
  const id = parseRouteId(getRouterParam(event, name))
  if (id === null) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  return id
}
