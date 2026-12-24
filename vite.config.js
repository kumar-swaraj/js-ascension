import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { openDb } from './server/db.js';
import { createApi } from './server/api.js';
import { parseAccounts } from './server/accounts.js';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

// The database starts with the server: `npm run dev` is all there is to run.
// JSA_ variables are read here only; Vite never sends them to the browser.
const gameDb = (mode) => {
  const mount = (server) => {
    const env = loadEnv(mode, process.env.JSA_ENV_DIR ?? here('.'), 'JSA_');
    const accounts = parseAccounts(env);
    const db = openDb(env.JSA_DB ?? here('./data/game.db'));
    // With no accounts file (a fresh clone) the accounts already in the database stay as they are.
    if (accounts.length) db.syncAccounts(accounts);
    else server.config.logger.warn('No .env.local: using the accounts in the database. For an empty database, run `npm run accounts`.');
    server.middlewares.use('/api', createApi(db));
  };
  return { name: 'game-db', configureServer: mount, configurePreviewServer: mount };
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), gameDb(mode)],
  server: {
    port: 5180,
    strictPort: true,
    // Never serve the database or the accounts file.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '*.db', '*.db-*'] },
  },
}));
