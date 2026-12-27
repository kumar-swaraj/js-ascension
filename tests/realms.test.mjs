import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { RANKS, TRIAL, standing } from '../src/game/rank.ts';
import { BANK, COUNTED } from '../src/server/bank.ts';
import { REALMS } from '../src/server/realms.ts';
import { ADA, BOB, KRATOS, save, signedIn, start, write } from './helpers.mjs';

const DAY = 24 * 60 * 60 * 1000;
const root = new URL('../', import.meta.url);

// A save with that many questions mastered and bosses beaten.
const progress = (mastered, bosses, savedAt = 1) => ({
  ...save(0, savedAt),
  qstats: Object.fromEntries(COUNTED.questions.slice(0, mastered).map((id) => [id, { seen: 1, wrong: 0, box: 1 }])),
  bosses: Object.fromEntries(COUNTED.regions.slice(0, bosses).map((id) => [id, true])),
});
const share = (percent) => Math.ceil((percent * COUNTED.questions.length) / 100);
const rankFor = (mastered, bosses) => standing(progress(mastered, bosses), COUNTED).rank;

test('each rank needs both its bosses and its share of questions', () => {
  const ladder = [['D', 1, 5], ['C', 2, 15], ['B', 4, 30], ['A', 6, 50], ['S', 8, 70], ['SS', 8, 90]];
  assert.equal(rankFor(0, 0), 'E');
  for (const [rank, bosses, percent] of ladder) {
    const below = RANKS[RANKS.indexOf(rank) - 1];
    assert.equal(rankFor(share(percent), bosses), rank);
    assert.equal(rankFor(share(percent) - 1, bosses), below, `${rank} short of questions`);
    if (rank !== 'SS') assert.equal(rankFor(share(percent), bosses - 1), below, `${rank} short of a boss`);
  }
  assert.equal(rankFor(COUNTED.questions.length, 0), 'E');
  assert.equal(rankFor(COUNTED.questions.length, 8), 'SS');
});

test('SSS is the owner’s alone, and made-up progress counts for nothing', () => {
  assert.equal(standing(progress(0, 0), COUNTED, true).rank, 'SSS');
  assert.equal(standing(progress(COUNTED.questions.length, 8), COUNTED).next, null);
  const forged = { qstats: Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`x-${i}`, { box: 4 }])), bosses: { a: true, b: true, constructor: true } };
  assert.deepEqual(standing(forged, COUNTED), standing(progress(0, 0), COUNTED));
  assert.equal(standing({ qstats: { [COUNTED.questions[0]]: null }, bosses: { [COUNTED.regions[0]]: 'yes' } }, COUNTED).bosses, 0);
});

test('the mark shows how far into the rank, and the next requirement is named', () => {
  const at = (mastered, bosses) => standing(progress(mastered, bosses), COUNTED);
  // B is 4 bosses and 30%; A is 6 and 50%.
  assert.equal(at(share(30), 4).mark, '-');
  assert.equal(at(share(40), 5).mark, '');
  assert.equal(at(share(48), 6).rank, 'B');
  assert.equal(at(share(48), 6).mark, '+');
  assert.deepEqual(at(share(30), 4).next, { rank: 'A', bosses: 6, mastered: share(50) });
  // S to SS adds no boss, so only the questions move the mark.
  assert.equal(at(share(72), 8).mark, '-');
  assert.equal(at(share(89), 8).mark, '+');
});

test('the server counts the same bank as the game', () => {
  const files = readdirSync(new URL('src/data/questions/', root)).filter((f) => f.endsWith('.json'));
  const onDisk = files.flatMap((f) => JSON.parse(readFileSync(new URL(`src/data/questions/${f}`, root), 'utf8')).map((q) => q.id));
  assert.deepEqual([...COUNTED.questions].sort(), onDisk.sort());
});

test('nothing that reaches the browser imports the realms or names one', () => {
  const files = readdirSync(new URL('src/', root), { recursive: true })
    .filter((f) => /\.tsx?$/.test(f) && !f.startsWith('server') && !f.startsWith('app/api'));
  assert.ok(files.includes('App.tsx'));
  for (const file of files) {
    const text = readFileSync(new URL(`src/${file}`, root), 'utf8');
    assert.doesNotMatch(text, /server\/(realms|bank)|from '\.\/(realms|bank)\.ts'/, file);
    for (const realm of REALMS) assert.ok(!text.includes(realm.name), `${file} names ${realm.name}`);
  }
});

