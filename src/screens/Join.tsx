import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Ticket } from 'lucide-react';
import * as api from '../game/api.ts';
import { FADE } from '../game/motion.ts';
import { PASSWORD_HINT, PASSWORD_MAX, focusBox, newPasswordProblem } from '../game/password.ts';
import { Backdrop } from '../components/Overlays.tsx';
import { Message } from '../components/Message.tsx';
import { PasswordField } from '../components/PasswordField.tsx';

type Props = { token: string; onJoined: (session: api.Session) => void; onLeave: () => void };
type Field = 'username' | 'password' | 'again';

const RELOAD = 'If you reload, open the link again.';
const ERROR = 'join-error';

// Opened from an invite link: makes the account and signs it in.
export function Join({ token, onJoined, onLeave }: Props) {
  // `tried`: the link turned out to be spent only after the form was sent.
  const [state, setState] = useState<'checking' | 'open' | 'spent' | 'tried'>('checking');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<{ message: string; field?: Field }>({ message: '' });
  const [busy, setBusy] = useState(false);
  const usernameBox = useRef<HTMLInputElement>(null);
  const passwordBox = useRef<HTMLInputElement>(null);
  const againBox = useRef<HTMLInputElement>(null);
  const spent = state === 'spent' || state === 'tried';

  useEffect(() => {
    let gone = false;
    api.checkInvite(token).then(
      () => { if (!gone) setState('open'); },
      (e: api.ApiError) => {
        if (gone) return;
        // Anything but "spent" still shows the form: sending it asks the server again.
        setState(e.status === 410 ? 'spent' : 'open');
        if (e.status !== 410) setError({ message: e.message });
      },
    );
    return () => { gone = true; };
  }, [token]);

  const show = (message: string, field?: Field) => {
    setError({ message, field });
    if (field) focusBox({ username: usernameBox, password: passwordBox, again: againBox }[field].current);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const username = name.trim();
    if (!/^[a-z0-9_-]{3,20}$/i.test(username)) return show('Use 3 to 20 letters, digits, _ or - for the username.', 'username');
    const problem = newPasswordProblem(password, again);
    if (problem) return show(problem.message, problem.field);
    show('');
    setBusy(true);
    try {
      onJoined(await api.acceptInvite(token, username, password));
    } catch (err) {
      const { status, message } = err as api.ApiError;
      if (status === 410) setState('tried');
      // 409 here is only ever the name.
      else show(message, status === 409 ? 'username' : undefined);
      setBusy(false);
    }
  };

  const errorFor = (field: Field) => (error.field === field ? ERROR : undefined);

  return (
    <div className="select join">
      <Backdrop />
      <header>
        <h1 className="wordmark"><span>JS</span> Ascension</h1>
        <p>{spent ? 'Invitation only.' : 'You are invited. Make your account and start climbing.'}</p>
      </header>
      <AnimatePresence mode="wait">
        {spent ? (
          <motion.div key="spent" className="login spent" role="alert" {...FADE}>
            <h2>This invite is spent</h2>
            <p>It has expired or was already used. Ask for a new link.</p>
            {state === 'tried' && <p>If you just made your account, try signing in.</p>}
            {/* The form that had focus is gone. A button opens no keyboard. */}
            <button type="button" className="btn" autoFocus={state === 'tried'} onClick={onLeave}>Go to sign in</button>
          </motion.div>
        ) : (
          <motion.div key="table" className="table" {...FADE}>
            <div className="stage">
              <article className="hero-card">
                <Ticket className="ticket" aria-hidden />
                <div>
                  <h2>Your invite</h2>
                  <p className="game">One link, one account</p>
                </div>
                <p>It works once and lasts three days. Your progress is saved to the account you make here.</p>
                <p>{RELOAD}</p>
              </article>
            </div>
            <div className="hand">
              <AnimatePresence mode="wait">
                {state === 'checking' && <motion.p key="checking" className="muted center" role="status" {...FADE}>Checking your invite…</motion.p>}
                {state === 'open' && (
                  <motion.form key="open" className="login" noValidate onSubmit={submit} {...FADE}>
                    <div className="field">
                      <label htmlFor="new-username">Username</label>
                      <input id="new-username" ref={usernameBox} type="text" name="username" autoComplete="username" autoCapitalize="none" spellCheck="false" maxLength={20} required aria-invalid={errorFor('username') ? true : undefined} aria-describedby={['new-username-hint', errorFor('username')].filter(Boolean).join(' ')} value={name} onChange={(e) => setName(e.target.value)} />
                      <span id="new-username-hint" className="muted">3 to 20 letters, digits, _ or -</span>
                    </div>
                    <PasswordField label="Password" id="new-password" name="password" autoComplete="new-password" maxLength={PASSWORD_MAX} required hint={PASSWORD_HINT} errorId={errorFor('password')} inputRef={passwordBox} value={password} onChange={(e) => setPassword(e.target.value)} />
                    <PasswordField label="Confirm password" id="confirm-password" autoComplete="new-password" maxLength={PASSWORD_MAX} required errorId={errorFor('again')} inputRef={againBox} value={again} onChange={(e) => setAgain(e.target.value)} />
                    <Message id={ERROR} text={error.message} />
                    {/* Not `disabled`: that would drop keyboard focus while the request runs. */}
                    <button className="btn primary" aria-disabled={busy}>{busy ? 'Creating your account…' : 'Create your account'}</button>
                    <button type="button" className="link" onClick={onLeave}>I already have an account</button>
                    <p className="muted reload">{RELOAD}</p>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
