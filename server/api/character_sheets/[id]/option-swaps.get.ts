import { db } from '~~/server/utils/db'
import { loadOptionSwaps } from '~~/server/utils/optionSwap'
import { requireRouteId } from '~~/server/utils/routeId'

export default defineEventHandler(event => loadOptionSwaps(db, requireRouteId(event, 'id')))
