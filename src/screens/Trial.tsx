import type { Question, RealmCard, Attempt, TrialResult } from '../game/types.ts';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import { startTrial, submitTrial, type ApiError } from '../game/api.ts';
import { TRIAL } from '../game/rank.ts';
import { music } from '../game/music.ts';
import { EASE, RISE } from '../game/motion.ts';
import { dayAndTime, until } from '../game/when.ts';
import { useGame } from '../game/store.ts';
import { QuestionCard } from '../components/QuestionCard.tsx';
import { Message } from '../components/Message.tsx';
import { Burst } from '../components/Overlays.tsx';

type Run = { attempt: string; questions: Question[] };
type Phase =
  | { at: 'intro' }
  | { at: 'running'; run: Run }
  | { at: 'sending'; run: Run }
  // The answers did not get there. `final` when sending them again cannot help.
  | { at: 'unsent'; run: Run; error: string; final: boolean }
  | { at: 'done'; result: TrialResult };

// Each step of the trial rises into place. Enter only, so nothing waits on the one before.
const Step = ({ id, children }: { id: string; children: ReactNode }) => (
  <motion.div key={id} initial={RISE.initial} animate={RISE.animate} transition={RISE.transition}>{children}</motion.div>
);

type Props = { card: Extract<RealmCard, { state: 'next' }> | undefined; onExit: () => void; onActive: (unsaved: boolean) => void };