const cards = async (client) => (await client.call('GET', '/realms')).body.realms;
const hidden = (body) => !/reactor|twin|isles/i.test(JSON.stringify(body));

// Gives a player a stored save, as the game would.
async function give(api, player, value) {
  const { revision } = await api.db.readSave(player.user.id);
  assert.equal((await player.call('PUT', '/save', write(player.user.id, value, revision))).body.stored, true);
}

async function world(t) {
  const api = await start(t, [KRATOS, ADA, BOB]);
  const [owner, ada, bob] = [await signedIn(api, KRATOS), await signedIn(api, ADA), await signedIn(api, BOB)];
  return { api, owner, ada, bob };
}

const trial = (player) => player.call('POST', '/trial', { userId: player.user.id });
const submit = (player, attempt, answers) => player.call('POST', '/trial/submit', { userId: player.user.id, attempt, answers });
// The test finds the answers in the bank, as anyone could: the repository is public.
const right = (questions, count) => questions.map((q, i) => {
  const found = BANK.find((b) => b.question === q.question && b.code === q.code && JSON.stringify(b.options) === JSON.stringify(q.options));
  return i < count ? found.answer : (found.answer + 1) % 4;
});

test('a player sees their own realms, a nameless next one and only a hint beyond', async (t) => {
  const { api, owner, ada } = await world(t);
  assert.equal((await api.client()('GET', '/realms')).status, 401);
  const seen = await cards(ada);
  assert.deepEqual(seen, [
    { state: 'open', id: 'origin', order: 1, name: 'The Origin Realm', built: true },
    { state: 'next', order: 2, rank: 'A', trial: { state: 'locked' } },
    { state: 'beyond' },
  ]);
  assert.ok(hidden(seen));
  assert.ok(hidden((await ada.call('GET', '/me')).body));
  assert.deepEqual((await cards(owner)).map((r) => [r.state, r.name]), [['open', 'The Origin Realm'], ['open', 'The Reactor'], ['open', 'The Twin Isles']]);
  assert.equal((await trial(owner)).status, 409);
});

test('a trial needs the rank the server counts from the stored save', async (t) => {
  const { api, ada } = await world(t);
  assert.equal((await trial(ada)).status, 403);
  await give(api, ada, progress(share(50), 5, 1));
  assert.equal((await ada.call('POST', '/trial', { userId: ada.user.id, rank: 'SSS', realm: 'reactor', save: progress(879, 8) })).status, 403);
  await give(api, ada, progress(share(50), 6, 2));
  assert.equal((await cards(ada))[1].trial.state, 'ready');
  assert.equal((await ada.call('POST', '/trial', { userId: 'someone-else' })).status, 409);
  assert.equal((await api.client()('POST', '/trial', { userId: ada.user.id })).status, 401);
  assert.equal((await trial(ada)).status, 200);
});

test('a trial is 20 JavaScript questions with nothing that gives the answer away', async (t) => {
  const { api, ada } = await world(t);
  await give(api, ada, progress(share(50), 6));
  const { body } = await trial(ada);
  assert.equal(body.questions.length, TRIAL.size);
  assert.ok(body.remainingMs <= TRIAL.ms && body.remainingMs > TRIAL.ms - 5000);
  assert.ok(hidden(body));
  for (const q of body.questions) assert.deepEqual(Object.keys(q).filter((k) => !['difficulty', 'question', 'code', 'check', 'options'].includes(k)), []);
  const found = body.questions.map((q) => BANK.find((b) => b.question === q.question && b.code === q.code));
  assert.equal(new Set(found.map((q) => q.id)).size, TRIAL.size);
  assert.equal(new Set(found.map((q) => q.topic)).size, TRIAL.size);
  assert.ok(found.every((q) => q.difficulty > 1));
  // Asking again, or many at once, draws nothing new.
  const again = await Promise.all([trial(ada), trial(ada), trial(ada)]);
  for (const each of again) assert.equal(each.body.attempt, body.attempt);
});

