// Creates or updates the tables in the hosted database: `npm run db:migrate`.
// The local database does this by itself when it opens.
import { migrateRemote } from '../src/server/db.ts';
import { announce, remoteUrl } from './db-env.ts';

if (!remoteUrl) {
  console.log('No DATABASE_URL: the local database updates itself when the game starts.');
} else if (announce()) {
  await migrateRemote(remoteUrl);
  console.log('The database is up to date.');
}
