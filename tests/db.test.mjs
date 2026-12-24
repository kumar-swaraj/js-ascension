import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { INVITE_MS, missingMigrations, openLocal } from '../src/server/db.ts';
import { createApi } from '../src/server/api.ts';
import { hashPassword, parseAccounts } from '../src/server/accounts.ts';
import { addressGroup, takeAttempt } from '../src/server/limit.ts';
import { endpointId, pickTarget, previewRefusal } from '../src/server/target.ts';
import { HEROES, initialState } from '../src/game/engine.ts';
import { newest, readSave } from '../src/game/cache.ts';
import PERSONAS from '../src/data/personas.json' with { type: 'json' };

const save = (xp, savedAt) => ({ ...initialState(), xp, savedAt });
const ADA = { username: 'ada', password: 'test-only-ada' };
const BOB = { username: 'bob', password: 'test-only-bob' };
const KRATOS = { username: 'kratos', password: 'test-only-kratos' };
const NEW_PASSWORD = 'test-only-newcomer';
const ROUTES = {
  'GET /me': 'me', 'POST /login': 'login', 'POST /logout': 'logout', 'PUT /save': 'putSave', 'POST /password': 'changePassword',
  'GET /invites': 'listInvites', 'POST /invites': 'createInvite', 'DELETE /invites': 'revokeInvite',
  'POST /invites/check': 'checkInvite', 'POST /invites/accept': 'acceptInvite',
};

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

// A signed-in client, and its user.
async function signedIn(api, account) {
  const call = api.client();
  const res = await call('POST', '/login', { username: account.username, password: account.password });
  assert.equal(res.status, 200);
  return { call, user: res.body.user, token: res.cookie.split(';')[0].split('=')[1] };
}

const join = (api, token, username, password = NEW_PASSWORD) => api.client()('POST', '/invites/accept', { token, username, password });

async function withOwner(t) {
  const api = await start(t, [KRATOS, ADA]);
  const owner = await signedIn(api, KRATOS);
  const invite = async () => (await owner.call('POST', '/invites', {})).body;
  return { api, owner, invite };
}

test('only an owner can create, list or revoke invites, whatever the browser says', async (t) => {
  const { api, owner, invite } = await withOwner(t);
  assert.equal(owner.user.owner, true);
  const ada = await signedIn(api, ADA);
  assert.equal(ada.user.owner, false);
  assert.equal((await ada.call('GET', '/me')).body.user.owner, false);
  const { id } = await invite();
  for (const [method, data] of [['GET'], ['POST', { owner: true, role: 'owner', userId: owner.user.id }], ['DELETE', { id }]]) {
    assert.equal((await ada.call(method, '/invites', data)).status, 403, method);
    assert.equal((await api.client()(method, '/invites', data)).status, 401, method);
  }
  assert.equal((await owner.call('GET', '/invites')).body.invites.length, 1);
});

test('an invite makes one signed-in member account, once; only the hash of its token is kept', async (t) => {
  const { api, owner, invite } = await withOwner(t);
  const made = await invite();
  assert.match(made.token, /^[\w-]{43}$/);
  assert.equal(made.id, createHash('sha256').update(made.token).digest('hex'));
  assert.equal(made.expiresAt - made.createdAt, 3 * 24 * 60 * 60 * 1000);
  const listed = (await owner.call('GET', '/invites')).body.invites;
  assert.deepEqual(listed, [{ id: made.id, createdAt: made.createdAt, expiresAt: made.expiresAt }]);
  assert.ok(!JSON.stringify(listed).includes(made.token));

  const call = api.client();
  assert.equal((await call('POST', '/invites/check', { token: made.token })).status, 200);
  const res = await call('POST', '/invites/accept', { token: made.token, username: ' Newcomer ', password: NEW_PASSWORD });
  assert.equal(res.status, 200);
  assert.deepEqual({ ...res.body.user, id: 'x' }, { id: 'x', username: 'Newcomer', owner: false });
  assert.match(res.cookie, /HttpOnly; SameSite=Strict/);
  assert.equal((await call('GET', '/me')).body.user.username, 'Newcomer');
  assert.equal((await call('GET', '/invites')).status, 403);
  assert.ok(await api.db.verifyLogin('newcomer', NEW_PASSWORD));

  assert.equal((await join(api, made.token, 'second')).status, 410);
  assert.equal((await api.client()('POST', '/invites/check', { token: made.token })).status, 410);
  assert.deepEqual((await owner.call('GET', '/invites')).body.invites, []);
  assert.equal(await api.db.verifyLogin('second', NEW_PASSWORD), null);
});

