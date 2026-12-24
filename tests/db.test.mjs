import test from 'node:test';
import assert from 'node:assert/strict';
import { openLocal } from '../src/server/db.ts';
import { createApi } from '../src/server/api.ts';
import { parseAccounts } from '../src/server/accounts.ts';
import { addressGroup, takeAttempt } from '../src/server/limit.ts';
import { pickTarget } from '../src/server/target.ts';
import { HEROES, initialState } from '../src/game/engine.ts';
import { newest, readSave } from '../src/game/cache.ts';
import PERSONAS from '../src/data/personas.json' with { type: 'json' };

const save = (xp, savedAt) => ({ ...initialState(), xp, savedAt });
const ADA = { username: 'ada', password: 'test-only-ada' };
const BOB = { username: 'bob', password: 'test-only-bob' };
const ROUTES = { 'GET /me': 'me', 'POST /login': 'login', 'POST /logout': 'logout', 'PUT /save': 'putSave' };

async function start(t, accounts = [ADA, BOB], options) {
  const db = await openLocal();
  await db.syncAccounts(accounts);
  const api = createApi(async () => db, options);
  t.after(() => db.close());
  // A client keeps its own cookie, like a browser.
  const client = () => {
    let jar = '';
    return async (method, path, data, headers = {}) => {
      const res = await api[ROUTES[`${method} ${path}`]](new Request(`http://localhost:5180/api${path}`, {
        method,
        headers: { host: 'localhost:5180', ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), Cookie: jar, ...headers },
        body: data === undefined ? undefined : typeof data === 'string' ? data : JSON.stringify(data),
      }));
      const set = res.headers.get('set-cookie');
      if (set) jar = set.split(';')[0];
      return { status: res.status, body: await res.json(), cookie: set };
    };
  };
  return { db, client };
}

test('sign in by username, save, read back and sign out', async (t) => {
  const api = await start(t);
  const call = api.client();
  assert.equal((await call('GET', '/me')).status, 401);
  const signed = await call('POST', '/login', { username: 'ADA', password: ADA.password });
  assert.equal(signed.body.user.username, 'ada');
  assert.equal(signed.body.save, null);
  assert.match(signed.cookie, /HttpOnly; SameSite=Strict/);
  const userId = signed.body.user.id;
  assert.equal((await call('PUT', '/save', { userId, save: save(70, 5) })).body.stored, true);
  assert.equal((await call('GET', '/me')).body.save.xp, 70);
  assert.equal((await api.client()('POST', '/login', { username: 'ada', password: ADA.password })).body.save.xp, 70);
  await call('POST', '/logout', { userId: 'someone-else' });
  assert.equal((await call('GET', '/me')).status, 200);
  await call('POST', '/logout', { userId });
  assert.equal((await call('GET', '/me')).status, 401);
});

test('accounts cannot write each other, and an older save never wins', async (t) => {
  const api = await start(t);
  const ada = api.client();
  const bob = api.client();
  const adaId = (await ada('POST', '/login', { username: 'ada', password: ADA.password })).body.user.id;
  await bob('POST', '/login', { username: 'bob', password: BOB.password });
  await ada('PUT', '/save', { userId: adaId, save: save(50, 9) });
  assert.equal((await bob('PUT', '/save', { userId: adaId, save: save(1, 99) })).status, 409);
  assert.equal((await bob('GET', '/me')).body.save, null);
  assert.equal((await ada('PUT', '/save', { userId: adaId, save: save(1, 3) })).body.stored, false);
  assert.equal((await ada('PUT', '/save', { userId: adaId, save: { v: 2 } })).status, 400);
  assert.equal((await ada('GET', '/me')).body.save.xp, 50);
});

test('wrong passwords, unknown names and foreign pages are refused; there is no sign-up', async (t) => {
  const api = await start(t);
  const call = api.client();
  const wrong = await call('POST', '/login', { username: 'ada', password: 'nope-nope' });
  const unknown = await call('POST', '/login', { username: 'eve', password: 'nope-nope' });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.body, unknown.body);
  assert.equal((await call('POST', '/login', { username: 'ada', password: 5 })).status, 400);
  const good = { username: 'ada', password: ADA.password };
  assert.equal((await call('POST', '/login', good, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await call('POST', '/login', good, { Origin: 'http://evil.example' })).status, 403);
});

