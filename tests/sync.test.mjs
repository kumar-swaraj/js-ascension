// Two devices, one account: the browser's sync code against the real server, with the network in our hands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { KEPT, cacheKey, covers, keepCopy, keptCopies, parseCache, readSave, writeSave } from '../src/game/cache.ts';
import { createSync, openReplica } from '../src/game/sync.ts';
import { initialState } from '../src/game/engine.ts';
import { openLocal } from '../src/server/db.ts';
import { ADA, save, signedIn, start, write } from './helpers.mjs';

let ids = 0;
const newId = () => `id-${++ids}`;
let clock = 1000;

// The parts of localStorage the game uses, over a Map that survives a "reload".
const disk = (storage) => ({
  getItem: (k) => storage.get(k) ?? null,
  setItem: (k, v) => storage.set(k, v),
  removeItem: (k) => storage.delete(k),
  key: (i) => [...storage.keys()][i] ?? null,
  get length() { return storage.size; },
});

// One browser. `storage` outlives a reload; `net` decides what becomes of the next writes.
async function browser(api, storage = new Map()) {
  const { call, user } = await signedIn(api, ADA);
  const local = disk(storage);
  const key = cacheKey(user.id);
  const net = { offline: false, loseReply: false, gate: null, replyGate: null, hang: false, answer: null };
  const seen = { replaced: 0, kept: null, failed: false, sending: 0, together: 0 };
  const send = async (value, base, id, { signal }) => {
    const { offline, loseReply, gate, replyGate, hang, answer } = net;
    if (offline) throw new Error('offline');
    // A request that never answers, until it is given up.
    if (hang) await new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
    // What another version of the server might say.
    if (answer) return answer;
    seen.together = Math.max(seen.together, ++seen.sending);
    // A held write reaches the server only when its gate opens; a held answer, only its way back.
    if (gate) await gate;
    const res = await call('PUT', '/save', write(user.id, value, base, id));
    if (replyGate) await replyGate;
    seen.sending--;
    if (res.status !== 200) throw Object.assign(new Error(res.body.error), { status: res.status });
    if (loseReply) throw new Error('the answer never arrived');
    return res.body;
  };
  const me = (await call('GET', '/me')).body;
  const { aside, ...initial } = openReplica(me, readSave(local, key), {}, newId());
  const arrived = aside ? keepCopy(local, key, aside) : false;
  const sync = createSync(initial, {
    send,
    persist: (replica) => writeSave(local, key, replica),
    show: () => {},
    keep: (value) => keepCopy(local, key, value),
    replaced: (kept, oldTab = false) => { seen.replaced++; seen.kept = kept; if (oldTab) seen.oldTab = (seen.oldTab ?? 0) + 1; },
    failed: (status) => { seen.failed = status; },
    newId,
    timeout: 50,
  });
  sync.persist();
  return {
    call, user, storage, net, seen, sync, arrived,
    xp: () => sync.current().save.xp,
    kept: () => keptCopies(local, key).map((copy) => copy.save.xp),
    cache: () => parseCache(local.getItem(key)),
    // What `update` does in the game.
    play(xp, rest) {
      const last = sync.current().save;
      sync.edit({ ...last, ...rest, xp, savedAt: Math.max(++clock, last.savedAt + 1) });
    },
    async playAndSend(xp, rest) {
      this.play(xp, rest);
      await sync.push();
    },
  };
}
const stored = async (device) => (await device.call('GET', '/me')).body.save?.xp;
// A line of play of its own: it lacks what the others have, so none of them stands in for it.
const own = (n) => ({ forge: { [`challenge-${n}`]: true } });
const hold = () => {
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  return { gate, open };
};

