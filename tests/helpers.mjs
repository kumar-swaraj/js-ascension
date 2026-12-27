// The real API over an in-memory database, for the tests.
import assert from 'node:assert/strict';
import { openLocal } from '../src/server/db.ts';
import { createApi } from '../src/server/api.ts';
import { initialState } from '../src/game/engine.ts';

export const save = (xp, savedAt) => ({ ...initialState(), xp, savedAt });
// The body of a save: what it was built on, and the browser's name for the write.
export const write = (userId, value, base = 0, writeId = 'test-device') => ({ userId, save: value, base, writeId });
export const ADA = { username: 'ada', password: 'test-only-ada' };
export const BOB = { username: 'bob', password: 'test-only-bob' };
export const KRATOS = { username: 'kratos', password: 'test-only-kratos' };
export const NEW_PASSWORD = 'test-only-newcomer';
const ROUTES = {
  'GET /me': 'me', 'POST /login': 'login', 'POST /logout': 'logout', 'PUT /save': 'putSave', 'POST /password': 'changePassword',
  'GET /invites': 'listInvites', 'POST /invites': 'createInvite', 'DELETE /invites': 'revokeInvite',
  'POST /invites/check': 'checkInvite', 'POST /invites/accept': 'acceptInvite',
  'GET /realms': 'realms', 'POST /trial': 'startTrial', 'POST /trial/submit': 'submitTrial',
  'GET /players': 'listPlayers', 'POST /players': 'grantRealm', 'DELETE /players': 'revokeRealm',
};

// `store`: a database the test opened itself, and closes itself.
export async function start(t, accounts = [ADA, BOB], { store, ...options } = {}) {
  let db;
  if (!store) {
    db = await openLocal();
    await db.syncAccounts(accounts);
    t.after(() => db.close());
  }
  const api = createApi(async () => db ?? store(), options);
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

// A signed-in client, and its user.
export async function signedIn(api, account) {
  const call = api.client();
  const res = await call('POST', '/login', { username: account.username, password: account.password });
  assert.equal(res.status, 200);
  return { call, user: res.body.user, token: res.cookie.split(';')[0].split('=')[1] };
}

export const join = (api, token, username, password = NEW_PASSWORD) => api.client()('POST', '/invites/accept', { token, username, password });

export async function withOwner(t) {
  const api = await start(t, [KRATOS, ADA]);
  const owner = await signedIn(api, KRATOS);
  const invite = async () => (await owner.call('POST', '/invites', {})).body;
  return { api, owner, invite };
}