test('five wrong passwords lock that name for a while', async (t) => {
  const api = await start(t);
  const call = api.client();
  for (let n = 0; n < 5; n++) await call('POST', '/login', { username: 'ada', password: 'nope-nope' });
  assert.equal((await call('POST', '/login', { username: 'ada', password: ADA.password })).status, 429);
  assert.equal((await call('POST', '/login', { username: 'bob', password: BOB.password })).status, 200);
});

test('changing or removing an account ends its sessions and keeps its progress', async (t) => {
  const api = await start(t);
  const call = api.client();
  const userId = (await call('POST', '/login', { username: 'ada', password: ADA.password })).body.user.id;
  await call('PUT', '/save', { userId, save: save(40, 2) });
  await api.db.syncAccounts([BOB]);
  assert.equal((await call('GET', '/me')).status, 401);
  assert.equal(await api.db.verifyLogin('ada', ADA.password), null);
  await api.db.syncAccounts([{ ...ADA, password: 'test-only-new' }]);
  assert.equal(await api.db.verifyLogin('ada', ADA.password), null);
  assert.equal((await api.db.verifyLogin('ada', 'test-only-new')).id, userId);
  assert.equal((await api.db.getSave(userId)).xp, 40);
});

test('account lines are validated', () => {
  assert.deepEqual(parseAccounts({ JSA_ACCOUNT_1: 'ada,pass,with,commas', JSA_DB: 'x' }), [{ username: 'ada', password: 'pass,with,commas' }]);
  assert.throws(() => parseAccounts({ JSA_ACCOUNT_1: 'ada,short' }));
});

test('the newest copy of a save wins, and a broken cache is set aside', () => {
  assert.equal(newest(save(1, 5), save(2, 9)).xp, 2);
  assert.equal(newest(save(1, 9), save(2, 5)).xp, 1);
  assert.equal(newest(null, null, { name: 'Ada', cls: 'rogue' }).avatar.cls, 'rogue');
  const store = new Map([['k', '{broken']]);
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(readSave(storage, 'k'), null);
  assert.ok([...store.keys()].some((k) => k.startsWith('k-broken-')));
});

test('every character has a full profile, three weapons and a real class', () => {
  assert.equal(new Set(PERSONAS.map((p) => p.username)).size, PERSONAS.length);
  for (const p of PERSONAS) {
    for (const key of ['username', 'name', 'game', 'gender', 'home', 'excels', 'character', 'story']) assert.ok(p[key], `${p.username}: ${key}`);
    assert.equal(p.armory.length, 3);
    assert.ok(Object.hasOwn(HEROES, p.hero));
  }
});

test('foreign hosts, huge and empty bodies are refused', async (t) => {
  const api = await start(t);
  const call = api.client();
  assert.equal((await call('GET', '/me', undefined, { host: 'evil.example' })).status, 403);
  assert.equal((await call('POST', '/login', { username: 'x'.repeat(3 * 1024 * 1024), password: 'p' })).status, 413);
  assert.equal((await call('POST', '/login', 'null')).status, 400);
  assert.equal((await call('POST', '/login', '{broken')).status, 400);
});

test('hosted: the public host is served, the cookie is Secure and only its own https origin may post', async (t) => {
  const api = await start(t, [ADA], { hosted: true });
  const call = api.client();
  const site = { host: 'game.example', 'x-real-ip': '203.0.113.5' };
  const good = { username: 'ada', password: ADA.password };
  assert.match((await call('POST', '/login', good, { ...site, Origin: 'https://game.example' })).cookie, /HttpOnly; SameSite=Strict; .*Secure/);
  assert.equal((await call('POST', '/login', good, { ...site, Origin: 'http://game.example' })).status, 403);
  assert.equal((await call('POST', '/login', good, { ...site, Origin: 'https://evil.example' })).status, 403);
});

test('limits: per address, and a busy account still lets a new address try once', async (t) => {
  const db = await openLocal();
  t.after(() => db.close());
  const now = 1_000_000;
  for (let n = 0; n < 20; n++) assert.ok(await takeAttempt(db, `name-${n}`, '192.0.2.1', now));
  assert.equal(await takeAttempt(db, 'ada', '192.0.2.1', now), null);
  assert.ok(await takeAttempt(db, 'ada', '192.0.2.1', now + 60_000));

  for (let n = 0; n < 30; n++) await takeAttempt(db, 'bob', `198.51.100.${n}`, now);
  assert.ok(await takeAttempt(db, 'bob', '203.0.113.9', now));
  assert.equal(await takeAttempt(db, 'bob', '203.0.113.9', now), null);
  assert.ok(await takeAttempt(db, 'bob', '203.0.113.9', now + 60_000));
});