test('a device that is behind cannot overwrite: it takes the newer save and carries on from it', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  const laptop = await browser(api);
  await phone.playAndSend(100);
  await laptop.playAndSend(5);
  assert.equal(await stored(phone), 100);
  assert.equal(laptop.xp(), 100);
  assert.equal(laptop.seen.replaced, 1);
  await laptop.playAndSend(110);
  assert.equal(await stored(phone), 110);
  // Now the phone is the one behind.
  await phone.playAndSend(7);
  assert.equal(phone.xp(), 110);
  assert.equal(phone.seen.replaced, 1);
  assert.equal(await stored(phone), 110);
});

test('offline progress on the latest revision is saved after a reload', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  await phone.playAndSend(10);
  phone.net.offline = true;
  await phone.playAndSend(20);
  assert.equal(phone.seen.failed, true);
  const again = await browser(api, phone.storage);
  assert.equal(again.xp(), 20);
  await again.sync.push();
  assert.equal(await stored(again), 20);
  assert.equal(again.seen.replaced, 0);
});

test('offline progress on an old revision gives way to what another device saved', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  const laptop = await browser(api);
  await phone.playAndSend(10);
  const tablet = await browser(api);
  tablet.net.offline = true;
  await tablet.playAndSend(15);
  await phone.playAndSend(30);
  const again = await browser(api, tablet.storage);
  await again.sync.push();
  assert.equal(again.xp(), 30);
  assert.equal(again.seen.replaced, 1);
  assert.equal(await stored(laptop), 30);
});

test('a write that arrived without its answer does not make this device look behind', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  phone.net.loseReply = true;
  await phone.playAndSend(10);
  assert.equal(await stored(phone), 10);
  phone.net.loseReply = false;
  await phone.playAndSend(20);
  assert.equal(await stored(phone), 20);
  assert.equal(phone.seen.replaced, 0);

  // The same, with the answer lost, then offline play, then a reload.
  phone.net.loseReply = true;
  await phone.playAndSend(30);
  phone.net.offline = true;
  await phone.playAndSend(40);
  const again = await browser(api, phone.storage);
  await again.sync.push();
  assert.equal(await stored(again), 40);
  assert.equal(again.seen.replaced, 0);
});

test('a lost answer and nothing more played: reopening changes nothing and says nothing', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  phone.net.loseReply = true;
  await phone.playAndSend(10);
  const again = await browser(api, phone.storage);
  await again.sync.push();
  assert.equal(again.xp(), 10);
  assert.equal(again.seen.replaced, 0);
  assert.equal(await stored(again), 10);
});

test('a lost answer is no pass once another device has written', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  phone.net.loseReply = true;
  await phone.playAndSend(10);
  const laptop = await browser(api);
  await laptop.playAndSend(50);
  phone.net.loseReply = false;
  await phone.playAndSend(11);
  assert.equal(await stored(phone), 50);
  assert.equal(phone.xp(), 50);
});

test('changes made while a write is on its way are sent after it, not refused', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  const { gate, open } = hold();
  phone.net.gate = gate;
  phone.play(1);
  const first = phone.sync.push();
  phone.play(2);
  const second = phone.sync.push();
  phone.play(3);
  const third = phone.sync.push();
  phone.net.gate = null;
  open();
  await Promise.all([first, second, third]);
  assert.equal(phone.seen.together, 1);
  assert.equal(await stored(phone), 3);
  assert.equal(phone.seen.replaced, 0);
  assert.equal(phone.sync.current().synced, phone.sync.current().save.savedAt);
});

test('a closing page does not wait its turn, in whichever order the two arrive', async (t) => {
  for (const order of ['first write first', 'closing write first']) {
    const api = await start(t);
    const phone = await browser(api);
    const slow = hold();
    phone.net.gate = slow.gate;
    phone.play(1);
    const first = phone.sync.push();
    const closing = hold();
    phone.net.gate = closing.gate;
    phone.play(2);
    const second = phone.sync.push({ keepalive: true });
    phone.net.gate = null;
    const [a, b] = order === 'first write first' ? [slow, closing] : [closing, slow];
    a.open();
    await (order === 'first write first' ? first : second);
    b.open();
    await Promise.all([first, second]);
    assert.equal(await stored(phone), 2, order);
    assert.equal(phone.xp(), 2, order);
    assert.equal(phone.seen.replaced, 0, order);
    await phone.playAndSend(3);
    assert.equal(await stored(phone), 3, order);
  }
});

