import { AnimatePresence, motion } from 'motion/react';
import { useCollapse } from '../game/motion.ts';

type Props = { text: string; className?: string; id?: string; role?: 'alert' | 'status' };

// A line under a form. It takes no room while empty, and opens and closes by height. The copy for screen
// readers is always there, because a live region has to exist before its words arrive.
export function Message({ text, className = 'nudge', id, role = 'alert' }: Props) {
  const collapse = useCollapse(12);
  return (
    <>
      <span id={id} className="sr-only" role={role}>{text}</span>
      <AnimatePresence initial={false}>
        {text && (
          <motion.div key="note" className="note" aria-hidden="true" {...collapse}>
            <p className={className}>{text}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
