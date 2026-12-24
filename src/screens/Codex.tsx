import type { Go, Method } from '../game/types.ts';
import { useState } from 'react';
import { shuffle } from '../game/engine.ts';
import { CODEX } from '../game/data.ts';
import { Playground } from '../components/Playground.tsx';
import { Rich } from '../components/Code.tsx';
import { drillQuestions } from '../game/drill.ts';
import { Target } from 'lucide-react';

export function Codex({ go }: { go: Go }) {
  const [tab, setTab] = useState(CODEX[0]?.id);
  const [search, setSearch] = useState('');
  const [mutating, setMutating] = useState('all');
  const [open, setOpen] = useState<string | null>(null);
  const type = CODEX.find((c) => c.id === tab);

  if (!type) return <div className="card">No codex data found.</div>;

  const term = search.trim().toLowerCase();
  const match = (m: Method) =>
    (mutating === 'all' || m.mutates === (mutating === 'yes')) &&
    (!term || `${m.name} ${m.summary} ${m.category ?? ''}`.toLowerCase().includes(term));
  // A search looks across every type.
  const source = term ? CODEX.flatMap((c) => c.methods.map((m) => ({ ...m, type: c }))) : type.methods.map((m) => ({ ...m, type }));
  const shown = source.filter(match);
  const groups = Object.entries(Object.groupBy(shown, (m) => (term ? m.type.name : m.category ?? 'Other')));

  return (
    <>
      <div className="card">
        <h1>Codex</h1>
        <div className="tabs" role="tablist">
          {CODEX.map((c) => (
            <button key={c.id} role="tab" aria-selected={!term && c.id === tab} className={`btn small ${!term && c.id === tab ? 'on' : ''}`} onClick={() => { setTab(c.id); setSearch(''); setOpen(null); }}>
              {c.name} <b>{c.methods.length}</b>
            </button>
          ))}
        </div>
        <div className="row">
          <input type="search" placeholder="Search all methods…" aria-label="Search methods" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Filter by mutation" value={mutating} onChange={(e) => setMutating(e.target.value)}>
            <option value="all">All</option>
            <option value="yes">Mutates</option>
            <option value="no">Does not mutate</option>
          </select>
          <button className="btn primary" onClick={() => go('quest', { kind: 'drill', questions: shuffle(drillQuestions(type)).slice(0, 12), title: `${type.name} weapon drill` })}>
            <Target aria-hidden /> Drill {type.name}
          </button>
        </div>
      </div>

      {!shown.length && <p className="muted center">No method matches.</p>}
      {groups.map(([group, methods]) => (
        <section key={group}>
          <h3 className="eyebrow">{group}</h3>
          <div className="methods">
            {methods!.map((m) => {
              const id = `${m.type.id}.${m.name}`;
              const isOpen = open === id;
              return (
                <div key={id} className={`card method ${isOpen ? 'open' : ''}`}>
                  <button className="method-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}>
                    <code>{m.signature}</code>
                    <span className={`pill ${m.mutates ? 'd3' : 'd1'}`}>{m.mutates ? 'mutates' : 'safe'}</span>
                    <span className="muted"><Rich text={m.summary} /></span>
                  </button>
                  {isOpen && (
                    <>
                      <p><strong>Returns:</strong> <Rich text={m.returns} /></p>
                      <p className="why bad"><strong>Interview trap:</strong> <Rich text={m.gotcha} /></p>
                      <Playground initial={m.example} />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