test('a closing page gets its save in although an earlier answer was lost', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  phone.net.loseReply = true;
  await phone.playAndSend(10);
  // The page closes: no answer is ever read, so there is no second try.
  phone.play(20);
  await phone.sync.push({ keepalive: true });
  assert.equal(await stored(phone), 20);
});

test('a refusal that comes back before the closing write’s answer takes nothing back', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  const slow = hold();
  phone.net.gate = slow.gate;
  phone.play(1);
  const first = phone.sync.push();
  const answer = hold();
  phone.net.gate = null;
  phone.net.replyGate = answer.gate;
  phone.play(2);
  const second = phone.sync.push({ keepalive: true });
  phone.net.replyGate = null;
  // Let the second reach the server before the first is let go.
  while ((await stored(phone)) !== 2) await new Promise((resolve) => setImmediate(resolve));
  phone.play(3);
  slow.open();
  await first;
  assert.equal(phone.xp(), 3);
  answer.open();
  await second;
  assert.equal(phone.seen.replaced, 0);
  await phone.sync.push();
  assert.equal(await stored(phone), 3);
});

test('reset and import still replace the save, and a stale device has to ask twice', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  await phone.playAndSend(500);
  const reset = (device) => {
    device.sync.edit({ ...initialState(), savedAt: Math.max(++clock, device.sync.current().save.savedAt + 1) });
    return device.sync.push();
  };
  await reset(phone);
  assert.equal(await stored(phone), 0);

  const laptop = await browser(api);
  await phone.playAndSend(40);
  await reset(laptop);
  assert.equal(await stored(phone), 40);
  await reset(laptop);
  assert.equal(await stored(phone), 0);
  // An imported file with an older clock on it is still the newest change here.
  await laptop.playAndSend(900);
  assert.equal(await stored(phone), 900);
});

test('coming back to a tab takes newer progress, but never over unsent changes', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  const laptop = await browser(api);
  await phone.playAndSend(100);
  laptop.sync.receive((await laptop.call('GET', '/me')).body);
  assert.equal(laptop.xp(), 100);
  await laptop.playAndSend(101);
  assert.equal(await stored(phone), 101);

  phone.net.offline = true;
  phone.play(7);
  phone.sync.receive((await phone.call('GET', '/me')).body);
  assert.equal(phone.xp(), 7);
});

test('two tabs of one browser share the copy and do not refuse each other', async (t) => {
  const api = await start(t);
  const one = await browser(api);
  const two = await browser(api, one.storage);
  // What the storage event does in the game.
  const tell = (tab) => tab.sync.heard(tab.cache());
  await one.playAndSend(10);
  tell(two);
  assert.equal(two.xp(), 10);
  await two.playAndSend(20);
  assert.equal(await stored(one), 20);
  tell(one);
  assert.equal(one.xp(), 20);
  await one.playAndSend(30);
  assert.equal(await stored(one), 30);
  assert.equal(one.seen.replaced + two.seen.replaced, 0);
});

test('a tab left on a replaced copy takes the other tab’s, even though its own is newer by the clock', async (t) => {
  const api = await start(t);
  const one = await browser(api);
  const two = await browser(api, one.storage);
  const phone = await browser(api);
  await phone.playAndSend(500);
  two.net.offline = true;
  two.play(3);
  await one.playAndSend(1);
  assert.equal(one.xp(), 500);
  two.sync.heard(one.cache());
  assert.equal(two.xp(), 500);
});

