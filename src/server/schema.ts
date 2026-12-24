// The Postgres tables. After a change: `npm run db:generate`, then `npm run db:migrate`.
import { sql } from 'drizzle-orm';
import { bigint, integer, json, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    // Null once the account is removed from the list: it cannot sign in, but its progress is kept.
    passwordHash: text('password_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_username_lower').on(sql`lower(${t.username})`)],
);

const userId = () => text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' });

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: userId(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
});

export const saves = pgTable('saves', {
  userId: userId().primaryKey(),
  // `json`, not `jsonb`: a save comes back exactly as it was written, key order included.
  data: json('data').$type<Record<string, unknown>>().notNull(),
  savedAt: bigint('saved_at', { mode: 'number' }).notNull(),
});

export const loginAttempts = pgTable('login_attempts', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  resetAt: bigint('reset_at', { mode: 'number' }).notNull(),
});
