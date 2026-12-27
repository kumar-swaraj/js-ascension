import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import * as api from './game/api.ts';
import { FADE, useCollapse } from './game/motion.ts';
import { cacheKey, keepCopy, readSave } from './game/cache.ts';
import { openReplica } from './game/sync.ts';
import { personaFor } from './game/personas.ts';
import { Login } from './screens/Login.tsx';
import { Join } from './screens/Join.tsx';
import App from './App.tsx';

const sessionFor = ({ user, save, revision }: api.Session) => {
  const persona = personaFor(user.username);
  const hero = persona ? { name: persona.name, cls: persona.hero } : { name: user.username };
  const key = cacheKey(user.id);
  const { aside, ...initial } = openReplica({ save, revision }, readSave(localStorage, key), hero, crypto.randomUUID());
  // Before the game writes over the browser's copy. Only a copy that was really stored is spoken of.
  const arrived = aside ? keepCopy(localStorage, key, aside) : false;
  return { user, initial, arrived };
};

// An invite token rides in the fragment, which a browser never sends to any server.
const inviteIn = (hash: string) => (hash.startsWith('#invite=') ? hash.slice('#invite='.length) : null);
const hideInvite = () => window.history.replaceState(null, '', window.location.pathname + window.location.search);

// Signs in, then hands that account's save to the game.
export default function Root() {
  // undefined while asking the server, null when signed out
  const [session, setSession] = useState<ReturnType<typeof sessionFor> | null>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Held in memory only; the address bar loses it as soon as it is read.
  const [invite, setInvite] = useState(() => inviteIn(window.location.hash));
  const note = useCollapse();

  useEffect(() => {
    if (inviteIn(window.location.hash) !== null) hideInvite();
    // A link pasted into a tab that already has the game open changes only the fragment.
    const read = () => {
      const token = inviteIn(window.location.hash);
      if (token === null) return;
      setInvite(token);
      hideInvite();
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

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

  const joined = (data: api.Session) => {
    localStorage.setItem('js-ascension-last', data.user.username);
    setError('');
    setInvite(null);
    setSession(sessionFor(data));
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
            <AnimatePresence>
              {invite !== null && (
                <motion.div role="status" {...note}>
                  <div className="invite-note">
                    <span>You are signed in as <strong>{session.user.username}</strong>, so this invite link was not used. It makes a new account: sign out on the Hero screen to use it.</span>
                    <button type="button" className="btn small" onClick={() => setInvite(null)}>Dismiss</button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            <App user={session.user} initial={session.initial} arrived={session.arrived} onSignOut={signOut} />
          </motion.div>
        ) : (
          <motion.div key={invite === null ? 'signed-out' : `invite-${invite}`} {...FADE}>
            {session === null && (invite === null
              ? <Login error={error} busy={busy} lastUser={localStorage.getItem('js-ascension-last')} onSubmit={signIn} />
              : <Join token={invite} onJoined={joined} onLeave={() => setInvite(null)} />)}
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
