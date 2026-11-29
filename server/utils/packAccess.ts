import { and, asc, eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { Db } from '~~/server/utils/db'
import { MAX_USER_SEARCH_RESULTS, type AccessPack, type AccessUser, type UserSearchResult } from '~~/shared/utils/packAccess'
import { matchesSearch } from '~~/shared/utils/search'

const ACCESS_API_RE = /^\/api\/access(?:\/|$|\?)/

export const isAccessApiPath = (path: string): boolean => ACCESS_API_RE.test(path)

/** Read on each call, never from the 30-day session: a removed role applies to the next request. */
export async function canUserManageAccess(db: Db, userId: number): Promise<boolean> {
  const [row] = await db
    .select({ isAdmin: schema.users.isAdmin })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1)
  return row?.isAdmin ?? false
}

const ACCESS_USER_COLUMNS = {
  id: schema.users.id,
  name: schema.users.name,
  avatar: schema.users.avatar,
  provider: schema.users.provider,
  email: schema.users.email,
}

export async function listAccessPacks(db: Db): Promise<AccessPack[]> {
  const packs = await db
    .select({ id: schema.contentPacks.id, key: schema.contentPacks.key, name: schema.contentPacks.name })
    .from(schema.contentPacks)
    .orderBy(asc(schema.contentPacks.name), asc(schema.contentPacks.id))
  const members = await db
    .select({ packId: schema.contentPackUsers.packId, user: ACCESS_USER_COLUMNS })
    .from(schema.contentPackUsers)
    .innerJoin(schema.users, eq(schema.users.id, schema.contentPackUsers.userId))
    .orderBy(asc(schema.users.name), asc(schema.users.id))

  return packs.map(pack => ({ ...pack, users: members.filter(m => m.packId === pack.id).map(m => m.user) }))
}

// Filtered here because LIKE is accent-sensitive: each search reads every account.
export async function searchUsers(db: Db, query: string): Promise<UserSearchResult> {
  const users: AccessUser[] = await db
    .select(ACCESS_USER_COLUMNS)
    .from(schema.users)
    .orderBy(asc(schema.users.name), asc(schema.users.id))
  const matches = users.filter(user => matchesSearch(user.name, query) || matchesSearch(user.email ?? '', query))
  return { users: matches.slice(0, MAX_USER_SEARCH_RESULTS), hasMore: matches.length > MAX_USER_SEARCH_RESULTS }
}

export type GrantError = 'unknownPack' | 'unknownUser'

export async function grantPackAccess(db: Db, packId: number, userId: number): Promise<GrantError | null> {
  const [pack] = await db.select({ id: schema.contentPacks.id }).from(schema.contentPacks).where(eq(schema.contentPacks.id, packId))
  if (!pack) return 'unknownPack'
  const [user] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId))
  if (!user) return 'unknownUser'

  await db.insert(schema.contentPackUsers).values({ packId, userId }).onConflictDoNothing()
  return null
}

export async function revokePackAccess(db: Db, packId: number, userId: number): Promise<void> {
  await db
    .delete(schema.contentPackUsers)
    .where(and(eq(schema.contentPackUsers.packId, packId), eq(schema.contentPackUsers.userId, userId)))
}
