import { createError, readRawBody, setResponseHeader, setResponseStatus, type H3Event } from 'h3'
import { z } from 'zod'
import type { LoadResult, PreviewResult } from '~~/server/utils/contentPackLoader'
import { requireSeedSecret } from '~~/server/utils/seedSecret'

const MAX_BODY_BYTES = 5_000_000

const requestSchema = z.object({
  payload: z.unknown(),
  digest: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  createPack: z.boolean().optional(),
  allowRemovals: z.boolean().optional(),
}).strict()

type PackRequest = z.infer<typeof requestSchema>

const HTTP_STATUS: Record<(LoadResult | PreviewResult)['status'], number> = {
  ready: 200,
  loaded: 200,
  unchanged: 200,
  invalid: 422,
  conflict: 409,
  missingPack: 409,
  removalsNotAllowed: 409,
  inUse: 409,
  failed: 500,
}

async function readPackRequest(event: H3Event): Promise<PackRequest> {
  const body = await readRawBody(event) ?? ''
  if (new TextEncoder().encode(body).length > MAX_BODY_BYTES) throw createError({ statusCode: 413, statusMessage: 'Content pack too large' })
  try {
    return requestSchema.parse(JSON.parse(body))
  } catch {
    // The original error quotes the body.
    throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  }
}

/**
 * Nitro logs an unexpected error, and the ones of the database quote the SQL and its parameters: the content would reach
 * the logs. Neither the error nor its cause goes further.
 */
export async function handlePackRequest<T extends LoadResult | PreviewResult>(
  event: H3Event,
  run: (request: PackRequest) => Promise<T>,
): Promise<T> {
  requireSeedSecret(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const request = await readPackRequest(event)
  try {
    const result = await run(request)
    setResponseStatus(event, HTTP_STATUS[result.status])
    return result
  } catch {
    setResponseStatus(event, HTTP_STATUS.failed)
    return { status: 'failed' } as T
  }
}
