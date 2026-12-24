// Connect middleware behind /api, mounted on the Vite dev and preview servers.
import { parseSave } from '../src/game/save.js';

const MAX_BODY = 2 * 1024 * 1024;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const COOKIE = 'jsa_session';
const MAX_FAILS = 5;
const LOCK_MS = 60_000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Only this machine's own pages may call the API.
function guard(req) {
  // The client chooses the Host header, so the address it connected from is checked too (`vite --host`).
  if (!LOOPBACK.has(req.socket.remoteAddress)) throw new HttpError(403, 'Local requests only');
  const host = req.headers.host ?? '';
  if (!LOCAL.has(host.replace(/:\d+$/, ''))) throw new HttpError(403, 'Local requests only');
  const { origin } = req.headers;
  if (origin && origin !== `http://${host}`) throw new HttpError(403, 'Cross-origin request refused');
  // A JSON content type rules out plain form posts from other sites.
  if (req.method !== 'GET' && !req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'JSON only');
}

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Too large');
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
  if (!data || typeof data !== 'object') throw new HttpError(400, 'Invalid JSON');
  return data;
}

function validSave(data) {
  try {
    const save = parseSave(JSON.stringify(data));
    if (!Number.isSafeInteger(save.savedAt)) throw new Error('savedAt must be a number');
    return save;
  } catch (e) {
    throw new HttpError(400, e.message);
  }
}

const tokenOf = (req) => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.headers.cookie ?? '')?.[1];
const cookie = (value, maxAge) => `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${maxAge}`;

function createRoutes(db) {
  const fails = new Map(); // login -> { count, until }

  async function login(req, res) {
    const { username: name, password } = await body(req);
    if (typeof name !== 'string' || typeof password !== 'string' || !name.trim() || !password || password.length > 200) {
      throw new HttpError(400, 'Enter your username and password');
    }
    const key = name.trim().toLowerCase();
    const seen = fails.get(key);
    if (seen?.until > Date.now()) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    const user = db.verifyLogin(name.trim(), password);
    if (!user) {
      const count = (seen?.count ?? 0) + 1;
      fails.set(key, count >= MAX_FAILS ? { count: 0, until: Date.now() + LOCK_MS } : { count });
      throw new HttpError(401, 'Wrong username or password');
    }
    fails.delete(key);
    const { token, maxAge } = db.createSession(user.id);
    res.setHeader('Set-Cookie', cookie(token, maxAge));
    return { user, save: db.getSave(user.id) };
  }

  return async (req, res) => {
    const path = `${req.method} ${req.url.split('?')[0]}`;
    if (path === 'POST /login') return login(req, res);

    const token = tokenOf(req);
    if (path === 'POST /logout') {
      const { userId } = await body(req);
      const current = token && db.userFor(token);
      // A stale tab must not sign out whoever signed in after it.
      if (current && current.id !== userId) return { ok: true };
      if (token) db.endSession(token);
      res.setHeader('Set-Cookie', cookie('', 0));
      return { ok: true };
    }
    const user = token && db.userFor(token);
    if (!user) throw new HttpError(401, 'Please sign in');
    if (path === 'GET /me') return { user, save: db.getSave(user.id) };
    if (path === 'PUT /save') {
      const { userId, save } = await body(req);
      // Another tab may have signed in as someone else since this one loaded.
      if (userId !== user.id) throw new HttpError(409, 'Signed in as a different user');
      return { stored: db.putSave(user.id, validSave(save)) };
    }
    throw new HttpError(404, 'Not found');
  };
}

export const createApi = (db) => {
  const route = createRoutes(db);
  return async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    try {
      guard(req);
      send(200, await route(req, res));
    } catch (e) {
      if (!e.status) console.error(e);
      send(e.status ?? 500, { error: e.status ? e.message : 'Database error' });
    }
  };
};
