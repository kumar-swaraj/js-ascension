import { useEffect, useRef, useState } from 'react';
import { runCode } from '../game/runner.ts';
import { Play } from 'lucide-react';

export function Playground({ initial, rows }: { initial: string; rows?: number }) {
  const [code, setCode] = useState(initial);
  const [lines, setLines] = useState<string[] | null>(null);
  const run = useRef<ReturnType<typeof runCode>>(null);
  useEffect(() => () => run.current?.stop(), []);

  const start = () => {
    run.current?.stop();
    setLines([]);
    const current = runCode(code, (line) => run.current === current && setLines((l) => [...(l ?? []), line].slice(-200)), { timeout: 2000 });
    run.current = current;
    current.finished.then(({ stuck }) => {
      if (stuck && run.current === current) setLines((l) => [...(l ?? []), 'Stopped after 2 s: the code never finished (endless loop?).']);
    });
  };

  return (
    <div className="playground">
      <textarea
        aria-label="Code editor"
        spellCheck="false"
        rows={rows ?? Math.min(14, code.split('\n').length + 1)}
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <div className="row">
        <button className="btn small" onClick={start}><Play aria-hidden /> Run</button>
        <button className="btn small ghost" onClick={() => { run.current?.stop(); run.current = null; setCode(initial); setLines(null); }}>Reset</button>
      </div>
      {lines && <pre className="output" aria-live="polite">{lines.length ? lines.join('\n') : '(no output)'}</pre>}
    </div>
  );
}
