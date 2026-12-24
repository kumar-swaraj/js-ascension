import { useEffect, useState } from 'react';
import * as api from './game/api.js';
import { cacheKey, newest, readSave } from './game/cache.js';
import { personaFor } from './game/personas.js';
import { Backdrop } from './components/Overlays.jsx';
import { Login } from './screens/Login.jsx';
import App from './App.jsx';

const sessionFor = ({ user, save }) => {
  const persona = personaFor(user.username);
  const hero = persona ? { name: persona.name, cls: persona.hero } : { name: user.username };
  return { user, initial: newest(save, readSave(localStorage, cacheKey(user.id)), hero) };
};

// Signs in, then hands that account's save to the game.
export default function Root() {
  const [session, setSession] = useState();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('js-ascension-theme') ?? 'dusk';
    api.me()
      .then((data) => setSession(sessionFor(data)))
      .catch((e) => { setSession(null); if (e.status !== 401) setError(e.message); });
  }, []);

  const signIn = async (name, password) => {
    setBusy(true);
    setError('');
    try {
      setSession(sessionFor(await api.login(name, password)));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  // Stays in the game if it fails: the session would still be open.
  const signOut = async () => {
    try {
      await api.logout(session.user.id);
    } catch {
      return false;
    }
    setSession(null);
    return true;
  };

  if (session) return <App key={session.user.id} user={session.user} initial={session.initial} onSignOut={signOut} />;
  return (
    <>
      <Backdrop />
      {session === null && <Login error={error} busy={busy} onSubmit={signIn} />}
    </>
  );
}
