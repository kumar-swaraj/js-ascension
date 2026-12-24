import type { Question } from '../game/types.ts';
import { useIsPresent } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { shuffle } from '../game/engine.ts';
import { Code, Rich } from './Code.tsx';
import { Playground } from './Playground.tsx';
import { ArrowRight, Check, X } from 'lucide-react';

const LEVEL = ['', 'Junior', 'Mid', 'Senior'];

/**
 * Retry mode: wrong picks lock with their explanation until the right one is found.
 * Exam mode: one pick, no feedback.
 * `removed` are option indexes taken away by a power-up.
 */
type Props = {
  q: Question;
  exam?: boolean;
  removed?: number[];
  onPick: (option: number, attempt: number) => void;
  onNext?: () => void;
  nextLabel?: string;
};

export function QuestionCard({ q, exam = false, removed = [], onPick, onNext, nextLabel = 'Next' }: Props) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new question gets a new order
  const order = useMemo(() => shuffle([0, 1, 2, 3]), [q]);
  const [picked, setPicked] = useState<number[]>([]);
  const solved = picked.includes(q.answer);
  // In an exam the pick can be changed until it is locked in with the Next button.
  const closed = !exam && solved;
  const ready = exam ? picked.length > 0 : solved;
  const nextRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (ready && !exam) nextRef.current?.focus({ preventScroll: true });
  }, [ready, exam]);
  const visible = order.filter((i) => !removed.includes(i));

  const pick = (i: number) => {
    if (closed || picked.includes(i) || removed.includes(i)) return;
    setPicked(exam ? [i] : [...picked, i]);
    onPick(i, picked.length + 1);
  };

  // A leaving card stays mounted while it fades; its keys must not answer anything.
  const present = useIsPresent();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!present) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const target = e.target as Partial<Element>;
      if (target.closest?.('textarea, input')) return;
      const n = Number(e.key);
      if (n >= 1 && n <= visible.length) pick(visible[n - 1]!);
      // Exam mode must advance on any pick, or Enter would reveal whether it was right.
      else if (e.key === 'Enter' && ready && !target.closest?.(exam ? 'button:not(.option[aria-pressed="true"]), summary' : 'button, summary')) {
        e.preventDefault();
        onNext?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const lastWrong = !exam && picked.length && !solved ? picked[picked.length - 1]! : null;

  return (
    <div className="card question">
      <div className="meta">
        <span className={`pill d${q.difficulty}`}>{LEVEL[q.difficulty]}</span>
        {q.check === 'output' && <span className="pill">Output</span>}
      </div>
      <h2><Rich text={q.question} /></h2>
      {q.code && <Code>{q.code}</Code>}

      <ol className="options">
        {visible.map((i, n) => {
          const chosen = picked.includes(i);
          const state = !chosen ? '' : exam ? 'chosen' : i === q.answer ? 'right' : 'wrong';
          return (
            <li key={i}>
              <button className={`option ${state}`} onClick={() => pick(i)} aria-disabled={closed || chosen} aria-pressed={exam ? chosen : undefined}>
                <kbd>{state === 'right' ? <Check role="img" aria-label="Correct" /> : state === 'wrong' ? <X role="img" aria-label="Wrong" /> : n + 1}</kbd>
                <span className="text"><Rich text={q.options[i]!} /></span>
              </button>
              {state === 'wrong' && <p className="why bad"><Rich text={q.why[i]!} /></p>}
            </li>
          );
        })}
      </ol>

      <div aria-live="polite">
        {lastWrong !== null && (
          <p className="nudge">
            Not quite. <span className="sr-only"><Rich text={q.why[lastWrong]!} /> </span>{visible.length - picked.length === 1 ? 'Only one path remains. Take it.' : 'Read why, then try one of the remaining options.'}
          </p>
        )}
        {solved && !exam && (
          <div className="explain">
            <h3>{picked.length === 1 ? 'Correct on the first try' : `Solved on attempt ${picked.length}`}</h3>
            <p><Rich text={q.why[q.answer]!} /></p>
            <p className="concept"><strong>Say this in the interview: </strong><Rich text={q.explanation} /></p>
            <details>
              <summary>Why the other options are wrong</summary>
              <ul>
                {order.filter((i) => i !== q.answer).map((i) => (
                  <li key={i}><em><Rich text={q.options[i]!} /></em>: <Rich text={q.why[i]!} /></li>
                ))}
              </ul>
            </details>
            {q.check === 'output' && (
              <details>
                <summary>Experiment with this code</summary>
                <Playground initial={q.code!} />
              </details>
            )}
          </div>
        )}
      </div>

      {ready && onNext && (
        <button ref={nextRef} className="btn primary" onClick={onNext}>{nextLabel} <ArrowRight aria-hidden /></button>
      )}
    </div>
  );
}
