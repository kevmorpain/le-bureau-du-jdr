import type { H3Event } from 'h3'
import { requireRouteId } from '~~/server/utils/routeId'

// Strict : un segment non entier (`abc`, `12abc`) n'est pas reconnu par `knCharacterIdFromPath`, donc
// sans contrôle de propriété ; il ne doit jamais atteindre une requête par id. Nitro décode le chemin
// avant les middlewares (vérifié sous Node et workerd) : `%31` est contrôlé comme `1`.
export const requireKnCharacterId = (event: H3Event): number => requireRouteId(event, 'id')
