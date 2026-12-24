// The local database: accounts, sessions and saves in one SQLite file (node:sqlite, built into Node 24).
// The browser only ever talks to the HTTP API, so swapping this file for Postgres (Neon) later is contained.
import { mkdirSync } from 'node:fs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { checkPassword, hashPassword } from './accounts.js';

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const digest = (token) => createHash('sha256').update(token).digest('hex');

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT,
      created_at    TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS saves (
      user_id  TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data     TEXT NOT NULL,
      saved_at INTEGER NOT NULL
    );
  `);
  const endSessions = db.prepare('DELETE FROM sessions WHERE user_id = ?');
  // Checked when no account matches, so a wrong name takes as long as a wrong password.
  const decoy = hashPassword(randomUUID());

  return {
    // Makes the table match the list. A removed account can no longer sign in, but its progress is kept.
    syncAccounts(accounts) {
      const rows = db.prepare('SELECT id, username, password_hash FROM users').all();
      const byName = new Map(rows.map((r) => [r.username.toLowerCase(), r]));
      for (const { username, password } of accounts) {
        const row = byName.get(username.toLowerCase());
        byName.delete(username.toLowerCase());
        if (!row) {
          db.prepare('INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)')
            .run(randomUUID(), username, hashPassword(password), new Date().toISOString());
        } else if (!row.password_hash || !checkPassword(password, row.password_hash)) {
          db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), row.id);
          endSessions.run(row.id);
        }
      }
      for (const row of byName.values()) {
        db.prepare('UPDATE users SET password_hash = NULL WHERE id = ?').run(row.id);
        endSessions.run(row.id);
      }
    },
    verifyLogin(username, password) {
      const row = db.prepare('SELECT id, username, password_hash FROM users WHERE username = ? AND password_hash IS NOT NULL').get(username);
      const ok = checkPassword(password, row?.password_hash ?? decoy);
      return row && ok ? { id: row.id, username: row.username } : null;
    },
    createSession(userId, now = Date.now()) {
      const token = randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(digest(token), userId, now + SESSION_MS);
      return { token, maxAge: SESSION_MS / 1000 };
    },
    userFor(token, now = Date.now()) {
      const row = db.prepare('SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?').get(digest(token), now);
      return row ? { ...row } : null;
    },
    endSession: (token) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(digest(token)),
    getSave(id) {
      const row = db.prepare('SELECT data FROM saves WHERE user_id = ?').get(id);
      return row ? JSON.parse(row.data) : null;
    },
    // A save older than the stored one (a stale tab) is ignored.
    putSave: (id, save) =>
      db.prepare(`
        INSERT INTO saves (user_id, data, saved_at) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, saved_at = excluded.saved_at
        WHERE excluded.saved_at >= saves.saved_at
      `).run(id, JSON.stringify(save), save.savedAt).changes > 0,
    close: () => db.close(),
  };
}
