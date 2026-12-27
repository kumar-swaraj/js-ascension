// Copies accounts and progress from the old SQLite file (data/game.db) into the new database:
// `npm run db:import`. Safe to run twice: existing accounts are kept and an older save never wins.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseSave } from '../src/game/save.ts';
import { openLocal, openRemote } from '../src/server/db.ts';
import { announce, localDir, remoteUrl, root } from './db-env.ts';

const file = resolve(root, process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? join('data', 'game.db'));
if (!existsSync(file)) throw new Error(`No database at ${file}`);

const old = new DatabaseSync(file, { readOnly: true });
const rows = old.prepare('SELECT u.id, u.username, u.password_hash, s.data FROM users u LEFT JOIN saves s ON s.user_id = u.id').all() as
  { id: string; username: string; password_hash: string | null; data: string | null }[];
old.close();
if (!announce()) process.exit(0);

const store = remoteUrl ? openRemote(remoteUrl) : await openLocal(localDir);
try {
  for (const row of rows) {
    // Old passwords may be short, so they never reach a hosted database: `npm run accounts:sync` sets new ones.
    const id = await store.importUser({ id: row.id, username: row.username, passwordHash: remoteUrl ? null : row.password_hash });
    if (id !== row.id) console.warn(`${row.username}: already exists with another id, so progress kept only in a browser will not be found.`);
    if (!row.data) continue;
    const save = parseSave(row.data);
    const stored = await store.importSave(id, save, save.savedAt);
    console.log(`${row.username}: ${stored ? 'progress copied' : 'kept the newer progress already there'}`);
  }
  console.log(`Done: ${rows.length} accounts read.`);
  if (remoteUrl) console.log('Now run `npm run accounts:sync -- --hosted` to set the passwords.');
} finally {
  await store.close();
}