test('a revoked, expired or made-up invite is refused, and so is one whose maker is no longer an owner', async (t) => {
  const { api, owner, invite } = await withOwner(t);
  const revoked = await invite();
  assert.equal((await owner.call('DELETE', '/invites', { id: 'nope' })).status, 400);
  assert.equal((await owner.call('DELETE', '/invites', { id: revoked.id })).status, 200);
  const again = await owner.call('DELETE', '/invites', { id: revoked.id });
  assert.equal(again.status, 409);
  assert.match(again.body.error, /already used or expired/);
  assert.equal((await join(api, revoked.token, 'aaa')).status, 410);
  const used = await invite();
  assert.equal((await join(api, used.token, 'quick')).status, 200);
  assert.equal((await owner.call('DELETE', '/invites', { id: used.id })).status, 409);

  const old = await api.db.createInvite(owner.user.id, Date.now() - INVITE_MS - 1);
  assert.equal((await join(api, old.token, 'aaa')).status, 410);
  assert.equal((await owner.call('DELETE', '/invites', { id: old.id })).status, 409);
  assert.deepEqual(await api.db.listInvites(owner.user.id), []);
  const fresh = await api.db.createInvite(owner.user.id, Date.now() - INVITE_MS + 60_000);
  assert.equal(await api.db.inviteIsOpen(fresh.token), true);

  assert.equal((await join(api, 'x'.repeat(43), 'aaa')).status, 410);
  assert.equal((await join(api, undefined, 'aaa')).status, 410);

  // The owner's line leaves the list: the account is blocked, and its open invites with it.
  await api.db.syncAccounts([ADA]);
  assert.equal((await join(api, fresh.token, 'aaa')).status, 410);
});

test('a taken or bad name, or a bad password, does not spend the invite', async (t) => {
  const { api, invite } = await withOwner(t);
  const { token } = await invite();
  assert.equal((await join(api, token, 'ADA')).status, 409);
  assert.equal((await join(api, token, 'Kratos')).status, 409);
  // Ten tries a minute are allowed, so this list stays short.
  for (const name of ['ab', 'a'.repeat(21), 'a b c', '\u212Aelvin']) assert.equal((await join(api, token, name)).status, 400, name);
  for (const password of ['x'.repeat(11), 'x'.repeat(201)]) assert.equal((await join(api, token, 'fine', password)).status, 400);
  assert.equal((await api.client()('POST', '/invites/accept', { token, username: 'fine', password: NEW_PASSWORD }, { Origin: 'http://evil.example' })).status, 403);
  assert.equal(await api.db.inviteIsOpen(token), true);
  assert.equal((await api.db.verifyLogin('ada', ADA.password)).username, 'ada');
});

test('two requests cannot spend one invite, and two invites cannot share one name', async (t) => {
  const { api, invite } = await withOwner(t);
  const one = await invite();
  const race = await Promise.all(['first', 'second', 'third'].map((name) => join(api, one.token, name)));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 410, 410]);
  const made = await Promise.all(['first', 'second', 'third'].map((name) => api.db.verifyLogin(name, NEW_PASSWORD)));
  assert.equal(made.filter(Boolean).length, 1);

  const [a, b] = [await invite(), await invite()];
  const same = await Promise.all([join(api, a.token, 'twin'), join(api, b.token, 'TWIN')]);
  assert.deepEqual(same.map((r) => r.status).sort(), [200, 409]);
  assert.equal([await api.db.inviteIsOpen(a.token), await api.db.inviteIsOpen(b.token)].filter(Boolean).length, 1);
});

