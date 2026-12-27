import type { RealmCard } from '../game/types.ts';
import { useEffect, useRef } from 'react';
import { useInView, useReducedMotion } from 'motion/react';
import { Swords } from 'lucide-react';
import { RANKS, meets, type Rank, type Standing } from '../game/rank.ts';
import { music } from '../game/music.ts';
import { until } from '../game/when.ts';
import { FarPeak, Horizon } from './Horizon.tsx';

type Props = {
  standing: Standing;
  // undefined until the server has answered.
  realms: RealmCard[] | undefined;
  // The ranks at which a realm opens.
  gates: readonly Rank[];
  error: string;
  onRetry: () => void;
  onTrial: () => void;
  // A rank has been earned here and the seal has not been stamped for it yet.
  stamp: boolean;
  onStamped: () => void;
};

// The seal comes down on the page.
const STAMP: Keyframe[] = [{ opacity: 0, scale: 2.1, rotate: '-14deg' }, { opacity: 1, scale: 0.9, rotate: '2deg', offset: 0.55 }, { opacity: 1, scale: 1, rotate: '0deg' }];

export const rankName = ({ rank, mark }: Standing) => `${rank}${mark}`;

const Need = ({ label, have, need }: { label: string; have: number; need: number }) => (
  <div className="need">
    <span>{label}</span>
    <b>{Math.min(have, need)} / {need}</b>
    <div className="bar" aria-hidden="true"><i style={{ width: `${need ? Math.min(1, have / need) * 100 : 100}%` }} /></div>
  </div>
);

function Seal({ standing, stamp, onStamped }: Pick<Props, 'standing' | 'stamp' | 'onStamped'>) {
  const ref = useRef<HTMLDivElement>(null);
  // All of it, clear of the header that stays at the top.
  const seen = useInView(ref, { amount: 'all', margin: '-80px 0px 0px 0px' });
  const still = useReducedMotion();

  // Once, and only when the seal can be seen.
  useEffect(() => {
    if (!stamp || !seen) return;
    music.stinger('levelup');
    if (!still) ref.current?.animate(STAMP, { duration: 600, easing: 'cubic-bezier(.2,.9,.25,1)' });
    onStamped();
  }, [stamp, seen, still, onStamped]);

  return (
    <figure className="seal-block">
      <div ref={ref} className={`rank-seal ${standing.rank.length > 2 ? 'long' : ''}`} role="img" aria-label={`Your rank: ${rankName(standing)}`}>
        <strong key={rankName(standing)} className="swap">{standing.rank}{standing.mark && <small>{standing.mark === '-' ? '−' : '+'}</small>}</strong>
      </div>
      <figcaption aria-hidden="true">Your rank</figcaption>
    </figure>
  );
}

function Ladder({ rank, gates }: { rank: Rank; gates: readonly Rank[] }) {
  // SSS is the owner's, and shown to the owner alone.
  const steps = RANKS.filter((r) => r !== 'SSS' || rank === 'SSS');
  return (
    <ol className="ladder" aria-label="Ranks, lowest first">
      {steps.map((step) => (
        <li key={step} className={`${step === rank ? 'now' : meets(rank, step) ? 'past' : ''} ${gates.includes(step) ? 'gate' : ''}`} aria-current={step === rank ? 'step' : undefined}>
          {step}
          {gates.includes(step) && <span className="sr-only">, opens a realm</span>}
        </li>
      ))}
    </ol>
  );
}

