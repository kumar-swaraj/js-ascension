import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/game/engine.js';
import { parseSave } from '../src/game/save.js';

const bank = Array.from({ length: 40 }, (_, i) => ({ id: `q${i}`, topic: i < 20 ? 'a' : 'b', difficulty: 1 + (i % 3) }));

test('levels and xp thresholds agree', () => {
  for (let l = 1; l < 40; l++) {
    assert.equal(E.levelOf(E.xpForLevel(l)), l);
    if (l > 1) assert.equal(E.levelOf(E.xpForLevel(l) - 1), l - 1);
  }
});

test('later attempts earn less, the fourth earns nothing', () => {
  const xs = [1, 2, 3, 4].map((a) => E.xpFor(2, a, 0));
  assert.deepEqual(xs, [20, 8, 3, 0]);
  assert.equal(E.xpFor(1, 1, 50), 20);
});

test('a miss raises threat, first-try answers lower it and count a slain nemesis', () => {
  let s = E.recordFirstPick(E.initialState(), bank[0], false);
  assert.equal(s.threat.a, 2);
  assert.equal(s.qstats.q0.box, 0);
  s = E.recordFirstPick(s, bank[1], true);
  s = E.recordFirstPick(s, bank[2], true);
  assert.equal(s.threat.a, 0);
  assert.equal(s.slain, 1);
});

test('streak continues from yesterday and resets after a gap', () => {
  const day = (d) => new Date(2026, 2, d, 12).getTime();
  let s = E.recordFirstPick(E.initialState(), bank[0], true, day(1));
  s = E.recordFirstPick(s, bank[1], true, day(2));
  assert.equal(s.days.streak, 2);
  s = E.recordFirstPick(s, bank[2], true, day(5));
  assert.equal(s.days.streak, 1);
});

test('missed questions are served before unseen and mastered ones', () => {
  const qstats = { q5: { box: 0, last: 1 }, q6: { box: 3, last: 1 } };
  const run = E.prioritise(bank.slice(0, 10), qstats);
  assert.equal(run[0].id, 'q5');
  assert.equal(run.at(-1).id, 'q6');
});

test('a miss adds two more of that topic, without repeats and within the caps', () => {
  let queue = E.topicRun(bank, 'a', {}).map((q) => ({ q }));
  queue = E.addRevenge(queue, 0, queue[0].q, bank, {});
  assert.equal(queue.length, 12);
  assert.ok(queue[2].revenge && queue[2].q.topic === 'a');
  for (let i = 1; i < 8; i++) queue = E.addRevenge(queue, i, queue[i].q, bank, {});
  assert.equal(queue.filter((e) => e.revenge).length, 6);
  assert.equal(new Set(queue.map((e) => e.q.id)).size, queue.length);
});

test('nemesis run draws only from threatened topics', () => {
  const run = E.nemesisRun(bank, { ...E.initialState(), threat: { b: 4, a: 0 } });
  assert.equal(run.length, 15);
  assert.ok(run.every((q) => q.topic === 'b'));
  assert.equal(E.nemesisRun(bank, E.initialState()).length, 0);
});

test('interview run is balanced and has no repeats', () => {
  const run = E.interviewRun(bank, 20);
  assert.equal(new Set(run.map((q) => q.id)).size, 20);
  assert.equal(run.filter((q) => q.topic === 'a').length, 10);
});

test('levelling up grants power-ups; trophies are awarded once', () => {
  const s = E.gainXp(E.initialState(), E.xpForLevel(3), 12);
  assert.equal(s.powers.fifty, 5);
  assert.equal(s.powers.shield, 6);
  const list = E.trophyList([{ id: 'r', boss: 'B', name: 'R' }], 3);
  const first = E.awardTrophies(s, list);
  assert.deepEqual(first.earned.map((t) => t.id), ['combo10']);
  assert.equal(E.awardTrophies(first.state, list).earned.length, 0);
});

test('assisted answers and drills do not count as mastery', () => {
  let s = E.recordFirstPick(E.initialState(), bank[0], true, Date.now(), { assisted: true });
  assert.equal(s.qstats.q0.box, 0);
  assert.equal(s.daily.count, 0);
  s = E.recordFirstPick(s, { id: 'drill-x', topic: 'a' }, true);
  assert.equal(s.daily.count, 0);
});

test('the daily bounty still grants level-up power-ups', () => {
  const s = { ...E.initialState(), xp: 90, daily: { date: E.dayKey(), count: E.DAILY_GOAL - 1, claimed: false } };
  const after = E.recordFirstPick(s, bank[0], true);
  assert.equal(after.xp, 290);
  assert.equal(after.powers.fifty, s.powers.fifty + 1 + (E.levelOf(290) - E.levelOf(90)));
});

test('a stale streak shows as zero', () => {
  const s = E.recordFirstPick(E.initialState(), bank[0], true, new Date(2026, 0, 1).getTime());
  assert.equal(E.activeStreak(s, new Date(2026, 0, 2).getTime()), 1);
  assert.equal(E.activeStreak(s, new Date(2026, 0, 9).getTime()), 0);
});

test('respawn forgets the chosen topics and boss, and keeps XP', () => {
  let s = E.recordFirstPick({ ...E.initialState(), bosses: { r: true }, xp: 50 }, bank[0], false);
  s = E.recordFirstPick(s, bank[25], false);
  const after = E.respawn(s, ['q0'], ['a'], 'r');
  assert.deepEqual(Object.keys(after.qstats), ['q25']);
  assert.deepEqual(after.threat, { b: 2 });
  assert.deepEqual(after.bosses, {});
  assert.equal(after.xp, 50);
});

test('reincarnation needs level 5, keeps trophies and boosts later XP', () => {
  const young = { ...E.initialState(), xp: 10 };
  assert.equal(E.reincarnate(young), young);
  const old = { ...E.initialState(), xp: E.xpForLevel(6), trophies: { first: 'x' }, bosses: { r: true } };
  const born = E.reincarnate(old);
  assert.deepEqual([born.xp, born.rebirths, born.bosses, born.trophies], [0, 1, {}, { first: 'x' }]);
  assert.equal(E.gainXp(born, 100).xp, 110);
});

test('hero perks', () => {
  const rogue = { ...E.initialState(), avatar: { cls: 'rogue', name: '', chosen: true } };
  assert.equal(E.gainXp(rogue, E.xpForLevel(2)).powers.fifty, rogue.powers.fifty + 2);
  assert.equal(E.heartsFor({ avatar: { cls: 'paladin' } }), E.BOSS.hearts + 1);
});

test('save parsing fills gaps, repairs a bad avatar and rejects damage', () => {
  const save = parseSave(JSON.stringify({ v: 1, xp: 5, avatar: { cls: 'dragon' }, volume: 9 }));
  assert.deepEqual([save.avatar.cls, save.avatar.name, save.volume, save.rebirths], ['knight', '', 1, 0]);
  assert.equal(parseSave(JSON.stringify({ v: 1, xp: 0, avatar: {} })).avatar.cls, 'knight');
  assert.throws(() => parseSave('{"v":1,"xp":0,"threat":[]}'), /threat/);
  assert.throws(() => parseSave('{"xp":0}'), /save file/);
});