test('a tab opened long ago is still heard by one opened since', async (t) => {
  const api = await start(t);
  const early = await browser(api);
  await early.playAndSend(10);
  const late = await browser(api, early.storage);
  await early.playAndSend(20);
  late.sync.heard(early.cache());
  assert.equal(late.xp(), 20);
  await late.playAndSend(30);
  assert.equal(await stored(early), 30);
  assert.equal(late.seen.replaced, 0);
});

test('two writes built on one revision cannot both get in', async (t) => {
  const api = await start(t);
  const { call, user } = await signedIn(api, ADA);
  const results = await Promise.all([1, 2, 3].map((n) => call('PUT', '/save', write(user.id, save(n, n), 0, `device-${n}`))));
  assert.deepEqual(results.map((r) => r.body.stored).sort(), [false, false, true]);
});

test('a tab from before revisions is told to reload, and writes nothing', async (t) => {
  const api = await start(t);
  const { call, user } = await signedIn(api, ADA);
  assert.equal((await call('PUT', '/save', { userId: user.id, save: save(1, 1) })).status, 400);
  for (const bad of [{ base: -1 }, { base: '0' }, { base: 1.5 }, { writeId: 7 }, { writeId: 'x'.repeat(65) }]) {
    assert.equal((await call('PUT', '/save', { ...write(user.id, save(1, 1)), ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal(await api.db.getSave(user.id), null);
});

test('a copy cached before revisions keeps unsent progress, unless another device has written since', async (t) => {
  const api = await start(t);
  const { call, user } = await signedIn(api, ADA);
  // A row as the migration leaves it: there, at revision 0.
  const row = async () => (await call('GET', '/me')).body;
  const old = (value) => ({ save: value, sync: null });
  const server = { save: save(10, 100), revision: 0 };
  assert.equal(openReplica(server, old(save(20, 200)), {}, 'a').save.xp, 20);
  assert.equal(openReplica(server, old(save(20, 200)), {}, 'a').base, 0);
  assert.equal(openReplica(server, old(save(5, 50)), {}, 'a').save.xp, 10);
  assert.equal(openReplica(server, old(save(10, 100)), {}, 'a').synced, 100);

  await call('PUT', '/save', write(user.id, save(10, 100)));
  const storage = new Map([[cacheKey(user.id), JSON.stringify(save(20, 200))]]);
  const device = await browser(api, storage);
  await device.sync.push();
  assert.equal((await row()).save.xp, 10);
  assert.equal(device.xp(), 10);
  assert.equal(device.seen.replaced, 1);
});

test('the migration keeps every saved row, at revision 0', async (t) => {
  const client = await PGlite.create();
  t.after(() => client.close());
  const run = (name) => client.exec(readFileSync(new URL(`../drizzle/${name}.sql`, import.meta.url), 'utf8'));
  await run('0000_flawless_korg');
  await run('0001_invites');
  const data = JSON.stringify(save(42, 7));
  await client.exec(`insert into users (id, username) values ('1', 'ada'); insert into saves (user_id, data, saved_at) values ('1', '${data}', 7)`);
  await run('0002_realms');
  const { rows } = await client.query('select data::text as data, saved_at, revision, write_id from saves');
  assert.deepEqual(rows.map((r) => ({ ...r, saved_at: Number(r.saved_at) })), [{ data, saved_at: 7, revision: 0, write_id: null }]);
});

test('a copy that gives way is set aside first, and survives a reload', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  const laptop = await browser(api);
  await phone.playAndSend(100);
  await laptop.playAndSend(5);
  assert.equal(laptop.xp(), 100);
  assert.deepEqual(laptop.kept(), [5]);
  assert.equal(laptop.seen.kept, true);
  const again = await browser(api, laptop.storage);
  assert.deepEqual(again.kept(), [5]);
  // Restoring is an ordinary change: it is saved like one.
  await again.playAndSend(5);
  assert.equal(await stored(phone), 5);
});

test('offline progress on an old revision is set aside, not dropped, and only the last few are held', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  const laptop = await browser(api);
  for (let n = 1; n <= KEPT + 2; n++) {
    await phone.playAndSend(100 + n);
    await laptop.playAndSend(n, own(n));
  }
  assert.deepEqual(laptop.kept(), [5, 4, 3]);
  laptop.net.offline = true;
  await laptop.playAndSend(77, own(77));
  await phone.playAndSend(200);
  const again = await browser(api, laptop.storage);
  await again.sync.push();
  assert.equal(again.xp(), 200);
  assert.equal(again.kept()[0], 77);
});

test('nothing is set aside when nothing unsent gives way', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  const laptop = await browser(api);
  await phone.playAndSend(100);
  laptop.sync.receive((await laptop.call('GET', '/me')).body);
  assert.equal(laptop.xp(), 100);
  assert.equal(laptop.seen.kept, false);
  await phone.playAndSend(120);
  const again = await browser(api, laptop.storage);
  assert.equal(again.xp(), 120);
  assert.deepEqual(again.kept(), []);
});

test('an older copy from before revisions is set aside as it gives way at sign-in', async (t) => {
  const api = await start(t);
  const { call, user } = await signedIn(api, ADA);
  await call('PUT', '/save', write(user.id, save(10, 100)));
  const device = await browser(api, new Map([[cacheKey(user.id), JSON.stringify({ ...save(7, 50), ...own(1) })]]));
  assert.equal(device.xp(), 10);
  assert.deepEqual(device.kept(), [7]);
  assert.equal(device.arrived, true);
});

test('a tab that gives way to another tab keeps its unsent changes', async (t) => {
  const api = await start(t);
  const one = await browser(api);
  const two = await browser(api, one.storage);
  const phone = await browser(api);
  await phone.playAndSend(500);
  two.net.offline = true;
  two.play(3);
  await two.sync.push();
  await one.playAndSend(1);
  two.sync.heard(one.cache());
  assert.equal(two.xp(), 500);
  assert.ok(two.kept().includes(3));
});

// ---------- old and new code side by side ----------

test('an answer without a revision (an older server) leaves the record whole', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  await phone.playAndSend(10);
  phone.net.answer = { stored: true };
  await phone.playAndSend(20);
  assert.equal(phone.sync.current().base, 1);
  assert.deepEqual(phone.cache().sync.base, 1);
  assert.equal(phone.sync.current().synced, phone.sync.current().save.savedAt);
  // Refused by it: there is nothing to take, and nothing here is touched.
  phone.net.answer = { stored: false };
  await phone.playAndSend(30);
  assert.equal(phone.xp(), 30);
  assert.equal(phone.seen.failed, true);
  assert.equal(phone.seen.replaced, 0);
  // And it sends no revision at sign-in either.
  const { aside, ...again } = openReplica({ save: save(1, 1) }, phone.cache(), {}, 'x');
  assert.equal(aside, undefined);
  assert.equal(again.base, 1);
  assert.equal(again.save.xp, 30);
  phone.sync.receive({ save: save(1, 1) });
  assert.equal(phone.xp(), 30);
  // With nothing to send, its save is still not taken without a revision to place it by, at sign-in or later.
  phone.net.answer = { stored: true };
  await phone.playAndSend(40);
  const synced = phone.sync.current();
  phone.sync.receive({ save: save(1, 1) });
  assert.equal(phone.xp(), 40);
  assert.equal(openReplica({ save: save(1, 1) }, phone.cache(), {}, 'x').base, synced.base);
});

test('a row written without counting a revision (rolled-back code) is not undone', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'jsa-rollback-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const folder = join(dir, 'db');
  let db = await openLocal(folder);
  await db.syncAccounts([ADA]);
  const api = await start(t, [], { store: () => db });
  t.after(() => db.close());
  const phone = await browser(api);
  await phone.playAndSend(10);

  // Old code replaces the save the way it always did: by `savedAt` alone.
  await db.close();
  const raw = await PGlite.create(folder);
  const newer = JSON.stringify(save(999, clock + 1000));
  await raw.query('update saves set data = $1, saved_at = $2', [newer, clock + 1000]);
  await raw.close();
  db = await openLocal(folder);

  // The browser's revision still matches and its write id too, but its save is the older one.
  await phone.playAndSend(11);
  assert.equal(await stored(phone), 999);
  assert.equal(phone.xp(), 999);
  assert.deepEqual(phone.kept(), [11]);
  await phone.playAndSend(1000);
  assert.equal(await stored(phone), 1000);
});