test('limits: parallel guesses are all counted, and a successful sign-in is given back', async (t) => {
  const api = await start(t);
  const results = await Promise.all(Array.from({ length: 12 }, () => api.client()('POST', '/login', { username: 'ada', password: 'nope-nope' })));
  assert.equal(results.filter((r) => r.status === 401).length, 5);
  assert.equal(results.filter((r) => r.status === 429).length, 7);
  for (let n = 0; n < 8; n++) assert.equal((await api.client()('POST', '/login', { username: 'bob', password: BOB.password })).status, 200);
});

test('limits: an IPv6 /64 counts as one address', () => {
  assert.equal(addressGroup('2001:db8:1:2:aaaa::1'), addressGroup('2001:0db8:0001:0002::ffff'));
  assert.notEqual(addressGroup('2001:db8:1:2::1'), addressGroup('2001:db8:1:3::1'));
  assert.equal(addressGroup('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(addressGroup('::ffff:192.0.2.7'), '::ffff:192.0.2.7');
});

test('a save comes back exactly as written, and import never replaces an account', async (t) => {
  const db = await openLocal();
  t.after(() => db.close());
  await db.syncAccounts([ADA]);
  const { id } = await db.verifyLogin('ada', ADA.password);
  assert.equal(await db.importUser({ id: 'old-id', username: 'ADA', passwordHash: null }), id);
  assert.ok(await db.verifyLogin('ada', ADA.password));
  assert.equal(await db.importUser({ id: 'old-cy', username: 'cy', passwordHash: null }), 'old-cy');
  const written = { z: 1, a: '\u0000', savedAt: 1700000000000 };
  await db.putSave(id, written, written.savedAt);
  assert.equal(JSON.stringify(await db.getSave(id)), JSON.stringify(written));
});

test('sessions expire and end when the password changes; names cannot repeat', async (t) => {
  const api = await start(t);
  const call = api.client();
  const userId = (await call('POST', '/login', { username: 'ada', password: ADA.password })).body.user.id;
  const { token } = await api.db.createSession(userId);
  assert.equal(await api.db.userFor(token, Date.now() + 31 * 24 * 60 * 60 * 1000), null);
  assert.equal((await api.db.userFor(token)).id, userId);
  await api.db.syncAccounts([{ ...ADA, password: 'test-only-new' }, BOB]);
  assert.equal((await call('GET', '/me')).status, 401);
  assert.throws(() => parseAccounts({ JSA_ACCOUNT_1: 'ada,password-one', JSA_ACCOUNT_2: 'Ada,password-two' }), /repeats/);
});

test('a database named in the shell hides both lines of .env.local', () => {
  const file = { DATABASE_URL: 'postgres://prod', DATABASE_URL_UNPOOLED: 'postgres://prod-direct' };
  assert.equal(pickTarget({}, file), 'postgres://prod-direct');
  assert.equal(pickTarget({ DATABASE_URL: 'postgres://dev' }, file), 'postgres://dev');
  assert.equal(pickTarget({ DATABASE_URL: '' }, file), '');
});

test('look-alike usernames are refused, so they cannot dodge the attempt limits', async (t) => {
  const api = await start(t, [{ username: 'kiki', password: 'test-only-kiki' }]);
  const call = api.client();
  assert.equal((await call('POST', '/login', { username: 'k\u0130ki', password: 'test-only-kiki' })).status, 401);
  assert.equal((await call('POST', '/login', { username: 'ki\u0000ki', password: 'test-only-kiki' })).status, 401);
  assert.equal((await call('POST', '/login', { username: ' KIKI ', password: 'test-only-kiki' })).status, 200);
  assert.throws(() => parseAccounts({ JSA_ACCOUNT_1: 'k\u0130ki,test-only-kiki' }), /letters/);
});

test('hosted limits follow x-real-ip and ignore x-forwarded-for', async (t) => {
  const api = await start(t, [ADA], { hosted: true });
  const call = api.client();
  const from = (real, forwarded) => call('POST', '/login', { username: 'ada', password: 'nope-nope' },
    { Origin: 'https://localhost:5180', 'x-real-ip': real, 'x-forwarded-for': forwarded });
  for (let i = 0; i < 5; i++) assert.equal((await from('203.0.113.1', `198.51.100.${i}`)).status, 401);
  assert.equal((await from('203.0.113.1', '198.51.100.99')).status, 429);
  assert.equal((await from('203.0.113.2', '198.51.100.99')).status, 401);
});
