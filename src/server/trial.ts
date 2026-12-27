// When a trial attempt counts, and when the next may start. Apart from the question bank, which the database
// scripts have no use for.
import { TRIAL } from '../game/rank.ts';

export type LastAttempt = { expiresAt: number; finishedAt: number | null; passed: boolean | null } | null;
// A submission this late still counts: the request has to travel.
export const GRACE_MS = 30_000;

// When an attempt that did not pass allows the next one. Running out of time is a fail too, so that an attempt
// cannot be dropped to draw new questions.
export function retryAt(last: LastAttempt, now: number): number | null {
  if (!last || last.passed) return null;
  if (last.finishedAt === null && now <= last.expiresAt + GRACE_MS) return null;
  const until = (last.finishedAt ?? last.expiresAt) + TRIAL.cooldownMs;
  return until > now ? until : null;
}
