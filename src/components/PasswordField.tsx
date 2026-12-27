import type { InputHTMLAttributes, Ref } from 'react';
import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  id: string;
  label: string;
  hint?: string;
  // The id of the message about this box, while there is one.
  errorId?: string;
  inputRef?: Ref<HTMLInputElement>;
};

// A labelled password box with a button that shows what was typed. Styled inside a `.login` form.
export function PasswordField({ id, label, hint, errorId, inputRef, ...input }: Props) {
  const [shown, setShown] = useState(false);
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <span className="password">
        <input id={id} ref={inputRef} type={shown ? 'text' : 'password'} aria-invalid={errorId ? true : undefined} aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined} {...input} />
        <button type="button" className="reveal" aria-pressed={shown} aria-label={`Show ${label.toLowerCase()}`} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </button>
      </span>
      {hint && <span id={hintId} className="muted">{hint}</span>}
    </div>
  );
}