test('a save from a tab running old code is taken as played here, and sent', async (t) => {
  for (const carried of [false, true]) {
    const api = await start(t);
    const phone = await browser(api);
    await phone.playAndSend(10);
    const record = JSON.parse(phone.storage.get(cacheKey(phone.user.id)));
    // Old code writes its whole state: with no record, or with one it read earlier and never updates.
    const { sync: copied, ...rest } = record;
    const old = { ...rest, xp: 15, savedAt: record.savedAt + 5, ...(carried && { sync: copied }) };
    const written = parseCache(JSON.stringify(old));
    assert.equal(written.own, false, `carried ${carried}`);
    const before = phone.sync.current();
    phone.sync.heard(written);
    assert.equal(phone.xp(), 15);
    assert.deepEqual([phone.sync.current().base, phone.sync.current().from, phone.sync.current().id, phone.sync.current().synced], [before.base, before.from, before.id, before.synced]);
    assert.equal(phone.cache().own, true);
    await phone.sync.push();
    assert.equal(await stored(phone), 15);
    // It holds everything there was, so no kept slot is spent.
    assert.deepEqual(phone.kept(), []);
    phone.sync.heard({ ...written, save: { ...written.save, xp: 16, savedAt: written.save.savedAt + 1 } });
    assert.deepEqual(phone.kept(), []);
    // An older one changes nothing.
    phone.sync.heard({ ...written, save: { ...written.save, xp: 1, savedAt: 1 } });
    assert.equal(phone.xp(), 16);
  }
});

