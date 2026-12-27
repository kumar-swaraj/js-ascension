// Accounts, sessions, saves and sign-in attempts, in Postgres: Neon when DATABASE_URL is set,
// otherwise PGlite (Postgres inside this process) for local play and tests.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { and, asc, desc, eq, exists, gt, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { attachDatabasePool } from '@vercel/functions';
import pg from 'pg';
import { checkPassword, hashPassword, OWNER, type Account } from './accounts.ts';
import { GRACE_MS, retryAt } from './trial.ts';
import { invites, loginAttempts, realmAccess, saves, sessions, trialAttempts, users } from './schema.ts';
import type { Access } from '../game/types.ts';

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
export const INVITE_MS = 3 * 24 * 60 * 60 * 1000;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const migrationsFolder = () => join(/* turbopackIgnore: true */ process.cwd(), 'drizzle');
const named = (username: string) => sql`lower(${users.username}) = lower(${username})`;

export type User = { id: string; username: string; owner: boolean };

// Thrown inside a transaction to undo it when the username is already used.
class NameTaken extends Error {}

function createStore(db: PgDatabase<PgQueryResultHKT>, close: () => Promise<void>) {
  // Checked when no account matches, so a wrong name takes as long as a wrong password.
  const decoy = hashPassword(randomUUID());

  // An invite works while it is unused and unexpired, and its maker is still an owner who can sign in.
  const openInvite = (tokenHash: string, now: number) =>
    and(
      eq(invites.tokenHash, tokenHash),
      isNull(invites.usedAt),
      gt(invites.expiresAt, now),
      exists(db.select({ one: sql`1` }).from(users).where(and(eq(users.id, invites.createdBy), eq(users.role, 'owner'), isNotNull(users.passwordHash)))),
    );

  async function createSession(userId: string, now = Date.now(), on: PgDatabase<PgQueryResultHKT> = db) {
    const token = randomBytes(32).toString('base64url');
    await on.delete(sessions).where(lte(sessions.expiresAt, now));
    await on.insert(sessions).values({ tokenHash: digest(token), userId, expiresAt: now + SESSION_MS });
    return { token, maxAge: SESSION_MS / 1000 };
  }

  async function verifyRow(username: string, password: string) {
    const [row] = await db.select().from(users).where(named(username));
    const ok = checkPassword(password, row?.passwordHash ?? decoy);
    return row?.passwordHash && ok ? { user: { id: row.id, username: row.username, owner: row.role === 'owner' }, passwordHash: row.passwordHash } : null;
  }

  return {
    close,

    // Applies the list to the accounts that came from it. A password is taken again only when its line
    // changes, so one changed in the game stays. A removed account can no longer sign in, but its progress
    // is kept. Invited accounts are not on the list and are left alone.
    syncAccounts: (accounts: Account[]) =>
      db.transaction(async (tx) => {
        const rows = await tx.select().from(users);
        const byName = new Map(rows.map((r) => [r.username.toLowerCase(), r]));
        for (const { username, password } of accounts) {
          const name = username.toLowerCase();
          const row = byName.get(name);
          byName.delete(name);
          if (!row) {
            await tx.insert(users).values({
              id: randomUUID(),
              username,
              passwordHash: hashPassword(password),
              envHash: hashPassword(password),
              role: name === OWNER ? 'owner' : 'member',
            });
            continue;
          }
          if (name === OWNER && row.role !== 'owner') await tx.update(users).set({ role: 'owner' }).where(eq(users.id, row.id));
          if (row.passwordHash && row.envHash && checkPassword(password, row.envHash)) continue;
          // Nothing recorded yet (an account from before this was tracked): the same password keeps its sessions.
          const same = !!row.passwordHash && !row.envHash && checkPassword(password, row.passwordHash);
          await tx.update(users).set({ envHash: hashPassword(password), ...(same ? {} : { passwordHash: hashPassword(password) }) }).where(eq(users.id, row.id));
          if (!same) await tx.delete(sessions).where(eq(sessions.userId, row.id));
        }
        for (const row of byName.values()) {
          if (row.envHash === null) continue;
          await tx.update(users).set({ passwordHash: null, envHash: '' }).where(eq(users.id, row.id));
          await tx.delete(sessions).where(eq(sessions.userId, row.id));
        }
      }),

    // The accounts from the list that can sign in now.
    async listedUsernames(): Promise<string[]> {
      const rows = await db.select().from(users).where(and(isNotNull(users.passwordHash), isNotNull(users.envHash)));
      return rows.map((r) => r.username);
    },

    // For `npm run db:import`: adds the account if the name is new, and never changes an existing one.
    async importUser(user: { id: string; username: string; passwordHash: string | null }): Promise<string> {
      const [found] = await db.select({ id: users.id }).from(users).where(named(user.username));
      if (found) return found.id;
      // Old accounts came from the list, so the list keeps managing them.
      await db.insert(users).values({ ...user, envHash: '' });
      return user.id;
    },

    async verifyLogin(username: string, password: string): Promise<User | null> {
      return (await verifyRow(username, password))?.user ?? null;
    },

    createSession: (userId: string, now = Date.now()) => createSession(userId, now),

    // Checks the password and opens a session. The row is locked and read again, so a sign-in that
    // overlaps a password change cannot leave a session opened with the old password.
    async signIn(username: string, password: string) {
      const found = await verifyRow(username, password);
      if (!found) return null;
      return db.transaction(async (tx) => {
        const [row] = await tx.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, found.user.id)).for('share');
        if (row?.passwordHash !== found.passwordHash) return null;
        return { user: found.user, ...(await createSession(found.user.id, Date.now(), tx)) };
      });
    },

    async userFor(token: string, now = Date.now()): Promise<User | null> {
      const [row] = await db
        .select({ id: users.id, username: users.username, role: users.role })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, digest(token)), gt(sessions.expiresAt, now)));
      return row ? { id: row.id, username: row.username, owner: row.role === 'owner' } : null;
    },

    async endSession(token: string) {
      await db.delete(sessions).where(eq(sessions.tokenHash, digest(token)));
    },

    // Null when the current password is wrong. Every session ends, the caller's too, and a new one is
    // returned for the caller, so a token copied before the change is worth nothing after it.
    async changePassword(userId: string, current: string, next: string) {
      const [row] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, userId));
      const old = row?.passwordHash;
      if (!old || !checkPassword(current, old)) return null;
      return db.transaction(async (tx) => {
        // Only if nobody else changed it in the meantime.
        const changed = await tx
          .update(users)
          // For a listed account not synced since it was tracked, the old hash is the file's password:
          // record it, so the first sync does not undo this change.
          .set({ passwordHash: hashPassword(next), envHash: sql`case when ${users.envHash} = '' then ${users.passwordHash} else ${users.envHash} end` })
          .where(and(eq(users.id, userId), eq(users.passwordHash, old)))
          .returning({ id: users.id });
        if (!changed.length) return null;
        await tx.delete(sessions).where(eq(sessions.userId, userId));
        return createSession(userId, Date.now(), tx);
      });
    },

    // The token is returned here and nowhere else: the table holds only its hash, which is also its id.
    async createInvite(createdBy: string, now = Date.now()) {
      const token = randomBytes(32).toString('base64url');
      const id = digest(token);
      const expiresAt = now + INVITE_MS;
      await db.delete(invites).where(and(isNull(invites.usedAt), lte(invites.expiresAt, now)));
      await db.insert(invites).values({ tokenHash: id, createdBy, createdAt: new Date(now), expiresAt });
      return { token, id, createdAt: now, expiresAt };
    },

    async listInvites(createdBy: string, now = Date.now()) {
      const rows = await db
        .select({ id: invites.tokenHash, createdAt: invites.createdAt, expiresAt: invites.expiresAt })
        .from(invites)
        .where(and(eq(invites.createdBy, createdBy), isNull(invites.usedAt), gt(invites.expiresAt, now)))
        .orderBy(desc(invites.createdAt), desc(invites.tokenHash));
      return rows.map((r) => ({ ...r, createdAt: r.createdAt.getTime() }));
    },

    // False when there was nothing left to revoke: used, expired, or already gone.
    async revokeInvite(createdBy: string, id: string, now = Date.now()): Promise<boolean> {
      const gone = await db
        .delete(invites)
        .where(and(eq(invites.tokenHash, id), eq(invites.createdBy, createdBy), isNull(invites.usedAt), gt(invites.expiresAt, now)))
        .returning({ id: invites.tokenHash });
      return gone.length > 0;
    },

    async inviteIsOpen(token: string, now = Date.now()): Promise<boolean> {
      const rows = await db.select({ id: invites.tokenHash }).from(invites).where(openInvite(digest(token), now));
      return rows.length > 0;
    },

    // Spends the invite, creates the account and signs it in together: the update lets one request through,
    // a taken name undoes it so the invite can be used again, and a failure never leaves half of it.
    async acceptInvite(token: string, username: string, password: string, now = Date.now()) {
      const tokenHash = digest(token);
      // Checked first, so a made-up token costs no password hashing.
      if (!(await db.select({ id: invites.tokenHash }).from(invites).where(openInvite(tokenHash, now))).length) return 'gone' as const;
      const user = { id: randomUUID(), username };
      const passwordHash = hashPassword(password);
      try {
        return await db.transaction(async (tx) => {
          const claimed = await tx.update(invites).set({ usedAt: now }).where(openInvite(tokenHash, now)).returning({ id: invites.tokenHash });
          if (!claimed.length) return 'gone' as const;
          const added = await tx.insert(users).values({ ...user, passwordHash }).onConflictDoNothing().returning({ id: users.id });
          if (!added.length) throw new NameTaken();
          await tx.update(invites).set({ usedBy: user.id }).where(eq(invites.tokenHash, tokenHash));
          return { user: { ...user, owner: false }, ...(await createSession(user.id, Date.now(), tx)) };
        });
      } catch (e) {
        if (e instanceof NameTaken) return 'taken' as const;
        throw e;
      }
    },

    async getSave(userId: string): Promise<Record<string, unknown> | null> {
      const [row] = await db.select({ data: saves.data }).from(saves).where(eq(saves.userId, userId));
      return row?.data ?? null;
    },

    // The save with the revision a browser has to name when it writes.
    async readSave(userId: string) {
      const [row] = await db
        .select({ data: saves.data, revision: saves.revision, writeId: saves.writeId })
        .from(saves)
        .where(eq(saves.userId, userId));
      return row ? { save: row.data, revision: row.revision, writeId: row.writeId } : { save: null, revision: 0, writeId: null };
    },

    // Stores a save built on revision `base` and returns the new revision, or null when something else has been
    // written since. One statement, so two writes built on the same revision cannot both get in. The second
    // way in is for a browser whose own write arrived but whose answer it has not seen (lost, or still on its
    // way as the page closes): it names the old revision, and is let through only while the row is still its
    // write. Either way an older save never replaces a newer one: code from before revisions writes rows
    // without counting them, and must not be undone by a browser that did not see it.
    async putSave(userId: string, data: object, savedAt: number, base: number, writeId: string): Promise<number | null> {
      const value = { data: data as Record<string, unknown>, savedAt, writeId };
      const [row] = await db
        .insert(saves)
        .values({ userId, revision: 1, ...value })
        .onConflictDoUpdate({
          target: saves.userId,
          set: { ...value, revision: sql`${saves.revision} + 1` },
          setWhere: and(sql`excluded.saved_at >= ${saves.savedAt}`, or(eq(saves.revision, base), eq(saves.writeId, writeId))),
        })
        .returning({ revision: saves.revision });
      return row?.revision ?? null;
    },

    // For `npm run db:import`, which has no revision to name: an older save is ignored.
    async importSave(userId: string, data: object, savedAt: number): Promise<boolean> {
      const value = { data: data as Record<string, unknown>, savedAt, writeId: null };
      const stored = await db
        .insert(saves)
        .values({ userId, revision: 1, ...value })
        .onConflictDoUpdate({ target: saves.userId, set: { ...value, revision: sql`${saves.revision} + 1` }, setWhere: sql`excluded.saved_at >= ${saves.savedAt}` })
        .returning({ userId: saves.userId });
      return stored.length > 0;
    },

    async realmsHeld(userId: string): Promise<string[]> {
      const rows = await db.select({ realm: realmAccess.realmId }).from(realmAccess).where(and(eq(realmAccess.userId, userId), ne(realmAccess.how, 'removed')));
      return rows.map((r) => r.realm);
    },

    // Closed by the owner: no trial opens it again.
    realmRemoved: (userId: string, realmId: string) => removed(db, userId, realmId),

    // Every member who can sign in, with the realms opened for them. Never their progress or rank.
    async listPlayers() {
      const rows = await db
        .select({ id: users.id, username: users.username, realm: realmAccess.realmId, how: realmAccess.how, at: realmAccess.grantedAt })
        .from(users)
        .leftJoin(realmAccess, eq(realmAccess.userId, users.id))
        .where(and(eq(users.role, 'member'), isNotNull(users.passwordHash)))
        .orderBy(asc(sql`lower(${users.username})`));
      const players = new Map<string, { id: string; username: string; realms: { id: string; how: Access; at: number }[] }>();
      for (const row of rows) {
        const player = players.get(row.id) ?? { id: row.id, username: row.username, realms: [] };
        if (row.realm) player.realms.push({ id: row.realm, how: row.how!, at: row.at! });
        players.set(row.id, player);
      }
      return [...players.values()];
    },

    // False when there is no such member. Granting what is already held changes nothing.
    async grantRealm(userId: string, realmId: string, now = Date.now()): Promise<boolean> {
      if (!(await isMember(db, userId))) return false;
      await db
        .insert(realmAccess)
        .values({ userId, realmId, how: 'granted', grantedAt: now })
        .onConflictDoUpdate({ target: [realmAccess.userId, realmAccess.realmId], set: { how: 'granted', grantedAt: now }, setWhere: eq(realmAccess.how, 'removed') });
      return true;
    },

    // The row stays, marked, so that the realm cannot be won back by trial until it is granted again.
    async revokeRealm(userId: string, realmId: string, now = Date.now()): Promise<boolean> {
      if (!(await isMember(db, userId))) return false;
      await db
        .insert(realmAccess)
        .values({ userId, realmId, how: 'removed', grantedAt: now })
        .onConflictDoUpdate({ target: [realmAccess.userId, realmAccess.realmId], set: { how: 'removed', grantedAt: now } });
      return true;
    },

    // The newest attempt at a realm: it decides whether another may start.
    lastTrial: (userId: string, realmId: string) => lastTrial(db, userId, realmId),

    // The running attempt, a new one, or when the next may start. The player's row is locked for the length of
    // it, so requests sent together cannot each draw their own questions.
    startTrial(userId: string, realmId: string, pick: () => string[], ms: number, now = Date.now()) {
      return db.transaction(async (tx) => {
        await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
        // Time ran out on an attempt nobody submitted: it is a fail, dated when the time ran out.
        await tx
          .update(trialAttempts)
          .set({ finishedAt: sql`${trialAttempts.expiresAt}`, passed: false })
          .where(and(eq(trialAttempts.userId, userId), isNull(trialAttempts.finishedAt), lt(trialAttempts.expiresAt, now - GRACE_MS)));
        const last = await lastTrial(tx, userId, realmId);
        if (last && last.finishedAt === null) return { id: last.id, questionIds: last.questionIds, expiresAt: last.expiresAt };
        const until = retryAt(last, now);
        if (until) return { retryAt: until };
        const attempt = { id: randomUUID(), questionIds: pick(), expiresAt: now + ms };
        await tx.insert(trialAttempts).values({ userId, realmId, ...attempt });
        return attempt;
      });
    },

    // Closes the attempt and, on a pass, opens the realm, together. 'gone' when it is not this player's running
    // attempt, so only the first submission counts.
    finishTrial(userId: string, attemptId: string, grade: (questionIds: string[]) => boolean, now = Date.now()) {
      return db.transaction(async (tx) => {
        const [attempt] = await tx
          .update(trialAttempts)
          .set({ finishedAt: sql`least(${now}::bigint, ${trialAttempts.expiresAt})`, passed: false })
          .where(and(eq(trialAttempts.id, attemptId), eq(trialAttempts.userId, userId), isNull(trialAttempts.finishedAt)))
          .returning();
        if (!attempt) return 'gone' as const;
        if (now > attempt.expiresAt + GRACE_MS) return 'late' as const;
        const passed = grade(attempt.questionIds);
        if (passed) {
          await tx.update(trialAttempts).set({ passed }).where(eq(trialAttempts.id, attemptId));
          await tx.insert(realmAccess).values({ userId, realmId: attempt.realmId, how: 'trial', grantedAt: now }).onConflictDoNothing();
          // Removed while the trial ran: the removal stands.
          if (await removed(tx, userId, attempt.realmId)) return 'removed' as const;
        }
        return { passed, realmId: attempt.realmId };
      });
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

async function isMember(on: PgDatabase<PgQueryResultHKT>, userId: string) {
  const rows = await on.select({ id: users.id }).from(users).where(and(eq(users.id, userId), eq(users.role, 'member')));
  return rows.length > 0;
}

async function removed(on: PgDatabase<PgQueryResultHKT>, userId: string, realmId: string) {
  const rows = await on
    .select({ realm: realmAccess.realmId })
    .from(realmAccess)
    .where(and(eq(realmAccess.userId, userId), eq(realmAccess.realmId, realmId), eq(realmAccess.how, 'removed')));
  return rows.length > 0;
}

async function lastTrial(on: PgDatabase<PgQueryResultHKT>, userId: string, realmId: string) {
  const [row] = await on
    .select()
    .from(trialAttempts)
    .where(and(eq(trialAttempts.userId, userId), eq(trialAttempts.realmId, realmId)))
    // A running one first, then the one that ended last.
    .orderBy(sql`${trialAttempts.finishedAt} desc nulls first`)
    .limit(1);
  return row ?? null;
}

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

// The migrations this code carries that a database has not run. Only reads.
export async function missingMigrations(read: (query: string) => Promise<{ rows: unknown[] }>): Promise<string[]> {
  const journal = JSON.parse(readFileSync(/* turbopackIgnore: true */ join(migrationsFolder(), 'meta/_journal.json'), 'utf8')) as {
    entries: { tag: string; when: number }[];
  };
  // Where Drizzle's migrator records what it has run; `created_at` is the journal's `when`.
  const [table] = (await read("select to_regclass('drizzle.__drizzle_migrations') is not null as found")).rows as { found: boolean }[];
  const ran = table?.found ? ((await read('select created_at from drizzle.__drizzle_migrations')).rows as { created_at: string | number }[]) : [];
  const done = new Set(ran.map((row) => Number(row.created_at)));
  return journal.entries.filter((entry) => !done.has(entry.when)).map((entry) => entry.tag);
}

// In a read-only transaction, so the server itself refuses any write.
export async function missingRemote(url: string): Promise<string[]> {
  const clients = pool(url, 1);
  try {
    const client = await clients.connect();
    try {
      await client.query('begin read only');
      return await missingMigrations((query) => client.query(query));
    } finally {
      await client.query('rollback').catch(() => {});
      client.release();
    }
  } finally {
    await clients.end();
  }
}

export async function migrateRemote(url: string) {
  const clients = pool(url, 1);
  try {
    await migratePg(drizzlePg(clients), { migrationsFolder: migrationsFolder() });
  } finally {
    await clients.end();
  }
}