// The server keeps the answers, so these stand in for them; in exam mode the card never reads them.
const ask = (questions: Attempt['questions']): Question[] => questions.map((q, i) => ({ ...q, id: String(i), topic: '', answer: -1, why: [], explanation: '' }));
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function Trial({ card, onExit, onActive }: Props) {
  const { userId, sfx, flush } = useGame();
  const [phase, setPhase] = useState<Phase>({ at: 'intro' });
  const [index, setIndex] = useState(0);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const answers = useRef<number[]>([]);
  const deadline = useRef(0);
  const focus = useRef<HTMLDivElement>(null);
  const running = phase.at === 'running';
  const unfinished = running || phase.at === 'sending' || (phase.at === 'unsent' && !phase.final);

  const begin = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      // The server judges the rank from the saved progress, so anything waiting goes first.
      await flush();
      const { attempt, remainingMs, questions } = await startTrial(userId);
      answers.current = Array<number>(questions.length).fill(-1);
      deadline.current = Date.now() + remainingMs;
      setLeft(Math.ceil(remainingMs / 1000));
      setIndex(0);
      setPhase({ at: 'running', run: { attempt, questions: ask(questions) } });
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const send = useCallback(async (run: Run) => {
    setPhase({ at: 'sending', run });
    try {
      const result = await submitTrial(userId, run.attempt, answers.current);
      sfx(result.passed ? 'win' : 'bad');
      music.stinger(result.passed ? 'victory' : 'defeat');
      setPhase({ at: 'done', result });
    } catch (e) {
      const { status, message } = e as ApiError;
      setPhase({ at: 'unsent', run, error: message, final: status === 409 || status === 410 });
    }
    window.scrollTo({ top: 0 });
  }, [userId, sfx]);

  useEffect(() => {
    onActive(unfinished);
    return () => onActive(false);
  }, [unfinished, onActive]);

  useEffect(() => {
    music.play(running ? 'interview' : 'world');
    if (phase.at !== 'running') return undefined;
    const { run } = phase;
    // Read from a deadline, so background tabs cannot stretch it.
    const t = setInterval(() => {
      const remaining = Math.ceil((deadline.current - Date.now()) / 1000);
      setLeft(Math.max(0, remaining));
      if (remaining <= 0) {
        clearInterval(t);
        send(run);
      }
    }, 250);
    return () => clearInterval(t);
  }, [phase, running, send]);

  // Each question, and each change of step, takes focus: the button that was pressed has gone.
  useEffect(() => {
    focus.current?.focus({ preventScroll: true });
  }, [phase.at, index]);

  if (phase.at === 'intro') {
    const state = card?.trial.state;
    if (!card || (state !== 'ready' && state !== 'running')) {
      return (
        <Step id="none">
          <div className="card center trial-card" ref={focus} tabIndex={-1}>
            <h1>No trial is waiting.</h1>
            <button type="button" className="btn primary" onClick={onExit}>Back to the map</button>
          </div>
        </Step>
      );
    }
    return (
      <Step id="intro">
        <div className="card center trial-card intro" ref={focus} tabIndex={-1}>
          <div className="trial-head">
            <p className="eyebrow">Ascension trial · rank {card.rank}</p>
            <h1>{state === 'running' ? 'Your trial is running' : 'Prove it, and the way opens'}</h1>
          </div>
          <ul className="rules">
            <li>{TRIAL.size} JavaScript questions in {TRIAL.ms / 60_000} minutes</li>
            <li>{TRIAL.pass} right to pass</li>
            <li>No hints, no retries, one submission</li>
            <li>Fail, or let the time run out, and it closes for a day</li>
          </ul>
          {state === 'running' && <p className="trial-note">The clock kept running. Answers picked before you left are gone.</p>}
          <div className="row center trial-actions">
            <button type="button" className="btn primary" aria-disabled={busy} onClick={begin}>{state === 'running' ? 'Resume the trial' : 'Begin the trial'}</button>
            <button type="button" className="btn ghost" onClick={onExit}>Back to the map</button>
          </div>
          <Message text={error} />
        </div>
      </Step>
    );
  }

  if (phase.at === 'sending') {
    return (
      <Step id="sending">
        <div className="card center trial-card" ref={focus} tabIndex={-1} role="status">
          <h1>Weighing your answers…</h1>
        </div>
      </Step>
    );
  }

  if (phase.at === 'unsent') {
    return (
      <Step id="unsent">
        <div className="card center trial-card" ref={focus} tabIndex={-1}>
          <h1>{phase.final ? 'This trial is closed' : 'Your answers did not arrive'}</h1>
          <p className="nudge" role="alert">{phase.error}</p>
          <div className="row center trial-actions">
            {!phase.final && <button type="button" className="btn primary" onClick={() => send(phase.run)}>Send again</button>}
            <button type="button" className={`btn ${phase.final ? 'primary' : 'ghost'}`} onClick={onExit}>Back to the map</button>
          </div>
        </div>
      </Step>
    );
  }

  if (phase.at === 'done') {
    const { passed, score, total, retryAt, realm } = phase.result;
    return (
      <Step id="done">
        <div className="card center trial-card result" ref={focus} tabIndex={-1}>
          {passed && <Burst big />}
          <p className="eyebrow">Ascension trial</p>
          <h1>{passed ? 'The way is open' : 'The way stays shut'}</h1>
          <div className={`score-stamp ${passed ? 'passed' : 'failed'}`}>
            <div className="grade">{score}<small> / {total}</small></div>
          </div>
          {passed && realm
            ? <p><strong>{realm.name}</strong> is yours to enter. {realm.built ? '' : 'It is being built.'}</p>
            : <p>{TRIAL.pass} were needed.{retryAt && ` Try again in ${until(retryAt)}, after ${dayAndTime(retryAt)}.`}</p>}
          <button type="button" className="btn primary" onClick={onExit}>Back to the map</button>
        </div>
      </Step>
    );
  }

  const { run } = phase;
  const last = index + 1 >= run.questions.length;
  const advance = () => {
    window.scrollTo({ top: 0 });
    if (last) return void send(run);
    setIndex(index + 1);
  };
  return (
    <div className="quest trial-run">
      <div className="hud">
        <button type="button" className="btn small ghost" onClick={onExit}><X aria-hidden /> Leave</button>
        <div className="grow">
          <p className="eyebrow">Trial · {index + 1} / {run.questions.length} · {TRIAL.pass} to pass</p>
          <div className="bar"><i style={{ width: `${(index / run.questions.length) * 100}%` }} /></div>
          <span className="sr-only" aria-live="polite">{left <= 60 ? 'One minute left' : ''}</span>
        </div>
        <div className={`timer ${left <= 60 ? 'low' : ''}`}>{clock(left)}</div>
      </div>
      <div className="trial-question" ref={focus} tabIndex={-1} aria-label={`Question ${index + 1}`} role="group">
        <motion.div key={index} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.24, ease: EASE }}>
          <QuestionCard q={run.questions[index]!} exam onPick={(i) => { answers.current[index] = i; }} onNext={advance} nextLabel={last ? 'Submit the trial' : 'Lock in'} />
        </motion.div>
      </div>
      <button type="button" className="btn ghost small" onClick={() => { answers.current[index] = -1; advance(); }}>{last ? 'Skip and submit' : 'Skip'}</button>
    </div>
  );
}
