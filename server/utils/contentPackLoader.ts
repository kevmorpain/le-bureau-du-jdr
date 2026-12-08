import { canonicalJson, planContentPack, resolveContent, type PackChanges, type PackPlan } from '~~/server/utils/contentPackPlan'
import { loadPack, loadPackState, loadPublicContent } from '~~/server/utils/contentPackState'
import { countSheetsUsing, type RemovableKind } from '~~/server/utils/contentPackUsage'
import type { Db } from '~~/server/utils/db'
import { parseContentPack, type PackIssue } from '~~/shared/content-packs/pack'

export interface PackPreview {
  pack: { key: string, revision: number }
  changes: PackChanges
  hasChanges: boolean
  /** Removed rows and choices: they need `allowRemovals`. */
  removals: number
  /** Removed rows, or objects a feature no longer creates, that sheets still use: the load is refused. */
  inUse: { kind: RemovableKind, key: string, sheets: number }[]
  /** Identifies this preview: the pack, its revision, the files and the changes. */
  digest: string
}

export interface LoadOptions {
  digest: string
  createPack: boolean
  allowRemovals: boolean
}

type Invalid = { status: 'invalid', issues: PackIssue[] }
export type PreviewResult = Invalid | { status: 'ready', preview: PackPreview }
export type LoadResult
  = | Invalid
    | { status: 'loaded' | 'unchanged', preview: PackPreview }
    | { status: 'conflict' | 'missingPack' | 'removalsNotAllowed' | 'inUse', preview: PackPreview }
    | { status: 'failed' }

async function getDigest(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(value)))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function prepare(db: Db, payload: unknown): Promise<Invalid | { status: 'ready', preview: PackPreview, plan: PackPlan }> {
  const parsed = parseContentPack(payload)
  if ('issues' in parsed) return { status: 'invalid', issues: parsed.issues }

  const publicContent = await loadPublicContent(db)
  const resolved = resolveContent(parsed.pack.content, publicContent)
  if ('issues' in resolved) return { status: 'invalid', issues: resolved.issues }

  const state = await loadPackState(db, parsed.pack.pack.key)
  const planned = planContentPack(parsed.pack, resolved.desired, state, publicContent)
  if ('issues' in planned) return { status: 'invalid', issues: planned.issues }

  const { plan } = planned
  const inUse: PackPreview['inUse'] = []
  for (const { kind, ids, labels } of plan.removedIds) {
    for (const [id, sheets] of await countSheetsUsing(db, kind, ids)) inUse.push({ kind, key: labels.get(id)!, sheets })
  }

  const summary = {
    pack: { key: parsed.pack.pack.key, revision: state.pack?.revision ?? 0 },
    changes: plan.changes,
    hasChanges: plan.hasChanges,
    // Nothing is deleted for `storeItems`: the change of the feature shows it.
    removals: plan.removedIds.reduce((sum, { kind, ids }) => sum + (kind === 'storeItems' ? 0 : ids.length), 0),
    inUse,
  }
  const digest = await getDigest({ summary, packId: state.pack?.id, payload: parsed.pack })
  return { status: 'ready', plan, preview: { ...summary, digest } }
}

/** What the first statement of the batch checks. A whole new preview could pass the 50 queries of the Free plan. */
async function hasConflict(db: Db, { pack }: PackPreview, { removedIds }: PackPlan): Promise<boolean> {
  if (((await loadPack(db, pack.key))?.revision ?? 0) !== pack.revision) return true
  for (const { kind, ids } of removedIds) {
    if ((await countSheetsUsing(db, kind, ids)).size) return true
  }
  return false
}

/** Checks the pack and says what loading it would change, without writing anything. */
export async function previewContentPack(db: Db, payload: unknown): Promise<PreviewResult> {
  const prepared = await prepare(db, payload)
  return prepared.status === 'invalid' ? prepared : { status: 'ready', preview: prepared.preview }
}

/** Loads the pack, or nothing at all: everything is in one atomic batch. */
export async function loadContentPack(db: Db, payload: unknown, options: LoadOptions): Promise<LoadResult> {
  const prepared = await prepare(db, payload)
  if (prepared.status === 'invalid') return prepared
  const { preview, plan } = prepared

  if (preview.digest !== options.digest) return { status: 'conflict', preview }
  if (!preview.hasChanges) return { status: 'unchanged', preview }
  if (preview.changes.isNewPack && !options.createPack) return { status: 'missingPack', preview }
  if (preview.removals > 0 && !options.allowRemovals) return { status: 'removalsNotAllowed', preview }
  if (preview.inUse.length) return { status: 'inUse', preview }

  try {
    // `.batch()` only exists on the d1 and libsql drivers, not on the type they share.
    await (db as unknown as { batch: (statements: unknown[]) => Promise<unknown> }).batch(plan.getStatements(db))
  } catch {
    // The error quotes the SQL and its parameters, hence the content: it goes neither to the response nor to the logs.
    return await hasConflict(db, preview, plan) ? { status: 'conflict', preview } : { status: 'failed' }
  }
  return { status: 'loaded', preview }
}