test('16 of 20 passes and opens the realm, once; the next then waits for its own rank', async (t) => {
  const { api, ada, bob } = await world(t);
  await give(api, ada, progress(share(50), 6));
  const { attempt, questions } = (await trial(ada)).body;
  const answers = right(questions, 16);
  assert.equal((await submit(bob, attempt, answers)).status, 409);
  for (const bad of [answers.slice(1), [...answers.slice(1), 4], [...answers.slice(1), '1'], 'all']) {
    assert.equal((await submit(ada, attempt, bad)).status, 400);
  }
  const [one, two] = await Promise.all([submit(ada, attempt, answers), submit(ada, attempt, right(questions, 20))]);
  assert.deepEqual([one.status, two.status].sort(), [200, 409]);
  const done = [one, two].find((r) => r.status === 200).body;
  assert.equal(done.passed, true);
  assert.deepEqual(done.realm, { name: 'The Reactor', built: false });
  assert.deepEqual(Object.keys(done).sort(), ['passed', 'realm', 'retryAt', 'score', 'total']);
  assert.deepEqual(await api.db.realmsHeld(ada.user.id), ['reactor']);
  assert.deepEqual((await cards(ada)).map((r) => [r.state, r.name, r.rank, r.trial?.state]), [
    ['open', 'The Origin Realm', undefined, undefined],
    ['open', 'The Reactor', undefined, undefined],
    ['next', undefined, 'S', 'locked'],
  ]);
  assert.ok(!/twin|isles/i.test(JSON.stringify(await cards(ada))));
  // Losing the rank afterwards (reincarnation) takes no realm away.
  await give(api, ada, progress(0, 0, 9));
  assert.equal((await cards(ada))[1].state, 'open');
});

test('a fail closes the trial for a day', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const { api, ada } = await world(t);
  await give(api, ada, progress(share(50), 6));
  const first = (await trial(ada)).body;
  const failed = (await submit(ada, first.attempt, right(first.questions, 15))).body;
  assert.equal(failed.passed, false);
  assert.equal(failed.score, 15);
  assert.equal(failed.realm, null);
  assert.equal(failed.retryAt, Date.now() + DAY);
  assert.ok(hidden(failed));
  assert.equal((await trial(ada)).status, 409);
  assert.deepEqual((await cards(ada))[1].trial, { state: 'cooling', retryAt: failed.retryAt });
  t.mock.timers.setTime(failed.retryAt - 1000);
  assert.equal((await trial(ada)).status, 409);
  t.mock.timers.setTime(failed.retryAt + 1000);
  const second = await trial(ada);
  assert.equal(second.status, 200);
  assert.notEqual(second.body.attempt, first.attempt);
});

test('running out of time is a fail, submitted late or not at all', async (t) => {
  const now = 1_800_000_000_000;
  t.mock.timers.enable({ apis: ['Date'], now });
  const { api, ada, bob } = await world(t);
  await give(api, ada, progress(share(50), 6));
  await give(api, bob, progress(share(50), 6));
  const late = (await trial(ada)).body;
  const dropped = (await trial(bob)).body;
  // A little late is the network; more than that is too late.
  t.mock.timers.setTime(now + TRIAL.ms + 31_000);
  assert.equal((await submit(ada, late.attempt, right(late.questions, 20))).status, 410);
  assert.deepEqual(await api.db.realmsHeld(ada.user.id), []);
  assert.equal((await submit(ada, late.attempt, right(late.questions, 20))).status, 409);
  assert.equal((await cards(ada))[1].trial.retryAt, now + TRIAL.ms + DAY);
  assert.equal((await cards(bob))[1].trial.state, 'cooling');
  assert.equal((await trial(bob)).status, 409);
  t.mock.timers.setTime(now + TRIAL.ms + DAY + 1000);
  assert.notEqual((await trial(bob)).body.attempt, dropped.attempt);

  const inTime = (await trial(ada)).body;
  t.mock.timers.setTime(Date.now() + TRIAL.ms + 20_000);
  assert.equal((await submit(ada, inTime.attempt, right(inTime.questions, 20))).body.passed, true);
});

test('starting and submitting trials is limited', async (t) => {
  const { api, ada } = await world(t);
  await give(api, ada, progress(share(50), 6));
  let running;
  for (let n = 0; n < 6; n++) {
    running = await trial(ada);
    assert.equal(running.status, 200);
  }
  assert.equal((await trial(ada)).status, 429);
  // Handing it in is counted apart.
  const { attempt, questions } = running.body;
  for (let n = 0; n < 6; n++) assert.equal((await submit(ada, `${attempt}x`, right(questions, 0))).status, 409);
  assert.equal((await submit(ada, attempt, right(questions, 0))).status, 429);
});

