import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { openDb } from '../server/db.js';
import { createApi } from '../server/api.js';
import { parseAccounts } from '../server/accounts.js';
import { initialState } from '../src/game/engine.js';
import { newest, readSave } from '../src/game/cache.js';
import { HEROES } from '../src/game/engine.js';
import PERSONAS from '../src/data/personas.json' with { type: 'json' };

const save = (xp, savedAt) => ({ ...initialState(), xp, savedAt });
const ADA = { username: 'ada', password: 'test-only-ada' };
const BOB = { username: 'bob', password: 'test-only-bob' };

async function start(t, accounts = [ADA, BOB]) {
  const db = openDb(':memory:');
  db.syncAccounts(accounts);
  const server = createServer(createApi(db));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  // A client keeps its own cookie, like a browser.
  const client = () => {
    let jar = '';
    return async (method, path, data, headers = {}) => {
      const res = await fetch(base + path, {
        method,
        headers: { ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), Cookie: jar, ...headers },
        body: data && JSON.stringify(data),
      });
      const set = res.headers.get('set-cookie');
      if (set) jar = set.split(';')[0];
      return { status: res.status, body: await res.json(), cookie: set };
    };
  };
  // Registered up front, so a failed assertion ends the run instead of hanging it.
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); });
  return { db, client, base };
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
  assert.equal((await call('POST', '/users', { username: 'eve' })).status, 401);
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
  api.db.syncAccounts([BOB]);
  assert.equal((await call('GET', '/me')).status, 401);
  assert.equal(api.db.verifyLogin('ada', ADA.password), null);
  api.db.syncAccounts([{ ...ADA, password: 'test-only-new' }]);
  assert.equal(api.db.verifyLogin('ada', ADA.password), null);
  assert.equal(api.db.verifyLogin('ada', 'test-only-new').id, userId);
  assert.equal(api.db.getSave(userId).xp, 40);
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

const rawGet = (base, path, headers) => new Promise((resolve, reject) => {
  request(base + path, { headers }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject).end();
});

test('foreign hosts, remote addresses, huge and empty bodies are refused', async (t) => {
  const api = await start(t);
  assert.equal(await rawGet(api.base, '/me', { Host: 'evil.example' }), 403);
  let status;
  const res = { writeHead: (code) => { status = code; }, end: () => {}, setHeader: () => {} };
  await createApi(api.db)({ method: 'GET', url: '/me', headers: { host: 'localhost:5180' }, socket: { remoteAddress: '192.168.1.9' } }, res);
  assert.equal(status, 403);
  const call = api.client();
  assert.equal((await call('POST', '/login', { username: 'x'.repeat(3 * 1024 * 1024), password: 'p' })).status, 413);
  const nothing = await fetch(`${api.base}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'null' });
  assert.equal(nothing.status, 400);
});

test('sessions expire and end when the password changes; names cannot repeat', async (t) => {
  const api = await start(t);
  const call = api.client();
  const userId = (await call('POST', '/login', { username: 'ada', password: ADA.password })).body.user.id;
  const { token } = api.db.createSession(userId);
  assert.equal(api.db.userFor(token, Date.now() + 31 * 24 * 60 * 60 * 1000), null);
  assert.equal(api.db.userFor(token).id, userId);
  api.db.syncAccounts([{ ...ADA, password: 'test-only-new' }, BOB]);
  assert.equal((await call('GET', '/me')).status, 401);
  assert.throws(() => parseAccounts({ JSA_ACCOUNT_1: 'ada,password-one', JSA_ACCOUNT_2: 'Ada,password-two' }), /repeats/);
});
