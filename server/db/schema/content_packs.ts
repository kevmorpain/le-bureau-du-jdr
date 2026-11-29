import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// Private content: a row carrying a `pack_id` is only served to the users of that pack; without one, it is public.
const contentPacks = sqliteTable('content_packs', {
  id: integer().primaryKey().notNull(),
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  createdAt: text('created_at').$defaultFn(() => new Date().toISOString()),
  updatedAt: text('updated_at'),
})

export default contentPacks
