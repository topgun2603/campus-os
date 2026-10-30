import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';

/**
 * A popover: a floating panel under a trigger (shadcn's Popover).
 *
 * Radix's own popover is not a dependency of the console, so this is the same
 * contract - open state, click outside and Escape to close, focus back on the
 * trigger - in a few lines. It opens inline rather than in a portal so it works
 * inside a Radix Dialog or Sheet, whose modal layer swallows clicks on anything
 * portalled outside it. Motion is Framer's, so reduced motion is honoured in
 * the one place it is.
 */
export function Popover({
  open,
  onOpenChange,
  trigger,
  children,
  align = 'start',
  className,
  label,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Rendered as given; receives the props that wire it to the panel. */
  trigger: (props: {
    ref: React.RefObject<HTMLButtonElement | null>;
    'aria-expanded': boolean;
    'aria-controls': string;
  }) => ReactNode;
  children: ReactNode;
  align?: 'start' | 'end';
  className?: string;
  label: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(
    (refocus: boolean) => {
      onOpenChange(false);
      if (refocus) triggerRef.current?.focus();
    },
    [onOpenChange],
  );

  // However it closes - a day chosen, Escape, the trigger again - focus that
  // was inside goes back to the trigger rather than staying on a panel that is
  // leaving. Left there, a dialog's focus trap around it chases the vanishing
  // element.
  useEffect(() => {
    if (open || typeof document === 'undefined') return;
    const active = document.activeElement;
    if (active && active !== triggerRef.current && root.current?.contains(active)) triggerRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const down = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // The popover's Escape is its own: a dialog around it must stay open.
        e.stopPropagation();
        close(true);
      }
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key, true);
    };
  }, [open, close]);

  return (
    <div ref={root} className="relative inline-block w-full" data-part="popover">
      {trigger({ ref: triggerRef, 'aria-expanded': open, 'aria-controls': id })}
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="panel"
            id={id}
            role="dialog"
            aria-label={label}
            data-layer="nested"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              'absolute top-full z-50 mt-1 rounded-inner border border-border bg-popover p-2 text-popover-foreground shadow-modal',
              align === 'end' ? 'right-0' : 'left-0',
              className,
            )}
          >
            {children}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
