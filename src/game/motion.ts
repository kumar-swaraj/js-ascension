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
