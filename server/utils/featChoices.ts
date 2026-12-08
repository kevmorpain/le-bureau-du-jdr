import { buildCatalog } from '~~/server/utils/catalog'
import type { PackIds } from '~~/server/utils/contentPacks'
import type { Db } from '~~/server/utils/db'
import { featChoicesAtLevelUp, type FeatLevelUp, type ResolvedChoice } from '~~/shared/rules/resolve'

/** Choices of the feat taken at this level, and those of the older ones whose option may now be replaced. */
export async function getFeatChoices(db: Db, { packIds, ...levelUp }: FeatLevelUp & { packIds: PackIds }): Promise<ResolvedChoice[]> {
  const featIds = [...(levelUp.newFeatId === null ? [] : [levelUp.newFeatId]), ...(levelUp.isImprovementLevel ? levelUp.heldIds : [])]
  if (!featIds.length) return []
  const catalog = await buildCatalog(db, { classIds: [], speciesIds: [], lineageIds: [], backgroundIds: [], featIds, packIds })
  return featChoicesAtLevelUp(catalog, levelUp)
}
