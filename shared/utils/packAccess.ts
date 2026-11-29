import { z } from 'zod'
import type { AuthProvider } from '~~/server/db/schema/users'
import { normalizeSearch } from './search'

export const MIN_USER_SEARCH_LENGTH = 2
export const MAX_USER_SEARCH_RESULTS = 20

// Counted after normalization: combining marks alone would match every account.
export const isUserSearchLongEnough = (query: string): boolean => normalizeSearch(query).length >= MIN_USER_SEARCH_LENGTH

export const userSearchSchema = z.object({
  query: z.string().max(100).refine(isUserSearchLongEnough),
}).strict()

// By id only: an email would open the pack to whoever signs up with it later.
export const grantPackAccessSchema = z.object({
  userId: z.number().int().positive().safe(),
}).strict()

export interface AccessUser {
  id: number
  name: string
  avatar: string | null
  provider: AuthProvider
  email: string | null
}

export interface AccessPack {
  id: number
  key: string
  name: string
  users: AccessUser[]
}

export interface UserSearchResult {
  users: AccessUser[]
  hasMore: boolean
}
