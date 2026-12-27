import type { ReactNode } from 'react';
import { useState } from 'react';

// A destructive button: the first click arms it, the second one acts.
// `label` and `armedLabel` name the button where its words alone would not say which thing it acts on.
// Armed it shows red, or gold when what it does is give rather than take.
type Props = { children: ReactNode; armed: ReactNode; onConfirm: () => void; className?: string; disabled?: boolean; label?: string; armedLabel?: string; gold?: boolean };

export function Confirm({ children, armed, onConfirm, className = 'btn small ghost', disabled, label, armedLabel, gold }: Props) {
  const [ready, setReady] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      aria-label={ready ? armedLabel : label}
      data-armed={ready ? (gold ? 'gold' : 'true') : undefined}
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