test('opening and using invites is limited by address', async (t) => {
  const api = await start(t, [ADA]);
  const call = api.client();
  for (let n = 0; n < 10; n++) assert.equal((await call('POST', '/invites/check', { token: 'x'.repeat(43) })).status, 410);
  assert.equal((await call('POST', '/invites/check', { token: 'x'.repeat(43) })).status, 429);
  assert.equal((await join(api, 'x'.repeat(43), 'aaa')).status, 429);
  assert.equal((await call('POST', '/login', { username: 'ada', password: ADA.password })).status, 200);
});

test('changing a password needs the current one and ends every other session', async (t) => {
  const api = await start(t);
  const { call, user, token } = await signedIn(api, ADA);
  const other = await signedIn(api, ADA);
  const bob = await signedIn(api, BOB);
  const change = (over, client = call) => client('POST', '/password', { userId: user.id, current: ADA.password, password: NEW_PASSWORD, ...over });

  assert.equal((await change({}, api.client())).status, 401);
  assert.equal((await change({}, bob.call)).status, 409);
  assert.equal((await change({ password: 'x'.repeat(11) })).status, 400);
  assert.equal((await change({ current: '' })).status, 400);
  assert.equal((await change({ current: 'not-the-password' })).status, 403);
  assert.ok(await api.db.verifyLogin('ada', ADA.password));
  assert.equal((await other.call('GET', '/me')).status, 200);

  const changed = await change({});
  assert.equal(changed.status, 200);
  assert.match(changed.cookie, /HttpOnly; SameSite=Strict/);
  // The caller carries on with a new token; the one from before is dead.
  assert.equal(await api.db.userFor(token), null);
  assert.equal((await call('GET', '/me')).status, 200);
  assert.equal((await other.call('GET', '/me')).status, 401);
  assert.equal((await bob.call('GET', '/me')).status, 200);
  assert.equal(await api.db.verifyLogin('ada', ADA.password), null);
  assert.ok(await api.db.verifyLogin('ada', NEW_PASSWORD));
});

test('guessing the current password is limited', async (t) => {
  const api = await start(t);
  const { call, user } = await signedIn(api, ADA);
  const guess = (current) => call('POST', '/password', { userId: user.id, current, password: NEW_PASSWORD });
  for (let n = 0; n < 5; n++) assert.equal((await guess('not-the-password')).status, 403);
  assert.equal((await guess(ADA.password)).status, 429);
  assert.ok(await api.db.verifyLogin('ada', ADA.password));
});

test('sync leaves invited accounts and passwords changed in the game alone, until the file line changes', async (t) => {
  const { api, invite } = await withOwner(t);
  const invited = api.client();
  await invited('POST', '/invites/accept', { token: (await invite()).token, username: 'guest', password: NEW_PASSWORD });
  const { call, user } = await signedIn(api, ADA);
  await call('POST', '/password', { userId: user.id, current: ADA.password, password: 'chosen-in-the-game' });

  await api.db.syncAccounts([KRATOS, ADA]);
  assert.ok(await api.db.verifyLogin('ada', 'chosen-in-the-game'));
  assert.equal(await api.db.verifyLogin('ada', ADA.password), null);
  assert.equal((await call('GET', '/me')).status, 200);
  assert.equal((await invited('GET', '/me')).status, 200);
  assert.ok(await api.db.verifyLogin('guest', NEW_PASSWORD));
  assert.deepEqual((await api.db.listedUsernames()).sort(), ['ada', 'kratos']);

  // A new password in the file wins, and both earlier ones stop working.
  await api.db.syncAccounts([KRATOS, { ...ADA, password: 'test-only-new' }]);
  assert.ok(await api.db.verifyLogin('ada', 'test-only-new'));
  assert.equal(await api.db.verifyLogin('ada', 'chosen-in-the-game'), null);
  assert.equal(await api.db.verifyLogin('ada', ADA.password), null);
  assert.equal((await call('GET', '/me')).status, 401);

  // Removed, then listed again with the same line: blocked, then back.
  await api.db.syncAccounts([KRATOS]);
  assert.equal(await api.db.verifyLogin('ada', 'test-only-new'), null);
  assert.equal((await invited('GET', '/me')).status, 200);
  await api.db.syncAccounts([KRATOS, { ...ADA, password: 'test-only-new' }]);
  assert.ok(await api.db.verifyLogin('ada', 'test-only-new'));
});

