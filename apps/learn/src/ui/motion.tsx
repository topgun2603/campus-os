'use client';

/**
 * Every moving thing on the site, through Framer Motion (CLAUDE.md: one
 * vocabulary, one place to honour prefers-reduced-motion).
 *
 * `MotionProvider` wraps the whole site with `reducedMotion="user"`, which
 * turns transforms off for a visitor who asked for less motion and keeps
 * opacity, so nothing jumps. Entrance animations start from opacity 0 in the
 * server HTML; every such element carries the class 'rv', and the layout's
 * <noscript> style forces 'rv' visible, so a browser without JavaScript still
 * sees every course. The markup itself is the final layout either way.
 */
import { MotionConfig, motion, useReducedMotion, type Variants } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';

const EASE = [0.22, 1, 0.36, 1] as const;

const cx = (...names: (string | undefined)[]): string => names.filter(Boolean).join(' ');

export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.45, ease: EASE }}>
      {children}
    </MotionConfig>
  );
}

const rise: Variants = {
  hidden: { opacity: 0, y: 18 },
  shown: { opacity: 1, y: 0 },
};

/** A block that rises into place the first time it scrolls into view. */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      className={cx('rv', className)}
      variants={rise}
      initial="hidden"
      whileInView="shown"
      viewport={{ once: true, margin: '0px 0px -8% 0px' }}
      transition={{ delay }}
    >
      {children}
    </motion.div>
  );
}

const stagger: Variants = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.06 } },
};

/** A grid whose children arrive one after another. */
export function StaggerGrid({ children, className, as = 'ul' }: { children: ReactNode; className?: string; as?: 'ul' | 'div' }) {
  const Tag = as === 'ul' ? motion.ul : motion.div;
  return (
    <Tag className={className} variants={stagger} initial="hidden" whileInView="shown" viewport={{ once: true, margin: '0px 0px -5% 0px' }}>
      {children}
    </Tag>
  );
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.li className={cx('rv', className)} variants={rise}>
      {children}
    </motion.li>
  );
}

/** A card link that lifts under the pointer and presses on tap. */
export function LiftLink({ href, children, className, label }: { href: string; children: ReactNode; className?: string; label?: string }) {
  return (
    <motion.a
      href={href}
      className={className}
      aria-label={label}
      whileHover={{ y: -6 }}
      whileTap={{ scale: 0.985 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
    >
      {children}
    </motion.a>
  );
}

/** A chip or button that responds to the pointer. */
export function PressLink({ href, children, className, current }: { href: string; children: ReactNode; className?: string; current?: boolean }) {
  return (
    <motion.a
      href={href}
      className={className}
      aria-current={current ? 'page' : undefined}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
    >
      {children}
    </motion.a>
  );
}

/**
 * The skeleton's breathing. Opacity only: a skeleton mirrors the final layout,
 * so it must not move, and reduced motion leaves opacity alone - which here is
 * the whole effect, slowed to something calm.
 */
export function Shimmer({ className, width }: { className?: string; width?: number | string }) {
  const reduce = useReducedMotion();
  return (
    <motion.span
      aria-hidden="true"
      className={className}
      style={width === undefined ? {} : { width }}
      initial={{ opacity: 0.55 }}
      animate={reduce ? { opacity: 0.7 } : { opacity: [0.55, 1, 0.55] }}
      transition={reduce ? { duration: 0 } : { duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
    />
  );
}

/** Online state, true on the server (it rendered, so it was online). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** The offline state for a page that is already on screen: a quiet banner. */
export function OfflineBanner({ text }: { text: string }) {
  const online = useOnline();
  return (
    <motion.div
      role="status"
      aria-live="polite"
      className="offline-banner"
      initial={false}
      animate={online ? { opacity: 0, y: -12, pointerEvents: 'none' } : { opacity: 1, y: 0, pointerEvents: 'auto' }}
      hidden={online}
    >
      <span className="offline-dot" aria-hidden="true" />
      {text}
    </motion.div>
  );
}

/**
 * The search filters: collapsed on a phone so the results come first, opened
 * on a wide screen where they sit in their own column.
 */
export function FiltersBox({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 900px)');
    const update = () => setOpen(wide.matches);
    update();
    wide.addEventListener('change', update);
    return () => wide.removeEventListener('change', update);
  }, []);
  return (
    <details className="facets-box" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