test('a copy last written by old code still sends from the revision it was built on', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  await phone.playAndSend(10);
  const record = JSON.parse(phone.storage.get(cacheKey(phone.user.id)));
  phone.storage.set(cacheKey(phone.user.id), JSON.stringify({ ...record, xp: 15, savedAt: record.savedAt + 5 }));
  const again = await browser(api, phone.storage);
  await again.sync.push();
  assert.equal(await stored(again), 15);
});

test('a request that hangs is given up, and saving goes on', { timeout: 10_000 }, async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  phone.net.hang = true;
  phone.play(1);
  const hung = phone.sync.push();
  phone.net.hang = false;
  phone.play(2);
  const next = phone.sync.push();
  await Promise.all([hung, next]);
  assert.equal(await stored(phone), 2);
});

test('commit says whether the server took the change', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  const laptop = await browser(api);
  phone.play(1);
  assert.equal(await phone.sync.commit(), 'saved');
  laptop.play(2);
  assert.equal(await laptop.sync.commit(), 'refused');
  assert.equal(laptop.xp(), 1);
  laptop.net.offline = true;
  laptop.play(3);
  assert.equal(await laptop.sync.commit(), 'unsent');
  assert.equal(laptop.xp(), 3);
});

test('a full browser drops the oldest copy to make room for the newest', () => {
  const storage = new Map();
  const full = disk(storage);
  const limited = { ...full, key: full.key, setItem: (k, v) => {
    if (!storage.has(k) && storage.size >= 2) throw new Error('quota');
    storage.set(k, v);
  } };
  Object.defineProperty(limited, 'length', { get: () => storage.size });
  for (const xp of [1, 2, 3]) keepCopy(limited, 'k', { ...save(xp, xp), ...own(xp) }, 1000 + xp);
  assert.deepEqual(keptCopies(limited, 'k').map((c) => c.save.xp), [3, 2]);
  keepCopy(limited, 'k', save(0, 9));
  assert.equal(keptCopies(limited, 'k').length, 2);
});

