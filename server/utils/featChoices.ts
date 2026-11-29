import { buildCatalog } from '~~/server/utils/catalog'
import type { PackIds } from '~~/server/utils/contentPacks'
import type { Db } from '~~/server/utils/db'
import { isReplaceableEveryLevel } from '~~/shared/rules/featurePicks'
import { resolveChoices, type ResolvedChoice } from '~~/shared/rules/resolve'

interface FeatChoiceContext {
  newFeatId: number | null
  heldIds: readonly number[]
  isImprovementLevel: boolean
  classLevels: Record<number, number>
  subclassIds: number[]
  packIds: PackIds
}

/** Choices of the feat taken at this level, and those of the older ones whose option may now be replaced. */
export async function getFeatChoices(db: Db, ctx: FeatChoiceContext): Promise<ResolvedChoice[]> {
  const { newFeatId, heldIds, classLevels, subclassIds, packIds } = ctx
  const featIds = [...(newFeatId === null ? [] : [newFeatId]), ...(ctx.isImprovementLevel ? heldIds : [])]
  if (!featIds.length) return []
  const catalog = await buildCatalog(db, { classIds: [], speciesIds: [], lineageIds: [], backgroundIds: [], featIds, packIds })
  const { choices } = resolveChoices({
    classLevels, subclassIds, featIds, featureIds: [...heldIds, ...featIds], ignorePrerequisites: true,
  }, catalog)
  return choices.flatMap((choice) => {
    if (choice.ownerFeatId === undefined) return []
    if (choice.ownerFeatId === newFeatId) return [choice]
    return choice.replaceable && isReplaceableEveryLevel(choice) ? [{ ...choice, count: 0, remaining: 0 }] : []
  })
}
