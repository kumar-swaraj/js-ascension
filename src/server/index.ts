// The one database connection of a running server.
import { join } from 'node:path';
import { readAccounts } from './accounts.ts';
import { createApi } from './api.ts';
import { openLocal, openRemote, type Store } from './db.ts';

const hosted = !!process.env.VERCEL;

// Setup mistakes are safe to print (no query values), and without the message they cannot be fixed.
const explain = (e: unknown) => {
  console.error('Database setup:', (e as Error).message);
  throw e;
};

async function open(): Promise<Store> {
  if (process.env.DATABASE_URL) return openRemote(process.env.DATABASE_URL);
  if (hosted) explain(new Error('DATABASE_URL is not set'));
  const root = process.cwd();
  const store = await openLocal(process.env.JSA_DB || join(/* turbopackIgnore: true */ root, 'data/pglite')).catch(explain);
  // With no accounts file (a fresh clone) the accounts already in the database stay as they are.
  let accounts;
  try {
    accounts = readAccounts(process.env.JSA_ENV_DIR || root);
  } catch (e) {
    await store.close();
    return explain(e);
  }
  if (accounts.length) await store.syncAccounts(accounts);
  else console.warn('No .env.local: using the accounts in the database. For an empty database, run `npm run accounts`.');
  return store;
}

// Kept on globalThis: route files and hot reloads must not open the local database twice.
const shared = globalThis as typeof globalThis & { jsaStore?: Promise<Store> };
const getStore = () =>
  (shared.jsaStore ??= open().catch((e: unknown) => {
    shared.jsaStore = undefined;
    throw e;
  }));

export const api = createApi(getStore, { hosted });