test('the first sync of an account from before keeps its sessions, and can still remove it', async (t) => {
  const db = await openLocal();
  t.after(() => db.close());
  // `importUser` leaves a row as the migration leaves an existing one.
  await db.importUser({ id: 'old-ada', username: 'ada', passwordHash: hashPassword(ADA.password) });
  await db.importUser({ id: 'old-bob', username: 'bob', passwordHash: hashPassword(BOB.password) });
  const kept = await db.createSession('old-ada');
  const dropped = await db.createSession('old-bob');
  await db.syncAccounts([ADA]);
  assert.equal((await db.userFor(kept.token)).id, 'old-ada');
  assert.equal(await db.userFor(dropped.token), null);
  assert.equal(await db.verifyLogin('bob', BOB.password), null);
  await db.syncAccounts([{ ...ADA, password: 'test-only-new' }]);
  assert.equal(await db.userFor(kept.token), null);
  assert.equal(await db.verifyLogin('ada', ADA.password), null);
});

test('the migration marks existing accounts as listed and makes kratos the owner', async (t) => {
  const client = await PGlite.create();
  t.after(() => client.close());
  const run = (name) => client.exec(readFileSync(new URL(`../drizzle/${name}.sql`, import.meta.url), 'utf8'));
  await run('0000_flawless_korg');
  await client.exec("insert into users (id, username, password_hash) values ('1', 'Kratos', 'h'), ('2', 'ada', null)");
  await run('0001_invites');
  const { rows } = await client.query('select id, role, env_hash, password_hash from users order by id');
  assert.deepEqual(rows, [
    { id: '1', role: 'owner', env_hash: '', password_hash: 'h' },
    { id: '2', role: 'member', env_hash: '', password_hash: null },
  ]);
});

test('the sync makes a new kratos the owner; an invited account never is one', async (t) => {
  const api = await start(t, [ADA]);
  await api.db.syncAccounts([ADA, KRATOS]);
  assert.equal((await api.db.verifyLogin('kratos', KRATOS.password)).owner, true);
  assert.equal((await api.db.verifyLogin('ada', ADA.password)).owner, false);
  await api.db.importUser({ id: 'x', username: 'zed', passwordHash: null });
  const { token } = await api.db.createInvite((await api.db.verifyLogin('kratos', KRATOS.password)).id);
  assert.equal((await join(api, token, 'guest')).body.user.owner, false);
});

test('a password changed before the first sync is still left alone by it', async (t) => {
  const db = await openLocal();
  t.after(() => db.close());
  // Hosted, the game runs between the migration and the first `accounts:sync`.
  await db.importUser({ id: 'old-ada', username: 'ada', passwordHash: hashPassword(ADA.password) });
  const { token } = await db.createSession('old-ada');
  const renewed = await db.changePassword('old-ada', ADA.password, 'chosen-in-the-game');
  assert.ok(renewed);
  assert.equal(await db.userFor(token), null);
  await db.syncAccounts([ADA]);
  assert.ok(await db.verifyLogin('ada', 'chosen-in-the-game'));
  assert.equal(await db.verifyLogin('ada', ADA.password), null);
  assert.ok(await db.userFor(renewed.token));
  await db.syncAccounts([{ ...ADA, password: 'test-only-new' }]);
  assert.ok(await db.verifyLogin('ada', 'test-only-new'));
  assert.equal(await db.verifyLogin('ada', 'chosen-in-the-game'), null);
});

