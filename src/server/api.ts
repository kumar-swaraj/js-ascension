// The /api handlers, as plain Request -> Response functions; src/app/api/*/route.ts exports them.
import { USERNAME } from './accounts.ts';
import { parseSave } from '../game/save.ts';
import type { Store, User } from './db.ts';
import { takeAttempt, takeInviteAttempt } from './limit.ts';

const MAX_BODY = 2 * 1024 * 1024;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const COOKIE = 'jsa_session';
const PASSWORD_MIN = 12;
const PASSWORD_MAX = 200;
// 32 random bytes in base64url, for invite tokens; their hex SHA-256 is the invite's id.
const TOKEN = /^[\w-]{43}$/;
const INVITE_ID = /^[0-9a-f]{64}$/;
const GONE = 'This invite has expired or was already used';

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// `hosted`: running on Vercel, which serves over HTTPS and sets the client address header itself.
type Options = { hosted?: boolean };

// Only this site's own pages may call the API.
function guard(req: Request, hosted: boolean) {
  const host = req.headers.get('host') ?? new URL(req.url).host;
  // Away from Vercel the game answers this computer only; the check also stops DNS rebinding.
  if (!hosted && !LOCAL.has(host.replace(/:\d+$/, ''))) throw new HttpError(403, 'Local requests only');
  const origin = req.headers.get('origin');
  if (origin && origin !== `${hosted ? 'https' : 'http'}://${host}`) throw new HttpError(403, 'Cross-origin request refused');
  // A JSON content type rules out plain form posts from other sites.
  if (req.method !== 'GET' && !req.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(415, 'JSON only');
}

async function body(req: Request): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req.body ?? []) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Too large');
    chunks.push(chunk);
  }
  let data: unknown;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
  if (!data || typeof data !== 'object') throw new HttpError(400, 'Invalid JSON');
  return data as Record<string, unknown>;
}

function validSave(data: unknown) {
  try {
    const save = parseSave(JSON.stringify(data));
    if (!Number.isSafeInteger(save.savedAt)) throw new Error('savedAt must be a number');
    return save;
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
}

function newPassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < PASSWORD_MIN || value.length > PASSWORD_MAX) {
    throw new HttpError(400, `Use a password of ${PASSWORD_MIN} to ${PASSWORD_MAX} characters`);
  }
  return value;
}

function inviteToken(value: unknown): string {
  if (typeof value !== 'string' || !TOKEN.test(value)) throw new HttpError(410, GONE);
  return value;
}

const tokenOf = (req: Request) => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.headers.get('cookie') ?? '')?.[1];