test('only the owner can list players or open and close a realm for one', async (t) => {
  const { api, owner, ada, bob } = await world(t);
  const access = { userId: ada.user.id, realm: 'twin-isles' };
  for (const [method, data] of [['GET'], ['POST', access], ['DELETE', access]]) {
    assert.equal((await ada.call(method, '/players', data)).status, 403, method);
    assert.equal((await api.client()(method, '/players', data)).status, 401, method);
  }
  assert.deepEqual(await api.db.realmsHeld(ada.user.id), []);
  for (const bad of [{ realm: 'origin' }, { realm: 'nowhere' }, { userId: 'nobody' }, { userId: owner.user.id }]) {
    assert.equal((await owner.call('POST', '/players', { ...access, ...bad })).status, 400, JSON.stringify(bad));
  }

  assert.equal((await owner.call('POST', '/players', access)).status, 200);
  assert.equal((await owner.call('POST', '/players', access)).status, 200);
  const list = (await owner.call('GET', '/players')).body;
  assert.deepEqual(list.realms, [{ id: 'reactor', name: 'The Reactor' }, { id: 'twin-isles', name: 'The Twin Isles' }]);
  assert.deepEqual(list.players.map((p) => p.username), ['ada', 'bob']);
  // Nobody is told anybody else's rank or progress.
  assert.deepEqual(Object.keys(list.players[0]).sort(), ['id', 'realms', 'username']);
  assert.deepEqual(list.players[0].realms.map((r) => [r.id, r.how]), [['twin-isles', 'granted']]);
  // A later realm granted alone: the one in between is still nameless, and there is nothing beyond.
  assert.deepEqual((await cards(ada)).map((r) => [r.state, r.name]), [['open', 'The Origin Realm'], ['next', undefined], ['open', 'The Twin Isles']]);
  assert.equal((await cards(bob)).length, 3);

  assert.equal((await owner.call('DELETE', '/players', access)).status, 200);
  assert.ok(hidden(await cards(ada)));
});

test('a realm the owner removed cannot be won back by trial until it is granted again', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const { api, owner, ada, bob } = await world(t);
  await give(api, ada, progress(share(50), 6));
  await give(api, bob, progress(share(50), 6));
  const access = { userId: ada.user.id, realm: 'reactor' };
  const first = (await trial(ada)).body;
  assert.equal((await submit(ada, first.attempt, right(first.questions, 20))).body.passed, true);

  assert.equal((await owner.call('DELETE', '/players', access)).status, 200);
  assert.deepEqual(await api.db.realmsHeld(ada.user.id), []);
  assert.deepEqual((await cards(ada))[1], { state: 'next', order: 2, rank: 'A', trial: { state: 'closed' } });
  assert.ok(hidden(await cards(ada)));
  t.mock.timers.setTime(Date.now() + 2 * DAY);
  assert.equal((await trial(ada)).status, 403);
  assert.deepEqual((await owner.call('GET', '/players')).body.players[0].realms.map((r) => [r.id, r.how]), [['reactor', 'removed']]);

  // Removed while a trial was running: passing it opens nothing.
  const running = (await trial(bob)).body;
  await owner.call('DELETE', '/players', { userId: bob.user.id, realm: 'reactor' });
  assert.equal((await submit(bob, running.attempt, right(running.questions, 20))).status, 410);
  assert.deepEqual(await api.db.realmsHeld(bob.user.id), []);

  assert.equal((await owner.call('POST', '/players', access)).status, 200);
  assert.deepEqual(await api.db.realmsHeld(ada.user.id), ['reactor']);
  assert.equal((await cards(ada))[1].name, 'The Reactor');
  assert.equal((await owner.call('DELETE', '/players', { userId: 'nobody', realm: 'reactor' })).status, 400);
});

test('the ranks at which something opens are told, and nothing about what', async (t) => {
  const { ada } = await world(t);
  const { body } = await ada.call('GET', '/realms');
  assert.deepEqual(body.gates, ['A', 'S']);
  assert.ok(hidden(body));
});
