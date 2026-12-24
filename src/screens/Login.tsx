import type { Persona } from '../game/types.ts';
import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Eye, EyeOff } from 'lucide-react';
import { PERSONAS, personaFor } from '../game/personas.ts';
import { Crest, ICONS } from '../components/Armory.tsx';
import { Backdrop } from '../components/Overlays.tsx';
import { EASE, SPRING } from '../game/motion.ts';

// On touch, focusing the password would throw the keyboard up over the character select.
const hasMouse = () => window.matchMedia('(pointer: fine)').matches;

// The character whose card is on the table.
function HeroCard({ persona }: { persona: Persona }) {
  const flip = useReducedMotion() ? 0 : 80;
  const Mark = ICONS[persona.armory[0]!.icon]!;
  return (
    <motion.article
      className="hero-card"
      initial={{ opacity: 0, rotateY: -flip }}
      animate={{ opacity: 1, rotateY: 0 }}
      exit={{ opacity: 0, rotateY: flip }}
      transition={{ duration: 0.2, ease: EASE }}
    >
      <Mark className="corner" aria-hidden />
      <Crest persona={persona} />
      <div>
        <h2>{persona.name}</h2>
        <p className="game">{persona.game}</p>
      </div>
      <p>{persona.story}</p>
      <ul>
        {persona.armory.map(({ icon, name }) => {
          const Icon = ICONS[icon]!;
          return <li key={name}><Icon aria-hidden />{name}</li>;
        })}
      </ul>
    </motion.article>
  );
}

type Props = { error: string; busy: boolean; lastUser: string | null; onSubmit: (name: string, password: string) => void };

export function Login({ error, busy, lastUser, onSubmit }: Props) {
  const [name, setName] = useState(lastUser ?? PERSONAS[0]!.username);
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const persona = personaFor(name.trim());
  // Typing another name keeps the last character on the table.
  const [featured, setFeatured] = useState(persona ?? PERSONAS[0]!);
  if (persona && persona !== featured) setFeatured(persona);

  return (
    <div className="select">
      <Backdrop world={featured.username} />
      <header>
        <h1 className="wordmark"><span>JS</span> Ascension</h1>
        <p>Pick your character. Enter the password. Climb.</p>
      </header>
      <div className="table">
        <div className="stage" aria-live="polite">
          <AnimatePresence mode="wait">
            <HeroCard key={featured.username} persona={featured} />
          </AnimatePresence>
        </div>
        <div className="hand">
          <div className="roster" role="group" aria-label="Characters">
            {PERSONAS.map((p, i) => (
              <motion.button
                key={p.username}
                type="button"
                className="roster-card"
                aria-pressed={persona === p}
                onClick={() => { setName(p.username); if (hasMouse()) document.getElementById('password')!.focus(); }}
                initial={{ opacity: 0, y: 26, rotate: -5 }}
                animate={{ opacity: 1, y: persona === p ? -6 : 0, rotate: 0 }}
                whileHover={{ y: persona === p ? -6 : -4 }}
                whileTap={{ scale: 0.96 }}
                transition={{ ...SPRING, delay: i * 0.04, y: SPRING, scale: SPRING }}
              >
                {persona === p && <motion.span className="pick" layoutId="pick" transition={SPRING} />}
                <Crest persona={p} />
                <strong>{p.name}</strong>
              </motion.button>
            ))}
          </div>
          <form className="login" onSubmit={(e) => { e.preventDefault(); onSubmit(name, password); }}>
            <div className="field">
              <label htmlFor="username">Username</label>
              <input id="username" type="text" name="username" autoComplete="username" autoCapitalize="none" spellCheck="false" required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <span className="password">
                <input id="password" type={shown ? 'text' : 'password'} name="password" autoComplete="current-password" autoFocus={hasMouse()} required value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" className="reveal" aria-pressed={shown} aria-label="Show password" onClick={() => setShown(!shown)}>
                  {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                </button>
              </span>
            </div>
            <p className="nudge" role="alert">{error}</p>
            <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Enter the game'}</button>
          </form>
        </div>
      </div>
    </div>
  );
}