function Stop({ card, standing }: { card: RealmCard; standing: Standing }) {
  if (card.state === 'beyond') {
    return (
      <li className="stop beyond">
        <div className="horizon"><FarPeak /></div>
        <p className="muted">Something else stirs further out.</p>
      </li>
    );
  }
  if (card.state === 'open') {
    return (
      <li className="stop open">
        <div className="horizon"><Horizon order={card.order} /></div>
        <h3>{card.name}</h3>
        <p className="muted">{card.order === 1 ? 'You are here. Its regions are below.' : card.built ? 'Open to you.' : 'Open to you. It is being built.'}</p>
      </li>
    );
  }
  const { trial, rank } = card;
  return (
    <li className={`stop next ${trial.state}`}>
      <div className="horizon">
        <Horizon order={card.order} />
        <span className="gate-stamp" aria-hidden="true">{rank}</span>
      </div>
      <h3><span aria-hidden="true">???</span><span className="sr-only">A realm not yet named</span></h3>
      <p className="muted">
        {trial.state === 'ready' && `Sealed. You hold rank ${rank}: pass its trial to enter.`}
        {trial.state === 'running' && 'Sealed. Your trial is running.'}
        {trial.state === 'cooling' && `Needs rank ${rank}. Try the trial again in ${until(trial.retryAt)}.`}
        {trial.state === 'closed' && 'The owner has closed this realm to you.'}
        {trial.state === 'locked' && (meets(standing.rank, rank) ? `Needs rank ${rank}. Your latest progress has not reached the server yet.` : `Sealed. Needs rank ${rank}, then a trial.`)}
      </p>
    </li>
  );
}

// Holds the path's shape while the server is asked. The last stop has no name, like the hint it usually turns into.
const Waiting = () => (
  <>
    {[1, 2, 3].map((n) => (
      <li key={n} className="stop waiting">
        <div className="horizon" />
        {n < 3 && <h3>&nbsp;</h3>}
        <p className="muted">{n === 1 ? 'Looking for the realms…' : ' '}</p>
      </li>
    ))}
  </>
);

// The player's own rank, what the next one asks, and the realms as far as they are allowed to see them.
export function Ascension({ standing, realms, gates, error, onRetry, onTrial, stamp, onStamped }: Props) {
  const { next } = standing;
  const gate = realms?.find((r) => r.state === 'next');
  const waiting = gate?.state === 'next' && (gate.trial.state === 'ready' || gate.trial.state === 'running') ? gate.trial.state : null;
  return (
    <section className="ascension" aria-labelledby="ascension-title">
      <div className="card rank-card">
        <Seal standing={standing} stamp={stamp} onStamped={onStamped} />
        <div className="rank-head">
          <h2 id="ascension-title">Ascension</h2>
          {waiting && <p>{waiting === 'running' ? 'Your trial is running.' : 'A sealed realm will hear you.'}</p>}
          {!next && <p className="muted">{standing.rank === 'SSS' ? 'The owner’s rank. Nothing stands above it.' : 'The highest rank that can be earned.'}</p>}
        </div>
        {waiting && <button type="button" className="btn primary rank-trial" onClick={onTrial}><Swords aria-hidden /> {waiting === 'running' ? 'Resume the trial' : 'Face the trial'}</button>}
        <Ladder rank={standing.rank} gates={gates} />
        {next && (
          <div className="rank-next">
            <h3>To reach rank {next.rank}:</h3>
            <div className="needs">
              <Need label="Bosses beaten" have={standing.bosses} need={next.bosses} />
              <Need label="Questions mastered" have={standing.mastered} need={next.mastered} />
            </div>
            <p className="muted">Mastered: right on the first try, without 50/50 or Insight, and not missed since. + and − only show how far into a rank you are.</p>
          </div>
        )}
      </div>
      {error && !realms ? (
        <div className="card">
          <p className="nudge" role="alert">The realms could not be read: {error}</p>
          <button type="button" className="btn" onClick={onRetry}>Try again</button>
        </div>
      ) : (
        <ol className="path" aria-label="Realms" aria-busy={!realms}>
          {realms
            ? realms.map((card, i) => <Stop key={card.state === 'beyond' ? 'beyond' : `${card.state}-${card.order}-${i}`} card={card} standing={standing} />)
            : <Waiting />}
        </ol>
      )}
    </section>
  );
}
