// The realms and who may see them. Server only: a realm's name reaches a browser only through `realmCards`,
// so nothing under src/game, src/screens or src/components may import this file (a test checks).
import type { RealmCard, TrialState } from '../game/types.ts';
import { TRIAL, meets, type Rank } from '../game/rank.ts';
import { interviewRun, shuffle } from '../game/engine.ts';
import { BANK, BY_ID } from './bank.ts';
import { GRACE_MS, retryAt, type LastAttempt } from './trial.ts';

export type Realm = {
  id: string;
  order: number;
  name: string;
  // Needed to try its trial. Null for the first realm, which is open to everyone.
  rank: Rank | null;
  built: boolean;
};

// In order.
export const REALMS: readonly Realm[] = [
  { id: 'origin', order: 1, name: 'The Origin Realm', rank: null, built: true },
  { id: 'reactor', order: 2, name: 'The Reactor', rank: 'A', built: false },
  { id: 'twin-isles', order: 3, name: 'The Twin Isles', rank: 'S', built: false },
];
// The realms the owner can open and close for a player.
export const GATED = REALMS.filter((r) => r.rank !== null);

// Deny by default: a realm is open to the owner, to everyone when it needs no rank, and otherwise only with a
// row in the database.
export const openRealms = (owner: boolean, held: readonly string[]) => REALMS.filter((r) => owner || r.rank === null || held.includes(r.id));
export const nextRealm = (owner: boolean, held: readonly string[]) => {
  const open = openRealms(owner, held);
  return REALMS.find((r) => !open.includes(r));
};

export function trialState(rank: Rank, realm: Realm, last: LastAttempt, now: number): TrialState {
  // A running attempt can be finished even if the rank has dropped since it started.
  if (last && last.finishedAt === null && now <= last.expiresAt + GRACE_MS) return { state: 'running', remainingMs: Math.max(0, last.expiresAt - now) };
  const until = retryAt(last, now);
  if (until) return { state: 'cooling', retryAt: until };
  return meets(rank, realm.rank!) ? { state: 'ready' } : { state: 'locked' };
}

// What one player is told: their realms in full, the next one without its name, and only that there is more.
export function realmCards(owner: boolean, held: readonly string[], trial: (next: Realm) => TrialState): RealmCard[] {
  const open = openRealms(owner, held);
  const next = nextRealm(owner, held);
  const cards: RealmCard[] = open.map((r) => ({ state: 'open', id: r.id, order: r.order, name: r.name, built: r.built }));
  if (!next) return cards;
  cards.push({ state: 'next', order: next.order, rank: next.rank!, trial: trial(next) });
  if (REALMS.some((r) => r.order > next.order && !open.includes(r))) cards.push({ state: 'beyond' });
  return cards.sort((a, b) => ('order' in a ? a.order : Infinity) - ('order' in b ? b.order : Infinity));
}

// Mixed topics, the harder questions. The Twin Isles use the same JavaScript trial as the Reactor for now:
// temporary, until the Reactor has questions of its own to test.
export const pickTrial = () => shuffle(interviewRun(BANK.filter((q) => q.difficulty > 1), TRIAL.size)).map((q) => q.id);

// Without the answer or anything that gives it away. A question removed since the trial began shows as such.
export const asked = (ids: readonly string[]) =>
  ids.map((id) => {
    const q = BY_ID.get(id);
    return q
      ? { difficulty: q.difficulty, question: q.question, code: q.code, check: q.check, options: q.options }
      : { difficulty: 1, question: 'This question was withdrawn. Skip it.', options: ['-', '--', '---', '----'] };
  });

export const grade = (ids: readonly string[], answers: readonly number[]) => ids.filter((id, i) => BY_ID.get(id)?.answer === answers[i]).length;
