// Makes the database's accounts match .env.local: `npm run accounts:sync`.
import { readAccounts } from '../src/server/accounts.ts';
import { openLocal, openRemote } from '../src/server/db.ts';
import { announce, localDir, remoteUrl, root } from './db-env.ts';

// A hosted sign-in page is open to anyone, so its passwords must be long.
const accounts = readAccounts(process.env.JSA_ENV_DIR || root, remoteUrl ? 14 : 8);
if (!accounts.length) throw new Error('No accounts in .env.local; nothing changed.');

const store = remoteUrl ? openRemote(remoteUrl) : await openLocal(localDir);
try {
  const write = announce();
  const wanted = new Set(accounts.map((a) => a.username.toLowerCase()));
  const dropped = (await store.activeUsernames()).filter((name) => !wanted.has(name.toLowerCase()));
  if (dropped.length) console.log(`Not in .env.local, so sign-in is turned off for: ${dropped.join(', ')}`);
  if (write) {
    await store.syncAccounts(accounts);
    console.log(`Synced ${accounts.length} accounts.`);
  }
} finally {
  await store.close();
}
