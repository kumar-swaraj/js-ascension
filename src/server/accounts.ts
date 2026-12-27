// Accounts come from .env.local as JSA_ACCOUNT_<n>=username,password. There is no sign-up.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

export type Account = { username: string; password: string };

// Plain letters only: JavaScript and Postgres lowercase other alphabets differently, which would let a
// look-alike name slip past the attempt limits.
export const USERNAME = /^[a-z0-9_-]+$/i;

// The account that may invite people. Migration 0001 marks an existing one; the sync marks a new one.
export const OWNER = 'kratos';

export function parseAccounts(env: Record<string, string | undefined>, minLength = 8): Account[] {
  const seen = new Set<string>();
  return Object.keys(env)
    .filter((key) => /^JSA_ACCOUNT_\d+$/.test(key))
    .sort()
    .map((key) => {
      const [name = '', ...rest] = (env[key] ?? '').split(',');
      const username = name.trim();
      const password = rest.join(',');
      if (username && !USERNAME.test(username)) throw new Error(`${key}: a username may use only letters, digits, _ and -`);
      if (!username || password.length < minLength) {
        throw new Error(`${key} must be username,password with a password of at least ${minLength} characters`);
      }
      if (seen.has(username.toLowerCase())) throw new Error(`${key} repeats the username ${username}`);
      seen.add(username.toLowerCase());
      return { username, password };
    });
}

// The accounts in <dir>/.env.local; none when there is no such file.
export function readAccounts(dir: string, minLength?: number): Account[] {
  let text: string;
  try {
    text = readFileSync(join(/* turbopackIgnore: true */ dir, '.env.local'), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  return parseAccounts(parseEnv(text) as Record<string, string>, minLength);
}

export function hashPassword(password: string, salt: Buffer = randomBytes(16)): string {
  return `${salt.toString('hex')}:${scryptSync(password, salt, 32).toString('hex')}`;
}

export function checkPassword(password: string, stored: string): boolean {
  const [salt = '', hash = ''] = stored.split(':');
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
}
