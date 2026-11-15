import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';

/**
 * A popover: a floating panel under a trigger (shadcn's Popover).
 *
 * Radix's own popover is not a dependency of the console, so this is the same
 * contract - open state, click outside and Escape to close, focus back on the
 * trigger - in a few lines. It opens inline rather than in a portal so it works
 * inside a Radix Dialog or Sheet, whose modal layer swallows clicks on anything
 * portalled outside it. Inline but fixed: it is placed against the viewport
 * from its trigger's box, so a dialog body that scrolls cannot clip it, and it
 * opens upwards when there is no room below. Motion is Framer's, so reduced
 * motion is honoured in the one place it is.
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
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);

  const measure = useCallback(() => {
    const anchor = triggerRef.current?.getBoundingClientRect();
    const box = panel.current;
    if (!anchor || !box) return;
    const gap = 4;
    const edge = 8;
    const { innerWidth: vw, innerHeight: vh } = window;
    const h = box.offsetHeight;
    const w = box.offsetWidth;
    const below = vh - anchor.bottom - gap;
    const above = anchor.top - gap;
    const top = below >= h + edge || below >= above ? anchor.bottom + gap : Math.max(edge, anchor.top - gap - h);
    const wanted = align === 'end' ? anchor.right - w : anchor.left;
    const left = Math.min(Math.max(edge, wanted), Math.max(edge, vw - w - edge));
    setPlace((p) => (p && p.top === top && p.left === left ? p : { top, left }));
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    measure();
    // A scroll anywhere (the dialog body, the page) or a resize moves the
    // trigger; a calendar's next month can be a row taller.
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    const grows = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (panel.current) grows?.observe(panel.current);
    return () => {
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
      grows?.disconnect();
    };
  }, [open, measure]);

  const close = useCallback(
    (refocus: boolean) => {
      onOpenChange(false);
      if (refocus) triggerRef.current?.focus();
    },
    [onOpenChange],
  );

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
            ref={panel}
            id={id}
            role="dialog"
            aria-label={label}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            style={place ? { top: place.top, left: place.left } : { visibility: 'hidden' }}
            className={cn(
              'fixed z-50 rounded-inner border border-border bg-popover p-2 text-popover-foreground shadow-modal',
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
