import type { ReactNode } from 'react';
import { useState } from 'react';

// A destructive button: the first click arms it, the second one acts.
type Props = { children: ReactNode; armed: ReactNode; onConfirm: () => void; className?: string; disabled?: boolean };

export function Confirm({ children, armed, onConfirm, className = 'btn small ghost', disabled }: Props) {
  const [ready, setReady] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      onBlur={() => setReady(false)}
      onClick={(e) => {
        if (e.detail > 1) return; // a double-click must not arm and confirm in one go
        if (ready) onConfirm();
        setReady(!ready);
      }}
    >
      {ready ? armed : children}
    </button>
  );
}
