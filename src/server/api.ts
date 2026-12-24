// The /api handlers, as plain Request -> Response functions; src/app/api/*/route.ts exports them.
import { USERNAME } from './accounts.ts';
import { parseSave } from '../game/save.ts';
import type { Store, User } from './db.ts';
import { takeAttempt } from './limit.ts';

const MAX_BODY = 2 * 1024 * 1024;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const COOKIE = 'jsa_session';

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

  const signedIn = (run: (req: Request, store: Store, user: User) => Promise<unknown>) =>
    handler(async (req, store) => {
      const token = tokenOf(req);
      const user = token && (await store.userFor(token));
      if (!user) throw new HttpError(401, 'Please sign in');
      return { data: await run(req, store, user) };
    });

  return {
    login: handler(async (req, store) => {
      const { username, password } = await body(req);
      if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || username.length > 100 || !password || password.length > 200) {
        throw new HttpError(400, 'Enter your username and password');
      }
      const name = username.trim().toLowerCase();
      if (!USERNAME.test(name)) throw new HttpError(401, 'Wrong username or password');
      const ip = hosted ? (req.headers.get('x-real-ip') ?? 'unknown') : 'local';
      const refund = await takeAttempt(store, name, ip);
      if (!refund) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
      const user = await store.verifyLogin(name, password);
      if (!user) throw new HttpError(401, 'Wrong username or password');
      await refund();
      const { token, maxAge } = await store.createSession(user.id);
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
  };
}
