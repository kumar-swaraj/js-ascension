import type { Go, RealmCard } from '../game/types.ts';
import type { Rank, Standing } from '../game/rank.ts';
import { Ascension } from '../components/Ascension.tsx';
import { DAILY_GOAL, dayKey, topicMastery } from '../game/engine.ts';
import { BY_TOPIC, QUESTIONS, REGIONS, TOPIC_NAMES } from '../game/data.ts';
import { useGame } from '../game/store.ts';
import { useSyncExternalStore } from 'react';
import { ArrowRight, Skull, Star, Swords, Trophy } from 'lucide-react';

type Props = {
  go: Go;
  standing: Standing;
  realms: RealmCard[] | undefined;
  gates: readonly Rank[];
  realmName: string | undefined;
  realmsError: string;
  onRetry: () => void;
  stamp: boolean;
  onStamped: () => void;
};

const SHORT = '(max-height: 700px)';
const watchShort = (changed: () => void) => {
  const query = matchMedia(SHORT);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};

export function Home({ go, standing, realms, gates, realmName, realmsError, onRetry, stamp, onStamped }: Props) {
  const { state } = useGame();
  const daily = state.daily.date === dayKey() ? state.daily.count : 0;
  const threats = Object.entries(state.threat).filter(([, t]) => t > 0).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const overall = topicMastery(QUESTIONS, state.qstats);
  const nextTopic = REGIONS.flatMap((r) => r.topics).find((t) => topicMastery(BY_TOPIC[t.id]!, state.qstats).stars < 3);

  // A trial that can be taken comes first: straight under the realm, and the one thing to press. Where there is
  // little height it goes above the realm, so the button is on screen.
  const short = useSyncExternalStore(watchShort, () => matchMedia(SHORT).matches, () => false);
  const urgent = realms?.some((r) => r.state === 'next' && (r.trial.state === 'ready' || r.trial.state === 'running')) ?? false;
  const ascension = <Ascension key="ascension" standing={standing} realms={realms} gates={gates} error={realmsError} onRetry={onRetry} onTrial={() => go('trial')} stamp={stamp} onStamped={onStamped} />;

  return (
    <>
      <section className={`hero ${urgent && !short ? 'waiting-trial' : ''}`}>
        {urgent && short && ascension}
        <div className="card">
          <h1 key={realmName} className="realm-name swap">{realmName ?? 'World progress'}</h1>
          <p className="tally">{overall.mastered} <small>/ {overall.total} questions mastered</small></p>
          <div className="bar"><i style={{ width: `${overall.ratio * 100}%` }} /></div>
          {nextTopic && (
            <button className={`btn ${threats.length || urgent ? '' : 'primary'}`} onClick={() => go('quest', { kind: 'topic', topic: nextTopic.id })}>
              {overall.seen ? 'Continue' : 'Start'}: {nextTopic.name} <ArrowRight aria-hidden />
            </button>
          )}
        </div>
        {urgent && !short && ascension}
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
              <button className={`btn ${urgent ? '' : 'primary'}`} onClick={() => go('quest', { kind: 'nemesis' })}><Swords aria-hidden /> Hunt your nemesis</button>
            </>
          ) : (
            <p className="muted">Empty. Topics you miss appear here and keep coming back until you beat them.</p>
          )}
        </div>
      </section>

      {!urgent && ascension}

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
