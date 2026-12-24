import type { CodexType, Question } from './types.ts';
import { shuffle } from './engine.ts';

const TOPIC: Record<string, string> = { array: 'arrays', string: 'strings', map: 'mapset', set: 'mapset', weak: 'mapset', object: 'objectmethods' };

// Builds multiple-choice questions straight from the codex data.
export function drillQuestions(type: CodexType): Question[] {
  const topic = TOPIC[type.id] ?? 'objectmethods';
  const unique = [...new Map(type.methods.map((m) => [m.name, m])).values()];
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const mask = (text: string, name: string) => text.replace(new RegExp(`(?<![A-Za-z])${escape(name)}(?![A-Za-z])`, 'g'), '___');
  const make = (id: string, question: string, options: string[], why: string[], explanation: string): Question => ({ id: `drill-${type.id}-${id}`, topic, difficulty: 1, question, options, answer: 0, why, explanation });

  const byPurpose = unique.flatMap((m) => {
    const others = shuffle(unique.filter((o) => o.name !== m.name)).slice(0, 3);
    if (others.length < 3) return [];
    return make(
      `what-${m.name}`,
      `Which ${type.name} member is this? "${mask(m.summary, m.name)}"`,
      [m.name, ...others.map((o) => o.name)],
      [`Correct: \`${m.signature}\` returns ${m.returns}.`, ...others.map((o) => `Wrong: \`${o.name}\` does something else — ${o.summary}`)],
      m.gotcha,
    );
  });

  const safe = unique.filter((m) => !m.mutates);
  const mutates = unique.filter((m) => m.mutates).flatMap((m) => {
    const others = shuffle(safe).slice(0, 3);
    if (others.length < 3) return [];
    return make(
      `mutates-${m.name}`,
      `Which of these ${type.name} members changes the original?`,
      [m.name, ...others.map((o) => o.name)],
      [`Correct: \`${m.name}\` mutates. ${m.summary}`, ...others.map((o) => `Wrong: \`${o.name}\` leaves the original untouched — ${o.summary}`)],
      m.gotcha,
    );
  });

  return [...byPurpose, ...shuffle(mutates).slice(0, 4)];
}