test('open invites are listed newest first', async (t) => {
  const { api, owner } = await withOwner(t);
  const now = Date.now();
  const older = await api.db.createInvite(owner.user.id, now - 1000);
  const newer = await api.db.createInvite(owner.user.id, now);
  assert.deepEqual((await owner.call('GET', '/invites')).body.invites.map((i) => i.id), [newer.id, older.id]);
});

// PGlite runs one statement or transaction at a time, in the order asked for, which makes these two
// overlaps repeatable: the change is written after the other request has read the old password.
test('a sign-in that overlaps a password change gets no session', async (t) => {
  const db = await openLocal();
  t.after(() => db.close());
  await db.syncAccounts([ADA]);
  const { id } = await db.verifyLogin('ada', ADA.password);
  const [changed, signed] = await Promise.all([db.changePassword(id, ADA.password, NEW_PASSWORD), db.signIn('ada', ADA.password)]);
  assert.ok(changed);
  assert.equal(signed, null);
});

test('of two password changes made from the same old password, only one takes', async (t) => {
  const db = await openLocal();
  t.after(() => db.close());
  await db.syncAccounts([ADA]);
  const { id } = await db.verifyLogin('ada', ADA.password);
  const [one, two] = await Promise.all([db.changePassword(id, ADA.password, 'first-new-password'), db.changePassword(id, ADA.password, 'second-new-password')]);
  assert.equal([one, two].filter(Boolean).length, 1);
  assert.ok(await db.verifyLogin('ada', one ? 'first-new-password' : 'second-new-password'));
  assert.ok(await db.userFor((one ?? two).token));
});

test('a preview may only migrate its own database, never the production one', () => {
  const env = (pooled, direct) => ({ DATABASE_URL: pooled, DATABASE_URL_UNPOOLED: direct });
  const url = (host) => `postgres://u:secret-word@${host}.region.example.invalid/db`;
  const production = createHash('sha256').update('ep-live-one').digest('hex');
  assert.equal(endpointId(url('EP-Copy-Two-pooler')), 'ep-copy-two');
  assert.equal(previewRefusal(env(url('ep-copy-two-pooler'), url('ep-copy-two')), production), '');
  const refused = [
    env(url('ep-live-one-pooler'), url('ep-live-one')),
    env(url('ep-live-one'), url('ep-live-one')),
    env(url('ep-copy-two-pooler'), url('ep-live-one')),
    env(url('ep-copy-two-pooler'), url('ep-other')),
    env(url('ep-copy-two'), `${url('ep-copy-two')}?host=ep-live-one.region.example.invalid`),
    env(undefined, url('ep-copy-two')),
    env(url('ep-copy-two'), undefined),
    env('not a url', url('ep-copy-two')),
  ];
  for (const each of refused) {
    const reason = previewRefusal(each, production);
    assert.ok(reason, JSON.stringify(each));
    assert.ok(!reason.includes('secret-word'));
  }
});

test('the production check names the migrations a database has not run', async (t) => {
  const client = await PGlite.create();
  t.after(() => client.close());
  const read = (query) => client.query(query);
  assert.deepEqual(await missingMigrations(read), ['0000_flawless_korg', '0001_invites']);
  await migrate(drizzle(client), { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  assert.deepEqual(await missingMigrations(read), []);
  await client.exec('delete from drizzle.__drizzle_migrations where created_at = (select max(created_at) from drizzle.__drizzle_migrations)');
  assert.deepEqual(await missingMigrations(read), ['0001_invites']);
});
