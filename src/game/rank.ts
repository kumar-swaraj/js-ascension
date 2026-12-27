// Ranks, counted from JavaScript mastery and bosses beaten. Pure, and shared by the server and the browser, so
// both always agree. A rank is never stored in a save.
import type { Save } from './types.ts';

export const RANKS = ['E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS'] as const;
export type Rank = (typeof RANKS)[number];

// The ranks that can be earned, with the bosses beaten and the percent of questions mastered each needs.
// SSS is not here: it is the owner's alone and comes from the account, never from progress.
const EARNED: readonly (readonly [Rank, number, number])[] = [
  ['E', 0, 0], ['D', 1, 5], ['C', 2, 15], ['B', 4, 30], ['A', 6, 50], ['S', 8, 70], ['SS', 8, 90],
];

export const TRIAL = { size: 20, ms: 20 * 60_000, pass: 16, cooldownMs: 24 * 60 * 60_000 };

export type Counted = { questions: readonly string[]; regions: readonly string[] };
export type Standing = {
  rank: Rank;
  // How far into the rank, toward the next one. Only shown; nothing depends on it.
  mark: '-' | '' | '+';
  bosses: number;
  mastered: number;
  next: { rank: Rank; bosses: number; mastered: number } | null;
};

export const meets = (have: Rank, need: Rank) => RANKS.indexOf(have) >= RANKS.indexOf(need);

export function standing(save: Pick<Save, 'qstats' | 'bosses'>, counted: Counted, owner = false): Standing {
  // Only ids that exist are counted: a save can be imported from a file and hold anything.
  const mastered = counted.questions.filter((id) => (save.qstats[id]?.box ?? 0) > 0).length;
  const bosses = counted.regions.filter((id) => save.bosses[id] === true).length;
  if (owner) return { rank: 'SSS', mark: '', bosses, mastered, next: null };

  const ladder = EARNED.map(([rank, b, percent]) => ({ rank, bosses: b, mastered: Math.ceil((percent * counted.questions.length) / 100) }));
  let at = 0;
  while (at + 1 < ladder.length && bosses >= ladder[at + 1]!.bosses && mastered >= ladder[at + 1]!.mastered) at++;
  const here = ladder[at]!;
  const next = ladder[at + 1] ?? null;
  if (!next) return { rank: here.rank, mark: '', bosses, mastered, next };

  // Averaged over whatever actually grows between the two ranks.
  const parts = ([[bosses, here.bosses, next.bosses], [mastered, here.mastered, next.mastered]] as const)
    .filter(([, from, to]) => to > from)
    .map(([have, from, to]) => Math.min(1, Math.max(0, (have - from) / (to - from))));
  const share = parts.reduce((sum, part) => sum + part, 0) / (parts.length || 1);
  return { rank: here.rank, mark: share < 1 / 3 ? '-' : share < 2 / 3 ? '' : '+', bosses, mastered, next };
}
