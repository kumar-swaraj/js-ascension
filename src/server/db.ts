// Accounts, sessions, saves and sign-in attempts, in Postgres: Neon when DATABASE_URL is set,
// otherwise PGlite (Postgres inside this process) for local play and tests.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { and, eq, gt, lte, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { attachDatabasePool } from '@vercel/functions';
import pg from 'pg';
import { checkPassword, hashPassword, type Account } from './accounts.ts';
import { loginAttempts, saves, sessions, users } from './schema.ts';

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const migrationsFolder = () => join(/* turbopackIgnore: true */ process.cwd(), 'drizzle');
const named = (username: string) => sql`lower(${users.username}) = lower(${username})`;

export type User = { id: string; username: string };

function createStore(db: PgDatabase<PgQueryResultHKT>, close: () => Promise<void>) {
  // Checked when no account matches, so a wrong name takes as long as a wrong password.
  const decoy = hashPassword(randomUUID());

  return {
    close,

    // Makes the table match the list. A removed account can no longer sign in, but its progress is kept.
    syncAccounts: (accounts: Account[]) =>
      db.transaction(async (tx) => {
        const rows = await tx.select().from(users);
        const byName = new Map(rows.map((r) => [r.username.toLowerCase(), r]));
        for (const { username, password } of accounts) {
          const row = byName.get(username.toLowerCase());
          byName.delete(username.toLowerCase());
          if (!row) {
            await tx.insert(users).values({ id: randomUUID(), username, passwordHash: hashPassword(password) });
          } else if (!row.passwordHash || !checkPassword(password, row.passwordHash)) {
            await tx.update(users).set({ passwordHash: hashPassword(password) }).where(eq(users.id, row.id));
            await tx.delete(sessions).where(eq(sessions.userId, row.id));
          }
        }
        for (const row of byName.values()) {
          await tx.update(users).set({ passwordHash: null }).where(eq(users.id, row.id));
          await tx.delete(sessions).where(eq(sessions.userId, row.id));
        }
      }),

    async activeUsernames(): Promise<string[]> {
      const rows = await db.select().from(users);
      return rows.filter((r) => r.passwordHash).map((r) => r.username);
    },

    // For `npm run db:import`: adds the account if the name is new, and never changes an existing one.
    async importUser(user: User & { passwordHash: string | null }): Promise<string> {
      const [found] = await db.select({ id: users.id }).from(users).where(named(user.username));
      if (found) return found.id;
      await db.insert(users).values(user);
      return user.id;
    },

    async verifyLogin(username: string, password: string): Promise<User | null> {
      const [row] = await db.select().from(users).where(named(username));
      const ok = checkPassword(password, row?.passwordHash ?? decoy);
      return row?.passwordHash && ok ? { id: row.id, username: row.username } : null;
    },

    async createSession(userId: string, now = Date.now()) {
      const token = randomBytes(32).toString('base64url');
      await db.delete(sessions).where(lte(sessions.expiresAt, now));
      await db.insert(sessions).values({ tokenHash: digest(token), userId, expiresAt: now + SESSION_MS });
      return { token, maxAge: SESSION_MS / 1000 };
    },

    async userFor(token: string, now = Date.now()): Promise<User | null> {
      const [row] = await db
        .select({ id: users.id, username: users.username })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, digest(token)), gt(sessions.expiresAt, now)));
      return row ?? null;
    },

    async endSession(token: string) {
      await db.delete(sessions).where(eq(sessions.tokenHash, digest(token)));
    },

    async getSave(userId: string): Promise<Record<string, unknown> | null> {
      const [row] = await db.select({ data: saves.data }).from(saves).where(eq(saves.userId, userId));
      return row?.data ?? null;
    },

    // A save older than the stored one (a stale tab) is ignored.
    async putSave(userId: string, data: object, savedAt: number): Promise<boolean> {
      const value = { data: data as Record<string, unknown>, savedAt };
      const stored = await db
        .insert(saves)
        .values({ userId, ...value })
        .onConflictDoUpdate({ target: saves.userId, set: value, setWhere: sql`excluded.saved_at >= ${saves.savedAt}` })
        .returning({ userId: saves.userId });
      return stored.length > 0;
    },

    // Counts one sign-in attempt and returns how many this key has made in its window. One statement,
    // so parallel requests cannot all read the same count.
    async countAttempt(key: string, windowMs: number, now = Date.now()): Promise<number> {
      const expired = sql`${loginAttempts.resetAt} <= ${now}`;
      const [row] = await db
        .insert(loginAttempts)
        .values({ key, count: 1, resetAt: now + windowMs })
        .onConflictDoUpdate({
          target: loginAttempts.key,
          set: {
            count: sql`case when ${expired} then 1 else ${loginAttempts.count} + 1 end`,
            resetAt: sql`case when ${expired} then ${now + windowMs}::bigint else ${loginAttempts.resetAt} end`,
          },
        })
        .returning({ count: loginAttempts.count });
      return row!.count;
    },
    async refundAttempt(key: string) {
      await db.update(loginAttempts).set({ count: sql`greatest(${loginAttempts.count} - 1, 0)` }).where(eq(loginAttempts.key, key));
    },
    async pruneAttempts(now = Date.now()) {
      await db.delete(loginAttempts).where(lte(loginAttempts.resetAt, now));
    },
  };
}

export type Store = ReturnType<typeof createStore>;

function pool(url: string, max: number) {
  const clients = new pg.Pool({ connectionString: url, max, idleTimeoutMillis: 5000 });
  // Without a listener, a dropped idle connection ends the process.
  clients.on('error', (e: Error & { code?: string }) => console.error('Database connection:', e.code ?? e.name));
  return clients;
}

// PGlite loses writes when two processes open one folder, so the folder is claimed by process id.
function lock(dir: string): () => void {
  const file = `${dir}.lock`;
  const holder = () => Number(readFileSync(/* turbopackIgnore: true */ file, 'utf8'));
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'EPERM';
    }
  };
  if (existsSync(/* turbopackIgnore: true */ file)) {
    const pid = holder();
    if (pid && pid !== process.pid && alive(pid)) throw new Error(`The local database is in use (process ${pid}). Stop the game first; if it is not running, delete ${file}.`);
    rmSync(/* turbopackIgnore: true */ file);
  }
  writeFileSync(/* turbopackIgnore: true */ file, String(process.pid), { flag: 'wx' });
  return () => {
    if (existsSync(/* turbopackIgnore: true */ file) && holder() === process.pid) rmSync(/* turbopackIgnore: true */ file);
  };
}

export function openRemote(url: string): Store {
  const clients = pool(url, 5);
  // Lets a Vercel function close idle connections before it is suspended.
  attachDatabasePool(clients);
  return createStore(drizzlePg(clients), () => clients.end());
}

// In memory when no folder is given. PGlite is a development dependency, so it is loaded only here.
export async function openLocal(dir?: string): Promise<Store> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { migrate } = await import('drizzle-orm/pglite/migrator');
  if (dir) mkdirSync(dirname(/* turbopackIgnore: true */ dir), { recursive: true });
  const release = dir ? lock(dir) : () => {};
  const client = await PGlite.create(dir);
  const close = async () => {
    await client.close();
    release();
  };
  const db = drizzle(client);
  try {
    await migrate(db, { migrationsFolder: migrationsFolder() });
  } catch (e) {
    await close();
    throw e;
  }
  return createStore(db, close);
}

export async function migrateRemote(url: string) {
  const clients = pool(url, 1);
  try {
    await migratePg(drizzlePg(clients), { migrationsFolder: migrationsFolder() });
  } finally {
    await clients.end();
  }
}
