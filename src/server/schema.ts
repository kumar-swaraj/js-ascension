// The Postgres tables. After a change: `npm run db:generate`, then `npm run db:migrate`.
import { sql } from 'drizzle-orm';
import { bigint, boolean, integer, json, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    // Null once the account is removed from the list: it cannot sign in, but its progress is kept.
    passwordHash: text('password_hash'),
    // 'owner' may invite people. Read from here on every request, never from the browser.
    role: text('role').$type<'owner' | 'member'>().notNull().default('member'),
    // For accounts listed in .env.local: a hash of the password last taken from there, '' when it must be
    // taken again. Null for invited accounts, which the sync leaves alone.
    envHash: text('env_hash'),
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
  // Goes up with every write. A write must name the one it was built on, so a device that is behind cannot
  // overwrite a newer one.
  revision: integer('revision').notNull().default(0),
  // Picked by the browser that wrote last, so it can tell its own write when the answer never reached it.
  writeId: text('write_id'),
});

// Realms opened for a player, or closed to one by the owner ('removed'). The first realm is everyone's and the
// owner has all of them: neither needs a row.
export const realmAccess = pgTable(
  'realm_access',
  {
    userId: userId(),
    realmId: text('realm_id').notNull(),
    how: text('how').$type<'trial' | 'granted' | 'removed'>().notNull(),
    grantedAt: bigint('granted_at', { mode: 'number' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.realmId] })],
);

export const trialAttempts = pgTable(
  'trial_attempts',
  {
    id: text('id').primaryKey(),
    userId: userId(),
    realmId: text('realm_id').notNull(),
    questionIds: json('question_ids').$type<string[]>().notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
    // Null while it is running. Set once, so there is one submission per attempt.
    finishedAt: bigint('finished_at', { mode: 'number' }),
    passed: boolean('passed'),
  },
  // One running attempt per player and realm.
  (t) => [uniqueIndex('trial_attempts_running').on(t.userId, t.realmId).where(sql`${t.finishedAt} is null`)],
);

export const loginAttempts = pgTable('login_attempts', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  resetAt: bigint('reset_at', { mode: 'number' }).notNull(),
});

export const invites = pgTable('invites', {
  // Only the hash of the token is kept.
  tokenHash: text('token_hash').primaryKey(),
  createdBy: text('created_by').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  usedAt: bigint('used_at', { mode: 'number' }),
  usedBy: text('used_by').references(() => users.id, { onDelete: 'set null' }),
});
