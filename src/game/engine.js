// Pure game rules. No React, no DOM, no Vite: this file is unit tested with `node --test`.

export const RUN_SIZE = 10;
export const MAX_RUN = 30;
export const BOSS = { size: 14, hp: 100, hearts: 5 };
export const DAILY_GOAL = 20;
const MAX_THREAT = 10;
const MAX_REVENGE_PER_TOPIC = 6;

export const initialState = () => ({
  v: 1,
  xp: 0,
  bestCombo: 0,
  days: { last: null, streak: 0 },
  daily: { date: null, count: 0, claimed: false },
  qstats: {}, // id -> { seen, wrong, box, last }
  threat: {}, // topicId -> 0..10
  slain: 0,
  powers: { fifty: 3, insight: 3, shield: 2 },
  trophies: {}, // id -> ISO date
  bosses: {}, // regionId -> true
  forge: {}, // challengeId -> true
  peeked: {}, // challengeId -> true once the solution was shown
  interviews: [],
  sound: true,
  music: true,
  volume: 0.6,
  theme: 'dusk', // 'dusk' | 'candy'
  avatar: { cls: 'knight', name: '', chosen: false },
  rebirths: 0,
  savedAt: 0, // when the player last changed something
});

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function shuffle(list, rand = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- heroes ----------
export const HEROES = {
  knight: { name: 'Closure Knight', perk: 'One extra combo shield at every level up', power: 'shield' },
  mage: { name: 'Async Mage', perk: 'One extra Insight at every level up', power: 'insight' },
  rogue: { name: 'Stack Rogue', perk: 'One extra 50/50 at every level up', power: 'fifty' },
  paladin: { name: 'Heap Paladin', perk: 'One extra heart in boss fights', power: null },
};
export const heartsFor = (state) => BOSS.hearts + (state.avatar.cls === 'paladin' ? 1 : 0);

export const REBIRTH_LEVEL = 5;
export const xpBonus = (rebirths) => Math.min(rebirths, 5) * 0.1;

// New life: progress starts over; who you are and what you have earned stays.
export function reincarnate(state) {
  if (levelOf(state.xp) < REBIRTH_LEVEL) return state;
  const { trophies, days, daily, interviews, avatar, peeked, sound, music, volume, theme } = state;
  return { ...initialState(), trophies, days, daily, interviews, avatar, peeked, sound, music, volume, theme, rebirths: state.rebirths + 1 };
}

// Wipes what was learned about some topics (and optionally a boss) so they play as new. XP is kept.
export function respawn(state, questionIds, topicIds, regionId) {
  const drop = (object, keys) => Object.fromEntries(Object.entries(object).filter(([k]) => !keys.includes(k)));
  return {
    ...state,
    qstats: drop(state.qstats, questionIds),
    threat: drop(state.threat, topicIds),
    bosses: regionId ? drop(state.bosses, [regionId]) : state.bosses,
  };
}

// ---------- levels ----------
export const xpForLevel = (level) => 50 * level * (level - 1);
export const levelOf = (xp) => Math.floor((1 + Math.sqrt(1 + (4 * xp) / 50)) / 2);
const TITLES = ['Script Squire', 'Scope Walker', 'Closure Keeper', 'Prototype Knight', 'Promise Ranger', 'Loop Sorcerer', 'Heap Warden', 'Runtime Lord', 'Grand Architect'];
export const titleOf = (level) => TITLES[Math.min(TITLES.length - 1, Math.floor((level - 1) / 3))];

export const styleRank = (combo) =>
  combo >= 18 ? 'SSS' : combo >= 13 ? 'SS' : combo >= 9 ? 'S' : combo >= 6 ? 'A' : combo >= 4 ? 'B' : combo >= 2 ? 'C' : 'D';

// attempt is 1-based: the pick that turned out to be correct.
export function xpFor(difficulty, attempt, combo) {
  const share = [1, 0.4, 0.15, 0][Math.min(attempt, 4) - 1];
  const multiplier = attempt === 1 ? 1 + Math.min(combo, 10) * 0.1 : 1;
  return Math.round(10 * difficulty * share * multiplier);
}

// ---------- question selection ----------
// Missed questions come first, then unseen ones, then the least-secure and oldest.
export function prioritise(questions, qstats, rand = Math.random) {
  const tier = (q) => {
    const s = qstats[q.id];
    if (!s) return 1;
    return s.box === 0 ? 0 : 1 + s.box;
  };
  return shuffle(questions, rand).sort(
    (a, b) => tier(a) - tier(b) || (qstats[a.id]?.last ?? 0) - (qstats[b.id]?.last ?? 0),
  );
}

export const topicRun = (all, topicId, qstats, rand) =>
  prioritise(all.filter((q) => q.topic === topicId), qstats, rand).slice(0, RUN_SIZE);

export function bossRun(all, topicIds, qstats, rand = Math.random) {
  const pool = prioritise(all.filter((q) => topicIds.includes(q.topic)), qstats, rand);
  const hard = pool.filter((q) => q.difficulty > 1);
  return shuffle((hard.length >= BOSS.size ? hard : pool).slice(0, BOSS.size), rand);
}

// Weighted draw: a topic with higher threat contributes more questions.
export function nemesisRun(all, state, size = 15, rand = Math.random) {
  const queues = Object.entries(state.threat)
    .filter(([, t]) => t > 0)
    .map(([topic, threat]) => ({ threat, list: prioritise(all.filter((q) => q.topic === topic), state.qstats, rand) }));
  const out = [];
  while (out.length < size) {
    const live = queues.filter((q) => q.list.length);
    if (!live.length) break;
    let roll = rand() * live.reduce((n, q) => n + q.threat, 0);
    const chosen = live.find((q) => (roll -= q.threat) < 0) ?? live[live.length - 1];
    out.push(chosen.list.shift());
  }
  return out;
}

// Balanced mix across all topics for the interview simulator.
export function interviewRun(all, size, rand = Math.random) {
  const byTopic = new Map();
  for (const q of shuffle(all, rand)) {
    if (!byTopic.has(q.topic)) byTopic.set(q.topic, []);
    byTopic.get(q.topic).push(q);
  }
  const lists = shuffle([...byTopic.values()], rand);
  const out = [];
  for (let i = 0; out.length < size && lists.some((l) => l.length); i++) {
    const q = lists[i % lists.length].shift();
    if (q) out.push(q);
  }
  return out;
}

// After a miss, add more questions of the same topic a little later in the run.
export function addRevenge(queue, index, missed, all, qstats, rand) {
  const already = queue.filter((e) => e.revenge && e.q.topic === missed.topic).length;
  const room = Math.min(2, MAX_REVENGE_PER_TOPIC - already, MAX_RUN - queue.length);
  if (room <= 0) return queue;
  const used = new Set(queue.map((e) => e.q.id));
  const extra = prioritise(all.filter((q) => q.topic === missed.topic && !used.has(q.id)), qstats, rand).slice(0, room);
  const next = [...queue];
  extra.forEach((q, i) => next.splice(Math.min(next.length, index + 2 + i * 2), 0, { q, revenge: true }));
  return next;
}

// ---------- progress ----------
export const isDrill = (id) => id.startsWith('drill-');
const yesterdayOf = (now) => dayKey(new Date(new Date(now).setDate(new Date(now).getDate() - 1)));
export const activeStreak = (state, now = Date.now()) =>
  state.days.last === dayKey(new Date(now)) || state.days.last === yesterdayOf(now) ? state.days.streak : 0;

// Call once per question, with the outcome of the FIRST pick.
// `assisted` (power-up used, or a rematch) means a right answer proves nothing about mastery.
export function recordFirstPick(state, q, correct, now = Date.now(), { assisted = false } = {}) {
  const prev = state.qstats[q.id] ?? { seen: 0, wrong: 0, box: 0 };
  const threat = state.threat[q.topic] ?? 0;
  const clean = correct && !assisted;
  const nextThreat = clean ? Math.max(0, threat - 1) : correct ? threat : Math.min(MAX_THREAT, threat + 2);
  const today = dayKey(new Date(now));
  const yesterday = yesterdayOf(now);
  const streak = state.days.last === today ? state.days.streak : state.days.last === yesterday ? state.days.streak + 1 : 1;
  const daily = state.daily.date === today ? state.daily : { date: today, count: 0, claimed: false };
  const count = daily.count + (clean && !isDrill(q.id) ? 1 : 0);
  const bounty = !daily.claimed && count >= DAILY_GOAL;
  const next = {
    ...state,
    powers: bounty ? grant(state.powers, 1) : state.powers,
    days: { last: today, streak },
    daily: { date: today, count, claimed: daily.claimed || bounty },
    qstats: {
      ...state.qstats,
      [q.id]: { seen: prev.seen + 1, wrong: prev.wrong + (correct ? 0 : 1), box: clean ? Math.min(4, prev.box + 1) : correct ? prev.box : 0, last: now },
    },
    threat: { ...state.threat, [q.topic]: nextThreat },
    slain: state.slain + (threat > 0 && nextThreat === 0 ? 1 : 0),
  };
  return bounty ? gainXp(next, 200) : next;
}

const grant = (p, n) => ({ fifty: p.fifty + n, insight: p.insight + n, shield: p.shield + n });

export function gainXp(state, amount, combo = 0) {
  const xp = state.xp + Math.round(amount * (1 + xpBonus(state.rebirths)));
  const levels = levelOf(xp) - levelOf(state.xp);
  let powers = state.powers;
  if (levels > 0) {
    powers = grant(powers, levels);
    const extra = HEROES[state.avatar.cls]?.power;
    if (extra) powers = { ...powers, [extra]: powers[extra] + levels };
  }
  return { ...state, xp, powers, bestCombo: Math.max(state.bestCombo, combo) };
}

export function topicMastery(questions, qstats) {
  const total = questions.length;
  const mastered = questions.filter((q) => (qstats[q.id]?.box ?? 0) > 0).length;
  const seen = questions.filter((q) => qstats[q.id]).length;
  const ratio = total ? mastered / total : 0;
  const stars = ratio >= 0.9 ? 3 : ratio >= 0.7 ? 2 : ratio >= 0.4 ? 1 : 0;
  return { total, mastered, seen, ratio, stars };
}

export const verdictFor = (ratio) =>
  ratio >= 0.85 ? 'STRONG HIRE' : ratio >= 0.7 ? 'HIRE' : ratio >= 0.55 ? 'LEAN HIRE' : 'KEEP TRAINING';

// ---------- trophies ----------
const solved = (s) => Object.entries(s.qstats).filter(([id, q]) => !isDrill(id) && q.box > 0).length;
export function trophyList(regions, forgeTotal) {
  const list = [
    ['first', 'First Blood', 'Answer your first question', 'bronze', (s) => Object.keys(s.qstats).length >= 1],
    ['combo10', 'Untouchable', '10 first-try answers in a row', 'silver', (s) => s.bestCombo >= 10],
    ['combo25', 'Flawless Legend', '25 first-try answers in a row', 'gold', (s) => s.bestCombo >= 25],
    ['solve100', 'Centurion', 'Master 100 questions', 'bronze', (s) => solved(s) >= 100],
    ['solve300', 'Veteran', 'Master 300 questions', 'silver', (s) => solved(s) >= 300],
    ['solve600', 'Mythic', 'Master 600 questions', 'gold', (s) => solved(s) >= 600],
    ['nemesis1', 'Nemesis Slain', 'Drop a weak topic back to zero threat', 'bronze', (s) => s.slain >= 1],
    ['nemesis10', 'No Weakness', 'Slay 10 nemeses', 'silver', (s) => s.slain >= 10],
    ['streak3', 'Warmed Up', 'Train 3 days in a row', 'bronze', (s) => s.days.streak >= 3],
    ['streak7', 'Ritual', 'Train 7 days in a row', 'silver', (s) => s.days.streak >= 7],
    ['streak30', 'Unbreakable', 'Train 30 days in a row', 'gold', (s) => s.days.streak >= 30],
    ['forge5', 'Apprentice Smith', 'Pass 5 coding challenges', 'bronze', (s) => Object.keys(s.forge).length >= 5],
    ['forgeAll', 'Master Smith', 'Pass every coding challenge', 'gold', (s) => forgeTotal > 0 && Object.keys(s.forge).length >= forgeTotal],
    ['hired', 'Strong Hire', 'Score 85%+ in an interview of 20 or more', 'gold', (s) => s.interviews.some((i) => i.total >= 20 && i.score / i.total >= 0.85)],
    ...regions.map((r) => [`boss-${r.id}`, `${r.boss} Defeated`, `Win the boss fight in ${r.name}`, 'silver', (s) => !!s.bosses[r.id]]),
  ].map(([id, name, desc, tier, test]) => ({ id, name, desc, tier, test }));
  const others = list.map((t) => t.id);
  list.push({ id: 'platinum', name: 'JavaScript Ascended', desc: 'Earn every other trophy', tier: 'platinum', test: (s) => others.every((id) => s.trophies[id]) });
  return list;
}

export function awardTrophies(state, list, now = new Date()) {
  let next = state;
  const earned = [];
  for (const t of list) {
    if (!next.trophies[t.id] && t.test(next)) {
      next = { ...next, trophies: { ...next.trophies, [t.id]: now.toISOString() } };
      earned.push(t);
    }
  }
  return { state: next, earned };
}
