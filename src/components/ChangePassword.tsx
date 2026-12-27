import type { FormEvent } from 'react';
import { useRef, useState } from 'react';
import type { User } from '../game/types.ts';
import { changePassword, type ApiError } from '../game/api.ts';
import { PASSWORD_HINT, PASSWORD_MAX, focusBox, newPasswordProblem } from '../game/password.ts';
import { Message } from './Message.tsx';
import { PasswordField } from './PasswordField.tsx';

type Field = 'current' | 'password' | 'again';
const MESSAGE = 'change-password-message';

export function ChangePassword({ user }: { user: User }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [result, setResult] = useState<{ ok: boolean; message: string; field?: Field }>({ ok: false, message: '' });
  const [busy, setBusy] = useState(false);
  const currentBox = useRef<HTMLInputElement>(null);
  const passwordBox = useRef<HTMLInputElement>(null);
  const againBox = useRef<HTMLInputElement>(null);

  const fail = (message: string, field?: Field) => {
    setResult({ ok: false, message, field });
    if (field) focusBox({ current: currentBox, password: passwordBox, again: againBox }[field].current);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!current) return fail('Enter your current password.', 'current');
    const problem = newPasswordProblem(password, again);
    if (problem) return fail(problem.message, problem.field);
    fail('');
    setBusy(true);
    try {
      await changePassword(user.id, current, password);
      setCurrent('');
      setPassword('');
      setAgain('');
      setResult({ ok: true, message: 'Password changed. Anywhere else you were signed in is now signed out.' });
    } catch (err) {
      const { status, message } = err as ApiError;
      // 403 here is only ever the current password.
      fail(message, status === 403 ? 'current' : undefined);
    } finally {
      setBusy(false);
    }
  };

  const errorFor = (field: Field) => (result.field === field ? MESSAGE : undefined);

  return (
    <details className="change-password">
      <summary>Change password</summary>
      <form className="login" noValidate onSubmit={submit}>
        {/* Tells a password manager which account this is. */}
        <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
        <PasswordField label="Current password" id="current-password" autoComplete="current-password" maxLength={PASSWORD_MAX} errorId={errorFor('current')} inputRef={currentBox} value={current} onChange={(e) => setCurrent(e.target.value)} />
        <PasswordField label="New password" id="changed-password" autoComplete="new-password" maxLength={PASSWORD_MAX} hint={PASSWORD_HINT} errorId={errorFor('password')} inputRef={passwordBox} value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordField label="Confirm new password" id="changed-again" autoComplete="new-password" maxLength={PASSWORD_MAX} errorId={errorFor('again')} inputRef={againBox} value={again} onChange={(e) => setAgain(e.target.value)} />
        <Message id={MESSAGE} text={result.message} className={result.ok ? 'nudge ok' : 'nudge'} />
        {/* Not `disabled`: that would drop keyboard focus while the request runs. */}
        <button className="btn" aria-disabled={busy}>{busy ? 'Changing…' : 'Change password'}</button>
      </form>
    </details>
  );
}
