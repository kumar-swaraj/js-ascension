import type { Power, QuestKind, Question, Region } from '../game/types.ts';
import { motion } from 'motion/react';
import { EASE } from '../game/motion.ts';
import { useEffect, useState } from 'react';
import { music } from '../game/music.ts';
import { BossIntro, Burst } from '../components/Overlays.tsx';
import { BOSS, type Queued, addRevenge, gainXp, heartsFor, recordFirstPick, shuffle, styleRank, xpBonus, xpFor } from '../game/engine.ts';
import { QUESTIONS, TOPIC_NAMES } from '../game/data.ts';
import { useGame } from '../game/store.ts';
import { QuestionCard } from '../components/QuestionCard.tsx';
import { Eye, Heart, RotateCcw, Scissors, Shield, Skull, Swords, X } from 'lucide-react';

export type PreparedQuest = { kind: QuestKind; title: string; initial: Question[]; region?: Region };
type Props = PreparedQuest & { onExit: () => void; onAgain: () => void; onActive: (unsaved: boolean, immersed?: boolean) => void };

export function Quest({ title, kind, initial, region, onExit, onAgain, onActive }: Props) {
  const { state, update, sfx } = useGame();
  const boss = kind === 'boss';
  const [queue, setQueue] = useState<Queued<Question>[]>(() => initial.map((q) => ({ q })));
  const [index, setIndex] = useState(0);
  const [combo, setCombo] = useState(0);
  const [shield, setShield] = useState(false);
  const [removed, setRemoved] = useState<number[]>([]);
  const [tried, setTried] = useState<number[]>([]);
  const [hp, setHp] = useState(BOSS.hp);
  const [maxHearts] = useState(() => heartsFor(state));
  const [hearts, setHearts] = useState(maxHearts);
  const [float, setFloat] = useState<{ key: number; text: string } | null>(null);
  const [done, setDone] = useState(false);
  const [intro, setIntro] = useState(boss && initial.length > 0);
  const [tally, setTally] = useState<{ xp: number; first: number; answered: number; missed: Question[] }>({ xp: 0, first: 0, answered: 0, missed: [] });

  const running = !done && initial.length > 0;
  useEffect(() => {
    onActive(!done && tally.answered > 0, running);
    return () => onActive(false, false);
  }, [done, running, tally.answered, onActive]);

  // The score follows the fight: more layers as the combo grows or the boss weakens.
  useEffect(() => {
    music.play(!running ? 'world' : boss ? 'boss' : 'quest');
    const level = boss ? (hp <= 30 ? 2 : hp <= 60 ? 1 : 0) : combo >= 6 ? 2 : combo >= 2 ? 1 : 0;
    music.intensity(level);
  }, [running, boss, hp, combo]);

  useEffect(() => {
    if (!float) return undefined;
    const t = setTimeout(() => setFloat(null), 1100);
    return () => clearTimeout(t);
  }, [float]);

  if (!initial.length) {
    return (
      <div className="card center">
        <h2>{kind === 'nemesis' ? 'No nemesis stalks you.' : 'No questions here yet.'}</h2>
        <p>{kind === 'nemesis' ? 'Miss a question and its topic will come hunting.' : 'Add a question file for this topic.'}</p>
        <button className="btn" onClick={onExit}>Back to the map</button>
      </div>
    );
  }

  if (intro) return <BossIntro region={region!} onDone={() => { setIntro(false); window.scrollTo({ top: 0 }); }} />;

  const withBonus = (xp: number) => Math.round(xp * (1 + xpBonus(state.rebirths)));
  const won = boss && hp <= 0;
  const lost = boss && hearts <= 0;

  const finish = () => {
    sfx(won || !boss ? 'win' : 'bad');
    music.stinger(boss && !won ? 'defeat' : 'victory');
    setDone(true);
  };

  const next = () => {
    if (won || lost || index + 1 >= queue.length) return finish();
    setIndex(index + 1);
    setRemoved([]);
    setTried([]);
    window.scrollTo({ top: 0 });
  };

  const onPick = (i: number, attempt: number) => {
    const { q, rematch } = queue[index]!;
    const correct = i === q.answer;
    setTried((t) => [...t, i]);

    if (attempt === 1) {
      update((s) => recordFirstPick(s, q, correct, Date.now(), { assisted: rematch || removed.length > 0 }));
      setTally((t) => ({ ...t, answered: t.answered + 1, first: t.first + (correct ? 1 : 0), missed: correct ? t.missed : [...t.missed, q] }));
    }

    // Out of hearts: the learner still works the question out, but nothing more is scored.
    if (lost) return sfx(correct ? 'good' : 'bad');

    if (correct) {
      const clean = attempt === 1 && !rematch && !removed.length;
      const nextCombo = clean ? combo + 1 : combo;
      const gained = xpFor(q.difficulty, attempt, combo);
      if (clean) setCombo(nextCombo);
      update((s) => gainXp(s, gained, nextCombo));
      const shown = withBonus(gained);
      setTally((t) => ({ ...t, xp: t.xp + shown }));
      setFloat({ key: Date.now(), text: shown ? `+${shown} XP` : 'Learned' });
      if (boss) {
        const damage = attempt === 1 ? BOSS.hp / 10 : attempt === 2 ? 4 : 0;
        const left = Math.max(0, hp - damage);
        setHp(left);
        if (left === 0) update((s) => gainXp({ ...s, bosses: { ...s.bosses, [region!.id]: true } }, 300));
      }
      sfx('good');
      return;
    }

    sfx('bad');
    if (shield) setShield(false);
    else setCombo(0);
    if (boss) setHearts((h) => h - 1);
    if (attempt === 1 && !boss && kind !== 'drill') {
      // More of the weak topic now, and this same question once more at the end.
      setQueue((old) => {
        const grown = addRevenge(old, index, q, QUESTIONS, state.qstats);
        return rematch ? grown : [...grown, { q, rematch: true }];
      });
    }
  };

  const spendPower = (name: Power) => {
    const { q } = queue[index]!;
    if (tried.includes(q.answer) || state.powers[name] < 1) return;
    if (name === 'shield') {
      if (shield) return;
      setShield(true);
    } else {
      const wrong = shuffle([0, 1, 2, 3].filter((i) => i !== q.answer && !removed.includes(i) && !tried.includes(i)));
      const take = wrong.slice(0, name === 'fifty' ? 2 : 1);
      if (!take.length) return;
      setRemoved([...removed, ...take]);
    }
    update((s) => ({ ...s, powers: { ...s.powers, [name]: s.powers[name] - 1 } }));
  };

  if (done) {
    const ratio = tally.answered ? tally.first / tally.answered : 0;
    const grade = ratio >= 0.9 ? 'S' : ratio >= 0.75 ? 'A' : ratio >= 0.55 ? 'B' : 'C';
    const weak = [...new Set(tally.missed.map((q) => TOPIC_NAMES[q.topic]))];
    return (
      <div className="card center result">
        {(won || (!boss && grade === 'S')) && <Burst big />}
        <p className="eyebrow">{title}</p>
        <div className={`grade r-${grade}`} aria-label={`Grade ${grade}`}>{grade}</div>
        <h1>{boss ? (won ? `${region!.boss} is defeated` : 'You were defeated') : ratio === 1 ? 'Flawless victory' : 'Quest complete'}</h1>
        <div className="stats">
          <div><strong>{tally.first}/{tally.answered}</strong><span>first try</span></div>
          <div><strong>+{tally.xp + (won ? withBonus(300) : 0)}</strong><span>XP</span></div>
          <div><strong>{Math.round(ratio * 100)}%</strong><span>accuracy</span></div>
        </div>
        {boss && !won && <p>Win by dealing full damage before your hearts run out. First-try answers hit hardest.</p>}
        {weak.length > 0 && <p>Nemesis now tracking: <strong>{weak.join(', ')}</strong></p>}
        <div className="row center">
          <button className="btn primary" onClick={onAgain}>{boss && !won ? 'Retry the fight' : 'Play again'}</button>
          <button className="btn" onClick={onExit}>Back to the map</button>
        </div>
      </div>
    );
  }

  const { q, revenge, rematch } = queue[index]!;
  const solved = tried.includes(q.answer);
  const rank = styleRank(combo);

  return (
    <div className="quest">
      <div className="hud">
        <button className="btn small ghost" onClick={onExit}><X aria-hidden /> Leave</button>
        <div className="grow">
          <p className="eyebrow">{title} · {index + 1} / {queue.length}</p>
          <div className="bar"><i style={{ width: `${(index / queue.length) * 100}%` }} /></div>
        </div>
        <div className={`rank r-${rank}`} title={`Combo ${combo}`}>
          <strong key={combo}>{rank}</strong><span>combo ×{combo}</span>
        </div>
        {float && <div key={float.key} className="float" aria-hidden="true">{float.text}</div>}
        {float && <Burst key={`burst-${float.key}`} />}
      </div>

      {boss && (
        <div className="boss card">
          <div className="row spread"><strong><Skull aria-hidden /> {region!.boss}</strong><span key={hearts} className="hearts" role="img" aria-label={`${hearts} hearts left`}>{Array.from({ length: maxHearts }, (_, h) => <Heart key={h} aria-hidden className={h < hearts ? 'full' : ''} />)}</span></div>
          <div className={`bar hp ${hp < BOSS.hp ? (hp % 20 ? 'hit-a' : 'hit-b') : ''}`} role="meter" aria-label="Boss health" aria-valuenow={hp} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${hp}%` }} /></div>
          <span className="muted">No revenge questions mid-fight. Misses go to your Nemesis board.</span>
        </div>
      )}

      {(revenge || rematch) && <p className="nemesis-tag">{rematch ? <><RotateCcw aria-hidden /> Rematch: you missed this one</> : <><Swords aria-hidden /> Nemesis strike: more {TOPIC_NAMES[q.topic]}</>}</p>}

      {/* Enter only: answering by keyboard must never wait on an exit. */}
      <motion.div key={`${index}-${q.id}`} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.24, ease: EASE }}>
        <QuestionCard
          q={q}
          removed={removed}
          onPick={onPick}
          onNext={next}
          nextLabel={won || lost || index + 1 >= queue.length ? 'See results' : 'Next'}
        />
      </motion.div>
      {lost && !solved && <p className="nudge center">Your last heart is gone. Solve this one to learn it, then see your results.</p>}

      {!solved && !lost && (
        <div className="powers" aria-label="Power-ups">
          <button className="btn small" disabled={!state.powers.fifty} onClick={() => spendPower('fifty')}><Scissors aria-hidden /> 50/50 <b>{state.powers.fifty}</b></button>
          <button className="btn small" disabled={!state.powers.insight} onClick={() => spendPower('insight')}><Eye aria-hidden /> Insight: remove 1 <b>{state.powers.insight}</b></button>
          <button className="btn small" disabled={!state.powers.shield || shield} onClick={() => spendPower('shield')}><Shield aria-hidden /> {shield ? 'Shield up' : 'Combo shield'} <b>{state.powers.shield}</b></button>
        </div>
      )}
    </div>
  );
}
