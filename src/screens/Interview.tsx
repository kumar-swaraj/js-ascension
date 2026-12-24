import type { Question } from '../game/types.ts';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { music } from '../game/music.ts';
import { gainXp, interviewRun, recordFirstPick, verdictFor } from '../game/engine.ts';
import { QUESTIONS, TOPIC_NAMES } from '../game/data.ts';
import { useGame } from '../game/store.ts';
import { QuestionCard } from '../components/QuestionCard.tsx';
import { Code, Rich } from '../components/Code.tsx';

const SECONDS = 60;

type Answer = { q: Question; pick: number | null; correct: boolean };

export function Interview({ onExit, onActive }: { onExit: () => void; onActive: (unsaved: boolean) => void }) {
  const { state, update, sfx } = useGame();
  const [queue, setQueue] = useState<Question[] | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [left, setLeft] = useState(SECONDS);
  const [done, setDone] = useState(false);
  const picked = useRef<number | null>(null);
  const deadline = useRef(0);
  const advanceRef = useRef<() => void>(() => {});

  const resetClock = () => {
    // eslint-disable-next-line react-hooks/purity -- only event handlers and effects call this
    deadline.current = Date.now() + SECONDS * 1000;
    setLeft(SECONDS);
  };

  const start = (size: number) => {
    setQueue(interviewRun(QUESTIONS, size));
    setIndex(0);
    setAnswers([]);
    resetClock();
    setDone(false);
    picked.current = null;
  };

  const advance = () => {
    const q = queue![index]!;
    const correct = picked.current === q.answer;
    const all = [...answers, { q, pick: picked.current, correct }];
    update((s) => gainXp(recordFirstPick(s, q, correct), correct ? 10 * q.difficulty : 0));
    setAnswers(all);
    picked.current = null;
    resetClock();
    window.scrollTo({ top: 0 });
    if (index + 1 < queue!.length) return setIndex(index + 1);
    const score = all.filter((a) => a.correct).length;
    update((s) => ({ ...s, interviews: [...s.interviews, { date: new Date().toISOString(), score, total: all.length }].slice(-50) }));
    sfx('win');
    setDone(true);
  };

  // eslint-disable-next-line react-hooks/refs -- the timer must call the latest advance
  advanceRef.current = advance;
  const running = !!queue && !done;

  // The clock is read from a deadline, so re-renders and background tabs cannot stretch it.
  useEffect(() => {
    onActive(running);
    music.play(running ? 'interview' : 'world');
    if (!running) return undefined;
    const t = setInterval(() => {
      const remaining = Math.ceil((deadline.current - Date.now()) / 1000);
      if (remaining > 0) setLeft(remaining);
      else advanceRef.current();
    }, 250);
    return () => { clearInterval(t); onActive(false); };
  }, [running, onActive]);

  if (!queue) {
    return (
      <div className="card center">
        <p className="eyebrow">Interview simulator</p>
        <h1>No retries. No hints. {SECONDS} seconds each.</h1>
        <p>A balanced mix from every topic. You get the full review at the end, and every miss feeds your Nemesis board.</p>
        <div className="row center">
          {[20, 40, 60].map((n) => <button key={n} className={`btn ${n === 20 ? 'primary' : ''}`} onClick={() => start(n)} disabled={!QUESTIONS.length}>{n} questions</button>)}
        </div>
        {state.interviews.length > 0 && (
          <ul className="history">
            {state.interviews.slice(-5).reverse().map((i) => (
              <li key={i.date}>{new Date(i.date).toLocaleString()} — {i.score}/{i.total} <b>{verdictFor(i.score / i.total)}</b></li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (done) {
    const score = answers.filter((a) => a.correct).length;
    const topics: Record<string, { right: number; total: number }> = {};
    for (const a of answers) {
      const t = (topics[a.q.topic] ??= { right: 0, total: 0 });
      t.total++;
      t.right += a.correct ? 1 : 0;
    }
    return (
      <>
        <div className="card center result">
          <p className="eyebrow">Interview report</p>
          <h1>{verdictFor(score / answers.length)}</h1>
          <h2>{score} / {answers.length}</h2>
          <div className="chips">
            {Object.entries(topics).sort((a, b) => a[1].right / a[1].total - b[1].right / b[1].total).map(([id, t]) => (
              <span key={id} className={`pill ${t.right === t.total ? 'd1' : 'd3'}`}>{TOPIC_NAMES[id]} {t.right}/{t.total}</span>
            ))}
          </div>
          <div className="row center">
            <button className="btn primary" onClick={() => setQueue(null)}>New interview</button>
            <button className="btn" onClick={onExit}>Back to the map</button>
          </div>
        </div>
        {answers.filter((a) => !a.correct).map(({ q, pick }) => (
          <div key={q.id} className="card review">
            <h3><Rich text={q.question} /></h3>
            {q.code && <Code>{q.code}</Code>}
            <p className="why bad">
              {pick === null ? 'No answer in time.' : <>You said <em><Rich text={q.options[pick]!} /></em>. <Rich text={q.why[pick]!} /></>}
            </p>
            <p className="why good">Answer: <em><Rich text={q.options[q.answer]!} /></em>. <Rich text={q.why[q.answer]!} /></p>
            <p className="concept"><Rich text={q.explanation} /></p>
          </div>
        ))}
      </>
    );
  }

  const q = queue[index]!;
  return (
    <div className="quest">
      <div className="hud">
        <button className="btn small ghost" onClick={onExit}><X aria-hidden /> Abandon</button>
        <div className="grow">
          <p className="eyebrow">Question {index + 1} / {queue.length}</p>
          <div className={`bar ${left <= 10 ? 'low' : ''}`}><i style={{ width: `${(left / SECONDS) * 100}%` }} /></div>
          <span className="sr-only" aria-live="polite">{left <= 10 ? '10 seconds left' : ''}</span>
        </div>
        <div className={`timer ${left <= 10 ? 'low' : ''}`}>{left}s</div>
      </div>
      <QuestionCard key={q.id} q={q} exam onPick={(i) => { picked.current = i; }} onNext={advance} nextLabel="Lock in" />
      <button className="btn ghost small" onClick={() => { picked.current = null; advance(); }}>Skip</button>
    </div>
  );
}
