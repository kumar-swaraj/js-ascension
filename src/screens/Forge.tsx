import type { KeyboardEvent } from 'react';
import type { Challenge as ForgeChallenge } from '../game/types.ts';
import { useEffect, useRef, useState } from 'react';
import { gainXp } from '../game/engine.ts';
import { FORGE } from '../game/data.ts';
import { useGame } from '../game/store.ts';
import { forgeProgram, runCode } from '../game/runner.ts';
import { Code, Rich } from '../components/Code.tsx';
import { ArrowLeft, Check, Hammer, Lightbulb } from 'lucide-react';

const draftKey = (user: string, id: string) => `js-ascension-draft-${user}-${id}`;

type Result = { running?: boolean; pass?: boolean; logs?: string[]; message?: string };

function Challenge({ c, onBack }: { c: ForgeChallenge; onBack: () => void }) {
  const { state, update, sfx, userId } = useGame();
  const [code, setCode] = useState(() => localStorage.getItem(draftKey(userId, c.id)) ?? c.starter);
  const [result, setResult] = useState<Result | null>(null);
  const [hints, setHints] = useState(0);
  const [reveal, setReveal] = useState(false);
  const run = useRef<ReturnType<typeof runCode>>(null);
  const stopRun = () => {
    run.current?.stop();
    run.current = null; // the awaiting test() then ignores this run
  };
  useEffect(() => stopRun, []);
  useEffect(() => { localStorage.setItem(draftKey(userId, c.id), code); }, [userId, c.id, code]);

  const test = async () => {
    run.current?.stop();
    setResult({ running: true });
    const lines: string[] = [];
    const current = runCode(forgeProgram(code, c.tests), (l) => lines.push(l), { timeout: 4000, until: (l, crash) => crash || l.startsWith('__PASS__') || l.startsWith('__FAIL__') });
    run.current = current;
    const { timedOut } = await current.finished;

    if (run.current !== current) return;
    const verdict = lines.find((l) => l.startsWith('__PASS__') || l.startsWith('__FAIL__'));
    const logs = lines.filter((l) => l !== verdict);
    const pass = verdict === '__PASS__';
    setResult({ pass, logs, message: pass ? 'All tests passed. Blade forged.' : verdict?.slice(9) ?? (timedOut ? 'Timed out: infinite loop, or a promise that never settles.' : logs.at(-1) ?? 'No result') });
    sfx(pass ? 'win' : 'bad');
    if (pass && !state.forge[c.id]) {
      update((s) => {
        const passed = { ...s, forge: { ...s.forge, [c.id]: true } };
        return s.peeked[c.id] ? passed : gainXp(passed, 60 * c.difficulty);
      });
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); test(); }
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const field = e.currentTarget;
      field.setRangeText('  ', field.selectionStart, field.selectionEnd, 'end');
      setCode(field.value);
    }
    if (e.key === 'Escape') e.currentTarget.blur();
  };

  return (
    <div className="card">
      <button className="btn small ghost" onClick={onBack}><ArrowLeft aria-hidden /> All challenges</button>
      <h2>{c.title} {state.forge[c.id] && <Check className="done" aria-label="Passed" />}</h2>
      <p className="pre"><Rich text={c.prompt} /></p>
      <textarea className="editor" aria-label="Your solution" spellCheck="false" rows={18} value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={onKeyDown} />
      <p className="muted key-hint">Tab indents. Esc leaves the editor.</p>
      <div className="row">
        <button className="btn primary" onClick={test} disabled={result?.running}><Hammer aria-hidden /> Run tests <span className="key-hint">(⌘↵)</span></button>
        <button className="btn" onClick={() => setHints((h) => h + 1)} disabled={hints >= (c.hints?.length ?? 0)}>Hint</button>
        <button className="btn ghost" onClick={() => {
          if (!reveal && !state.forge[c.id]) update((s) => ({ ...s, peeked: { ...s.peeked, [c.id]: true } }));
          setReveal(!reveal);
        }}>{reveal ? 'Hide' : 'Show'} solution</button>
        <button className="btn ghost" onClick={() => { stopRun(); setCode(c.starter); setResult(null); }}>Reset</button>
      </div>
      {c.hints?.slice(0, hints).map((h) => <p key={h} className="why"><Lightbulb aria-hidden /> <Rich text={h} /></p>)}
      <div aria-live="polite">
        {result && !result.running && (
          <>
            <p className={`why ${result.pass ? 'good' : 'bad'}`}>{result.message}</p>
            {result.logs!.length > 0 && <pre className="output">{result.logs!.join('\n')}</pre>}
          </>
        )}
      </div>
      {(reveal || result?.pass) && (
        <div className="explain">
          <h3>Reference solution</h3>
          <Code>{c.solution}</Code>
          <p><Rich text={c.explanation ?? ''} /></p>
        </div>
      )}
    </div>
  );
}

export function Forge() {
  const { state } = useGame();
  const [id, setId] = useState<string | null>(null);
  const current = FORGE.find((c) => c.id === id);
  if (current) return <Challenge key={current.id} c={current} onBack={() => setId(null)} />;
  return (
    <>
      <div className="card">
        <p className="eyebrow">The Forge · coding rounds</p>
        <h1>{Object.keys(state.forge).length} / {FORGE.length} forged</h1>
        <p className="muted">The implementations interviewers ask you to write live. XP is only for challenges you pass without ever opening the solution.</p>
      </div>
      <div className="zones">
        {FORGE.map((c) => (
          <button key={c.id} className="zone" onClick={() => { setId(c.id); window.scrollTo({ top: 0 }); }}>
            <strong>{c.title}</strong>
            <span className={`pill d${c.difficulty}`}>{['', 'Easy', 'Medium', 'Hard'][c.difficulty]}</span>
            {state.forge[c.id] && <span className="done"><Check aria-hidden /> forged</span>}
          </button>
        ))}
      </div>
    </>
  );
}