test('a copy that contains an older one takes its place, and one that does not is held beside it', () => {
  const storage = new Map();
  const local = disk(storage);
  const xps = () => keptCopies(local, 'k').map((c) => c.save.xp);
  assert.equal(keepCopy(local, 'k', { ...save(1, 1), ...own(1) }, 1001), true);
  keepCopy(local, 'k', { ...save(2, 2), ...own(2) }, 1002);
  keepCopy(local, 'k', { ...save(1, 9), ...own(1) }, 1003);
  assert.deepEqual(xps(), [1, 2]);
  keepCopy(local, 'k', { ...save(5, 10), forge: { ...own(1).forge, ...own(2).forge } }, 1004);
  assert.deepEqual(xps(), [5]);
});

test('a save contains another only with all of its progress', () => {
  const whole = {
    ...save(50, 1), rebirths: 1, interviews: [{ date: 'd', score: 1, total: 2 }], forge: { a: true }, bosses: { b: true },
    trophies: { c: 'd' }, qstats: { q: { seen: 3, wrong: 1, box: 1 } },
  };
  assert.equal(covers(whole, whole), true);
  for (const less of [{ xp: 49 }, { rebirths: 0 }, { interviews: [] }, { forge: {} }, { bosses: {} }, { trophies: {} }, { qstats: {} }, { qstats: { q: { seen: 2, wrong: 0, box: 4 } } }]) {
    assert.equal(covers({ ...whole, ...less }, whole), false, JSON.stringify(less));
    assert.equal(covers(whole, { ...whole, ...less }), true, JSON.stringify(less));
  }
});

test('rebirths, trophies and interviews alone are worth keeping; an empty save is not', () => {
  const local = disk(new Map());
  assert.equal(keepCopy(local, 'k', save(0, 1)), false);
  for (const some of [{ rebirths: 1 }, { trophies: { a: 'd' } }, { interviews: [{ date: 'd', score: 1, total: 2 }] }]) {
    assert.equal(keepCopy(disk(new Map()), 'k', { ...save(0, 1), ...some }), true, JSON.stringify(some));
  }
});

test('when storage refuses the write, nothing is given up and nothing is claimed', () => {
  const storage = new Map();
  const local = disk(storage);
  for (const xp of [1, 2]) keepCopy(local, 'k', { ...save(xp, xp), ...own(xp) }, 1000 + xp);
  const before = [...storage];
  const refusing = disk(storage);
  Object.defineProperty(refusing, 'length', { get: () => storage.size });
  // Room for what was there, never for this one.
  refusing.setItem = (k, v) => {
    if (v.includes('challenge-3')) throw new Error('quota');
    storage.set(k, v);
  };
  assert.equal(keepCopy(refusing, 'k', { ...save(3, 3), ...own(3) }), false);
  assert.deepEqual([...storage].sort(), before.sort());
});

test('restoring a copy makes its place, not the oldest one, free for what it replaces', () => {
  const storage = new Map();
  const local = disk(storage);
  for (const n of [1, 2, 3]) keepCopy(local, 'k', { ...save(n, n), ...own(n) }, 1000 + n);
  keepCopy(local, 'k', { ...save(4, 4), ...own(4) }, 2000, 1003);
  assert.deepEqual(keptCopies(local, 'k').map((c) => c.save.xp), [4, 2, 1]);
  // With the browser full too, it is the restored one that makes room.
  const full = disk(storage);
  Object.defineProperty(full, 'length', { get: () => storage.size });
  full.setItem = (k, v) => {
    if (storage.size >= 3) throw new Error('quota');
    storage.set(k, v);
  };
  keepCopy(full, 'k', { ...save(5, 5), ...own(5) }, 3000, 1002);
  assert.deepEqual(keptCopies(local, 'k').map((c) => c.save.xp), [5, 4, 1]);
});

