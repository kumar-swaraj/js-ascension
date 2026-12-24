// Commits and pushes the database, so progress can be pulled on another Mac: `npm run save`.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = 'data/game.db';
const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'inherit' });

if (!existsSync(new URL(`../${file}`, import.meta.url))) throw new Error('No database yet: run `npm run dev` and play first.');
// Refuse before touching anything: two Macs' databases cannot be merged.
git('fetch', '--quiet');
const behind = execFileSync('git', ['rev-list', '--count', 'HEAD..@{u}'], { cwd: root, encoding: 'utf8' }).trim();
if (behind !== '0') {
  console.error('GitHub has newer commits. Stop the game, run `git restore data/game.db` and `git pull`, start the game and sign in (this sends newer progress from the browser), then save again.');
  process.exit(1);
}

const db = new DatabaseSync(fileURLToPath(new URL(`../${file}`, import.meta.url)));
// Sign-ins stay on this Mac, and VACUUM drops the remains of deleted rows.
db.exec('PRAGMA busy_timeout = 3000; DELETE FROM sessions; VACUUM');
db.close();

git('add', '--', file);
try {
  git('diff', '--cached', '--quiet', '--', file);
  console.log('No new progress to save.');
} catch {
  git('commit', '-m', 'data: save progress', '--', file);
}
git('push');