export function createApi(getStore: () => Promise<Store>, { hosted = false }: Options = {}) {
  const cookie = (value: string, maxAge: number) =>
    `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${maxAge}${hosted ? '; Secure' : ''}`;

  type Result = { data: unknown; setCookie?: string };
  const handler = (run: (req: Request, store: Store) => Promise<Result>) => async (req: Request) => {
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    try {
      guard(req, hosted);
      const { data, setCookie } = await run(req, await getStore());
      if (setCookie) headers['Set-Cookie'] = setCookie;
      return Response.json(data, { headers });
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status, headers });
      // The code only: a database error message can quote query values, password hashes among them.
      const error = e as { code?: string; name?: string; cause?: { code?: string } };
      console.error('API error:', error.cause?.code ?? error.code ?? error.name);
      return Response.json({ error: 'Database error' }, { status: 500, headers });
    }
  };

  const addressOf = (req: Request) => (hosted ? (req.headers.get('x-real-ip') ?? 'unknown') : 'local');

  async function sessionUser(req: Request, store: Store): Promise<User> {
    const token = tokenOf(req);
    const user = token ? await store.userFor(token) : null;
    if (!user) throw new HttpError(401, 'Please sign in');
    return user;
  }

  const signedIn = (run: (req: Request, store: Store, user: User) => Promise<unknown>) =>
    handler(async (req, store) => ({ data: await run(req, store, await sessionUser(req, store)) }));

  // Who is an owner comes from the database on each request, never from the browser.
  const ownerOnly = (run: (req: Request, store: Store, user: User) => Promise<unknown>) =>
    signedIn(async (req, store, user) => {
      if (!user.owner) throw new HttpError(403, 'Only the owner can manage invites');
      return run(req, store, user);
    });

  // Opening and using an invite need no session, so both are limited by address.
  const invited = (run: (body: Record<string, unknown>, store: Store) => Promise<Result>) =>
    handler(async (req, store) => {
      const data = await body(req);
      if (!(await takeInviteAttempt(store, addressOf(req)))) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
      return run(data, store);
    });

  return {
    login: handler(async (req, store) => {
      const { username, password } = await body(req);
      if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || username.length > 100 || !password || password.length > 200) {
        throw new HttpError(400, 'Enter your username and password');
      }
      const name = username.trim().toLowerCase();
      if (!USERNAME.test(name)) throw new HttpError(401, 'Wrong username or password');
      const refund = await takeAttempt(store, name, addressOf(req));
      if (!refund) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
      const signed = await store.signIn(name, password);
      if (!signed) throw new HttpError(401, 'Wrong username or password');
      await refund();
      const { user, token, maxAge } = signed;
      return { data: { user, save: await store.getSave(user.id) }, setCookie: cookie(token, maxAge) };
    }),

    logout: handler(async (req, store) => {
      const token = tokenOf(req);
      const { userId } = await body(req);
      const current = token ? await store.userFor(token) : null;
      // A stale tab must not sign out whoever signed in after it.
      if (current && current.id !== userId) return { data: { ok: true } };
      if (token) await store.endSession(token);
      return { data: { ok: true }, setCookie: cookie('', 0) };
    }),

    me: signedIn(async (_req, store, user) => ({ user, save: await store.getSave(user.id) })),

    putSave: signedIn(async (req, store, user) => {
      const { userId, save } = await body(req);
      // Another tab may have signed in as someone else since this one loaded.
      if (userId !== user.id) throw new HttpError(409, 'Signed in as a different user');
      const valid = validSave(save);
      return { stored: await store.putSave(user.id, valid, valid.savedAt) };
    }),

    changePassword: handler(async (req, store) => {
      const user = await sessionUser(req, store);
      const { userId, current, password } = await body(req);
      // Another tab may have signed in as someone else since this one loaded.
      if (userId !== user.id) throw new HttpError(409, 'Signed in as a different user');
      if (typeof current !== 'string' || !current || current.length > PASSWORD_MAX) throw new HttpError(400, 'Enter your current password');
      const next = newPassword(password);
      // The same buckets as signing in: both are guesses at this account's password.
      const refund = await takeAttempt(store, user.username.toLowerCase(), addressOf(req));
      if (!refund) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
      // Not 401: that would tell the game the session had ended.
      const session = await store.changePassword(user.id, current, next);
      if (!session) throw new HttpError(403, 'Your current password is wrong');
      await refund();
      return { data: { ok: true }, setCookie: cookie(session.token, session.maxAge) };
    }),

    listInvites: ownerOnly(async (_req, store, user) => ({ invites: await store.listInvites(user.id) })),

    createInvite: ownerOnly(async (_req, store, user) => store.createInvite(user.id)),

    revokeInvite: ownerOnly(async (req, store, user) => {
      const { id } = await body(req);
      if (typeof id !== 'string' || !INVITE_ID.test(id)) throw new HttpError(400, 'Unknown invite');
      if (!(await store.revokeInvite(user.id, id))) throw new HttpError(409, 'That invite was already used or expired');
      return { ok: true };
    }),

    checkInvite: invited(async ({ token }, store) => {
      if (!(await store.inviteIsOpen(inviteToken(token)))) throw new HttpError(410, GONE);
      return { data: { ok: true } };
    }),

    acceptInvite: invited(async (data, store) => {
      const token = inviteToken(data.token);
      const username = typeof data.username === 'string' ? data.username.trim() : '';
      // Tested as typed: lowercasing first would let some look-alike letters through.
      if (username.length < 3 || username.length > 20 || !USERNAME.test(username)) {
        throw new HttpError(400, 'Use a username of 3 to 20 letters, digits, _ or -');
      }
      const joined = await store.acceptInvite(token, username, newPassword(data.password));
      if (joined === 'gone') throw new HttpError(410, GONE);
      if (joined === 'taken') throw new HttpError(409, 'That username is taken');
      return { data: { user: joined.user, save: null }, setCookie: cookie(joined.token, joined.maxAge) };
    }),
  };
}