// The laptop's tab from before the deploy, loaded at 1000 XP, while the phone went on to 2000.
test('a far-behind tab on old code is set aside, and the newer progress stays', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  await phone.playAndSend(1000);
  const oldTab = phone.sync.current().save;
  await phone.playAndSend(2000);
  const laptop = await browser(api);
  for (const xp of [1010, 1020]) {
    const answered = { ...oldTab, xp, savedAt: laptop.sync.current().save.savedAt + xp };
    laptop.storage.set(cacheKey(laptop.user.id), JSON.stringify(answered));
    laptop.sync.heard(parseCache(JSON.stringify(answered)));
    assert.equal(laptop.xp(), 2000);
    // The shared copy is put right, for whichever tab opens next.
    assert.equal(laptop.cache().save.xp, 2000);
    assert.equal(laptop.cache().own, true);
  }
  await laptop.sync.push();
  assert.equal(await stored(laptop), 2000);
  // The later answer contains the earlier one, and it is said once.
  assert.deepEqual(laptop.kept(), [1020]);
  assert.equal(laptop.seen.oldTab, 1);
  assert.equal(laptop.seen.kept, true);
});

test('a tab on old code that has everything is still taken', async (t) => {
  const api = await start(t);
  const phone = await browser(api);
  await phone.playAndSend(1500);
  const { savedAt, ...line } = phone.sync.current().save;
  phone.sync.heard(parseCache(JSON.stringify({ ...line, xp: 1510, savedAt: savedAt + 5 })));
  await phone.sync.push();
  assert.equal(await stored(phone), 1510);
  assert.equal(phone.seen.oldTab, undefined);
});

test('a copy a far-behind old tab left in the browser is not sent, and is set aside with a notice', async (t) => {
  const api = await start(t);
  const { call, user } = await signedIn(api, ADA);
  // The server's copy is from before the deploy: still at revision 0, so a write on 0 would get in.
  await call('PUT', '/save', write(user.id, save(2000, 100)));
  const server = (await call('GET', '/me')).body;
  const left = { save: { ...save(1010, 900), ...own(1) }, sync: null, own: false };
  const opened = openReplica({ ...server, revision: 0 }, left, {}, 'a');
  assert.equal(opened.save.xp, 2000);
  assert.equal(opened.synced, 100);
  assert.equal(opened.aside.xp, 1010);
  const device = await browser(api, new Map([[cacheKey(user.id), JSON.stringify(left.save)]]));
  assert.equal(device.arrived, true);
  assert.deepEqual(device.kept(), [1010]);
});

test('a leftover copy the account already contains gives way without a word', async (t) => {
  const api = await start(t);
  const { call, user } = await signedIn(api, ADA);
  await call('PUT', '/save', write(user.id, save(2000, 100)));
  for (const savedAt of [50, 900]) {
    const device = await browser(api, new Map([[cacheKey(user.id), JSON.stringify(save(1010, savedAt))]]));
    assert.equal(device.xp(), 2000);
    assert.equal(device.arrived, false);
    assert.deepEqual(device.kept(), []);
    await device.sync.push();
    assert.equal(await stored(device), 2000);
  }
});

test('a storage that will not take a dropped copy back does not throw', () => {
  const storage = new Map();
  const local = disk(storage);
  for (const xp of [1, 2, 3]) keepCopy(local, 'k', { ...save(xp, xp), ...own(xp) }, 1000 + xp);
  let refused = 0;
  const shut = disk(storage);
  Object.defineProperty(shut, 'length', { get: () => storage.size });
  shut.setItem = () => { refused++; throw new Error('quota'); };
  assert.equal(keepCopy(shut, 'k', { ...save(4, 4), ...own(4) }), false);
  // Once for each try at the new one, and once for each copy it then tried to put back.
  assert.equal(refused, 7);
});
