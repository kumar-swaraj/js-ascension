// Sign-in attempt limits. They live in the database, because hosted functions share no memory.
import { createHash } from 'node:crypto';
import type { Store } from './db.ts';

const MINUTE = 60_000;
const PAIR = 5; // one account from one address, per minute
const ADDRESS = 20; // every account from one address, per minute
const ACCOUNT = 30; // one account from everywhere, per 15 minutes
const INVITE = 10; // invite links opened or used from one address, per minute
const TRIALS = 6; // trials started, and as many submitted, by one account, per minute

// An IPv6 user holds a whole /64, so that is what gets counted.
export function addressGroup(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head = '', tail] = ip.split('%')[0]!.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':')}::/64`;
}

const keyOf = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex');

// Counts the attempt before the password is checked. Returns null when it must be refused, otherwise
// a function that gives the attempt back after a successful sign-in.
export async function takeAttempt(store: Store, username: string, ip: string, now = Date.now()) {
  const name = username.toLowerCase();
  const address = addressGroup(ip);
  const taken: string[] = [];
  const count = (key: string, windowMs: number) => {
    taken.push(key);
    return store.countAttempt(key, windowMs, now);
  };
  await store.pruneAttempts(now);
  if ((await count(keyOf('address', address), MINUTE)) > ADDRESS) return null;
  const pair = await count(keyOf('pair', name, address), MINUTE);
  if (pair > PAIR) return null;
  // Past the account cap each address still gets one try a minute, so the owner is not locked out.
  if ((await count(keyOf('account', name), 15 * MINUTE)) > ACCOUNT && pair > 1) return null;
  return async () => {
    for (const key of taken) await store.refundAttempt(key);
  };
}

// One attempt at opening or using an invite link. False when it must be refused. Nothing is given back.
export async function takeInviteAttempt(store: Store, ip: string, now = Date.now()): Promise<boolean> {
  await store.pruneAttempts(now);
  return (await store.countAttempt(keyOf('invite', addressGroup(ip)), MINUTE, now)) <= INVITE;
}

// One start or submission of a trial, counted apart so that reloading a trial cannot block handing it in.
// False when it must be refused. Nothing is given back.
export async function takeTrialAttempt(store: Store, userId: string, what: 'start' | 'submit', now = Date.now()): Promise<boolean> {
  await store.pruneAttempts(now);
  return (await store.countAttempt(keyOf('trial', what, userId), MINUTE, now)) <= TRIALS;
}
