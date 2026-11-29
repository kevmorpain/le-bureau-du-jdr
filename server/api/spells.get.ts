import { db } from '~~/server/utils/db'
import { loadSpells } from '~~/server/utils/catalogSources'
import { isExtendedRequested, requestedRuleset } from '~~/server/utils/catalogRequest'
import { parseRouteId } from '~~/server/utils/routeId'

export default defineEventHandler(async (event) => {
  const { className, subclassId } = getQuery(event) as { className?: string, subclassId?: string }
  return await loadSpells(db, {
    className,
    subclassId: parseRouteId(subclassId),
    ruleset: requestedRuleset(event),
    extended: isExtendedRequested(event),
  })
})
