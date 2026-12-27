import { useReducedMotion } from 'motion/react';

// Shared timings for Motion, matching --quick and --smooth in the stylesheet.
export const EASE = [0.23, 1, 0.32, 1] as const;
export const SPRING = { type: 'spring', stiffness: 420, damping: 34 } as const;

export const FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.22, ease: EASE },
};

export const RISE = {
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8, transition: { duration: 0.14, ease: EASE } },
  transition: { duration: 0.28, ease: EASE },
};

// Opens and closes by height, so whatever is below glides instead of jumping. `gap` is the parent's
// grid gap, taken up with it. Height is not a transform, so reduced motion has to be asked for here.
export function useCollapse(gap = 0) {
  const still = useReducedMotion();
  const shut = { height: 0, opacity: 0, marginTop: -gap, overflow: 'hidden' };
  return {
    initial: shut,
    // Clipping only while it moves: afterwards it would cut off focus rings.
    animate: { height: 'auto', opacity: 1, marginTop: 0, transitionEnd: { overflow: 'visible' } },
    exit: shut,
    transition: { duration: still ? 0 : 0.24, ease: EASE },
  };
}
