// Accounts come from .env.local as JSA_ACCOUNT_<n>=username,password. There is no sign-up.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function parseAccounts(env) {
  const seen = new Set();
  return Object.keys(env)
    .filter((key) => /^JSA_ACCOUNT_\d+$/.test(key))
    .sort()
    .map((key) => {
      const [name, ...rest] = env[key].split(',');
      const username = name.trim();
      const password = rest.join(',');
      if (!username || password.length < 8) {
        throw new Error(`${key} must be username,password with a password of at least 8 characters`);
      }
      if (seen.has(username.toLowerCase())) throw new Error(`${key} repeats the username ${username}`);
      seen.add(username.toLowerCase());
      return { username, password };
    });
}

export function hashPassword(password, salt = randomBytes(16)) {
  return `${salt.toString('hex')}:${scryptSync(password, salt, 32).toString('hex')}`;
}

export function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
}
