import type { CSSProperties } from 'react';
import type { HeroClass, Region, Save } from '../game/types.ts';
import { useEffect, useRef, useState } from 'react';
import { HeartPulse, Shield, Skull, Sparkles, Swords, WandSparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { HEROES } from '../game/engine.ts';
import { FADE } from '../game/motion.ts';
import { Scene } from './Scene.tsx';
import { music } from '../game/music.ts';

/** Sparks flying out from the parent's centre. Decorative only. */
export const Burst = ({ big = false }) => (
  <span className={`burst ${big ? 'big' : ''}`} aria-hidden="true">
    {Array.from({ length: big ? 36 : 14 }, (_, i, ) => (
      <i key={i} style={{ '--a': `${(i * 137.5) % 360}deg`, '--d': `${(big ? 90 : 36) + ((i * 29) % (big ? 180 : 50))}px`, '--c': ['var(--accent)', 'var(--cream)', 'var(--brick)', 'var(--sage)'][i % 4] } as CSSProperties} />
    ))}
  </span>
);

// The signed-in character's world behind everything; quieter while a quest is running.
export function Backdrop({ calm, world = 'kratos' }: { calm?: boolean; world?: string }) {
  useEffect(() => { document.documentElement.dataset.world = world; }, [world]);
  return (
    <div className={`backdrop ${calm ? 'calm' : ''}`} aria-hidden="true">
      <AnimatePresence>
        <motion.div key={world} {...FADE}><Scene world={world} /></motion.div>
      </AnimatePresence>
    </div>
  );
}

export function BossIntro({ region, onDone }: { region: Region; onDone: () => void }) {
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    music.play('boss');
    // Deferred so StrictMode's double mount does not play it twice.
    const stinger = setTimeout(() => music.stinger('boss'), 0);
    button.current?.focus({ preventScroll: true });
    return () => clearTimeout(stinger);
  }, []);

  return (
    <div className="card center boss-intro">
      <Skull className="boss-mark" aria-hidden />
      <p className="eyebrow">A challenger appears in {region.name}</p>
      <h1>{region.boss}</h1>
      <p className="muted">Protect your hearts. Every first-try answer is a heavy hit.</p>
      <button ref={button} className="btn primary" onClick={onDone}>Fight</button>
    </div>
  );
}

export const LevelUp = ({ level, title }: { level: number; title: string }) => (
  <div className="levelup" role="status">
    <Burst big />
    <Sparkles aria-hidden />
    <strong>Level {level}</strong>
    <span>{title}. A power-up of each kind is yours.</span>
  </div>
);

const HERO_ICONS = { knight: Shield, mage: WandSparkles, rogue: Swords, paladin: HeartPulse };

export const Avatar = ({ cls }: { cls: HeroClass }) => {
  const Icon = HERO_ICONS[cls] ?? Shield;
  return <span className={`avatar ${cls}`}><Icon aria-hidden /></span>;
};

export const HeroPicker = ({ value, onPick }: { value: HeroClass; onPick: (cls: HeroClass) => void }) => (
  <div className="heroes" role="group" aria-label="Choose your hero">
    {(Object.keys(HEROES) as HeroClass[]).map((id) => (
      <button key={id} aria-pressed={value === id} className={`zone ${value === id ? 'picked' : ''}`} onClick={() => onPick(id)}>
        <Avatar cls={id} />
        <strong>{HEROES[id].name}</strong>
        <span className="muted">{HEROES[id].perk}</span>
      </button>
    ))}
  </div>
);

type TitleProps = { onStart: (cls: HeroClass) => void; mastered: number; total: number; avatar: Save['avatar']; realm: string | undefined };

export function TitleScreen({ onStart, mastered, total, avatar, realm }: TitleProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [cls, setCls] = useState(avatar.cls);
  useEffect(() => button.current?.focus(), []);
  return (
    <div className="title-screen">
      <h1 className="wordmark"><span>JS</span> Ascension</h1>
      {/* Holds its line before the name arrives, so nothing below moves. */}
      <div className="realm-name"><span key={realm} className="swap">{realm}</span></div>
      <p>Eight regions, eight bosses, and every trick JavaScript can play on you.</p>
      <p className="muted progress">{mastered ? `${mastered} of ${total} questions mastered. The climb continues.` : `${total} questions stand between you and the summit.`}</p>
      {!avatar.chosen && <HeroPicker value={cls} onPick={setCls} />}
      <button ref={button} className="btn primary big" onClick={() => onStart(cls)}>Press start</button>
      <p className="muted">Headphones recommended. Music and sound can be changed at the top.</p>
    </div>
  );
}
