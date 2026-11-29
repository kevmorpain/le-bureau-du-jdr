import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import contentPacks from './content_packs'
import users from './users'

const contentPackUsers = sqliteTable(
  'content_pack_users',
  {
    packId: integer('pack_id').notNull().references(() => contentPacks.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').$defaultFn(() => new Date().toISOString()),
  },
  table => [
    primaryKey({ columns: [table.packId, table.userId] }),
    index('content_pack_users_user_id_idx').on(table.userId),
  ],
)

export default contentPackUsers
