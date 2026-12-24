import { useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { PERSONAS, personaFor } from '../game/personas.js';
import { Crest } from '../components/Armory.jsx';

export function Login({ error, busy, onSubmit }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const passwordRef = useRef(null);
  const persona = personaFor(name.trim());

  return (
    <div className="title-screen">
      <h1 className="wordmark"><span>JS</span> Ascension</h1>
      <h2>Choose your character and sign in</h2>
      <div className="roster" role="group" aria-label="Characters">
        {PERSONAS.map((p) => (
          <button key={p.username} type="button" className="roster-card" aria-pressed={persona === p} onClick={() => { setName(p.username); passwordRef.current.focus(); }}>
            <Crest persona={p} />
            <strong>{p.name}</strong>
            <small>{p.game}</small>
          </button>
        ))}
      </div>
      <form className="login" onSubmit={(e) => { e.preventDefault(); onSubmit(name, password); }}>
        <div className="field">
          <label htmlFor="username">Username</label>
          <input id="username" type="text" name="username" autoComplete="username" autoCapitalize="none" spellCheck="false" autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <span className="password">
            <input id="password" ref={passwordRef} type={shown ? 'text' : 'password'} name="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className="reveal" aria-pressed={shown} aria-label="Show password" onClick={() => setShown(!shown)}>
              {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            </button>
          </span>
        </div>
        <p className="nudge" role="alert">{error}</p>
        <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}
