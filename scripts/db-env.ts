// The database a script works on. See pickTarget for where it comes from; a hosted one needs --hosted.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { pickTarget } from '../src/server/target.ts';

export const root = join(import.meta.dirname, '..');
const file = join(root, '.env.local');
const fromFile = existsSync(file) ? (parseEnv(readFileSync(file, 'utf8')) as Record<string, string>) : {};

export const remoteUrl = pickTarget(process.env, fromFile);
export const localDir = process.env.JSA_DB || join(root, 'data/pglite');
export const confirmed = process.argv.includes('--hosted');
process.chdir(root);

// Says where a script is about to write. False when that is a hosted database and --hosted was not given.
export function announce(): boolean {
  if (!remoteUrl) {
    console.log('Target: the local database.');
    return true;
  }
  // The error from a bad URL quotes all of it, password included, so it is replaced.
  if (!URL.canParse(remoteUrl)) throw new Error('DATABASE_URL is not a valid URL');
  const { host, pathname } = new URL(remoteUrl);
  console.log(`Target: hosted database ${pathname.slice(1)} on ${host}`);
  if (!confirmed) console.log('Nothing was written. Run again with `-- --hosted` to write to it.');
  return confirmed;
}
