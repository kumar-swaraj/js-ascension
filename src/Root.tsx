import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import * as api from './game/api.ts';
import { FADE } from './game/motion.ts';
import { cacheKey, newest, readSave } from './game/cache.ts';
import { personaFor } from './game/personas.ts';
import { Login } from './screens/Login.tsx';
import App from './App.tsx';

const sessionFor = ({ user, save }: api.Session) => {
  const persona = personaFor(user.username);
  const hero = persona ? { name: persona.name, cls: persona.hero } : { name: user.username };
  return { user, initial: newest(save, readSave(localStorage, cacheKey(user.id)), hero) };
};

// Signs in, then hands that account's save to the game.
export default function Root() {
  // undefined while asking the server, null when signed out
  const [session, setSession] = useState<ReturnType<typeof sessionFor> | null>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.me()
      .then((data) => setSession(sessionFor(data)))
      .catch((e) => { setSession(null); if (e.status !== 401) setError(e.message); });
  }, []);

  const signIn = async (name: string, password: string) => {
    setBusy(true);
    setError('');
    try {
      const data = await api.login(name, password);
      localStorage.setItem('js-ascension-last', data.user.username);
      setSession(sessionFor(data));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Stays in the game if it fails: the session would still be open.
  const signOut = async () => {
    try {
      await api.logout(session!.user.id);
    } catch {
      return false;
    }
    setSession(null);
    return true;
  };

  // Motion drops movement, and keeps fades, when the system asks for reduced motion.
  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait">
        {session ? (
          <motion.div key={session.user.id} {...FADE}>
            <App user={session.user} initial={session.initial} onSignOut={signOut} />
          </motion.div>
        ) : (
          <motion.div key="signed-out" {...FADE}>
            {session === null && <Login error={error} busy={busy} lastUser={localStorage.getItem('js-ascension-last')} onSubmit={signIn} />}
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
