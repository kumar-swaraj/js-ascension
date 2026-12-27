// The /api handlers, as plain Request -> Response functions; src/app/api/*/route.ts exports them.
import { USERNAME } from './accounts.ts';
import { parseSave } from '../game/save.ts';
import { TRIAL, standing } from '../game/rank.ts';
import type { Store, User } from './db.ts';
import { takeAttempt, takeInviteAttempt, takeTrialAttempt } from './limit.ts';
import { COUNTED } from './bank.ts';
import { GATED, REALMS, asked, grade, nextRealm, pickTrial, realmCards, trialState, type Realm } from './realms.ts';
import type { TrialState } from '../game/types.ts';

const MAX_BODY = 2 * 1024 * 1024;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const COOKIE = 'jsa_session';
const PASSWORD_MIN = 12;
const PASSWORD_MAX = 200;
// 32 random bytes in base64url, for invite tokens; their hex SHA-256 is the invite's id.
const TOKEN = /^[\w-]{43}$/;
const INVITE_ID = /^[0-9a-f]{64}$/;
// A browser's write id, and an attempt's.
const ID = /^[\w-]{1,64}$/;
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

// Another tab may have signed in as someone else since this one loaded.
function sameUser(userId: unknown, user: User) {
  if (userId !== user.id) throw new HttpError(409, 'Signed in as a different user');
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

  // The rank comes from the save in the database, never from anything the browser sends.
  async function rankOf(store: Store, user: User) {
    const { save } = await store.readSave(user.id);
    return standing(save ? validSave(save) : { qstats: {}, bosses: {} }, COUNTED, user.owner).rank;
  }

  async function trialFor(store: Store, user: User, realm: Realm): Promise<TrialState> {
    if (await store.realmRemoved(user.id, realm.id)) return { state: 'closed' };
    return trialState(await rankOf(store, user), realm, await store.lastTrial(user.id, realm.id), Date.now());
  }

  // What the player and the server both need to see of the current save.
  async function sessionData(store: Store, user: User) {
    const { save, revision } = await store.readSave(user.id);
    return { user, save, revision };
  }

  const signedIn = (run: (req: Request, store: Store, user: User) => Promise<unknown>) =>
    handler(async (req, store) => ({ data: await run(req, store, await sessionUser(req, store)) }));

  // Who is an owner comes from the database on each request, never from the browser.
  const ownerOnly = (run: (req: Request, store: Store, user: User) => Promise<unknown>) =>
    signedIn(async (req, store, user) => {
      if (!user.owner) throw new HttpError(403, 'Only the owner can do that');
      return run(req, store, user);
    });

  // Opening and using an invite need no session, so both are limited by address.
  const invited = (run: (body: Record<string, unknown>, store: Store) => Promise<Result>) =>
    handler(async (req, store) => {
      const data = await body(req);
      if (!(await takeInviteAttempt(store, addressOf(req)))) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
      return run(data, store);
    });

  async function playerAccess(req: Request) {
    const { userId, realm } = await body(req);
    if (typeof userId !== 'string' || !userId || userId.length > 100) throw new HttpError(400, 'Unknown player');
    if (!GATED.some((r) => r.id === realm)) throw new HttpError(400, 'Unknown realm');
    return { userId, realm: realm as string };
  }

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
      return { data: await sessionData(store, user), setCookie: cookie(token, maxAge) };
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

    me: signedIn(async (_req, store, user) => sessionData(store, user)),

    // `base` is the revision the save was built on. When that is no longer the latest, nothing is written and
    // the answer carries the latest, for the browser to take.
    putSave: signedIn(async (req, store, user) => {
      const { userId, save, base, writeId } = await body(req);
      sameUser(userId, user);
      // A tab from before revisions existed sends neither. Its progress stays in its browser until a reload.
      if (!Number.isSafeInteger(base) || (base as number) < 0 || typeof writeId !== 'string' || !ID.test(writeId)) {
        throw new HttpError(400, 'Reload the game to save');
      }
      const valid = validSave(save);
      const revision = await store.putSave(user.id, valid, valid.savedAt, base as number, writeId);
      if (revision !== null) return { stored: true, revision };
      return { stored: false, ...(await store.readSave(user.id)) };
    }),

    changePassword: handler(async (req, store) => {
      const user = await sessionUser(req, store);
      const { userId, current, password } = await body(req);
      sameUser(userId, user);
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

    realms: signedIn(async (_req, store, user) => {
      const held = await store.realmsHeld(user.id);
      const next = nextRealm(user.owner, held);
      const trial = next && (await trialFor(store, user, next));
      return { realms: realmCards(user.owner, held, () => trial!), gates: GATED.map((r) => r.rank) };
    }),

    // Starts the trial of the player's next realm, or hands back the one already running. The browser does not
    // say which realm: it does not know its name.
    startTrial: signedIn(async (req, store, user) => {
      const { userId } = await body(req);
      sameUser(userId, user);
      if (!(await takeTrialAttempt(store, user.id, 'start'))) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
      const next = nextRealm(user.owner, await store.realmsHeld(user.id));
      if (!next) throw new HttpError(409, 'No trial is left to take');
      const state = await trialFor(store, user, next);
      if (state.state === 'closed') throw new HttpError(403, 'The owner has closed this realm to you');
      if (state.state === 'locked') throw new HttpError(403, `This trial needs rank ${next.rank}`);
      const attempt = await store.startTrial(user.id, next.id, pickTrial, TRIAL.ms);
      if ('retryAt' in attempt) throw new HttpError(409, 'Wait before trying the trial again');
      return { attempt: attempt.id, remainingMs: Math.max(0, attempt.expiresAt - Date.now()), questions: asked(attempt.questionIds) };
    }),

    // Graded here. No answer is sent back, only the score.
    submitTrial: signedIn(async (req, store, user) => {
      const { userId, attempt, answers } = await body(req);
      sameUser(userId, user);
      // -1 is a question left unanswered.
      if (typeof attempt !== 'string' || !ID.test(attempt) || !Array.isArray(answers) || answers.length !== TRIAL.size
        || !answers.every((a) => Number.isInteger(a) && a >= -1 && a <= 3)) {
        throw new HttpError(400, 'Unreadable answers');
      }
      if (!(await takeTrialAttempt(store, user.id, 'submit'))) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
      let score = 0;
      const done = await store.finishTrial(user.id, attempt, (ids) => {
        score = grade(ids, answers as number[]);
        return score >= TRIAL.pass;
      });
      if (done === 'gone') throw new HttpError(409, 'This trial was already submitted');
      if (done === 'late') throw new HttpError(410, 'Time ran out on this trial');
      if (done === 'removed') throw new HttpError(410, 'The owner has closed this realm to you');
      const realm = done.passed ? REALMS.find((r) => r.id === done.realmId) : undefined;
      return {
        score,
        total: TRIAL.size,
        passed: done.passed,
        retryAt: done.passed ? null : Date.now() + TRIAL.cooldownMs,
        realm: realm ? { name: realm.name, built: realm.built } : null,
      };
    }),

    listPlayers: ownerOnly(async (_req, store) => ({ realms: GATED.map(({ id, name }) => ({ id, name })), players: await store.listPlayers() })),

    grantRealm: ownerOnly(async (req, store) => {
      const { userId, realm } = await playerAccess(req);
      if (!(await store.grantRealm(userId, realm))) throw new HttpError(400, 'Unknown player');
      return { ok: true };
    }),

    revokeRealm: ownerOnly(async (req, store) => {
      const { userId, realm } = await playerAccess(req);
      if (!(await store.revokeRealm(userId, realm))) throw new HttpError(400, 'Unknown player');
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
      return { data: { user: joined.user, save: null, revision: 0 }, setCookie: cookie(joined.token, joined.maxAge) };
    }),
  };
}
