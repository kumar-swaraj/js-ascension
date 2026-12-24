import type { Go } from '../game/types.ts';
import { DAILY_GOAL, dayKey, topicMastery } from '../game/engine.ts';
import { BY_TOPIC, QUESTIONS, REGIONS, TOPIC_NAMES } from '../game/data.ts';
import { useGame } from '../game/store.ts';
import { ArrowRight, Skull, Star, Swords, Trophy } from 'lucide-react';

export function Home({ go }: { go: Go }) {
  const { state } = useGame();
  const daily = state.daily.date === dayKey() ? state.daily.count : 0;
  const threats = Object.entries(state.threat).filter(([, t]) => t > 0).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const overall = topicMastery(QUESTIONS, state.qstats);
  const nextTopic = REGIONS.flatMap((r) => r.topics).find((t) => topicMastery(BY_TOPIC[t.id]!, state.qstats).stars < 3);

  return (
    <>
      <section className="hero">
        <div className="card">
          <p className="eyebrow">World progress</p>
          <h1>{overall.mastered} <small>/ {overall.total} questions mastered</small></h1>
          <div className="bar"><i style={{ width: `${overall.ratio * 100}%` }} /></div>
          {nextTopic && (
            <button className={`btn ${threats.length ? '' : 'primary'}`} onClick={() => go('quest', { kind: 'topic', topic: nextTopic.id })}>
              {overall.seen ? 'Continue' : 'Start'}: {nextTopic.name} <ArrowRight aria-hidden />
            </button>
          )}
        </div>
        <div className="card">
          <p className="eyebrow">Daily bounty</p>
          <h3>{Math.min(daily, DAILY_GOAL)} / {DAILY_GOAL} first-try answers</h3>
          <div className="bar gold"><i style={{ width: `${Math.min(1, daily / DAILY_GOAL) * 100}%` }} /></div>
          <p className="muted">Reward: +200 XP and a power-up of each kind.</p>
        </div>
        <div className="card nemesis">
          <p className="eyebrow">Nemesis board</p>
          {threats.length ? (
            <>
              <ul>
                {threats.map(([id, t]) => (
                  <li key={id}><button className="link" onClick={() => go('quest', { kind: 'topic', topic: id })}>{TOPIC_NAMES[id]}</button><span className="bar threat" role="img" aria-label={`threat ${t} of 10`}><i style={{ width: `${t * 10}%` }} /></span></li>
                ))}
              </ul>
              <button className="btn primary" onClick={() => go('quest', { kind: 'nemesis' })}><Swords aria-hidden /> Hunt your nemesis</button>
            </>
          ) : (
            <p className="muted">Empty. Topics you miss appear here and keep coming back until you beat them.</p>
          )}
        </div>
      </section>

      {REGIONS.map((r, n) => {
        const count = r.topics.reduce((sum, t) => sum + BY_TOPIC[t.id]!.length, 0);
        const ratio = topicMastery(r.topics.flatMap((t) => BY_TOPIC[t.id]!), state.qstats).ratio;
        return (
          <section key={r.id} className="region">
            <header>
              <div>
                <p className="eyebrow">Region {n + 1} · {count} questions · {Math.round(ratio * 100)}% mastered</p>
                <h2>{r.name}</h2>
                <p className="muted">{r.tagline}</p>
              </div>
              <button className={`btn boss-btn ${state.bosses[r.id] ? 'beaten' : ''}`} onClick={() => go('quest', { kind: 'boss', region: r.id })}>
                {state.bosses[r.id] ? <Trophy aria-hidden /> : <Skull aria-hidden />} Boss: {r.boss}
              </button>
            </header>
            <div className="zones">
              {r.topics.map((t) => {
                const m = topicMastery(BY_TOPIC[t.id]!, state.qstats);
                return (
                  <button key={t.id} className="zone" onClick={() => go('quest', { kind: 'topic', topic: t.id })}>
                    <strong>{t.name}</strong>
                    <span className="stars" role="img" aria-label={`${m.stars} of 3 stars`}>{[0, 1, 2].map((s) => <Star key={s} className={s < m.stars ? 'on' : ''} />)}</span>
                    <div className="bar"><i style={{ width: `${m.ratio * 100}%` }} /></div>
                    <span className="muted">{m.mastered}/{m.total} mastered</span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}
