import { isExtendedRequested, requestedRuleset } from '~~/server/utils/catalogRequest'
import { db } from '~~/server/utils/db'
import { getRequestPackIds, loadPrivateSpells } from '~~/server/utils/privateCatalog'
import { parseRouteId } from '~~/server/utils/routeId'

export default defineEventHandler(async (event) => {
  const { classId, subclassId, backgroundId, unlisted } = getQuery(event) as Record<string, string | undefined>
  return await loadPrivateSpells(db, {
    classId: parseRouteId(classId),
    subclassId: parseRouteId(subclassId),
    backgroundId: parseRouteId(backgroundId),
    isUnlisted: unlisted === '1',
    ruleset: requestedRuleset(event),
    extended: isExtendedRequested(event),
    packIds: getRequestPackIds(event),
  })
})
